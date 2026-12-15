import test from 'node:test';
import assert from 'node:assert/strict';
import {readSyntheticCalendar} from '../../../supabase/functions/atoom-simulation/calendarSource.js';
const args={companyId:'10000000-0000-0000-0000-000000000001',integration:{environment:'simulation',enabled:false,instanceKey:'fixture',externalCompanyId:1},weekStart:'2026-12-07',links:{employees:[{external_id:201,user_id:'00000000-0000-0000-0000-000000000002'}],projects:[{external_id:101,site_id:1}],contacts:[{partner_id:401,external_employee_id:201},{partner_id:402,external_employee_id:201}]}};
test('server calendar deduplicates contact aliases, preserves recurrence and uncertain duration',()=>{
 const r=readSyntheticCalendar(args);assert.equal(r.suggestions.length,3);assert.equal(r.issues.length,0);
 assert.equal(r.suggestions[0].date,'2026-12-07');assert.equal(r.suggestions[0].plannedMinutes,240);
 assert.equal(r.suggestions[1].eventId,'606-20261208140000');assert.equal(r.suggestions[2].plannedMinutes,null);assert.equal(r.suggestions[2].needsReview,true);
});
test('unmapped contacts are reported and live source/non-Monday refused',()=>{
 const r=readSyntheticCalendar({...args,links:{...args.links,contacts:[]}});
 assert.equal(r.suggestions.length,0);assert.ok(r.issues.length>0);
 assert.throws(()=>readSyntheticCalendar({...args,weekStart:'2026-12-08'}));
 assert.throws(()=>readSyntheticCalendar({...args,integration:{...args.integration,environment:'production'}}));
});
