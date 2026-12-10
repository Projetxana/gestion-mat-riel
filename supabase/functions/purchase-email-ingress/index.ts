import { createClient } from 'npm:@supabase/supabase-js@2.90.0';
import PostalMime from 'npm:postal-mime@4.2.1';
import { MAX_EMAIL_BYTES, readBounded, sha256, verifyEmail, pdfAttachment, validSender, validRecipient } from '../_shared/purchaseEmailProtocol.js';

const reply=(status:number,body:Record<string,unknown>)=>{
  if(status>=400)console.warn('BT_EMAIL_INGRESS_REJECTED',JSON.stringify({status,reason:body.error}));
  return Response.json(body,{status});
};
const authReject=(reason:string)=>{
  // Only a fixed diagnostic category; never log keys, signatures, digests, addresses or MIME.
  console.warn('BT_EMAIL_AUTH_REJECTED',reason);
  return reply(401,{error:'unauthorized'});
};
Deno.serve(async request=>{
  if(request.method!=='POST')return reply(405,{error:'method'});
  const secret=Deno.env.get('BUILDTRACK_EMAIL_INGRESS_SECRET')||'';
  const pilotSender=Deno.env.get('BUILDTRACK_EMAIL_PILOT_SENDER')?.toLowerCase();
  if(!pilotSender||secret.length<32)return reply(503,{error:'disabled'});
  const sender=request.headers.get('x-bt-sender')||'';
  const recipient=request.headers.get('x-bt-recipient')||'';
  const ts=request.headers.get('x-bt-timestamp')||'';
  const sig=request.headers.get('x-bt-signature')||'';
  if(!sender||!recipient||!ts||!sig)return authReject('missing_header');
  if(!validSender(sender))return authReject('sender_format');
  if(sender!==pilotSender)return authReject('sender_mismatch');
  if(!validRecipient(recipient))return authReject('recipient_format');
  if(!/^\d{13}$/.test(ts))return authReject('timestamp_format');
  if(Math.abs(Date.now()-Number(ts))>300000)return authReject('timestamp_window');
  if(!/^[a-f0-9]{64}$/.test(sig))return authReject('signature_format');
  if(Number(request.headers.get('content-length'))>MAX_EMAIL_BYTES)return reply(413,{error:'oversize'});
  let raw;
  try{raw=await readBounded(request.body);}catch{return reply(413,{error:'invalid_body'});}
  const digest=await sha256(raw);
  if(!await verifyEmail(secret,ts,sender,recipient,digest,sig))return authReject('hmac_mismatch');
  try{
    const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
    const {data:route,error:routeError}=await db.from('bt_purchase_email_routes')
      .select('address,company_id,site_id').eq('address',recipient).eq('enabled',true).maybeSingle();
    if(routeError)return reply(503,{error:'route_lookup'});
    if(!route)return reply(403,{error:'unknown_recipient'});
    if(route.site_id!==null){
      const {data:site,error}=await db.from('sites').select('id').eq('id',route.site_id).eq('company_id',route.company_id).eq('status','active').maybeSingle();
      if(error)return reply(503,{error:'site_lookup'});
      if(!site)return reply(403,{error:'inactive_site'});
    }
    const {data:existing,error:lookupError}=await db.from('bt_purchase_email_messages').select('id,company_id')
      .eq('recipient',recipient).eq('raw_sha256',digest).maybeSingle();
    if(lookupError)return reply(503,{error:'inbox_lookup'});
    if(existing)return existing.company_id===route.company_id?reply(200,{status:'duplicate'}):reply(409,{error:'route_conflict'});
    const email=await PostalMime.parse(raw,{maxNestingDepth:20,maxHeadersSize:131072,maxPartCount:100,maxRfc822NestingDepth:3});
    const attachments=[];
    const routeDigest=await sha256(new TextEncoder().encode(recipient));
    const seen=new Set<string>();
    for(const attachment of email.attachments||[]){
      const pdf=pdfAttachment(attachment);
      if(!pdf)continue;
      const hash=await sha256(pdf.bytes);
      if(seen.has(hash))continue;
      if(attachments.length>=10)return reply(422,{error:'too_many_pdfs'});
      seen.add(hash);
      attachments.push({name:pdf.name,sha256:hash,size:pdf.bytes.byteLength,path:[route.company_id,routeDigest,digest,hash+'.pdf'].join('/'),bytes:pdf.bytes});
    }
    // Immutable content-addressed storage. Retrying a partial message is safe.
    const bucket=db.storage.from('bt-purchase-email-pdfs');
    for(const item of attachments){
      const {error}=await bucket.upload(item.path,item.bytes,{contentType:'application/pdf',upsert:false});
      if(error){
        if(String((error as any).statusCode||(error as any).status)!=='409' && !/already exists/i.test(error.message))return reply(503,{error:'storage'});
        const {data:original,error:readError}=await bucket.download(item.path);
        if(readError||!original||await sha256(await original.arrayBuffer())!==item.sha256)return reply(503,{error:'storage_integrity'});
      }
    }
    const {error}=await db.from('bt_purchase_email_messages').insert({
      company_id:route.company_id,recipient,site_hint:route.site_id,sender,
      subject:String(email.subject||'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,250),raw_sha256:digest,raw_size:raw.byteLength,
      attachments:attachments.map(({bytes,...meta})=>meta),status:attachments.length?'review':'no_pdf'
    });
    if(error?.code==='23505')return reply(200,{status:'duplicate'});
    if(error)return reply(503,{error:'inbox_write'});
    return reply(201,{status:'received',pdfs:attachments.length});
  }catch{return reply(422,{error:'processing_failed'});}
});
