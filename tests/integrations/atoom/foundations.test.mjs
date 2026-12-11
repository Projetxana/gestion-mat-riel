import test from 'node:test';
import assert from 'node:assert/strict';
import {MODELS} from '../../../src/integrations/atoom/contracts.js';
import {readAllPages} from '../../../src/integrations/atoom/readPages.js';
import {classifyProject,normalizeProject,planProjectMatches} from '../../../src/integrations/atoom/projects.js';
import {defaultProjectFilter,selectableProjects} from '../../../src/integrations/atoom/pointage.js';
import {previewTimesheet} from '../../../src/integrations/atoom/timesheets.js';
import {createMockProvider} from '../../../src/integrations/atoom/mockProvider.js';
import {simulateProjectSnapshot} from '../../../src/integrations/atoom/snapshot.js';
import {data,scope} from './fixtures.js';
const provider=createMockProvider(data);
test('classification uses team, not is_fsm; unknown and override handled',()=>{
 assert.equal(classifyProject(1).category,'construction');assert.equal(classifyProject(6).category,'service');assert.equal(classifyProject(7).category,'inspection');assert.equal(classifyProject(null).reviewRequired,true);assert.equal(classifyProject(6,'construction').source,'manual');assert.throws(()=>classifyProject(6,'admin'));
});
test('snapshot covers archived, templates, unknown phases, and excludes other tenant',async()=>{
 const rows=await simulateProjectSnapshot(provider,scope,{pageSize:2});
 assert.equal(rows.length,9);
 const get=id=>rows.find(r=>r.externalId===id);
 assert.equal(get(1).availability,'available');assert.equal(get(2).availability,'hidden');assert.equal(get(3).availability,'available');assert.equal(get(4).availability,'review');assert.equal(get(5).availability,'hidden');assert.equal(get(7).availability,'hidden');assert.equal(get(8).availability,'hidden');assert.equal(get(9).availability,'review');assert.equal(get(10).availability,'review');
 assert.equal(get(6),undefined);assert.equal(get(1).category,'construction');assert.equal(get(3).category,'inspection');
});
test('service reopens after billing; manual override takes precedence',()=>{
 const row=data['project.project'][1];
 assert.equal(normalizeProject({...row,stage_id:{id:3}},scope,6).availability,'available');
 assert.equal(normalizeProject(row,scope,6,'construction').availability,'review');
 assert.throws(()=>normalizeProject({...row,company_id:{id:2}},scope,6));
 assert.throws(()=>normalizeProject({...row,allow_timesheets:undefined},scope,6));
});
test('paginated read reduces size when truncated, never accepts incomplete response',async()=>{
 const r=await readAllPages(createMockProvider(data,{truncateAbove:400}),MODELS.project,{pageSize:5});
 assert.equal(r.length,10);
 await assert.rejects(readAllPages(createMockProvider(data,{truncateAbove:1}),MODELS.project),/truncated/);
 await assert.rejects(readAllPages({searchRead:async()=>({model:MODELS.project.name,offset:0,count:0,records:[],has_more:true,next_offset:0})},MODELS.project),/cursor/);
 await assert.rejects(readAllPages({searchRead:async()=>({model:MODELS.project.name,offset:0,count:1,total:2,records:[{id:1}],has_more:false})},MODELS.project),/Incomplete/);
});
test('duplicate pages and invalid snapshot are rejected',async()=>{
 await assert.rejects(readAllPages({searchRead:async({offset})=>({model:MODELS.project.name,offset,count:1,total:2,records:[{id:1}],has_more:offset===0,next_offset:1})},MODELS.project),/Duplicate/);
 await assert.rejects(simulateProjectSnapshot(provider,{...scope,environment:'production'}),/Only simulation/);
});
test('employee reader never requests or retains sensitive fields',async()=>{
 let requested;
 const p={searchRead:async args=>{requested=args.fields;const page=await provider.searchRead(args);page.records[0].sinid='fake';return page;}};
 const rows=await readAllPages(p,MODELS.employee);
 assert.equal(requested.includes('sinid'),false);assert.equal(Object.hasOwn(rows[0],'sinid'),false);
});
test('first matching requires human review, preserves identity and missing links',async()=>{
 const projects=await simulateProjectSnapshot(provider,scope);
 const sites=[{id:1,company_id:'tenant-a',name:'Site Alpha Phase 1'},{id:2,company_id:'tenant-a',name:'Site historique'},{id:3,company_id:'tenant-b',name:'Inspection B'},{id:4,company_id:'tenant-a',name:'Site disparu'}];
 const links=[{scope,siteId:4,externalId:999}];
 const result=planProjectMatches({scope,projects,sites,links});
 assert.equal(result.plans.find(p=>p.externalId===1).action,'review_match');
 assert.equal(result.plans.find(p=>p.externalId===2).action,'skip_closed');
 assert.equal(result.plans.find(p=>p.externalId===3).action,'review_create');
 assert.deepEqual(result.missingLinkedExternalIds,[999]);assert.ok(result.unlinkedLocalSiteIds.includes(2));assert.ok(!result.unlinkedLocalSiteIds.includes(3));
 assert.throws(()=>planProjectMatches({scope,projects,sites,links:[{scope:{...scope,environment:'test'},siteId:1,externalId:1}]}),/Cross-scope/);
});
test('existing link uses local ID even when source name changes',async()=>{
 const projects=await simulateProjectSnapshot(provider,scope);
 const r=planProjectMatches({scope,projects,sites:[{id:123,company_id:'tenant-a',name:'Ancien nom'}],links:[{scope,siteId:123,externalId:1}]});
 assert.equal(r.plans[0].action,'update_linked');assert.equal(r.plans[0].siteId,123);
});
test('pointage category is a preference, not an access restriction',()=>{
 const sites=[{id:1,company_id:'tenant-a',status:'active',project_category:'service',name:'S'},{id:2,company_id:'tenant-a',status:'active',project_category:'construction',name:'C'},{id:3,company_id:'tenant-a',status:'active',name:'Legacy'},{id:4,company_id:'tenant-a',status:'active',available_for_time_entry:false},{id:5,company_id:'tenant-b',status:'active'},{id:6,company_id:'tenant-a',status:'archived'}];
 assert.equal(defaultProjectFilter('service'),'service');assert.equal(defaultProjectFilter(null),'all');
 assert.deepEqual(selectableProjects(sites,{companyId:'tenant-a',filter:'service'}).map(s=>s.id),[1]);assert.equal(selectableProjects(sites,{companyId:'tenant-a'}).length,3);
});
const entry={id:'bt-101',companyId:'tenant-a',approved:true,kind:'employee_timesheet',workDate:'2026-12-11',netMinutes:465,employeeId:'emp',projectId:'site',taskId:'task',description:'Travaux'};
const args={scope,entry,employeeLink:{scope,localId:'emp',externalId:1},projectLink:{scope,localId:'site',externalId:2},taskLink:{scope,localId:'task',externalId:3,externalProjectId:2},cutoverDate:'2026-12-10'};
test('timesheet preview uses approved net minutes, no financial or unverified fields',()=>{
 const r=previewTimesheet(args);assert.deepEqual(r.remoteCandidate,{employee_id:1,project_id:2,task_id:3,date:'2026-12-11',unit_amount:7.75,name:'Travaux'});assert.equal(r.state,'simulation_only');
});
test('timesheet blocks unapproved, historical, cross-company, wrong-project task and progress adjustments',()=>{
 for(const change of [{approved:false},{companyId:'tenant-b'},{workDate:'2026-12-09'},{workDate:'2026-02-30'},{kind:'progress_adjustment'},{netMinutes:0}])assert.throws(()=>previewTimesheet({...args,entry:{...entry,...change}}));
 assert.throws(()=>previewTimesheet({...args,taskLink:{...args.taskLink,externalProjectId:99}}));
 assert.throws(()=>previewTimesheet({...args,employeeLink:{...args.employeeLink,scope:{...scope,environment:'test'}}}));
});
test('taskless service is allowed only under explicit policy; no fake external task',()=>{
 const noTask={...entry,taskId:null,taskRequired:false};
 assert.equal(Object.hasOwn(previewTimesheet({...args,entry:noTask,taskLink:null}).remoteCandidate,'task_id'),false);
 assert.throws(()=>previewTimesheet({...args,entry:{...noTask,taskRequired:undefined},taskLink:null}));
});

test('inspection is a separate category, follows proposed billing lifecycle and can be overridden',()=>{
 const row=data['project.project'][2];
 assert.equal(normalizeProject(row,scope,7).category,'inspection');
 assert.equal(normalizeProject({...row,stage_id:{id:6}},scope,7).availability,'hidden');
 assert.equal(normalizeProject({...row,stage_id:{id:3}},scope,7).availability,'available');
 assert.equal(normalizeProject(row,scope,6,'inspection').category,'inspection');
});
test('all three teams independently filter and can switch freely within the tenant',()=>{
 const categories=['construction','service','inspection'];
 const sites=categories.map((project_category,i)=>({id:i+1,company_id:'tenant-a',status:'active',project_category,name:project_category}));
 sites.push({id:4,company_id:'tenant-a',status:'active',name:'Legacy'},{id:5,company_id:'tenant-b',status:'active',project_category:'inspection',name:'Foreign'});
 for(const [i,category] of categories.entries()){
  assert.equal(defaultProjectFilter(category),category);
  assert.deepEqual(selectableProjects(sites,{companyId:'tenant-a',filter:category}).map(s=>s.id),[i+1]);
 }
 assert.equal(defaultProjectFilter('mixed'),'all');
 assert.equal(selectableProjects(sites,{companyId:'tenant-a'}).length,4);
});
