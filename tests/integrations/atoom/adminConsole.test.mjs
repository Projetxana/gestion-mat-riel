import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAdminHistory,normalizeCycleResult} from '../../../src/integrations/atoom/adminConsole.js';
const companyId='10000000-0000-0000-0000-000000000001',integrationId='40000000-0000-0000-0000-000000000001',run='90000000-0000-0000-0000-000000000001',calendar='90000000-0000-0000-0000-000000000002',id='90000000-0000-0000-0000-000000000003';
const scope={company_id:companyId,integration_id:integrationId};
const data={slots:[{...scope,work_date:'2026-12-12',slot:'morning',state:'incomplete',claimed_at:'2026-12-12T11:00Z',finished_at:'2026-12-12T11:01Z'}],projectRuns:[{...scope,work_date:'2026-12-12',slot:'morning',run_id:run}],calendarRuns:[{...scope,project_run_id:run,calendar_run_id:calendar,week_start:'2026-12-07',issue_count:2}],issues:[{...scope,id,calendar_run_id:calendar,event_id:'605',reason:'contact_unmapped'}]};
test('history joins durable cycle, weeks and bounded issue sample',()=>{
 const [r]=normalizeAdminHistory(data,{companyId,integrationId});assert.equal(r.runId,run);assert.equal(r.state,'incomplete');assert.equal(r.weeks[0].issue_count,2);assert.equal(r.issues.length,1);
});
test('cross tenant, orphaned and duplicate records fail closed',()=>{
 for(const d of [{...data,slots:[{...data.slots[0],company_id:id}]},{...data,projectRuns:[]},{...data,calendarRuns:[...data.calendarRuns,...data.calendarRuns]},{...data,issues:[{...data.issues[0],calendar_run_id:id}]}])assert.throws(()=>normalizeAdminHistory(d,{companyId,integrationId}));
});
test('cycle result cannot advertise false success or outbound transfer',()=>{
 const r={state:'complete',slot:'morning',workDate:'2026-12-12',runId:run,expectedWeeks:7,publishedWeeks:7,incompleteWeeks:0,missingWeeks:0,directoryReady:true,projectApplicationRequired:true,outboundEnabled:false};
 assert.deepEqual(normalizeCycleResult({mode:'simulation',result:r},'morning'),r);
 for(const change of [{publishedWeeks:6,missingWeeks:1},{directoryReady:false},{outboundEnabled:true},{projectApplicationRequired:false},{slot:'afternoon'}])assert.throws(()=>normalizeCycleResult({mode:'simulation',result:{...r,...change}},'morning'));
 assert.equal(normalizeCycleResult({mode:'simulation',result:{state:'not_due',slot:'morning',workDate:'2026-12-12',outboundEnabled:false}},'morning').state,'not_due');
});
