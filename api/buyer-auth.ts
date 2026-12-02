import crypto from 'node:crypto';
import { getDb, hasDatabaseConfig } from '../server/db.js';
import { sendTenantTransactionalEmail, brandedEmail } from '../server/email.js';

const env=(k:string)=>(process.env[k]||'').trim();
const hash=(s:string)=>crypto.createHash('sha256').update(s).digest('hex');
const identityHash=(s:string)=>{const key=env('DASNET_IDENTITY_HASH_SECRET');return key?crypto.createHmac('sha256',key).update(s).digest('hex'):hash(s)};
const send=(res:any,status:number,body:any)=>res.status(status).json(body);
const db=()=>getDb();
const phoneOf=(value:any)=>{let p=String(value||'').trim().replace(/[\s().+-]/g,'');if(/^0[17]\d{8}$/.test(p))p='+254'+p.slice(1);else if(/^254[17]\d{8}$/.test(p))p='+'+p;return /^\+254[17]\d{8}$/.test(p)?p:''};
const requestIp=(req:any)=>String(req.headers['x-real-ip']||req.socket?.remoteAddress||'').trim();
async function restricted(sql:any,scope:'seller'|'buyer',phone:string,email:string,ip:string){for(const [kind,value] of [['phone',phone],['email',email.toLowerCase()],['ip',ip]] as string[][]){if(!value)continue;const normalized=value.trim().toLowerCase(),digests=[identityHash(normalized),hash(normalized)];const found=await sql`SELECT id FROM public.identity_restrictions WHERE identity_type=${kind} AND identity_hash=ANY(${digests}::text[]) AND restriction_scope IN (${scope},'all') AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now()) LIMIT 1`;if(found.length)return true;}return false;}
async function recordSignals(sql:any,customerId:string,phone:string,email:string,ip:string){for(const [kind,value] of [['phone',phone],['email',email.toLowerCase()],['ip',ip]] as string[][]){if(value)await sql`INSERT INTO public.auth_identity_signals(customer_id,identity_type,identity_hash) VALUES(${customerId},${kind},${identityHash(value.trim().toLowerCase())}) ON CONFLICT DO NOTHING`;}}
const passwordHash=(password:string,salt:string)=>crypto.scryptSync(password,salt,64).toString('hex');
const equal=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)};
function cookieAttrs(req:any,maxAge:number){const proto=String(req.headers['x-forwarded-proto']||'').split(',')[0].trim().toLowerCase();const origin=String(req.headers.origin||'').trim().toLowerCase();const isHttps=proto==='https'||Boolean(req.secure)||origin.startsWith('https://');return isHttps?`Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`:`Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;}
function cookie(req:any,res:any,value:string,maxAge:number){const attrs=cookieAttrs(req,maxAge),clearAttrs=cookieAttrs(req,0);res.setHeader('Set-Cookie',[ `das_buyer_auth=${encodeURIComponent(value)}; ${attrs}`,`das_buyer_session=; ${clearAttrs}` ])}
function cookieValue(req:any,name:string){const item=String(req.headers.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith(name+'='));try{return item?decodeURIComponent(item.slice(name.length+1)):''}catch{return ''}}
function globalToken(req:any){return cookieValue(req,'das_buyer_auth')||cookieValue(req,'das_session')}
function legacyToken(req:any){return cookieValue(req,'das_buyer_session')}
async function issue(sql:any,email:string,purpose:'signup'|'password_reset'|'login',ip:string,shop:string,tenantId:string){
 const recent=await sql`SELECT id FROM public.auth_otp_challenges WHERE phone=${email} AND purpose=${purpose} AND created_at>now()-interval '60 seconds' LIMIT 1`;if(recent.length)return false;
 const count=await sql`SELECT count(*)::int n FROM public.auth_otp_challenges WHERE phone=${email} AND purpose=${purpose} AND created_at>now()-interval '1 hour'`;if(Number(count[0]?.n||0)>=5)return false;
 const code=String(crypto.randomInt(0,1000000)).padStart(6,'0'),salt=crypto.randomBytes(16).toString('hex'),codeHash=hash(`${email}:${purpose}:${salt}:${code}`);
 const row=await sql`INSERT INTO public.auth_otp_challenges(phone,purpose,code_hash,code_salt,request_ip_hash,expires_at) VALUES(${email},${purpose},${codeHash},${salt},${hash(ip).slice(0,32)},now()+interval '10 minutes') RETURNING id`;
 const mail=brandedEmail(shop,purpose==='signup'?'Your verification code':purpose==='login'?'Your sign-in verification code':'Your password reset code',`Your one-time code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, ignore this email.`);
 try{await sendTenantTransactionalEmail(sql,tenantId,{to:email,subject:(purpose==='signup'?'Verification code':purpose==='login'?'Sign-in verification code':'Password reset code')+' — '+shop,...mail,idempotencyKey:'buyer-otp-'+row[0].id});}
 catch(error){await sql`UPDATE public.auth_otp_challenges SET consumed_at=now() WHERE id=${row[0].id}`;console.error('Buyer OTP email delivery failed',String((error as any)?.message||error).slice(0,160));throw Error('EMAIL_FAILED');}
 return true;
}
async function verify(sql:any,phone:string,purpose:'signup'|'password_reset'|'login',code:string){
 const rows=await sql`SELECT id,code_hash,code_salt FROM public.auth_otp_challenges WHERE phone=${phone} AND purpose=${purpose} AND consumed_at IS NULL AND expires_at>now() AND attempts<5 ORDER BY created_at DESC LIMIT 1`;
 const challenge=rows[0];if(!challenge||!/^\d{6}$/.test(code))return false;
 if(!equal(hash(`${phone}:${purpose}:${challenge.code_salt}:${code}`),challenge.code_hash)){await sql`UPDATE public.auth_otp_challenges SET attempts=attempts+1 WHERE id=${challenge.id}`;return false}
 await sql`UPDATE public.auth_otp_challenges SET consumed_at=now() WHERE id=${challenge.id}`;return true;
}
function validPassword(p:string){return p.length>=10&&p.length<=128&&/[A-Za-z]/.test(p)&&/[0-9]/.test(p)}
function customer(row:any){return {id:row.id,name:row.full_name,email:row.email||'',phone:row.phone,alternativePhone:row.alternative_phone||'',address:row.address||''}}
export default async function handler(req:any,res:any){
 res.setHeader('Cache-Control','no-store');
 if(!['GET','POST'].includes(req.method))return send(res,405,{error:'Method not allowed'});
 const body=req.body||{},action=String(req.query?.action||body.action||'');
 let slug=String(req.method==='GET'?req.query?.slug:body.slug||'').toLowerCase().trim();
 const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().split(':')[0].toLowerCase();
 if(req.method==='POST'&&!hasDatabaseConfig()&&action!=='logout')return send(res,503,{error:'DASNET database connection is not configured. Set DATABASE_URL or POSTGRES_URL.'});
 try{
  const sql=db();
  // Resolve custom-domain shops from the verified request hostname. This is the
  // source of truth when a custom-domain storefront has not hydrated its client slug yet.
  if(host&& !host.endsWith('.dasmarket.co.ke') && host!=='dasmarket.co.ke' && !['localhost','127.0.0.1'].includes(host)){
   const mapped=await sql`SELECT t.slug FROM public.domains d JOIN public.tenants t ON t.id=d.tenant_id WHERE lower(d.hostname)=${host} AND d.status='active' AND d.verified_at IS NOT NULL AND t.status IN ('trial','active') LIMIT 1`;
   if(mapped.length)slug=String(mapped[0].slug||'').toLowerCase().trim();
  }
  // Tenant subdomains can safely resolve from their first hostname label.
  if(!slug&&host.endsWith('.dasmarket.co.ke')){
   const label=host.slice(0,-'.dasmarket.co.ke'.length).split('.').pop()||'';
   if(label&&!['www','app','mambu','adm'].includes(label))slug=label;
  }
  if(!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)){res.setHeader('Cache-Control','no-store');return send(res,400,{error:'Invalid shop.'});}
  // Expire only this shop's temporary suspension before resolving its buyer tenant.
  await sql`UPDATE public.tenants SET status=COALESCE(NULLIF(status_before_ban,'banned'),'active'),status_before_ban=NULL,ban_reason=NULL,ban_expires_at=NULL,updated_at=now() WHERE slug=${slug} AND status='banned' AND ban_expires_at IS NOT NULL AND ban_expires_at<=now()`;
  const shops=await sql`SELECT id,name FROM public.tenants WHERE slug=${slug} AND status IN ('trial','active') LIMIT 1`;
  if(!shops.length){res.setHeader('Cache-Control','no-store');return send(res,404,{error:'Shop not found.'});}
  const tenant=shops[0],tenantId=tenant.id;
  // Expire buyer restrictions only inside the resolved shop; never scan every shop per request.
  await sql`UPDATE public.store_customers SET is_banned=false,ban_reason=NULL,banned_until=NULL,updated_at=now() WHERE tenant_id=${tenantId} AND is_banned=true AND banned_until IS NOT NULL AND banned_until<=now()`;

  if(req.method==='POST'&&action==='send-code'){
   const email=String(body.email||'').trim().toLowerCase().slice(0,254);if(!/^\S+@\S+\.\S+$/.test(email))return send(res,400,{error:'Enter a valid email address.'});
   if(await restricted(sql,'buyer','',email,requestIp(req)))return send(res,403,{error:'This buyer identity is restricted. Contact DASMARKET support.'});
   if((await sql`SELECT id FROM public.store_customers WHERE tenant_id=${tenantId} AND lower(email)=${email} LIMIT 1`).length)return send(res,409,{error:'You already have a buyer profile in this shop. Please sign in.'});
   const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim();
   if(!await issue(sql,email,'signup',ip,tenant.name,tenantId))return send(res,429,{error:'Please wait 60 seconds before requesting another code. A maximum of 5 codes can be requested per hour.'});
   return send(res,200,{ok:true,message:'A 6-digit verification code has been sent to your email. It expires in 10 minutes.'});
  }
  if(req.method==='POST'&&action==='send-reset-code'){
   const email=String(body.email||'').trim().toLowerCase().slice(0,254);if(!/^\S+@\S+\.\S+$/.test(email))return send(res,400,{error:'Enter your registered email address.'});
   const exists=await sql`SELECT c.id FROM public.store_customers c WHERE c.tenant_id=${tenantId} AND lower(c.email)=${email} LIMIT 1`;
   if(!exists.length)return send(res,200,{ok:true,message:'If an account exists, a verification email will be sent.'});
   const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim();
   if(!await issue(sql,email,'password_reset',ip,tenant.name,tenantId))return send(res,429,{error:'Please wait 60 seconds before requesting another code. A maximum of 5 codes can be requested per hour.'});
   return send(res,200,{ok:true,message:'A 6-digit password reset code has been sent to your email.'});
  }
  if(req.method==='POST'&&action==='signup'){
   const phone=phoneOf(body.phone),name=String(body.name||'').trim().slice(0,120),email=String(body.email||'').trim().toLowerCase().slice(0,254),altRaw=String(body.alternativePhone||'').trim(),alt=altRaw?phoneOf(altRaw):null,address=String(body.address||'').trim().slice(0,300),password=String(body.password||''),code=String(body.code||'');
   if(!phone||name.length<2||!/^\S+@\S+\.\S+$/.test(email))return send(res,400,{error:'Complete your name, valid email and phone number.'});if(await restricted(sql,'buyer',phone,email,requestIp(req)))return send(res,403,{error:'This buyer identity is restricted. Contact DASNET support.'});
   if(altRaw&&!alt)return send(res,400,{error:'Enter a valid Kenyan alternative phone number.'});
   if(!validPassword(password))return send(res,400,{error:'Use a password of at least 10 characters with letters and numbers.'});
   if((await sql`SELECT id FROM public.users WHERE phone=${phone} LIMIT 1`).length)return send(res,409,{error:'This phone already has a DASNET identity. Sign in instead.'});
   if(!await verify(sql,email,'signup',code))return send(res,400,{error:'The code is invalid, expired, or attempts exceeded.'});
   const salt=crypto.randomBytes(16).toString('hex'),token=crypto.randomBytes(32).toString('base64url');
   const rows=await sql`
    WITH new_user AS (
     INSERT INTO public.users(email,display_name,password_hash,password_salt,phone,phone_verified_at)
     VALUES(NULL,${name},${passwordHash(password,salt)},${salt},${phone},now())
     ON CONFLICT(phone) WHERE phone IS NOT NULL DO NOTHING
     RETURNING id
    ), linked_profiles AS (
     UPDATE public.store_customers c SET user_id=u.id,updated_at=now()
     FROM new_user u WHERE c.phone=${phone} AND c.tenant_id<>${tenantId} AND c.user_id IS NULL
     RETURNING c.id
    ), profile AS (
     INSERT INTO public.store_customers(tenant_id,user_id,full_name,email,phone,alternative_phone,address,password_hash,password_salt,phone_verified_at)
     SELECT ${tenantId},u.id,${name},${email},${phone},${alt},${address},NULL,NULL,now() FROM new_user u
     ON CONFLICT(tenant_id,phone) DO UPDATE SET user_id=EXCLUDED.user_id,full_name=EXCLUDED.full_name,email=EXCLUDED.email,alternative_phone=EXCLUDED.alternative_phone,address=EXCLUDED.address,phone_verified_at=now(),updated_at=now()
     WHERE store_customers.user_id IS NULL OR store_customers.user_id=EXCLUDED.user_id
     RETURNING id,full_name,email,phone,alternative_phone,address,user_id
    ), session AS (
     INSERT INTO public.auth_sessions(token_hash,user_id,expires_at)
     SELECT ${hash(token)},p.user_id,now()+interval '7 days' FROM profile p
     RETURNING token_hash
    )
    SELECT p.* FROM profile p JOIN session s ON true
   `;
   if(!rows.length)return send(res,409,{error:'This phone could not be linked safely. Sign in to the existing DASNET account or contact support.'});
   await recordSignals(sql,rows[0].id,phone,email,requestIp(req));cookie(req,res,token,604800);try{const welcome=brandedEmail(tenant.name,'Welcome to '+tenant.name,'Hi '+name+', your buyer account is ready. You can now place orders, track deliveries and receive updates from the shop.');await sendTenantTransactionalEmail(sql,tenantId,{to:email,subject:'Welcome to '+tenant.name,...welcome,idempotencyKey:'buyer-welcome-'+rows[0].id});}catch(emailError:any){console.error('Buyer welcome email could not be sent',String(emailError?.message||emailError).slice(0,200));}return send(res,201,{ok:true,customer:customer(rows[0])});
  }
  if(req.method==='POST'&&action==='begin-login'){
   const email=String(body.email||'').trim().toLowerCase().slice(0,254),password=String(body.password||'');
   if(!/^\\S+@\\S+\\.\\S+$/.test(email)||!password)return send(res,400,{error:'Enter your email address and password.'});
   const users=await sql`SELECT u.id,u.display_name,u.password_hash,u.password_salt,u.phone_verified_at,u.phone,c.email AS profile_email FROM public.users u JOIN public.store_customers c ON c.user_id=u.id AND c.tenant_id=${tenantId} WHERE lower(c.email)=${email} LIMIT 1`;
   const user=users[0];
   if(!user||!user.password_hash||!user.password_salt||!equal(passwordHash(password,user.password_salt),user.password_hash))return send(res,401,{error:'Invalid email or password.'});
   const loginPhone=String(user.phone||'');
   if(await restricted(sql,'buyer',loginPhone,email,requestIp(req)))return send(res,403,{error:'This buyer identity is restricted. Contact DASMARKET support.'});
   const blocked=await sql`SELECT id FROM public.store_customers WHERE tenant_id=${tenantId} AND phone=${loginPhone} AND is_banned=true LIMIT 1`;
   if(blocked.length)return send(res,403,{error:'Buyer access to this shop has been restricted. Contact the shop or DASMARKET support.'});
   if(!user.phone_verified_at)return send(res,403,{error:'Verify your phone before signing in.'});
   const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim();
   if(!await issue(sql,email,'login',ip,tenant.name,tenantId))return send(res,429,{error:'Please wait 60 seconds before requesting another code. A maximum of 5 codes can be requested per hour.'});
   return send(res,200,{ok:true,message:'A 6-digit sign-in code has been sent to your email. It expires in 10 minutes.'});
  }
  if(req.method==='POST'&&action==='verify-login'){
   const email=String(body.email||'').trim().toLowerCase().slice(0,254),code=String(body.code||'');
   if(!/^\\S+@\\S+\\.\\S+$/.test(email)||!/^\\d{6}$/.test(code))return send(res,400,{error:'Enter your email address and the 6-digit code.'});
   const users=await sql`SELECT u.id,u.phone FROM public.users u JOIN public.store_customers c ON c.user_id=u.id AND c.tenant_id=${tenantId} WHERE lower(c.email)=${email} LIMIT 1`;
   const user=users[0];
   if(!user||!await verify(sql,email,'login',code))return send(res,400,{error:'The code is invalid, expired, or attempts exceeded.'});
   if(await restricted(sql,'buyer',String(user.phone||''),email,requestIp(req)))return send(res,403,{error:'This buyer identity is restricted. Contact DASMARKET support.'});
   const token=crypto.randomBytes(32).toString('base64url');
   const rows=await sql`WITH profile AS (
    SELECT c.id,c.full_name,c.email,c.phone,c.alternative_phone,c.address,c.user_id
    FROM public.store_customers c WHERE c.tenant_id=${tenantId} AND c.user_id=${user.id} AND c.is_banned=false LIMIT 1
   ), session AS (
    INSERT INTO public.auth_sessions(token_hash,user_id,expires_at)
    SELECT ${hash(token)},p.user_id,now()+interval '7 days' FROM profile p RETURNING token_hash
   ) SELECT p.* FROM profile p JOIN session s ON true`;
   if(!rows.length)return send(res,404,{error:'Your buyer profile could not be found in this shop.'});
   cookie(req,res,token,604800);return send(res,200,{ok:true,customer:customer(rows[0])});
  }
  if(req.method==='POST'&&action==='login'){
   const identifier=String(body.phone||'').trim(),isEmail=identifier.includes('@'),email=isEmail?identifier.toLowerCase():'',phone=isEmail?'':phoneOf(identifier),password=String(body.password||'');
   if((!phone&&!email)||!password)return send(res,400,{error:'Enter your phone number or email address and password.'});
   const users=isEmail
    ?await sql`SELECT u.id,u.display_name,u.password_hash,u.password_salt,u.phone_verified_at,u.phone FROM public.users u JOIN public.store_customers c ON c.user_id=u.id AND c.tenant_id=${tenantId} WHERE lower(c.email)=${email} OR lower(u.email)=${email} LIMIT 1`
    :await sql`SELECT id,display_name,password_hash,password_salt,phone_verified_at,phone FROM public.users WHERE phone=${phone} LIMIT 1`;
   const user=users[0];if(!user||!user.password_hash||!user.password_salt||!equal(passwordHash(password,user.password_salt),user.password_hash))return send(res,401,{error:'Invalid phone/email or password.'});
   const loginPhone=String(user.phone||phone);if(await restricted(sql,'buyer',loginPhone,email,requestIp(req)))return send(res,403,{error:'This buyer identity is restricted. Contact DASNET support.'});
   const blocked=await sql`SELECT id FROM public.store_customers WHERE tenant_id=${tenantId} AND phone=${loginPhone} AND is_banned=true LIMIT 1`;if(blocked.length)return send(res,403,{error:'Buyer access to this shop has been restricted. Contact the shop or DASNET support.'});
   if(!user.phone_verified_at)return send(res,403,{error:'Verify your phone before signing in.'});
   const token=crypto.randomBytes(32).toString('base64url');
   const rows=await sql`
    WITH profile AS (
     INSERT INTO public.store_customers(tenant_id,user_id,full_name,email,phone,alternative_phone,address,password_hash,password_salt,phone_verified_at)
     VALUES(${tenantId},${user.id},${user.display_name},NULL,${loginPhone},NULL,NULL,NULL,NULL,now())
     ON CONFLICT(tenant_id,phone) DO UPDATE SET user_id=COALESCE(store_customers.user_id,EXCLUDED.user_id),updated_at=now()
     WHERE store_customers.user_id IS NULL OR store_customers.user_id=EXCLUDED.user_id
     RETURNING id,full_name,email,phone,alternative_phone,address,user_id
    ), session AS (
     INSERT INTO public.auth_sessions(token_hash,user_id,expires_at)
     SELECT ${hash(token)},p.user_id,now()+interval '7 days' FROM profile p
     RETURNING token_hash
    )
    SELECT p.* FROM profile p JOIN session s ON true
   `;
   if(!rows.length)return send(res,409,{error:'A buyer profile for this phone is already linked to a different identity. Contact support to reconcile it.'});
   cookie(req,res,token,604800);return send(res,200,{ok:true,customer:customer(rows[0])});
  }
  if(req.method==='POST'&&action==='reset-password'){
   const email=String(body.email||'').trim().toLowerCase(),password=String(body.password||''),code=String(body.code||'');
   if(!/^\S+@\S+\.\S+$/.test(email)||!validPassword(password))return send(res,400,{error:'Enter your registered email and a password of at least 10 characters with letters and numbers.'});
   const users=await sql`SELECT u.id FROM public.users u JOIN public.store_customers c ON c.user_id=u.id AND c.tenant_id=${tenantId} WHERE lower(c.email)=${email} LIMIT 1`;
   if(!users.length||!await verify(sql,email,'password_reset',code))return send(res,400,{error:'The code is invalid, expired, or attempts exceeded.'});
   const salt=crypto.randomBytes(16).toString('hex');
   await sql`UPDATE public.users SET password_hash=${passwordHash(password,salt)},password_salt=${salt},updated_at=now() WHERE id=${users[0].id}`;
   await sql`DELETE FROM public.auth_sessions WHERE user_id=${users[0].id}`;
   await sql`DELETE FROM public.store_customer_sessions WHERE customer_id IN (SELECT id FROM public.store_customers WHERE user_id=${users[0].id})`;
   return send(res,200,{ok:true,message:'Password reset. Sign in again with your buyer account.'});
  }
  if(req.method==='POST'&&action==='change-password'){
   const session=globalToken(req);if(!session)return send(res,401,{error:'Sign in to change your password.'});
   const rows=await sql`SELECT u.id,u.password_hash,u.password_salt FROM public.auth_sessions s JOIN public.users u ON u.id=s.user_id WHERE s.token_hash=${hash(session)} AND s.expires_at>now() LIMIT 1`,user=rows[0];
   const current=String(body.currentPassword||''),next=String(body.newPassword||''),confirm=String(body.confirmPassword||'');
   if(!user)return send(res,401,{error:'Your session has expired. Sign in again.'});
   if(!current||!user.password_hash||!equal(passwordHash(current,user.password_salt),user.password_hash))return send(res,400,{error:'Your current password is incorrect.'});
   if(!validPassword(next))return send(res,400,{error:'Use a password of at least 10 characters with letters and numbers.'});
   if(next!==confirm)return send(res,400,{error:'The new password and confirmation do not match.'});
   if(current===next)return send(res,400,{error:'Choose a password different from your current password.'});
   const salt=crypto.randomBytes(16).toString('hex');
   await sql`UPDATE public.users SET password_hash=${passwordHash(next,salt)},password_salt=${salt},updated_at=now() WHERE id=${user.id}`;
   await sql`DELETE FROM public.auth_sessions WHERE user_id=${user.id} AND token_hash<>${hash(session)}`;
   await sql`DELETE FROM public.store_customer_sessions WHERE customer_id IN (SELECT id FROM public.store_customers WHERE user_id=${user.id})`;
   return send(res,200,{ok:true,message:'Password changed. Other signed-in sessions have been closed.'});
  }
  if(req.method==='POST'&&action==='update-profile'){
   const session=globalToken(req);if(!session)return send(res,401,{error:'Sign in to update your profile.'});
   const sessions=await sql`SELECT u.id AS user_id FROM public.auth_sessions s JOIN public.users u ON u.id=s.user_id WHERE s.token_hash=${hash(session)} AND s.expires_at>now() LIMIT 1`;
   if(!sessions.length)return send(res,401,{error:'Your session has expired. Sign in again.'});
   const name=String(body.name||'').trim().slice(0,120),email=String(body.email||'').trim().toLowerCase().slice(0,254),altRaw=String(body.alternativePhone||'').trim(),alt=altRaw?phoneOf(altRaw):null,address=String(body.address||'').trim().slice(0,300);
   if(name.length<2)return send(res,400,{error:'Enter your full name.'});
   if(!/^\S+@\S+\.\S+$/.test(email))return send(res,400,{error:'Enter a valid email address.'});
   if(altRaw&&!alt)return send(res,400,{error:'Enter a valid Kenyan alternative phone number.'});
   if(!address)return send(res,400,{error:'Enter your default delivery address.'});
   const rows=await sql`UPDATE public.store_customers SET full_name=${name},email=${email},alternative_phone=${alt},address=${address},updated_at=now() WHERE tenant_id=${tenantId} AND user_id=${sessions[0].user_id} RETURNING id,full_name,email,phone,alternative_phone,address`;
   if(!rows.length)return send(res,404,{error:'Buyer profile not found in this shop. Sign in as a buyer first.'});
   return send(res,200,{ok:true,customer:customer(rows[0])});
  }
  if(req.method==='GET'&&action==='session'){
   const current=globalToken(req);
   if(current){
    const rows=await sql`SELECT c.id,c.full_name,c.email,c.phone,c.alternative_phone,c.address FROM public.auth_sessions s JOIN public.store_customers c ON c.user_id=s.user_id AND c.tenant_id=${tenantId} JOIN public.users u ON u.id=s.user_id WHERE s.token_hash=${hash(current)} AND s.expires_at>now() AND c.is_banned=false LIMIT 1`;
    if(!rows.length)return send(res,401,{error:'No buyer profile exists for this shop. Sign in to create one.'});
    return send(res,200,{customer:customer(rows[0])});
   }
   const legacy=legacyToken(req);
   if(legacy){
    const rows=await sql`SELECT c.id,c.user_id,c.full_name,c.email,c.phone,c.alternative_phone,c.address FROM public.store_customer_sessions s JOIN public.store_customers c ON c.id=s.customer_id AND c.tenant_id=s.tenant_id WHERE s.tenant_id=${tenantId} AND s.token_hash=${hash(legacy)} AND s.expires_at>now() AND c.user_id IS NOT NULL AND c.is_banned=false LIMIT 1`;
    if(rows.length){
     const token=crypto.randomBytes(32).toString('base64url');
     await sql`INSERT INTO public.auth_sessions(token_hash,user_id,expires_at) VALUES(${hash(token)},${rows[0].user_id},now()+interval '7 days')`;
     cookie(req,res,token,604800);return send(res,200,{customer:customer(rows[0])});
    }
   }
   return send(res,401,{error:'Sign in required'});
  }
  if(req.method==='POST'&&action==='logout'){
   const current=globalToken(req),legacy=legacyToken(req);let userId='';
   if(current){const rows=await sql`SELECT user_id FROM public.auth_sessions WHERE token_hash=${hash(current)} AND user_id IN (SELECT user_id FROM public.store_customers WHERE tenant_id=${tenantId}) LIMIT 1`;userId=rows[0]?.user_id||'';if(userId)await sql`DELETE FROM public.store_customer_sessions WHERE customer_id IN (SELECT id FROM public.store_customers WHERE user_id=${userId} AND tenant_id=${tenantId})`;if(userId)await sql`DELETE FROM public.auth_sessions WHERE token_hash=${hash(current)}`;}
   if(legacy){const rows=await sql`SELECT c.user_id FROM public.store_customer_sessions s JOIN public.store_customers c ON c.id=s.customer_id WHERE s.tenant_id=${tenantId} AND s.token_hash=${hash(legacy)} LIMIT 1`;if(!userId)userId=rows[0]?.user_id||'';if(userId)await sql`DELETE FROM public.store_customer_sessions WHERE customer_id IN (SELECT id FROM public.store_customers WHERE user_id=${userId})`;else await sql`DELETE FROM public.store_customer_sessions WHERE tenant_id=${tenantId} AND token_hash=${hash(legacy)}`;}
   const clearAttrs=cookieAttrs(req,0);
   res.setHeader('Set-Cookie',[`das_buyer_auth=; ${clearAttrs}`,`das_buyer_session=; ${clearAttrs}`]);
   return send(res,200,{ok:true});
  }
  return send(res,404,{error:'Unknown buyer authentication action'});
 }catch(error:any){
  if(error?.message==='EMAIL_FAILED')return send(res,502,{error:'We could not send your verification email. Check the address or try again shortly.'});
  if(error?.message==='DB_CONFIG')return send(res,503,{error:'DASNET database connection is not configured.'});
  if(error?.code==='23505')return send(res,409,{error:'This account is already linked to a profile or shop. Sign in or contact support.'});
  console.error('Buyer auth error',error);return send(res,500,{error:'Buyer authentication failed. Check database migration and configuration.'});
 }
}
