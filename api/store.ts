import crypto from 'node:crypto';
import { ensureRuntimeSchema, getDb, hasDatabaseConfig } from '../server/db.js';
import { quoteUsdInKes, initializeCentralPaystack, getSellerPaystackCredentials, getCentralPaystackCredentials, extractPaystackFailureReason, logPaymentCallbackFailure, sanitizeReturnOrigin, resolveTenantPaystackCallbackUrl } from '../server/paystack.js';
import { sendTransactionalEmail, sendTenantTransactionalEmail, sendUsingResendConfig, brandedEmail, encryptTenantEmailConfig, decryptTenantEmailConfig, escapeEmailHtml } from '../server/email.js';

// Keep a stack trace for legacy URL parser warnings so the originating dependency
// can be identified and upgraded instead of hiding the warning.
const warningProcess:any=process;
if(!warningProcess.__dasnetDep0169Trace){
 warningProcess.__dasnetDep0169Trace=true;
 process.on('warning',(warning:any)=>{if(warning?.code==='DEP0169')console.warn('DASNET DEP0169 origin trace',warning.stack||warning.message);});
}

const env=(k:string)=>(process.env[k]||'').trim();
const send=(res:any,s:number,b:unknown)=>res.status(s).json(b);
const hash=(s:string)=>crypto.createHash('sha256').update(s).digest('hex');
function credentialsKey():Buffer{const raw=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,'hex'):Buffer.from(raw,'base64');if(key.length!==32)throw Error('Credential encryption is not configured correctly.');return key;}
function encryptPrivate(value:any){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',credentialsKey(),iv),data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return {v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};}
function decryptPrivate(blob:any){if(!blob?.iv||!blob?.tag||!blob?.data)return {};const decipher=crypto.createDecipheriv('aes-256-gcm',credentialsKey(),Buffer.from(blob.iv,'base64'));decipher.setAuthTag(Buffer.from(blob.tag,'base64'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(blob.data,'base64')),decipher.final()]).toString('utf8'));}
async function sendKycOtp(phone:string,code:string){
 const key=env('SMS_OTS_API_TOKEN')||env('OTS_API_TOKEN'),senderRaw=env('SMS_OTS_SENDER_ID')||env('SENDER_ID'),senders=[...new Set(senderRaw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
 if(!key||senders.length!==1)throw Error('SMS verification is not configured.');
 const response=await fetch('https://sms.ots.co.ke/api/v3/sms/send',{method:'POST',headers:{Authorization:'Bearer '+key,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({recipient:phone,sender_id:senders[0],type:'plain',message:'DASMARKET card KYC phone verification code: '+code+'. Expires in 10 minutes. Never share this code.'}),signal:AbortSignal.timeout(12000)});
 const body:any=await response.json().catch(()=>({}));if(!response.ok||body?.status===false||body?.success===false||body?.error)throw Error('Could not send verification SMS. Try again later.');
}


const db=()=>getDb();
function token(req:any){const c=String(req.headers.cookie||'').split(';').map((s:string)=>s.trim()).find((s:string)=>s.startsWith('das_session='));try{return c?decodeURIComponent(c.slice(12)):''}catch{return ''}}
async function buyerSession(sql:any,req:any,tenantId:string){
 // Expire customer moderation only within the tenant whose buyer session is being checked.
 await sql`UPDATE public.store_customers SET is_banned=false,ban_reason=NULL,banned_until=NULL,updated_at=now() WHERE tenant_id=${tenantId} AND is_banned=true AND banned_until IS NOT NULL AND banned_until<=now()`;
 const rawBuyer=String(req.headers.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith('das_buyer_auth='));let buyerAuth='';try{buyerAuth=rawBuyer?decodeURIComponent(rawBuyer.slice('das_buyer_auth='.length)):''}catch{}
 const global=buyerAuth||token(req);
 if(global){
  const rows=await sql`SELECT c.id,c.user_id,c.full_name,c.phone,c.email,c.address FROM public.auth_sessions s JOIN public.store_customers c ON c.user_id=s.user_id AND c.tenant_id=${tenantId} WHERE s.token_hash=${hash(global)} AND s.expires_at>now() AND c.is_banned=false AND (c.banned_until IS NULL OR c.banned_until<=now()) LIMIT 1`;
  return rows[0]||null;
 }
 const raw=String(req.headers.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith('das_buyer_session='));let legacy='';try{legacy=raw?decodeURIComponent(raw.slice('das_buyer_session='.length)):''}catch{}
 if(!legacy)return null;
 const rows=await sql`SELECT c.id,c.user_id,c.full_name,c.phone,c.email,c.address FROM public.store_customer_sessions s JOIN public.store_customers c ON c.id=s.customer_id AND c.tenant_id=s.tenant_id WHERE s.tenant_id=${tenantId} AND s.token_hash=${hash(legacy)} AND s.expires_at>now() AND c.user_id IS NOT NULL AND c.is_banned=false AND (c.banned_until IS NULL OR c.banned_until<=now()) LIMIT 1`;
 return rows[0]||null;
}
async function seller(sql:any,req:any){
 const t=token(req);if(!t)return null;
 const identity=await sql`SELECT m.tenant_id FROM public.auth_sessions ss JOIN public.memberships m ON m.user_id=ss.user_id WHERE ss.token_hash=${hash(t)} AND ss.expires_at>now() AND (SELECT count(*) FROM public.memberships mx WHERE mx.user_id=m.user_id)=1 ORDER BY m.created_at LIMIT 1`;
 if(!identity.length)return null;
 await sql`UPDATE public.tenants t SET status='past_due',updated_at=now() WHERE t.id=${identity[0].tenant_id} AND t.status IN ('trial','active') AND EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.tenant_id=t.id AND ((s.status='trialing' AND COALESCE(s.trial_ends_at,s.current_period_end)<=now()) OR (s.status='active' AND s.current_period_end<=now())))`;
 const rows=await sql`SELECT u.id AS user_id,u.display_name AS personal_name,m.tenant_id,t.slug,t.name AS shop_name,t.status AS shop_status,m.role,si.description AS shop_description FROM public.auth_sessions ss JOIN public.users u ON u.id=ss.user_id JOIN public.memberships m ON m.user_id=u.id JOIN public.tenants t ON t.id=m.tenant_id LEFT JOIN public.sites si ON si.tenant_id=t.id WHERE ss.token_hash=${hash(t)} AND ss.expires_at>now() AND t.status IN ('trial','active','past_due') AND (SELECT count(*) FROM public.memberships mx WHERE mx.user_id=u.id)=1 ORDER BY m.created_at LIMIT 1`;
 return rows[0]||null;
}
async function productCapacity(sql:any,tenantId:string,requested:number){
 const subs=await sql`SELECT s.status,s.trial_ends_at,s.current_period_end,p.features FROM public.subscriptions s JOIN public.subscription_plans p ON p.id=s.plan_id WHERE s.tenant_id=${tenantId} ORDER BY s.created_at DESC LIMIT 1`;
 const sub=subs[0];
 if(!sub){await sql`UPDATE public.tenants SET status='past_due',updated_at=now() WHERE id=${tenantId} AND status IN ('trial','active')`;return {ok:false,error:'Your shop has no active subscription or free trial. Choose a plan to continue.',code:'SUBSCRIPTION_REQUIRED'};}
 const expiry=sub.status==='trialing'?sub.trial_ends_at:sub.status==='active'?sub.current_period_end:null;
 if(!['trialing','active'].includes(String(sub.status))||!expiry||new Date(expiry).getTime()<=Date.now()){
  await sql`UPDATE public.tenants SET status='past_due',updated_at=now() WHERE id=${tenantId} AND status IN ('trial','active')`;
  return {ok:false,error:'Your free trial or subscription has expired. Choose a paid plan to reconnect your shop.',code:'SUBSCRIPTION_EXPIRED'};
 }
 const rawLimit=sub.features?.product_limit,limit=rawLimit===undefined||rawLimit===null?50:Number(rawLimit);
 if(!Number.isInteger(limit)||limit<0)return {ok:false,error:'This subscription plan has an invalid product limit. Contact DASMARKET support.',code:'INVALID_PRODUCT_LIMIT'};
 const countRows=await sql`SELECT count(*)::int AS total FROM public.products WHERE tenant_id=${tenantId}`;
 const total=Number(countRows[0]?.total||0);
 if(limit>0&&total+requested>limit)return {ok:false,error:'You have reached your '+limit+'-product limit ('+total+' currently listed). Upgrade your subscription to add more products.',code:'PRODUCT_LIMIT_REACHED',limit,total,requested};
 return {ok:true,limit,total,requested};
}
async function audit(sql:any,tenantId:string,actorId:string,action:string,type:string,id:string|null,metadata:any={}){await sql`INSERT INTO public.audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES(${tenantId},${actorId},${action},${type},${id},${JSON.stringify(metadata)}::jsonb)`}
async function notifyBuyer(sql:any,tenantId:string,buyerPhone:string,orderId:string|null,type:string,title:string,detail:string,complaintId:string|null=null){
 if(!buyerPhone)return;
 const inserted=await sql`INSERT INTO public.buyer_notifications(tenant_id,buyer_phone,order_id,complaint_id,notification_type,title,detail) VALUES(${tenantId},${buyerPhone},${orderId},${complaintId},${type},${title},${detail}) RETURNING id`;
 if(type==='chat_message'&&orderId){
  try{
   await ensureRuntimeSchema(sql);
   const rows=await sql`SELECT o.order_number,o.customer_name,o.customer_email,t.name AS shop_name,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,'')) AS seller_email FROM public.orders o JOIN public.tenants t ON t.id=o.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE o.id=${orderId} AND o.tenant_id=${tenantId} LIMIT 1`;
   const order=rows[0];
   if(order?.customer_email){
    const mail=brandedEmail(String(order.shop_name||'Your shop'),title,detail,{'Order number':String(order.order_number||'')});
    await sendTenantTransactionalEmail(sql,tenantId,{to:String(order.customer_email),subject:title+' — '+String(order.order_number||''),...mail,idempotencyKey:'buyer-notification-'+String(inserted[0]?.id||orderId)});
   }
  }catch(error:any){console.error('Buyer activity email failed',String(error?.message||error).slice(0,200));}
 }
}
async function notifyOrderBuyer(sql:any,tenantId:string,orderId:string,type:string,title:string,detail:string){const rows=await sql`SELECT customer_phone FROM public.orders WHERE id=${orderId} AND tenant_id=${tenantId} LIMIT 1`;if(rows.length)await notifyBuyer(sql,tenantId,rows[0].customer_phone,orderId,type,title,detail);}
async function orderEmailItems(sql:any,tenantId:string,orderId:string){
 const rows=await sql`SELECT oi.product_name,oi.quantity,oi.line_total_minor,oi.unit_price_minor,p.images FROM public.order_items oi LEFT JOIN public.products p ON p.id=oi.product_id AND p.tenant_id=oi.tenant_id WHERE oi.tenant_id=${tenantId} AND oi.order_id=${orderId} ORDER BY oi.created_at ASC LIMIT 8`;
 return rows.map((row:any)=>{
  let images:any[]=Array.isArray(row.images)?row.images:[];
  if(typeof row.images==='string'){try{const parsed=JSON.parse(row.images);images=Array.isArray(parsed)?parsed:[]}catch{images=[]}}
  const first=images[0],raw=typeof first==='string'?first:String(first?.url||first?.src||first?.publicUrl||first?.public_url||first?.key||first?.path||'');
  const imageUrl=raw.startsWith('neon-object:')?storageUrl(raw.slice(12),'GET'):raw.startsWith('s3://')?storageUrl(raw.slice(5).replace('documents/',''),'GET'):(raw.startsWith('https://')||raw.startsWith('http://'))?raw:'';
  const total=(Number(row.line_total_minor??(Number(row.unit_price_minor||0)*Number(row.quantity||1)))/100).toLocaleString('en-KE',{style:'currency',currency:'KES'});
  return {name:String(row.product_name||'Product'),quantity:Math.max(1,Number(row.quantity)||1),lineTotal:total,imageUrl};
 });
}
function shopEmailOrderUrl(slug:string,orderNumber:string,seller=false){
 const host=String(slug||'').toLowerCase().replace(/[^a-z0-9-]/g,'');
 if(!host)return 'https://dasmarket.co.ke';
 const base='https://'+host+'.dasmarket.co.ke';
 return seller?'https://dasmarket.co.ke/dashboard/'+encodeURIComponent(orderNumber):base+'/order-detail?order='+encodeURIComponent(orderNumber);
}

async function reserveInventory(sql:any,paymentId:string){
 try{await sql`SELECT public.reserve_inventory_for_payment(${paymentId})`;}catch(error:any){if(String(error?.message||'').includes('OUT_OF_STOCK'))throw Error('OUT_OF_STOCK');throw error;}
}
async function releaseInventory(sql:any,paymentId:string){await sql`SELECT public.release_inventory_reservations(${paymentId})`;}
async function verifyInventoryCronOidc(token:string){
 try{
  const parts=token.split('.');if(parts.length!==3)return false;
  const header=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  if(header.alg!=='RS256'||!header.kid)return false;
  const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud],now=Math.floor(Date.now()/1000);
  if(claims.iss!=='https://token.actions.githubusercontent.com'||!aud.includes('dasnet-inventory-reconciliation'))return false;
  if(String(claims.repository||'').toLowerCase()!=='zenkaak/dass'||claims.ref!=='refs/heads/main')return false;
  if(String(claims.workflow_ref||'').toLowerCase()!=='zenkaak/dass/.github/workflows/reconcile-inventory.yml@refs/heads/main')return false;
  if(String(claims.repository_id||'')!=='1438529271'||String(claims.repository_owner_id||'')!=='262563148')return false;
  if(!Number.isFinite(claims.exp)||claims.exp<now-15||!Number.isFinite(claims.iat)||claims.iat>now+30)return false;
  const response=await fetch('https://token.actions.githubusercontent.com/.well-known/jwks',{headers:{'Accept':'application/json'}});
  if(!response.ok)return false;
  const jwks=await response.json() as any,jwk=(jwks.keys||[]).find((key:any)=>key.kid===header.kid&&key.kty==='RSA');
  if(!jwk)return false;
  const publicKey=crypto.createPublicKey({key:jwk,format:'jwk'});
  return crypto.verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),publicKey,Buffer.from(parts[2],'base64url'));
 }catch{return false;}
}
async function reconcilePaymentJob(sql:any,jobId:string){
 try{
  const result=await sql`WITH claimed AS (UPDATE public.payment_reconciliation_jobs SET status='completed',attempts=attempts+1,processed_at=now(),updated_at=now(),last_error=NULL WHERE id=${jobId} AND status='pending' RETURNING id,tenant_id,order_id,payment_id), order_update AS (UPDATE public.orders o SET status='confirmed',updated_at=now() FROM claimed j JOIN public.payments p ON p.id=j.payment_id WHERE o.id=j.order_id AND o.tenant_id=j.tenant_id AND o.status='pending' AND COALESCE(p.provider_result->>'inventoryIssue','')='' RETURNING o.id), payment_notice AS (INSERT INTO public.buyer_notifications(tenant_id,buyer_phone,order_id,notification_type,title,detail) SELECT j.tenant_id,o.customer_phone,j.order_id,'payment_update',CASE WHEN COALESCE(p.provider_result->>'inventoryIssue','')<>'' THEN 'Payment received — stock review required' ELSE 'Payment confirmed' END,CASE WHEN COALESCE(p.provider_result->>'inventoryIssue','')<>'' THEN 'Your M-PESA payment was confirmed, but stock changed during checkout. The shop must review availability before dispatch.' ELSE 'Your M-PESA payment was confirmed.' END FROM claimed j JOIN public.orders o ON o.id=j.order_id AND o.tenant_id=j.tenant_id JOIN public.payments p ON p.id=j.payment_id WHERE NULLIF(o.customer_phone,'') IS NOT NULL RETURNING id), order_notice AS (INSERT INTO public.buyer_notifications(tenant_id,buyer_phone,order_id,notification_type,title,detail) SELECT j.tenant_id,o.customer_phone,j.order_id,'order_update','Order confirmed','Your order has been confirmed by the shop.' FROM claimed j JOIN public.orders o ON o.id=j.order_id AND o.tenant_id=j.tenant_id JOIN public.payments p ON p.id=j.payment_id WHERE NULLIF(o.customer_phone,'') IS NOT NULL AND COALESCE(p.provider_result->>'inventoryIssue','')='' RETURNING id), coupon_update AS (UPDATE public.store_coupons c SET used_count=c.used_count+1,updated_at=now() FROM claimed j JOIN public.orders o ON o.id=j.order_id AND o.tenant_id=j.tenant_id JOIN public.payments p ON p.id=j.payment_id WHERE o.coupon_code IS NOT NULL AND c.tenant_id=j.tenant_id AND c.code=o.coupon_code AND COALESCE(p.provider_result->>'inventoryIssue','')='' RETURNING c.id), callback_update AS (UPDATE public.payment_configs pc SET callback_verified_at=now() FROM claimed j WHERE pc.tenant_id=j.tenant_id RETURNING pc.tenant_id) SELECT (SELECT COUNT(*) FROM claimed)::integer AS claimed,(SELECT COUNT(*) FROM order_update)::integer AS orders_updated,(SELECT COUNT(*) FROM payment_notice)::integer AS payment_notifications,(SELECT COUNT(*) FROM order_notice)::integer AS order_notifications,(SELECT COUNT(*) FROM coupon_update)::integer AS coupons_updated,(SELECT COUNT(*) FROM callback_update)::integer AS configs_updated`;
  const claimed=Number(result[0]?.claimed||0)>0;
  if(claimed){
   try{
    await ensureRuntimeSchema(sql);
    const details=await sql`SELECT j.tenant_id,j.order_id,o.order_number,o.customer_name,o.customer_email,o.total_minor,p.provider_receipt,t.name AS shop_name,t.slug AS shop_slug,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,''),NULLIF(ec.reply_to_email,'')) AS seller_email FROM public.payment_reconciliation_jobs j JOIN public.orders o ON o.id=j.order_id AND o.tenant_id=j.tenant_id JOIN public.payments p ON p.id=j.payment_id AND p.tenant_id=j.tenant_id JOIN public.tenants t ON t.id=j.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE j.id=${jobId} LIMIT 1`;
    const order=details[0];
    const name=String(order?.customer_name||'Customer'),shop=String(order?.shop_name||'the shop'),number=String(order?.order_number||''),amount=(Number(order?.total_minor||0)/100).toLocaleString('en-KE',{style:'currency',currency:'KES'}),receipt=String(order?.provider_receipt||''),emailItems=await orderEmailItems(sql,String(order.tenant_id||''),String(order.order_id||'')),shopSlug=String(order?.shop_slug||'');
    if(order?.customer_email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(order.customer_email))){
     const message=brandedEmail(shop,'Payment confirmed','Your payment has been successfully confirmed. You can review the order summary and follow delivery updates using the secure link below.',{'Order number':number,'Total paid':amount,...(receipt?{'M-PESA receipt':receipt}:{})},{items:emailItems,buttonLabel:'View my order',buttonUrl:shopEmailOrderUrl(shopSlug,number)});
     await sendTenantTransactionalEmail(sql,String(order.tenant_id||''),{to:String(order.customer_email),subject:'Payment confirmed — order '+number,...message,idempotencyKey:'order-payment-confirmed-'+number});
    }
    if(order?.seller_email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(order.seller_email))){
     const sellerMail=brandedEmail(shop,'Payment received','A customer’s payment has been confirmed. Review the order details and proceed with fulfilment from your seller dashboard.',{'Order number':number,'Customer':name,'Amount received':amount,...(receipt?{'M-PESA receipt':receipt}:{})},{items:emailItems,buttonLabel:'Open order',buttonUrl:shopEmailOrderUrl(shopSlug,number,true)});
     await sendTenantTransactionalEmail(sql,String(order.tenant_id||''),{to:String(order.seller_email),subject:'Payment received — order '+number,...sellerMail,idempotencyKey:'seller-order-payment-confirmed-'+number});
    }
   }catch(emailError:any){console.error('Order confirmation email could not be sent',String(emailError?.message||emailError).slice(0,240));}
  }
  return claimed;
 }catch(error:any){
  const message=String(error?.message||'Reconciliation failed').slice(0,1000);
  await sql`UPDATE public.payment_reconciliation_jobs SET attempts=attempts+1,last_error=${message},updated_at=now() WHERE id=${jobId} AND status='pending'`;
  throw error;
 }
}
const slugify=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70);
function normalizePhone(value:any){
 let p=String(value||'').trim().replace(/[\s().-]/g,'');
 if(/^0[17]\d{8}$/.test(p))p='+254'+p.slice(1);
 else if(/^254[17]\d{8}$/.test(p))p='+'+p;
 return /^\+254[17]\d{8}$/.test(p)?p:'';
}
function decryptBundle(blob:any,key:string,kind:'seller'|'platform') {
 const raw=/^[0-9a-f]{64}$/i.test(key)?Buffer.from(key,'hex'):Buffer.from(key,'base64');
 if(raw.length!==32)throw Error('Credential encryption key is invalid.');
 const iv=Buffer.from(blob.iv||'','base64'),tag=Buffer.from(blob.tag||'','base64'),data=Buffer.from(kind==='seller'?(blob.ciphertext||''):(blob.data||''),'base64');
 const d=crypto.createDecipheriv('aes-256-gcm',raw,iv);d.setAuthTag(tag);
 return JSON.parse(Buffer.concat([d.update(data),d.final()]).toString('utf8'));
}
const darajaTokenCache=new Map<string,{accessToken:string,expiresAt:number}>();
async function darajaToken(c:any){
 const host=c.environment==='sandbox'?'https://sandbox.safaricom.co.ke':'https://api.safaricom.co.ke';
 const auth=Buffer.from(c.consumerKey+':'+c.consumerSecret).toString('base64');
 const cacheKey=hash(host+':'+auth),cached=darajaTokenCache.get(cacheKey);
 if(cached&&cached.expiresAt>Date.now()+30000)return {host,accessToken:cached.accessToken};
 let lastError:any=null;
 // OAuth is a safe GET: retry short-lived DNS/socket/5xx failures before starting STK.
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const r=await fetch(host+'/oauth/v1/generate?grant_type=client_credentials',{headers:{Authorization:'Basic '+auth,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   const raw=await r.text();let d:any={};try{d=raw?JSON.parse(raw):{};}catch{throw Error('Daraja authentication returned an unreadable response (HTTP '+r.status+').');}
   if(r.ok&&d.access_token){
    const expiresIn=Math.max(60,Number(d.expires_in)||3600);
    if(darajaTokenCache.size>200)darajaTokenCache.clear();
    darajaTokenCache.set(cacheKey,{accessToken:String(d.access_token),expiresAt:Date.now()+Math.max(30,expiresIn-60)*1000});
    return {host,accessToken:d.access_token};
   }
   const message=String(d.error_description||d.errorMessage||d.error||'');
   if(r.status>=500&&attempt<3){lastError=Error('Daraja OAuth temporarily unavailable (HTTP '+r.status+').');continue;}
   throw Error(message||'Daraja authentication failed (HTTP '+r.status+'). Check the selected credentials and environment.');
  }catch(error:any){
   lastError=error;
   const msg=String(error?.message||error);
   const transient=error?.name==='AbortError'||error?.name==='TimeoutError'||error?.name==='TypeError'||/fetch failed|socket|network|timed out|ECONNRESET|EAI_AGAIN|ENOTFOUND/i.test(msg);
   if(!transient||attempt===3)break;
   await new Promise(resolve=>setTimeout(resolve,250*attempt));
  }
 }
 console.error('Daraja OAuth request exhausted transient retries',{error:String(lastError?.message||lastError)});
 throw Error('M-PESA connection is temporarily unavailable. Please try again in a moment.');
}
function isAmbiguousStkSubmission(error:any){const message=String(error?.message||error);return error?.name==='AbortError'||error?.name==='TimeoutError'||error?.name==='TypeError'||/fetch failed|socket|network|timed out|ECONNRESET|EAI_AGAIN|ENOTFOUND/i.test(message)}
function darajaPassword(shortcode:string,passkey:string,stamp:string){return Buffer.from(shortcode+passkey+stamp).toString('base64')}

const storageEnv=(k:string)=>(process.env[k]||'').trim();
const fileTypes:any={pdf:{mime:'application/pdf',ext:'pdf'},doc:{mime:'application/msword',ext:'doc'},docx:{mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',ext:'docx'},xls:{mime:'application/vnd.ms-excel',ext:'xls'},xlsx:{mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',ext:'xlsx'},txt:{mime:'text/plain',ext:'txt'},jpg:{mime:'image/jpeg',ext:'jpg'},jpeg:{mime:'image/jpeg',ext:'jpeg'},png:{mime:'image/png',ext:'png'},webp:{mime:'image/webp',ext:'webp'}};
function awsEncode(s:string){return encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}
function hmac(key:any,value:string,encoding?:any){return crypto.createHmac('sha256',key).update(value).digest(encoding)}
export function storageUrl(key:string,method:'PUT'|'GET',mime='application/octet-stream'){
 const endpoint=storageEnv('AWS_ENDPOINT_URL_S3'),access=storageEnv('AWS_ACCESS_KEY_ID'),secret=storageEnv('AWS_SECRET_ACCESS_KEY'),configuredRegion=storageEnv('AWS_REGION'),bucket=storageEnv('NEON_STORAGE_BUCKET')||'documents';
 if(!endpoint||!access||!secret)throw Error('ATTACHMENT_STORAGE_CONFIG');
 const host=new URL(endpoint).host,endpointRegion=host.match(/\.([a-z]{2}-[a-z]+-\d)\.aws\.neon\.tech$/)?.[1],region=endpointRegion||configuredRegion||'us-east-2',bucketTime=method==='GET'?Math.floor(Date.now()/600000)*600000:Date.now(),now=new Date(bucketTime),amz=now.toISOString().slice(0,19).replace(/[-:T]/g,'')+'Z',day=amz.slice(0,8),scope=day+'/'+region+'/s3/aws4_request',path='/'+bucket+'/'+key.split('/').map(awsEncode).join('/');
 const params:any={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':access+'/'+scope,'X-Amz-Date':amz,'X-Amz-Expires':method==='GET'?'3600':'300','X-Amz-SignedHeaders':'host'};
 const canonicalQuery=Object.keys(params).sort().map(k=>awsEncode(k)+'='+awsEncode(params[k])).join('&');
 const canonical=[method,path,canonicalQuery,'host:'+host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
 const toSign=['AWS4-HMAC-SHA256',amz,scope,crypto.createHash('sha256').update(canonical).digest('hex')].join('\n');
 const kDate=hmac('AWS4'+secret,day),kRegion=hmac(kDate,region),kService=hmac(kRegion,'s3'),kSigning=hmac(kService,'aws4_request'),signature=hmac(kSigning,toSign,'hex');
 return endpoint.replace(/\/$/,'')+path+'?'+canonicalQuery+'&X-Amz-Signature='+signature;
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
function normalizeTenantMediaRef(value:string,tenantId:string){
 const raw=String(value||'').trim();
 if(!raw)return '';
 if(raw.startsWith('neon-object:'))return raw;
 try{
  const endpoint=storageEnv('AWS_ENDPOINT_URL_S3'),bucket=storageEnv('NEON_STORAGE_BUCKET')||'documents';
  if(endpoint&&raw.includes('X-Amz-Signature=')){
   const parsed=new URL(raw),endpointUrl=new URL(endpoint),basePath=endpointUrl.pathname.replace(/\/$/,''),bucketPrefix=basePath+'/'+bucket+'/',prefix=bucketPrefix+tenantId+'/';
   if(parsed.host===endpointUrl.host&&parsed.pathname.startsWith(prefix)){
    const key=decodeURIComponent(parsed.pathname.slice(bucketPrefix.length));
    if(key.startsWith(tenantId+'/'))return 'neon-object:'+key;
   }
  }
 }catch{}
 return raw;
}
function safeFileName(s:string){return s.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,120)||'attachment'}
function validFileSignature(bytes:Buffer,mime:string){
 if(mime==='application/pdf')return bytes.subarray(0,5).toString('ascii')==='%PDF-';
 if(mime==='image/jpeg')return bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(mime==='image/png')return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(mime==='image/webp')return bytes.length>=12&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
 if(mime==='application/msword'||mime==='application/vnd.ms-excel')return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
 if(mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'||mime==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')return bytes.length>=4&&bytes[0]===0x50&&bytes[1]===0x4b;
 if(mime==='text/plain')return !bytes.includes(0);
 return false;
}
async function validateAttachmentObject(objectKey:string,mime:string,expectedSize:number){
 const downloaded=await fetch(storageUrl(objectKey,'GET'));
 if(!downloaded.ok)throw Error('ATTACHMENT_OBJECT_UNAVAILABLE');
 const declaredLength=Number(downloaded.headers.get('content-length')||0);
 if(declaredLength>10485760||(declaredLength>0&&declaredLength!==expectedSize))throw Error('ATTACHMENT_SIZE_MISMATCH');
 const bytes=Buffer.from(await downloaded.arrayBuffer());
 if(bytes.length!==expectedSize||bytes.length<1||bytes.length>10485760)throw Error('ATTACHMENT_SIZE_MISMATCH');
 if(!validFileSignature(bytes,mime))throw Error('ATTACHMENT_CONTENT_MISMATCH');
}
function timestamp(){const d=new Date();return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,'0')+String(d.getUTCDate()).padStart(2,'0')+String(d.getUTCHours()).padStart(2,'0')+String(d.getUTCMinutes()).padStart(2,'0')+String(d.getUTCSeconds()).padStart(2,'0')}
async function startStk(c:any,order:any,phone:string,amount:number,reference:string,callbackUrl:string){
 const {host,accessToken}=await darajaToken(c),stamp=timestamp(),shortcode=String(c.shortcode),type=c.accountType;
 const payload:any={BusinessShortCode:shortcode,Password:darajaPassword(shortcode,c.passkey,stamp),Timestamp:stamp,TransactionType:type,Amount:Math.max(1,Math.round(amount)),PartyA:phone.replace('+',''),PartyB:String(c.partyB||shortcode),PhoneNumber:phone.replace('+',''),CallBackURL:callbackUrl,AccountReference:String(reference).slice(0,12),TransactionDesc:'Order '+order.order_number};
 const r=await fetch(host+'/mpesa/stkpush/v1/processrequest',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
 const raw=await r.text();let d:any={};try{d=raw?JSON.parse(raw):{};}catch{throw Error('Safaricom returned an unreadable STK response (HTTP '+r.status+'). Check your M-PESA messages before retrying.');}
 if(!r.ok||!d.CheckoutRequestID||String(d.ResponseCode)!=='0')throw Error(d.errorMessage||d.ResponseDescription||'Safaricom did not accept the STK request (HTTP '+r.status+').');
 return {checkoutId:d.CheckoutRequestID,merchantRequestId:d.MerchantRequestID,response:d};
}
async function verifyStk(c:any,checkoutId:string){
 const {host,accessToken}=await darajaToken(c),stamp=timestamp(),shortcode=String(c.shortcode);
 const payload={BusinessShortCode:shortcode,Password:darajaPassword(shortcode,c.passkey,stamp),Timestamp:stamp,CheckoutRequestID:checkoutId};
 const r=await fetch(host+'/mpesa/stkpushquery/v1/query',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
 const d:any=await r.json();if(!r.ok||String(d.ResponseCode)!=='0')throw Error('Safaricom payment verification query failed.');
 return d;
}
function paymentDarajaCredentials(p:any,key:string){
 const method=p.provider_result?.paymentMethod==='paybill'?'paybill':'till';
 const sellerBundle=p.encrypted_credentials?.ciphertext?decryptBundle(p.encrypted_credentials,key,'seller'):null;
 const seller=sellerBundle?.credentialsByType?.[method]||(sellerBundle?.consumerKey?{...sellerBundle,shortcode:p.shortcode,environment:p.environment}:null);
 if(seller?.consumerKey&&seller?.consumerSecret&&seller?.passkey)return {...seller,shortcode:seller.shortcode||p.shortcode,environment:seller.environment||p.environment};
 if(p.central_credentials?.data){const central=decryptBundle(p.central_credentials,key,'platform');return {...central,shortcode:p.central_shortcode,environment:p.central_environment};}
 throw Error('Daraja verification credentials are unavailable.');
}
function productOut(p:any,includeMetadata=false){
 const raw=Array.isArray(p.images)?p.images:[];
 const images=raw.map((item:any)=>{
  const value=typeof item==='string'?item:String(item?.url||item?.src||item?.publicUrl||item?.public_url||item?.key||item?.path||'');
  return resolveMediaUrl(value);
 }).filter(Boolean);
 return {id:p.id,name:p.name,description:p.description,images,imageUrl:images[0]||'',category:String(p.metadata?.category||(p.product_type==='data_bundle'?'Data bundles':p.product_type==='digital'?'Digital products':'Shop products')),parentCategory:String(p.metadata?.parent_category||''),condition:String(p.metadata?.condition||''),variants:Array.isArray(p.metadata?.variants)?p.metadata.variants:[],spotlight:Boolean(p.metadata?.spotlight),testProduct:Boolean(p.metadata?.test_product),type:p.product_type,price:Number(p.price_minor)/100,currency:p.currency,stockQuantity:p.stock_quantity,active:p.is_active,sku:p.sku||'',ratingAverage:Number(p.rating_average||0),ratingCount:Number(p.rating_count||0),...(includeMetadata?{metadata:p.metadata||{}}:{})};
}
let buyerCartTableReady=false;
async function ensureBuyerCartTable(sql:any){
 if(buyerCartTableReady)return;
 await sql`CREATE TABLE IF NOT EXISTS public.buyer_cart_items (buyer_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 99),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY (buyer_user_id, tenant_id, product_id))`;
 await sql`CREATE INDEX IF NOT EXISTS buyer_cart_tenant_user_idx ON public.buyer_cart_items(tenant_id, buyer_user_id, updated_at DESC)`;
 buyerCartTableReady=true;
}
function isTrustedSameOriginPost(req:any){
 const originHeader=String(req.headers.origin||'').trim();
 if(!originHeader)return true;
 try{
  const parsedOrigin=new URL(originHeader);
  const originHost=parsedOrigin.host.toLowerCase();
  const rawExpected=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().toLowerCase();
  if(!rawExpected)return false;
  const proto=parsedOrigin.protocol==='http:'&&(rawExpected.startsWith('localhost')||rawExpected.startsWith('127.0.0.1'))?'http:':'https:';
  const expectedHost=new URL(`${proto}//${rawExpected}`).host.toLowerCase();
  return Boolean(originHost&&expectedHost&&originHost===expectedHost);
 }catch{return false;}
}
async function readBuyerCart(sql:any,userId:string,tenantId:string){
 await ensureBuyerCartTable(sql);
 await sql`DELETE FROM public.buyer_cart_items c WHERE c.buyer_user_id=${userId} AND c.tenant_id=${tenantId} AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id=c.product_id AND p.tenant_id=c.tenant_id AND p.is_active=true AND (p.stock_quantity IS NULL OR p.stock_quantity>0))`;
 const rows=await sql`SELECT c.quantity,p.id,p.name,p.description,p.product_type,p.price_minor,p.currency,p.stock_quantity,p.is_active,p.images,p.metadata,p.sku FROM public.buyer_cart_items c JOIN public.products p ON p.id=c.product_id AND p.tenant_id=c.tenant_id WHERE c.buyer_user_id=${userId} AND c.tenant_id=${tenantId} AND p.is_active=true AND (p.stock_quantity IS NULL OR p.stock_quantity>0) ORDER BY c.created_at ASC,c.product_id ASC`;
 const cart:Record<string,number>={},items:Array<{product:any;quantity:number}>=[];
 for(const r of rows){
  const maxStock=r.stock_quantity===null||r.stock_quantity===undefined?99:Math.max(1,Number(r.stock_quantity));
  const quantity=Math.max(1,Math.min(99,maxStock,Number(r.quantity)||1));
  cart[String(r.id)]=quantity;
  items.push({product:productOut(r),quantity});
 }
 return {cart,items};
}
export default async function handler(req:any,res:any){
 res.setHeader('Cache-Control','no-store');
 if(!['GET','POST','DELETE'].includes(req.method)){res.setHeader('Allow','GET, POST, DELETE');return send(res,405,{error:'Method not allowed'});}
 let action='';
 try{
  action=String(req.query?.action||req.body?.action||'');
  if(req.method!=='GET'&&!hasDatabaseConfig())return send(res,503,{error:'Database connection is not configured. Set DATABASE_URL or POSTGRES_URL.'});
  const sql=db();
  const requestedShopSlug=String(req.method==='GET'?req.query?.slug:(req.body?.slug||req.query?.slug)||'').toLowerCase().trim();
  if(requestedShopSlug)await sql`UPDATE public.tenants t SET status='past_due',updated_at=now() WHERE t.slug=${requestedShopSlug} AND t.status IN ('trial','active') AND EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.tenant_id=t.id AND ((s.status='trialing' AND COALESCE(s.trial_ends_at,s.current_period_end)<=now()) OR (s.status='active' AND s.current_period_end<=now())))`;
  if(['buyer-account-data','buyer-delivery-preference','buyer-follow-shop','buyer-wishlist','buyer-newsletter','buyer-close-account','buyer-cart'].includes(action)){
   const b=req.body||{},slug=String(req.method==='GET'?req.query?.slug:b.slug||'').toLowerCase().trim();
   const shops=await sql`SELECT id,slug,name FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const buyer=await buyerSession(sql,req,shops[0].id);if(!buyer)return send(res,401,{error:'Sign in to manage your buyer account.'});
   const userId=buyer.user_id;if(!userId)return send(res,403,{error:'This legacy buyer session must be refreshed. Sign in again to continue.'});
   if(action==='buyer-cart'){
    if(req.method==='GET'){
     if(!hasDatabaseConfig())return send(res,200,{ok:true,cart:{},items:[]});
     const payload=await readBuyerCart(sql,userId,shops[0].id);
     return send(res,200,{ok:true,...payload});
    }
    if(req.method==='DELETE'){
     if(!isTrustedSameOriginPost(req))return send(res,403,{error:'Untrusted request origin.'});
     await ensureBuyerCartTable(sql);
     await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${userId} AND tenant_id=${shops[0].id}`;
     return send(res,200,{ok:true,cart:{},items:[]});
    }
    if(req.method==='POST'){
     if(!isTrustedSameOriginPost(req))return send(res,403,{error:'Untrusted request origin.'});
     await ensureBuyerCartTable(sql);
     const mode=String(b.mode||'sync').trim().toLowerCase(),tenantId=shops[0].id;
     if(!['sync','merge','set','clear'].includes(mode))return send(res,400,{error:'Unsupported cart operation.'});
     if(mode==='clear'){
      await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${userId} AND tenant_id=${tenantId}`;
      return send(res,200,{ok:true,cart:{},items:[]});
     }
     if(mode==='set'){
      const productId=String(b.productId||'').trim(),qtyNum=Math.floor(Number(b.quantity));
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId))return send(res,400,{error:'Choose a valid product.'});
      if(!Number.isFinite(qtyNum)||qtyNum<0||qtyNum>99)return send(res,400,{error:'Invalid product quantity.'});
      if(qtyNum===0){
       await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${userId} AND tenant_id=${tenantId} AND product_id=${productId}`;
      }else{
       const ps=await sql`SELECT id,stock_quantity FROM public.products WHERE id=${productId} AND tenant_id=${tenantId} AND is_active=true AND (stock_quantity IS NULL OR stock_quantity>0) LIMIT 1`;
       if(!ps.length)return send(res,404,{error:'Product is unavailable.'});
       const maxStock=ps[0].stock_quantity===null||ps[0].stock_quantity===undefined?99:Math.max(1,Number(ps[0].stock_quantity));
       const clamped=Math.max(1,Math.min(99,maxStock,qtyNum));
       await sql`INSERT INTO public.buyer_cart_items(buyer_user_id,tenant_id,product_id,quantity,updated_at) VALUES(${userId},${tenantId},${productId},${clamped},now()) ON CONFLICT(buyer_user_id,tenant_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity,updated_at=now()`;
      }
      return send(res,200,{ok:true,...(await readBuyerCart(sql,userId,tenantId))});
     }
     const rawItems=Array.isArray(b.items)?b.items:(b.cart&&typeof b.cart==='object'&&!Array.isArray(b.cart)?Object.entries(b.cart).map(([productId,quantity])=>({productId,quantity})):[]);
     const itemMap=new Map<string,number>();
     for(const entry of rawItems.slice(0,100)){
      const productId=String(entry?.productId||entry?.id||'').trim();
      const qty=Math.floor(Number(entry?.quantity));
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId))continue;
      if(!Number.isFinite(qty)||qty<=0)continue;
      itemMap.set(productId,Math.min(99,(itemMap.get(productId)||0)+qty));
     }
     const sanitized=Array.from(itemMap.entries()).map(([product_id,quantity])=>({product_id,quantity}));
     const productIds=sanitized.map(x=>x.product_id);
     if(mode==='sync'){
      if(!sanitized.length){
       await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${userId} AND tenant_id=${tenantId}`;
       return send(res,200,{ok:true,cart:{},items:[]});
      }
      await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${userId} AND tenant_id=${tenantId} AND NOT (product_id = ANY(${productIds}::uuid[]))`;
      await sql`INSERT INTO public.buyer_cart_items(buyer_user_id,tenant_id,product_id,quantity,updated_at)
       SELECT ${userId},${tenantId},p.id,LEAST(99,COALESCE(p.stock_quantity,99),GREATEST(1,r.quantity)),now()
       FROM jsonb_to_recordset(${JSON.stringify(sanitized)}::jsonb) AS r(product_id uuid,quantity integer)
       JOIN public.products p ON p.id=r.product_id AND p.tenant_id=${tenantId} AND p.is_active=true AND (p.stock_quantity IS NULL OR p.stock_quantity>0)
       ON CONFLICT(buyer_user_id,tenant_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity,updated_at=now()`;
      return send(res,200,{ok:true,...(await readBuyerCart(sql,userId,tenantId))});
     }
     if(sanitized.length){
      await sql`INSERT INTO public.buyer_cart_items(buyer_user_id,tenant_id,product_id,quantity,updated_at)
       SELECT ${userId},${tenantId},p.id,LEAST(99,COALESCE(p.stock_quantity,99),GREATEST(1,r.quantity)),now()
       FROM jsonb_to_recordset(${JSON.stringify(sanitized)}::jsonb) AS r(product_id uuid,quantity integer)
       JOIN public.products p ON p.id=r.product_id AND p.tenant_id=${tenantId} AND p.is_active=true AND (p.stock_quantity IS NULL OR p.stock_quantity>0)
       ON CONFLICT(buyer_user_id,tenant_id,product_id) DO UPDATE SET quantity=LEAST(99,COALESCE((SELECT stock_quantity FROM public.products px WHERE px.id=EXCLUDED.product_id),99),public.buyer_cart_items.quantity+EXCLUDED.quantity),updated_at=now()`;
     }
     return send(res,200,{ok:true,...(await readBuyerCart(sql,userId,tenantId))});
    }
   }
   if(action==='buyer-delivery-preference'&&req.method==='GET'){
    const rows=await sql`SELECT delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,updated_at FROM public.buyer_delivery_preferences WHERE buyer_user_id=${userId} LIMIT 1`;
    const r=rows[0];return send(res,200,{preference:r?{deliveryMethod:r.delivery_method,deliveryCounty:r.delivery_county||'',deliverySubCounty:r.delivery_sub_county||'',deliveryEstate:r.delivery_estate||'',deliveryAddress:r.delivery_address||'',deliveryDirections:r.delivery_directions||'',pickupStation:r.pickup_station||'',updatedAt:r.updated_at}:null});
   }
   if(action==='buyer-delivery-preference'&&req.method==='POST'){
    const method=String(b.deliveryMethod||'').trim(),county=String(b.deliveryCounty||'').trim().slice(0,80),subCounty=String(b.deliverySubCounty||'').trim().slice(0,100),estate=String(b.deliveryEstate||'').trim().slice(0,160),address=String(b.deliveryAddress||'').trim().slice(0,300),directions=String(b.deliveryDirections||'').trim().slice(0,500),pickup=String(b.pickupStation||'').trim().slice(0,200);
    if(!['home','pickup'].includes(method))return send(res,400,{error:'Choose a valid delivery method.'});
    if(!county)return send(res,400,{error:'Select your county.'});
    if(method==='home'&&(!subCounty||!estate||!address))return send(res,400,{error:'Complete the sub-county, estate, and physical delivery address.'});
    if(method==='pickup'&&!pickup)return send(res,400,{error:'Enter your preferred pickup station or collection point.'});
    const rows=await sql`INSERT INTO public.buyer_delivery_preferences(buyer_user_id,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,updated_at) VALUES(${userId},${method},${county},${subCounty},${estate},${address},${directions||null},${pickup||null},now()) ON CONFLICT(buyer_user_id) DO UPDATE SET delivery_method=EXCLUDED.delivery_method,delivery_county=EXCLUDED.delivery_county,delivery_sub_county=EXCLUDED.delivery_sub_county,delivery_estate=EXCLUDED.delivery_estate,delivery_address=EXCLUDED.delivery_address,delivery_directions=EXCLUDED.delivery_directions,pickup_station=EXCLUDED.pickup_station,updated_at=now() RETURNING delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,updated_at`;
    const r=rows[0];return send(res,200,{ok:true,preference:{deliveryMethod:r.delivery_method,deliveryCounty:r.delivery_county,deliverySubCounty:r.delivery_sub_county,deliveryEstate:r.delivery_estate,deliveryAddress:r.delivery_address,deliveryDirections:r.delivery_directions||'',pickupStation:r.pickup_station||'',updatedAt:r.updated_at}});
   }
   if(req.method==='GET'&&action==='buyer-account-data'){
    const [follows,wishlist,newsletter,closure]=await Promise.all([
     sql`SELECT t.id,t.slug,t.name FROM public.buyer_shop_follows f JOIN public.tenants t ON t.id=f.followed_tenant_id WHERE f.buyer_user_id=${userId} AND t.status IN ('trial','active') ORDER BY f.created_at DESC LIMIT 100`,
     sql`SELECT p.id,p.name,p.price_minor,p.images,p.stock_quantity FROM public.buyer_wishlist_items w JOIN public.products p ON p.id=w.product_id AND p.tenant_id=w.tenant_id WHERE w.buyer_user_id=${userId} AND w.tenant_id=${shops[0].id} ORDER BY w.created_at DESC LIMIT 200`,
     sql`SELECT email,consented_at FROM public.buyer_newsletter_subscriptions WHERE buyer_user_id=${userId} AND tenant_id=${shops[0].id} AND revoked_at IS NULL LIMIT 1`,
     sql`SELECT id,status,reason,created_at,updated_at FROM public.buyer_account_closure_requests WHERE buyer_user_id=${userId} LIMIT 1`
    ]);
    return send(res,200,{followedShops:follows,wishlist:wishlist.map((p:any)=>({id:p.id,name:p.name,price:Number(p.price_minor||0)/100,image:Array.isArray(p.images)?p.images[0]||'':'',stockQuantity:p.stock_quantity})),newsletter:newsletter[0]||null,closureRequest:closure[0]||null});
   }
   if(req.method==='POST'&&action==='buyer-follow-shop'){
    const targetSlug=String(b.targetSlug||slug).toLowerCase().trim(),target=await sql`SELECT id FROM public.tenants WHERE slug=${targetSlug} AND status IN ('trial','active') LIMIT 1`;
    if(!target.length)return send(res,404,{error:'The shop could not be found.'});
    if(target[0].id===shops[0].id&&b.follow===false){await sql`DELETE FROM public.buyer_shop_follows WHERE buyer_user_id=${userId} AND followed_tenant_id=${target[0].id}`;return send(res,200,{ok:true,following:false});}
    if(b.follow===false){await sql`DELETE FROM public.buyer_shop_follows WHERE buyer_user_id=${userId} AND followed_tenant_id=${target[0].id}`;return send(res,200,{ok:true,following:false});}
    await sql`INSERT INTO public.buyer_shop_follows(buyer_user_id,followed_tenant_id) VALUES(${userId},${target[0].id}) ON CONFLICT DO NOTHING`;
    return send(res,200,{ok:true,following:true});
   }
   if(req.method==='POST'&&action==='buyer-wishlist'){
    const productId=String(b.productId||'').trim(),enabled=b.enabled!==false;
    if(!/^[0-9a-f-]{36}$/i.test(productId))return send(res,400,{error:'Choose a valid product.'});
    const product=await sql`SELECT id FROM public.products WHERE id=${productId} AND tenant_id=${shops[0].id} AND is_active=true LIMIT 1`;
    if(!product.length)return send(res,404,{error:'Product not found in this shop.'});
    if(enabled)await sql`INSERT INTO public.buyer_wishlist_items(buyer_user_id,tenant_id,product_id) VALUES(${userId},${shops[0].id},${productId}) ON CONFLICT DO NOTHING`;
    else await sql`DELETE FROM public.buyer_wishlist_items WHERE buyer_user_id=${userId} AND tenant_id=${shops[0].id} AND product_id=${productId}`;
    return send(res,200,{ok:true,saved:enabled});
   }
   if(req.method==='POST'&&action==='buyer-newsletter'){
    const enabled=b.enabled===true,email=String(b.email||buyer.email||'').trim().toLowerCase();
    if(enabled&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Add a valid email address before subscribing.'});
    if(enabled){await sql`INSERT INTO public.buyer_newsletter_subscriptions(buyer_user_id,tenant_id,email,consented_at,revoked_at,updated_at) VALUES(${userId},${shops[0].id},${email},now(),NULL,now()) ON CONFLICT(buyer_user_id,tenant_id) DO UPDATE SET email=EXCLUDED.email,consented_at=now(),revoked_at=NULL,updated_at=now()`;}
    else await sql`UPDATE public.buyer_newsletter_subscriptions SET revoked_at=COALESCE(revoked_at,now()),updated_at=now() WHERE buyer_user_id=${userId} AND tenant_id=${shops[0].id}`;
    return send(res,200,{ok:true,subscribed:enabled});
   }
   if(req.method==='POST'&&action==='buyer-close-account'){
    const reason=String(b.reason||'').trim().slice(0,1000);
    const rows=await sql`INSERT INTO public.buyer_account_closure_requests(buyer_user_id,requested_from_tenant_id,reason,status) VALUES(${userId},${shops[0].id},${reason||null},'pending') ON CONFLICT(buyer_user_id) DO UPDATE SET requested_from_tenant_id=EXCLUDED.requested_from_tenant_id,reason=EXCLUDED.reason,status=CASE WHEN public.buyer_account_closure_requests.status IN ('completed','rejected') THEN public.buyer_account_closure_requests.status ELSE 'pending' END,updated_at=now() RETURNING id,status,created_at`;
    return send(res,201,{ok:true,request:rows[0],message:'Your account-closure request has been recorded for identity verification. Your account remains active until the request is reviewed.'});
   }
  }
  if(req.method==='POST'&&action==='coupon-validate'){
   const b=req.body||{},slug=String(b.slug||'').toLowerCase().trim(),code=String(b.code||'').trim().toUpperCase(),subtotal=Number(b.subtotal||0),shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   if(!Number.isFinite(subtotal)||subtotal<=0)return send(res,400,{error:'Add products to your cart first.'});
   const rows=await sql`SELECT discount_type,discount_value,minimum_order_minor,max_uses,used_count FROM public.store_coupons WHERE tenant_id=${shops[0].id} AND code=${code} AND is_active=true AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) LIMIT 1`;
   if(!rows.length)return send(res,404,{error:'This coupon is invalid, expired or inactive.'});
   const cp=rows[0];if(Number(cp.max_uses||0)>0&&Number(cp.used_count)>=Number(cp.max_uses))return send(res,400,{error:'This coupon has reached its redemption limit.'});
   if(Math.round(subtotal*100)<Number(cp.minimum_order_minor||0))return send(res,400,{error:'Your cart does not meet this coupon’s minimum spend.'});
   const discountMinor=cp.discount_type==='percentage'?Math.round(subtotal*100*Number(cp.discount_value)/100):Math.round(Number(cp.discount_value)*100),discount=Math.max(0,Math.min(Math.round(subtotal*100),discountMinor));
   return send(res,200,{ok:true,code,discount:discount/100,total:(Math.round(subtotal*100)-discount)/100,description:cp.discount_type==='percentage'?Number(cp.discount_value)+'% off':'KES '+Number(cp.discount_value).toLocaleString('en-KE')+' off'});
  }
  if(req.method==='GET'&&action==='coupons-public'){
   const slug=String(req.query?.slug||'').toLowerCase().trim(),shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const rows=await sql`SELECT code,discount_type,discount_value,minimum_order_minor,max_uses,used_count,expires_at FROM public.store_coupons WHERE tenant_id=${shops[0].id} AND is_active=true AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) AND (max_uses IS NULL OR used_count<max_uses) ORDER BY created_at DESC LIMIT 100`;
   return send(res,200,{coupons:rows});
  }
  if(req.method==='POST'&&action==='complaint-attachment'){
   const b=req.body||{},slug=String(b.slug||'').toLowerCase().trim(),shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const buyer=await buyerSession(sql,req,shops[0].id);if(!buyer)return send(res,401,{error:'Sign in before attaching evidence to a report.'});
   const tenantId=shops[0].id,mode=String(b.mode||'');
   if(mode==='upload'){
    const name=String(b.fileName||''),mime=String(b.contentType||''),size=Number(b.size||0),ext=(name.split('.').pop()||'').toLowerCase(),allowed=fileTypes[ext];
    if(!allowed||allowed.mime!==mime)return send(res,415,{error:'File type not allowed. Use PDF, DOC/DOCX, XLS/XLSX, TXT, JPG, PNG or WEBP.'});
    if(!Number.isSafeInteger(size)||size<1||size>10485760)return send(res,413,{error:'Each attachment must be 10 MB or smaller.'});
    const id=crypto.randomUUID(),key=tenantId+'/complaints/'+id+'-'+safeFileName(name);
    await sql`INSERT INTO public.shop_complaint_attachments(id,tenant_id,buyer_phone,object_key,file_name,content_type,size_bytes) VALUES(${id},${tenantId},${buyer.phone},${key},${safeFileName(name)},${mime},${size})`;
    return send(res,200,{ok:true,attachmentId:id,uploadUrl:storageUrl(key,'PUT',mime),expiresIn:300});
   }
   if(mode==='complete'){
    const id=String(b.attachmentId||''),pending=await sql`SELECT id,object_key,file_name,size_bytes,content_type FROM public.shop_complaint_attachments WHERE id=${id} AND tenant_id=${tenantId} AND buyer_phone=${buyer.phone} AND upload_status='pending' AND scan_status IN ('unscanned','failed') LIMIT 1`;
    if(!pending.length)return send(res,404,{error:'Attachment upload could not be confirmed.'});
    try{
     await validateAttachmentObject(pending[0].object_key,pending[0].content_type,Number(pending[0].size_bytes));
     const ready=await sql`UPDATE public.shop_complaint_attachments SET scan_status='unscanned',upload_status='ready' WHERE id=${id} AND tenant_id=${tenantId} AND buyer_phone=${buyer.phone} RETURNING id,file_name,content_type,size_bytes`;
     return send(res,200,{ok:true,attachment:ready[0]});
    }catch(err:any){await sql`UPDATE public.shop_complaint_attachments SET scan_status='failed' WHERE id=${id} AND tenant_id=${tenantId}`;return send(res,415,{error:'The file could not be verified as an allowed file type or its size did not match. Please choose another file.'});}
   }
   return send(res,400,{error:'Invalid attachment operation.'});
  }
  if(req.method==='GET'&&action==='buyer-reports'){
   const slug=String(req.query?.slug||'').toLowerCase().trim(),shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const buyer=await buyerSession(sql,req,shops[0].id);if(!buyer)return send(res,401,{error:'Sign in to view your reports.'});
   const reports=await sql`SELECT c.id,c.issue_type,c.details,c.status,c.admin_notes,c.created_at,c.updated_at,c.payment_made,c.payment_amount_minor,c.payment_reference,o.id AS order_id,o.order_number,p.id AS product_id,p.name AS product_name FROM public.shop_complaints c LEFT JOIN public.orders o ON o.id=c.order_id AND o.tenant_id=c.tenant_id LEFT JOIN public.products p ON p.id=c.product_id AND p.tenant_id=c.tenant_id WHERE c.tenant_id=${shops[0].id} AND right(regexp_replace(c.buyer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) ORDER BY c.created_at DESC LIMIT 100`;
   return send(res,200,{reports:reports.map((r:any)=>({...r,paymentAmount:r.payment_amount_minor==null?null:Number(r.payment_amount_minor)/100}))});
  }
  if(req.method==='GET'&&action==='buyer-notifications'){
   const slug=String(req.query?.slug||'').toLowerCase().trim(),shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const buyer=await buyerSession(sql,req,shops[0].id);if(!buyer)return send(res,401,{error:'Sign in to view notifications.'});
   const rows=await sql`SELECT n.id,n.notification_type,n.title,n.detail,n.created_at,n.read_at,n.order_id,o.order_number,n.complaint_id FROM public.buyer_notifications n LEFT JOIN public.orders o ON o.id=n.order_id AND o.tenant_id=n.tenant_id WHERE n.tenant_id=${shops[0].id} AND right(regexp_replace(n.buyer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) ORDER BY n.created_at DESC LIMIT 50`;
   const disputeRows=await sql`SELECT id,title,detail,created_at,read_at,complaint_id FROM public.dispute_notifications WHERE tenant_id=${shops[0].id} AND recipient_role='buyer' AND right(regexp_replace(recipient_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) ORDER BY created_at DESC LIMIT 30`;
   const notifications=[...rows,...disputeRows.map((n:any)=>({...n,notification_type:'dispute_update'}))].sort((a:any,b:any)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime()).slice(0,50);
   return send(res,200,{notifications});
  }
  if(req.method==='POST'&&action==='complaint'){
   const b=req.body||{},slug=String(b.slug||'').toLowerCase().trim(),shops=await sql`SELECT id,name FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const tenantId=shops[0].id,buyer=await buyerSession(sql,req,tenantId);if(!buyer)return send(res,401,{error:'Sign in before submitting a report.'});
   const issue=String(b.issueType||''),details=String(b.details||'').trim().slice(0,5000),orderId=String(b.orderId||'').trim()||null,productId=String(b.productId||'').trim()||null,paymentMade=Boolean(b.paymentMade),paymentAmount=Number(b.paymentAmount||0),paymentReference=String(b.paymentReference||'').trim().slice(0,100),attachmentIds=Array.isArray(b.attachmentIds)?[...new Set(b.attachmentIds.map((x:any)=>String(x)))].slice(0,8):[];
   if(!['payment','delivery','product_quality','wrong_item','seller_communication','refund_return','shop_listing','other'].includes(issue))return send(res,400,{error:'Choose a valid issue type.'});
   if(details.length<10)return send(res,400,{error:'Describe the issue in at least 10 characters.'});
   if(orderId){const owned=await sql`SELECT id FROM public.orders WHERE id=${orderId} AND tenant_id=${tenantId} AND right(regexp_replace(customer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) LIMIT 1`;if(!owned.length)return send(res,403,{error:'The selected order does not belong to your buyer account.'});}
   if(productId){const product=await sql`SELECT id FROM public.products WHERE id=${productId} AND tenant_id=${tenantId} LIMIT 1`;if(!product.length)return send(res,400,{error:'The selected product does not belong to this shop.'});if(orderId){const ordered=await sql`SELECT id FROM public.order_items WHERE tenant_id=${tenantId} AND order_id=${orderId} AND product_id=${productId} LIMIT 1`;if(!ordered.length)return send(res,400,{error:'The selected product is not part of the selected order.'});}}
   if(paymentMade&&(!Number.isFinite(paymentAmount)||paymentAmount<=0))return send(res,400,{error:'Enter the amount paid.'});
   const files=attachmentIds.length?await sql`SELECT id FROM public.shop_complaint_attachments WHERE id=ANY(${attachmentIds}::uuid[]) AND tenant_id=${tenantId} AND buyer_phone=${buyer.phone} AND upload_status='ready' AND scan_status='unscanned' AND complaint_id IS NULL`:[];
   if(files.length!==attachmentIds.length)return send(res,400,{error:'One or more attachments are not verified. Upload and scan them again.'});
   const inserted=await sql`INSERT INTO public.shop_complaints(tenant_id,order_id,product_id,buyer_phone,buyer_name,issue_type,details,payment_made,payment_amount_minor,payment_reference,dispute_status,dispute_initiated_by,dispute_deadline_at) VALUES(${tenantId},${orderId},${productId},${buyer.phone},${String(buyer.full_name||'Buyer').slice(0,120)},${issue},${details},${paymentMade},${paymentMade?Math.round(paymentAmount*100):null},${paymentReference||null},'open','buyer',now()+interval '1 hour') RETURNING id,created_at,status,dispute_deadline_at`;
   if(attachmentIds.length)await sql`UPDATE public.shop_complaint_attachments SET complaint_id=${inserted[0].id} WHERE id=ANY(${attachmentIds}::uuid[]) AND tenant_id=${tenantId} AND buyer_phone=${buyer.phone}`;
   await sql`INSERT INTO public.dispute_messages(tenant_id,complaint_id,sender_role,sender_id,sender_name,message) VALUES(${tenantId},${inserted[0].id},'buyer',${buyer.id},${String(buyer.full_name||'Buyer')},${'Report opened: '+details})`;
   const sellerOwner=await sql`SELECT created_by FROM public.tenants WHERE id=${tenantId}`;
   await sql`INSERT INTO public.dispute_notifications(tenant_id,complaint_id,recipient_role,recipient_user_id,title,detail) VALUES(${tenantId},${inserted[0].id},'seller',${sellerOwner[0]?.created_by||null},'A buyer has initiated a report','A buyer has opened a report. You can now discuss it in the dispute chat.')`;
   await sql`INSERT INTO public.dispute_notifications(tenant_id,complaint_id,recipient_role,recipient_phone,title,detail) VALUES(${tenantId},${inserted[0].id},'buyer',${buyer.phone},'Your report has been initiated','Your report is now open. You and the seller can discuss it in the case chat for one hour.')`;
   await sql`INSERT INTO public.dispute_notifications(tenant_id,complaint_id,recipient_role,title,detail) VALUES(${tenantId},${inserted[0].id},'admin','New buyer report','A buyer has initiated a new report that may require DASNET review.')`;
   return send(res,201,{ok:true,report:{id:inserted[0].id,shopName:shops[0].name,status:inserted[0].status,createdAt:inserted[0].created_at,deadlineAt:inserted[0].dispute_deadline_at},message:'Your report has been sent to the seller and DASNET dispute workflow.'});
  }
  if(req.method==='POST'&&action==='daraja-callback'){
   const cb=req.body?.Body?.stkCallback||{},checkout=String(cb.CheckoutRequestID||''),resultCode=Number(cb.ResultCode);
   if(!checkout){
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',httpStatus:400,reason:'missing_checkout_id',severity:'warn'});
    return send(res,400,{ResultCode:1,ResultDesc:'Missing checkout reference'});
   }
   if(!Number.isFinite(resultCode)){
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',checkoutId:checkout,httpStatus:400,reason:'invalid_result_code',severity:'warn'});
    return send(res,400,{ResultCode:1,ResultDesc:'Invalid callback result code'});
   }
   const rows=await sql`SELECT p.id,p.tenant_id,p.order_id,p.phone,p.amount_minor,p.status,p.provider_result,pc.shortcode,pc.party_b,pc.account_type,pc.environment,pc.encrypted_credentials,pc.payout_method,pc.account_reference,pc.till_party_b,pc.paybill_party_b,pc.default_payout_method,pm.shortcode AS central_shortcode,pm.environment AS central_environment,pm.encrypted_credentials AS central_credentials FROM public.payments p LEFT JOIN public.payment_configs pc ON pc.tenant_id=p.tenant_id LEFT JOIN public.platform_payment_methods pm ON pm.method=CASE WHEN p.provider_result->>'paymentMethod'='paybill' THEN 'paybill' ELSE 'till' END WHERE p.provider_checkout_id=${checkout} LIMIT 1`;
   if(!rows.length){
    // STK callbacks can arrive before the request handler commits CheckoutRequestID.
    // Do not acknowledge an unmatched callback: a retry can resolve it after the
    // payment row has been updated. Reconciliation remains the fallback if no retry arrives.
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',checkoutId:checkout,httpStatus:503,reason:'unmatched_checkout_reference',severity:'warn',extra:{resultCode}});
    return send(res,503,{ResultCode:1,ResultDesc:'Payment reference is not available yet. Please retry this callback.'});
   }
   const p=rows[0];if(p.status==='succeeded'){try{await sql`INSERT INTO public.payment_reconciliation_jobs(payment_id,tenant_id,order_id,status) VALUES(${p.id},${p.tenant_id},${p.order_id},'pending') ON CONFLICT(payment_id) DO NOTHING`;const pending=await sql`SELECT id FROM public.payment_reconciliation_jobs WHERE payment_id=${p.id} AND status='pending' LIMIT 1`;if(pending.length)await reconcilePaymentJob(sql,String(pending[0].id));}catch(replayError:any){console.error('Already-paid callback reconciliation failed',{paymentId:p.id,error:String(replayError?.message||replayError).slice(0,220)});}return send(res,200,{ResultCode:0,ResultDesc:'Already processed'});}
   // Public callbacks are notifications, not proof. Independently query Daraja
   // before applying ANY successful, failed, or cancelled payment state. In
   // particular, never release inventory based only on an untrusted cancellation
   // callback; Safaricom's STK query must confirm the same result code first.
   let darajaResult:any;
   try{const credentials=paymentDarajaCredentials(p,env('DASNET_CREDENTIALS_ENCRYPTION_KEY'));darajaResult=await verifyStk(credentials,checkout);}
   catch(verificationError:any){
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',checkoutId:checkout,paymentId:String(p.id),orderId:p.order_id?String(p.order_id):null,tenantId:String(p.tenant_id),httpStatus:503,reason:'daraja_stk_query_failed',error:verificationError});
    return send(res,503,{ResultCode:1,ResultDesc:'Independent payment verification is temporarily unavailable. Retry callback.'});
   }
   if(String(darajaResult.CheckoutRequestID||checkout)!==checkout||Number(darajaResult.ResultCode)!==resultCode){
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',checkoutId:checkout,paymentId:String(p.id),orderId:p.order_id?String(p.order_id):null,tenantId:String(p.tenant_id),httpStatus:503,reason:'daraja_callback_query_mismatch',extra:{callbackResultCode:resultCode,queryResultCode:darajaResult.ResultCode}});
    return send(res,503,{ResultCode:1,ResultDesc:'Callback and Safaricom verification results do not match.'});
   }
   if(resultCode!==0){
    const terminalStatus=resultCode===1032||resultCode===4999?'cancelled':'failed';
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'daraja_callback',checkoutId:checkout,paymentId:String(p.id),orderId:p.order_id?String(p.order_id):null,tenantId:String(p.tenant_id),httpStatus:200,txStatus:terminalStatus,gatewayResponse:String(cb.ResultDesc||''),reason:'daraja_'+terminalStatus,severity:'warn',extra:{resultCode}});
    await sql`UPDATE public.payments SET status=${terminalStatus},provider_result=${JSON.stringify({...((p.provider_result&&typeof p.provider_result==='object')?p.provider_result:{}),callback:cb,resultCode,resultDescription:String(cb.ResultDesc||'')})}::jsonb,updated_at=now() WHERE id=${p.id} AND status IN ('initiated','pending')`;
    if(['seller_subscription','seller_lifetime_license'].includes(String(p.provider_result?.source||''))){try{const owner=await sql`SELECT COALESCE(NULLIF(t.billing_email,''),u.email) AS email,t.name AS shop_name FROM public.tenants t JOIN public.users u ON u.id=t.created_by WHERE t.id=${p.tenant_id} LIMIT 1`;if(owner[0]?.email){const mail=brandedEmail('DASMARKET','Subscription payment '+terminalStatus,'We could not confirm payment for your '+(p.provider_result?.source==='seller_lifetime_license'?'lifetime platform licence':'DASMARKET subscription')+'. Sign in to your seller dashboard to review the payment status and try again.',{'Shop':String(owner[0].shop_name||''),'Amount':(Number(p.amount_minor||0)/100).toLocaleString('en-KE',{style:'currency',currency:'KES'}),'Payment status':terminalStatus});await sendTransactionalEmail({to:String(owner[0].email),subject:'DASMARKET subscription payment '+terminalStatus,...mail,idempotencyKey:'platform-billing-failed-'+p.id});}}catch(emailError:any){console.error('Subscription payment failure email failed',String(emailError?.message||emailError).slice(0,200));}}
    if(!['seller_subscription','seller_lifetime_license'].includes(String(p.provider_result?.source||''))){
     await releaseInventory(sql,String(p.id));
     if(p.order_id){await notifyOrderBuyer(sql,p.tenant_id,p.order_id,'payment_update',terminalStatus==='cancelled'?'Payment cancelled':'Payment failed','Payment for your order was '+terminalStatus+'.');try{const order=await sql`SELECT order_number,customer_name,customer_email FROM public.orders WHERE id=${p.order_id} AND tenant_id=${p.tenant_id} LIMIT 1`;if(order[0]?.customer_email){const mail=brandedEmail(String((await sql`SELECT name FROM public.tenants WHERE id=${p.tenant_id} LIMIT 1`)[0]?.name||'Your shop'),'Payment '+terminalStatus,'Hi '+String(order[0].customer_name||'Customer')+', your payment could not be completed. You can return to your order and retry payment if the order is still available.',{'Order number':String(order[0].order_number||''),'Payment status':terminalStatus});await sendTenantTransactionalEmail(sql,String(p.tenant_id),{to:String(order[0].customer_email),subject:'Payment '+terminalStatus+' — '+String(order[0].order_number||''),...mail,idempotencyKey:'order-payment-'+terminalStatus+'-'+p.id});}}catch(emailError:any){console.error('Order payment failure email failed',String(emailError?.message||emailError).slice(0,200));}}
    }
    return send(res,200,{ResultCode:0,ResultDesc:terminalStatus==='cancelled'?'Customer cancelled payment':'Payment failure recorded'});
   }
   // Daraja's independent STK query confirmed success. Validate callback
   // metadata against the stored payment before applying settlement.
   try{
    const meta=cb.CallbackMetadata?.Item||[],val=(n:string)=>meta.find((x:any)=>x.Name===n)?.Value;
    const amount=Number(val('Amount'));
    const receipt=String(val('MpesaReceiptNumber')||'').trim().toUpperCase();
    const phone=String(val('PhoneNumber')||'').replace(/[^0-9]/g,'');
    const expectedPhone=String(p.phone||'').replace(/[^0-9]/g,'');
    if(!Number.isFinite(amount)||!receipt||!phone||Math.round(amount*100)!==Number(p.amount_minor)||phone!==expectedPhone){
     console.error('Daraja successful callback did not match payment record',{paymentId:p.id,checkout,amountMinor:Number.isFinite(amount)?Math.round(amount*100):null,expectedAmountMinor:Number(p.amount_minor),phoneMatched:phone===expectedPhone,hasReceipt:!!receipt});
     return send(res,200,{ResultCode:0,ResultDesc:'Callback received; payment details require review'});
    }
    if(['seller_subscription','seller_lifetime_license'].includes(String(p.provider_result?.source||''))){
     const meta=p.provider_result||{},planId=String(meta.planId||''),intervalDays=Number(meta.intervalDays);
     const lifetime=p.provider_result?.source==='seller_lifetime_license';
     if(!/^[0-9a-f-]{36}$/i.test(planId)||(lifetime?intervalDays!==36500:![30,90,180,365].includes(intervalDays)))return send(res,200,{ResultCode:0,ResultDesc:'Payment received; subscription details require admin review'});
     await sql`UPDATE public.payments SET status='succeeded',provider_receipt=${receipt},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({callback:cb,callbackResultCode:resultCode})}::jsonb,verified_at=now(),updated_at=now() WHERE id=${p.id} AND status IN ('initiated','pending')`;
     const existing=await sql`SELECT id FROM public.subscriptions WHERE tenant_id=${p.tenant_id} ORDER BY created_at DESC LIMIT 1`;
     if(existing.length){
      if(lifetime)await sql`UPDATE public.subscriptions SET plan_id=${planId},status='active',trial_ends_at=NULL,current_period_start=now(),current_period_end='9999-12-31 23:59:59+00'::timestamptz,provider_payment_id=${p.id},updated_at=now() WHERE id=${existing[0].id}`;
      else await sql`UPDATE public.subscriptions SET plan_id=${planId},status='active',trial_ends_at=NULL,current_period_start=now(),current_period_end=now()+make_interval(days=>${intervalDays}),provider_payment_id=${p.id},updated_at=now() WHERE id=${existing[0].id}`;
     }else{
      if(lifetime)await sql`INSERT INTO public.subscriptions(tenant_id,plan_id,status,trial_ends_at,current_period_start,current_period_end,provider_payment_id) VALUES(${p.tenant_id},${planId},'active',NULL,now(),'9999-12-31 23:59:59+00'::timestamptz,${p.id})`;
      else await sql`INSERT INTO public.subscriptions(tenant_id,plan_id,status,trial_ends_at,current_period_start,current_period_end,provider_payment_id) VALUES(${p.tenant_id},${planId},'active',NULL,now(),now()+make_interval(days=>${intervalDays}),${p.id})`;
     }
     await sql`UPDATE public.tenants SET status='active',updated_at=now() WHERE id=${p.tenant_id} AND status IN ('trial','past_due')`;
     try{const [owner,plan]=await Promise.all([sql`SELECT COALESCE(NULLIF(t.billing_email,''),u.email) AS email,t.name AS shop_name FROM public.tenants t JOIN public.users u ON u.id=t.created_by WHERE t.id=${p.tenant_id} LIMIT 1`,sql`SELECT name FROM public.subscription_plans WHERE id=${planId} LIMIT 1`]);if(owner[0]?.email){const planName=String(plan[0]?.name||(lifetime?'Lifetime platform licence':'Subscription')),mail=brandedEmail('DASMARKET',lifetime?'Lifetime licence activated':'Subscription activated','Your DASMARKET payment has been verified and your shop access is active.',{'Shop':String(owner[0].shop_name||''),'Plan':planName,'Amount paid':(Number(p.amount_minor||0)/100).toLocaleString('en-KE',{style:'currency',currency:'KES'}),'M-PESA receipt':receipt,'Access':lifetime?'Lifetime':'Until '+new Date(Date.now()+intervalDays*86400000).toLocaleDateString('en-KE')});await sendTransactionalEmail({to:String(owner[0].email),subject:'DASMARKET '+(lifetime?'lifetime licence':'subscription')+' activated',...mail,idempotencyKey:'platform-billing-success-'+p.id});}}catch(emailError:any){console.error('Subscription activation email failed',String(emailError?.message||emailError).slice(0,200));}
     return send(res,200,{ResultCode:0,ResultDesc:'Subscription payment verified and activated'});
    }
    await sql`SELECT public.consume_inventory_reservations(${p.id})`;
    const settlement=await sql`WITH wanted AS (SELECT product_id,SUM(quantity)::integer AS quantity FROM public.order_items WHERE tenant_id=${p.tenant_id} AND order_id=${p.order_id} AND product_id IS NOT NULL GROUP BY product_id), payment_mark AS (UPDATE public.payments SET status='succeeded',provider_receipt=${receipt},provider_result=(COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({callback:cb,callbackResultCode:resultCode})}::jsonb),verified_at=now(),updated_at=now() WHERE id=${p.id} AND status IN ('initiated','pending') RETURNING id,tenant_id,order_id), stock_update AS (UPDATE public.products pr SET stock_quantity=CASE WHEN pr.stock_quantity IS NULL THEN NULL ELSE pr.stock_quantity-w.quantity END,updated_at=now() FROM wanted w,payment_mark pm WHERE pr.id=w.product_id AND pr.tenant_id=${p.tenant_id} AND (pr.stock_quantity IS NULL OR pr.stock_quantity>=w.quantity) AND NOT EXISTS (SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=pm.id) RETURNING pr.id), inventory_finalize AS (UPDATE public.payments p2 SET provider_result=p2.provider_result||jsonb_build_object('inventoryApplied',(EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') OR ((SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id))),'inventoryIssue',CASE WHEN EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') THEN 'Payment confirmed after stock reservation was released. Seller review required.' WHEN (SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) THEN NULL ELSE 'Payment confirmed, but stock changed during checkout. Seller review required.' END),updated_at=now() FROM payment_mark pm WHERE p2.id=pm.id RETURNING p2.id,p2.tenant_id,p2.order_id), queued AS (INSERT INTO public.payment_reconciliation_jobs(payment_id,tenant_id,order_id,status) SELECT id,tenant_id,order_id,'pending' FROM inventory_finalize ON CONFLICT(payment_id) DO NOTHING RETURNING id) SELECT (SELECT COUNT(*) FROM wanted)::integer AS wanted_count,(SELECT COUNT(*) FROM inventory_finalize)::integer AS payment_count,(SELECT COUNT(*) FROM stock_update)::integer AS stock_count,(SELECT COUNT(*) FROM queued)::integer AS queued_count`;
    if(Number(settlement[0]?.payment_count||0)===0)return send(res,200,{ResultCode:0,ResultDesc:'Already processed'});if(Number(settlement[0]?.stock_count||0)!==Number(settlement[0]?.wanted_count||0))console.error('Verified payment needs seller inventory review',{orderId:p.order_id,tenantId:p.tenant_id});
    const jobRows=await sql`SELECT id FROM public.payment_reconciliation_jobs WHERE payment_id=${p.id} LIMIT 1`;if(jobRows.length){try{await reconcilePaymentJob(sql,String(jobRows[0].id));}catch(reconcileError:any){console.error('Verified payment queued for later reconciliation',{paymentId:p.id,error:String(reconcileError?.message||reconcileError)});}}
   }catch(err:any){console.error('Daraja callback verification failed',err?.message||err);return send(res,503,{ResultCode:1,ResultDesc:'Payment verification is temporarily unavailable. Retry required.'});}
   return send(res,200,{ResultCode:0,ResultDesc:'Accepted'});
  }
  if(['GET','POST'].includes(req.method)&&action==='reconcile-payments'){
   const secret=env('CRON_SECRET')||env('DASNET_RECONCILIATION_SECRET');
   const authorization=String(req.headers.authorization||''),provided=authorization.startsWith('Bearer ')?authorization.slice(7):'';
   const authorized=(Boolean(secret)&&provided===secret)||await verifyInventoryCronOidc(provided);
   if(!authorized)return send(res,401,{error:'Unauthorized.'});
   // Repair succeeded order payments settled by checkout recovery or another verified path but never queued.
   // Reconciliation must discover these itself; callbacks are not the only source of settlement.
   await sql`INSERT INTO public.payment_reconciliation_jobs(payment_id,tenant_id,order_id,status)
    SELECT p.id,p.tenant_id,p.order_id,'pending'
    FROM public.payments p
    JOIN public.orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id
    WHERE p.status='succeeded' AND p.order_id IS NOT NULL AND NULLIF(p.provider_receipt,'') IS NOT NULL
      AND COALESCE(p.provider_result->>'source','') NOT IN ('seller_subscription','seller_lifetime_license')
      AND NOT EXISTS (SELECT 1 FROM public.payment_reconciliation_jobs existing WHERE existing.payment_id=p.id)
    ON CONFLICT(payment_id) DO NOTHING`;
   const jobs=await sql`SELECT id FROM public.payment_reconciliation_jobs WHERE status='pending' ORDER BY created_at ASC LIMIT 25`;
   let processed=0,failed=0,inventoryReleased=0,inventoryHeld=0,inventoryChecked=0;
   for(const job of jobs){
    try{if(await reconcilePaymentJob(sql,String(job.id)))processed++;}
    catch(error:any){failed++;console.error('Payment reconciliation job failed',{jobId:job.id,error:String(error?.message||error)});}
   }
   // Expired reservations are not blindly released: first ask Daraja whether the
   // STK prompt reached a terminal failure. A successful/ambiguous query keeps
   // stock reserved until the verified callback supplies its receipt metadata.
   const stale=await sql`SELECT p.id,p.tenant_id,p.order_id,p.phone,p.amount_minor,p.status,p.provider_checkout_id,p.provider_result,p.created_at,
    pc.shortcode,pc.party_b,pc.account_type,pc.environment,pc.encrypted_credentials,pc.payout_method,pc.account_reference,pc.till_party_b,pc.paybill_party_b,pc.default_payout_method,
    pm.shortcode AS central_shortcode,pm.environment AS central_environment,pm.encrypted_credentials AS central_credentials
    FROM public.payments p
    LEFT JOIN public.payment_configs pc ON pc.tenant_id=p.tenant_id
    LEFT JOIN public.platform_payment_methods pm ON pm.method=CASE WHEN p.provider_result->>'paymentMethod'='paybill' THEN 'paybill' ELSE 'till' END
    WHERE p.provider='mpesa_daraja' AND p.status IN ('initiated','pending') AND p.provider_result->>'source' IS DISTINCT FROM 'seller_subscription' AND p.provider_result->>'source' IS DISTINCT FROM 'seller_lifetime_license' AND p.created_at<=now()-interval '20 minutes'
      AND p.provider_checkout_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p.id AND ir.status='active' AND ir.expires_at>now())
    ORDER BY p.created_at ASC LIMIT 30`;
   for(const payment of stale){
    inventoryChecked++;
    if(!payment.provider_checkout_id){
     await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||jsonb_build_object('inventorySweep','expired_without_stk_reference','inventorySweepAt',now()),updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
     await releaseInventory(sql,String(payment.id));inventoryReleased++;
     await notifyOrderBuyer(sql,payment.tenant_id,payment.order_id,'payment_update','Payment request expired','No M-PESA prompt was accepted for this payment. Stock has been released; you can retry checkout.');
     continue;
    }
    try{
     const credentials=paymentDarajaCredentials(payment,env('DASNET_CREDENTIALS_ENCRYPTION_KEY'));
     const verification=await verifyStk(credentials,String(payment.provider_checkout_id));
     const resultCode=String(verification.ResultCode??'');
     if(resultCode&&resultCode!=='0'){
      const terminalStatus=resultCode==='1032'||resultCode==='4999'?'cancelled':'failed';
      await sql`UPDATE public.payments SET status=${terminalStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventorySweep:'terminal_provider_result',queryResultCode:resultCode,queryResultDescription:String(verification.ResultDesc||''),inventorySweepAt:new Date().toISOString()})}::jsonb,updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
      await releaseInventory(sql,String(payment.id));inventoryReleased++;
      await notifyOrderBuyer(sql,payment.tenant_id,payment.order_id,'payment_update',terminalStatus==='cancelled'?'Payment cancelled':'Payment failed','Safaricom confirmed that the M-PESA request did not complete. Reserved stock has been released.');
     }else{
      const activeReservation=await sql`SELECT id FROM public.inventory_reservations WHERE payment_id=${payment.id} AND status='active' LIMIT 1`;
      if(!activeReservation.length){
       try{await reserveInventory(sql,String(payment.id));}
       catch(stockError:any){await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryIssue:'Old pending payment could not reserve stock for verification: '+String(stockError?.message||stockError).slice(0,220)})}::jsonb,updated_at=now() WHERE id=${payment.id}`;console.error('Pending legacy payment could not reserve inventory',{paymentId:payment.id,error:String(stockError?.message||stockError)});}
      }
      await sql`UPDATE public.inventory_reservations SET expires_at=now()+interval '10 minutes',updated_at=now() WHERE payment_id=${payment.id} AND status='active'`;
      await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||jsonb_build_object('inventorySweep','provider_pending_or_success_waiting_for_callback','inventorySweepAt',now()),updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
      inventoryHeld++;
     }
    }catch(providerError:any){
     // A failed verification is not proof that payment failed. Reserve stock
     // when possible and keep the order pending until Safaricom can be queried.
     const activeReservation=await sql`SELECT id FROM public.inventory_reservations WHERE payment_id=${payment.id} AND status='active' LIMIT 1`;
     if(!activeReservation.length){try{await reserveInventory(sql,String(payment.id));}catch(stockError:any){await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryIssue:'Payment verification pending; stock reservation unavailable: '+String(stockError?.message||stockError).slice(0,220)})}::jsonb,updated_at=now() WHERE id=${payment.id}`;}}
     await sql`UPDATE public.inventory_reservations SET expires_at=now()+interval '5 minutes',updated_at=now() WHERE payment_id=${payment.id} AND status='active'`;
     await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventorySweep:'provider_verification_unavailable',inventorySweepError:String(providerError?.message||providerError).slice(0,300),inventorySweepAt:new Date().toISOString()})}::jsonb,updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
     failed++;console.error('Pending Daraja payment retained for independent verification',{paymentId:payment.id,error:String(providerError?.message||providerError)});
    }
   }
   return send(res,200,{ok:true,found:jobs.length,processed,failed,inventoryChecked,inventoryReleased,inventoryHeld});
  }
  const me=await seller(sql,req);
  // Buyer storefront chat and verified-review routes enforce their own
  // buyer-session or scoped order-token checks in their handlers. Do not
  // reject them at the seller-workspace authentication gate.
  const buyerAccessibleActions=['coupons-public','coupon-validate','complaint-attachment','buyer-reports','buyer-notifications','complaint','customer-orders','customer-chat','buyer-account-data','buyer-delivery-preference','buyer-follow-shop','buyer-wishlist','buyer-newsletter','buyer-close-account','buyer-cart','product-reviews','order','chat-attachment','customer-payment-status','customer-payment-retry'];
  if(!me&&!buyerAccessibleActions.includes(action))return send(res,401,{error:'Sign in to manage your shop.'});
  if(req.method==='POST'&&action==='products-test-seed'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to generate test products.'});
   const categories=[
    {name:'Phones & Tablets',items:['Mobile Phones','Tablets & Pads','Smart Watches & Trackers','Phone Accessories'],image:'photo-1511707171634-5f897ff02aa9'},
    {name:'Computers & Laptops',items:['Laptops','Desktop Computers','Monitors','Printers & Scanners','Computer Accessories','Networking & Wi-Fi'],image:'photo-1496181133206-80ce9b88a853'},
    {name:'TV, Audio & Cameras',items:['TVs','Speakers & Home Audio','Headphones & Earbuds','Cameras & Drones','CCTV & Security','Solar, Inverters & Power'],image:'photo-1505740420928-5e560c06d30e'},
    {name:'Gaming',items:['Video Game Consoles','Video Games','Controllers & Accessories','Gaming PCs & Setups'],image:'photo-1593305841991-05c297ba4575'},
    {name:'Home Appliances',items:['Fridges & Freezers','Washing Machines','Cookers, Ovens & Microwaves','Small Kitchen Appliances','ACs & Fans','Irons & Vacuums'],image:'photo-1584568694244-14fbdf83bd30'},
    {name:'Furniture & Home',items:['Sofas & Living Room','Beds & Mattresses','Tables, Chairs & Dining','Office Furniture','Wardrobes & Storage','Décor & Lighting','Kitchenware & Dining','Garden & Outdoor'],image:'photo-1555041469-a586c61ea9bc'},
    {name:'Fashion',items:["Men's Clothing","Women's Clothing",'Shoes & Sneakers','Bags','Watches','Jewellery & Accessories','Traditional & Wedding Wear'],image:'photo-1523275335684-37898b6baf30'},
    {name:'Health & Beauty',items:['Skin Care','Hair & Wigs','Makeup','Perfumes & Fragrances','Grooming & Personal Care','Vitamins & Supplements'],image:'photo-1596462502278-27bfdc403348'},
    {name:'Babies & Kids',items:['Toys & Games',"Kids' Clothing & Shoes",'Prams, Car Seats & Gear','Baby Care & Feeding','School Supplies'],image:'photo-1516627145497-ae6968895b74'},
    {name:'Sports, Music & Books',items:['Gym & Fitness','Bicycles','Sports Equipment','Musical Instruments','Books & Stationery','Camping & Travel'],image:'photo-1461896836934-ffe607ba8211'},
    {name:'Vehicles',items:['Cars','Motorcycles & Bodas','Trucks, Buses & Heavy Equipment','Spare Parts & Accessories'],image:'photo-1492144534655-ae79c964c9d7'},
    {name:'Property',items:['Houses for Rent','Houses for Sale','Land & Plots','Shops, Offices & Commercial','Short Stay & Airbnb'],image:'photo-1600585154340-be6161a56a0c'},
    {name:'Agriculture & Food',items:['Livestock & Poultry','Farm Machinery & Tools','Seeds, Feeds & Fertilisers','Food & Produce'],image:'photo-1500382017468-9049fed747ef'},
    {name:'Animals & Pets',items:['Dogs & Puppies','Cats & Kittens','Pet Food & Supplies','Birds, Fish & Other Pets'],image:'photo-1543466835-00a7907e9de1'},
    {name:'Tools & Business Equipment',items:['Power & Hand Tools','Building Materials','Electrical & Plumbing','Salon & Spa Equipment','Restaurant & Catering','Shop, Office & Printing','Medical Equipment'],image:'photo-1581147036324-c1c7a5c3b6c2'},
    {name:'Services',items:['Repair & Technicians','Cleaning & Fumigation','Events, Catering & Photography','Moving & Transport','IT, Design & Business','Lessons & Tutoring'],image:'photo-1521737711867-e3b97375f902'}
   ];
   const current=await sql`SELECT metadata->>'test_parent_category' AS category,count(*)::int AS total FROM public.products WHERE tenant_id=${me.tenant_id} AND metadata->>'test_product'='true' GROUP BY metadata->>'test_parent_category'`;
   const counts=new Map<string,number>(current.map((r:any)=>[String(r.category),Number(r.total)] as [string,number]));
   await sql`UPDATE public.products SET images=jsonb_build_array('https://images.unsplash.com/' || CASE metadata->>'test_parent_category' WHEN 'Phones & Tablets' THEN 'photo-1511707171634-5f897ff02aa9' WHEN 'Computers & Laptops' THEN 'photo-1496181133206-80ce9b88a853' WHEN 'TV, Audio & Cameras' THEN 'photo-1505740420928-5e560c06d30e' WHEN 'Gaming' THEN 'photo-1593305841991-05c297ba4575' WHEN 'Home Appliances' THEN 'photo-1584568694244-14fbdf83bd30' WHEN 'Furniture & Home' THEN 'photo-1555041469-a586c61ea9bc' WHEN 'Fashion' THEN 'photo-1523275335684-37898b6baf30' WHEN 'Health & Beauty' THEN 'photo-1596462502278-27bfdc403348' WHEN 'Babies & Kids' THEN 'photo-1516627145497-ae6968895b74' WHEN 'Sports, Music & Books' THEN 'photo-1461896836934-ffe607ba8211' WHEN 'Vehicles' THEN 'photo-1492144534655-ae79c964c9d7' WHEN 'Property' THEN 'photo-1600585154340-be6161a56a0c' WHEN 'Agriculture & Food' THEN 'photo-1500382017468-9049fed747ef' WHEN 'Animals & Pets' THEN 'photo-1543466835-00a7907e9de1' WHEN 'Tools & Business Equipment' THEN 'photo-1581147036324-c1c7a5c3b6c2' WHEN 'Services' THEN 'photo-1521737711867-e3b97375f902' ELSE 'photo-1490481651871-ab68de25d43d' END || '?auto=format&fit=crop&w=640&q=80') WHERE tenant_id=${me.tenant_id} AND metadata->>'test_product'='true'`;
   const rows:any[]=[];
   for(let ci=0;ci<categories.length;ci++){
    const category=categories[ci],existing=counts.get(category.name)||0,needed=Math.max(0,50-existing);
    for(let j=0;j<needed;j++){
     const n=existing+j,item=category.items[n%category.items.length],number=String(n+1).padStart(2,'0');
     const name=(item+' · DASNET Demo '+number).slice(0,120),sku='DAS-TEST-'+String(ci+1).padStart(2,'0')+'-'+number+'-'+crypto.randomBytes(3).toString('hex').toUpperCase();
     const image='https://images.unsplash.com/'+category.image+'?auto=format&fit=crop&w=640&q=80';
     rows.push({name,slug:slugify(name)+'-'+crypto.randomBytes(4).toString('hex'),description:'Test catalogue item for '+category.name+'. This sample listing is provided for storefront, search, cart and checkout testing. It is not a real offer.',price_minor:Math.round((250+(ci*173)+(n*97))*100),stock_quantity:500,sku,images:[image],metadata:{category:item,test_parent_category:category.name,test_product:true,spotlight:false,tags:'DASNET test catalogue'}});
    }
   }
   if(rows.length){
    const capacity=await productCapacity(sql,me.tenant_id,rows.length);if(!capacity.ok)return send(res,403,capacity);
    await sql`INSERT INTO public.products(tenant_id,name,slug,description,product_type,price_minor,stock_quantity,is_active,sku,images,metadata) SELECT ${me.tenant_id},p.name,p.slug,p.description,'physical',p.price_minor,p.stock_quantity,true,p.sku,p.images,p.metadata FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS p(name text,slug text,description text,price_minor bigint,stock_quantity integer,sku text,images jsonb,metadata jsonb)`;
    await audit(sql,me.tenant_id,me.user_id,'products.test_catalogue_seeded','product',null,{created:rows.length,categories:categories.length});
   }
   const totals=await sql`SELECT metadata->>'test_parent_category' AS category,count(*)::int AS total FROM public.products WHERE tenant_id=${me.tenant_id} AND metadata->>'test_product'='true' GROUP BY metadata->>'test_parent_category' ORDER BY metadata->>'test_parent_category'`;
   return send(res,200,{ok:true,created:rows.length,total:totals.reduce((n:number,r:any)=>n+Number(r.total||0),0),categories:totals,message:rows.length?rows.length+' test products added.':'The test catalogue is already complete.'});
  }

  if(req.method==='GET'&&action==='customer-payment-status'){
   const slug=String(req.query?.slug||'').toLowerCase().trim(),orderId=String(req.query?.orderId||'').trim();
   if(!slug||!orderId)return send(res,400,{error:'Shop and order reference are required.'});
   const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const tenantId=shops[0].id,buyer=await buyerSession(sql,req,tenantId);
   if(!buyer)return send(res,401,{error:'Sign in to check this payment.'});
   const owned=await sql`SELECT id,order_number FROM public.orders WHERE id=${orderId} AND tenant_id=${tenantId} AND right(regexp_replace(customer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) LIMIT 1`;
   if(!owned.length)return send(res,404,{error:'Order not found for this buyer.'});
   const orderNumber=String(owned[0].order_number||'');
   const payments=await sql`SELECT id,status,provider,provider_checkout_id,provider_reference,payment_route,provider_receipt,provider_result,amount_minor,currency FROM public.payments WHERE tenant_id=${tenantId} AND order_id=${orderId} ORDER BY created_at DESC LIMIT 1`;
   if(!payments.length)return send(res,200,{orderId,paymentStatus:'unpaid',terminal:true});
   const payment=payments[0];
   if(['succeeded','failed','cancelled','reversed'].includes(String(payment.status))){
    const failureReason=String(payment.provider_result?.paystackFailure?.failureReason||payment.provider_result?.queryResultDescription||payment.provider_result?.resultDescription||'')||null;
    const reasonCode=String(payment.provider_result?.paystackFailure?.reasonCode||'')||null;
    return send(res,200,{orderId,paymentStatus:payment.status,receipt:payment.provider_receipt||null,terminal:true,reasonCode,failureReason,...(failureReason&&payment.status!=='succeeded'?{message:failureReason}:{})});
   }
   if(payment.provider==='paystack'){
    if(!payment.provider_reference)return send(res,200,{orderId,paymentStatus:payment.status||'pending',terminal:false,queryAvailable:false});
    try{
     const creds=payment.payment_route==='own_paystack'?await getSellerPaystackCredentials(tenantId):await getCentralPaystackCredentials();
     const verifyRes=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(String(payment.provider_reference)),{headers:{Authorization:'Bearer '+creds.secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     const verifyJson:any=await verifyRes.json().catch(()=>({}));
     const analysis=extractPaystackFailureReason(verifyJson,verifyRes.status);
     const txStatus=analysis.txStatus;
     if(verifyRes.status===401||verifyRes.status===403){
      logPaymentCallbackFailure({provider:'paystack',stage:'status_query',reference:String(payment.provider_reference),paymentId:String(payment.id),orderId,orderNumber,tenantId,paymentRoute:String(payment.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),apiMessage:analysis.apiMessage||null,reason:'verify_unauthorized'});
      return send(res,200,{orderId,paymentStatus:'pending',receipt:null,terminal:false,queryAvailable:false,providerAuthError:true,reasonCode:analysis.reasonCode,message:analysis.userMessage});
     }
     if(verifyRes.ok&&verifyJson?.status&&txStatus==='success'){
      const tx=verifyJson.data||{};
      const referenceMatched=String(tx.reference||'')===String(payment.provider_reference||'');
      const currencyMatched=String(tx.currency||'').toUpperCase()==='KES'&&String(payment.currency||'').toUpperCase()==='KES';
      const amountMatched=Number(tx.amount)===Number(payment.amount_minor);
      const verified=referenceMatched&&currencyMatched&&amountMatched;
      if(!verified){
       logPaymentCallbackFailure({provider:'paystack',stage:'status_query',reference:String(payment.provider_reference),paymentId:String(payment.id),orderId,orderNumber,tenantId,paymentRoute:String(payment.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:true,txStatus,amountExpected:Number(payment.amount_minor),amountReceived:Number.isFinite(Number(tx.amount))?Number(tx.amount):null,currency:String(tx.currency||payment.currency||''),reason:!referenceMatched?'reference_mismatch':!amountMatched?'amount_mismatch':'currency_mismatch'});
       return send(res,200,{orderId,paymentStatus:'pending',terminal:false,queryAvailable:true,message:'Paystack confirmation requires additional verification.'});
      }
      await sql`SELECT public.consume_inventory_reservations(${payment.id})`;
      const settlement=await sql`WITH wanted AS (SELECT product_id,SUM(quantity)::integer AS quantity FROM public.order_items WHERE tenant_id=${tenantId} AND order_id=${orderId} AND product_id IS NOT NULL GROUP BY product_id), payment_mark AS (UPDATE public.payments SET status='succeeded',provider_receipt=${String(tx.id||payment.provider_reference)},verified_at=now(),provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paystack:{reference:payment.provider_reference,channel:tx.channel||null,paidAt:tx.paid_at||null},statusQuerySettlement:true})}::jsonb,updated_at=now() WHERE id=${payment.id} AND tenant_id=${tenantId} AND status IN ('initiated','pending') RETURNING id,tenant_id,order_id), stock_update AS (UPDATE public.products pr SET stock_quantity=CASE WHEN pr.stock_quantity IS NULL THEN NULL ELSE pr.stock_quantity-w.quantity END,updated_at=now() FROM wanted w,payment_mark pm WHERE pr.id=w.product_id AND pr.tenant_id=${tenantId} AND (pr.stock_quantity IS NULL OR pr.stock_quantity>=w.quantity) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=pm.id) RETURNING pr.id), inventory_finalize AS (UPDATE public.payments p2 SET provider_result=p2.provider_result||jsonb_build_object('inventoryApplied',(EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') OR ((SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id))),'inventoryIssue',CASE WHEN EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') THEN 'Payment confirmed after stock reservation was released. Seller review required.' WHEN (SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) THEN NULL ELSE 'Payment confirmed, but stock changed during checkout. Seller review required.' END),updated_at=now() FROM payment_mark pm WHERE p2.id=pm.id RETURNING p2.id,p2.tenant_id,p2.order_id), queued AS (INSERT INTO public.payment_reconciliation_jobs(payment_id,tenant_id,order_id,status) SELECT id,tenant_id,order_id,'pending' FROM inventory_finalize ON CONFLICT(payment_id) DO NOTHING RETURNING id) SELECT (SELECT COUNT(*) FROM payment_mark)::int AS payment_count,(SELECT COUNT(*) FROM queued)::int AS queued_count,(SELECT COUNT(*) FROM wanted)::int AS wanted_count,(SELECT COUNT(*) FROM stock_update)::int AS stock_count`;
      if(Number(settlement[0]?.payment_count||0)>0&&Number(settlement[0]?.stock_count||0)!==Number(settlement[0]?.wanted_count||0))console.error('Status-query verified Paystack payment requires inventory review',{paymentId:payment.id,orderId});
      return send(res,200,{orderId,paymentStatus:'succeeded',receipt:String(tx.id||payment.provider_reference),terminal:true,providerResponded:true,message:'Paystack payment verified and order payment confirmed.'});
     }
     if(verifyRes.ok&&verifyJson?.status&&analysis.isTerminal&&analysis.terminalStatus){
      logPaymentCallbackFailure({provider:'paystack',stage:'status_query',reference:String(payment.provider_reference),paymentId:String(payment.id),orderId,orderNumber,tenantId,paymentRoute:String(payment.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:true,txStatus,gatewayResponse:analysis.gatewayResponse||null,apiMessage:analysis.apiMessage||null,authChannel:analysis.authChannel||null,authHistory:analysis.authHistory,amountExpected:Number(payment.amount_minor),currency:String(verifyJson?.data?.currency||payment.currency||''),reason:analysis.reasonCode,severity:'warn'});
      const failureMeta={
       paystackVerifyStatus:txStatus,
       paystackFailure:{
        txStatus,
        gatewayResponse:analysis.gatewayResponse||null,
        reasonCode:analysis.reasonCode,
        failureReason:analysis.userMessage,
        failedAt:new Date().toISOString(),
        source:'status_query'
       }
      };
      await sql`UPDATE public.payments SET status=${analysis.terminalStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify(failureMeta)}::jsonb,updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
      await releaseInventory(sql,String(payment.id));
      return send(res,200,{orderId,paymentStatus:analysis.terminalStatus,receipt:null,terminal:true,reasonCode:analysis.reasonCode,failureReason:analysis.userMessage,message:analysis.userMessage});
     }
     if((!verifyRes.ok&&verifyRes.status!==404)||verifyJson?.status===false){
      logPaymentCallbackFailure({provider:'paystack',stage:'status_query',reference:String(payment.provider_reference),paymentId:String(payment.id),orderId,orderNumber,tenantId,paymentRoute:String(payment.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),txStatus,gatewayResponse:analysis.gatewayResponse||null,apiMessage:analysis.apiMessage||null,reason:!verifyRes.ok?'verify_http_error':'verify_status_false',severity:'warn'});
     }
     return send(res,200,{orderId,paymentStatus:'pending',receipt:null,terminal:false,queryAvailable:verifyRes.ok||verifyRes.status===404,message:'Waiting for Paystack card confirmation…'});
    }catch(queryError:any){
     logPaymentCallbackFailure({provider:'paystack',stage:'status_query',reference:String(payment.provider_reference),paymentId:String(payment.id),orderId,orderNumber,tenantId,paymentRoute:String(payment.payment_route||''),reason:'status_query_exception',error:queryError});
     return send(res,200,{orderId,paymentStatus:payment.status||'pending',receipt:null,terminal:false,queryAvailable:false,message:'Still checking with Paystack.'});
    }
   }
   if(!payment.provider_checkout_id)return send(res,200,{orderId,paymentStatus:payment.status||'pending',terminal:false,queryAvailable:false});
   try{
    const config=await sql`SELECT p.provider_result,pc.shortcode,pc.environment,pc.encrypted_credentials,pc.payout_method,pc.default_payout_method,pc.party_b,pc.till_party_b,pc.paybill_party_b,pc.account_reference,pm.shortcode AS central_shortcode,pm.environment AS central_environment,pm.encrypted_credentials AS central_credentials
     FROM public.payments p LEFT JOIN public.payment_configs pc ON pc.tenant_id=p.tenant_id
     LEFT JOIN public.platform_payment_methods pm ON pm.method=CASE WHEN p.provider_result->>'paymentMethod'='paybill' THEN 'paybill' ELSE 'till' END
     WHERE p.id=${payment.id} AND p.tenant_id=${tenantId} LIMIT 1`;
    if(!config.length)throw Error('Payment configuration could not be loaded.');
    const verification=await verifyStk(paymentDarajaCredentials(config[0],env('DASNET_CREDENTIALS_ENCRYPTION_KEY')),String(payment.provider_checkout_id));
    const resultCode=String(verification.ResultCode??'');
    if(resultCode==='4999'||!resultCode){
     await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({queryResultCode:resultCode||null,queryResultDescription:String(verification.ResultDesc||'The transaction is still under processing')})}::jsonb,updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
     return send(res,200,{orderId,paymentStatus:'pending',receipt:null,terminal:false,queryAvailable:true,message:'Waiting for payment confirmation…'});
    }
    if(resultCode&&resultCode!=='0'){
     const terminalStatus=resultCode==='1032'?'cancelled':'failed';
     const desc=String(verification.ResultDesc||'Safaricom did not complete the payment.');
     logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'status_query',checkoutId:String(payment.provider_checkout_id),paymentId:String(payment.id),orderId,orderNumber,tenantId,txStatus:terminalStatus,gatewayResponse:desc,reason:'daraja_'+terminalStatus,severity:'warn',extra:{resultCode}});
     await sql`UPDATE public.payments SET status=${terminalStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({queryResultCode:resultCode,queryResultDescription:desc})}::jsonb,updated_at=now() WHERE id=${payment.id} AND status IN ('initiated','pending')`;
     await releaseInventory(sql,String(payment.id));
     return send(res,200,{orderId,paymentStatus:terminalStatus,receipt:null,terminal:true,failureReason:desc,message:desc});
    }
    // A successful STK query response is not itself a receipt. Wait for the signed callback
    // to attach the M-PESA receipt before telling the buyer that payment succeeded.
    return send(res,200,{orderId,paymentStatus:'pending',receipt:null,terminal:false,queryAvailable:true,providerResponded:resultCode==='0',message:resultCode==='0'?'Safaricom processed the request; verifying the payment receipt callback.':'Waiting for Safaricom to finish processing.'});
   }catch(queryError:any){
    logPaymentCallbackFailure({provider:'mpesa_daraja',stage:'status_query',checkoutId:String(payment.provider_checkout_id),paymentId:String(payment.id),orderId,orderNumber,tenantId,reason:'daraja_status_query_exception',error:queryError});
    return send(res,200,{orderId,paymentStatus:payment.status||'pending',receipt:null,terminal:false,queryAvailable:false,message:'Still checking with Safaricom.'});
   }
  }

  if(req.method==='GET'&&action==='customer-orders'){
   const slug=String(req.query?.slug||'').toLowerCase().trim();
   const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const customer=await buyerSession(sql,req,shops[0].id);if(!customer)return send(res,401,{error:'Sign in to view your orders.'});
   const rows=await sql`SELECT o.id,o.order_number,o.customer_name,o.customer_phone,o.customer_email,o.subtotal_minor,o.delivery_fee_minor,o.total_minor,o.discount_minor,o.coupon_code,o.created_at,o.status,o.delivery_status,o.delivery_updated_at,o.delivery_method,o.delivery_county,o.delivery_sub_county,o.delivery_estate,o.delivery_address,o.delivery_directions,o.pickup_station,
    COALESCE((SELECT json_agg(json_build_object('id',i.product_id,'name',i.product_name,'quantity',i.quantity,'price',i.unit_price_minor,'lineTotal',i.line_total_minor,'image',(SELECT p.images->>0 FROM public.products p WHERE p.id=i.product_id AND p.tenant_id=o.tenant_id LIMIT 1),'category',(SELECT p.metadata->>'category' FROM public.products p WHERE p.id=i.product_id AND p.tenant_id=o.tenant_id LIMIT 1)) ORDER BY i.created_at) FROM (SELECT product_id,product_name,unit_price_minor,SUM(quantity)::int AS quantity,SUM(line_total_minor)::bigint AS line_total_minor,MIN(created_at) AS created_at FROM public.order_items WHERE tenant_id=o.tenant_id AND order_id=o.id GROUP BY product_id,product_name,unit_price_minor) i),'[]'::json) AS items,
    pay.status AS payment_status,pay.provider,pay.provider_receipt,pay.inventory_issue,pay.payment_failure_reason
    FROM public.orders o
    LEFT JOIN LATERAL (SELECT p.status,p.provider,p.provider_receipt,p.provider_result->>'inventoryIssue' AS inventory_issue,COALESCE(NULLIF(p.provider_result->'paystackFailure'->>'failureReason',''),NULLIF(p.provider_result->>'queryResultDescription',''),NULLIF(p.provider_result->>'resultDescription','')) AS payment_failure_reason FROM public.payments p WHERE p.tenant_id=o.tenant_id AND p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) pay ON true
    WHERE o.tenant_id=${shops[0].id} AND right(regexp_replace(o.customer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${customer.phone},'[^0-9]','','g'),9) ORDER BY o.created_at DESC LIMIT 100`;
   return send(res,200,{orders:rows.map((o:any)=>({id:o.id,orderNumber:o.order_number,createdAt:o.created_at,customerName:o.customer_name,customerPhone:o.customer_phone,customerEmail:o.customer_email||'',subtotal:Number(o.subtotal_minor)/100,deliveryFee:Number(o.delivery_fee_minor||0)/100,discount:Number(o.discount_minor||0)/100,couponCode:o.coupon_code||null,total:Number(o.total_minor)/100,orderStatus:o.status,deliveryStatus:o.delivery_status||'pending_delivery',deliveryUpdatedAt:o.delivery_updated_at,deliveryMethod:o.delivery_method||'home',deliveryCounty:o.delivery_county||'',deliverySubCounty:o.delivery_sub_county||'',deliveryEstate:o.delivery_estate||'',deliveryAddress:o.delivery_address||'',deliveryDirections:o.delivery_directions||'',pickupStation:o.pickup_station||'',paymentStatus:o.provider==='cash_on_delivery'&&o.payment_status==='pending'?'cash_due':(o.payment_status||'unpaid'),paymentMethod:o.provider==='cash_on_delivery'?'delivery':(o.provider==='paystack'?'card':'mpesa'),paymentIssue:o.inventory_issue||null,paymentFailureReason:o.payment_failure_reason||null,receipt:o.provider_receipt||null,items:(o.items||[]).map((i:any)=>({id:i.id,name:i.name,quantity:Number(i.quantity),price:Number(i.price)/100,lineTotal:Number(i.lineTotal)/100}))}))});
  }
  if(req.method==='POST'&&action==='customer-payment-retry'){
   const b=req.body||{},slug=String(b.slug||'').toLowerCase().trim(),orderId=String(b.orderId||'').trim(),paymentPhone=normalizePhone(b.paymentPhone||''),requestedRetryMethod=String(b.paymentMethod||'').toLowerCase(),requestedEmail=String(b.customerEmail||'').trim().toLowerCase().slice(0,254);
   if(!slug||!orderId)return send(res,400,{error:'Order reference is required.'});
   const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const tenantId=shops[0].id,buyer=await buyerSession(sql,req,tenantId);
   if(!buyer)return send(res,401,{error:'Sign in to retry payment.'});
   const orders=await sql`SELECT id,order_number,total_minor,status,customer_phone,customer_email,delivery_method FROM public.orders WHERE id=${orderId} AND tenant_id=${tenantId} AND right(regexp_replace(customer_phone,'[^0-9]','','g'),9)=right(regexp_replace(${buyer.phone},'[^0-9]','','g'),9) LIMIT 1`;
   if(!orders.length)return send(res,404,{error:'Order not found for this buyer.'});
   const order=orders[0];
   if(['cancelled','refunded','returned'].includes(String(order.status)))return send(res,409,{error:'This order is cancelled or refunded and cannot be paid.'});
   const prior=await sql`SELECT id,status,provider,provider_checkout_id,provider_reference,payment_route,provider_result FROM public.payments WHERE tenant_id=${tenantId} AND order_id=${order.id} ORDER BY created_at DESC LIMIT 1`;
   if(prior[0]?.status==='succeeded')return send(res,409,{error:'This order is already paid.'});
   const retryWithCash=requestedRetryMethod==='delivery'||requestedRetryMethod==='cash';
   const retryWithCard=!retryWithCash&&(requestedRetryMethod==='paystack'||requestedRetryMethod==='card'||(!paymentPhone&&prior[0]?.provider==='paystack'));
   if(!retryWithCash&&!retryWithCard&&!paymentPhone)return send(res,400,{error:'Enter a valid Kenyan M-PESA phone number to receive the payment prompt.'});
   if(['initiated','pending'].includes(String(prior[0]?.status||''))){
    if(prior[0]?.provider==='cash_on_delivery'){
     if(retryWithCash){
      const dm=String(order.delivery_method||'home')==='pickup'?'pickup':'home';
      return send(res,200,{ok:true,paymentMethod:'delivery',paymentStatus:'cash_due',message:dm==='pickup'?'This order is already set to Pay on pickup.':'This order is already set to Pay on delivery.'});
     }
     await sql`UPDATE public.payments SET status='cancelled',provider_result=COALESCE(provider_result,'{}'::jsonb)||jsonb_build_object('recoveryNote','Buyer switched from cash to electronic payment'),updated_at=now() WHERE id=${prior[0].id} AND status IN ('initiated','pending')`;
     await releaseInventory(sql,String(prior[0].id));
     prior[0].status='cancelled';
    }else if(prior[0]?.provider==='paystack'){
     if(prior[0]?.status==='initiated'&&!prior[0]?.provider_checkout_id){
      await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||jsonb_build_object('recoveryNote','Paystack checkout was never initialized'),updated_at=now() WHERE id=${prior[0].id} AND status='initiated'`;
      await releaseInventory(sql,String(prior[0].id));
      prior[0].status='failed';
     }else if(prior[0]?.provider_reference){
      try{
       const creds=prior[0].payment_route==='own_paystack'?await getSellerPaystackCredentials(tenantId):await getCentralPaystackCredentials();
       const verifyRes=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(String(prior[0].provider_reference)),{headers:{Authorization:'Bearer '+creds.secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
       const verifyJson:any=await verifyRes.json().catch(()=>({})),analysis=extractPaystackFailureReason(verifyJson,verifyRes.status),txStatus=analysis.txStatus;
       if(verifyRes.ok&&verifyJson?.status&&txStatus==='success'){
        return send(res,409,{error:'Paystack reports this payment as completed. We are waiting for the verified receipt before confirming your order.'});
       }
       if((verifyRes.ok&&verifyJson?.status&&analysis.isTerminal)||verifyRes.status===404){
        const nextStatus=analysis.terminalStatus||'failed';
        if(analysis.isTerminal){
         logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(prior[0].provider_reference),paymentId:String(prior[0].id),orderId:String(order.id),orderNumber:String(order.order_number),tenantId,paymentRoute:String(prior[0].payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),txStatus,gatewayResponse:analysis.gatewayResponse||null,apiMessage:analysis.apiMessage||null,reason:analysis.reasonCode,severity:'warn'});
        }
        const failureMeta=analysis.isTerminal?{paystackVerifyStatus:txStatus,paystackFailure:{txStatus,gatewayResponse:analysis.gatewayResponse||null,reasonCode:analysis.reasonCode,failureReason:analysis.userMessage,failedAt:new Date().toISOString(),source:'recovery_verify'}}:{paystackVerifyStatus:'not_found'};
        await sql`UPDATE public.payments SET status=${nextStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify(failureMeta)}::jsonb,updated_at=now() WHERE id=${prior[0].id} AND status IN ('initiated','pending')`;
        await releaseInventory(sql,String(prior[0].id));
        prior[0].status=nextStatus;
       }else if(retryWithCard&&(prior[0]?.provider_result?.accessCode||prior[0]?.provider_checkout_id||prior[0]?.provider_result?.authorizationUrl)){
        return send(res,200,{ok:true,paymentMethod:'paystack',accessCode:String(prior[0]?.provider_result?.accessCode||prior[0]?.provider_checkout_id||'')||undefined,authorizationUrl:prior[0]?.provider_result?.authorizationUrl,reference:prior[0].provider_reference});
       }else if(!verifyRes.ok){
        logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(prior[0].provider_reference),paymentId:String(prior[0].id),orderId:String(order.id),orderNumber:String(order.order_number),tenantId,paymentRoute:String(prior[0].payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),apiMessage:analysis.apiMessage||null,reason:verifyRes.status===401||verifyRes.status===403?'verify_unauthorized':'verify_http_error'});
        return send(res,503,{error:'We could not verify the previous Paystack attempt. Please try again shortly.'});
       }else{
        return send(res,409,{error:'A card payment session is still open for this order. Complete it on Paystack or wait before switching payment methods.'});
       }
      }catch(queryError:any){
       logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(prior[0].provider_reference),paymentId:String(prior[0].id),orderId:String(order.id),orderNumber:String(order.order_number),tenantId,paymentRoute:String(prior[0].payment_route||''),reason:'recovery_verify_exception',error:queryError});
       return send(res,503,{error:'We could not verify the previous Paystack attempt. Please try again shortly.'});
      }
     }else{
      await sql`UPDATE public.payments SET status='failed',updated_at=now() WHERE id=${prior[0].id} AND status IN ('initiated','pending')`;
      await releaseInventory(sql,String(prior[0].id));
      prior[0].status='failed';
     }
    }else if(prior[0]?.status==='initiated'&&!prior[0]?.provider_checkout_id){
     await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||jsonb_build_object('recoveryNote','STK request was never recorded as accepted'),updated_at=now() WHERE id=${prior[0].id} AND status='initiated'`;
     await releaseInventory(sql,String(prior[0].id));
     prior[0].status='failed';
    }else if(prior[0]?.provider_checkout_id){
     try{
      const checkRows=await sql`SELECT p.provider_result,pc.shortcode,pc.environment,pc.encrypted_credentials,pc.payout_method,pc.default_payout_method,pc.party_b,pc.till_party_b,pc.paybill_party_b,pc.account_reference,pm.shortcode AS central_shortcode,pm.environment AS central_environment,pm.encrypted_credentials AS central_credentials
       FROM public.payments p LEFT JOIN public.payment_configs pc ON pc.tenant_id=p.tenant_id
       LEFT JOIN public.platform_payment_methods pm ON pm.method=CASE WHEN p.provider_result->>'paymentMethod'='paybill' THEN 'paybill' ELSE 'till' END
       WHERE p.id=${prior[0].id} AND p.tenant_id=${tenantId} LIMIT 1`;
      if(!checkRows.length)throw Error('Payment configuration could not be loaded.');
      const verification=await verifyStk(paymentDarajaCredentials(checkRows[0],env('DASNET_CREDENTIALS_ENCRYPTION_KEY')),String(prior[0].provider_checkout_id));
      const resultCode=String(verification.ResultCode??'');
      if(resultCode&&resultCode!=='0'){
       const terminalStatus=resultCode==='1032'?'cancelled':'failed';
       await sql`UPDATE public.payments SET status=${terminalStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({queryResultCode:resultCode,queryResultDescription:String(verification.ResultDesc||'')})}::jsonb,updated_at=now() WHERE id=${prior[0].id} AND status IN ('initiated','pending')`;
       await releaseInventory(sql,String(prior[0].id));
       prior[0].status=terminalStatus;
      }else if(resultCode==='0'){
       return send(res,409,{error:'Safaricom reports this payment as completed or still processing. We are waiting for the verified payment receipt before allowing another prompt. Do not pay again yet.'});
      }else{
       return send(res,409,{error:'Safaricom has not confirmed the previous prompt yet. Keep your phone available and try checking again shortly.'});
      }
     }catch(queryError:any){
      console.error('Pending STK query failed before retry',{paymentId:prior[0].id,error:String(queryError?.message||queryError)});
      return send(res,503,{error:'We could not confirm the previous M-PESA request with Safaricom. No second prompt was sent to avoid charging you twice. Please try again shortly.'});
     }
    }else{
     return send(res,409,{error:'The previous M-PESA request has no Safaricom reference yet. Please contact the shop before starting another payment.'});
    }
   }
   if(prior.length&&prior[0]?.status!=='failed'&&prior[0]?.status!=='cancelled'&&prior[0]?.status!=='reversed')return send(res,409,{error:'Retry is available only after a payment has failed or been cancelled.'});
   const amount=Number(order.total_minor);if(!Number.isSafeInteger(amount)||amount<1)return send(res,400,{error:'This order has an invalid total.'});
   if(retryWithCash){
    await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_delivery_enabled boolean NOT NULL DEFAULT false`;
    await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_pickup_enabled boolean NOT NULL DEFAULT false`;
    const siteRows=await sql`SELECT cash_on_delivery_enabled,cash_on_pickup_enabled FROM public.sites WHERE tenant_id=${tenantId} LIMIT 1`;
    const dm=String(order.delivery_method||'home')==='pickup'?'pickup':'home';
    const cashAllowed=dm==='pickup'?Boolean(siteRows[0]?.cash_on_pickup_enabled):Boolean(siteRows[0]?.cash_on_delivery_enabled);
    if(!cashAllowed)return send(res,409,{error:dm==='pickup'?'This shop is not accepting cash on pickup. Choose M-PESA or card instead.':'This shop is not accepting cash on delivery. Choose M-PESA or card instead.'});
    const paymentId=crypto.randomUUID(),cashPhone=normalizePhone(order.customer_phone||buyer.phone||'')||null;
    const inserted=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result) VALUES(${tenantId},${order.id},'cash_on_delivery',${cashPhone},${amount},'KES','pending',${paymentId},${JSON.stringify({paymentMethod:'delivery',source:'buyer_payment_retry_cash',collectionType:dm==='pickup'?'cash_on_pickup':'cash_on_delivery',paymentStatus:'cash_due'})}::jsonb) RETURNING id`;
    try{await reserveInventory(sql,String(inserted[0].id));}catch(reservationError:any){await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryReservationError:String(reservationError?.message||reservationError)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;if(String(reservationError?.message)==='OUT_OF_STOCK')return send(res,409,{error:'Stock changed while you were checking out. Please update your cart and try again.'});throw reservationError;}
    await audit(sql,tenantId,buyer.user_id||null,'buyer.order.cash.switched','order',order.id,{orderNumber:order.order_number,amountMinor:amount,collectionType:dm==='pickup'?'cash_on_pickup':'cash_on_delivery'});
    return send(res,200,{ok:true,paymentMethod:'delivery',paymentStatus:'cash_due',message:dm==='pickup'?'Switched to Pay on pickup. Pay cash when collecting your confirmed order.':'Switched to Pay on delivery. Pay cash when your confirmed order arrives.'});
   }
   if(retryWithCard){
    if(slug!=='kingsley'){
     const kyc=await sql`SELECT status,phone_verified_at FROM public.tenant_card_kyc WHERE tenant_id=${tenantId} LIMIT 1`;
     if(kyc[0]?.status!=='approved'||!kyc[0]?.phone_verified_at)return send(res,403,{error:'This shop has not completed card KYC. Choose M-PESA instead.'});
    }
    const routeRows=await sql`SELECT account_mode,connection_status,paystack_subaccount_code,subaccount_status FROM public.tenant_paystack_configs WHERE tenant_id=${tenantId} LIMIT 1`;
    const route=routeRows[0]?.account_mode==='own_paystack'&&routeRows[0]?.connection_status==='connected'?'own_paystack':'central_paystack';
    if(route==='central_paystack'&&(!routeRows[0]?.paystack_subaccount_code||routeRows[0]?.subaccount_status!=='active'))return send(res,409,{error:'This shop must complete Paystack settlement onboarding before card checkout is available.'});
    if(requestedEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedEmail))return send(res,400,{error:'Enter a valid email address for card checkout.'});
    const ownerEmail=(requestedEmail||String(order.customer_email||buyer.email||'')).trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))return send(res,400,{error:'Add a valid email address before card checkout.'});
    if(requestedEmail&&requestedEmail!==String(order.customer_email||'').trim().toLowerCase()){
     await sql`UPDATE public.orders SET customer_email=${ownerEmail},updated_at=now() WHERE id=${order.id} AND tenant_id=${tenantId}`;
    }
    if(requestedEmail&&!String(buyer.email||'').trim()){
     await sql`UPDATE public.store_customers SET email=${ownerEmail},updated_at=now() WHERE id=${buyer.id} AND tenant_id=${tenantId}`;
    }
    const paymentId=crypto.randomUUID(),reference='DASORD_'+crypto.randomBytes(18).toString('hex'),returnOrigin=sanitizeReturnOrigin(req);
    const inserted=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_reference,payment_route,provider_result) VALUES(${tenantId},${order.id},'paystack',${normalizePhone(order.customer_phone||buyer.phone||'')||null},${amount},'KES','initiated',${paymentId},${reference},${route},${JSON.stringify({source:'buyer_payment_retry',paymentRoute:route,returnOrigin})}::jsonb) RETURNING id`;
    try{await reserveInventory(sql,String(inserted[0].id));}catch(reservationError:any){await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryReservationError:String(reservationError?.message||reservationError)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;if(String(reservationError?.message)==='OUT_OF_STOCK')return send(res,409,{error:'Stock changed while you were checking out. Please update your cart and try again.'});throw reservationError;}
    try{
     const callbackUrl=await resolveTenantPaystackCallbackUrl(sql,tenantId,req),metadata={paymentId:inserted[0].id,tenantId,orderId:order.id,source:'buyer_payment_retry'};
     let initialized:any;
     if(route==='own_paystack'){
      const own=await getSellerPaystackCredentials(tenantId),response=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+own.secretKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({email:ownerEmail,reference,amount,currency:'KES',channels:['card'],callback_url:callbackUrl,metadata}),signal:AbortSignal.timeout(15000)}),payload:any=await response.json().catch(()=>({}));
      if(!response.ok||payload?.status!==true||!payload?.data?.authorization_url||!payload?.data?.access_code){
       logPaymentCallbackFailure({provider:'paystack',stage:'initialize',reference,paymentId:String(inserted[0].id),orderId:String(order.id),orderNumber:String(order.order_number),tenantId,paymentRoute:route,environment:own.environment,httpStatus:response.status,paystackStatus:Boolean(payload?.status),apiMessage:String(payload?.message||''),amountExpected:amount,currency:'KES',reason:response.status===401?'paystack_init_unauthorized':'paystack_init_failed'});
       throw Error(response.status===401?'Seller Paystack credentials were rejected by Paystack (401 Unauthorized).':String(payload?.message||'Seller Paystack could not initialize this KES payment.'));
      }
      initialized={authorizationUrl:payload.data.authorization_url,accessCode:payload.data.access_code,reference:payload.data.reference};
     }else initialized=await initializeCentralPaystack({email:ownerEmail,reference,amountSubunits:amount,callbackUrl,metadata,subaccountCode:String(routeRows[0].paystack_subaccount_code),channels:['card']});
     await sql`UPDATE public.payments SET provider_checkout_id=${initialized.accessCode},status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({authorizationUrl:initialized.authorizationUrl,accessCode:initialized.accessCode,reference,source:'buyer_payment_retry',paymentRoute:route,returnOrigin})}::jsonb,updated_at=now() WHERE id=${inserted[0].id} AND status='initiated'`;
     await audit(sql,tenantId,buyer.user_id||null,'buyer.order.paystack.retried','order',order.id,{orderNumber:order.order_number,amountMinor:amount,paymentRoute:route});
     return send(res,200,{ok:true,paymentMethod:'paystack',accessCode:initialized.accessCode,authorizationUrl:initialized.authorizationUrl,reference,message:'Enter your card details to complete payment.'});
    }catch(error:any){
     logPaymentCallbackFailure({provider:'paystack',stage:'initialize',reference,paymentId:String(inserted[0].id),orderId:String(order.id),orderNumber:String(order.order_number),tenantId,paymentRoute:route,reason:'retry_initialize_exception',error});
     await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({source:'buyer_payment_retry',initializationError:String(error?.message||error).slice(0,300)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id} AND status='initiated'`;
     await releaseInventory(sql,String(inserted[0].id));
     return send(res,502,{error:String(error?.message||'Could not start Paystack checkout. No card payment was confirmed.')});
    }
   }
   const configs=await sql`SELECT pc.*,pt.shortcode AS central_till_shortcode,pt.environment AS central_till_environment,pt.encrypted_credentials AS central_till_credentials,pb.shortcode AS central_paybill_shortcode,pb.environment AS central_paybill_environment,pb.encrypted_credentials AS central_paybill_credentials FROM public.tenants t LEFT JOIN public.payment_configs pc ON pc.tenant_id=t.id LEFT JOIN public.platform_payment_methods pt ON pt.method='till' LEFT JOIN public.platform_payment_methods pb ON pb.method='paybill' WHERE t.id=${tenantId} LIMIT 1`;
   const cfg=configs[0]||{},key=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');
   const method=String(cfg.default_payout_method||cfg.payout_method||'till')==='paybill'?'paybill':'till';let payment:any=null;
   try{
    if(method==='till'&&!((cfg.till_party_b)||(cfg.payout_method==='till'&&cfg.party_b)))return send(res,409,{error:'The shop Till destination is not configured.'});
    if(method==='paybill'&&!((cfg.paybill_party_b)||(cfg.payout_method==='paybill'&&cfg.party_b)))return send(res,409,{error:'The shop PayBill destination is not configured.'});
    if(method==='paybill'&&!cfg.account_reference)return send(res,409,{error:'The shop PayBill account reference is missing.'});
    const sellerBundle=cfg.encrypted_credentials?.ciphertext?decryptBundle(cfg.encrypted_credentials,key,'seller'):null;
    const sellerCredentials=sellerBundle?.credentialsByType?.[method]||(sellerBundle?.consumerKey?{...sellerBundle,shortcode:cfg.shortcode,environment:cfg.environment}:null);
    const centralBlob=method==='paybill'?cfg.central_paybill_credentials:cfg.central_till_credentials;
    if(sellerCredentials?.consumerKey&&sellerCredentials?.consumerSecret&&sellerCredentials?.passkey){
     payment={...sellerCredentials,partyB:method==='paybill'?(cfg.paybill_party_b||((cfg.payout_method||cfg.default_payout_method)==='paybill'?cfg.party_b:'')):(cfg.till_party_b||((cfg.payout_method||cfg.default_payout_method)==='till'?cfg.party_b:'')),accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};
    }else if(centralBlob?.data){
     const central=decryptBundle(centralBlob,key,'platform');
     payment={...central,shortcode:method==='paybill'?cfg.central_paybill_shortcode:cfg.central_till_shortcode,partyB:method==='paybill'?(cfg.paybill_party_b||((cfg.payout_method||cfg.default_payout_method)==='paybill'?cfg.party_b:'')):(cfg.till_party_b||((cfg.payout_method||cfg.default_payout_method)==='till'?cfg.party_b:'')),environment:method==='paybill'?cfg.central_paybill_environment:cfg.central_till_environment,accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};
    }
   }catch(e:any){console.error('Buyer retry credentials failed',e?.message||e);return send(res,503,{error:'Payment credentials could not be loaded securely.'});}
   if(!payment?.consumerKey||!payment?.consumerSecret||!payment?.passkey||!payment?.shortcode||!payment?.partyB)return send(res,503,{error:'This shop has not completed the required M-PESA payment setup.'});
   if(payment.environment!=='production')return send(res,503,{error:'Live payment retry is disabled while this shop is using sandbox credentials.'});
   const paymentId=crypto.randomUUID();
   const inserted=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result) VALUES(${tenantId},${order.id},'mpesa_daraja',${paymentPhone},${amount},'KES','initiated',${paymentId},${JSON.stringify({paymentMethod:method,source:'buyer_payment_retry'})}::jsonb) RETURNING id`;
   try{await reserveInventory(sql,String(inserted[0].id));}catch(reservationError:any){await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryReservationError:String(reservationError?.message||reservationError)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;if(String(reservationError?.message)==='OUT_OF_STOCK')return send(res,409,{error:'Stock changed while you were checking out. Please update your cart and try again.'});throw reservationError;}
   try{
    const callbackUrl=env('DASNET_DARAJA_CALLBACK_URL')||(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/payments?action=daraja-callback';
    const stk=await startStk(payment,order,paymentPhone,amount/100,payment.accountType==='CustomerPayBillOnline'?(cfg.account_reference||''):order.order_number.slice(-12),callbackUrl);
    await sql`UPDATE public.payments SET provider_checkout_id=${stk.checkoutId},status='pending',provider_result=${JSON.stringify({paymentMethod:method,source:'buyer_payment_retry',merchantRequestId:stk.merchantRequestId,response:stk.response})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;
    return send(res,200,{ok:true,checkoutRequestId:stk.checkoutId,message:'M-PESA prompt sent. Enter your PIN to complete payment.'});
   }catch(e:any){
    if(isAmbiguousStkSubmission(e)){
     await sql`UPDATE public.payments SET status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_payment_retry',stkSubmissionAmbiguous:true,manualReviewRequired:true,error:String(e?.message||'STK submission response was lost')})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;
     await sql`UPDATE public.inventory_reservations SET expires_at=now()+interval '30 minutes',updated_at=now() WHERE payment_id=${inserted[0].id} AND status='active'`;
     console.error('Buyer retry STK submission outcome is ambiguous; retained for review',e?.message||e);
     return send(res,202,{ok:true,orderId:order.id,orderNumber:order.order_number,paymentStatus:'pending',manualReviewRequired:true,chatToken:'',message:'Safaricom did not return a confirmation. Do not retry yet; this payment is being held for review to avoid duplicate prompts.'});
    }
    await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_payment_retry',error:String(e?.message||'STK request failed')})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;await releaseInventory(sql,String(inserted[0].id));
    console.error('Buyer payment retry failed',e?.message||e);return send(res,502,{error:e?.message||'Could not start the M-PESA payment prompt.'});
   }
  }
  if(req.method==='GET'&&action==='customer-chat-threads'){
   const slug=String(req.query?.slug||'').toLowerCase().trim();
   if(!slug)return send(res,400,{error:'Shop is required.'});
   const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
   const customer=await buyerSession(sql,req,shops[0].id);
   if(!customer)return send(res,401,{error:'Sign in to view your messages.'});
   const threads=await sql`SELECT o.id AS order_id,o.order_number,o.created_at,
     (SELECT m.message FROM public.order_messages m WHERE m.tenant_id=o.tenant_id AND m.order_id=o.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
     (SELECT m.created_at FROM public.order_messages m WHERE m.tenant_id=o.tenant_id AND m.order_id=o.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_at
     FROM public.orders o
     WHERE o.tenant_id=${shops[0].id} AND o.customer_phone=${customer.phone}
       AND EXISTS (SELECT 1 FROM public.order_messages m WHERE m.tenant_id=o.tenant_id AND m.order_id=o.id)
     ORDER BY last_message_at DESC NULLS LAST LIMIT 100`;
   return send(res,200,{threads});
  }
  if((req.method==='GET'||req.method==='POST')&&action==='customer-chat'){
   const b=req.body||{},tokenValue=String(req.method==='GET'?req.query?.token:b.token||'').trim(),orderId=String(req.method==='GET'?req.query?.orderId:b.orderId||'').trim(),slug=String(req.method==='GET'?req.query?.slug:b.slug||'').toLowerCase().trim();
   let rows:any[]=[];
   if(/^[a-f0-9]{64}$/.test(tokenValue)){
    rows=await sql`SELECT id,tenant_id,order_number,customer_name,status,delivery_status,delivery_updated_at,created_at,total_minor,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station FROM public.orders WHERE customer_chat_token_hash=${hash(tokenValue)} LIMIT 1`;
   }else if(orderId&&slug){
    const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;if(!shops.length)return send(res,404,{error:'Shop not found.'});
    const customer=await buyerSession(sql,req,shops[0].id);if(!customer)return send(res,401,{error:'Sign in to access this order conversation.'});
    rows=await sql`SELECT id,tenant_id,order_number,customer_name,status,delivery_status,delivery_updated_at,created_at,total_minor,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station FROM public.orders WHERE id=${orderId} AND tenant_id=${shops[0].id} AND customer_phone=${customer.phone} LIMIT 1`;
   }
   if(!rows.length)return send(res,401,{error:'This chat link is invalid or expired.'});
   const order=rows[0];
   if(req.method==='POST'){
    const message=String(b.message||'').trim().slice(0,2000);if(message.length<1)return send(res,400,{error:'Write a message before sending.'});
    const rate=await sql`SELECT count(*)::int AS n FROM public.order_messages WHERE tenant_id=${order.tenant_id} AND order_id=${order.id} AND sender_type='customer' AND created_at>now()-interval '1 minute'`;
    if(Number(rate[0]?.n||0)>=8)return send(res,429,{error:'Please wait before sending another message.'});
    await sql`INSERT INTO public.order_messages(tenant_id,order_id,sender_type,message) VALUES(${order.tenant_id},${order.id},'customer',${message})`;
    try{
     await sql`CREATE TABLE IF NOT EXISTS public.tenant_email_configs (tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,encrypted_config jsonb NOT NULL,from_email text NOT NULL,reply_to_email text NOT NULL,notification_email text,enabled boolean NOT NULL DEFAULT true,updated_at timestamptz NOT NULL DEFAULT now())`;
     await sql`ALTER TABLE public.tenant_email_configs ADD COLUMN IF NOT EXISTS notification_email text`;
     const recipients=await sql`SELECT COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,'')) AS seller_email,o.order_number,t.name AS shop_name,t.slug AS shop_slug FROM public.orders o JOIN public.tenants t ON t.id=o.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE o.id=${order.id} AND o.tenant_id=${order.tenant_id} LIMIT 1`;
     if(recipients[0]?.seller_email){
      const chatNumber=String(recipients[0].order_number||''),mail=brandedEmail(String(recipients[0].shop_name||'Your shop'),'New message from a buyer','A customer has sent a message about an order in your shop. Open the conversation in your seller dashboard to review and reply.',{'Order number':chatNumber},{buttonLabel:'Reply to buyer',buttonUrl:shopEmailOrderUrl(String(recipients[0].shop_slug||''),chatNumber,true)});
      await sendTenantTransactionalEmail(sql,String(order.tenant_id),{to:String(recipients[0].seller_email),subject:'New buyer message — '+String(recipients[0].order_number||''),...mail,idempotencyKey:'seller-order-chat-'+String(order.id)+'-'+hash(message).slice(0,16)});
     }
    }catch(emailError:any){console.error('Seller order-chat email failed',String(emailError?.message||emailError).slice(0,200));}
   }
   const messages=await sql`SELECT id,sender_type,message,created_at FROM public.order_messages WHERE tenant_id=${order.tenant_id} AND order_id=${order.id} ORDER BY created_at ASC LIMIT 100`;
   const payment=await sql`SELECT status,provider_receipt,updated_at FROM public.payments WHERE tenant_id=${order.tenant_id} AND order_id=${order.id} ORDER BY created_at DESC LIMIT 1`;
   const attachments=await sql`SELECT id,uploader_type,file_name,content_type,size_bytes,created_at FROM public.order_message_attachments WHERE tenant_id=${order.tenant_id} AND order_id=${order.id} AND upload_status='ready' AND scan_status='clean' ORDER BY created_at ASC LIMIT 100`;return send(res,200,{orderNumber:order.order_number,order:{orderNumber:order.order_number,customerName:order.customer_name,status:order.status,deliveryStatus:order.delivery_status||'pending_delivery',deliveryUpdatedAt:order.delivery_updated_at,total:Number(order.total_minor)/100,paymentStatus:payment[0]?.status||'unpaid',receipt:payment[0]?.provider_receipt||null,deliveryMethod:order.delivery_method||'home',deliveryCounty:order.delivery_county||'',deliverySubCounty:order.delivery_sub_county||'',deliveryEstate:order.delivery_estate||'',deliveryAddress:order.delivery_address||'',deliveryDirections:order.delivery_directions||'',pickupStation:order.pickup_station||''},messages,attachments});
  }
  if(req.method==='POST'&&action==='chat-attachment'){
   const b=req.body||{},mode=String(b.mode||''),tokenValue=String(b.token||'').trim();let order:any=null,tenantId='',uploader='merchant',userId:string|null=null;
   if(tokenValue){if(!/^[a-f0-9]{64}$/.test(tokenValue))return send(res,401,{error:'This chat link is invalid or expired.'});const rows=await sql`SELECT id,tenant_id FROM public.orders WHERE customer_chat_token_hash=${hash(tokenValue)} LIMIT 1`;order=rows[0];uploader='customer';}
   else if(b.orderId&&b.slug){const shops=await sql`SELECT id FROM public.tenants WHERE slug=${String(b.slug).toLowerCase()} AND status IN ('trial','active') LIMIT 1`;if(!shops.length)return send(res,404,{error:'Shop not found.'});const customer=await buyerSession(sql,req,shops[0].id);if(!customer)return send(res,401,{error:'Sign in to access this order attachment.'});const rows=await sql`SELECT id,tenant_id FROM public.orders WHERE id=${String(b.orderId)} AND tenant_id=${shops[0].id} AND customer_phone=${customer.phone} LIMIT 1`;order=rows[0];uploader='customer';}
   else if(me){const orderId=String(b.orderId||'');if(!orderId)return send(res,400,{error:'Order reference is required.'});if(!['owner','admin','editor','viewer'].includes(me.role))return send(res,403,{error:'You do not have permission to access order conversations.'});const rows=await sql`SELECT id,tenant_id FROM public.orders WHERE id=${orderId} AND tenant_id=${me.tenant_id} LIMIT 1`;order=rows[0];tenantId=me.tenant_id;userId=me.user_id;}
   if(!order)return send(res,404,{error:'Order not found or chat link expired.'});tenantId=order.tenant_id;
   if(mode==='upload'){
    if(!tokenValue&&(!me||!['owner','admin','editor'].includes(me.role)))return send(res,403,{error:'You cannot upload files from this account.'});
    const name=String(b.fileName||''),mime=String(b.contentType||''),size=Number(b.size||0),ext=(name.split('.').pop()||'').toLowerCase(),allowed=fileTypes[ext];
    if(!allowed||allowed.mime!==mime)return send(res,415,{error:'File type not allowed. Use PDF, DOC/DOCX, XLS/XLSX, TXT, JPG, PNG or WEBP.'});
    if(!Number.isSafeInteger(size)||size<1||size>10485760)return send(res,413,{error:'Each attachment must be 10 MB or smaller.'});
    const id=crypto.randomUUID(),key=tenantId+'/'+order.id+'/'+id+'-'+safeFileName(name);
    await sql`INSERT INTO public.order_message_attachments(id,tenant_id,order_id,uploader_type,uploaded_by,object_key,file_name,content_type,size_bytes) VALUES(${id},${tenantId},${order.id},${uploader},${userId},${key},${safeFileName(name)},${mime},${size})`;
    return send(res,200,{ok:true,attachmentId:id,uploadUrl:storageUrl(key,'PUT',mime),expiresIn:300});
   }
   if(mode==='complete'){
     const id=String(b.attachmentId||'');
     const pending=await sql`SELECT id,object_key,file_name,size_bytes,content_type FROM public.order_message_attachments WHERE id=${id} AND tenant_id=${tenantId} AND order_id=${order.id} AND uploader_type=${uploader} AND upload_status='pending' AND scan_status IN ('unscanned','failed') LIMIT 1`;
     if(!pending.length)return send(res,404,{error:'Attachment upload could not be confirmed.'});
     try{
      const result=await scanAttachment(pending[0].object_key,pending[0].file_name,pending[0].content_type,Number(pending[0].size_bytes));
      if(result==='infected'){
       await sql`UPDATE public.order_message_attachments SET scan_status='infected',upload_status='pending' WHERE id=${id} AND tenant_id=${tenantId}`;
       return send(res,415,{error:'This file failed the security scan and was rejected.'});
      }
      const rows=await sql`UPDATE public.order_message_attachments SET scan_status='clean',upload_status='ready' WHERE id=${id} AND tenant_id=${tenantId} AND order_id=${order.id} AND uploader_type=${uploader} AND upload_status='pending' RETURNING id,file_name,size_bytes,content_type,created_at`;
      if(!rows.length)return send(res,409,{error:'Attachment state changed. Please retry.'});
      return send(res,200,{ok:true,attachment:rows[0]});
     }catch(err:any){
      await sql`UPDATE public.order_message_attachments SET scan_status='failed',upload_status='pending' WHERE id=${id} AND tenant_id=${tenantId} AND upload_status='pending'`;
      const message=String(err?.message||'');
      console.error('DASNET attachment security check failed',message);
      if(message==='FILE_SCANNER_NOT_CONFIGURED')return send(res,503,{error:'Secure file scanning is not configured yet. Attachments are disabled until the scanner is connected.'});
      if(message==='ATTACHMENT_CONTENT_MISMATCH'||message==='ATTACHMENT_SIZE_MISMATCH')return send(res,415,{error:'The uploaded file does not match its declared type or size.'});
      return send(res,503,{error:'The file could not be security-scanned. It has been quarantined; please try again later.'});
     }
    }
    if(mode==='download'){
    const id=String(b.attachmentId||'');const rows=await sql`SELECT id,object_key,file_name,content_type FROM public.order_message_attachments WHERE id=${id} AND tenant_id=${tenantId} AND order_id=${order.id} AND upload_status='ready' AND scan_status='clean' LIMIT 1`;
    if(!rows.length)return send(res,404,{error:'Attachment not found.'});
    return send(res,200,{url:storageUrl(rows[0].object_key,'GET'),fileName:rows[0].file_name,contentType:rows[0].content_type,expiresIn:300});
   }
   return send(res,400,{error:'Invalid attachment operation.'});
  }
  if(req.method==='GET'&&action==='product-reviews'){
    const slug=String(req.query?.slug||'').toLowerCase(),productId=String(req.query?.productId||'');if(!slug||!productId)return send(res,400,{error:'Shop and product are required.'});
    const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;if(!shops.length)return send(res,404,{error:'Shop not found.'});
    const product=await sql`SELECT id FROM public.products WHERE id=${productId} AND tenant_id=${shops[0].id} AND is_active=true LIMIT 1`;if(!product.length)return send(res,404,{error:'Product not found.'});
    const rows=await sql`SELECT id,rating,review_body,customer_name,created_at FROM public.product_reviews WHERE tenant_id=${shops[0].id} AND product_id=${productId} AND status='published' ORDER BY created_at DESC LIMIT 100`;
    const summary=await sql`SELECT COALESCE(AVG(rating),0)::numeric(3,2) AS average,COUNT(*)::int AS count FROM public.product_reviews WHERE tenant_id=${shops[0].id} AND product_id=${productId} AND status='published'`;
    return send(res,200,{reviews:rows.map((r:any)=>({id:r.id,rating:r.rating,body:r.review_body,customerName:r.customer_name,createdAt:r.created_at})),summary:{average:Number(summary[0]?.average||0),count:Number(summary[0]?.count||0)}});
   }
   if(req.method==='POST'&&action==='product-reviews'){
    const b=req.body||{},slug=String(b.slug||'').toLowerCase(),productId=String(b.productId||''),chatToken=String(b.chatToken||''),orderId=String(b.orderId||''),rating=Math.max(1,Math.min(5,Math.floor(Number(b.rating)||0))),body=String(b.body||'').trim().slice(0,1200);
     if(!slug||!productId||(!chatToken&&!orderId)||rating<1||body.length<8)return send(res,400,{error:'A valid order, rating and review of at least 8 characters are required.'});
     const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;if(!shops.length)return send(res,404,{error:'Shop not found.'});
     let verified:any[]=[];
     if(chatToken){verified=await sql`SELECT o.id,o.customer_name FROM public.orders o JOIN public.order_items oi ON oi.order_id=o.id AND oi.tenant_id=o.tenant_id JOIN public.payments p ON p.order_id=o.id AND p.tenant_id=o.tenant_id WHERE o.tenant_id=${shops[0].id} AND o.customer_chat_token_hash=${hash(chatToken)} AND oi.product_id=${productId} AND p.status='succeeded' AND o.delivery_status='delivered' LIMIT 1`;}
     else{const customer=await buyerSession(sql,req,shops[0].id);if(!customer)return send(res,401,{error:'Sign in to submit a verified review.'});verified=await sql`SELECT o.id,o.customer_name FROM public.orders o JOIN public.order_items oi ON oi.order_id=o.id AND oi.tenant_id=o.tenant_id JOIN public.payments p ON p.order_id=o.id AND p.tenant_id=o.tenant_id WHERE o.id=${orderId} AND o.tenant_id=${shops[0].id} AND o.customer_phone=${customer.phone} AND oi.product_id=${productId} AND p.status='succeeded' AND o.delivery_status='delivered' LIMIT 1`;}
     if(!verified.length)return send(res,403,{error:'A completed, paid purchase of this product is required before reviewing it.'});
    await sql`INSERT INTO public.product_reviews(tenant_id,product_id,order_id,customer_name,rating,review_body,status) VALUES(${shops[0].id},${productId},${verified[0].id},${String(verified[0].customer_name||'Verified buyer').slice(0,100)},${rating},${body},'published') ON CONFLICT(order_id,product_id) DO UPDATE SET rating=EXCLUDED.rating,review_body=EXCLUDED.review_body,updated_at=now()`;
    const rows=await sql`SELECT id,rating,review_body,customer_name,created_at FROM public.product_reviews WHERE tenant_id=${shops[0].id} AND product_id=${productId} AND status='published' ORDER BY created_at DESC LIMIT 100`;
    const summary=await sql`SELECT COALESCE(AVG(rating),0)::numeric(3,2) AS average,COUNT(*)::int AS count FROM public.product_reviews WHERE tenant_id=${shops[0].id} AND product_id=${productId} AND status='published'`;
    return send(res,200,{reviews:rows.map((r:any)=>({id:r.id,rating:r.rating,body:r.review_body,customerName:r.customer_name,createdAt:r.created_at})),summary:{average:Number(summary[0]?.average||0),count:Number(summary[0]?.count||0)}});
   }
   if(!me && action!=='order')return send(res,401,{error:'Please sign in to access your seller workspace.'});
  if(req.method==='POST'&&action==='order'){
   const b=req.body||{},slug=String(b.slug||'').toLowerCase(),items=Array.isArray(b.items)?b.items:[],idempotency=String(b.idempotencyKey||'').trim().slice(0,100),requestedMethod=String(b.paymentMethod||'').toLowerCase(),deliveryMethod=String(b.deliveryMethod||'home'),deliveryCounty=String(b.deliveryCounty||'').trim().slice(0,80),deliverySubCounty=String(b.deliverySubCounty||'').trim().slice(0,100),deliveryEstate=String(b.deliveryEstate||'').trim().slice(0,160),deliveryAddress=String(b.deliveryAddress||'').trim().slice(0,300),deliveryDirections=String(b.deliveryDirections||'').trim().slice(0,500),pickupStation=String(b.pickupStation||'').trim().slice(0,200);
   const shops=await sql`SELECT id FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
   if(!shops.length)return send(res,404,{error:'Shop not found.'});
    const buyer=await buyerSession(sql,req,shops[0].id);if(!buyer)return send(res,401,{error:'Sign in to this shop before checkout.'});
   const name=String(buyer.full_name||'').trim().slice(0,120),phone=normalizePhone(buyer.phone),paymentPhone=requestedMethod==='delivery'?'':normalizePhone(b.paymentPhone||buyer.phone),checkoutEmail=String(b.customerEmail||'').trim().toLowerCase().slice(0,254),customerEmail=checkoutEmail||String(buyer.email||'').trim().toLowerCase().slice(0,254);
   if(checkoutEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(checkoutEmail))return send(res,400,{error:'Enter a valid email address or leave the email field blank.'});
   if(checkoutEmail&&checkoutEmail!==String(buyer.email||'').trim().toLowerCase())await sql`UPDATE public.store_customers SET email=${checkoutEmail},updated_at=now() WHERE id=${buyer.id} AND tenant_id=${shops[0].id}`;
   if(!name||!phone||(requestedMethod==='mpesa'&&!paymentPhone)||!['delivery','mpesa','paystack','card'].includes(requestedMethod)||!items.length||items.length>30)return send(res,400,{error:'Your buyer account, payment method or cart is invalid.'});
   if(!/^[a-zA-Z0-9:_-]{12,100}$/.test(idempotency))return send(res,400,{error:'Checkout session expired. Refresh checkout and try again.'});
   if(!['home','pickup'].includes(deliveryMethod))return send(res,400,{error:'Choose a valid delivery method.'});
   if(deliveryMethod==='home'&&(!deliveryCounty||!deliverySubCounty||!deliveryEstate||!deliveryAddress))return send(res,400,{error:'Complete county, sub-county, estate/area and physical delivery address.'});
   if(deliveryMethod==='pickup'&&(!pickupStation||!deliveryCounty||!deliverySubCounty||!deliveryEstate||!deliveryAddress))return send(res,400,{error:'Complete the pickup county, sub-county, estate, collection point and physical address.'});
   const tenantId=shops[0].id,ids=items.map((x:any)=>String(x.id||'')).filter(Boolean);
   const ps=await sql`SELECT id,name,price_minor,stock_quantity FROM public.products WHERE tenant_id=${tenantId} AND is_active=true AND id=ANY(${ids}::uuid[])`;
   if(ps.length!==new Set(ids).size)return send(res,400,{error:'One or more products are no longer available.'});
   let total=0;const lines=ps.map((p:any)=>{const qty=Math.max(1,Math.min(99,Math.floor(Number(items.find((x:any)=>x.id===p.id)?.quantity)||1)));if(p.stock_quantity!==null&&p.stock_quantity<qty)throw Error('OUT_OF_STOCK');const line=Number(p.price_minor)*qty;total+=line;return {p,qty,line};});
   if(total<=0)return send(res,400,{error:'Order total must be greater than zero.'});
   const couponCode=String(b.couponCode||'').trim().toUpperCase();let discountMinor=0;
   if(couponCode){const coupons=await sql`SELECT id,discount_type,discount_value,minimum_order_minor,max_uses,used_count FROM public.store_coupons WHERE tenant_id=${tenantId} AND code=${couponCode} AND is_active=true AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) LIMIT 1`;if(!coupons.length)return send(res,400,{error:'This coupon is invalid, expired or inactive.'});const cp=coupons[0];if(Number(cp.max_uses||0)>0&&Number(cp.used_count)>=Number(cp.max_uses))return send(res,400,{error:'This coupon has reached its redemption limit.'});if(total<Number(cp.minimum_order_minor||0))return send(res,400,{error:'Your order does not meet this coupon’s minimum spend.'});discountMinor=cp.discount_type==='percentage'?Math.round(total*Number(cp.discount_value)/100):Math.round(Number(cp.discount_value)*100);discountMinor=Math.max(0,Math.min(total,discountMinor));}
   await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_delivery_enabled boolean NOT NULL DEFAULT false`;
   await sql`ALTER TABLE public.sites ADD COLUMN IF NOT EXISTS cash_on_pickup_enabled boolean NOT NULL DEFAULT false`;
   const configs=await sql`SELECT pc.*,s.delivery_home_fee_minor,s.delivery_pickup_fee_minor,s.cash_on_delivery_enabled,s.cash_on_pickup_enabled,pt.shortcode AS central_till_shortcode,pt.environment AS central_till_environment,pt.encrypted_credentials AS central_till_credentials,pb.shortcode AS central_paybill_shortcode,pb.environment AS central_paybill_environment,pb.encrypted_credentials AS central_paybill_credentials FROM public.tenants t LEFT JOIN public.payment_configs pc ON pc.tenant_id=t.id LEFT JOIN public.sites s ON s.tenant_id=t.id LEFT JOIN public.platform_payment_methods pt ON pt.method='till' LEFT JOIN public.platform_payment_methods pb ON pb.method='paybill' WHERE t.id=${tenantId} LIMIT 1`;
   const cfg=configs[0]||{},key=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');let payment:any=null;
   if(requestedMethod==='delivery'&&!(deliveryMethod==='home'?cfg.cash_on_delivery_enabled:cfg.cash_on_pickup_enabled))return send(res,409,{error:deliveryMethod==='home'?'This shop is not accepting cash on delivery. Choose M-PESA instead.':'This shop is not accepting cash on pickup. Choose M-PESA instead.'});
   const method=requestedMethod==='paybill'?'paybill':requestedMethod==='till'?'till':((cfg.default_payout_method||cfg.payout_method||'till')==='paybill'?'paybill':'till');
   const deliveryFeeMinor=Math.max(0,Number(deliveryMethod==='pickup'?cfg.delivery_pickup_fee_minor:cfg.delivery_home_fee_minor)||0),payableTotal=total-discountMinor+deliveryFeeMinor;
   const checkoutFingerprint=hash(JSON.stringify({buyer:phone,items:lines.map((l:any)=>({id:l.p.id,quantity:l.qty,unitPrice:Number(l.p.price_minor)})).sort((a:any,b:any)=>a.id.localeCompare(b.id)),couponCode,deliveryMethod,deliveryCounty,deliverySubCounty,deliveryEstate,deliveryAddress,deliveryDirections,pickupStation,paymentPhone:requestedMethod==='delivery'?'':paymentPhone,method:requestedMethod==='delivery'?'cash':(requestedMethod==='paystack'||requestedMethod==='card')?'paystack':method,subtotalMinor:total,discountMinor,deliveryFeeMinor}));
   if(requestedMethod==='delivery'){
    const orderNo='DAS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(2).toString('hex').toUpperCase();
    const customerChatToken=crypto.randomBytes(32).toString('hex'),idem='checkout-'+idempotency;
    const orderLines=lines.map((l:any)=>({product_id:l.p.id,product_name:l.p.name,quantity:l.qty,unit_price_minor:Number(l.p.price_minor),line_total_minor:l.line}));
    const cashOrder=await sql`WITH created_order AS (
      INSERT INTO public.orders(tenant_id,order_number,customer_name,customer_phone,customer_email,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,subtotal_minor,delivery_fee_minor,total_minor,coupon_code,discount_minor,checkout_idempotency_key,checkout_fingerprint,customer_chat_token_hash,status)
      VALUES(${tenantId},${orderNo},${name},${phone},${customerEmail||null},${deliveryMethod},${deliveryCounty||null},${deliverySubCounty||null},${deliveryEstate||null},${deliveryAddress||null},${deliveryDirections||null},${pickupStation||null},${total},${deliveryFeeMinor},${payableTotal},${couponCode||null},${discountMinor},${idempotency},${checkoutFingerprint},${hash(customerChatToken)},'pending')
      ON CONFLICT (tenant_id,checkout_idempotency_key) WHERE checkout_idempotency_key IS NOT NULL DO NOTHING RETURNING id,order_number
     ), new_items AS (
      INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor)
      SELECT ${tenantId},c.id,i.product_id,i.product_name,i.quantity,i.unit_price_minor,i.line_total_minor FROM created_order c CROSS JOIN jsonb_to_recordset(${JSON.stringify(orderLines)}::jsonb) AS i(product_id uuid,product_name text,quantity integer,unit_price_minor bigint,line_total_minor bigint) RETURNING order_id
     ), new_payment AS (
      INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result)
      SELECT ${tenantId},c.id,'cash_on_delivery',${phone},${payableTotal},'KES','pending',${idem},${JSON.stringify({paymentMethod:'delivery',source:'buyer_checkout_cash',collectionType:deliveryMethod==='pickup'?'cash_on_pickup':'cash_on_delivery',paymentStatus:'cash_due'})}::jsonb FROM created_order c CROSS JOIN (SELECT COUNT(*) FROM new_items) items_ready RETURNING id,order_id
     ) SELECT c.id,c.order_number,p.id AS payment_id FROM created_order c JOIN new_payment p ON p.order_id=c.id`;
    if(!cashOrder.length){const prior=await sql`SELECT o.id,o.order_number,o.total_minor,o.subtotal_minor,o.delivery_fee_minor,o.discount_minor,o.coupon_code FROM public.orders o WHERE o.tenant_id=${tenantId} AND o.checkout_idempotency_key=${idempotency} LIMIT 1`;if(!prior.length)return send(res,409,{error:'Checkout is already being processed. Refresh your orders in a moment.'});return send(res,200,{ok:true,orderId:prior[0].id,orderNumber:prior[0].order_number,paymentStatus:'cash_due',paymentMethod:'delivery',subtotal:Number(prior[0].subtotal_minor)/100,deliveryFee:Number(prior[0].delivery_fee_minor||0)/100,discount:Number(prior[0].discount_minor||0)/100,total:Number(prior[0].total_minor)/100,couponCode:prior[0].coupon_code||null,chatToken:''});}
    await reserveInventory(sql,String(cashOrder[0].payment_id));
    if(buyer.user_id){try{await ensureBuyerCartTable(sql);await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${buyer.user_id} AND tenant_id=${tenantId}`;}catch{}}
    try{await sql`CREATE TABLE IF NOT EXISTS public.tenant_email_configs(tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,encrypted_config jsonb NOT NULL,from_email text NOT NULL,reply_to_email text NOT NULL,notification_email text,enabled boolean NOT NULL DEFAULT true,updated_at timestamptz NOT NULL DEFAULT now())`;await sql`ALTER TABLE public.tenant_email_configs ADD COLUMN IF NOT EXISTS notification_email text`;const info=await sql`SELECT o.order_number,o.customer_name,o.customer_email,t.name AS shop_name,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,''),NULLIF(ec.reply_to_email,'')) AS seller_email FROM public.orders o JOIN public.tenants t ON t.id=o.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE o.id=${cashOrder[0].id} AND o.tenant_id=${tenantId} LIMIT 1`;const order=info[0];const mail=brandedEmail(String(order?.shop_name||'Your shop'),'Cash order received','An order has been placed with cash payment due when it is delivered or collected. The order summary is included below.',{'Order number':String(order?.order_number||''),'Buyer':String(order?.customer_name||name),'Collection':deliveryMethod==='pickup'?'Cash on pickup':'Cash on delivery','Amount due':(payableTotal/100).toLocaleString('en-KE',{style:'currency',currency:'KES'})});if(order?.customer_email)await sendTenantTransactionalEmail(sql,tenantId,{to:String(order.customer_email),subject:'Order received — cash payment due',...mail,idempotencyKey:'cash-order-buyer-'+String(order.order_number)});if(order?.seller_email)await sendTenantTransactionalEmail(sql,tenantId,{to:String(order.seller_email),subject:'New cash order — '+String(order.order_number),...mail,idempotencyKey:'cash-order-seller-'+String(order.order_number)});}catch(emailError:any){console.error('Cash order notification failed',String(emailError?.message||emailError).slice(0,200));}
    return send(res,201,{ok:true,orderId:cashOrder[0].id,orderNumber:cashOrder[0].order_number,paymentStatus:'cash_due',paymentMethod:'delivery',subtotal:total/100,deliveryFee:deliveryFeeMinor/100,discount:discountMinor/100,total:payableTotal/100,couponCode:couponCode||null,chatToken:customerChatToken,message:'Order placed. Cash is due when delivered or collected; seller acceptance is required.'});
   }
   if(requestedMethod==='paystack'||requestedMethod==='card'){
    if(slug!=='kingsley'){
     const kyc=await sql`SELECT status,phone_verified_at FROM public.tenant_card_kyc WHERE tenant_id=${tenantId} LIMIT 1`;
     if(kyc[0]?.status!=='approved'||!kyc[0]?.phone_verified_at)return send(res,403,{error:'This shop has not completed card KYC. Choose M-PESA instead.'});
    }
    const routeRows=await sql`SELECT account_mode,connection_status,paystack_subaccount_code,subaccount_status FROM public.tenant_paystack_configs WHERE tenant_id=${tenantId} LIMIT 1`;
    const route=routeRows[0]?.account_mode==='own_paystack'&&routeRows[0]?.connection_status==='connected'?'own_paystack':'central_paystack';
    if(route==='central_paystack'&&(!routeRows[0]?.paystack_subaccount_code||routeRows[0]?.subaccount_status!=='active'))return send(res,409,{error:'This shop must complete Paystack settlement onboarding before card checkout is available.'});
    const ownerEmail=String(customerEmail||buyer.email||'').trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))return send(res,400,{error:'Add a valid email address before card checkout.'});
    const orderNo='DAS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(2).toString('hex').toUpperCase(),customerChatToken=crypto.randomBytes(32).toString('hex'),idem='checkout-'+idempotency;
    const orderLines=lines.map((l:any)=>({product_id:l.p.id,product_name:l.p.name,quantity:l.qty,unit_price_minor:Number(l.p.price_minor),line_total_minor:l.line}));
    const reference='DASORD_'+crypto.randomBytes(18).toString('hex'),returnOrigin=sanitizeReturnOrigin(req);
    const created=await sql`WITH created_order AS (
      INSERT INTO public.orders(tenant_id,order_number,customer_name,customer_phone,customer_email,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,subtotal_minor,delivery_fee_minor,total_minor,coupon_code,discount_minor,checkout_idempotency_key,checkout_fingerprint,customer_chat_token_hash,status)
      VALUES(${tenantId},${orderNo},${name},${phone},${ownerEmail},${deliveryMethod},${deliveryCounty||null},${deliverySubCounty||null},${deliveryEstate||null},${deliveryAddress||null},${deliveryDirections||null},${pickupStation||null},${total},${deliveryFeeMinor},${payableTotal},${couponCode||null},${discountMinor},${idempotency},${checkoutFingerprint},${hash(customerChatToken)},'pending')
      ON CONFLICT (tenant_id,checkout_idempotency_key) WHERE checkout_idempotency_key IS NOT NULL DO NOTHING RETURNING id,order_number
     ), new_items AS (
      INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor)
      SELECT ${tenantId},c.id,i.product_id,i.product_name,i.quantity,i.unit_price_minor,i.line_total_minor FROM created_order c CROSS JOIN jsonb_to_recordset(${JSON.stringify(orderLines)}::jsonb) AS i(product_id uuid,product_name text,quantity integer,unit_price_minor bigint,line_total_minor bigint) RETURNING order_id
     ), new_payment AS (
      INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_reference,payment_route,provider_result)
      SELECT ${tenantId},c.id,'paystack',${phone},${payableTotal},'KES','initiated',${idem},${reference},${route},${JSON.stringify({source:'buyer_checkout',paymentRoute:route,returnOrigin})}::jsonb FROM created_order c CROSS JOIN (SELECT COUNT(*) FROM new_items) ready RETURNING id,order_id
     ) SELECT c.id,c.order_number,p.id AS payment_id FROM created_order c JOIN new_payment p ON p.order_id=c.id`;
    let targetOrderId='',targetOrderNumber='',targetPaymentId='',targetReference=reference,targetChatToken=customerChatToken,httpStatus=201;
    if(!created.length){
     const prior=await sql`SELECT o.id,o.order_number,o.checkout_fingerprint,o.subtotal_minor,o.delivery_fee_minor,o.total_minor,o.discount_minor,o.coupon_code,
       (SELECT COUNT(*)::int FROM public.order_items i WHERE i.tenant_id=o.tenant_id AND i.order_id=o.id) AS item_count,
       p.id AS payment_id,p.status AS payment_status,p.provider,p.provider_checkout_id,p.provider_reference,p.payment_route,p.provider_result
       FROM public.orders o LEFT JOIN LATERAL (SELECT id,status,provider,provider_checkout_id,provider_reference,payment_route,provider_result FROM public.payments WHERE tenant_id=o.tenant_id AND order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON true
       WHERE o.tenant_id=${tenantId} AND o.checkout_idempotency_key=${idempotency} LIMIT 1`;
     if(!prior.length)return send(res,409,{error:'Checkout is already being processed. Refresh your orders in a moment.'});
     const existing=prior[0];
     if(existing.checkout_fingerprint!==checkoutFingerprint)return send(res,409,{error:'Your cart or delivery details changed. Start a fresh checkout to continue.'});
     if(Number(existing.item_count||0)===0){
      await sql`INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor)
        SELECT ${tenantId},${existing.id},i.product_id,i.product_name,i.quantity,i.unit_price_minor,i.line_total_minor
        FROM jsonb_to_recordset(${JSON.stringify(orderLines)}::jsonb) AS i(product_id uuid,product_name text,quantity integer,unit_price_minor bigint,line_total_minor bigint)
        WHERE NOT EXISTS (SELECT 1 FROM public.order_items WHERE tenant_id=${tenantId} AND order_id=${existing.id})`;
     }
     if(existing.payment_status==='succeeded'){
      return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'succeeded',paymentMethod:'paystack',subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,currency:'KES',chatToken:''});
     }
     if(existing.payment_status==='pending'&&existing.provider==='paystack'&&existing.provider_reference){
      try{
       const creds=existing.payment_route==='own_paystack'?await getSellerPaystackCredentials(tenantId):await getCentralPaystackCredentials();
       const verifyRes=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(String(existing.provider_reference)),{headers:{Authorization:'Bearer '+creds.secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
       const verifyJson:any=await verifyRes.json().catch(()=>({})),analysis=extractPaystackFailureReason(verifyJson,verifyRes.status),txStatus=analysis.txStatus;
       if(verifyRes.ok&&verifyJson?.status&&txStatus==='success'){
        return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'pending',paymentMethod:'paystack',subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,currency:'KES',chatToken:'',message:'Paystack processed this payment; confirming your receipt.'});
       }
       if((verifyRes.ok&&verifyJson?.status&&analysis.isTerminal)||verifyRes.status===404){
        const nextStatus=analysis.terminalStatus||'failed';
        if(analysis.isTerminal){
         logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(existing.provider_reference),paymentId:String(existing.payment_id),orderId:String(existing.id),orderNumber:String(existing.order_number),tenantId,paymentRoute:String(existing.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),txStatus,gatewayResponse:analysis.gatewayResponse||null,apiMessage:analysis.apiMessage||null,reason:analysis.reasonCode,severity:'warn'});
        }
        const failureMeta=analysis.isTerminal?{paystackVerifyStatus:txStatus,paystackFailure:{txStatus,gatewayResponse:analysis.gatewayResponse||null,reasonCode:analysis.reasonCode,failureReason:analysis.userMessage,failedAt:new Date().toISOString(),source:'recovery_verify'}}:{paystackVerifyStatus:'not_found'};
        await sql`UPDATE public.payments SET status=${nextStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify(failureMeta)}::jsonb,updated_at=now() WHERE id=${existing.payment_id} AND status IN ('initiated','pending')`;
        await releaseInventory(sql,String(existing.payment_id));
       }else if(existing.provider_result?.accessCode||existing.provider_checkout_id||existing.provider_result?.authorizationUrl){
        return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'pending',paymentMethod:'paystack',accessCode:String(existing.provider_result?.accessCode||existing.provider_checkout_id||'')||undefined,authorizationUrl:existing.provider_result?.authorizationUrl,reference:existing.provider_reference,subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,currency:'KES',chatToken:''});
       }else{
        logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(existing.provider_reference),paymentId:String(existing.payment_id),orderId:String(existing.id),orderNumber:String(existing.order_number),tenantId,paymentRoute:String(existing.payment_route||''),environment:creds.environment,httpStatus:verifyRes.status,paystackStatus:Boolean(verifyJson?.status),apiMessage:analysis.apiMessage||null,reason:verifyRes.status===401||verifyRes.status===403?'verify_unauthorized':'verify_http_error'});
        return send(res,503,{error:'We could not verify your existing Paystack session yet. Check your orders or try again shortly.'});
       }
      }catch(recoveryError:any){
       logPaymentCallbackFailure({provider:'paystack',stage:'recovery_verify',reference:String(existing.provider_reference),paymentId:String(existing.payment_id),orderId:String(existing.id),orderNumber:String(existing.order_number),tenantId,paymentRoute:String(existing.payment_route||''),reason:'recovery_verify_exception',error:recoveryError});
       if(existing.provider_result?.accessCode||existing.provider_checkout_id||existing.provider_result?.authorizationUrl){
        return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'pending',paymentMethod:'paystack',accessCode:String(existing.provider_result?.accessCode||existing.provider_checkout_id||'')||undefined,authorizationUrl:existing.provider_result?.authorizationUrl,reference:existing.provider_reference,subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,currency:'KES',chatToken:''});
       }
       return send(res,503,{error:'We could not verify your existing Paystack session yet. Check your orders or try again shortly.'});
      }
     }else if(existing.payment_status==='initiated'&&existing.payment_id){
      await sql`UPDATE public.payments SET status='failed',updated_at=now() WHERE id=${existing.payment_id} AND status='initiated'`;
      await releaseInventory(sql,String(existing.payment_id));
     }
     const retryRef='DASORD_'+crypto.randomBytes(18).toString('hex'),retryKey=crypto.randomUUID();
     const recovered=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_reference,payment_route,provider_result) VALUES(${tenantId},${existing.id},'paystack',${phone},${Number(existing.total_minor)},'KES','initiated',${retryKey},${retryRef},${route},${JSON.stringify({source:'buyer_checkout_recovery',paymentRoute:route,returnOrigin})}::jsonb) RETURNING id`;
     if(!recovered.length)return send(res,409,{error:'We could not recover this checkout. Please return to your cart and try again.'});
     targetOrderId=String(existing.id);targetOrderNumber=String(existing.order_number);targetPaymentId=String(recovered[0].id);targetReference=retryRef;targetChatToken='';httpStatus=200;
    }else{
     targetOrderId=String(created[0].id);targetOrderNumber=String(created[0].order_number);targetPaymentId=String(created[0].payment_id);
    }
    try{
     await reserveInventory(sql,targetPaymentId);
    }catch(reservationError:any){
     await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({inventoryReservationError:String(reservationError?.message||reservationError)})}::jsonb,updated_at=now() WHERE id=${targetPaymentId}`;
     if(String(reservationError?.message)==='OUT_OF_STOCK')return send(res,409,{error:'One or more items went out of stock during checkout. Update your cart and try again.'});
     throw reservationError;
    }
    try{
     const callbackUrl=await resolveTenantPaystackCallbackUrl(sql,tenantId,req),metadata={paymentId:targetPaymentId,tenantId,orderId:targetOrderId,source:'buyer_checkout'};
     let initialized:any;
     if(route==='own_paystack'){
      const own=await getSellerPaystackCredentials(tenantId),response=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+own.secretKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({email:ownerEmail,reference:targetReference,amount:payableTotal,currency:'KES',channels:['card'],callback_url:callbackUrl,metadata}),signal:AbortSignal.timeout(15000)}),payload:any=await response.json().catch(()=>({}));
      if(!response.ok||payload?.status!==true||!payload?.data?.authorization_url||!payload?.data?.access_code){
       logPaymentCallbackFailure({provider:'paystack',stage:'initialize',reference:targetReference,paymentId:targetPaymentId,orderId:targetOrderId,orderNumber:targetOrderNumber,tenantId,paymentRoute:route,environment:own.environment,httpStatus:response.status,paystackStatus:Boolean(payload?.status),apiMessage:String(payload?.message||''),amountExpected:payableTotal,currency:'KES',reason:response.status===401?'paystack_init_unauthorized':'paystack_init_failed'});
       throw Error(response.status===401?'Seller Paystack credentials were rejected by Paystack (401 Unauthorized).':String(payload?.message||'Seller Paystack could not initialize this KES payment.'));
      }
      initialized={authorizationUrl:payload.data.authorization_url,accessCode:payload.data.access_code,reference:payload.data.reference};
     }else initialized=await initializeCentralPaystack({email:ownerEmail,reference:targetReference,amountSubunits:payableTotal,callbackUrl,metadata,subaccountCode:String(routeRows[0].paystack_subaccount_code),channels:['card']});
     await sql`UPDATE public.payments SET provider_checkout_id=${initialized.accessCode},status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({authorizationUrl:initialized.authorizationUrl,accessCode:initialized.accessCode,reference:targetReference,source:'buyer_checkout',paymentRoute:route,returnOrigin})}::jsonb,updated_at=now() WHERE id=${targetPaymentId} AND status='initiated'`;
     await audit(sql,tenantId,buyer.user_id||null,'buyer.order.paystack.initialized','order',targetOrderId,{orderNumber:targetOrderNumber,amountMinor:payableTotal,paymentRoute:route});
     return send(res,httpStatus,{ok:true,orderId:targetOrderId,orderNumber:targetOrderNumber,paymentStatus:'pending',paymentMethod:'paystack',accessCode:initialized.accessCode,authorizationUrl:initialized.authorizationUrl,reference:targetReference,subtotal:total/100,deliveryFee:deliveryFeeMinor/100,discount:discountMinor/100,total:payableTotal/100,currency:'KES',chatToken:targetChatToken});
    }catch(error:any){
     logPaymentCallbackFailure({provider:'paystack',stage:'initialize',reference:targetReference,paymentId:targetPaymentId,orderId:targetOrderId,orderNumber:targetOrderNumber,tenantId,paymentRoute:route,reason:'checkout_initialize_exception',error});
     await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({source:'buyer_checkout',initializationError:String(error?.message||error).slice(0,300)})}::jsonb,updated_at=now() WHERE id=${targetPaymentId} AND status='initiated'`;
     await releaseInventory(sql,targetPaymentId);
     return send(res,502,{error:String(error?.message||'Could not start Paystack checkout. No card payment was confirmed.'),orderId:targetOrderId,orderNumber:targetOrderNumber});
    }
   }
   try{
    if(method==='till'&&!((cfg.till_party_b)||(cfg.payout_method==='till'&&cfg.party_b)))return send(res,409,{error:'A Till / Buy Goods destination is not configured for this seller.'});
    if(method==='paybill'&&!((cfg.paybill_party_b)||(cfg.payout_method==='paybill'&&cfg.party_b)))return send(res,409,{error:'A PayBill destination is not configured for this seller.'});
    if(method==='paybill'&&!cfg.account_reference)return send(res,409,{error:'A PayBill account/reference is required before requesting payment.'});
    const sellerBundle=cfg.encrypted_credentials?.ciphertext?decryptBundle(cfg.encrypted_credentials,key,'seller'):null;
    const sellerCredentials=sellerBundle?.credentialsByType?.[method]||(sellerBundle?.consumerKey?{...sellerBundle,shortcode:cfg.shortcode,environment:cfg.environment}:null);
    const centralBlob=method==='paybill'?cfg.central_paybill_credentials:cfg.central_till_credentials;
    if(sellerCredentials?.consumerKey&&sellerCredentials?.consumerSecret&&sellerCredentials?.passkey){
     payment={...sellerCredentials,partyB:method==='paybill'?(cfg.paybill_party_b||((cfg.payout_method||cfg.default_payout_method)==='paybill'?cfg.party_b:'')):(cfg.till_party_b||((cfg.payout_method||cfg.default_payout_method)==='till'?cfg.party_b:'')),accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};
    }else if(centralBlob?.data){
     const central=decryptBundle(centralBlob,key,'platform');
     payment={...central,shortcode:method==='paybill'?cfg.central_paybill_shortcode:cfg.central_till_shortcode,partyB:method==='paybill'?(cfg.paybill_party_b||((cfg.payout_method||cfg.default_payout_method)==='paybill'?cfg.party_b:'')):(cfg.till_party_b||((cfg.payout_method||cfg.default_payout_method)==='till'?cfg.party_b:'')),environment:method==='paybill'?cfg.central_paybill_environment:cfg.central_till_environment,accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};
    }
   }catch(e:any){console.error('Daraja credential load failed',e?.message||e);return send(res,503,{error:'Payment credentials could not be loaded securely. Contact the shop owner.'});}
   if(!payment?.consumerKey||!payment?.consumerSecret||!payment?.passkey||!payment?.shortcode||!payment?.partyB)return send(res,503,{error:'This shop has not completed M-PESA payment setup yet.'});
   if(payment.environment!=='production')return send(res,503,{error:'This shop is configured for Daraja sandbox. Live checkout is disabled.'});
   const orderNo='DAS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(2).toString('hex').toUpperCase();
   const customerChatToken=crypto.randomBytes(32).toString('hex'),idem='checkout-'+idempotency;
   const orderLines=lines.map((l:any)=>({product_id:l.p.id,product_name:l.p.name,quantity:l.qty,unit_price_minor:Number(l.p.price_minor),line_total_minor:l.line}));
   // One PostgreSQL statement commits the order, chat token, line items and
   // payment intent together. A failure cannot leave a half-created order.
   const o=await sql`WITH created_order AS (
     INSERT INTO public.orders(tenant_id,order_number,customer_name,customer_phone,customer_email,delivery_method,delivery_county,delivery_sub_county,delivery_estate,delivery_address,delivery_directions,pickup_station,subtotal_minor,delivery_fee_minor,total_minor,coupon_code,discount_minor,checkout_idempotency_key,checkout_fingerprint,customer_chat_token_hash,status)
     VALUES(${tenantId},${orderNo},${name},${phone},${customerEmail||null},${deliveryMethod},${deliveryCounty||null},${deliverySubCounty||null},${deliveryEstate||null},${deliveryAddress||null},${deliveryDirections||null},${pickupStation||null},${total},${deliveryFeeMinor},${payableTotal},${couponCode||null},${discountMinor},${idempotency},${checkoutFingerprint},${hash(customerChatToken)},'pending')
     ON CONFLICT (tenant_id,checkout_idempotency_key) WHERE checkout_idempotency_key IS NOT NULL DO NOTHING
     RETURNING id,order_number
   ), new_items AS (
     INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor)
     SELECT ${tenantId},c.id,i.product_id,i.product_name,i.quantity,i.unit_price_minor,i.line_total_minor
     FROM created_order c CROSS JOIN jsonb_to_recordset(${JSON.stringify(orderLines)}::jsonb) AS i(product_id uuid,product_name text,quantity integer,unit_price_minor bigint,line_total_minor bigint)
     RETURNING order_id
   ), new_payment AS (
     INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result)
     SELECT ${tenantId},c.id,'mpesa_daraja',${paymentPhone},${payableTotal},'KES','initiated',${idem},${JSON.stringify({paymentMethod:method,source:'buyer_checkout'})}::jsonb
     FROM created_order c CROSS JOIN (SELECT COUNT(*) FROM new_items) AS items_ready
     RETURNING id,order_id
   )
   SELECT c.id,c.order_number,p.id AS payment_id FROM created_order c JOIN new_payment p ON p.order_id=c.id`;
   if(!o.length){
    const prior=await sql`SELECT o.id,o.order_number,o.checkout_fingerprint,o.subtotal_minor,o.delivery_fee_minor,o.total_minor,o.discount_minor,o.coupon_code,
      (SELECT COUNT(*)::int FROM public.order_items i WHERE i.tenant_id=o.tenant_id AND i.order_id=o.id) AS item_count,
      p.status AS payment_status,p.provider_checkout_id,p.provider_result,p.id AS payment_id
      FROM public.orders o LEFT JOIN LATERAL (SELECT id,status,provider_checkout_id,provider_result FROM public.payments WHERE tenant_id=o.tenant_id AND order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON true
      WHERE o.tenant_id=${tenantId} AND o.checkout_idempotency_key=${idempotency} LIMIT 1`;
    if(!prior.length)return send(res,409,{error:'Checkout is already being processed. Refresh your orders in a moment.'});
    const existing=prior[0];
    if(existing.checkout_fingerprint!==checkoutFingerprint)return send(res,409,{error:'Your cart or delivery details changed. Start a fresh checkout to continue.'});
    // Recover an earlier interrupted checkout rather than falsely reporting success.
    if(Number(existing.item_count||0)===0){
      await sql`INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor)
        SELECT ${tenantId},${existing.id},i.product_id,i.product_name,i.quantity,i.unit_price_minor,i.line_total_minor
        FROM jsonb_to_recordset(${JSON.stringify(orderLines)}::jsonb) AS i(product_id uuid,product_name text,quantity integer,unit_price_minor bigint,line_total_minor bigint)
        WHERE NOT EXISTS (SELECT 1 FROM public.order_items WHERE tenant_id=${tenantId} AND order_id=${existing.id})`;
    }
    if(Number(existing.item_count||0)===0&&!lines.length)return send(res,409,{error:'This order has no saved items. Return to your cart and place the order again.'});
    if(existing.payment_status==='succeeded')return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'succeeded',subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,chatToken:''});
    if(existing.payment_status==='pending'&&(existing.provider_checkout_id||existing.provider_result?.manualReviewRequired||existing.provider_result?.stkSubmissionAmbiguous))return send(res,202,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'pending',manualReviewRequired:Boolean(existing.provider_result?.manualReviewRequired||existing.provider_result?.stkSubmissionAmbiguous),subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,chatToken:'',message:'A payment request may already have been sent. Do not retry yet; this order is being checked.'});
    let recoveredPaymentId=existing.payment_id;
    if(!recoveredPaymentId||['failed','cancelled'].includes(String(existing.payment_status||''))){
      const retryId=crypto.randomUUID();
      const recovered=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result)
        VALUES(${tenantId},${existing.id},'mpesa_daraja',${paymentPhone},${payableTotal},'KES','initiated',${retryId},${JSON.stringify({paymentMethod:method,source:'buyer_checkout_recovery'})}::jsonb) RETURNING id`;
      recoveredPaymentId=recovered[0]?.id;
    }
    if(!recoveredPaymentId)return send(res,409,{error:'We could not recover this checkout. Please return to your cart and try again.'});
    try{
      await reserveInventory(sql,String(recoveredPaymentId));
      const callbackUrl=env('DASNET_DARAJA_CALLBACK_URL')||(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/payments?action=daraja-callback';
      const stk=await startStk(payment,{order_number:existing.order_number},paymentPhone,payableTotal/100,payment.accountType==='CustomerPayBillOnline'?(cfg.account_reference||''):existing.order_number.slice(-12),callbackUrl);
      await sql`UPDATE public.payments SET provider_checkout_id=${stk.checkoutId},status='pending',provider_result=${JSON.stringify({paymentMethod:method,source:'buyer_checkout_recovery',merchantRequestId:stk.merchantRequestId,response:stk.response})}::jsonb,updated_at=now() WHERE id=${recoveredPaymentId}`;
      return send(res,200,{ok:true,orderId:existing.id,orderNumber:existing.order_number,paymentStatus:'pending',checkoutRequestId:stk.checkoutId,subtotal:Number(existing.subtotal_minor)/100,deliveryFee:Number(existing.delivery_fee_minor||0)/100,discount:Number(existing.discount_minor||0)/100,total:Number(existing.total_minor)/100,couponCode:existing.coupon_code||null,chatToken:'',message:'M-PESA prompt sent.'});
    }catch(error:any){
      if(isAmbiguousStkSubmission(error)){
       await sql`UPDATE public.payments SET status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_checkout_recovery',stkSubmissionAmbiguous:true,manualReviewRequired:true,error:String(error?.message||'STK submission response was lost')})}::jsonb,updated_at=now() WHERE id=${recoveredPaymentId}`;
       await sql`UPDATE public.inventory_reservations SET expires_at=now()+interval '30 minutes',updated_at=now() WHERE payment_id=${recoveredPaymentId} AND status='active'`;
       console.error('Checkout recovery STK submission outcome is ambiguous; retained for review',error?.message||error);
       return send(res,202,{ok:true,paymentStatus:'pending',manualReviewRequired:true,error:'Safaricom did not return a confirmation. Do not retry yet; this payment is being held for review to avoid duplicate prompts.'});
      }
      await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_checkout_recovery',error:String(error?.message||'STK request failed')})}::jsonb,updated_at=now() WHERE id=${recoveredPaymentId}`;await releaseInventory(sql,String(recoveredPaymentId));
      console.error('Checkout recovery STK request failed',error?.message||error);
      return send(res,502,{error:error?.message||'Could not start the M-PESA payment prompt. Please retry from order details.'});
    }
   }
   try{
    await ensureRuntimeSchema(sql);
    const context=await sql`SELECT t.name AS shop_name,t.slug,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,''),NULLIF(ec.reply_to_email,'')) AS seller_email FROM public.tenants t LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE t.id=${tenantId} LIMIT 1`;
    const shopName=String(context[0]?.shop_name||'the shop'),shopSlug=String(context[0]?.slug||''),safeTotal=(payableTotal/100).toLocaleString('en-KE',{style:'currency',currency:'KES'}),emailItems=await orderEmailItems(sql,tenantId,String(o[0].id));
    if(customerEmail&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)){
     const mail=brandedEmail(shopName,'We received your order','Thank you for your order. We have received your order details and will send another update when the payment status is confirmed.',{'Order number':orderNo,'Order total':safeTotal,'Payment status':'Awaiting M-PESA confirmation'},{items:emailItems,buttonLabel:'View my order',buttonUrl:shopEmailOrderUrl(shopSlug,orderNo)});
     await sendTenantTransactionalEmail(sql,tenantId,{to:customerEmail,subject:'Order received — '+orderNo,...mail,idempotencyKey:'order-received-'+o[0].id});
    }
    const sellerEmail=String(context[0]?.seller_email||'');
    if(sellerEmail&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail)){
     const mail=brandedEmail(shopName,'New order received','A new customer order has been placed. Sign in to your seller dashboard to review the order and arrange fulfilment.',{'Order number':orderNo,'Customer':name,'Order total':safeTotal,'Payment status':'Awaiting confirmation'},{items:emailItems,buttonLabel:'Open order',buttonUrl:shopEmailOrderUrl(shopSlug,orderNo,true)});
     await sendTenantTransactionalEmail(sql,tenantId,{to:sellerEmail,subject:'New order — '+orderNo,...mail,idempotencyKey:'seller-new-order-'+o[0].id});
    }
   }catch(emailError:any){console.error('New order email notification failed',String(emailError?.message||emailError).slice(0,220));}
   const p=[{id:o[0].payment_id}];
   try{
    await reserveInventory(sql,String(p[0].id));
    if(buyer.user_id){try{await ensureBuyerCartTable(sql);await sql`DELETE FROM public.buyer_cart_items WHERE buyer_user_id=${buyer.user_id} AND tenant_id=${tenantId}`;}catch{}}
    const callbackUrl=env('DASNET_DARAJA_CALLBACK_URL')||(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/payments?action=daraja-callback';
    const stk=await startStk(payment,o[0],paymentPhone,payableTotal/100,payment.accountType==='CustomerPayBillOnline'?(cfg.account_reference||''):orderNo.slice(-12),callbackUrl);
    await sql`UPDATE public.payments SET provider_checkout_id=${stk.checkoutId},status='pending',provider_result=${JSON.stringify({paymentMethod:method,source:'buyer_checkout',merchantRequestId:stk.merchantRequestId,response:stk.response})}::jsonb,updated_at=now() WHERE id=${p[0].id}`;
    return send(res,201,{ok:true,orderId:o[0].id,orderNumber:o[0].order_number,paymentStatus:'pending',checkoutRequestId:stk.checkoutId,chatToken:customerChatToken,subtotal:total/100,deliveryFee:deliveryFeeMinor/100,discount:discountMinor/100,total:payableTotal/100,couponCode:couponCode||null,message:'M-PESA prompt sent. Enter your PIN on your phone to complete payment.'});
   }catch(e:any){
    if(isAmbiguousStkSubmission(e)){
     await sql`UPDATE public.payments SET status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_checkout',stkSubmissionAmbiguous:true,manualReviewRequired:true,error:String(e?.message||'STK submission response was lost')})}::jsonb,updated_at=now() WHERE id=${p[0].id}`;
     await sql`UPDATE public.inventory_reservations SET expires_at=now()+interval '30 minutes',updated_at=now() WHERE payment_id=${p[0].id} AND status='active'`;
     console.error('Daraja STK submission outcome is ambiguous; retained for review',e?.message||e);
     return send(res,202,{ok:true,orderId:o[0].id,orderNumber:o[0].order_number,paymentStatus:'pending',manualReviewRequired:true,error:'Safaricom did not return a confirmation. Do not retry yet; this payment is being held for review to avoid duplicate prompts.',chatToken:customerChatToken});
    }
    await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paymentMethod:method,source:'buyer_checkout',error:String(e?.message||'STK request failed')})}::jsonb,updated_at=now() WHERE id=${p[0].id}`;await releaseInventory(sql,String(p[0].id));
    console.error('Daraja STK initiation failed',e?.message||e);
    return send(res,502,{error:e?.message||'Could not start M-PESA payment. No payment was confirmed.',orderNumber:o[0].order_number,chatToken:customerChatToken});
   }
  }
  if(!me)return send(res,401,{error:'Sign in to manage your shop.'});

  if(req.method==='GET'&&action==='store-settings'){
   await ensureRuntimeSchema(sql);
   const rows=await sql`SELECT contact_phone,contact_email,terms_and_conditions,privacy_policy,return_policy,delivery_policy,storefront_faqs,delivery_home_fee_minor,delivery_pickup_fee_minor,cash_on_delivery_enabled,cash_on_pickup_enabled FROM public.sites WHERE tenant_id=${me.tenant_id} LIMIT 1`,r=rows[0]||{};
   return send(res,200,{settings:{contactPhone:r.contact_phone||'',contactEmail:r.contact_email||'',termsAndConditions:r.terms_and_conditions||'',privacyPolicy:r.privacy_policy||'',returnPolicy:r.return_policy||'',deliveryPolicy:r.delivery_policy||'',deliveryHomeFee:Number(r.delivery_home_fee_minor||0)/100,deliveryPickupFee:Number(r.delivery_pickup_fee_minor||0)/100,cashOnDeliveryEnabled:!!r.cash_on_delivery_enabled,cashOnPickupEnabled:!!r.cash_on_pickup_enabled,faqs:Array.isArray(r.storefront_faqs)?r.storefront_faqs:[]}});
  }
  if(req.method==='POST'&&action==='store-settings'){
   await ensureRuntimeSchema(sql);
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can update buyer-facing shop policies.'});
   const b=req.body||{},phoneRaw=String(b.contactPhone||'').trim(),contactPhone=phoneRaw?normalizePhone(phoneRaw):'',email=String(b.contactEmail||'').trim().toLowerCase().slice(0,254);
   const terms=String(b.termsAndConditions||'').trim().slice(0,20000),privacy=String(b.privacyPolicy||'').trim().slice(0,20000),returns=String(b.returnPolicy||'').trim().slice(0,12000),delivery=String(b.deliveryPolicy||'').trim().slice(0,12000),homeFee=Number(b.deliveryHomeFee??0),pickupFee=Number(b.deliveryPickupFee??0),faqs=Array.isArray(b.faqs)?b.faqs.slice(0,30).map((x:any)=>({question:String(x?.question||'').trim().slice(0,240),answer:String(x?.answer||'').trim().slice(0,2000)})).filter((x:any)=>x.question.length>=3&&x.answer.length>=3):[];
   if(!Number.isFinite(homeFee)||!Number.isFinite(pickupFee)||homeFee<0||pickupFee<0||homeFee>1000000||pickupFee>1000000)return send(res,400,{error:'Enter valid delivery fees between KES 0 and KES 1,000,000.'});
   const homeFeeMinor=Math.round(homeFee*100),pickupFeeMinor=Math.round(pickupFee*100);
   if(phoneRaw&&!contactPhone)return send(res,400,{error:'Enter a valid Kenyan customer support phone number.'});
   if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Enter a valid support email address.'});
   await sql`UPDATE public.sites SET contact_phone=${contactPhone||null},whatsapp_number=${contactPhone||null},contact_email=${email||null},terms_and_conditions=${terms},privacy_policy=${privacy},return_policy=${returns},delivery_policy=${delivery},delivery_home_fee_minor=${homeFeeMinor},delivery_pickup_fee_minor=${pickupFeeMinor},cash_on_delivery_enabled=${b.cashOnDeliveryEnabled===true},cash_on_pickup_enabled=${b.cashOnPickupEnabled===true},storefront_faqs=${JSON.stringify(faqs)}::jsonb,updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   await audit(sql,me.tenant_id,me.user_id,'shop.buyer_policies.updated','shop',me.tenant_id,{termsPublished:!!terms,privacyPublished:!!privacy,returnsPublished:!!returns,deliveryPublished:!!delivery,faqCount:faqs.length});
   return send(res,200,{ok:true});
  }
  if(req.method==='GET'&&action==='coupons'){
   const rows=await sql`SELECT id,code,discount_type,discount_value,minimum_order_minor,max_uses,used_count,starts_at,expires_at,is_active,created_at FROM public.store_coupons WHERE tenant_id=${me.tenant_id} ORDER BY created_at DESC LIMIT 200`;
   return send(res,200,{coupons:rows});
  }
  if(req.method==='POST'&&action==='coupon'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to manage coupons.'});
   const b=req.body||{},id=String(b.id||''),active=typeof b.isActive==='boolean'?b.isActive:null;
   if(id&&active!==null){const r=await sql`UPDATE public.store_coupons SET is_active=${active},updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id,code,discount_type,discount_value,minimum_order_minor,max_uses,used_count,starts_at,expires_at,is_active,created_at`;return r.length?send(res,200,{coupon:r[0]}):send(res,404,{error:'Coupon not found.'});}
   const code=String(b.code||'').trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,32),type=b.discountType==='fixed'?'fixed':'percentage',value=Number(b.discountValue),minimum=Number(b.minimumOrder||0),maxUses=b.maxUses===''||b.maxUses==null?null:Number(b.maxUses),expires=b.expiresAt?new Date(String(b.expiresAt)+'T23:59:59.000Z'):null;
   if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code))return send(res,400,{error:'Coupon code must be 3–32 letters or numbers.'});
   if(!Number.isFinite(value)||value<=0||(type==='percentage'&&value>100)||value>10000000)return send(res,400,{error:'Enter a valid discount value.'});
   if(!Number.isFinite(minimum)||minimum<0||minimum>100000000)return send(res,400,{error:'Enter a valid minimum order amount.'});
   if(maxUses!==null&&(!Number.isInteger(maxUses)||maxUses<1||maxUses>10000000))return send(res,400,{error:'Maximum redemptions must be a positive whole number.'});
   if(expires&&Number.isNaN(expires.getTime()))return send(res,400,{error:'Enter a valid expiry date.'});
   const rows=await sql`INSERT INTO public.store_coupons(tenant_id,code,discount_type,discount_value,minimum_order_minor,max_uses,expires_at) VALUES(${me.tenant_id},${code},${type},${value},${Math.round(minimum*100)},${maxUses},${expires?expires.toISOString():null}) ON CONFLICT(tenant_id,code) DO UPDATE SET discount_type=EXCLUDED.discount_type,discount_value=EXCLUDED.discount_value,minimum_order_minor=EXCLUDED.minimum_order_minor,max_uses=EXCLUDED.max_uses,expires_at=EXCLUDED.expires_at,is_active=true,updated_at=now() RETURNING id,code,discount_type,discount_value,minimum_order_minor,max_uses,used_count,starts_at,expires_at,is_active,created_at`;
   await audit(sql,me.tenant_id,me.user_id,'shop.coupon.saved','coupon',rows[0].id,{code,type,value});
   return send(res,200,{coupon:rows[0]});
  }
  if(req.method==='DELETE'&&action==='coupon'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to delete coupons.'});
   const id=String(req.query?.id||''),r=await sql`DELETE FROM public.store_coupons WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
   return r.length?send(res,200,{ok:true}):send(res,404,{error:'Coupon not found.'});
  }
  if(req.method==='GET'&&action==='paystack-seller'){
   const rows=await sql`SELECT account_mode,account_email,connection_status,subaccount_status,paystack_subaccount_code,last_verified_at,updated_at,encrypted_credentials FROM public.tenant_paystack_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
    const commissionRows=await sql`SELECT commission_percent FROM public.platform_paystack_config WHERE id='central' LIMIT 1`;
   const c=rows[0]||{};
   return send(res,200,{paystack:{accountMode:c.account_mode||'central_subaccount',accountEmail:c.account_email||'',connectionStatus:c.connection_status||'not_connected',subaccountStatus:c.subaccount_status||'not_created',settlementStatus:c.settlement_status||'not_submitted',subaccountCode:c.paystack_subaccount_code||null,lastVerifiedAt:c.last_verified_at||null,ownCredentialsConfigured:!!c.encrypted_credentials?.data,centralCommissionPercent:Number(commissionRows[0]?.commission_percent??5),updatedAt:c.updated_at||null,webhookUrl:(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/paystack/seller-webhook?shop='+encodeURIComponent(String(me.slug||'')),callbackUrl:(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/paystack/seller-callback?shop='+encodeURIComponent(String(me.slug||''))}});
  }
  if(req.method==='POST'&&action==='paystack-seller'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can manage Paystack settings.'});
   const mode=String(req.body?.accountMode||'central_subaccount');
   if(!['central_subaccount','own_paystack'].includes(mode))return send(res,400,{error:'Choose a valid Paystack account mode.'});
   const existing=await sql`SELECT encrypted_credentials FROM public.tenant_paystack_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   if(mode==='central_subaccount'){
    await sql`INSERT INTO public.tenant_paystack_configs(tenant_id,account_mode,connection_status,updated_at) VALUES(${me.tenant_id},'central_subaccount','not_connected',now()) ON CONFLICT(tenant_id) DO UPDATE SET account_mode='central_subaccount',encrypted_credentials='{}'::jsonb,account_email=NULL,connection_status='not_connected',updated_at=now()`;
    await audit(sql,me.tenant_id,me.user_id,'seller.paystack.mode_changed','paystack_config',me.tenant_id,{accountMode:mode});
    return send(res,200,{ok:true,accountMode:mode});
   }
   const email=String(req.body?.accountEmail||'').trim().toLowerCase(),secretKey=String(req.body?.secretKey||'').trim();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Enter the email address registered with your Paystack account.'});
   if(!/^sk_(test|live)_[A-Za-z0-9]+$/.test(secretKey))return send(res,400,{error:'Enter a valid Paystack secret key. Do not use your public key.'});
   const response=await fetch('https://api.paystack.co/balance',{headers:{Authorization:'Bearer '+secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   const verified:any=await response.json().catch(()=>({}));
   if(!response.ok||verified?.status!==true)return send(res,400,{error:'Paystack could not verify this secret key. Check the key and account environment.'});
   const encrypted=encryptPrivate({secretKey,environment:secretKey.startsWith('sk_live_')?'live':'test'});
   await sql`INSERT INTO public.tenant_paystack_configs(tenant_id,account_mode,encrypted_credentials,account_email,connection_status,connected_at,last_verified_at,updated_at) VALUES(${me.tenant_id},'own_paystack',${JSON.stringify(encrypted)}::jsonb,${email},'connected',now(),now(),now()) ON CONFLICT(tenant_id) DO UPDATE SET account_mode='own_paystack',encrypted_credentials=EXCLUDED.encrypted_credentials,account_email=EXCLUDED.account_email,connection_status='connected',connected_at=COALESCE(public.tenant_paystack_configs.connected_at,now()),last_verified_at=now(),last_error_code=NULL,updated_at=now()`;
   await audit(sql,me.tenant_id,me.user_id,'seller.paystack.connected','paystack_config',me.tenant_id,{accountMode:mode,environment:secretKey.startsWith('sk_live_')?'live':'test',credentialEncrypted:true});
   return send(res,200,{ok:true,accountMode:mode,connectionStatus:'connected'});
  }
  if(req.method==='POST'&&action==='card-kyc-otp'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can verify the KYC phone.'});
   const mode=String(req.body?.mode||'request'),user=await sql`SELECT phone FROM public.users WHERE id=${me.user_id} LIMIT 1`,phone=normalizePhone(String(user[0]?.phone||''));
   if(!phone)return send(res,400,{error:'Add and verify a Kenyan mobile number on your seller account first.'});
   if(mode==='request'){
    const recent=await sql`SELECT id FROM public.auth_otp_challenges WHERE phone=${phone} AND purpose='card_kyc' AND created_at>now()-interval '60 seconds' AND consumed_at IS NULL LIMIT 1`;
    if(recent.length)return send(res,429,{error:'Wait 60 seconds before requesting another code.'});
    const count=await sql`SELECT count(*)::int n FROM public.auth_otp_challenges WHERE phone=${phone} AND purpose='card_kyc' AND created_at>now()-interval '1 hour'`;
    if(Number(count[0]?.n||0)>=5)return send(res,429,{error:'You have reached the hourly SMS limit. Try again later.'});
    const code=String(crypto.randomInt(0,1000000)).padStart(6,'0'),salt=crypto.randomBytes(16).toString('hex'),codeHash=hash(`${phone}:card_kyc:${salt}:${code}`);
    const challenge=await sql`INSERT INTO public.auth_otp_challenges(phone,purpose,code_hash,code_salt,request_ip_hash,expires_at) VALUES(${phone},'card_kyc',${codeHash},${salt},${hash(String(req.headers['x-forwarded-for']||'')).slice(0,32)},now()+interval '10 minutes') RETURNING id`;
    try{await sendKycOtp(phone,code);}catch(error){await sql`UPDATE public.auth_otp_challenges SET consumed_at=now() WHERE id=${challenge[0].id}`;throw error;}
    return send(res,200,{ok:true,message:'Verification code sent to your registered seller phone.'});
   }
   if(mode==='verify'){
    const code=String(req.body?.code||'').replace(/\D/g,'');
    if(!/^\d{6}$/.test(code))return send(res,400,{error:'Enter the six-digit verification code.'});
    const challenge=await sql`SELECT id,code_hash,code_salt,attempts FROM public.auth_otp_challenges WHERE phone=${phone} AND purpose='card_kyc' AND consumed_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1`;
    if(!challenge.length)return send(res,400,{error:'That code has expired. Request a new one.'});
    if(Number(challenge[0].attempts||0)>=5){await sql`UPDATE public.auth_otp_challenges SET consumed_at=now() WHERE id=${challenge[0].id}`;return send(res,429,{error:'Too many incorrect attempts. Request a new code.'});}
    const valid=hash(`${phone}:card_kyc:${challenge[0].code_salt}:${code}`)===challenge[0].code_hash;
    await sql`UPDATE public.auth_otp_challenges SET attempts=attempts+1,consumed_at=CASE WHEN ${valid} THEN now() ELSE consumed_at END WHERE id=${challenge[0].id}`;
    if(!valid)return send(res,400,{error:'Incorrect verification code.'});
    const updated=await sql`UPDATE public.tenant_card_kyc SET phone=${phone},phone_verified_at=now(),status=CASE WHEN id_front_object_key IS NOT NULL AND id_back_object_key IS NOT NULL THEN 'pending_review' ELSE 'more_information_required' END,updated_at=now() WHERE tenant_id=${me.tenant_id} RETURNING tenant_id`;
    if(!updated.length)return send(res,400,{error:'Save your KYC identity details before verifying your phone.'});
    return send(res,200,{ok:true,verified:true});
   }
   return send(res,400,{error:'Choose request or verify.'});
  }

  if(req.method==='POST'&&action==='card-kyc-document-upload'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can upload KYC documents.'});
   const kind=String(req.body?.kind||''),name=String(req.body?.fileName||''),mime=String(req.body?.contentType||''),size=Number(req.body?.size||0),ext=(name.split('.').pop()||'').toLowerCase();
   const allowed:any={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',pdf:'application/pdf'};
   if(!['id_front','id_back','business_document'].includes(kind)||!allowed[ext]||allowed[ext]!==mime)return send(res,415,{error:'Upload a JPG, PNG or PDF document.'});
   if(!Number.isSafeInteger(size)||size<1||size>5242880)return send(res,413,{error:'Each KYC document must be 5 MB or smaller.'});
   const objectKey=me.tenant_id+'/card-kyc/'+kind+'/'+crypto.randomUUID()+'-'+safeFileName(name);
   return send(res,200,{ok:true,objectKey,uploadUrl:storageUrl(objectKey,'PUT',mime),expiresIn:300,contentType:mime,size});
  }
  if(req.method==='POST'&&action==='card-kyc-document-confirm'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can confirm KYC documents.'});
   const kind=String(req.body?.kind||''),objectKey=String(req.body?.objectKey||''),mime=String(req.body?.contentType||''),size=Number(req.body?.size||0);
   if(!['id_front','id_back','business_document'].includes(kind)||!objectKey.startsWith(me.tenant_id+'/card-kyc/'+kind+'/'))return send(res,400,{error:'Invalid KYC document reference.'});
   if(!['image/jpeg','image/png','application/pdf'].includes(mime)||!Number.isSafeInteger(size)||size<1||size>5242880)return send(res,400,{error:'Invalid KYC document details.'});
   try{await validateAttachmentObject(objectKey,mime,size);}catch{return send(res,400,{error:'The uploaded document could not be verified. Please upload it again.'});}
   if(kind==='id_front')await sql`UPDATE public.tenant_card_kyc SET id_front_object_key=${objectKey},status=CASE WHEN id_back_object_key IS NOT NULL AND phone_verified_at IS NOT NULL THEN 'pending_review' ELSE 'more_information_required' END,updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   else if(kind==='id_back')await sql`UPDATE public.tenant_card_kyc SET id_back_object_key=${objectKey},status=CASE WHEN id_front_object_key IS NOT NULL AND phone_verified_at IS NOT NULL THEN 'pending_review' ELSE 'more_information_required' END,updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   else await sql`UPDATE public.tenant_card_kyc SET business_document_object_key=${objectKey},updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   return send(res,200,{ok:true,kind});
  }
  if(req.method==='POST'&&action==='paystack-subaccount-status'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can check settlement status.'});
   const rows=await sql`SELECT account_mode,paystack_subaccount_code FROM public.tenant_paystack_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   const code=String(rows[0]?.paystack_subaccount_code||'');
   if(rows[0]?.account_mode!=='central_subaccount'||!code)return send(res,409,{error:'No DASMARKET seller subaccount has been created yet.'});
   const central=await getCentralPaystackCredentials();
   const response=await fetch('https://api.paystack.co/subaccount/'+encodeURIComponent(code),{headers:{Authorization:'Bearer '+central.secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)}),payload:any=await response.json().catch(()=>({}));
   if(!response.ok||payload?.status!==true||!payload?.data?.subaccount_code)return send(res,502,{error:String(payload?.message||'Paystack could not confirm this settlement subaccount. Try again later.')});
   const verified=payload.data.is_verified===true&&payload.data.active!==false;
   const status=verified?'active':payload.data.active===false?'inactive':'pending_verification';
   const settlement=verified?'verified':payload.data.active===false?'action_required':'pending_verification';
   await sql`UPDATE public.tenant_paystack_configs SET subaccount_status=${status},settlement_status=${settlement},last_verified_at=CASE WHEN ${verified} THEN now() ELSE last_verified_at END,last_error_code=CASE WHEN ${verified} THEN NULL ELSE ${status} END,updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   await audit(sql,me.tenant_id,me.user_id,'seller.paystack.subaccount.status_checked','paystack_subaccount',me.tenant_id,{subaccountStatus:status,settlementStatus:settlement});
   return send(res,200,{ok:true,subaccountCode:code,subaccountStatus:status,settlementStatus:settlement,isVerified:verified,active:payload.data.active!==false});
  }
  if(req.method==='POST'&&action==='paystack-subaccount'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can configure settlement.'});
   const [config,kyc,user]=await Promise.all([
    sql`SELECT account_mode,subaccount_status,paystack_subaccount_code FROM public.tenant_paystack_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`,
    sql`SELECT status,phone_verified_at,id_front_object_key,id_back_object_key FROM public.tenant_card_kyc WHERE tenant_id=${me.tenant_id} LIMIT 1`,
    sql`SELECT email,phone,display_name FROM public.users WHERE id=${me.user_id} LIMIT 1`
   ]);
   if(config[0]?.account_mode!=='central_subaccount')return send(res,409,{error:'Choose the DASMARKET central Paystack account mode first.'});
   if(config[0]?.paystack_subaccount_code)return send(res,200,{ok:true,subaccountCode:config[0].paystack_subaccount_code,subaccountStatus:config[0].subaccount_status});
   if(String(me.slug||'').toLowerCase()!=='kingsley'&&(kyc[0]?.status!=='approved'||!kyc[0]?.phone_verified_at||!kyc[0]?.id_front_object_key||!kyc[0]?.id_back_object_key))return send(res,403,{error:'Complete card KYC approval, phone verification and both ID uploads before creating a settlement subaccount.'});
   const b=req.body||{},businessName=String(b.businessName||'').trim().slice(0,120),accountNumber=String(b.accountNumber||'').replace(/\s/g,''),bankCode=String(b.bankCode||'').trim(),accountName=String(b.accountName||'').trim().slice(0,120),email=String(user[0]?.email||'').trim(),phone=normalizePhone(String(user[0]?.phone||''));
   if(businessName.length<3||accountName.length<3||!/^[0-9]{5,20}$/.test(accountNumber)||!/^[A-Za-z0-9_-]{2,20}$/.test(bankCode)||!phone||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Enter the registered business name, account holder, valid bank code and account number. Your seller account must have a verified phone and email.'});
   const central=await getCentralPaystackCredentials();
   const resolveUrl='https://api.paystack.co/bank/resolve?account_number='+encodeURIComponent(accountNumber)+'&bank_code='+encodeURIComponent(bankCode);
   const resolvedResponse=await fetch(resolveUrl,{headers:{Authorization:'Bearer '+central.secretKey,Accept:'application/json'},signal:AbortSignal.timeout(12000)}),resolved:any=await resolvedResponse.json().catch(()=>({}));
   if(!resolvedResponse.ok||resolved?.status!==true||!resolved?.data?.account_number)return send(res,400,{error:String(resolved?.message||'Paystack could not verify this bank account. Check the bank code and account number.')});
   if(String(resolved.data.account_number)!==accountNumber)return send(res,400,{error:'Paystack returned a different account number. Please verify your details.'});
   const normalizedAccountName=(v:string)=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
   if(!String(resolved.data.account_name||'').trim())return send(res,400,{error:'Paystack could not return the bank account holder name. Confirm the bank code and account number before continuing.'});
   if(normalizedAccountName(String(resolved.data.account_name))!==normalizedAccountName(accountName))return send(res,400,{error:'The account holder name returned by Paystack does not match the name entered. Check the bank details before continuing.'});
   const commissionRows=await sql`SELECT commission_percent FROM public.platform_paystack_config WHERE id='central' LIMIT 1`;
   const commissionPercent=Math.min(20,Math.max(0,Number(commissionRows[0]?.commission_percent??5)));
   const createdResponse=await fetch('https://api.paystack.co/subaccount',{method:'POST',headers:{Authorization:'Bearer '+central.secretKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({business_name:businessName,settlement_bank:bankCode,account_number:accountNumber,percentage_charge:commissionPercent,primary_contact_email:email,primary_contact_name:accountName,primary_contact_phone:phone}),signal:AbortSignal.timeout(15000)}),created:any=await createdResponse.json().catch(()=>({}));
   if(!createdResponse.ok||created?.status!==true||!created?.data?.subaccount_code)return send(res,502,{error:String(created?.message||'Paystack could not create the seller settlement subaccount.')});
   const encrypted=encryptPrivate({businessName,accountName,accountNumber,bankCode,bankName:String(b.bankName||'').slice(0,100)}),verified=created.data.is_verified===true&&created.data.active!==false,status=verified?'active':created.data.active===false?'inactive':'pending_verification',settlement=verified?'verified':created.data.active===false?'action_required':'pending_verification';
   await sql`UPDATE public.tenant_paystack_configs SET encrypted_bank_details=${JSON.stringify(encrypted)}::jsonb,settlement_status=${settlement},paystack_subaccount_code=${String(created.data.subaccount_code)},subaccount_status=${status},last_verified_at=CASE WHEN ${verified} THEN now() ELSE last_verified_at END,last_error_code=CASE WHEN ${verified} THEN NULL ELSE ${status} END,updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   await audit(sql,me.tenant_id,me.user_id,'seller.paystack.subaccount.created','paystack_subaccount',me.tenant_id,{subaccountCreated:true,bankAccountVerified:true,paystackVerified:verified,percentageCharge:commissionPercent});
   return send(res,200,{ok:true,subaccountCode:String(created.data.subaccount_code),subaccountStatus:status,settlementStatus:settlement,isVerified:verified});
  }
  if(req.method==='GET'&&action==='card-kyc'){
   const rows=await sql`SELECT status,encrypted_identity,phone,phone_verified_at,id_front_object_key,id_back_object_key,business_document_object_key,submitted_at,reviewed_at,review_note FROM public.tenant_card_kyc WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   const k=rows[0]||{};
   return send(res,200,{kyc:{status:k.status||'not_submitted',identitySaved:!!k.encrypted_identity?.data,phone:k.phone||'',phoneVerified:!!k.phone_verified_at,idFrontUploaded:!!k.id_front_object_key,idBackUploaded:!!k.id_back_object_key,businessDocumentUploaded:!!k.business_document_object_key,submittedAt:k.submitted_at||null,reviewedAt:k.reviewed_at||null,reviewNote:k.review_note||''}});
  }
  if(req.method==='POST'&&action==='card-kyc'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner can submit card KYC.'});
   const fullName=String(req.body?.fullName||'').trim().slice(0,140),idNumber=String(req.body?.idNumber||'').trim().replace(/\s/g,'').slice(0,40),phoneRaw=String(req.body?.phone||'').trim(),phone=normalizePhone(phoneRaw),businessName=String(req.body?.businessName||'').trim().slice(0,140);
   if(fullName.length<3||idNumber.length<5||!phone||!businessName)return send(res,400,{error:'Enter your legal name, ID number, Kenyan phone number and registered business/shop name.'});
   const user=await sql`SELECT phone FROM public.users WHERE id=${me.user_id} LIMIT 1`;
   if(!user.length||normalizePhone(String(user[0].phone||''))!==phone)return send(res,400,{error:'Use the verified phone number already registered on your DASMARKET seller account.'});
   const encrypted=encryptPrivate({fullName,idNumber,businessName});
   await sql`INSERT INTO public.tenant_card_kyc(tenant_id,encrypted_identity,phone,status,submitted_at,updated_at) VALUES(${me.tenant_id},${JSON.stringify(encrypted)}::jsonb,${phone},'more_information_required',now(),now()) ON CONFLICT(tenant_id) DO UPDATE SET encrypted_identity=EXCLUDED.encrypted_identity,phone_verified_at=CASE WHEN public.tenant_card_kyc.phone IS DISTINCT FROM EXCLUDED.phone THEN NULL ELSE public.tenant_card_kyc.phone_verified_at END,phone=EXCLUDED.phone,status='more_information_required',submitted_at=now(),reviewed_at=NULL,reviewed_by=NULL,review_note='ID document images and fresh phone OTP verification are still required.',updated_at=now()`;
   await audit(sql,me.tenant_id,me.user_id,'seller.card_kyc.submitted','card_kyc',me.tenant_id,{phoneLast4:phone.slice(-4),identityEncrypted:true,documentsPending:true});
   return send(res,200,{ok:true,status:'more_information_required',message:'Your identity details were saved securely. ID document images and fresh phone OTP confirmation are still required before formal review.'});
  }
  if(req.method==='GET'&&action==='payment-settings'){
   const rows=await sql`SELECT payout_method,party_b,account_reference,shortcode,account_type,environment,encrypted_credentials,till_party_b,paybill_party_b,default_payout_method FROM public.payment_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   const c=rows[0]||{};
   let credentialFlags:any={consumerKey:false,consumerSecret:false,passkey:false};
   if(c.encrypted_credentials&&c.encrypted_credentials.ciphertext)credentialFlags={consumerKey:true,consumerSecret:true,passkey:true};
   return send(res,200,{payoutMethod:c.payout_method||'till',partyB:c.party_b||'',accountReference:c.account_reference||'',tillPartyB:c.till_party_b||((c.payout_method||'till')==='till'?c.party_b||'':''),paybillPartyB:c.paybill_party_b||((c.payout_method||'till')==='paybill'?c.party_b||'':''),defaultPayoutMethod:c.default_payout_method||c.payout_method||'till',shortcode:c.shortcode||'',accountType:c.account_type||null,environment:c.environment||'production',credentialsConfigured:credentialFlags});
  }
  if(req.method==='POST'&&action==='payout-settings'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can update payout settings.'});
   const b=req.body||{},till=String(b.tillPartyB||'').replace(/\s/g,'').slice(0,20),paybill=String(b.paybillPartyB||'').replace(/\s/g,'').slice(0,20),account=String(b.accountReference||'').trim().slice(0,32),method=b.defaultPayoutMethod==='paybill'?'paybill':'till';
   if(till&&!/^\d{5,12}$/.test(till))return send(res,400,{error:'Enter a valid Till number (5–12 digits).'});
   if(paybill&&!/^\d{5,12}$/.test(paybill))return send(res,400,{error:'Enter a valid PayBill number (5–12 digits).'});
   if(!till&&!paybill)return send(res,400,{error:'Enter at least one Till or PayBill destination.'});
   if(paybill&&!/^[A-Za-z0-9-]{1,32}$/.test(account))return send(res,400,{error:'Enter the account number/reference required by the PayBill.'});
   if(method==='till'&&!till)return send(res,400,{error:'Add a Till number or choose PayBill as the default.'});
   if(method==='paybill'&&!paybill)return send(res,400,{error:'Add a PayBill number or choose Till as the default.'});
   const partyB=method==='paybill'?paybill:till,type=method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline';
   await sql`INSERT INTO public.payment_configs(tenant_id,provider,environment,party_b,account_reference,payout_method,account_type,till_party_b,paybill_party_b,default_payout_method,is_enabled) VALUES(${me.tenant_id},'mpesa_daraja','production',${partyB},${paybill?account:null},${method},${type},${till||null},${paybill||null},${method},true) ON CONFLICT(tenant_id) DO UPDATE SET party_b=EXCLUDED.party_b,account_reference=EXCLUDED.account_reference,payout_method=EXCLUDED.payout_method,account_type=EXCLUDED.account_type,till_party_b=COALESCE(EXCLUDED.till_party_b,payment_configs.till_party_b),paybill_party_b=COALESCE(EXCLUDED.paybill_party_b,payment_configs.paybill_party_b),default_payout_method=EXCLUDED.default_payout_method,updated_at=now()`;
   await audit(sql,me.tenant_id,me.user_id,'payout.destination.updated','payment_config',me.tenant_id,{defaultMethod:method,tillConfigured:!!till,paybillConfigured:!!paybill});
   return send(res,200,{ok:true,defaultPayoutMethod:method,accountType:type});
  }
  if(['email-credentials','email-test'].includes(action)){
   // Provisioned by db/migrations/0029_tenant_resend_email.sql and 0031_tenant_email_notification_recipient.sql.
   if(req.method==='GET'&&action==='email-credentials'){
    const rows=await sql`SELECT ec.from_email,ec.reply_to_email,ec.notification_email,ec.enabled,ec.updated_at,u.email AS owner_email FROM public.tenant_email_configs ec LEFT JOIN public.users u ON u.id=${me.user_id} WHERE ec.tenant_id=${me.tenant_id} LIMIT 1`;
    const row=rows[0];
    return send(res,200,{configured:!!row?.enabled,fromEmail:row?.from_email||'',replyToEmail:row?.reply_to_email||'',notificationEmail:row?.notification_email||row?.owner_email||'',updatedAt:row?.updated_at||null,apiKeyConfigured:!!row?.enabled});
   }
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can manage email credentials.'});
   const encryptionKey=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');
   if(!encryptionKey)return send(res,503,{error:'Secure credential storage is not configured. Contact DASMARKET support.'});
   if(action==='email-credentials'&&req.method==='POST'){
    const b=req.body||{},fromEmail=String(b.fromEmail||'').trim().toLowerCase(),replyToEmail=String(b.replyToEmail||'').trim().toLowerCase(),fromName=String(b.fromName||me.shop_name||'').trim().slice(0,100),notificationEmail=String(b.notificationEmail||'').trim().toLowerCase().slice(0,254);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyToEmail))return send(res,400,{error:'Enter valid sender and reply-to email addresses.'});
    if(notificationEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notificationEmail))return send(res,400,{error:'Enter a valid order notification email address.'});
    const current=await sql`SELECT encrypted_config FROM public.tenant_email_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
    let secret:any={};
    if(current[0]?.encrypted_config?.ciphertext){try{secret=decryptTenantEmailConfig(current[0].encrypted_config)}catch{return send(res,500,{error:'Saved Resend credentials could not be decrypted. Contact support before replacing them.'});}}
    const supplied=String(b.apiKey||'').trim();
    if(supplied){if(!/^re_[A-Za-z0-9_-]{10,}$/.test(supplied))return send(res,400,{error:'That does not look like a valid Resend API key.'});secret.apiKey=supplied;}
    if(b.clearApiKey===true)secret.apiKey='';
    if(!secret.apiKey)return send(res,400,{error:'Enter your Resend API key before saving.'});
    secret.fromName=fromName;
    const encrypted=encryptTenantEmailConfig(secret);
    await sql`INSERT INTO public.tenant_email_configs(tenant_id,encrypted_config,from_email,reply_to_email,notification_email,enabled,updated_at) VALUES(${me.tenant_id},${JSON.stringify(encrypted)}::jsonb,${fromEmail},${replyToEmail},${notificationEmail||null},true,now()) ON CONFLICT(tenant_id) DO UPDATE SET encrypted_config=EXCLUDED.encrypted_config,from_email=EXCLUDED.from_email,reply_to_email=EXCLUDED.reply_to_email,notification_email=EXCLUDED.notification_email,enabled=true,updated_at=now()`;
    await audit(sql,me.tenant_id,me.user_id,'email.resend.credentials.updated','email_config',me.tenant_id,{fromEmail,replyToEmail,apiKeyStoredEncrypted:true});
    return send(res,200,{ok:true,configured:true,fromEmail,replyToEmail,notificationEmail,apiKeyConfigured:true,message:'Resend credentials encrypted and saved.'});
   }
   if(action==='email-test'&&req.method==='POST'){
    const rows=await sql`SELECT encrypted_config,from_email,reply_to_email,enabled FROM public.tenant_email_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
    if(!rows[0]?.enabled)return send(res,400,{error:'Save your Resend settings first.'});
    const recipient=String(req.body?.to||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return send(res,400,{error:'Enter a valid test recipient email address.'});
    let secret:any;try{secret=decryptTenantEmailConfig(rows[0].encrypted_config)}catch{return send(res,500,{error:'Saved Resend credentials could not be decrypted.'});}
    const test=brandedEmail(me.shop_name||'Your shop','Your email connection is working','This is a test email from your shop. Future customer notifications will use this sender.');
    const result=await sendUsingResendConfig(String(secret.apiKey||''),rows[0].from_email,String(secret.fromName||me.shop_name||''),rows[0].reply_to_email,{to:recipient,subject:'Test email from '+(me.shop_name||'your shop'),...test});
    if(!result.sent)return send(res,502,{error:'Resend rejected the test email. Check that your API key is valid and the sender domain is verified in Resend.'});
    await audit(sql,me.tenant_id,me.user_id,'email.resend.test_sent','email_config',me.tenant_id,{recipient});
    return send(res,200,{ok:true,message:'Test email accepted by Resend.',emailId:result.id});
   }
   return send(res,405,{error:'Method not allowed.'});
  }
  if(req.method==='GET'&&action==='api-credentials'){
   const rows=await sql`SELECT encrypted_credentials,shortcode,environment,account_type FROM public.payment_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   const row=rows[0]||{};let bundle:any={};
   if(row.encrypted_credentials?.ciphertext){try{bundle=decryptBundle(row.encrypted_credentials,env('DASNET_CREDENTIALS_ENCRYPTION_KEY'),'seller')}catch(e:any){console.error('Daraja metadata decrypt failed',e?.message||e);}}
   const saved=bundle.credentialsByType||{};
   const legacyKey=row.account_type==='CustomerPayBillOnline'?'paybill':'till';
   const legacy=!bundle.credentialsByType&&bundle.consumerKey?{[legacyKey]:{...bundle,shortcode:row.shortcode,environment:row.environment}}:{};
   const sets={...legacy,...saved};
   return send(res,200,{credentialsByType:{till:{configured:!!(sets.till?.consumerKey&&sets.till?.consumerSecret&&sets.till?.passkey),shortcode:sets.till?.shortcode||'',environment:sets.till?.environment||'production'},paybill:{configured:!!(sets.paybill?.consumerKey&&sets.paybill?.consumerSecret&&sets.paybill?.passkey),shortcode:sets.paybill?.shortcode||'',environment:sets.paybill?.environment||'production'}}});
  }
  if(req.method==='POST'&&action==='api-credentials'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can update API credentials.'});
   const b=req.body||{},type=b.accountType==='CustomerPayBillOnline'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline',shortcode=String(b.shortcode||'').trim().slice(0,20),environment=b.environment==='sandbox'?'sandbox':'production';
   const key=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');
   if(!key)return send(res,503,{error:'Secure credential storage is not configured. Contact DASNET support.'});
   const raw=Buffer.from(key,'base64');if(raw.length!==32)return send(res,503,{error:'Credential encryption configuration is invalid.'});
   const current=await sql`SELECT encrypted_credentials,account_type,shortcode,environment FROM public.payment_configs WHERE tenant_id=${me.tenant_id} LIMIT 1`;
   let stored:any={credentialsByType:{}};
   if(current[0]?.encrypted_credentials?.ciphertext){
    try{const old=current[0].encrypted_credentials,dec=crypto.createDecipheriv('aes-256-gcm',raw,Buffer.from(old.iv,'base64'));dec.setAuthTag(Buffer.from(old.tag,'base64'));const prior=JSON.parse(Buffer.concat([dec.update(Buffer.from(old.ciphertext,'base64')),dec.final()]).toString('utf8'));if(prior.credentialsByType)stored=prior;else{const oldKey=current[0].account_type==='CustomerPayBillOnline'?'paybill':'till';stored.credentialsByType[oldKey]={...prior,shortcode:current[0].shortcode,environment:current[0].environment||'production'};}}catch{return send(res,500,{error:'Saved credentials could not be decrypted. Contact support before replacing them.'});}
   }
   const method=type==='CustomerPayBillOnline'?'paybill':'till',previous=stored.credentialsByType[method]||{};
   const config:any={...previous,shortcode,environment};
   for(const field of ['consumerKey','consumerSecret','passkey'])if(typeof b[field]==='string'&&b[field].trim())config[field]=b[field].trim();
   if(!config.shortcode||!config.consumerKey||!config.consumerSecret||!config.passkey)return send(res,400,{error:'Enter shortcode, consumer key, consumer secret and passkey for this transaction type. Blank secret fields preserve that type’s saved values.'});
   stored.credentialsByType[method]=config;
   const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',raw,iv),encrypted=Buffer.concat([cipher.update(JSON.stringify(stored),'utf8'),cipher.final()]);
   const bundle={iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')};
   await sql`INSERT INTO public.payment_configs(tenant_id,provider,environment,shortcode,account_type,encrypted_credentials,is_enabled) VALUES(${me.tenant_id},'mpesa_daraja',${environment},${shortcode},${type},${JSON.stringify(bundle)}::jsonb,true) ON CONFLICT(tenant_id) DO UPDATE SET environment=EXCLUDED.environment,shortcode=EXCLUDED.shortcode,account_type=EXCLUDED.account_type,encrypted_credentials=EXCLUDED.encrypted_credentials,is_enabled=true,updated_at=now()`;
   await audit(sql,me.tenant_id,me.user_id,'daraja.credentials.updated','payment_config',me.tenant_id,{accountType:type,environment,shortcode,credentialsEncrypted:true});
   return send(res,200,{ok:true,accountType:type,environment,credentialsConfigured:true});
  }
  if(req.method==='GET'&&action==='transactions'){
   const rows=await sql`SELECT p.id,p.order_id,p.provider,p.provider_checkout_id,p.provider_receipt,p.phone,p.amount_minor,p.currency,p.status,p.created_at,p.verified_at,o.order_number FROM public.payments p LEFT JOIN public.orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id WHERE p.tenant_id=${me.tenant_id} ORDER BY p.created_at DESC LIMIT 200`;
   return send(res,200,{transactions:rows.map((p:any)=>({...p,amount:Number(p.amount_minor)/100}))});
  }
  if(req.method==='GET'&&action==='tickets'){
   const rows=await sql`SELECT id,ticket_number,subject,category,priority,status,message,response,created_at,updated_at FROM public.support_tickets WHERE tenant_id=${me.tenant_id} ORDER BY created_at DESC LIMIT 100`;
   return send(res,200,{tickets:rows});
  }
  if(req.method==='POST'&&action==='ticket'){
   const b=req.body||{},subject=String(b.subject||'').trim().slice(0,140),message=String(b.message||'').trim().slice(0,4000),category=String(b.category||'general').slice(0,40);
   if(subject.length<4||message.length<10)return send(res,400,{error:'Enter a subject and at least 10 characters describing the issue.'});
   const count=await sql`SELECT count(*)::int AS n FROM public.support_tickets WHERE tenant_id=${me.tenant_id} AND created_at>now()-interval '1 hour'`;
   if(Number(count[0]?.n||0)>=10)return send(res,429,{error:'Ticket limit reached. Please try again later.'});
   const ticket='DS-'+Date.now().toString(36).toUpperCase();
   const row=await sql`INSERT INTO public.support_tickets(tenant_id,user_id,ticket_number,subject,category,priority,message) VALUES(${me.tenant_id},${me.user_id},${ticket},${subject},${category},'normal',${message}) RETURNING id,ticket_number,subject,status,created_at`;
   await audit(sql,me.tenant_id,me.user_id,'support.ticket.created','ticket',row[0].id,{ticketNumber:ticket,category});
   try{
    const owner=await sql`SELECT email,display_name FROM public.users WHERE id=${me.user_id} LIMIT 1`;
    const mail=brandedEmail('DASMARKET','Support request received','We have received your support request. Our team will review it and respond through your seller dashboard.',{'Ticket number':ticket,'Subject':subject,'Category':category});
    if(owner[0]?.email)await sendTransactionalEmail({to:String(owner[0].email),subject:'DASMARKET support ticket received — '+ticket,...mail,idempotencyKey:'support-ticket-receipt-'+row[0].id});
    const admins=(env('DAS_PLATFORM_ADMIN_EMAILS')||env('SUPPORT_EMAIL')||'support@dasnet.co.ke').split(',').map((v:string)=>v.trim()).filter((v:string)=>/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v));
    for(const to of admins){const adminMail=brandedEmail('DASMARKET','New seller support ticket','A seller has opened a support ticket. Sign in to the platform admin dashboard to review it.',{'Ticket number':ticket,'Shop':String(me.shop_name||''),'Subject':subject,'Category':category});await sendTransactionalEmail({to,subject:'New seller support ticket — '+ticket,...adminMail,idempotencyKey:'support-ticket-admin-'+row[0].id+'-'+hash(to).slice(0,8)});}
   }catch(emailError:any){console.error('Support ticket email failed',String(emailError?.message||emailError).slice(0,200));}
   return send(res,201,{ticket:row[0]});
  }
  if(req.method==='GET'&&action==='subscription'){
   await sql`INSERT INTO public.subscription_plans(code,name,description,price_minor,currency,interval_days,is_active,is_featured,sort_order,features) VALUES('lifetime-license','Lifetime platform licence','One-time payment for lifetime use of the full DASMARKET platform for this shop. Hosting, domain renewals, third-party services and optional maintenance are billed separately.',25000000,'KES',36500,true,false,50,'{"product_limit":0,"staff_limit":0,"custom_domain":true,"advanced_analytics":true,"coupons":true,"promotions":true,"priority_support":true}'::jsonb) ON CONFLICT(code) DO NOTHING`;
   const [subs,plans,config,lastPayment,trialConfig]=await Promise.all([
    sql`SELECT s.id,s.status,s.trial_ends_at,s.current_period_start,s.current_period_end,s.updated_at,p.id AS plan_id,p.code,p.name,p.description,p.price_minor,p.currency,p.interval_days,p.features FROM public.subscriptions s JOIN public.subscription_plans p ON p.id=s.plan_id WHERE s.tenant_id=${me.tenant_id} ORDER BY s.created_at DESC LIMIT 1`,
    sql`SELECT id,code,name,description,price_minor,currency,interval_days,is_featured,features FROM public.subscription_plans WHERE is_active=true ORDER BY sort_order,price_minor`,
    sql`SELECT setting_value FROM public.platform_settings WHERE setting_key='subscription_payment' LIMIT 1`,
    sql`SELECT id,status,amount_minor,provider_receipt,created_at FROM public.payments WHERE tenant_id=${me.tenant_id} AND provider_result->>'source' IN ('seller_subscription','seller_lifetime_license') ORDER BY created_at DESC LIMIT 1`,
    sql`SELECT COALESCE((setting_value->>'trial_days')::int,7) AS trial_days FROM public.platform_settings WHERE setting_key='subscription' LIMIT 1`
   ]);
   let currentSubscription=subs[0]||null;
   // Legacy shops created before subscription rollout receive a one-time trial on first billing access.
   // New registrations already receive their trial in api/auth.ts, so their original registration clock is preserved.
   if(!currentSubscription){
    const [trialCfg,defaultPlan]=await Promise.all([
     sql`SELECT COALESCE((setting_value->>'trial_days')::int,7) AS trial_days FROM public.platform_settings WHERE setting_key='subscription' LIMIT 1`,
     sql`SELECT id FROM public.subscription_plans WHERE is_active=true ORDER BY sort_order ASC,price_minor ASC LIMIT 1`
    ]);
    if(defaultPlan.length){
     const days=Math.max(0,Math.min(30,Number(trialCfg[0]?.trial_days??7)));
     const trialEnd=days>0?new Date(Date.now()+days*86400000).toISOString():null;
     await sql`INSERT INTO public.subscriptions(tenant_id,plan_id,status,trial_ends_at,current_period_start,current_period_end)
      SELECT ${me.tenant_id},${defaultPlan[0].id},${days>0?'trialing':'past_due'},${trialEnd},now(),${trialEnd}
      WHERE NOT EXISTS(SELECT 1 FROM public.subscriptions WHERE tenant_id=${me.tenant_id})`;
     const refreshed=await sql`SELECT s.id,s.status,s.trial_ends_at,s.current_period_start,s.current_period_end,s.updated_at,p.id AS plan_id,p.code,p.name,p.description,p.price_minor,p.currency,p.interval_days,p.features FROM public.subscriptions s JOIN public.subscription_plans p ON p.id=s.plan_id WHERE s.tenant_id=${me.tenant_id} ORDER BY s.created_at DESC LIMIT 1`;
     currentSubscription=refreshed[0]||null;
    }
   }
   const cfg=config[0]?.setting_value||{};
   const billing=await sql`SELECT billing_email FROM public.tenants WHERE id=${me.tenant_id} LIMIT 1`;
    return send(res,200,{subscription:currentSubscription,plans,trialDays:Math.max(0,Math.min(30,Number(trialConfig[0]?.trial_days??7))),payment:{configured:!!(cfg.method&&cfg.destination),method:cfg.method||null},billingEmail:String(billing[0]?.billing_email||''),lastPayment:lastPayment[0]?{...lastPayment[0],amount:Number(lastPayment[0].amount_minor)/100}:null});
  }
     if(req.method==='POST'&&action==='subscription-billing-email'){
    if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can update billing details.'});
    const email=String(req.body?.billingEmail||'').trim().toLowerCase().slice(0,254);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Enter a valid billing email address.'});
    await sql`UPDATE public.tenants SET billing_email=${email},updated_at=now() WHERE id=${me.tenant_id}`;
    await audit(sql,me.tenant_id,me.user_id,'subscription.billing_email.updated','tenant',me.tenant_id,{billingEmailChanged:true});
    return send(res,200,{ok:true,billingEmail:email});
   }
if(req.method==='POST'&&action==='subscription-paystack'){
   const planId=String(req.body?.planId||'');
   if(!/^[0-9a-f-]{36}$/i.test(planId))return send(res,400,{error:'Choose a valid subscription plan.'});
   const [plans,subs]=await Promise.all([
    sql`SELECT id,code,name,price_minor,currency,interval_days FROM public.subscription_plans WHERE id=${planId} AND is_active=true LIMIT 1`,
    sql`SELECT s.id,s.status,sp.code AS plan_code FROM public.subscriptions s JOIN public.subscription_plans sp ON sp.id=s.plan_id WHERE s.tenant_id=${me.tenant_id} ORDER BY s.created_at DESC LIMIT 1`
   ]);
   if(!plans.length)return send(res,404,{error:'That subscription plan is no longer available.'});
   if(subs[0]?.plan_code==='lifetime-license')return send(res,409,{error:'This shop already has a lifetime platform licence.'});
   const plan=plans[0],currency=String(plan.currency||'KES').trim().toUpperCase(),priceMinor=Number(plan.price_minor);
   if(!Number.isSafeInteger(priceMinor)||priceMinor<1)return send(res,400,{error:'This plan does not have a payable price.'});
   let amountMinor=priceMinor,fx:any=null;
   if(currency==='USD'){
    fx=await quoteUsdInKes(priceMinor/100);
    amountMinor=fx.amountSubunits;
   }else if(currency!=='KES')return send(res,400,{error:'Paystack checkout currently supports KES plans and USD plans converted to KES.'});
   const isLifetime=plan.code==='lifetime-license',reference='DASPS_'+crypto.randomBytes(18).toString('hex'),returnOrigin=sanitizeReturnOrigin(req);
   // DASMARKET subscription fees are platform revenue: always charge the central platform Paystack account, never a seller account or subaccount.
   const paymentRoute='central_paystack';
   const paymentId=crypto.randomUUID(),meta={source:isLifetime?'seller_lifetime_license':'seller_subscription',planId:plan.id,intervalDays:isLifetime?36500:Number(plan.interval_days),subscriptionId:subs[0]?.id||null,paymentRoute,originalCurrency:currency,returnOrigin};
   const inserted=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,amount_minor,currency,status,idempotency_key,provider_reference,payment_route,original_usd_amount,fx_rate_used,charged_kes_amount,provider_result)
    VALUES(${me.tenant_id},NULL,'paystack',${amountMinor},'KES','initiated',${paymentId},${reference},${paymentRoute},${fx?.originalUsdAmount??null},${fx?.fxRateUsed??null},${fx?.chargedKesAmount??(amountMinor/100)},${JSON.stringify(meta)}::jsonb) RETURNING id`;
   try{
    const callbackUrl=await resolveTenantPaystackCallbackUrl(sql,String(me.tenant_id),req);
    const billingRows=await sql`SELECT billing_email FROM public.tenants WHERE id=${me.tenant_id} LIMIT 1`;
    const ownerEmail=String(billingRows[0]?.billing_email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))throw Error('Add a valid billing email for this shop before using card payments.');
    let initialized:any;
    const metadata={paymentId:inserted[0].id,tenantId:me.tenant_id,source:meta.source,planId:plan.id};
    initialized=await initializeCentralPaystack({email:ownerEmail,reference,amountSubunits:amountMinor,callbackUrl,metadata});
    await sql`UPDATE public.payments SET provider_checkout_id=${initialized.accessCode},status='pending',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({authorizationUrl:initialized.authorizationUrl,accessCode:initialized.accessCode,reference:initialized.reference,returnOrigin})}::jsonb,updated_at=now() WHERE id=${inserted[0].id} AND status='initiated'`;
    await audit(sql,me.tenant_id,me.user_id,'subscription.paystack.initialized','subscription',subs[0]?.id||me.tenant_id,{planId:plan.id,amountMinor,currency:'KES',fxRate:fx?.fxRateUsed||null});
    return send(res,200,{ok:true,authorizationUrl:initialized.authorizationUrl,reference:initialized.reference,amountKes:amountMinor/100,currency:'KES'});
   }catch(error:any){
    logPaymentCallbackFailure({provider:'paystack',stage:'initialize',reference,paymentId:String(inserted[0].id),tenantId:String(me.tenant_id),paymentRoute,reason:'subscription_initialize_exception',error});
    await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({initializationError:String(error?.message||error).slice(0,300)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id} AND status='initiated'`;
    return send(res,502,{error:String(error?.message||'Paystack could not initialize this subscription payment.')});
   }
  }
  if(req.method==='POST'&&action==='subscription-stk'){
   const b=req.body||{},planId=String(b.planId||''),phone=normalizePhone(b.phone);
   if(!/^[0-9a-f-]{36}$/i.test(planId)||!phone)return send(res,400,{error:'Choose a plan and enter a valid Kenyan M-PESA phone number.'});
   const [plans,subs,settings]=await Promise.all([
    sql`SELECT id,code,name,price_minor,currency,interval_days FROM public.subscription_plans WHERE id=${planId} AND is_active=true LIMIT 1`,
    sql`SELECT s.id,s.status,sp.code AS plan_code FROM public.subscriptions s JOIN public.subscription_plans sp ON sp.id=s.plan_id WHERE s.tenant_id=${me.tenant_id} ORDER BY s.created_at DESC LIMIT 1`,
    sql`SELECT setting_value FROM public.platform_settings WHERE setting_key='subscription_payment' LIMIT 1`
   ]);
   if(!plans.length)return send(res,404,{error:'That subscription plan is no longer available.'});
   if(!settings[0]?.setting_value?.method||!settings[0]?.setting_value?.destination)return send(res,503,{error:'DASMARKET subscription M-PESA collection is not configured yet.'});
   const cfg=settings[0].setting_value,method=cfg.method==='paybill'?'paybill':'till',key=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');
   const credentials=await sql`SELECT shortcode,environment,encrypted_credentials FROM public.platform_payment_methods WHERE method=${method} LIMIT 1`;
   if(!credentials.length||!credentials[0].encrypted_credentials?.data)return send(res,503,{error:'The selected DASMARKET Daraja credentials have not been configured in admin payment settings.'});
   let secret:any;try{secret=decryptBundle(credentials[0].encrypted_credentials,key,'platform')}catch(e:any){console.error('Subscription Daraja credentials could not be decrypted',e?.message||e);return send(res,503,{error:'DASMARKET M-PESA credentials could not be loaded securely.'});}
   const payment={...secret,shortcode:credentials[0].shortcode,environment:credentials[0].environment,partyB:String(cfg.destination),accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};
   if(payment.environment!=='production')return send(res,503,{error:'Subscription STK is disabled while the selected Daraja credentials are in sandbox.'});
   if(!payment.consumerKey||!payment.consumerSecret||!payment.passkey||!payment.shortcode)return send(res,503,{error:'Complete the selected platform Daraja credentials before accepting subscription payments.'});
   const prior=await sql`SELECT id,status FROM public.payments WHERE tenant_id=${me.tenant_id} AND provider='mpesa_daraja' AND provider_result->>'source' IN ('seller_subscription','seller_lifetime_license') AND status IN ('initiated','pending') ORDER BY created_at DESC LIMIT 1`;
   if(prior.length)return send(res,409,{error:'A DASMARKET payment is already awaiting confirmation. Check your M-PESA messages before requesting another prompt.'});
   if(subs[0]?.plan_code==='lifetime-license')return send(res,409,{error:'This shop already has a lifetime platform licence.'});
   const plan=plans[0],sub=subs[0]||null,amount=Number(plan.price_minor),isLifetime=plan.code==='lifetime-license';
   if(!Number.isSafeInteger(amount)||amount<1)return send(res,400,{error:'This plan does not have a payable price.'});
   const paymentId=crypto.randomUUID(),meta={source:isLifetime?'seller_lifetime_license':'seller_subscription',paymentMethod:method,planId:plan.id,intervalDays:isLifetime?36500:plan.interval_days,subscriptionId:sub?.id||null};
   const inserted=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result) VALUES(${me.tenant_id},NULL,'mpesa_daraja',${phone},${amount},'KES','initiated',${paymentId},${JSON.stringify(meta)}::jsonb) RETURNING id`;
   try{
    const callbackUrl=env('DASNET_DARAJA_CALLBACK_URL')||(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/payments?action=daraja-callback';
    const stk=await startStk(payment,{order_number:'SUB-'+String(inserted[0].id).slice(0,8).toUpperCase()},phone,amount/100,method==='paybill'?(cfg.accountReference||'DASMARKET'):'DASMARKET',callbackUrl);
    await sql`UPDATE public.payments SET provider_checkout_id=${stk.checkoutId},status='pending',provider_result=${JSON.stringify({...meta,merchantRequestId:stk.merchantRequestId,response:stk.response})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;
    await audit(sql,me.tenant_id,me.user_id,'subscription.payment_prompt.sent','subscription',sub?.id||me.tenant_id,{planId:plan.id,amountMinor:amount,method});
    return send(res,200,{ok:true,checkoutRequestId:stk.checkoutId,paymentId:inserted[0].id,message:'M-PESA prompt sent for KSh '+(amount/100).toLocaleString('en-KE')+'. Enter your M-PESA PIN to complete the '+(isLifetime?'one-time lifetime licence purchase':'subscription')+'.'});
   }catch(e:any){
    await sql`UPDATE public.payments SET status='failed',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({error:String(e?.message||e).slice(0,500)})}::jsonb,updated_at=now() WHERE id=${inserted[0].id}`;
    return send(res,502,{error:String(e?.message||'M-PESA could not start the payment prompt.')});
   }
  }
  if(req.method==='GET'&&action==='profile'){
   const rows=await sql`SELECT display_name,email,phone,avatar_url FROM public.users WHERE id=${me.user_id} LIMIT 1`;
   return send(res,200,{profile:{displayName:rows[0]?.display_name||'',email:rows[0]?.email||'',phone:rows[0]?.phone||'',avatarUrl:resolveMediaUrl(String(rows[0]?.avatar_url||''))}});
  }
  if(req.method==='POST'&&action==='profile'){
   const b=req.body||{},name=String(b.displayName||'').trim().slice(0,100),email=String(b.email||'').trim().toLowerCase().slice(0,254),avatar=normalizeTenantMediaRef(String(b.avatarUrl||'').trim(),me.tenant_id);
   if(name.length<2)return send(res,400,{error:'Enter your full name.'});
   if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Enter a valid email address.'});
   const isTenantObject=avatar.startsWith('neon-object:'+me.tenant_id+'/avatars/');
   const isDataUrl=avatar.startsWith('data:image/');
   if(isDataUrl&&avatar.length>280000)return send(res,400,{error:'Profile image is too large. Choose a smaller image.'});
   if(avatar&&avatar.length>2048&&!isDataUrl)return send(res,400,{error:'Profile image URL is too long.'});
   if(avatar&&!isTenantObject&&!/^https:\/\//.test(avatar)&&!/^data:image\/(png|jpeg|webp);base64,/.test(avatar))return send(res,400,{error:'Use a PNG, JPEG or WebP profile image.'});
   await sql`UPDATE public.users SET display_name=${name},email=${email||null},avatar_url=${avatar||null},updated_at=now() WHERE id=${me.user_id}`;
   await audit(sql,me.tenant_id,me.user_id,'profile.updated','user',me.user_id,{name,email:email||null,avatarUpdated:!!avatar});
   return send(res,200,{ok:true});
  }

  if(req.method==='POST'&&action==='settings'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can change settings.'});
   const name=String(req.body?.name||'').trim().slice(0,100),description=String(req.body?.description||'').trim().slice(0,1000),logo=normalizeTenantMediaRef(String(req.body?.logoUrl||'').trim(),me.tenant_id),whatsappRaw=String(req.body?.whatsappNumber||'').trim(),whatsapp=whatsappRaw?normalizePhone(whatsappRaw):'',theme=String(req.body?.theme||'#e47a13').trim().toLowerCase();
   if(!name)return send(res,400,{error:'Shop name is required.'});
   if(!/^#[0-9a-f]{6}$/i.test(theme))return send(res,400,{error:'Choose a valid six-digit theme colour.'});
   if(whatsappRaw&&!whatsapp)return send(res,400,{error:'Enter a valid Kenyan mobile number, e.g. 0712345678 or +254712345678.'});
   const isTenantObject=logo.startsWith('neon-object:'+me.tenant_id+'/branding/');
   const isDataUrl=logo.startsWith('data:image/');
   if(isDataUrl&&logo.length>280000)return send(res,400,{error:'Store logo is too large. Choose a smaller image.'});
   if(logo&&logo.length>2048&&!isDataUrl)return send(res,400,{error:'Store logo URL is too long.'});
   if(logo&&!isTenantObject&&!/^https:\/\//.test(logo)&&!/^data:image\/(png|jpeg|webp);base64,/.test(logo))return send(res,400,{error:'Use a PNG, JPEG or WebP store logo.'});
   await sql`UPDATE public.tenants SET name=${name},updated_at=now() WHERE id=${me.tenant_id}`;
   await sql`UPDATE public.sites SET title=${name},description=${description},logo_url=${logo||null},whatsapp_number=${whatsapp||null},contact_phone=${whatsapp||null},storefront_theme=${theme},updated_at=now() WHERE tenant_id=${me.tenant_id}`;
   await audit(sql,me.tenant_id,me.user_id,'shop.settings.updated','shop',me.tenant_id,{name});
   return send(res,200,{ok:true});
  }
  if(req.method==='GET'&&action==='product-detail'){
   const id=String(req.query?.id||'').trim();
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return send(res,400,{error:'Valid product ID is required.'});
   const rows=await sql`SELECT id,name,description,product_type,price_minor,currency,stock_quantity,is_active,sku,images,metadata FROM public.products WHERE id=${id} AND tenant_id=${me.tenant_id} LIMIT 1`;
   if(!rows.length)return send(res,404,{error:'Product not found.'});
   return send(res,200,{ok:true,product:productOut(rows[0],true)});
  }
  if(req.method==='GET'&&action==='products'){
   const limit=Math.max(1,Math.min(100,Number(req.query?.limit)||50));
   const offset=Math.max(0,Number(req.query?.offset)||0);
   const search=String(req.query?.search||'').trim().slice(0,120);
   const rawFilter=String(req.query?.filter||'all').trim().toLowerCase();
   const filter=['all','published','hidden','low_stock','out_of_stock'].includes(rawFilter)?rawFilter:'all';
   const searchPattern=search?('%'+search+'%'):'';
   const [ps,summaryRows,lowStockRows,site]=await Promise.all([
    sql`SELECT id,name,LEFT(COALESCE(description,''),220) AS description,product_type,price_minor,currency,stock_quantity,is_active,sku,
      CASE WHEN jsonb_typeof(images)='array' AND jsonb_array_length(images)>0 THEN jsonb_build_array(images->0) ELSE '[]'::jsonb END AS images,
      jsonb_build_object('category',metadata->>'category','parent_category',metadata->>'parent_category','spotlight',metadata->'spotlight','test_product',metadata->'test_product','variants',metadata->'variants') AS metadata
      FROM public.products
      WHERE tenant_id=${me.tenant_id}
        AND (${search}='' OR name ILIKE ${searchPattern} OR COALESCE(sku,'') ILIKE ${searchPattern} OR COALESCE(metadata->>'category','') ILIKE ${searchPattern})
        AND (${filter}='all'
          OR (${filter}='published' AND is_active=true)
          OR (${filter}='hidden' AND is_active=false)
          OR (${filter}='low_stock' AND stock_quantity IS NOT NULL AND stock_quantity>0 AND stock_quantity<=5)
          OR (${filter}='out_of_stock' AND stock_quantity=0))
      ORDER BY created_at DESC,id DESC
      LIMIT ${limit} OFFSET ${offset}`,
    sql`SELECT
        COUNT(*)::int AS total_products,
        COUNT(*) FILTER (WHERE is_active=true)::int AS active_products,
        COUNT(*) FILTER (WHERE is_active=false)::int AS hidden_products,
        COUNT(*) FILTER (WHERE is_active=true AND stock_quantity IS NOT NULL AND stock_quantity<=5)::int AS low_stock_count,
        COUNT(*) FILTER (WHERE stock_quantity=0)::int AS out_of_stock_count,
        COUNT(*) FILTER (WHERE product_type='physical')::int AS physical_count,
        COUNT(*) FILTER (WHERE product_type='data_bundle')::int AS data_bundle_count,
        COUNT(*) FILTER (WHERE product_type='digital')::int AS digital_count,
        COUNT(*) FILTER (WHERE
          (${search}='' OR name ILIKE ${searchPattern} OR COALESCE(sku,'') ILIKE ${searchPattern} OR COALESCE(metadata->>'category','') ILIKE ${searchPattern})
          AND (${filter}='all'
            OR (${filter}='published' AND is_active=true)
            OR (${filter}='hidden' AND is_active=false)
            OR (${filter}='low_stock' AND stock_quantity IS NOT NULL AND stock_quantity>0 AND stock_quantity<=5)
            OR (${filter}='out_of_stock' AND stock_quantity=0))
        )::int AS matching_total
      FROM public.products
      WHERE tenant_id=${me.tenant_id}`,
    sql`SELECT id,name,product_type,price_minor,currency,stock_quantity,is_active,sku,
        CASE WHEN jsonb_typeof(images)='array' AND jsonb_array_length(images)>0 THEN jsonb_build_array(images->0) ELSE '[]'::jsonb END AS images,
        jsonb_build_object('category',metadata->>'category') AS metadata
      FROM public.products
      WHERE tenant_id=${me.tenant_id} AND is_active=true AND stock_quantity IS NOT NULL AND stock_quantity<=5
      ORDER BY stock_quantity ASC,created_at DESC
      LIMIT 5`,
    sql`SELECT logo_url,whatsapp_number,contact_phone,contact_email,storefront_theme FROM public.sites WHERE tenant_id=${me.tenant_id} LIMIT 1`
   ]);
   const sum=summaryRows[0]||{};
   const mappedProducts=ps.map((p:any)=>productOut(p,true));
   const matchingTotal=Number(sum.matching_total??mappedProducts.length);
   const categories=[
    {name:'Digital products',count:Number(sum.digital_count||0)},
    {name:'Data bundles',count:Number(sum.data_bundle_count||0)},
    {name:'Shop products',count:Number(sum.physical_count||0)}
   ].filter(c=>c.count>0);
   return send(res,200,{
    shop:{name:me.shop_name,slug:me.slug,status:me.shop_status||'active',description:me.shop_description||'',logoUrl:resolveMediaUrl(String(site[0]?.logo_url||'')),whatsappNumber:site[0]?.contact_phone||site[0]?.whatsapp_number||'',contactPhone:site[0]?.contact_phone||site[0]?.whatsapp_number||'',contactEmail:site[0]?.contact_email||'',theme:/^#[0-9a-f]{6}$/i.test(String(site[0]?.storefront_theme||''))?site[0].storefront_theme:'#e47a13'},
    products:mappedProducts,
    total:matchingTotal,
    offset,
    limit,
    hasMore:offset+mappedProducts.length<matchingTotal,
    stats:{
     totalProducts:Number(sum.total_products||0),
     activeProducts:Number(sum.active_products||0),
     hiddenProducts:Number(sum.hidden_products||0),
     lowStockCount:Number(sum.low_stock_count||0),
     outOfStockCount:Number(sum.out_of_stock_count||0),
     categories,
     lowStockProducts:lowStockRows.map((p:any)=>productOut(p,true))
    }
   });
  }
  if(req.method==='GET'&&action==='orders'){
   const os=await sql`SELECT o.id,o.order_number,COALESCE(NULLIF(BTRIM(buyer_profile.display_name),''),o.customer_name) AS customer_name,o.customer_phone,o.total_minor,o.currency,o.status,o.delivery_method,o.delivery_county,o.delivery_sub_county,o.delivery_estate,o.delivery_address,o.delivery_directions,o.pickup_station,o.delivery_status,o.delivery_updated_at,o.created_at,pay.status AS payment_status,pay.provider_receipt,pay.payment_message,COALESCE(json_agg(json_build_object('name',i.product_name,'quantity',i.quantity,'unitPrice',i.unit_price_minor,'lineTotal',i.line_total_minor)) FILTER (WHERE i.id IS NOT NULL),'[]'::json) AS items FROM public.orders o LEFT JOIN public.order_items i ON i.tenant_id=o.tenant_id AND i.order_id=o.id LEFT JOIN LATERAL (SELECT u.display_name FROM public.store_customers sc JOIN public.users u ON u.id=sc.user_id WHERE sc.tenant_id=o.tenant_id AND sc.user_id IS NOT NULL AND right(regexp_replace(sc.phone,'[^0-9]','','g'),9)=right(regexp_replace(o.customer_phone,'[^0-9]','','g'),9) ORDER BY sc.updated_at DESC LIMIT 1) buyer_profile ON true LEFT JOIN LATERAL (SELECT p.status,p.provider_receipt,COALESCE(p.provider_result->>'inventoryIssue',p.provider_result->>'error',p.provider_result->'callback'->'ResultDesc'->>0,p.provider_result->'callback'->'Body'->'stkCallback'->>'ResultDesc') AS payment_message FROM public.payments p WHERE p.tenant_id=o.tenant_id AND p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) pay ON true WHERE o.tenant_id=${me.tenant_id} GROUP BY o.id,buyer_profile.display_name,pay.status,pay.provider_receipt,pay.payment_message ORDER BY o.created_at DESC LIMIT 100`;
   return send(res,200,{orders:os.map((o:any)=>({...o,total:Number(o.total_minor)/100,items:o.items}))});
  }
  if(req.method==='POST'&&action==='product-image-upload'){
   const b=req.body||{},kindRaw=String(b.kind||'products').trim().toLowerCase(),kind=['products','branding','avatars'].includes(kindRaw)?kindRaw:'products';
   if(kind==='products'&&!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to upload product images.'});
   if(kind==='branding'&&!['owner','admin'].includes(me.role))return send(res,403,{error:'Only the shop owner or admin can upload store branding.'});
   const name=String(b.fileName||''),mime=String(b.contentType||''),size=Number(b.size||0),ext=(name.split('.').pop()||'').toLowerCase(),allowed=fileTypes[ext];
   if(!allowed||!['image/jpeg','image/png','image/webp'].includes(mime)||allowed.mime!==mime)return send(res,415,{error:'Use JPG, PNG or WebP images.'});
   if(!Number.isSafeInteger(size)||size<1||size>5242880)return send(res,413,{error:'Each image must be 5 MB or smaller.'});
   const imageKey=me.tenant_id+'/'+kind+'/'+crypto.randomUUID()+'-'+safeFileName(name);
   try{
    return send(res,200,{ok:true,imageKey,mediaRef:'neon-object:'+imageKey,previewUrl:storageUrl(imageKey,'GET'),uploadUrl:storageUrl(imageKey,'PUT',mime),expiresIn:300});
   }catch(err:any){
    if(err?.message==='ATTACHMENT_STORAGE_CONFIG')return send(res,503,{error:'Object storage is not configured.',fallbackAllowed:true});
    throw err;
   }
  }
  if(req.method==='GET'&&action==='products-dedup-index'){
   const rows=await sql`SELECT id,name,sku,price_minor,stock_quantity,is_active,COALESCE(metadata->>'category','') AS category,COALESCE(metadata->>'source_url','') AS source_url FROM public.products WHERE tenant_id=${me.tenant_id} ORDER BY created_at DESC LIMIT 5000`;
   const skus=Array.from(new Set(rows.map((r:any)=>String(r.sku||'').trim().toLowerCase()).filter(Boolean)));
   const names=Array.from(new Set(rows.map((r:any)=>String(r.name||'').trim().replace(/\s+/g,' ').toLowerCase()).filter(Boolean)));
   return send(res,200,{
    ok:true,
    total:rows.length,
    skus,
    names,
    items:rows.map((r:any)=>({
     id:String(r.id),
     name:String(r.name||''),
     sku:String(r.sku||''),
     price:Number(r.price_minor||0)/100,
     stock:r.stock_quantity===null||r.stock_quantity===undefined?null:Number(r.stock_quantity),
     isActive:Boolean(r.is_active),
     category:String(r.category||''),
     sourceUrl:String(r.source_url||'')
    }))
   });
  }
  if(req.method==='GET'&&action==='products-export'){
   const rows=await sql`SELECT id,name,description,product_type,price_minor,stock_quantity,is_active,sku,images,metadata FROM public.products WHERE tenant_id=${me.tenant_id} ORDER BY created_at DESC LIMIT 5000`;
   if(String(req.query?.format||'').toLowerCase()==='json'){
    return send(res,200,{ok:true,products:rows.map((p:any)=>productOut(p,true))});
   }
   const csvCell=(v:unknown)=>{
    const s=String(v??'').replace(/\r?\n/g,' ');
    return /[",]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;
   };
   const header=['ID','SKU','Name','Category','Parent Category','Type','Price','Stock','Active','Condition','Brand','Description','Image URL'].join(',');
   const lines=rows.map((p:any)=>{
    const imgs=Array.isArray(p.images)?p.images:[];
    const firstImg=imgs.find((u:any)=>typeof u==='string'&&/^https:\/\//i.test(u))||'';
    const meta=p.metadata&&typeof p.metadata==='object'?p.metadata:{};
    return [
     p.id,
     p.sku||'',
     p.name||'',
     meta.category||'',
     meta.parent_category||'',
     p.product_type||'physical',
     (Number(p.price_minor||0)/100).toFixed(2).replace(/\.00$/,''),
     p.stock_quantity===null||p.stock_quantity===undefined?'':String(p.stock_quantity),
     p.is_active?'true':'false',
     meta.condition||'',
     meta.brand||'',
     p.description||'',
     firstImg
    ].map(csvCell).join(',');
   });
   const csv='\ufeff'+[header,...lines].join('\r\n');
   res.setHeader('Content-Type','text/csv; charset=utf-8');
   res.setHeader('Content-Disposition','attachment; filename="dasmarket-inventory.csv"');
   res.setHeader('Cache-Control','no-store');
   return res.status(200).send(csv);
  }
  if(req.method==='POST'&&action==='products-bulk'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to import products.'});
   const rows=Array.isArray(req.body?.products)?req.body.products:[];
   const rawMode=String(req.body?.importMode||'').trim().toLowerCase();
   const importMode:'upsert'|'create_only'|'update_only'=rawMode==='upsert'||rawMode==='update_only'||rawMode==='create_only'?rawMode:'create_only';
   const skipDuplicates=importMode==='create_only'?req.body?.skipDuplicates!==false:true;
   if(!rows.length||rows.length>500)return send(res,400,{error:'Import between 1 and 500 products per batch.'});

   const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
   const existingRows=await sql`SELECT id,name,description,product_type,price_minor,stock_quantity,sku,images,metadata,is_active FROM public.products WHERE tenant_id=${me.tenant_id}`;
   const byId=new Map<string,any>();
   const bySku=new Map<string,any>();
   const byName=new Map<string,any>();
   const byUrl=new Map<string,any>();
   for(const e of existingRows){
    const idKey=String(e.id||'').toLowerCase();
    const skuKey=String(e.sku||'').trim().toLowerCase();
    const nameKey=String(e.name||'').trim().replace(/\s+/g,' ').toLowerCase();
    const urlKey=String(e.metadata?.source_url||'').trim().toLowerCase();
    if(idKey)byId.set(idKey,e);
    if(skuKey&&!bySku.has(skuKey))bySku.set(skuKey,e);
    if(nameKey&&!byName.has(nameKey))byName.set(nameKey,e);
    if(urlKey&&!byUrl.has(urlKey))byUrl.set(urlKey,e);
   }

   const toInsert:any[]=[];
   const toUpdate:any[]=[];
   const seenIds=new Set<string>(),seenNames=new Set<string>(),seenSkus=new Set<string>(),seenUrls=new Set<string>();
   let skipped=0;

   for(let i=0;i<rows.length;i++){
    const r=rows[i]||{};
    const rowLabel=String(r.row||i+1);
    const idRaw=String(r.id||'').trim();
    if(idRaw&&!uuidRe.test(idRaw))return send(res,400,{error:'Invalid product ID on row '+rowLabel});
    const nameRaw=String(r.name||r.title||'').trim().slice(0,220);
    const hasPrice=r.price!==null&&r.price!==undefined&&String(r.price).trim()!=='';
    const price=hasPrice?Number(r.price):null;
    if(hasPrice&&(!Number.isFinite(price)||price!<0||price!>100000000))return send(res,400,{error:'Invalid price on row '+rowLabel});
    const hasStock=r.stock!==null&&r.stock!==undefined&&String(r.stock).trim()!=='';
    const stock=hasStock?Number(r.stock):500;
    if(hasStock&&(!Number.isInteger(stock)||stock!<0||stock!>10000000))return send(res,400,{error:'Invalid stock quantity on row '+rowLabel});
    const hasType=r.type!==undefined&&r.type!==null&&String(r.type).trim()!=='';
    const type=['physical','data_bundle','digital'].includes(String(r.type||'').toLowerCase())?String(r.type).toLowerCase():'physical';
    const sku=String(r.sku||'').trim().slice(0,120)||null;
    const category=String(r.category||'').trim().slice(0,100);
    const parentCategory=String(r.parentCategory||'').trim().slice(0,100);
    const condition=String(r.condition||'').trim().slice(0,40);
    const brand=String(r.brand||'').trim().slice(0,80);
    const model=String(r.model||'').trim().slice(0,100);
    const sourceUrl=String(r.sourceUrl||r.source_url||'').trim().slice(0,2000);
    if(sourceUrl&&!/^https?:\/\//i.test(sourceUrl))return send(res,400,{error:'Invalid source URL on row '+rowLabel});
    const imageKey=String(r.imageKey||'').trim();
    if(imageKey&&(!imageKey.startsWith(me.tenant_id+'/products/')||imageKey.includes('..')))return send(res,400,{error:'Invalid uploaded image on row '+rowLabel});
    const rawImages=Array.isArray(r.images)?r.images:(r.image?[r.image]:[]);
    const validUrls=rawImages.map((u:any)=>String(u||'').trim()).filter(Boolean).slice(0,5);
    for(const url of validUrls){
     if(url.startsWith('neon-object:')){
      const keyPart=url.slice('neon-object:'.length);
      if(!keyPart.startsWith(me.tenant_id+'/products/')||keyPart.includes('..'))return send(res,400,{error:'Invalid object storage image on row '+rowLabel});
      continue;
     }
     if(!/^https:\/\//i.test(url)||url.length>2000)return send(res,400,{error:'Invalid HTTPS image URL on row '+rowLabel});
    }
    const newImages=imageKey?['neon-object:'+imageKey,...validUrls].slice(0,5):validUrls;
    const rawDescription=String(r.description||'').trim().slice(0,3000);
    const hasActive=typeof r.isActive==='boolean';
    const normName=nameRaw.replace(/\s+/g,' ').toLowerCase();
    const normSku=sku?sku.toLowerCase():'';
    const normUrl=sourceUrl?sourceUrl.toLowerCase():'';

    const matched=(idRaw&&byId.get(idRaw.toLowerCase()))||(normSku&&bySku.get(normSku))||(normName&&byName.get(normName))||(normUrl&&byUrl.get(normUrl))||null;

    if(matched){
     const matchedId=String(matched.id).toLowerCase();
     if(importMode==='create_only'){
      if(skipDuplicates){skipped++;continue;}
     }else{
      if(seenIds.has(matchedId)){skipped++;continue;}
      seenIds.add(matchedId);
      const prevMeta=matched.metadata&&typeof matched.metadata==='object'?matched.metadata:{};
      const mergedMeta:Record<string,any>={...prevMeta};
      if(category)mergedMeta.category=category;
      if(parentCategory)mergedMeta.parent_category=parentCategory;
      if(condition)mergedMeta.condition=condition;
      if(brand)mergedMeta.brand=brand;
      if(model)mergedMeta.model=model;
      if(sourceUrl)mergedMeta.source_url=sourceUrl;
      if(r.variants&&typeof r.variants==='object')mergedMeta.variants=r.variants;
      if(r.specifications&&typeof r.specifications==='object')mergedMeta.specifications=r.specifications;
      const existingImages=Array.isArray(matched.images)?matched.images:[];
      toUpdate.push({
       id:matched.id,
       name:nameRaw||matched.name,
       description:rawDescription||matched.description||'',
       product_type:hasType?type:(matched.product_type||'physical'),
       price_minor:hasPrice?Math.round(price!*100):Number(matched.price_minor||0),
       stock_quantity:hasStock?stock:(r.clearStock?null:matched.stock_quantity),
       sku:sku||matched.sku||null,
       images:newImages.length?newImages:existingImages,
       metadata:mergedMeta,
       is_active:hasActive?Boolean(r.isActive):Boolean(matched.is_active)
      });
      continue;
     }
    }

    if(importMode==='update_only'){
     skipped++;
     continue;
    }

    if(!nameRaw||!hasPrice){
     return send(res,400,{error:'New products require Name and Price on row '+rowLabel});
    }
    if(skipDuplicates){
     const dupInBatch=(normName&&seenNames.has(normName))||(normSku&&seenSkus.has(normSku))||(normUrl&&seenUrls.has(normUrl));
     if(dupInBatch){skipped++;continue;}
    }
    if(normName)seenNames.add(normName);
    if(normSku)seenSkus.add(normSku);
    if(normUrl)seenUrls.add(normUrl);

    let description=rawDescription;
    if(!description||/^imported product listing$/i.test(description)){
     const parts=[nameRaw+(brand&&!nameRaw.toLowerCase().includes(brand.toLowerCase())?' by '+brand:'')];
     if(category)parts.push('Category: '+category+'.');
     if(sku)parts.push('Reference SKU: '+sku+'.');
     description=parts.join(' ');
    }
    const meta:Record<string,any>={};
    if(category)meta.category=category;
    if(parentCategory)meta.parent_category=parentCategory;
    if(condition)meta.condition=condition;
    if(brand)meta.brand=brand;
    if(model)meta.model=model;
    if(sourceUrl)meta.source_url=sourceUrl;
    if(r.variants&&typeof r.variants==='object')meta.variants=r.variants;
    if(r.specifications&&typeof r.specifications==='object')meta.specifications=r.specifications;
    toInsert.push({
     name:nameRaw,
     slug:slugify(nameRaw)+'-'+crypto.randomBytes(4).toString('hex'),
     description,
     product_type:type,
     price_minor:Math.round(price!*100),
     stock_quantity:stock,
     sku,
     images:newImages,
     metadata:meta,
     is_active:hasActive?Boolean(r.isActive):true
    });
   }

   if(toInsert.length>0){
    const capacity=await productCapacity(sql,me.tenant_id,toInsert.length);if(!capacity.ok)return send(res,403,capacity);
    await sql`INSERT INTO public.products(tenant_id,name,slug,description,product_type,price_minor,stock_quantity,sku,images,metadata,is_active)
      SELECT ${me.tenant_id},r.name,r.slug,r.description,r.product_type,r.price_minor,r.stock_quantity,r.sku,r.images,r.metadata,r.is_active
      FROM jsonb_to_recordset(${JSON.stringify(toInsert)}::jsonb) AS r(name text,slug text,description text,product_type text,price_minor bigint,stock_quantity integer,sku text,images jsonb,metadata jsonb,is_active boolean)`;
   }
   if(toUpdate.length>0){
    await sql`UPDATE public.products AS p
      SET name=r.name,description=r.description,product_type=r.product_type,price_minor=r.price_minor,stock_quantity=r.stock_quantity,sku=r.sku,images=r.images,metadata=r.metadata,is_active=r.is_active,updated_at=now()
      FROM jsonb_to_recordset(${JSON.stringify(toUpdate)}::jsonb) AS r(id uuid,name text,description text,product_type text,price_minor bigint,stock_quantity integer,sku text,images jsonb,metadata jsonb,is_active boolean)
      WHERE p.id=r.id AND p.tenant_id=${me.tenant_id}`;
   }
   if(toInsert.length>0||toUpdate.length>0){
    await audit(sql,me.tenant_id,me.user_id,'products.bulk_imported','product',null,{imported:toInsert.length,updated:toUpdate.length,skipped,importMode});
   }
   const summaryParts:string[]=[];
   if(toInsert.length)summaryParts.push(`${toInsert.length} imported`);
   if(toUpdate.length)summaryParts.push(`${toUpdate.length} updated`);
   if(skipped)summaryParts.push(`${skipped} skipped`);
   return send(res,toInsert.length?201:200,{ok:true,imported:toInsert.length,updated:toUpdate.length,skipped,skippedDuplicates:skipped,message:summaryParts.length?summaryParts.join(' · ')+'.':'No products changed.'});
  }
  if(req.method==='POST'&&action==='product'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to edit products.'});
   const b=req.body||{},name=String(b.name||'').trim().slice(0,120),description=String(b.description||'').trim().slice(0,2000),type=['physical','data_bundle','digital'].includes(b.type)?b.type:'physical',price=Number(b.price),stock=b.stock===''||b.stock==null?500:Number(b.stock),sku=String(b.sku||'').trim().slice(0,80)||null,rawMeta=b.metadata&&typeof b.metadata==='object'?b.metadata:{};
   const purchaseCost=rawMeta.purchaseCost===''||rawMeta.purchaseCost==null?null:Number(rawMeta.purchaseCost),taxRate=rawMeta.taxRate===''||rawMeta.taxRate==null?null:Number(rawMeta.taxRate),reorderLevel=rawMeta.reorderLevel===''||rawMeta.reorderLevel==null?null:Number(rawMeta.reorderLevel);
   if(!name||!Number.isFinite(price)||price<0||price>100000000||(stock!==null&&(!Number.isInteger(stock)||stock<0))||(purchaseCost!==null&&(!Number.isFinite(purchaseCost)||purchaseCost<0||purchaseCost>100000000))||(taxRate!==null&&(!Number.isFinite(taxRate)||taxRate<0||taxRate>100))||(reorderLevel!==null&&(!Number.isInteger(reorderLevel)||reorderLevel<0)))return send(res,400,{error:'Enter valid product name, price, stock, purchase cost, tax rate and reorder level.'});
   const cleanVariants=Array.isArray(rawMeta.variants)
    ?rawMeta.variants.slice(0,6).map((group:any)=>{
      const gName=String(group?.name||'').trim().slice(0,50);
      const rawOpts=Array.isArray(group?.options)?group.options:[];
      const options=rawOpts.slice(0,24).map((opt:any)=>{
       const label=typeof opt==='string'?opt.trim().slice(0,60):String(opt?.label||'').trim().slice(0,60);
       if(!label)return null;
       const vPriceRaw=typeof opt==='object'&&opt?.price!==undefined&&opt?.price!==''&&opt?.price!==null?Number(opt.price):null;
       const vPrice=vPriceRaw!==null&&Number.isFinite(vPriceRaw)&&vPriceRaw>=0&&vPriceRaw<=100000000?Math.round(vPriceRaw*100)/100:null;
       const vStockRaw=typeof opt==='object'&&opt?.stock!==undefined&&opt?.stock!==''&&opt?.stock!==null?Number(opt.stock):null;
       const vStock=vStockRaw!==null&&Number.isInteger(vStockRaw)&&vStockRaw>=0&&vStockRaw<=10000000?vStockRaw:null;
       const vSku=typeof opt==='object'&&opt?.sku?String(opt.sku).trim().slice(0,60):'';
       return {label,...(vPrice!==null?{price:vPrice}:{}),...(vStock!==null?{stock:vStock}:{}),...(vSku?{sku:vSku}:{})};
      }).filter(Boolean);
      return gName&&options.length?{name:gName,options}:null;
     }).filter(Boolean)
    :[];
   const metadata={category:String(rawMeta.category||'').trim().slice(0,100),spotlight:Boolean(rawMeta.spotlight),itemType:String(rawMeta.itemType||'').trim().slice(0,60),unitOfMeasure:String(rawMeta.unitOfMeasure||'').trim().slice(0,40),purchaseCost,taxRate,reorderLevel,preferredVendor:String(rawMeta.preferredVendor||'').trim().slice(0,120),salesAccount:String(rawMeta.salesAccount||'').trim().slice(0,80),purchaseAccount:String(rawMeta.purchaseAccount||'').trim().slice(0,80),inventoryAccount:String(rawMeta.inventoryAccount||'').trim().slice(0,80),tags:String(rawMeta.tags||'').trim().slice(0,250),...(cleanVariants.length?{variants:cleanVariants}:{})};
   const images=Array.isArray(b.images)?b.images.filter((x:any)=>typeof x==='string'&&x.length<=350000).slice(0,5).map((x:string)=>normalizeTenantMediaRef(x,me.tenant_id)):[];
   if(images.some((x:string)=>!x.startsWith('neon-object:'+me.tenant_id+'/')&&!/^https:\/\//.test(x)&&!/^data:image\/(png|jpeg|webp);base64,/.test(x)))return send(res,400,{error:'Product images must be uploaded files, HTTPS URLs or compressed PNG, JPEG or WebP images.'});
   const id=String(b.id||'');
   if(metadata.spotlight){const featured=await sql`SELECT count(*)::int AS total FROM public.products WHERE tenant_id=${me.tenant_id} AND metadata->>'spotlight'='true' AND id<>${id||'00000000-0000-0000-0000-000000000000'}`;if(Number(featured[0]?.total||0)>=5)return send(res,400,{error:'You can feature up to five products in your storefront hero. Remove another featured product first.'});}
   if(id){
    const updated=await sql`UPDATE public.products SET name=${name},slug=${slugify(name)+'-'+id.slice(0,8)},description=${description},product_type=${type},price_minor=${Math.round(price*100)},stock_quantity=${stock},sku=${sku},images=${JSON.stringify(images)}::jsonb,metadata=${JSON.stringify(metadata)}::jsonb,updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
    if(!updated.length)return send(res,404,{error:'Product not found.'});
    await audit(sql,me.tenant_id,me.user_id,'product.updated','product',id,{name,type,price});
    return send(res,200,{ok:true});
   }
   const capacity=await productCapacity(sql,me.tenant_id,1);if(!capacity.ok)return send(res,403,capacity);
   const inserted=await sql`INSERT INTO public.products(tenant_id,name,slug,description,product_type,price_minor,stock_quantity,sku,images,metadata) VALUES(${me.tenant_id},${name},${slugify(name)+'-'+crypto.randomBytes(4).toString('hex')},${description},${type},${Math.round(price*100)},${stock},${sku},${JSON.stringify(images)}::jsonb,${JSON.stringify(metadata)}::jsonb) RETURNING id`;
   await audit(sql,me.tenant_id,me.user_id,'product.created','product',inserted[0].id,{name,type,price});
   return send(res,201,{ok:true});
  }
  if(req.method==='POST'&&action==='product-quick-update'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to edit products.'});
   const id=String(req.body?.id||'').trim();
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return send(res,400,{error:'Valid product ID is required.'});
   const hasPrice=req.body?.price!==undefined&&req.body?.price!==null&&String(req.body?.price).trim()!=='';
   const price=hasPrice?Number(req.body.price):null;
   if(hasPrice&&(!Number.isFinite(price)||price!<0||price!>100000000))return send(res,400,{error:'Enter a valid price between 0 and 100,000,000 KES.'});
   const stockFieldProvided='stock' in (req.body||{});
   const stockCleared=stockFieldProvided&&(req.body.stock===null||req.body.stock==='');
   const stockNum=stockFieldProvided&&!stockCleared?Number(req.body.stock):null;
   if(stockFieldProvided&&!stockCleared&&(!Number.isInteger(stockNum)||stockNum!<0||stockNum!>10000000))return send(res,400,{error:'Stock must be a whole number of 0 or more, or blank for untracked.'});
   if(!hasPrice&&!stockFieldProvided)return send(res,400,{error:'Provide a price or stock quantity to update.'});
   const cur=await sql`SELECT id,price_minor,stock_quantity FROM public.products WHERE id=${id} AND tenant_id=${me.tenant_id} LIMIT 1`;
   if(!cur.length)return send(res,404,{error:'Product not found.'});
   const nextPriceMinor=hasPrice?Math.round(price!*100):Number(cur[0].price_minor||0);
   const nextStock=stockFieldProvided?(stockCleared?null:stockNum):cur[0].stock_quantity;
   await sql`UPDATE public.products SET price_minor=${nextPriceMinor},stock_quantity=${nextStock},updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id}`;
   await audit(sql,me.tenant_id,me.user_id,'product.quick_updated','product',id,{priceMinor:nextPriceMinor,stock:nextStock});
   return send(res,200,{ok:true,price:nextPriceMinor/100,stockQuantity:nextStock});
  }
  if(req.method==='POST'&&action==='products-batch'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to modify products.'});
   const op=String(req.body?.operation||'').trim().toLowerCase();
   if(!['publish','hide','delete','set_category','set_stock','adjust_stock'].includes(op))return send(res,400,{error:'Unsupported bulk operation.'});
   if(op==='delete'&&!['owner','admin'].includes(me.role))return send(res,403,{error:'Only an owner or admin can delete products.'});
   const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
   const rawIds:unknown[]=Array.isArray(req.body?.ids)?req.body.ids:[];
   const ids=Array.from(new Set(rawIds.map((x)=>String(x||'').trim()).filter((x)=>uuidRe.test(x)))).slice(0,200);
   if(!ids.length)return send(res,400,{error:'Select at least one valid product.'});
   let affected=0;
   if(op==='publish'||op==='hide'){
    const r=await sql`UPDATE public.products SET is_active=${op==='publish'},updated_at=now() WHERE tenant_id=${me.tenant_id} AND id=ANY(${ids}::uuid[]) RETURNING id`;
    affected=r.length;
   }else if(op==='delete'){
    const r=await sql`DELETE FROM public.products WHERE tenant_id=${me.tenant_id} AND id=ANY(${ids}::uuid[]) RETURNING id`;
    affected=r.length;
   }else if(op==='set_category'){
    const category=String(req.body?.category||'').trim().slice(0,100);
    if(!category)return send(res,400,{error:'Choose a category to assign.'});
    const r=await sql`UPDATE public.products SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{category}',to_jsonb(${category}::text),true),updated_at=now() WHERE tenant_id=${me.tenant_id} AND id=ANY(${ids}::uuid[]) RETURNING id`;
    affected=r.length;
   }else if(op==='set_stock'){
    const cleared=req.body?.stock===null||req.body?.stock==='';
    const stockVal=cleared?null:Number(req.body?.stock);
    if(!cleared&&(!Number.isInteger(stockVal)||stockVal!<0||stockVal!>10000000))return send(res,400,{error:'Stock must be a whole number of 0 or more, or blank for untracked.'});
    const r=await sql`UPDATE public.products SET stock_quantity=${stockVal},updated_at=now() WHERE tenant_id=${me.tenant_id} AND id=ANY(${ids}::uuid[]) RETURNING id`;
    affected=r.length;
   }else if(op==='adjust_stock'){
    const delta=Number(req.body?.delta);
    if(!Number.isInteger(delta)||delta<-1000000||delta>1000000||delta===0)return send(res,400,{error:'Enter a non-zero integer stock adjustment.'});
    const r=await sql`UPDATE public.products SET stock_quantity=GREATEST(0,COALESCE(stock_quantity,0)+${delta}),updated_at=now() WHERE tenant_id=${me.tenant_id} AND id=ANY(${ids}::uuid[]) RETURNING id`;
    affected=r.length;
   }
   if(affected)await audit(sql,me.tenant_id,me.user_id,'products.batch_updated','product',null,{operation:op,affected});
   return send(res,200,{ok:true,affected});
  }
  if(req.method==='POST'&&action==='product-status'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission.'});
   const id=String(req.body?.id||''),active=!!req.body?.active;
   const r=await sql`UPDATE public.products SET is_active=${active},updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
   if(r.length)await audit(sql,me.tenant_id,me.user_id,active?'product.published':'product.hidden','product',id,{active});
   return r.length?send(res,200,{ok:true}):send(res,404,{error:'Product not found.'});
  }
  if(req.method==='DELETE'&&action==='product'){
   if(!['owner','admin'].includes(me.role))return send(res,403,{error:'Only an owner or admin can delete products.'});
   const id=String(req.query?.id||'');
   const r=await sql`DELETE FROM public.products WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
   if(r.length)await audit(sql,me.tenant_id,me.user_id,'product.deleted','product',id);
   return r.length?send(res,200,{ok:true}):send(res,404,{error:'Product not found.'});
  }
  if(req.method==='POST'&&action==='order-prompt'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to request customer payments.'});
   const orderId=String(req.body?.orderId||''),phone=normalizePhone(req.body?.phone),requestedMethod=String(req.body?.paymentMethod||'').toLowerCase();
   if(!orderId||!phone)return send(res,400,{error:'Enter a valid customer phone number.'});
   const found=await sql`SELECT id,order_number,total_minor,status FROM public.orders WHERE id=${orderId} AND tenant_id=${me.tenant_id} LIMIT 1`;
   if(!found.length)return send(res,404,{error:'Order not found.'});
   const order=found[0];
   if(['cancelled','refunded'].includes(String(order.status)))return send(res,409,{error:'A payment prompt cannot be sent for a cancelled or refunded order.'});
   const prior=await sql`SELECT status FROM public.payments WHERE tenant_id=${me.tenant_id} AND order_id=${order.id} ORDER BY created_at DESC LIMIT 1`;
   if(prior[0]?.status==='succeeded')return send(res,409,{error:'This order is already paid. No new prompt was sent.'});if(['initiated','pending'].includes(String(prior[0]?.status||'')))return send(res,409,{error:'A payment request is already awaiting a result for this order. Wait for it to complete or fail before sending another prompt.'});
   const configs=await sql`SELECT pc.*,pt.shortcode AS central_till_shortcode,pt.environment AS central_till_environment,pt.encrypted_credentials AS central_till_credentials,pb.shortcode AS central_paybill_shortcode,pb.environment AS central_paybill_environment,pb.encrypted_credentials AS central_paybill_credentials FROM public.tenants t LEFT JOIN public.payment_configs pc ON pc.tenant_id=t.id LEFT JOIN public.platform_payment_methods pt ON pt.method='till' LEFT JOIN public.platform_payment_methods pb ON pb.method='paybill' WHERE t.id=${me.tenant_id} LIMIT 1`;
   const cfg=configs[0]||{},key=env('DASNET_CREDENTIALS_ENCRYPTION_KEY');let payment:any=null;
   const method=requestedMethod==='paybill'?'paybill':requestedMethod==='till'?'till':((cfg.default_payout_method||cfg.payout_method||'till')==='paybill'?'paybill':'till');
   if(method==='till'&&!((cfg.till_party_b)||(cfg.payout_method==='till'&&cfg.party_b)))return send(res,409,{error:'A Till / Buy Goods destination is not configured for this seller.'});
   if(method==='paybill'&&!((cfg.paybill_party_b)||(cfg.payout_method==='paybill'&&cfg.party_b)))return send(res,409,{error:'A PayBill destination is not configured for this seller.'});
   if(method==='paybill'&&!cfg.account_reference)return send(res,409,{error:'A PayBill account/reference is required before requesting payment.'});
   try{
    if(cfg.encrypted_credentials?.ciphertext){const bundle=decryptBundle(cfg.encrypted_credentials,key,'seller'),sec=bundle.credentialsByType?.[method]||{...bundle,shortcode:cfg.shortcode,environment:cfg.environment};payment={...sec,partyB:method==='paybill'?(cfg.paybill_party_b||((cfg.payout_method||cfg.default_payout_method)==='paybill'?cfg.party_b:'')):(cfg.till_party_b||((cfg.payout_method||cfg.default_payout_method)==='till'?cfg.party_b:'')),accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};}
    else {const centralBlob=method==='paybill'?cfg.central_paybill_credentials:cfg.central_till_credentials;if(centralBlob?.data){const sec=decryptBundle(centralBlob,key,'platform');payment={...sec,shortcode:method==='paybill'?cfg.central_paybill_shortcode:cfg.central_till_shortcode,partyB:method==='paybill'?cfg.paybill_party_b:cfg.till_party_b,environment:method==='paybill'?cfg.central_paybill_environment:cfg.central_till_environment,accountType:method==='paybill'?'CustomerPayBillOnline':'CustomerBuyGoodsOnline'};}}
   }catch(e:any){console.error('Order payment prompt credentials failed',e?.message||e);return send(res,503,{error:'Payment credentials could not be loaded securely.'});}
   if(!payment?.consumerKey||!payment?.consumerSecret||!payment?.passkey||!payment?.shortcode||!payment?.partyB)return send(res,503,{error:'Complete the matching Daraja credentials and payout destination before requesting payment.'});
   if(payment.environment!=='production')return send(res,503,{error:'The selected Daraja credentials are in sandbox. Live payment prompts are disabled.'});
   const amount=Number(order.total_minor);if(!Number.isSafeInteger(amount)||amount<1)return send(res,400,{error:'This order has an invalid total.'});
   const idempotency=crypto.randomUUID();
   const p=await sql`INSERT INTO public.payments(tenant_id,order_id,provider,phone,amount_minor,currency,status,idempotency_key,provider_result) VALUES(${me.tenant_id},${order.id},'mpesa_daraja',${phone},${amount},'KES','initiated',${idempotency},${JSON.stringify({paymentMethod:method,source:'merchant_order_prompt'})}::jsonb) RETURNING id`;
   try{
    const callbackUrl=env('DASNET_DARAJA_CALLBACK_URL')||(env('DASNET_PUBLIC_URL')||'https://dasmarket.co.ke').replace(/\/$/,'')+'/api/payments?action=daraja-callback';
    const stk=await startStk(payment,order,phone,amount/100,payment.accountType==='CustomerPayBillOnline'?(cfg.account_reference||''):order.order_number.slice(-12),callbackUrl);
    await sql`UPDATE public.payments SET provider_checkout_id=${stk.checkoutId},status='pending',provider_result=${JSON.stringify({paymentMethod:method,source:'merchant_order_prompt',merchantRequestId:stk.merchantRequestId,response:stk.response})}::jsonb,updated_at=now() WHERE id=${p[0].id}`;
    await audit(sql,me.tenant_id,me.user_id,'order.payment_prompt.sent','order',order.id,{paymentMethod:method,amountMinor:amount});
    return send(res,200,{ok:true,checkoutRequestId:stk.checkoutId,message:'M-PESA prompt sent for KES '+(amount/100).toLocaleString('en-KE')+'. Ask the customer to enter their M-PESA PIN.'});
   }catch(e:any){
    await sql`UPDATE public.payments SET status='failed',provider_result=${JSON.stringify({paymentMethod:method,source:'merchant_order_prompt',error:String(e?.message||'STK request failed')})}::jsonb,updated_at=now() WHERE id=${p[0].id}`;
    console.error('Order STK prompt failed',e?.message||e);return send(res,502,{error:e?.message||'Could not send the M-PESA prompt.'});
   }
  }
  if((req.method==='GET'||req.method==='POST')&&action==='order-chat'){
   if(!['owner','admin','editor','viewer'].includes(me.role))return send(res,403,{error:'You do not have permission to access order conversations.'});
   const b=req.body||{},orderId=String(req.method==='GET'?req.query?.orderId:b.orderId||'');
   if(!orderId)return send(res,400,{error:'Order reference is required.'});
   const found=await sql`SELECT id,order_number FROM public.orders WHERE id=${orderId} AND tenant_id=${me.tenant_id} LIMIT 1`;
   if(!found.length)return send(res,404,{error:'Order not found.'});
   if(req.method==='POST'){
    if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You cannot send messages from this account.'});
    const message=String(b.message||'').trim().slice(0,2000);if(message.length<1)return send(res,400,{error:'Write a message before sending.'});
    const rate=await sql`SELECT count(*)::int AS n FROM public.order_messages WHERE tenant_id=${me.tenant_id} AND order_id=${orderId} AND sender_type='merchant' AND created_at>now()-interval '1 minute'`;
    if(Number(rate[0]?.n||0)>=12)return send(res,429,{error:'Please wait before sending another message.'});
    await sql`INSERT INTO public.order_messages(tenant_id,order_id,sender_type,sender_user_id,message) VALUES(${me.tenant_id},${orderId},'merchant',${me.user_id},${message})`;
    const chatOrder=await sql`SELECT order_number,customer_phone FROM public.orders WHERE id=${orderId} AND tenant_id=${me.tenant_id} LIMIT 1`;if(chatOrder.length)await notifyBuyer(sql,me.tenant_id,chatOrder[0].customer_phone,orderId,'chat_message','New shop message','You received a new message about order '+chatOrder[0].order_number+'.');
    await audit(sql,me.tenant_id,me.user_id,'order.message.sent','order',orderId,{sender:'merchant'});
   }
   const messages=await sql`SELECT id,sender_type,message,created_at FROM public.order_messages WHERE tenant_id=${me.tenant_id} AND order_id=${orderId} ORDER BY created_at ASC LIMIT 100`;
   const attachments=await sql`SELECT id,uploader_type,file_name,content_type,size_bytes,created_at FROM public.order_message_attachments WHERE tenant_id=${me.tenant_id} AND order_id=${orderId} AND upload_status='ready' AND scan_status='clean' ORDER BY created_at ASC LIMIT 100`;return send(res,200,{orderNumber:found[0].order_number,messages,attachments});
  }
  if(req.method==='POST'&&action==='order-status'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission.'});
   const id=String(req.body?.id||''),status=String(req.body?.status||'');
   if(!['pending','confirmed','processing','fulfilled','cancelled'].includes(status))return send(res,400,{error:'Invalid order status.'});
   if(['processing','fulfilled'].includes(status)){
    const payment=await sql`SELECT status,provider,provider_result->>'inventoryIssue' AS inventory_issue FROM public.payments WHERE tenant_id=${me.tenant_id} AND order_id=${id} ORDER BY created_at DESC LIMIT 1`;
    if(payment[0]?.status!=='succeeded'&&payment[0]?.provider!=='cash_on_delivery')return send(res,409,{error:'Confirm successful payment before processing or fulfilling this order.'});
    if(payment[0]?.inventory_issue)return send(res,409,{error:'Payment was received, but stock could not be reserved. Resolve the inventory issue with the buyer before fulfilment.'});
   }
   const r=await sql`UPDATE public.orders SET status=${status},updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
   if(r.length&&status==='cancelled'){await sql`UPDATE public.payments SET status='cancelled',provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({cashOrderCancelled:true})}::jsonb,updated_at=now() WHERE tenant_id=${me.tenant_id} AND order_id=${id} AND provider='cash_on_delivery' AND status='pending'`;const cashPayment=await sql`SELECT id FROM public.payments WHERE tenant_id=${me.tenant_id} AND order_id=${id} AND provider='cash_on_delivery' LIMIT 1`;if(cashPayment.length)await releaseInventory(sql,String(cashPayment[0].id));}
   if(r.length){await notifyOrderBuyer(sql,me.tenant_id,id,'order_update','Order status updated','The latest status of your order is '+status.replaceAll('_',' ')+'. Sign in to your shop account to review the details.');try{await ensureRuntimeSchema(sql);const details=await sql`SELECT o.order_number,o.customer_name,o.customer_email,t.name AS shop_name,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,''),NULLIF(ec.reply_to_email,'')) AS seller_email FROM public.orders o JOIN public.tenants t ON t.id=o.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE o.id=${id} AND o.tenant_id=${me.tenant_id} LIMIT 1`;const order=details[0],label=status.replaceAll('_',' '),shop=String(order?.shop_name||me.shop_name||'Your shop'),number=String(order?.order_number||'');if(order?.customer_email){const mail=brandedEmail(shop,'Order '+label,'Hi '+String(order.customer_name||'Customer')+', the status of your order has been updated. Please review the latest information below.',{'Order number':number,'New status':label});await sendTenantTransactionalEmail(sql,me.tenant_id,{to:String(order.customer_email),subject:'Order update — '+number,...mail,idempotencyKey:'order-status-'+id+'-'+status});}if(order?.seller_email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(order.seller_email))){const mail=brandedEmail(shop,'Order status changed','An order in your shop has a new status.',{'Order number':number,'Customer':String(order.customer_name||'Customer'),'New status':label});await sendTenantTransactionalEmail(sql,me.tenant_id,{to:String(order.seller_email),subject:'Order status changed — '+number,...mail,idempotencyKey:'seller-order-status-'+id+'-'+status});}}catch(emailError:any){console.error('Order status email failed',String(emailError?.message||emailError).slice(0,240));}await audit(sql,me.tenant_id,me.user_id,'order.status.updated','order',id,{status});}
   return r.length?send(res,200,{ok:true}):send(res,404,{error:'Order not found.'});
  }
  if(req.method==='POST'&&action==='order-delivery-status'){
   if(!['owner','admin','editor'].includes(me.role))return send(res,403,{error:'You do not have permission to update delivery.'});
   const id=String(req.body?.id||''),deliveryStatus=String(req.body?.deliveryStatus||'');
   if(!['pending_delivery','in_transit','delivered'].includes(deliveryStatus))return send(res,400,{error:'Invalid delivery status.'});
   if(['in_transit','delivered'].includes(deliveryStatus)){
    const payment=await sql`SELECT status,provider,provider_result->>'inventoryIssue' AS inventory_issue FROM public.payments WHERE tenant_id=${me.tenant_id} AND order_id=${id} ORDER BY created_at DESC LIMIT 1`;
    if(payment[0]?.status!=='succeeded'&&payment[0]?.provider!=='cash_on_delivery')return send(res,409,{error:'Successful payment is required before an order can be dispatched or marked delivered.'});
    if(payment[0]?.inventory_issue)return send(res,409,{error:'Payment was received, but stock could not be reserved. Resolve the inventory issue with the buyer before dispatch or delivery.'});
   }
   const r=await sql`UPDATE public.orders SET delivery_status=${deliveryStatus},delivery_updated_at=now(),updated_at=now() WHERE id=${id} AND tenant_id=${me.tenant_id} RETURNING id`;
   if(r.length&&deliveryStatus==='delivered'){await sql`UPDATE public.payments SET status='succeeded',verified_at=now(),provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({cashCollected:true,collectionStatus:'collected'})}::jsonb,updated_at=now() WHERE tenant_id=${me.tenant_id} AND order_id=${id} AND provider='cash_on_delivery' AND status='pending'`;}
   if(r.length){const title=deliveryStatus==='delivered'?'Order delivered':deliveryStatus==='in_transit'?'Order in transit':'Delivery status updated';await notifyOrderBuyer(sql,me.tenant_id,id,'delivery_update',title,'Your delivery status is now '+deliveryStatus.replaceAll('_',' ')+'. You can use the order page to follow the latest progress.');try{await ensureRuntimeSchema(sql);const details=await sql`SELECT o.order_number,o.customer_name,o.customer_email,t.name AS shop_name,COALESCE(NULLIF(ec.notification_email,''),NULLIF(u.email,''),NULLIF(ec.reply_to_email,'')) AS seller_email FROM public.orders o JOIN public.tenants t ON t.id=o.tenant_id LEFT JOIN public.users u ON u.id=t.created_by LEFT JOIN public.tenant_email_configs ec ON ec.tenant_id=t.id AND ec.enabled=true WHERE o.id=${id} AND o.tenant_id=${me.tenant_id} LIMIT 1`;const order=details[0],label=deliveryStatus.replaceAll('_',' '),shop=String(order?.shop_name||me.shop_name||'Your shop'),number=String(order?.order_number||'');if(order?.customer_email){const mail=brandedEmail(shop,title,'Hi '+String(order.customer_name||'Customer')+', your delivery status has been updated.',{'Order number':number,'Delivery status':label});await sendTenantTransactionalEmail(sql,me.tenant_id,{to:String(order.customer_email),subject:title+' — '+number,...mail,idempotencyKey:'order-delivery-'+id+'-'+deliveryStatus});}if(order?.seller_email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(order.seller_email))){const mail=brandedEmail(shop,'Delivery status changed','The delivery status of an order in your shop has been updated. Review the latest details below.',{'Order number':number,'Customer':String(order.customer_name||'Customer'),'Delivery status':label});await sendTenantTransactionalEmail(sql,me.tenant_id,{to:String(order.seller_email),subject:'Delivery status changed — '+number,...mail,idempotencyKey:'seller-order-delivery-'+id+'-'+deliveryStatus});}}catch(emailError:any){console.error('Order delivery email failed',String(emailError?.message||emailError).slice(0,240));}await audit(sql,me.tenant_id,me.user_id,'order.delivery.updated','order',id,{deliveryStatus});}
   return r.length?send(res,200,{ok:true}):send(res,404,{error:'Order not found.'});
  }
  if(req.method==='POST'&&action==='order'){
   const b=req.body||{},name=String(b.customerName||'').trim().slice(0,120),phone=String(b.customerPhone||'').replace(/[^0-9+]/g,'').slice(0,20),items=Array.isArray(b.items)?b.items:[];
   if(!name||!phone||!items.length||items.length>30)return send(res,400,{error:'Enter your name, valid phone number and at least one item.'});
   const ids=items.map((x:any)=>String(x.id||'')).filter(Boolean);
   const ps=await sql`SELECT id,name,price_minor,stock_quantity FROM public.products WHERE tenant_id=${me.tenant_id} AND is_active=true AND id=ANY(${ids}::uuid[])`;
   if(ps.length!==new Set(ids).size)return send(res,400,{error:'One or more products are no longer available.'});
   let total=0;const lines=ps.map((p:any)=>{const qty=Math.max(1,Math.min(99,Math.floor(Number(items.find((x:any)=>x.id===p.id)?.quantity)||1)));if(p.stock_quantity!==null&&p.stock_quantity<qty)throw Error('OUT_OF_STOCK');const line=Number(p.price_minor)*qty;total+=line;return {p,qty,line};});
   if(total<=0)return send(res,400,{error:'Order total must be greater than zero.'});
   const orderNo='DAS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(2).toString('hex').toUpperCase();
   const o=await sql`INSERT INTO public.orders(tenant_id,order_number,customer_name,customer_phone,subtotal_minor,total_minor,status) VALUES(${me.tenant_id},${orderNo},${name},${phone},${total},${total},'pending') RETURNING id,order_number`;
   for(const l of lines){await sql`INSERT INTO public.order_items(tenant_id,order_id,product_id,product_name,quantity,unit_price_minor,line_total_minor) VALUES(${me.tenant_id},${o[0].id},${l.p.id},${l.p.name},${l.qty},${Number(l.p.price_minor)},${l.line})`;}
   return send(res,201,{ok:true,orderNumber:o[0].order_number,message:'Order received. Payment is not enabled yet.'});
  }
  return send(res,404,{error:'Unknown store action.'});
 }catch(e:any){if(e?.message==='DB_CONFIG')return send(res,503,{error:'Database connection is not configured.'});if(e?.message==='OUT_OF_STOCK')return send(res,409,{error:'Insufficient stock for one or more items.'});const reference=crypto.randomUUID();console.error('DAS store API error',{reference,action:action||'unresolved',error:e?.message||String(e),code:e?.code,detail:e?.detail});return send(res,500,{error:'Store operation failed. Share reference '+reference+' with DASNET support.',reference});}
}