export const MAX_EMAIL_BYTES = 5 * 1024 * 1024;
export const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,'0')).join('');
export const sha256 = async bytes => hex(await crypto.subtle.digest('SHA-256',bytes));
export const validSender = value => typeof value === 'string' && value.length <=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\r\n]/.test(value);
export const validRecipient = value => typeof value === 'string' && /^[a-z0-9+\-]{1,64}@reception\.buildtrackapp\.ca$/.test(value);
const encoder = new TextEncoder();
const signingBytes = (ts,sender,to,digest) => encoder.encode(['buildtrack-email-v1',ts,sender,to,digest].join('\n'));
const keyFor = (secret,usage) => crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,[usage]);
export async function signEmail(secret,ts,sender,to,digest) {
  return hex(await crypto.subtle.sign('HMAC',await keyFor(secret,'sign'),signingBytes(ts,sender,to,digest)));
}
export async function verifyEmail(secret,ts,sender,to,digest,signature,now=Date.now()) {
  if(typeof secret!=='string'||secret.length<32||!/^\d{13}$/.test(ts||'')||
     Math.abs(now-Number(ts))>300000||!validSender(sender)||!validRecipient(to)||
     !/^[a-f0-9]{64}$/.test(digest||'')||!/^[a-f0-9]{64}$/.test(signature||''))return false;
  const bytes=Uint8Array.from(signature.match(/../g),s=>parseInt(s,16));
  return crypto.subtle.verify('HMAC',await keyFor(secret,'verify'),bytes,signingBytes(ts,sender,to,digest));
}
export async function readBounded(stream,max=MAX_EMAIL_BYTES) {
  if(!stream)throw new Error('missing_body');
  const reader=stream.getReader();const parts=[];let size=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>max){await reader.cancel();throw new Error('oversize');}
      parts.push(value);
    }
  }finally{reader.releaseLock();}
  if(!size)throw new Error('missing_body');
  const result=new Uint8Array(size);let offset=0;
  for(const part of parts){result.set(part,offset);offset+=part.byteLength;}
  return result;
}
export function pdfAttachment(attachment) {
  const bytes=attachment.content instanceof ArrayBuffer?new Uint8Array(attachment.content):attachment.content;
  if(!(bytes instanceof Uint8Array)||bytes.length<50||bytes.length>MAX_EMAIL_BYTES||
    String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')return null;
  const source=String(attachment.filename||'document.pdf').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').trim();
  if(!/\.pdf$/i.test(source)&&attachment.mimeType!=='application/pdf')return null;
  const name=(source.replace(/\.pdf$/i,'').slice(0,240)||'document')+'.pdf';
  return {bytes,name};
}
