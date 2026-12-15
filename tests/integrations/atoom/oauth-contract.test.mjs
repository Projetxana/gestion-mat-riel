import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {validateOAuthMetadata,registrationRequest,validateRegistration,authorizationRequest,codeExchangeRequest,refreshRequest,validateToken} from '../../../supabase/functions/_shared/atoomOAuth.js';
const cfg={resource:'https://mcp.example.invalid/mcp',issuer:'https://mcp.example.invalid/',redirectUri:'https://app.example.invalid/oauth/callback'};
const prm={resource:cfg.resource,authorization_servers:[cfg.issuer]};
const am={issuer:cfg.issuer,authorization_endpoint:cfg.issuer+'authorize',token_endpoint:cfg.issuer+'token',registration_endpoint:cfg.issuer+'register',grant_types_supported:['authorization_code','refresh_token'],response_types_supported:['code'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none']};
const config=validateOAuthMetadata(cfg,prm,am);
const client=validateRegistration(config,{client_id:'fixture-client',token_endpoint_auth_method:'none',redirect_uris:[cfg.redirectUri],grant_types:['authorization_code','refresh_token'],response_types:['code']});
const ctx={adminId:'fixture-admin',tenantId:'fixture-tenant',now:1000,cryptoApi:webcrypto};
test('metadata pins issuer and endpoint origin',()=>{
 for(const bad of [{token_endpoint:'https://elsewhere.invalid/token'},{issuer:'https://elsewhere.invalid/'},{code_challenge_methods_supported:['plain']}]){
  assert.throws(()=>validateOAuthMetadata(cfg,prm,{...am,...bad}),/OAUTH_/);
 }
 assert.throws(()=>validateOAuthMetadata(cfg,{...prm,resource:'https://elsewhere.invalid/'},am),/MISMATCH/);
 assert.deepEqual(registrationRequest(config).body.redirect_uris,[cfg.redirectUri]);
});
test('client registration cannot substitute redirect or confidential authentication',()=>{
 const valid={client_id:'id',token_endpoint_auth_method:'none',redirect_uris:[cfg.redirectUri],grant_types:['authorization_code','refresh_token'],response_types:['code']};
 for(const bad of [{redirect_uris:['https://elsewhere.invalid/']},{token_endpoint_auth_method:'client_secret_basic'},{client_secret:'unexpected'}])assert.throws(()=>validateRegistration(config,{...valid,...bad}),/MISMATCH/);
});
test('authorization has S256 PKCE, resource and state; verifier stays server-side',async()=>{
 const a=await authorizationRequest(config,client,ctx),b=await authorizationRequest(config,client,ctx);
 const u=new URL(a.url);assert.equal(u.searchParams.get('resource'),cfg.resource);assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('state'),a.transaction.state);assert.equal(u.searchParams.get('code_verifier'),null);assert.notEqual(a.transaction.state,b.transaction.state);
 const challenge=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(a.transaction.verifier))).toString('base64url');
 assert.equal(u.searchParams.get('code_challenge'),challenge);
});
test('callback exchange enforces admin, tenant, state, issuer and expiration',async()=>{
 const {transaction}=await authorizationRequest(config,client,ctx);
 const callback={state:transaction.state,code:'fixture-code',iss:cfg.issuer};
 const exchange=codeExchangeRequest(config,client,transaction,callback,ctx);assert.equal(new URLSearchParams(exchange.body).get('code_verifier'),transaction.verifier);
 for(const bad of [{state:'other'},{iss:'https://wrong.invalid/'},{error:'access_denied'}])assert.throws(()=>codeExchangeRequest(config,client,transaction,{...callback,...bad},ctx),/OAUTH_/);
 for(const bad of [{tenantId:'other'},{adminId:'other'},{now:601000}])assert.throws(()=>codeExchangeRequest(config,client,transaction,callback,{...ctx,...bad}),/OAUTH_/);
});
test('refresh rotation preserves binding and refuses missing refresh token',()=>{
 const response={access_token:'fixture-access',refresh_token:'fixture-refresh',token_type:'Bearer',expires_in:3600};
 const old=validateToken(config,client,response,{now:1000});
 const form=new URLSearchParams(refreshRequest(config,client,old).body);assert.equal(form.get('refresh_token'),'fixture-refresh');assert.equal(form.get('resource'),cfg.resource);
 const next=validateToken(config,client,{...response,refresh_token:'rotated'},{previous:old,now:2000});assert.equal(next.refreshToken,'rotated');
 assert.throws(()=>refreshRequest(config,client,{...old,issuer:'https://elsewhere.invalid/'}),/OAUTH_/);
 assert.throws(()=>validateToken(config,client,{...response,refresh_token:undefined}),/NOT_ISSUED/);
});
