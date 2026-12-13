import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarId,utcInstant,torontoDate,planCalendarSuggestions,CALENDAR_FIELDS} from '../../../src/integrations/atoom/calendar.js';
const scope={companyId:'tenant-a',instanceKey:'fixture',externalCompanyId:1,environment:'simulation'};
const event={id:1,name:'Inspection fictive',start:'2026-11-09T12:30:00',stop:'2026-11-09T16:30:00',duration:4,active:true,allday:false,x_techniciens_prevus_ids:[10],x_projet_bdv:{id:30},x_rue_bdv:'10 rue Exemple',x_ville_bdv:'Ville Exemple'};
const base={scope,events:[event],contactLinks:[{scope,partnerId:10,employeeId:20},{scope,partnerId:11,employeeId:20},{scope,partnerId:12,employeeId:21}],employeeLinks:[{scope,externalId:20,localId:'employee-a'},{scope,externalId:21,localId:'employee-b'}],projectLinks:[{scope,externalId:30,localId:'project-a'}],windowStart:'2026-11-01',windowEnd:'2026-12-01'};
test('integer and recurring calendar IDs are normalized without losing occurrence identity',()=>{
 assert.equal(calendarId(605),'605');assert.equal(calendarId('605-20260325100000'),'605-20260325100000');assert.throws(()=>calendarId('bad'));
});
test('UTC parsing and local work date respect summer and winter',()=>{
 assert.equal(torontoDate(utcInstant('2026-11-09 04:30:00')),'2026-11-08');
 assert.equal(torontoDate(utcInstant('2026-07-09T04:30:00')),'2026-07-09');
 assert.throws(()=>utcInstant('2026-02-30T12:00:00'));
});
test('single day event suggests only planned minutes, no sensitive fields',()=>{
 const {suggestions}=planCalendarSuggestions({...base,events:[{...event,description:'secret',x_tel_contact_bdv:'secret',partner_ids:[99]}]});
 assert.equal(suggestions[0].plannedMinutes,240);assert.equal(suggestions[0].status,'suggestion_only');
 assert.equal(suggestions[0].date,'2026-11-09');assert.equal(Object.hasOwn(suggestions[0],'description'),false);
 for(const field of ['description','x_tel_contact_bdv','partner_ids','user_id','x_contact_site_bdv'])assert.equal(CALENDAR_FIELDS.includes(field),false);
});
test('overnight 32.5 hour calendar event yields two dates with no guessed work duration',()=>{
 const {suggestions}=planCalendarSuggestions({...base,events:[{...event,start:'2026-11-09T12:00:43',stop:'2026-11-10T20:30:43',duration:32.5}]});
 assert.deepEqual(suggestions.map(s=>s.date),['2026-11-09','2026-11-10']);
 assert.ok(suggestions.every(s=>s.plannedMinutes===null&&s.needsDurationReview));
});
test('multiple contacts for one employee yield one suggestion; multiple employees each get one',()=>{
 const {suggestions}=planCalendarSuggestions({...base,events:[{...event,x_techniciens_prevus_ids:[10,11,12]}]});
 assert.deepEqual(suggestions.map(s=>s.employeeId).sort(),['employee-a','employee-b']);
});
test('unknown contacts or project flagged, archived and draft ignored',()=>{
 const {suggestions,issues}=planCalendarSuggestions({...base,events:[{...event,id:2,x_techniciens_prevus_ids:[999]},{...event,id:3,x_projet_bdv:false},{...event,id:4,active:false},{...event,id:5,name:'[BROUILLON] X'},{...event,id:6,allday:true}]});
 assert.equal(suggestions.length,0);
 assert.deepEqual(issues.map(x=>x.reason),['contact_unmapped','project_unmapped','all_day_duration_unknown']);
});
test('duplicate and possible repeat kept distinct; existing pointage surfaced only same company/date/project',()=>{
 const {suggestions}=planCalendarSuggestions({...base,events:[event,{...event,id:2,start:'2026-11-09T12:30:50',stop:'2026-11-09T16:30:50'},{...event,id:3,start:'2026-11-16T12:30:00',stop:'2026-11-16T16:30:00'}],existingEntries:[{id:42,companyId:'tenant-a',employeeId:'employee-a',projectId:'project-a',workDate:'2026-11-09'},{id:99,companyId:'other',employeeId:'employee-a',projectId:'project-a',workDate:'2026-11-09'}]});
 assert.equal(suggestions.length,3);assert.equal(suggestions[0].possibleDuplicate,true);assert.equal(suggestions[1].possibleDuplicate,true);assert.equal(suggestions[2].possibleRepeat,true);
 assert.deepEqual(suggestions[0].existingEntryIds,['42']);assert.deepEqual(suggestions[2].existingEntryIds,[]);
});
test('scope and ambiguous contact identity fail closed',()=>{
 assert.throws(()=>planCalendarSuggestions({...base,contactLinks:[{scope:{...scope,environment:'test'},partnerId:10,employeeId:20}]}),/Cross-scope/);
 assert.throws(()=>planCalendarSuggestions({...base,contactLinks:[...base.contactLinks,{scope,partnerId:10,employeeId:21}]}),/Conflicting/);
 assert.throws(()=>planCalendarSuggestions({...base,scope:{...scope,environment:'production'}}),/simulation only/);
});
test('window clips suggestions and inconsistent planned duration requires review',()=>{
 const {suggestions}=planCalendarSuggestions({...base,windowStart:'2026-11-09',windowEnd:'2026-11-10',events:[{...event,duration:9},{...event,id:2,start:'2026-11-10T12:30:00',stop:'2026-11-10T16:30:00'}]});
 assert.equal(suggestions.length,1);assert.equal(suggestions[0].plannedMinutes,null);
});
test('recurrence uses distinct textual event keys; malformed fields never suggest hours',()=>{
 const {suggestions,issues}=planCalendarSuggestions({...base,events:[{...event,id:'605-20261109123000'},{...event,id:2,stop:undefined}]});
 assert.equal(suggestions[0].eventId,'605-20261109123000');assert.equal(issues[0].reason,'invalid_event_fields');
 assert.throws(()=>planCalendarSuggestions({...base,events:[event,{...event,id:'1'}]}),/Duplicate calendar ID/);
});
