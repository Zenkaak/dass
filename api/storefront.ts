import crypto from 'node:crypto';
import { ensureRuntimeSchema, getDb } from '../server/db.js';
import {
  handleSeoRobots,
  handleSeoSitemap,
  handleSeoShopLogo,
  handleSeoHtmlRequest,
} from '../server/seo.js';
import { parseSearchIntent } from '../server/search.js';

const send=(res:any,s:number,b:unknown)=>res.status(s).json(b);
const db=()=>getDb();
const storageEnv=(k:string)=>(process.env[k]||'').trim();
function awsEncode(s:string){return encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}
function hmac(key:any,value:string,encoding?:any){return crypto.createHmac('sha256',key).update(value).digest(encoding)}

let cachedStorageConfig:{endpoint:string;endpointClean:string;access:string;secret:string;host:string;region:string;bucket:string}|null=null;
function getStorageConfig(){
 if(cachedStorageConfig)return cachedStorageConfig;
 const endpoint=storageEnv('AWS_ENDPOINT_URL_S3'),access=storageEnv('AWS_ACCESS_KEY_ID'),secret=storageEnv('AWS_SECRET_ACCESS_KEY'),configuredRegion=storageEnv('AWS_REGION'),bucket=storageEnv('NEON_STORAGE_BUCKET')||'documents';
 if(!endpoint||!access||!secret)throw Error('ATTACHMENT_STORAGE_CONFIG');
 const host=new URL(endpoint).host,endpointRegion=host.match(/\.([a-z]{2}-[a-z]+-\d)\.aws\.neon\.tech$/)?.[1],region=endpointRegion||configuredRegion||'us-east-2';
 cachedStorageConfig={endpoint,endpointClean:endpoint.replace(/\/$/,''),access,secret,host,region,bucket};
 return cachedStorageConfig;
}

function storageUrl(key:string,method:'PUT'|'GET'){
 const cfg=getStorageConfig();
 const bucketTime=method==='GET'?Math.floor(Date.now()/600000)*600000:Date.now();
 const now=new Date(bucketTime),amz=now.toISOString().slice(0,19).replace(/[-:T]/g,'')+'Z',day=amz.slice(0,8),scope=day+'/'+cfg.region+'/s3/aws4_request',path='/'+cfg.bucket+'/'+key.split('/').map(awsEncode).join('/');
 const params:any={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':cfg.access+'/'+scope,'X-Amz-Date':amz,'X-Amz-Expires':method==='GET'?'3600':'300','X-Amz-SignedHeaders':'host'};
 const canonicalQuery=Object.keys(params).sort().map(k=>awsEncode(k)+'='+awsEncode(params[k])).join('&');
 const canonical=[method,path,canonicalQuery,'host:'+cfg.host,'host','UNSIGNED-PAYLOAD'].join('\n');
 const toSign=['AWS4-HMAC-SHA256',amz,scope,crypto.createHash('sha256').update(canonical).digest('hex')].join('\n');
 const kDate=hmac('AWS4'+cfg.secret,day),kRegion=hmac(kDate,cfg.region),kService=hmac(kRegion,'s3'),kSigning=hmac(kService,'aws4_request'),signature=hmac(kSigning,toSign,'hex');
 return cfg.endpointClean+path+'?'+canonicalQuery+'&X-Amz-Signature='+signature;
}

function resolveMediaUrl(value:string){
 const raw=String(value||'').trim();
 if(!raw)return '';
 try{
  if(raw.startsWith('neon-object:'))return storageUrl(raw.slice(12),'GET');
  if(raw.startsWith('s3://'))return storageUrl(raw.slice(5).replace(/^documents\//,''),'GET');
 }catch{
  return '';
 }
 return raw;
}

const storefrontCache=new Map<string,{expires:number;payload:any}>();
const totalCountCache=new Map<string,{expires:number;total:number}>();
const tenantStatusChecked=new Map<string,number>();
const inventoryDefaultsApplied=new Set<string>();

function productOut(p:any,includeMetadata=false){
 const raw=Array.isArray(p.images)?p.images:[];
 const images=raw.map((item:any)=>{
  const value=typeof item==='string'?item:String(item?.url||item?.src||item?.publicUrl||item?.public_url||item?.key||item?.path||'');
  return resolveMediaUrl(value);
 }).filter(Boolean);
 const categoryPath=String(p.metadata?.category_path||'');
 const categoryParts=categoryPath.split('>').map((part:string)=>part.trim()).filter(Boolean);
 return {id:p.id,name:p.name,description:p.description,images,imageUrl:images[0]||'',category:String(p.metadata?.category||categoryParts[1]||(p.product_type==='data_bundle'?'Data bundles':p.product_type==='digital'?'Digital products':'Shop products')),parentCategory:String(p.metadata?.parent_category||categoryParts[0]||''),categoryPath,brand:String(p.metadata?.brand||p.metadata?.specifications?.brand||'').trim(),seoKeywords:String(p.metadata?.seo_keywords||'').trim(),spotlight:Boolean(p.metadata?.spotlight),testProduct:Boolean(p.metadata?.test_product),type:p.product_type,price:Number(p.price_minor)/100,currency:p.currency,stockQuantity:p.stock_quantity,active:p.is_active,sku:p.sku||'',ratingAverage:Number(p.rating_average||0),ratingCount:Number(p.rating_count||0),catalogRating:Number(p.metadata?.specifications?.rating||p.metadata?.rating||p.metadata?.market_rating||0),catalogRatingCount:Number(p.metadata?.specifications?.review_count||p.metadata?.review_count||0),condition:String(p.metadata?.condition||''),...(includeMetadata?{metadata:p.metadata||{}}:{})};
}

export default async function handler(req:any,res:any){
 res.setHeader('Vary','Host');
 const seoMode=String(req.query?.seo||'').toLowerCase().trim();
 if(req.method==='GET'&&seoMode){
  if(seoMode==='robots')return handleSeoRobots(req,res);
  if(seoMode==='sitemap')return handleSeoSitemap(req,res,'index');
  if(seoMode==='sitemap-categories')return handleSeoSitemap(req,res,'categories');
  if(seoMode==='sitemap-products')return handleSeoSitemap(req,res,'products');
  if(seoMode==='logo')return handleSeoShopLogo(req,res);
  if(seoMode==='html')return handleSeoHtmlRequest(req,res);
 }
 if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,405,{error:'Method not allowed'});}
 try{
  const sql=db();
  if(String(req.query?.catalog||'')==='1'){
   const catalogSlug=String(req.query?.slug||'').toLowerCase().trim();
   if(!catalogSlug||! /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(catalogSlug)){
    res.setHeader('Cache-Control','no-store');
    return send(res,400,{error:'A valid shop slug is required'});
   }
   await ensureRuntimeSchema(sql);
   let catalogRows:any[]=[];
   for(let offset=0;offset<10000;offset+=500){
    const batch=await sql`SELECT t.name AS shop_name,t.slug,p.id,p.sku,p.name,LEFT(COALESCE(p.description,''),1500) AS description,p.price_minor,p.currency,p.stock_quantity,
      ARRAY(SELECT CASE WHEN jsonb_typeof(img.value)='string' THEN img.value #>> '{}' ELSE COALESCE(img.value->>'url',img.value->>'src',img.value->>'publicUrl',img.value->>'public_url',img.value->>'key',img.value->>'path','') END
        FROM jsonb_array_elements(p.images) WITH ORDINALITY AS img(value,ordinality)
        WHERE COALESCE(CASE WHEN jsonb_typeof(img.value)='string' THEN img.value #>> '{}' ELSE COALESCE(img.value->>'url',img.value->>'src',img.value->>'publicUrl',img.value->>'public_url',img.value->>'key',img.value->>'path','') END,'')<>''
        ORDER BY img.ordinality LIMIT 5) AS images,
      jsonb_build_object('category',p.metadata->>'category','condition',p.metadata->>'condition','brand',p.metadata->>'brand','specifications',jsonb_build_object('brand',p.metadata->'specifications'->>'brand')) AS metadata,p.product_type
    FROM public.tenants t JOIN public.products p ON p.tenant_id=t.id
    WHERE t.slug=${catalogSlug} AND t.status IN ('trial','active') AND p.is_active=true
      AND p.product_type NOT IN ('digital','data_bundle') AND COALESCE(p.stock_quantity,0)>0
      AND jsonb_typeof(p.images)='array' AND jsonb_array_length(p.images)>0
    ORDER BY p.created_at DESC,p.id
    LIMIT 500 OFFSET ${offset}`;
    catalogRows.push(...batch);
    if(batch.length<500)break;
   }
   if(!catalogRows.length){
    res.setHeader('Cache-Control','no-store');
    return send(res,404,{error:'No eligible products found for this catalogue'});
   }
   const csvCell=(value:any)=>'"'+String(value??'').replace(/\r?\n/g,' ').replace(/"/g,'""')+'"';
   const headers=['id','title','description','availability','condition','link','image_link','brand','price','google_product_category','fb_product_category','quantity','additional_image_link'];
   const lines=[headers.join(',')];
   for(const p of catalogRows){
    const rawImages=Array.isArray(p.images)?p.images:[];
    const images=rawImages.map((item:any)=>resolveMediaUrl(typeof item==='string'?item:String(item?.url||item?.src||item?.publicUrl||item?.public_url||item?.key||item?.path||''))).filter((u:string)=>/^https?:\/\//i.test(u));
    if(!images.length)continue;
    const sku=String(p.sku||p.id);
    const category=String(p.metadata?.category||'').toLowerCase();
    const fbCategory=/shoe|sneaker|sandal|footwear/.test(category)?'Apparel & Accessories > Shoes':/dress|shirt|clothing|women|men|trouser|jean|top|fashion/.test(category)?'Apparel & Accessories > Clothing':'';
    const condition=String(p.metadata?.condition||'new').toLowerCase()==='used'?'used':'new';
    const price=(Number(p.price_minor||0)/100).toFixed(2)+' '+String(p.currency||'KES').toUpperCase();
    const productUrl='https://blackhole.co.ke/products/products/'+encodeURIComponent(sku);
    const brand=String(p.metadata?.brand||p.metadata?.specifications?.brand||p.shop_name||'Kingsley Collection').trim().slice(0,100);
    const values=[sku,String(p.name||'').slice(0,200),String(p.description||p.name||'').slice(0,9999),Number(p.stock_quantity)>0?'in stock':'out of stock',condition,productUrl,images[0],brand,price,'',fbCategory,Math.max(1,Number(p.stock_quantity)||1),images.slice(1,10).join(',')];
    lines.push(values.map(csvCell).join(','));
   }
   res.setHeader('Content-Type','text/csv; charset=utf-8');
   res.setHeader('Content-Disposition','inline; filename="'+catalogSlug+'-meta-catalog.csv"');
   res.setHeader('Cache-Control','public, max-age=300, s-maxage=300, stale-while-revalidate=600');
   res.setHeader('X-Catalog-Product-Count',String(lines.length-1));
   return res.status(200).send(lines.join('\n')+'\n');
  }
  let slug=String(req.query?.slug||'').toLowerCase().trim();
  const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().split(':')[0].toLowerCase();
  const bareHost=host.replace(/^www\./,'');
  if(String(req.query?.manifest||'')==='1'){
   const kind=String(req.query?.type||'store');
   const icons=[
    {src:'/pwa-192x192.png',sizes:'192x192',type:'image/png',purpose:'any'},
    {src:'/pwa-512x512.png',sizes:'512x512',type:'image/png',purpose:'any'},
    {src:'/pwa-maskable-512x512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}
   ];
   const kingsleyIcons=[
    {src:'/kingsley-icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
    {src:'/kingsley-icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
    {src:'/kingsley-icon-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}
   ];
   const base={theme_color:'#0f52ba',background_color:'#f8fafc',display:'standalone',icons};
   res.setHeader('Cache-Control','no-store');
   res.setHeader('Content-Type','application/manifest+json; charset=utf-8');
   if(kind==='seller'){
    const start='/auth?app=seller';
    return res.status(200).json({...base,id:'/auth',name:'DASMARKET Seller Dashboard',short_name:'DAS Seller',description:'Manage your shop, products and orders.',start_url:start,scope:'/'});
   }
   if(kind!=='store'){
    return res.status(200).json({...base,id:'/',name:'DASMARKET Kenya',short_name:'DASMARKET',description:'Create and manage your online shop with DASMARKET.',start_url:'/',scope:'/'});
   }
   let storeSlug=String(req.query?.slug||'').toLowerCase().trim();
   const tenantSub=host.endsWith('.dasmarket.co.ke')&&!['www','app','mambu'].includes(host.split('.')[0])?host.split('.')[0]:'';
   const custom=Boolean(host&&host!=='dasmarket.co.ke'&&host!=='www.dasmarket.co.ke'&&!host.endsWith('.dasmarket.co.ke')&&!host.endsWith('.vercel.app')&&!host.endsWith('.run.app')&&!host.endsWith('.googleusercontent.com')&&!host.endsWith('.aistudio.google.com')&&host!=='localhost'&&host!=='127.0.0.1');
   let manifestRows:any[]=[];
   if(custom){
    manifestRows=await sql`SELECT t.name,t.slug,s.description,s.theme FROM public.domains d JOIN public.tenants t ON t.id=d.tenant_id LEFT JOIN public.sites s ON s.tenant_id=t.id WHERE lower(d.hostname) IN (${host},${bareHost}) AND (d.verified_at IS NOT NULL OR d.verification_data->>'storefrontVerified'='true') AND COALESCE(d.status,'pending') IN ('active','pending') AND t.status IN ('trial','active') ORDER BY (lower(d.hostname)=${host}) DESC LIMIT 1`;
   }else{
    storeSlug=tenantSub||storeSlug;
    if(storeSlug)manifestRows=await sql`SELECT t.name,t.slug,s.description,s.theme FROM public.tenants t LEFT JOIN public.sites s ON s.tenant_id=t.id WHERE lower(t.slug)=${storeSlug} AND t.status IN ('trial','active') LIMIT 1`;
   }
   const row=manifestRows[0];
   const name=String(row?.name|| (storeSlug?storeSlug.replace(/[-_]+/g,' ').replace(/\\b\\w/g,(v:string)=>v.toUpperCase()):'Online Shop')).trim().slice(0,80);
   const actualSlug=String(row?.slug||storeSlug||'').trim();
   const start=custom||tenantSub||!actualSlug?'/':'/'+encodeURIComponent(actualSlug);
   const theme=/^#[0-9a-f]{6}$/i.test(String(row?.theme||''))?String(row.theme):'#ea580c';
   const isKingsley=actualSlug==='kingsley'||bareHost==='blackhole.co.ke';
   return res.status(200).json({...base,icons:isKingsley?kingsleyIcons:icons,id:start,name,short_name:name||'Shop',description:String(row?.description||'Browse products, place orders and shop online.').slice(0,200),theme_color:theme,start_url:start,scope:start});
  }
  const customHost=Boolean(host&&host!=='dasmarket.co.ke'&&host!=='www.dasmarket.co.ke'&&!host.endsWith('.dasmarket.co.ke')&&!host.endsWith('.vercel.app')&&!host.endsWith('.run.app')&&!host.endsWith('.googleusercontent.com')&&!host.endsWith('.aistudio.google.com')&&host!=='localhost'&&host!=='127.0.0.1');
  if(customHost){
   const mapped=await sql`SELECT t.slug FROM public.domains d JOIN public.tenants t ON t.id=d.tenant_id WHERE lower(d.hostname) IN (${host},${bareHost}) AND (d.verified_at IS NOT NULL OR d.verification_data->>'storefrontVerified'='true') AND COALESCE(d.status,'pending') IN ('active','pending') AND t.status IN ('trial','active') ORDER BY (lower(d.hostname)=${host}) DESC LIMIT 1`;
   const mappedSlug=String(mapped[0]?.slug||'');
   if(!mappedSlug||(slug&&slug!==mappedSlug)){res.setHeader('Cache-Control','no-store');return send(res,404,{error:'This domain is not connected to this shop.'});}
   slug=mappedSlug;
  }
  if(!slug){res.setHeader('Cache-Control','no-store');return send(res,400,{error:'Shop slug is required'});}
  if(!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)){res.setHeader('Cache-Control','no-store');return send(res,400,{error:'Invalid shop slug'});}

  const requestedLimit=Math.max(1,Math.min(60,Number(req.query?.limit)||24));
  const requestedOffset=Math.max(0,Number(req.query?.offset)||0);
  const requestedSearch=String(req.query?.search||'').trim().slice(0,140);
  const requestedCategory=String(req.query?.category||'').trim().slice(0,100);
  const requestedProductKey=String(req.query?.productKey||'').trim().slice(0,120);
  const requestedIds=String(req.query?.ids||'').split(',').map((id:string)=>id.trim()).filter((id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)).slice(0,50);
  const isDetailFetch=Boolean(requestedProductKey||requestedIds.length>0);
  const searchIntent=parseSearchIntent(requestedSearch);
  const searchPattern=requestedSearch?('%'+requestedSearch+'%'):'';
  const ftsQuery=searchIntent.ftsQuery;
  const maxPriceMinor=searchIntent.maxPriceKes!==null?searchIntent.maxPriceKes*100:null;
  const minPriceMinor=searchIntent.minPriceKes!==null?searchIntent.minPriceKes*100:null;
  const hasSearchCriteria=Boolean(ftsQuery||searchPattern||maxPriceMinor!==null||minPriceMinor!==null);
  const cacheKey=!requestedIds.length?`${customHost?host:'platform'}|${slug}|${requestedLimit}|${requestedOffset}|${requestedCategory}|${requestedSearch}|${requestedProductKey}`:'';
  if(cacheKey){
   const cached=storefrontCache.get(cacheKey);
   if(cached&&cached.expires>Date.now()){
    res.setHeader('Cache-Control','public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    return send(res,200,cached.payload);
   }
  }

  await ensureRuntimeSchema(sql);
  // Normalize only this shop's inventory once per warm API instance, never the entire marketplace on every read.
  if(!inventoryDefaultsApplied.has(slug)){
   await sql`UPDATE public.products p SET stock_quantity=500,updated_at=now() FROM public.tenants t WHERE t.id=p.tenant_id AND t.slug=${slug} AND (p.stock_quantity IS NULL OR p.stock_quantity<=0)`;
   inventoryDefaultsApplied.add(slug);
  }
  const nowMs=Date.now();
  const lastStatusCheck=tenantStatusChecked.get(slug)||0;
  if(nowMs-lastStatusCheck>300000){
   if(tenantStatusChecked.size>=200)tenantStatusChecked.clear();
   tenantStatusChecked.set(slug,nowMs);
   await sql`WITH expired_sub AS (
     UPDATE public.tenants t
     SET status='past_due',updated_at=now()
     WHERE t.slug=${slug} AND t.status IN ('trial','active') AND NOT EXISTS (
       SELECT 1 FROM public.subscriptions s
       WHERE s.tenant_id=t.id AND ((s.status='trialing' AND COALESCE(s.trial_ends_at,s.current_period_end)>now()) OR (s.status='active' AND s.current_period_end>now()))
     )
     RETURNING id
   )
   UPDATE public.tenants
   SET status=COALESCE(NULLIF(status_before_ban,'banned'),'active'),status_before_ban=NULL,ban_reason=NULL,ban_expires_at=NULL,updated_at=now()
   WHERE slug=${slug} AND status='banned' AND ban_expires_at IS NOT NULL AND ban_expires_at<=now()`;
  }

  const countCacheKey=!isDetailFetch?`${slug}|${requestedCategory}|${requestedSearch}`:'';
  const cachedTotalEntry=countCacheKey?totalCountCache.get(countCacheKey):undefined;
  const cachedTotal=cachedTotalEntry&&cachedTotalEntry.expires>nowMs?cachedTotalEntry.total:null;
  const fetchLimit=cachedTotal!==null?requestedLimit+1:requestedLimit;

  const rows=await sql`WITH target_tenant AS (
    SELECT t.id,t.name,t.slug
    FROM public.tenants t
    WHERE t.slug=${slug} AND t.status IN ('trial','active')
    LIMIT 1
  ), filtered_products AS (
    SELECT p.id,p.created_at,
      CASE WHEN ${ftsQuery}='' THEN 0::real ELSE
        ts_rank_cd(
          to_tsvector('english', COALESCE(p.name,'') || ' ' || COALESCE(p.sku,'') || ' ' || COALESCE(p.metadata->>'category','') || ' ' || COALESCE(p.metadata->>'parent_category','') || ' ' || COALESCE(p.metadata->>'brand',p.metadata->'specifications'->>'brand','') || ' ' || COALESCE(p.metadata->>'seo_keywords','') || ' ' || LEFT(COALESCE(p.description,''),600)),
          to_tsquery('english', ${ftsQuery})
        ) + (CASE WHEN p.name ILIKE ${searchPattern} THEN 1.5::real ELSE 0::real END) + (CASE WHEN COALESCE(p.metadata->>'spotlight','false')='true' THEN 0.25::real ELSE 0::real END)
      END AS relevance_score
    FROM public.products p JOIN target_tenant t ON t.id=p.tenant_id
    WHERE p.is_active=true
      AND (${!hasSearchCriteria} OR (
        (${maxPriceMinor===null} OR p.price_minor<=${maxPriceMinor})
        AND (${minPriceMinor===null} OR p.price_minor>=${minPriceMinor})
        AND (
          ${ftsQuery}='' AND (${searchPattern}='' OR (p.name || ' ' || COALESCE(p.sku,'') || ' ' || COALESCE(p.metadata->>'category','') || ' ' || COALESCE(p.metadata->>'parent_category','')) ILIKE ${searchPattern})
          OR (
            to_tsvector('english', COALESCE(p.name,'') || ' ' || COALESCE(p.sku,'') || ' ' || COALESCE(p.metadata->>'category','') || ' ' || COALESCE(p.metadata->>'parent_category','') || ' ' || COALESCE(p.metadata->>'brand',p.metadata->'specifications'->>'brand','') || ' ' || COALESCE(p.metadata->>'seo_keywords','') || ' ' || LEFT(COALESCE(p.description,''),600)) @@ to_tsquery('english', ${ftsQuery})
            OR (${searchPattern}<>'' AND (p.name || ' ' || COALESCE(p.sku,'') || ' ' || COALESCE(p.metadata->>'category','') || ' ' || COALESCE(p.metadata->>'parent_category','')) ILIKE ${searchPattern})
          )
        )
      ))
      AND (${requestedCategory}='' OR EXISTS (
        SELECT 1 FROM unnest(string_to_array(${requestedCategory},'|')) AS selected(value)
        WHERE lower(trim(COALESCE(p.metadata->>'parent_category','')))=lower(trim(selected.value))
          OR lower(trim(COALESCE(p.metadata->>'category',CASE WHEN p.product_type='data_bundle' THEN 'Data bundles' WHEN p.product_type='digital' THEN 'Digital products' ELSE 'Shop products' END)))=lower(trim(selected.value))
          OR EXISTS (
            SELECT 1 FROM unnest(string_to_array(COALESCE(p.metadata->>'category',''),'>')) AS category_part(value)
            WHERE lower(trim(category_part.value))=lower(trim(selected.value))
          )
          OR EXISTS (
            SELECT 1 FROM unnest(string_to_array(COALESCE(p.metadata->>'category_path',''),'>')) AS path_part(value)
            WHERE lower(trim(path_part.value))=lower(trim(selected.value))
          )
          OR lower(trim(COALESCE(p.metadata->>'category',''))) = CASE lower(trim(selected.value))
            WHEN 'smartphones' THEN 'mobile phones'
            WHEN 'men''s fashion' THEN 'men''s clothing'
            WHEN 'women''s fashion' THEN 'women''s clothing'
            WHEN 'kids'' fashion' THEN 'kids'' clothing & shoes'
            WHEN 'watches' THEN 'jewellery & accessories'
            WHEN 'all games' THEN 'video games'
            ELSE '__no_category_alias__' END
          OR (
            lower(trim(COALESCE(p.metadata->>'brand',p.metadata->'specifications'->>'brand',''))) = CASE
              WHEN lower(trim(selected.value))='iphones' THEN 'apple'
              WHEN lower(trim(selected.value)) LIKE '% phones' THEN regexp_replace(lower(trim(selected.value)), ' phones
      ))
      AND (cardinality(${requestedIds}::uuid[])=0 OR p.id=ANY(${requestedIds}::uuid[]))
      AND (${requestedProductKey}='' OR p.sku=${requestedProductKey} OR p.id::text=${requestedProductKey})
  ), product_page_base AS (
    SELECT p.id,p.name,
      CASE WHEN ${isDetailFetch} THEN p.description ELSE LEFT(COALESCE(p.description,''),260) END AS description,
      p.product_type,p.price_minor,p.currency,p.stock_quantity,p.is_active,
      CASE WHEN ${isDetailFetch} THEN p.images
        WHEN jsonb_typeof(p.images)='array' AND jsonb_array_length(p.images)>0 THEN (
          SELECT COALESCE(jsonb_agg(e.val ORDER BY e.ord),'[]'::jsonb)
          FROM jsonb_array_elements(p.images) WITH ORDINALITY AS e(val,ord)
          WHERE e.ord<=3
        )
        ELSE '[]'::jsonb END AS images,
      jsonb_build_object(
        'category',p.metadata->>'category',
        'parent_category',p.metadata->>'parent_category',
        'category_path',p.metadata->>'category_path',
        'brand',COALESCE(p.metadata->>'brand',p.metadata->'specifications'->>'brand'),
        'seo_keywords',p.metadata->>'seo_keywords',
        'spotlight',p.metadata->'spotlight',
        'test_product',p.metadata->'test_product',
        'rating',p.metadata->'rating',
        'market_rating',p.metadata->'market_rating',
        'review_count',p.metadata->'review_count',
        'specifications',p.metadata->'specifications'
      ) AS metadata,
      p.sku,p.created_at,fp.relevance_score
    FROM filtered_products fp
    JOIN public.products p ON p.id=fp.id
    ORDER BY fp.relevance_score DESC,p.created_at DESC,p.id DESC LIMIT ${fetchLimit} OFFSET ${requestedOffset}
  ), review_stats AS (
    SELECT r.product_id,AVG(r.rating)::numeric(3,2) AS rating_average,COUNT(*)::int AS rating_count
    FROM public.product_reviews r
    JOIN product_page_base p ON p.id=r.product_id
    JOIN target_tenant t ON t.id=r.tenant_id
    WHERE r.status='published'
    GROUP BY r.product_id
  ), product_page AS (
    SELECT p.*,COALESCE(rs.rating_average,0) AS rating_average,COALESCE(rs.rating_count,0) AS rating_count
    FROM product_page_base p LEFT JOIN review_stats rs ON rs.product_id=p.id
  ), page_data AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'description',p.description,'product_type',p.product_type,'price_minor',p.price_minor,'currency',p.currency,'stock_quantity',p.stock_quantity,'is_active',p.is_active,'images',p.images,'metadata',p.metadata,'sku',p.sku,'rating_average',p.rating_average,'rating_count',p.rating_count) ORDER BY p.relevance_score DESC,p.created_at DESC,p.id DESC),'[]'::jsonb) AS products FROM product_page p
  ), product_total AS (
    SELECT CASE WHEN ${cachedTotal!==null} THEN ${cachedTotal??0}::int ELSE (SELECT COUNT(*)::int FROM filtered_products) END AS total
  )
  SELECT t.id AS tenant_id,t.name AS shop_name,t.slug,
    s.description,s.logo_url,s.whatsapp_number,s.contact_phone,s.contact_email,
    s.terms_and_conditions,s.privacy_policy,s.return_policy,s.delivery_policy,
    s.delivery_home_fee_minor,s.delivery_pickup_fee_minor,s.cash_on_delivery_enabled,s.cash_on_pickup_enabled,s.storefront_faqs,s.storefront_theme,
    COALESCE(pd.products,'[]'::jsonb) AS products,pt.total AS product_total
  FROM target_tenant t
  LEFT JOIN public.sites s ON s.tenant_id=t.id
  CROSS JOIN page_data pd CROSS JOIN product_total pt`;

  if(!rows.length){res.setHeader('Cache-Control','no-store');return send(res,404,{error:'Shop not found'});}
  const row=rows[0];
  const rawProducts=Array.isArray(row.products)?row.products:[];
  const slicedProducts=cachedTotal!==null?rawProducts.slice(0,requestedLimit):rawProducts;
  const totalProducts=cachedTotal!==null?cachedTotal:Number(row.product_total||0);
  if(countCacheKey&&cachedTotal===null){
   if(totalCountCache.size>=200){const first=totalCountCache.keys().next().value;if(first)totalCountCache.delete(first);}
   totalCountCache.set(countCacheKey,{expires:Date.now()+60000,total:totalProducts});
  }
  const resolvedLogo=resolveMediaUrl(String(row.logo_url||''));
  const isKingsleyShop=row.slug==='kingsley'||bareHost==='blackhole.co.ke';
  const safeLogoUrl=(resolvedLogo.startsWith('data:')&&resolvedLogo.length>65536?'':resolvedLogo)||(isKingsleyShop?'/kingsley-logo.jpg':'');
  const hasMore=cachedTotal!==null?rawProducts.length>requestedLimit:requestedOffset+slicedProducts.length<totalProducts;
  const payload={shop:{name:row.shop_name,slug:row.slug,description:row.description||'',logoUrl:safeLogoUrl,whatsappNumber:row.contact_phone||row.whatsapp_number||'',contactPhone:row.contact_phone||row.whatsapp_number||'',contactEmail:row.contact_email||'',termsAndConditions:row.terms_and_conditions||'',privacyPolicy:row.privacy_policy||'',returnPolicy:row.return_policy||'',deliveryPolicy:row.delivery_policy||'',deliveryHomeFee:Number(row.delivery_home_fee_minor||0)/100,deliveryPickupFee:Number(row.delivery_pickup_fee_minor||0)/100,cashOnDeliveryEnabled:!!row.cash_on_delivery_enabled,cashOnPickupEnabled:!!row.cash_on_pickup_enabled,faqs:Array.isArray(row.storefront_faqs)?row.storefront_faqs:[],theme:/^#[0-9a-f]{6}$/i.test(String(row.storefront_theme||''))?row.storefront_theme:'#e47a13'},products:slicedProducts.map((p:any)=>productOut(p,false)),totalProducts,nextOffset:requestedOffset+slicedProducts.length,hasMore};
  if(cacheKey){
   if(storefrontCache.size>=150){const first=storefrontCache.keys().next().value;if(first)storefrontCache.delete(first);}
   storefrontCache.set(cacheKey,{expires:Date.now()+60000,payload});
  }
  res.setHeader('Cache-Control',customHost?'private, max-age=30, stale-while-revalidate=120':'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
  return send(res,200,payload);
 }catch(error:any){
  console.error('storefront API error',error);
  res.setHeader('Cache-Control','no-store');
  return send(res,500,{error:error?.message==='DB_CONFIG'?'Storefront database is not configured':'Could not load shop'});
 }
}
, '')
              ELSE '__no_brand_match__' END
            AND lower(COALESCE(p.name,'')) !~ '(lcd|digitizer|screen replacement|replacement screen|tempered glass|screen protector|phone case|back cover|phone cover|battery replacement|charging port|flex cable|repair part|spare part|phone holder|phone stand|phone charger|charging cable|camera lens)'
          )
      ))
      AND (cardinality(${requestedIds}::uuid[])=0 OR p.id=ANY(${requestedIds}::uuid[]))
      AND (${requestedProductKey}='' OR p.sku=${requestedProductKey} OR p.id::text=${requestedProductKey})
  ), product_page_base AS (
    SELECT p.id,p.name,
      CASE WHEN ${isDetailFetch} THEN p.description ELSE LEFT(COALESCE(p.description,''),260) END AS description,
      p.product_type,p.price_minor,p.currency,p.stock_quantity,p.is_active,
      CASE WHEN ${isDetailFetch} THEN p.images
        WHEN jsonb_typeof(p.images)='array' AND jsonb_array_length(p.images)>0 THEN (
          SELECT COALESCE(jsonb_agg(e.val ORDER BY e.ord),'[]'::jsonb)
          FROM jsonb_array_elements(p.images) WITH ORDINALITY AS e(val,ord)
          WHERE e.ord<=3
        )
        ELSE '[]'::jsonb END AS images,
      jsonb_build_object(
        'category',p.metadata->>'category',
        'parent_category',p.metadata->>'parent_category',
        'category_path',p.metadata->>'category_path',
        'brand',COALESCE(p.metadata->>'brand',p.metadata->'specifications'->>'brand'),
        'seo_keywords',p.metadata->>'seo_keywords',
        'spotlight',p.metadata->'spotlight',
        'test_product',p.metadata->'test_product',
        'rating',p.metadata->'rating',
        'market_rating',p.metadata->'market_rating',
        'review_count',p.metadata->'review_count',
        'specifications',p.metadata->'specifications'
      ) AS metadata,
      p.sku,p.created_at,fp.relevance_score
    FROM filtered_products fp
    JOIN public.products p ON p.id=fp.id
    ORDER BY fp.relevance_score DESC,p.created_at DESC,p.id DESC LIMIT ${fetchLimit} OFFSET ${requestedOffset}
  ), review_stats AS (
    SELECT r.product_id,AVG(r.rating)::numeric(3,2) AS rating_average,COUNT(*)::int AS rating_count
    FROM public.product_reviews r
    JOIN product_page_base p ON p.id=r.product_id
    JOIN target_tenant t ON t.id=r.tenant_id
    WHERE r.status='published'
    GROUP BY r.product_id
  ), product_page AS (
    SELECT p.*,COALESCE(rs.rating_average,0) AS rating_average,COALESCE(rs.rating_count,0) AS rating_count
    FROM product_page_base p LEFT JOIN review_stats rs ON rs.product_id=p.id
  ), page_data AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'description',p.description,'product_type',p.product_type,'price_minor',p.price_minor,'currency',p.currency,'stock_quantity',p.stock_quantity,'is_active',p.is_active,'images',p.images,'metadata',p.metadata,'sku',p.sku,'rating_average',p.rating_average,'rating_count',p.rating_count) ORDER BY p.relevance_score DESC,p.created_at DESC,p.id DESC),'[]'::jsonb) AS products FROM product_page p
  ), product_total AS (
    SELECT CASE WHEN ${cachedTotal!==null} THEN ${cachedTotal??0}::int ELSE (SELECT COUNT(*)::int FROM filtered_products) END AS total
  )
  SELECT t.id AS tenant_id,t.name AS shop_name,t.slug,
    s.description,s.logo_url,s.whatsapp_number,s.contact_phone,s.contact_email,
    s.terms_and_conditions,s.privacy_policy,s.return_policy,s.delivery_policy,
    s.delivery_home_fee_minor,s.delivery_pickup_fee_minor,s.cash_on_delivery_enabled,s.cash_on_pickup_enabled,s.storefront_faqs,s.storefront_theme,
    COALESCE(pd.products,'[]'::jsonb) AS products,pt.total AS product_total
  FROM target_tenant t
  LEFT JOIN public.sites s ON s.tenant_id=t.id
  CROSS JOIN page_data pd CROSS JOIN product_total pt`;

  if(!rows.length){res.setHeader('Cache-Control','no-store');return send(res,404,{error:'Shop not found'});}
  const row=rows[0];
  const rawProducts=Array.isArray(row.products)?row.products:[];
  const slicedProducts=cachedTotal!==null?rawProducts.slice(0,requestedLimit):rawProducts;
  const totalProducts=cachedTotal!==null?cachedTotal:Number(row.product_total||0);
  if(countCacheKey&&cachedTotal===null){
   if(totalCountCache.size>=200){const first=totalCountCache.keys().next().value;if(first)totalCountCache.delete(first);}
   totalCountCache.set(countCacheKey,{expires:Date.now()+60000,total:totalProducts});
  }
  const resolvedLogo=resolveMediaUrl(String(row.logo_url||''));
  const isKingsleyShop=row.slug==='kingsley'||bareHost==='blackhole.co.ke';
  const safeLogoUrl=(resolvedLogo.startsWith('data:')&&resolvedLogo.length>65536?'':resolvedLogo)||(isKingsleyShop?'/kingsley-logo.jpg':'');
  const hasMore=cachedTotal!==null?rawProducts.length>requestedLimit:requestedOffset+slicedProducts.length<totalProducts;
  const payload={shop:{name:row.shop_name,slug:row.slug,description:row.description||'',logoUrl:safeLogoUrl,whatsappNumber:row.contact_phone||row.whatsapp_number||'',contactPhone:row.contact_phone||row.whatsapp_number||'',contactEmail:row.contact_email||'',termsAndConditions:row.terms_and_conditions||'',privacyPolicy:row.privacy_policy||'',returnPolicy:row.return_policy||'',deliveryPolicy:row.delivery_policy||'',deliveryHomeFee:Number(row.delivery_home_fee_minor||0)/100,deliveryPickupFee:Number(row.delivery_pickup_fee_minor||0)/100,cashOnDeliveryEnabled:!!row.cash_on_delivery_enabled,cashOnPickupEnabled:!!row.cash_on_pickup_enabled,faqs:Array.isArray(row.storefront_faqs)?row.storefront_faqs:[],theme:/^#[0-9a-f]{6}$/i.test(String(row.storefront_theme||''))?row.storefront_theme:'#e47a13'},products:slicedProducts.map((p:any)=>productOut(p,false)),totalProducts,nextOffset:requestedOffset+slicedProducts.length,hasMore};
  if(cacheKey){
   if(storefrontCache.size>=150){const first=storefrontCache.keys().next().value;if(first)storefrontCache.delete(first);}
   storefrontCache.set(cacheKey,{expires:Date.now()+60000,payload});
  }
  res.setHeader('Cache-Control',customHost?'private, max-age=30, stale-while-revalidate=120':'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
  return send(res,200,payload);
 }catch(error:any){
  console.error('storefront API error',error);
  res.setHeader('Cache-Control','no-store');
  return send(res,500,{error:error?.message==='DB_CONFIG'?'Storefront database is not configured':'Could not load shop'});
 }
}
