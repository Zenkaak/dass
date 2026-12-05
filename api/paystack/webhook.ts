import crypto from 'node:crypto';
import { getDb, hasDatabaseConfig } from '../../server/db.js';
import {
  extractPaystackFailureReason,
  getCentralPaystackCredentials,
  getSellerPaystackCredentials,
  logPaymentCallbackFailure,
} from '../../server/paystack.js';

export const config = { api: { bodyParser: false } };
const send=(res:any,status:number,body:any)=>res.status(status).json(body);
async function rawBody(req:any):Promise<Buffer>{
 if(Buffer.isBuffer(req.body))return req.body;
 if(typeof req.body==='string')return Buffer.from(req.body);
 const chunks:Buffer[]=[];
 for await(const chunk of req)chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));
 return Buffer.concat(chunks);
}
function safeEqualHex(expected:Buffer,value:string){
 if(!/^[a-f0-9]{128}$/i.test(value))return false;
 const actual=Buffer.from(value,'hex');
 return actual.length===expected.length&&crypto.timingSafeEqual(expected,actual);
}
async function verifySignature(raw:Buffer,req:any,credentials:any){
 const modern=String(req.headers['paystack-signature']||'');
 if(modern&&credentials.webhookSecret){
  let timestamp=0,entries:string[]=[];
  for(const part of modern.split(',')){
   const [key,...rest]=part.trim().split('='),value=rest.join('=').trim();
   if(key==='t'){if(timestamp||!/^[0-9]+$/.test(value))return false;timestamp=Number(value);}
   if(key==='v1'){const colon=value.indexOf(':');if(colon>=0)entries.push(value.slice(colon+1));}
  }
  if(!timestamp||Math.abs(Date.now()/1000-timestamp)>300)return false;
  const expected=crypto.createHmac('sha512',credentials.webhookSecret).update(String(timestamp)+'.').update(raw).digest();
  return entries.some(signature=>safeEqualHex(expected,signature));
 }
 const legacy=String(req.headers['x-paystack-signature']||'');
 if(!legacy)return false;
 return safeEqualHex(crypto.createHmac('sha512',credentials.secretKey).update(raw).digest(),legacy);
}
async function verifyTransaction(reference:string,secret:string){
 const response=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(reference),{headers:{Authorization:'Bearer '+secret,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
 const payload:any=await response.json().catch(()=>({}));
 return {ok:response.ok&&Boolean(payload?.status),httpStatus:response.status,payload,data:payload?.data};
}
export default async function handler(req:any,res:any){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
 if(!hasDatabaseConfig()){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',httpStatus:503,reason:'database_unavailable'});
  return send(res,503,{error:'Payment service unavailable'});
 }
 let raw:Buffer;
 try{raw=await rawBody(req);}catch(err:any){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',httpStatus:400,reason:'invalid_webhook_body',error:err,severity:'warn'});
  return send(res,400,{error:'Invalid webhook body'});
 }
 if(raw.length>1024*1024){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',httpStatus:413,reason:'payload_too_large',severity:'warn',extra:{bytes:raw.length}});
  return send(res,413,{error:'Webhook payload too large'});
 }
 let event:any;
 try{event=JSON.parse(raw.toString('utf8'));}catch(err:any){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',httpStatus:400,reason:'invalid_json',error:err,severity:'warn'});
  return send(res,400,{error:'Invalid JSON'});
 }
 const providerEvent=String(event?.event||'').trim();
 const eventName=providerEvent==='bank.transfer.rejected'?'charge.failed':providerEvent;
 if(eventName!=='charge.success'&&eventName!=='charge.failed')return res.status(200).json({received:true,ignored:true});
 const data=event.data||{},reference=String(data.reference||'').trim();
 if(!reference){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',httpStatus:400,reason:'missing_reference',severity:'warn',extra:{eventName}});
  return send(res,400,{error:'Missing transaction reference'});
 }

 // VELO uses the same Paystack account but owns its payment records and entitlements.
 // Verify the Paystack signature and transaction here, then sign the verified envelope
 // with the shared relay secret. VELO checks this HMAC and its own expected amount.
 if(/^VELO_(?:[a-f0-9]{32}|SUPER_[a-f0-9]{32})$/i.test(reference)){
  const target=String(process.env.VELO_PAYSTACK_WEBHOOK_URL||'').trim();
  const relaySecret=String(process.env.VELO_PAYSTACK_ROUTER_SECRET||'').trim();
  if(!target||!/^[a-f0-9]{64}$/i.test(relaySecret)){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:503,reason:'velo_webhook_relay_not_configured',severity:'error'});
   return send(res,503,{error:'VELO payment relay is not configured'});
  }
  let targetUrl:URL;
  try{
   targetUrl=new URL(target);
   if(targetUrl.protocol!=='https:')throw new Error('HTTPS required');
  }catch{
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:503,reason:'velo_webhook_relay_url_invalid'});
   return send(res,503,{error:'VELO payment relay URL is invalid'});
  }
  try{
   const credentials=await getCentralPaystackCredentials();
   if(!await verifySignature(raw,req,credentials)){
    logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:401,reason:'invalid_webhook_signature',extra:{eventName}});
    return send(res,401,{error:'Invalid Paystack signature'});
   }
   const verification=await verifyTransaction(reference,credentials.secretKey);
   const tx=verification.data;
   if(!verification.ok||String(tx?.reference||'')!==reference){
    logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:verification.httpStatus,reason:'velo_transaction_verification_failed',extra:{eventName,txStatus:tx?.status||null}});
    return send(res,503,{error:'VELO payment verification is temporarily unavailable'});
   }
   if(eventName==='charge.success'&&tx?.status!=='success'){
    logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:200,reason:'velo_transaction_not_successful',severity:'warn',extra:{txStatus:tx?.status||null}});
    return res.status(200).json({received:true,velo:true,verified:false});
   }
   if(eventName==='charge.failed'&&providerEvent!=='bank.transfer.rejected'&&!['failed','abandoned','reversed'].includes(String(tx?.status||''))){
    return res.status(200).json({received:true,velo:true,verified:false});
   }
   const verifiedTransaction=providerEvent==='bank.transfer.rejected'?{...tx,status:'failed'}:tx;
   const envelope=Buffer.from(JSON.stringify({event:eventName,reference,transaction:verifiedTransaction}));
   const relaySignature=crypto.createHmac('sha256',relaySecret).update(envelope).digest('hex');
   const relay=await fetch(targetUrl.toString(),{
    method:'POST',
    headers:{'content-type':'application/json','x-velo-router-signature':relaySignature},
    body:envelope,
    signal:AbortSignal.timeout(15000)
   });
   const relayBody=await relay.json().catch(()=>({}));
   if(!relay.ok){
    logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:relay.status,reason:'velo_webhook_relay_failed',extra:{relayStatus:relay.status}});
    return send(res,503,{error:'VELO payment relay temporarily unavailable'});
   }
   return res.status(200).json({received:true,velo:true,forwarded:true,verified:Boolean(relayBody?.verified)});
  }catch(error:any){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:503,reason:'velo_webhook_relay_unreachable',error});
   return send(res,503,{error:'VELO payment relay temporarily unavailable'});
  }
 }

 try{
  const sql=getDb();
  const existing=await sql`SELECT p.id,p.tenant_id,p.order_id,p.amount_minor,p.currency,p.status,p.payment_route,p.provider_result,o.order_number FROM public.payments p LEFT JOIN public.orders o ON o.id=p.order_id AND o.tenant_id=p.tenant_id WHERE p.provider='paystack' AND p.provider_reference=${reference} LIMIT 1`;
  if(!existing.length){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:200,reason:'payment_reference_unmatched',severity:'warn',extra:{eventName}});
   return res.status(200).json({received:true,unmatched:true});
  }
  const payment=existing[0];
  let credentials;
  try{
   credentials=payment.payment_route==='own_paystack'?await getSellerPaystackCredentials(String(payment.tenant_id)):await getCentralPaystackCredentials();
  }catch(credError:any){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,paymentId:String(payment.id),orderId:payment.order_id?String(payment.order_id):null,orderNumber:payment.order_number?String(payment.order_number):null,tenantId:String(payment.tenant_id),paymentRoute:String(payment.payment_route||''),httpStatus:500,reason:'credential_load_failed',error:credError,extra:{eventName}});
   return send(res,500,{error:'Webhook credentials unavailable'});
  }
  if(!await verifySignature(raw,req,credentials)){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,paymentId:String(payment.id),orderId:payment.order_id?String(payment.order_id):null,orderNumber:payment.order_number?String(payment.order_number):null,tenantId:String(payment.tenant_id),paymentRoute:String(payment.payment_route||''),environment:credentials.environment,httpStatus:401,reason:'invalid_webhook_signature',extra:{eventName,hasModernSig:Boolean(req.headers['paystack-signature']),hasLegacySig:Boolean(req.headers['x-paystack-signature'])}});
   return send(res,401,{error:'Invalid Paystack signature'});
  }
  if(payment.status==='succeeded')return res.status(200).json({received:true,duplicate:true});
  const verification=await verifyTransaction(reference,credentials.secretKey),tx=verification.data;
  const analysis=extractPaystackFailureReason(verification.payload,verification.httpStatus);
  if(eventName==='charge.failed'){
   if(verification.ok&&analysis.isTerminal&&analysis.terminalStatus){
    logPaymentCallbackFailure({
     provider:'paystack',
     stage:'webhook',
     reference,
     paymentId:String(payment.id),
     orderId:payment.order_id?String(payment.order_id):null,
     orderNumber:payment.order_number?String(payment.order_number):null,
     tenantId:String(payment.tenant_id),
     paymentRoute:String(payment.payment_route||''),
     environment:credentials.environment,
     httpStatus:verification.httpStatus,
     paystackStatus:Boolean(verification.payload?.status),
     txStatus:analysis.txStatus,
     gatewayResponse:analysis.gatewayResponse||null,
     apiMessage:analysis.apiMessage||null,
     authChannel:analysis.authChannel||null,
     authHistory:analysis.authHistory,
     amountExpected:Number(payment.amount_minor),
     amountReceived:Number.isFinite(Number(tx?.amount))?Number(tx.amount):null,
     currency:String(tx?.currency||payment.currency||''),
     reason:analysis.reasonCode,
     severity:'warn',
     extra:{eventName}
    });
    const failureMeta={
     paystackVerifyStatus:analysis.txStatus,
     paystackFailure:{
      txStatus:analysis.txStatus,
      gatewayResponse:analysis.gatewayResponse||null,
      reasonCode:analysis.reasonCode,
      failureReason:analysis.userMessage,
      failedAt:new Date().toISOString(),
      source:'webhook'
     }
    };
    const updated=await sql`UPDATE public.payments SET status=${analysis.terminalStatus},provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify(failureMeta)}::jsonb,updated_at=now() WHERE id=${payment.id} AND tenant_id=${payment.tenant_id} AND status IN ('initiated','pending') RETURNING id`;
    const isSub=['seller_subscription','seller_lifetime_license'].includes(String(payment.provider_result?.source||''));
    if(!isSub&&updated.length){
     await sql`SELECT public.release_inventory_reservations(${payment.id})`;
    }
    return res.status(200).json({received:true,verified:true,recordedStatus:analysis.terminalStatus});
   }
   logPaymentCallbackFailure({
    provider:'paystack',
    stage:'webhook',
    reference,
    paymentId:String(payment.id),
    orderId:payment.order_id?String(payment.order_id):null,
    orderNumber:payment.order_number?String(payment.order_number):null,
    tenantId:String(payment.tenant_id),
    paymentRoute:String(payment.payment_route||''),
    environment:credentials.environment,
    httpStatus:verification.httpStatus,
    paystackStatus:Boolean(verification.payload?.status),
    txStatus:analysis.txStatus,
    gatewayResponse:analysis.gatewayResponse||null,
    apiMessage:analysis.apiMessage||null,
    reason:'charge_failed_webhook_unverified',
    severity:'error',
    extra:{eventName}
   });
   return res.status(200).json({received:true,verified:false,reviewRequired:true});
  }

  const referenceMatched=String(tx?.reference||'')===reference;
  const currencyMatched=String(tx?.currency||'').toUpperCase()==='KES'&&String(payment.currency||'').trim().toUpperCase()==='KES';
  const amountMatched=Number(tx?.amount)===Number(payment.amount_minor);
  const matches=verification.ok&&tx?.status==='success'&&referenceMatched&&currencyMatched&&amountMatched;
  if(!matches){
   const mismatchReason=!verification.ok
    ?(verification.httpStatus===401||verification.httpStatus===403?'verify_unauthorized':'verify_failed')
    :tx?.status==='success'
    ?(!referenceMatched?'reference_mismatch':!amountMatched?'amount_mismatch':'currency_mismatch')
    :analysis.reasonCode;
   logPaymentCallbackFailure({
    provider:'paystack',
    stage:'webhook',
    reference,
    paymentId:String(payment.id),
    orderId:payment.order_id?String(payment.order_id):null,
    orderNumber:payment.order_number?String(payment.order_number):null,
    tenantId:String(payment.tenant_id),
    paymentRoute:String(payment.payment_route||''),
    environment:credentials.environment,
    httpStatus:verification.httpStatus,
    paystackStatus:Boolean(verification.payload?.status),
    txStatus:analysis.txStatus,
    gatewayResponse:analysis.gatewayResponse||null,
    apiMessage:analysis.apiMessage||null,
    authChannel:analysis.authChannel||null,
    authHistory:analysis.authHistory,
    amountExpected:Number(payment.amount_minor),
    amountReceived:Number.isFinite(Number(tx?.amount))?Number(tx.amount):null,
    currency:String(tx?.currency||payment.currency||''),
    reason:mismatchReason,
    extra:{eventName}
   });
   await sql`UPDATE public.payments SET provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paystackVerification:'mismatch_or_pending',reference,paystackFailureReason:mismatchReason})}::jsonb,updated_at=now() WHERE id=${payment.id} AND tenant_id=${payment.tenant_id} AND status IN ('initiated','pending')`;
   return res.status(200).json({received:true,verified:false,reviewRequired:true});
  }
  const source=String(payment.provider_result?.source||'');
  if(['seller_subscription','seller_lifetime_license'].includes(source)){
   const planId=String(payment.provider_result?.planId||''),intervalDays=Number(payment.provider_result?.intervalDays),lifetime=source==='seller_lifetime_license';
   if(!/^[0-9a-f-]{36}$/i.test(planId)||(lifetime?intervalDays!==36500:![30,90,180,365].includes(intervalDays))){
    logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,paymentId:String(payment.id),tenantId:String(payment.tenant_id),reason:'subscription_metadata_invalid',extra:{source,planId,intervalDays}});
    return res.status(200).json({received:true,verified:true,reviewRequired:true,reason:'subscription_metadata_invalid'});
   }
   const settlement=await sql`WITH payment_mark AS (
    UPDATE public.payments SET status='succeeded',provider_receipt=${String(tx.id||reference)},verified_at=now(),provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paystack:{reference,channel:tx.channel||null,paidAt:tx.paid_at||null}})}::jsonb,updated_at=now()
    WHERE id=${payment.id} AND tenant_id=${payment.tenant_id} AND status IN ('initiated','pending') RETURNING id,tenant_id
   ), current_subscription AS (
    SELECT s.id FROM public.subscriptions s WHERE s.tenant_id=${payment.tenant_id}
      AND EXISTS(SELECT 1 FROM payment_mark) ORDER BY s.created_at DESC LIMIT 1
   ), updated_subscription AS (
    UPDATE public.subscriptions s SET plan_id=${planId},status='active',trial_ends_at=NULL,current_period_start=now(),
      current_period_end=CASE WHEN ${lifetime} THEN '9999-12-31 23:59:59+00'::timestamptz ELSE now()+make_interval(days=>${intervalDays}) END,
      provider_payment_id=pm.id,updated_at=now()
    FROM current_subscription cs,payment_mark pm WHERE s.id=cs.id RETURNING s.id
   ), inserted_subscription AS (
    INSERT INTO public.subscriptions(tenant_id,plan_id,status,trial_ends_at,current_period_start,current_period_end,provider_payment_id)
    SELECT pm.tenant_id,${planId},'active',NULL,now(),
      CASE WHEN ${lifetime} THEN '9999-12-31 23:59:59+00'::timestamptz ELSE now()+make_interval(days=>${intervalDays}) END,pm.id
    FROM payment_mark pm WHERE NOT EXISTS(SELECT 1 FROM current_subscription) RETURNING id
   ), tenant_activation AS (
    UPDATE public.tenants SET status='active',updated_at=now()
    WHERE id=${payment.tenant_id} AND status IN ('trial','past_due')
      AND EXISTS(SELECT 1 FROM payment_mark) RETURNING id
   )
   SELECT (SELECT COUNT(*) FROM payment_mark)::int AS payment_count,
     ((SELECT COUNT(*) FROM updated_subscription)+(SELECT COUNT(*) FROM inserted_subscription))::int AS subscription_count`;
   if(Number(settlement[0]?.payment_count||0)===0)return res.status(200).json({received:true,duplicate:true});
   if(Number(settlement[0]?.subscription_count||0)!==1)throw new Error('Subscription settlement did not produce exactly one active subscription.');
   return res.status(200).json({received:true,verified:true,subscriptionActivated:true});
  }
  if(!payment.order_id){
   logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,paymentId:String(payment.id),tenantId:String(payment.tenant_id),reason:'payment_order_missing'});
   return res.status(200).json({received:true,verified:true,reviewRequired:true,reason:'payment_order_missing'});
  }
  await sql`SELECT public.consume_inventory_reservations(${payment.id})`;
  const settlement=await sql`WITH wanted AS (
    SELECT product_id,SUM(quantity)::integer AS quantity FROM public.order_items WHERE tenant_id=${payment.tenant_id} AND order_id=${payment.order_id} AND product_id IS NOT NULL GROUP BY product_id
   ), payment_mark AS (
    UPDATE public.payments SET status='succeeded',provider_receipt=${String(tx.id||reference)},verified_at=now(),provider_result=COALESCE(provider_result,'{}'::jsonb)||${JSON.stringify({paystack:{reference,channel:tx.channel||null,paidAt:tx.paid_at||null}})}::jsonb,updated_at=now()
    WHERE id=${payment.id} AND tenant_id=${payment.tenant_id} AND status IN ('initiated','pending') RETURNING id,tenant_id,order_id
   ), stock_update AS (
    UPDATE public.products pr SET stock_quantity=CASE WHEN pr.stock_quantity IS NULL OR pr.stock_quantity<=0 THEN pr.stock_quantity ELSE GREATEST(0,pr.stock_quantity-w.quantity) END,updated_at=now()
    FROM wanted w,payment_mark pm WHERE pr.id=w.product_id AND pr.tenant_id=${payment.tenant_id}
    AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=pm.id) RETURNING pr.id
   ), inventory_finalize AS (
    UPDATE public.payments p2 SET provider_result=p2.provider_result||jsonb_build_object(
     'inventoryApplied',(EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') OR ((SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id))),
     'inventoryIssue',CASE WHEN EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id) AND NOT EXISTS(SELECT 1 FROM public.inventory_reservations ir WHERE ir.payment_id=p2.id AND ir.status='consumed') THEN 'Payment confirmed after stock reservation was released. Seller review required.' WHEN (SELECT COUNT(*) FROM stock_update)=(SELECT COUNT(*) FROM wanted) THEN NULL ELSE 'Payment confirmed, but stock changed during checkout. Seller review required.' END
    ),updated_at=now() FROM payment_mark pm WHERE p2.id=pm.id RETURNING p2.id,p2.tenant_id,p2.order_id
   ), queued AS (
    INSERT INTO public.payment_reconciliation_jobs(payment_id,tenant_id,order_id,status)
    SELECT id,tenant_id,order_id,'pending' FROM inventory_finalize ON CONFLICT(payment_id) DO NOTHING RETURNING id
   ) SELECT (SELECT COUNT(*) FROM payment_mark)::int AS payment_count,(SELECT COUNT(*) FROM queued)::int AS queued_count,(SELECT COUNT(*) FROM wanted)::int AS wanted_count,(SELECT COUNT(*) FROM stock_update)::int AS stock_count`;
  if(Number(settlement[0]?.payment_count||0)===0)return res.status(200).json({received:true,duplicate:true});
  if(Number(settlement[0]?.stock_count||0)!==Number(settlement[0]?.wanted_count||0))console.error('Verified Paystack payment requires inventory review',{paymentId:payment.id,orderId:payment.order_id});
  return res.status(200).json({received:true,verified:true,reconciliationQueued:Number(settlement[0]?.queued_count||0)>0});
 }catch(error:any){
  logPaymentCallbackFailure({provider:'paystack',stage:'webhook',reference,httpStatus:500,reason:'webhook_exception',error});
  return send(res,500,{error:'Webhook processing failed'});
 }
}
