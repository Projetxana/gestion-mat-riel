import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDemo,demoScope as scope} from '../../../src/integrations/atoom/demo.js';
import {normalizeEmployees,normalizeTasks,planEmployeeMatches,planTaskMatches,validateSelections} from '../../../src/integrations/atoom/matching.js';
test('demo uses all three teams and only proposes links',async()=>{
 const d=await loadDemo();
 assert.deepEqual(d.projects.slice(0,3).map(p=>p.category),['construction','service','inspection']);
 assert.equal(d.projectPlan.plans[0].action,'review_match');
 assert.equal(d.projectPlan.plans[3].action,'skip_closed');
 assert.equal(d.employeePlan[0].action,'review');
 assert.equal(d.employeePlan[2].action,'skip_inactive');
});
test('employee matches are suggestions; duplicate names and foreign members handled',()=>{
 const employees=normalizeEmployees([{id:1,name:'Émile A',active:true}],scope);
 const members=[{localId:'a',companyId:scope.companyId,name:'Emile A'},{localId:'b',companyId:scope.companyId,name:'Émile A'},{localId:'c',companyId:'other',name:'Émile A'}];
 assert.deepEqual(planEmployeeMatches({scope,employees,members})[0].candidateIds,['a','b']);
 assert.throws(()=>planEmployeeMatches({scope,employees,members,links:[{scope,externalId:1,localId:'c'}]}));
});
test('task matching requires mapped project, preserves hierarchy, excludes containers',async()=>{
 const d=await loadDemo(),rows=d.taskPlanFor(101);
 assert.equal(rows[0].action,'skip_container_or_inactive');
 assert.deepEqual(rows[1].path,['Phase 1','Installation']);
 assert.deepEqual(rows[1].candidateIds,[301]);
 assert.throws(()=>planTaskMatches({scope,externalProjectId:11,localProjectId:101,projectLink:null,tasks:d.tasks,localTasks:d.localTasks}));
});
test('missing parents, cycles and wrong-project task rows rejected',()=>{
 const row={id:1,name:'A',type:'task',active:true,project_id:{id:11},parent_id:{id:1}};
 assert.throws(()=>normalizeTasks([row],scope,11),/Cyclic/);
 assert.throws(()=>normalizeTasks([{...row,parent_id:{id:2}}],scope,11),/Missing/);
 assert.throws(()=>normalizeTasks([{...row,parent_id:false}],scope,12),/outside/);
});
test('explicit choices reject double associations, foreign ids and unresolved creation',()=>{
 const rows=[{externalId:1,action:'review_match'},{externalId:2,action:'review_create',classificationReview:true}];
 const options={scope,rows,allowedLocalIds:[101,102]};
 assert.throws(()=>validateSelections({...options,choices:{1:'101',2:'101'}}));
 assert.throws(()=>validateSelections({...options,choices:{1:'foreign'}}));
 assert.throws(()=>validateSelections({...options,choices:{2:'create'}}));
 assert.deepEqual(validateSelections({...options,choices:{1:'101',2:'defer'}}),[{externalId:1,action:'propose_link',localId:'101'},{externalId:2,action:'defer'}]);
});
test('existing association cannot be reassigned or reused in a preview',()=>{
 const rows=[{externalId:1,action:'linked',localId:'a'},{externalId:2,action:'review'}],options={scope,rows,allowedLocalIds:['a','b']};
 assert.throws(()=>validateSelections({...options,choices:{1:'b'}}));
 assert.throws(()=>validateSelections({...options,choices:{2:'a'}}));
});
