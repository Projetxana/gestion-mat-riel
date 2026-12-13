import test from 'node:test';
import assert from 'node:assert/strict';
import {canReadPreproduction,normalizeStatusResponse,statusKeys} from '../../../src/integrations/atoom/preproduction.js';
const company='10000000-0000-0000-0000-000000000001',ref='abcdefghijklmnopqrst';
const cfg={enabled:'true',url:'https://'+ref+'.supabase.co',ref,companyId:company,fixtureCompanyId:company,origin:'https://preview.example.org',previewOrigin:'https://preview.example.org'};
test('preproduction panel only permitted on matching isolated URL, tenant and preview origin',()=>{
 assert.equal(canReadPreproduction(cfg),true);
 for(const o of [{enabled:'false'},{ref:'hxjkhkpgacaioghcanhp',url:'https://hxjkhkpgacaioghcanhp.supabase.co'},{url:cfg.url+'/other'},{companyId:'20000000-0000-0000-0000-000000000001'},{origin:'https://app.buildtrackapp.ca',previewOrigin:'https://app.buildtrackapp.ca'},{origin:'https://other.example.org'}])assert.equal(canReadPreproduction({...cfg,...o}),false);
});
test('real count response must explicitly be blocked simulation with complete valid counts',()=>{
 const valid={mode:'simulation',outboundEnabled:false,counts:Object.fromEntries(statusKeys.map((k,i)=>[k,i]))};
 assert.deepEqual(normalizeStatusResponse(valid),valid.counts);
 for(const o of [{mode:'production'},{outboundEnabled:true},{counts:{}},{counts:{...valid.counts,runs:-1}},{counts:{...valid.counts,runs:'3'}}])assert.throws(()=>normalizeStatusResponse({...valid,...o}));
});
