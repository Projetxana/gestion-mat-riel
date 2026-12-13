import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectApprovedSession} from '../../../src/integrations/atoom/approvalSource.js';
const scope={companyId:'a',instanceKey:'demo',externalCompanyId:1,environment:'simulation'};
const session={id:1,company_id:'a',user_id:'u',site_id:2,section_id:3,approved:true,punch_start_at:'2026-12-11T13:00:00Z',punch_end_at:'2026-12-11T21:00:00Z',corrected_end_at:'2026-12-11T20:45:30Z',manual_entry:true};
const event={scope,eventKind:'approved',sessionId:1,userId:'u',siteId:2,taskId:3,start:session.punch_start_at,end:session.corrected_end_at};
const args={scope,session,event,cutoverDate:'2026-12-10'};
test('uses effective approved duration and preserves exact elapsed seconds',()=>{
 const r=inspectApprovedSession(args);assert.equal(r.state,'blocked');assert.equal(r.candidate.displayMinutes,466);assert.equal(r.candidate.elapsedSeconds,27930);assert.equal(r.candidate.manualEntry,true);
});
test('corrections, deletion, revoked approvals and changed assignments require review',()=>{
 for(const changes of [{session:null},{session:{...session,approved:false}},{session:{...session,site_id:99}},{event:{...event,eventKind:'corrected'}},{event:{...event,eventKind:'approval_reset'}}])assert.equal(inspectApprovedSession({...args,...changes}).state,'review_required');
});
test('cutoff, overnight and different environments are guarded',()=>{
 assert.equal(inspectApprovedSession({...args,cutoverDate:'2026-12-12'}).state,'excluded');
 const s={...session,punch_start_at:'2026-12-11T23:00:00Z',corrected_end_at:'2026-12-12T06:00:00Z'};
 assert.equal(inspectApprovedSession({...args,session:s,event:{...event,start:s.punch_start_at,end:s.corrected_end_at}}).reason,'cross_midnight');
 assert.throws(()=>inspectApprovedSession({...args,scope:{...scope,environment:'production'}}));
});
