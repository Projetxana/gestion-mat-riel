import test from 'node:test';
import assert from 'node:assert/strict';
import {planSyncRuns,localScheduleTime} from '../../../src/integrations/atoom/schedule.js';
const scope={companyId:'a',instanceKey:'demo',externalCompanyId:1,environment:'simulation'};
const plan=(date,history=[],enabled=true)=>planSyncRuns({scope,now:new Date(date),history,enabled});
test('06:00 and 13:00 Toronto work in summer and winter',()=>{
 assert.equal(plan('2026-12-11T10:59Z').length,0);assert.equal(plan('2026-12-11T11:00Z')[0].slot,'morning');
 assert.equal(plan('2026-07-11T09:59Z').length,0);assert.equal(plan('2026-07-11T10:00Z')[0].slot,'morning');
 assert.equal(plan('2026-12-11T18:00Z').length,2);assert.equal(plan('2026-07-11T17:00Z').length,2);
});
test('afternoon explicitly includes service, inspections and calendar',()=>{
 assert.deepEqual(plan('2026-12-11T18:00Z')[1].resources,['projects:service','projects:inspection','calendar']);
});
test('no duplicate, retry or prior-day catch-up; disabled by default',()=>{
 const runs=plan('2026-12-11T18:00Z');
 for(const state of ['running','complete','failed','incomplete'])assert.deepEqual(plan('2026-12-11T18:15Z',[{...runs[0],state}]).map(r=>r.slot),['afternoon']);
 assert.equal(plan('2026-12-12T05:01Z',runs.map(r=>({...r,state:'complete'}))).length,0);
 assert.equal(plan('2026-12-11T18:00Z',[],false).length,0);
});
test('foreign history, invalid instants and real environments rejected',()=>{
 const r=plan('2026-12-11T18:00Z')[0];
 assert.throws(()=>plan('2026-12-11T18:00Z',[{...r,scope:{...scope,companyId:'b'},state:'complete'}]));
 assert.throws(()=>localScheduleTime(new Date('bad')));
 assert.throws(()=>planSyncRuns({scope:{...scope,environment:'production'},now:new Date(),enabled:true}));
});
