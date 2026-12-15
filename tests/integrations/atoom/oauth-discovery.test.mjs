import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOAuthMetadata,registrationRequest} from '../../../supabase/functions/_shared/atoomOAuth.js';
import {discoverAtoomOAuth} from '../../../supabase/functions/_shared/atoomOAuthDiscovery.js';
const resource='https://mcp13.atoom.ai/mcp',issuer='https://mcp13.atoom.ai';
const metadata=issuer+'/.well-known/oauth-protected-resource';
function fixture({url=metadata,status=401,issuerOverride=issuer}={}){
 const reads=[];
 return {reads,fetcher:async(u,o)=>{
  assert.equal(u,resource);assert.equal(o.redirect,'error');assert.equal(o.headers.authorization,undefined);
  return new Response(null,{status,headers:{'www-authenticate':'Bearer resource_metadata="'+url+'"'}});
 },readJson:async u=>{reads.push(u);return u===metadata?{resource,authorization_servers:[issuerOverride]}:{issuer,authorization_endpoint:issuer+'/oauth/authorize',token_endpoint:issuer+'/oauth/token',registration_endpoint:issuer+'/oauth/register',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256']}}}
}
test('discovers metadata without secrets and pins previously verified issuer',async()=>{
 const f=fixture();const d=await discoverAtoomOAuth(f);assert.equal(d.issuer,issuer);assert.deepEqual(f.reads.sort(),[metadata,issuer+'/.well-known/oauth-authorization-server'].sort());
});
test('rejects attacker origins, arbitrary paths, query and non-401 before fetching metadata',async()=>{
 for(const x of [{url:'https://elsewhere.invalid/.well-known/oauth-protected-resource'},{url:issuer+'/login'},{url:metadata+'?secret=1'},{status:403}]){
  const f=fixture(x);await assert.rejects(()=>discoverAtoomOAuth(f));assert.equal(f.reads.length,0)
 }
});
test('rejects issuer substitution',async()=>{
 const f=fixture({issuerOverride:'https://elsewhere.invalid/'});await assert.rejects(()=>discoverAtoomOAuth(f),/DISCOVERY_FAILED/)
});

test('live metadata has exact issuer and canonical Cloudflare callback',async()=>{
 const {resource,issuer,protectedResource,authorization}=await discoverAtoomOAuth(fixture());
 const redirectUri='https://app.buildtrackapp.ca/atoom-oauth-callback';
 const config=validateOAuthMetadata({resource,issuer,redirectUri},protectedResource,authorization);
 assert.equal(config.issuer,'https://mcp13.atoom.ai');assert.deepEqual(registrationRequest(config).body.redirect_uris,[redirectUri]);
 await assert.rejects(()=>discoverAtoomOAuth(fixture({issuerOverride:issuer+'/'})),/DISCOVERY_FAILED/);
});
