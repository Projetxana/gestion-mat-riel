import test from 'node:test';
import assert from 'node:assert/strict';
import {transmissionKey,simulateTransition} from '../../../src/integrations/atoom/outbox.js';
const scope={companyId:'tenant-a',instanceKey:'fixture',externalCompanyId:1,environment:'simulation'};
test('stable transmission identity isolated by instance, tenant, environment and revision',()=>{
 const k=transmissionKey(scope,1);
 assert.equal(k,transmissionKey(scope,'1'));
 for(const s of [{...scope,environment:'test'},{...scope,companyId:'tenant-b'},{...scope,instanceKey:'b'},{...scope,externalCompanyId:2}])assert.notEqual(k,transmissionKey(s,1));
 assert.notEqual(k,transmissionKey(scope,1,2));
});
test('unknown result cannot be retried until verified absence',()=>{
 const pending=simulateTransition({state:'sending'},'unknown_result');
 assert.throws(()=>simulateTransition(pending,'review_retry'));
 assert.throws(()=>simulateTransition(pending,'verified_absent'));
 const failed=simulateTransition(pending,'verified_absent',{verifiedAbsent:true});
 assert.equal(simulateTransition(failed,'review_retry').state,'ready');
});
test('remote confirmation required and correction never resends original',()=>{
 assert.throws(()=>simulateTransition({state:'blocked'},'prepare'));
 assert.throws(()=>simulateTransition({state:'sending'},'acknowledge'));
 const confirmed=simulateTransition({state:'sending'},'acknowledge',{remoteId:123});
 assert.equal(confirmed.remoteId,123);
 assert.throws(()=>simulateTransition(confirmed,'claim'));
 assert.equal(simulateTransition(confirmed,'correction_needed').state,'correction_required');
});
