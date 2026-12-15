// Server-side authenticated encryption; no plaintext token or verifier in DB.
// The encryption key is a 32-byte random secret held outside the database.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const fail=()=>{throw Error('OAUTH_ENVELOPE_INVALID')};
function b64(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function un64(s){
 if(typeof s!=='string'||!s.length||s.length>65536||!/^[A-Za-z0-9_-]+$/.test(s))fail();
 const bytes=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));
 if(b64(bytes)!==s)fail();return bytes;
}
function aad(context){
 const {purpose,tenantId,adminId,recordId,issuer,resource}=context??{};
 const values=[purpose,tenantId,adminId,recordId,issuer,resource];
 if(!['transaction','token'].includes(purpose)||values.some(x=>typeof x!=='string'||!x.length||x.length>1024))fail();
 return enc.encode(JSON.stringify(['buildtrack-atoom-oauth-v1',...values]));
}
export function createOAuthCipher(keyHex,cryptoApi=globalThis.crypto){
 if(typeof keyHex!=='string'||!/^[a-f0-9]{64}$/.test(keyHex)||!cryptoApi?.subtle)fail();
 const bytes=Uint8Array.from(keyHex.match(/../g),x=>parseInt(x,16));
 const key=cryptoApi.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);bytes.fill(0);
 return Object.freeze({
  async seal(value,context){
   const raw=enc.encode(JSON.stringify(value));if(raw.length>32768)fail();
   const iv=cryptoApi.getRandomValues(new Uint8Array(12));
   const ciphertext=await cryptoApi.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(context),tagLength:128},await key,raw);
   return {v:1,iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))};
  },
  async open(envelope,context){
   try{
    if(envelope?.v!==1)fail();const iv=un64(envelope.iv);if(iv.length!==12)fail();
    const raw=await cryptoApi.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(context),tagLength:128},await key,un64(envelope.ciphertext));
    if(raw.byteLength>32768)fail();return JSON.parse(dec.decode(raw));
   }catch{fail()}
  },
  async hashState(state){
   if(typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state))fail();
   return b64(new Uint8Array(await cryptoApi.subtle.digest('SHA-256',enc.encode(state))));
  }
 });
}
