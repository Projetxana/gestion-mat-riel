import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectApprovalBatch} from '../../../src/integrations/atoom/approvalBatch.js';
const scope={companyId:'a',instanceKey:'demo',externalCompanyId:1,environment:'simulation'};
const session={id:1,company_id:'a',user_id:'u',site_id:2,section_id:3,approved:true,punch_start_at:'2026-12-11T13:00:00Z',punch_end_at:'2026-12-11T21:00:00Z'};
const event={scope,eventKind:'approved',sessionId:1,userId:'u',siteId:2,taskId:3,start:session.punch_start_at,end:session.punch_end_at,auditId:'9007199254740993'};
const args={scope,events:[event],sessions:[session],cutoverDate:'2026-12-10'};
test('latest correction wins independently of input order and safe bigint ID ordering',()=>{
 const correction={...event,auditId:'9007199254740994',eventKind:'corrected'};
 const result=inspectApprovalBatch({...args,events:[correction,event]});
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].auditId,correction.auditId);assert.equal(result.summary.review,1);
});
test('new reapproval yields a blocked candidate, deleted session stays in review',()=>{
 const result=inspectApprovalBatch(args);assert.equal(result.summary.blocked,1);assert.equal(result.rows[0].candidate.displayMinutes,480);
 assert.equal(inspectApprovalBatch({...args,sessions:[]}).summary.review,1);
});
test('duplicate or cross-tenant records and unsafe numeric audit IDs rejected',()=>{
 assert.throws(()=>inspectApprovalBatch({...args,events:[event,event]}));
 assert.throws(()=>inspectApprovalBatch({...args,sessions:[{...session,company_id:'b'}]}));
 assert.throws(()=>inspectApprovalBatch({...args,events:[{...event,auditId:9007199254740992}]}));
});
