import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlanningDemo} from '../../../src/integrations/atoom/planningDemo.js';
import {plannedHoursInput,reviewPlanningDecision,reconcilePlanningReviews} from '../../../src/integrations/atoom/planningReview.js';
const fixture=()=>makePlanningDemo('2026-12-07');
test('single day planned time is a suggestion, multiple days are blank',()=>{
 const d=fixture();assert.equal(d.suggestions.length,7);
 assert.equal(plannedHoursInput(d.suggestions.find(s=>s.eventId==='1')),'4:00');
 assert.ok(d.suggestions.filter(s=>s.eventId==='3').every(s=>plannedHoursInput(s)===''));
});
test('explicit confirmation creates only an isolated draft with actual hours',()=>{
 const d=fixture(),s=d.suggestions[0];
 const r=reviewPlanningDecision({context:d.context,suggestion:s,decision:'confirm',hours:'3,75',acknowledgeRepeat:true});
 assert.equal(r.minutes,225);assert.equal(r.exportAllowed,false);assert.equal(r.state,'confirmed_simulation');
 assert.throws(()=>reviewPlanningDecision({context:d.context,suggestion:s,decision:'confirm',hours:'3,3',acknowledgeRepeat:true}),/quarter/);
 assert.throws(()=>reviewPlanningDecision({context:d.context,suggestion:s,decision:'confirm',hours:'4',previous:[r],acknowledgeRepeat:true}),/already reviewed/);
});
test('existing pointage only links or dismisses, never adds new hours',()=>{
 const d=fixture(),s=d.suggestions.find(x=>x.existingEntryIds.length);
 assert.throws(()=>reviewPlanningDecision({context:d.context,suggestion:s,decision:'confirm',hours:'4'}),/Existing time/);
 const r=reviewPlanningDecision({context:d.context,suggestion:s,decision:'link',existingEntryId:s.existingEntryIds[0]});
 assert.equal(r.minutes,0);assert.equal(r.state,'linked_simulation');
 assert.throws(()=>reviewPlanningDecision({context:d.context,suggestion:s,decision:'link',existingEntryId:'foreign'}),/not eligible/);
});
test('duplicate events need explicit review and cannot both create drafts on same day/project',()=>{
 const d=fixture(),a=d.suggestions.find(s=>s.eventId==='5'),b=d.suggestions.find(s=>s.eventId==='6');
 const opts={context:d.context,decision:'confirm',hours:'4'};
 assert.throws(()=>reviewPlanningDecision({...opts,suggestion:a}),/duplicate/);
 const r=reviewPlanningDecision({...opts,suggestion:a,acknowledgeRepeat:true});
 assert.throws(()=>reviewPlanningDecision({...opts,suggestion:b,acknowledgeRepeat:true,previous:[r]}),/already proposed/);
});
test('employee, week and future date guards reject mismatches',()=>{
 const d=fixture(),s=d.suggestions[0];
 assert.throws(()=>reviewPlanningDecision({context:{...d.context,employeeId:'other'},suggestion:s,decision:'dismiss'}),/outside/);
 assert.throws(()=>reviewPlanningDecision({context:{...d.context,today:'2026-12-06'},suggestion:s,decision:'confirm',hours:'4'}),/Future/);
 assert.throws(()=>reviewPlanningDecision({context:{...d.context,scope:{...d.context.scope,companyId:'other'}},suggestion:s,decision:'dismiss'}),/identity/);
});
test('disappearing calendar event preserves decisions; incomplete source not treated as cancellation',()=>{
 const d=fixture(),s=d.suggestions[0],r=reviewPlanningDecision({context:d.context,suggestion:s,decision:'dismiss'});
 assert.equal(reconcilePlanningReviews({context:d.context,suggestions:[],previous:[r],complete:false})[0].sourceStatus,'unknown');
 const next=reconcilePlanningReviews({context:d.context,suggestions:[],previous:[r],complete:true})[0];
 assert.equal(next.sourceStatus,'missing_review');assert.equal(next.decision,'dismiss');
});
