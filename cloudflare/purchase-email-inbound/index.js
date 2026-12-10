// Paste into the existing Worker only after the database and Edge Function are validated.
// EMAIL_BUCKET = existing PRIVATE R2 bucket. No Supabase service key in this Worker.
import { MAX_EMAIL_BYTES,readBounded,sha256,signEmail,validRecipient } from '../../supabase/functions/_shared/purchaseEmailProtocol.js';

export default {
 async fetch(){return new Response('BuildTrack Email Gateway',{status:200});},
 async email(message,env){
  const sender=message.from.toLowerCase(),recipient=message.to.toLowerCase();
  if(env.BUILDTRACK_EMAIL_ENABLED!=='true'||!env.BUILDTRACK_EMAIL_INGRESS_SECRET||
     sender!==env.BUILDTRACK_EMAIL_PILOT_SENDER?.toLowerCase()||!validRecipient(recipient)||
     message.rawSize>MAX_EMAIL_BYTES||!env.EMAIL_BUCKET){
    message.setReject('BuildTrack pilot unavailable');return;
  }
  const endpoint=new URL(env.BUILDTRACK_EMAIL_ENDPOINT);
  if(endpoint.protocol!=='https:'||!endpoint.hostname.endsWith('.supabase.co')||
     endpoint.pathname!=='/functions/v1/purchase-email-ingress'||endpoint.search||endpoint.hash)
    throw new Error('Invalid ingress endpoint');
  const raw=await readBounded(message.raw),digest=await sha256(raw);
  const routeHash=await sha256(new TextEncoder().encode(recipient));
  const path='pilot/'+routeHash+'/'+digest+'.eml';
  await env.EMAIL_BUCKET.put(path,raw,{httpMetadata:{contentType:'message/rfc822'},customMetadata:{recipient,receivedAt:new Date().toISOString()}});
  const ts=String(Date.now());
  const signature=await signEmail(env.BUILDTRACK_EMAIL_INGRESS_SECRET,ts,sender,recipient,digest);
  const response=await fetch(endpoint,{method:'POST',redirect: 'manual',headers:{
    'content-type':'message/rfc822','x-bt-sender':sender,'x-bt-recipient':recipient,'x-bt-timestamp':ts,'x-bt-signature':signature
  },body:raw,signal:AbortSignal.timeout(20000)});
  if(!response.ok){
    // Keep the original in R2 for operator replay; never silently accept a failed import.
    console.error('BUILDTRACK_INGRESS_FAILED',response.status);
    message.setReject('BuildTrack pilot processing failed; contact administrator');
  }
 }
};
