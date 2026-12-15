import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveOAuthHandler} from '../../../supabase/functions/atoom-oauth-connect/handler.js';
const origin='https://app.buildtrackapp.ca',companyId='10000000-0000-0000-0000-000000000001',adminId='00000000-0000-0000-0000-000000000001';
const config={enabled:'true',url:'https://hxjkhkpgacaioghcanhp.supabase.co',region:'ca-central-1',origin,companyId,adminId};
function fixture(opts={}){
 let calls=0;
 const h=createLiveOAuthHandler({config:{...config,...opts.config},authenticate:async()=>opts.user??adminId,authorize:async()=>opts.allowed!==false,status:async()=>({state:opts.state??'disconnected'}),createEnrollment:async()=>{calls++;return {start:async()=>({authorizationUrl:'https://example.invalid/authorize',expiresAt:123}),complete:async()=>({connected:true,readOnly:true,expiresAt:456,accessToken:'must-not-leak'}),refresh:async()=>({connected:true,readOnly:true,expiresAt:789})}}});
 const request=(body,headers={})=>h(new Request('https://example.invalid',{method:'POST',headers:{origin,authorization:'Bearer fixture','content-type':'application/json',...headers},body:JSON.stringify({companyId,...body})}));
 return {request,calls:()=>calls};
}
test('feature, project, region and origin gates deny before enrollment',async()=>{
 for(const c of [{enabled:'false'},{region:'us-west-2'},{url:'https://wrong.invalid'}]){const f=fixture({config:c});assert.equal((await f.request({action:'start'})).status,503);assert.equal(f.calls(),0)}
 const f=fixture();assert.equal((await f.request({action:'start'},{origin:'https://wrong.invalid'})).status,403);assert.equal(f.calls(),0);
});
test('only designated current admin and tenant can enroll',async()=>{
 for(const opts of [{user:'someone'},{allowed:false}]){const f=fixture(opts);assert.equal((await f.request({action:'start'})).status,403);assert.equal(f.calls(),0)}
 const f=fixture();assert.equal((await f.request({action:'start',companyId:'different'})).status,400);
});
test('start and completion expose only sanitized result',async()=>{
 const f=fixture();assert.equal((await f.request({action:'start'})).status,200);
 const r=await f.request({action:'complete',callback:{state:'a'.repeat(43),code:'fixture'}});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{connected:true,readOnly:true,expiresAt:456,syncEnabled:false});
});
test('rejects callback injection, duplicate connection and generic tool requests',async()=>{
 const f=fixture({state:'connected'});assert.equal((await f.request({action:'start'})).status,409);assert.equal(f.calls(),0);
 const g=fixture();assert.equal((await g.request({action:'complete',callback:{state:'a'.repeat(43),code:'fixture',token:'bad'}})).status,400);
 assert.equal((await g.request({action:'tools/call'})).status,400);assert.equal(g.calls(),0);
});
