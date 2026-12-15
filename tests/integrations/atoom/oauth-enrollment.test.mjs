import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createOAuthCipher} from '../../../supabase/functions/_shared/atoomOAuthCipher.js';
import {createOAuthEnrollment} from '../../../supabase/functions/_shared/atoomOAuthEnrollment.js';
const cfg={issuer:'https://mcp.example.invalid/',resource:'https://mcp.example.invalid/mcp',redirectUri:'https://app.example.invalid/callback',authorizationEndpoint:'https://mcp.example.invalid/authorize',tokenEndpoint:'https://mcp.example.invalid/token',registrationEndpoint:'https://mcp.example.invalid/register'};
const scope={tenantId:'company-a',adminId:'admin-a'};
const ctx={...scope,purpose:'token',recordId:'record-a',issuer:cfg.issuer,resource:cfg.resource};
const cipher=createOAuthCipher('12'.repeat(32),webcrypto);
test('encrypted envelopes bind tenant, admin, record and purpose; tampering fails',async()=>{
 const value={accessToken:'sensitive-fixture',refreshToken:'refresh-fixture'};
 const a=await cipher.seal(value,ctx),b=await cipher.seal(value,ctx);
 assert.notEqual(a.iv,b.iv);assert.ok(!JSON.stringify(a).includes('sensitive-fixture'));
 assert.deepEqual(await cipher.open(a,ctx),value);
 for(const bad of [{tenantId:'b'},{adminId:'b'},{recordId:'b'},{purpose:'transaction'}])await assert.rejects(()=>cipher.open(a,{...ctx,...bad}),/INVALID/);
 await assert.rejects(()=>cipher.open({...a,ciphertext:(a.ciphertext[0]==='A'?'B':'A')+a.ciphertext.slice(1)},ctx),/INVALID/);
});
function fixture({proof={readOnly:true,companyVerified:true,environment:'production'},tokenFailure=false}={}){
 let client,token,uncertain=false,refreshing=false,exchanges=0;
 const records=new Map();
 const store={
  async getOrRegisterClient(s,register){return client??(client=await register())},
  async getClient(){return client},
  async insertTransaction(s,r){records.set(r.id,r)},
  async consumeTransaction(s,id,now){const r=records.get(id);if(r&&r.expiresAt>now){records.delete(id);return r}return null},
  async saveInitialToken(s,t){if(token)throw Error('existing');token=t},
  async claimRefresh(){if(!token||uncertain||refreshing)return null;refreshing=true;return token},
  async commitRefresh(s,lease,next){token={id:lease.id,...next};refreshing=false},
  async markRefreshUncertain(){uncertain=true;refreshing=false}
 };
 const handler=createOAuthEnrollment({config:cfg,store,cipher,cryptoApi:webcrypto,clock:()=>1000,authorize:async s=>s.tenantId===scope.tenantId&&s.adminId===scope.adminId,attest:async()=>proof,http:async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  if(url===cfg.registrationEndpoint)return {client_id:'fixture-client',token_endpoint_auth_method:'none',redirect_uris:[cfg.redirectUri],grant_types:['authorization_code','refresh_token'],response_types:['code']};
  assert.equal(url,cfg.tokenEndpoint);exchanges++;
  const form=new URLSearchParams(opts.body);
  if(form.get('grant_type')==='refresh_token'&&tokenFailure)throw Error('sensitive upstream');
  return {access_token:'sensitive-fixture',refresh_token:form.get('grant_type')==='refresh_token'?'rotated':'refresh-fixture',token_type:'Bearer',expires_in:3600};
 }});
 return {handler,records,getToken:()=>token,exchanges:()=>exchanges,uncertain:()=>uncertain};
}
async function begin(f){
 const started=await f.handler.start(scope);return {state:new URL(started.authorizationUrl).searchParams.get('state'),code:'fixture-code'};
}
test('complete stores ciphertext only after attestation; state is single use',async()=>{
 const f=fixture(),cb=await begin(f);
 const responses=await Promise.allSettled([f.handler.complete(scope,cb),f.handler.complete(scope,cb)]);
 assert.equal(responses.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.exchanges(),1);
 assert.ok(f.getToken());assert.ok(!JSON.stringify(f.getToken()).includes('sensitive-fixture'));
 assert.equal(responses.find(r=>r.status==='fulfilled').value.syncEnabled,false);
});
test('unauthorized admin and incorrect permissions never activate connection',async()=>{
 const f=fixture({proof:{readOnly:false,companyVerified:true,environment:'production'}});
 await assert.rejects(()=>f.handler.start({...scope,adminId:'other'}),/ADMIN/);
 const cb=await begin(f);await assert.rejects(()=>f.handler.complete(scope,cb),/ATTESTATION/);assert.equal(f.getToken(),undefined);
});
test('refresh serializes and rotates encrypted token',async()=>{
 const f=fixture();await f.handler.complete(scope,await begin(f));
 const results=await Promise.allSettled([f.handler.refresh(scope),f.handler.refresh(scope)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const r=f.getToken(),value=await cipher.open(r.sealed,{...ctx,recordId:r.id});assert.equal(value.refreshToken,'rotated');assert.equal(f.exchanges(),2);
});
test('uncertain refresh requires reauthorization; no blind retry',async()=>{
 const f=fixture({tokenFailure:true});await f.handler.complete(scope,await begin(f));
 await assert.rejects(()=>f.handler.refresh(scope),/REAUTHORIZATION_REQUIRED/);assert.equal(f.uncertain(),true);
 await assert.rejects(()=>f.handler.refresh(scope),/UNAVAILABLE/);assert.equal(f.exchanges(),2);
});
