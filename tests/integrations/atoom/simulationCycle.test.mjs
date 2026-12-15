import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCycleFixture,runCycleDemo} from '../../../src/integrations/atoom/cycleDemo.js';
import {simulateCycle} from '../../../src/integrations/atoom/simulationCycle.js';
test('full cycle creates and links once, preserves local history and prepares a blocked hours preview',async()=>{
 const {initial,followup}=await runCycleDemo();
 assert.equal(initial.summary.created,1);assert.equal(initial.summary.linked,2);
 assert.equal(initial.state.sites.find(s=>s.id===101).budget,5000);
 assert.ok(initial.state.sites.some(s=>s.id===199));
 assert.equal(initial.summary.blockedHours,1);assert.equal(initial.summary.reviewHours,2);assert.equal(initial.summary.excludedHours,1);
 assert.equal(initial.hours.find(s=>s.sessionId==='61').remotePreview.unit_amount,8);
 assert.equal(initial.hours.find(s=>s.sessionId==='61').state,'blocked');
 assert.equal(initial.summary.calendarSuggestions,3);
 assert.ok(initial.calendar.some(s=>s.existingEntryIds.includes('62')));
 assert.equal(followup.summary.created,0);assert.equal(followup.summary.updated,3);
 assert.equal(followup.state.metadata.find(m=>m.siteId===112).availability,'hidden');
 assert.equal(followup.state.metadata.find(m=>m.siteId===103).availability,'hidden');
 assert.ok(followup.conflicts.some(c=>c.externalId===15&&c.kind==='project'));
 assert.deepEqual(followup.scheduled.map(s=>s.slot),['afternoon']);
});
test('a failed later provider read does not mutate original state or return partially applied result',async()=>{
 const fixture=makeCycleFixture(),before=structuredClone(fixture.state),original=fixture.provider;
 fixture.provider={searchRead:args=>{if(args.model==='hr.employee')throw Error('Fixture interrupted');return original.searchRead(args);}};
 await assert.rejects(simulateCycle(fixture),/interrupted/);assert.deepEqual(fixture.state,before);
});
test('real environment rejected before reads, initial choice collisions fail closed',async()=>{
 const fixture=makeCycleFixture();let reads=0;
 await assert.rejects(simulateCycle({...fixture,scope:{...fixture.scope,environment:'production'},provider:{searchRead(){reads++;}}}),/Simulation only/);assert.equal(reads,0);
 await assert.rejects(simulateCycle({...fixture,projectChoices:{11:'101',13:'101'}}),/already mapped/);
});
test('mapping missing or non-minute duration leaves hours in review, never creates a payload',async()=>{
 const f=makeCycleFixture();
 const missing=await simulateCycle({...f,taskLinks:[]});
 assert.equal(missing.hours.find(s=>s.sessionId==='61').reason,'mapping_missing_or_inactive');
 assert.equal(missing.summary.blockedHours,0);
 const changed={...f.sessions[0],punch_end_at:'2026-12-11T21:00:30Z'};
 const rounded=await simulateCycle({...f,sessions:[changed,...f.sessions.slice(1)],approvalEvents:[{...f.approvalEvents[0],end:changed.punch_end_at},...f.approvalEvents.slice(1)]});
 assert.equal(rounded.hours.find(s=>s.sessionId==='61').reason,'rounding_unverified');
 assert.equal(Object.hasOwn(rounded.hours.find(s=>s.sessionId==='61'),'remotePreview'),false);
});
