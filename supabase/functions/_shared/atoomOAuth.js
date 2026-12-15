// Server-only OAuth contract for the independently reviewed MCP resource.
// No network, credential storage or browser endpoint in this module.
// The caller must implement bounded HTTPS requests, no redirects, and a
// single-use state ledger bound to the authorized admin and tenant.
const fail=code=>{throw new Error(code)};
function https(value){
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||u.port)fail('OAUTH_URL_INVALID');
  return u;
 }catch{fail('OAUTH_URL_INVALID')}
}
const str=(value,limit=8192)=>typeof value==='string'&&value.length>0&&value.length<=limit&&!/[\x00-\x20\x7f]/.test(value);
const opaque=value=>str(value,512);
const pkce=value=>typeof value==='string'&&/^[A-Za-z0-9._~-]{43,128}$/.test(value);
const includes=(a,v)=>Array.isArray(a)&&a.includes(v);
export function validateOAuthMetadata({resource,issuer,redirectUri},protectedResource,authorization){
 const r=https(resource),i=https(issuer),callback=https(redirectUri);
 if(protectedResource?.resource!==resource||!Array.isArray(protectedResource.authorization_servers)||protectedResource.authorization_servers.length!==1||protectedResource.authorization_servers[0]!==issuer||authorization?.issuer!==issuer)fail('OAUTH_ISSUER_MISMATCH');
 if(!includes(authorization.grant_types_supported,'authorization_code')||!includes(authorization.grant_types_supported,'refresh_token')||!includes(authorization.code_challenge_methods_supported,'S256')||!includes(authorization.token_endpoint_auth_methods_supported,'none')||!includes(authorization.response_types_supported,'code'))fail('OAUTH_CAPABILITIES_MISSING');
 const checked={};
 for(const name of ['authorization_endpoint','token_endpoint','registration_endpoint']){
  const u=https(authorization[name]);
  if(u.origin!==i.origin)fail('OAUTH_ENDPOINT_NOT_APPROVED');
  checked[name]=u.href;
 }
 // Explicit fixed HTTPS callback; no dynamic browser-provided destination.
 return Object.freeze({resource:r.href,issuer,redirectUri:callback.href,authorizationEndpoint:checked.authorization_endpoint,tokenEndpoint:checked.token_endpoint,registrationEndpoint:checked.registration_endpoint});
}
export function registrationRequest(config){
 return {url:config.registrationEndpoint,body:{client_name:'BuildTrack',application_type:'web',redirect_uris:[config.redirectUri],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'}};
}
export function validateRegistration(config,response){
 if(!opaque(response?.client_id)||response.token_endpoint_auth_method!=='none'||response.client_secret||!Array.isArray(response.redirect_uris)||response.redirect_uris.length!==1||response.redirect_uris[0]!==config.redirectUri||!includes(response.grant_types,'authorization_code')||!includes(response.grant_types,'refresh_token')||!includes(response.response_types,'code'))fail('OAUTH_REGISTRATION_MISMATCH');
 return Object.freeze({clientId:response.client_id,issuer:config.issuer,resource:config.resource,redirectUri:config.redirectUri});
}
function bound(config,client){
 if(client?.issuer!==config.issuer||client.resource!==config.resource||client.redirectUri!==config.redirectUri||!opaque(client.clientId))fail('OAUTH_CLIENT_SCOPE_MISMATCH');
}
function base64url(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
export async function authorizationRequest(config,client,{adminId,tenantId,now=Date.now(),cryptoApi=globalThis.crypto}={}){
 bound(config,client);
 if(!opaque(adminId)||!opaque(tenantId)||!Number.isSafeInteger(now)||!cryptoApi?.subtle||typeof cryptoApi.getRandomValues!=='function')fail('OAUTH_CONTEXT_REQUIRED');
 const random=()=>base64url(cryptoApi.getRandomValues(new Uint8Array(32)));
 const state=random(),verifier=random();
 const challenge=base64url(new Uint8Array(await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
 const url=new URL(config.authorizationEndpoint);
 url.search=new URLSearchParams({response_type:'code',client_id:client.clientId,redirect_uri:config.redirectUri,resource:config.resource,state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
 return {url:url.href,transaction:{state,verifier,adminId,tenantId,clientId:client.clientId,issuer:config.issuer,resource:config.resource,redirectUri:config.redirectUri,expiresAt:now+600000}};
}
// Must be called AFTER atomically consuming the stored state; the caller
// must check the same authenticated initiating admin and tenant.
export function codeExchangeRequest(config,client,consumed,callback,{adminId,tenantId,now=Date.now()}={}){
 bound(config,client);
 if(!consumed||consumed.adminId!==adminId||consumed.tenantId!==tenantId||consumed.issuer!==config.issuer||consumed.resource!==config.resource||consumed.redirectUri!==config.redirectUri||consumed.clientId!==client.clientId||!Number.isSafeInteger(now)||!Number.isSafeInteger(consumed.expiresAt)||now>=consumed.expiresAt||!pkce(consumed.verifier)||!opaque(consumed.state))fail('OAUTH_TRANSACTION_INVALID');
 if(callback?.error||callback?.state!==consumed.state||!str(callback.code)||callback.iss!==undefined&&callback.iss!==config.issuer)fail('OAUTH_CALLBACK_INVALID');
 return {url:config.tokenEndpoint,body:new URLSearchParams({grant_type:'authorization_code',client_id:client.clientId,code:callback.code,redirect_uri:config.redirectUri,code_verifier:consumed.verifier,resource:config.resource}).toString()};
}
export function refreshRequest(config,client,token){
 bound(config,client);
 if(token?.issuer!==config.issuer||token.resource!==config.resource||token.clientId!==client.clientId||!str(token.refreshToken))fail('OAUTH_REFRESH_INVALID');
 return {url:config.tokenEndpoint,body:new URLSearchParams({grant_type:'refresh_token',client_id:client.clientId,refresh_token:token.refreshToken,resource:config.resource}).toString()};
}
// Tokens must never be sent to the browser or written to logs. Store encrypted
// server-side, with atomic refresh rotation and tenant-level authorization.
export function validateToken(config,client,response,{previous=null,now=Date.now()}={}){
 bound(config,client);
 if(!str(response?.access_token)||typeof response.token_type!=='string'||response.token_type.toLowerCase()!=='bearer'||!Number.isSafeInteger(response.expires_in)||response.expires_in<=0||!Number.isSafeInteger(now)||!Number.isSafeInteger(now+response.expires_in*1000))fail('OAUTH_TOKEN_INVALID');
 if(previous&&(previous.issuer!==config.issuer||previous.resource!==config.resource||previous.clientId!==client.clientId))fail('OAUTH_TOKEN_SCOPE_MISMATCH');
 const refreshToken=response.refresh_token??previous?.refreshToken;
 if(!str(refreshToken))fail('OAUTH_REFRESH_NOT_ISSUED');
 return {issuer:config.issuer,resource:config.resource,clientId:client.clientId,accessToken:response.access_token,refreshToken,expiresAt:now+response.expires_in*1000};
}
