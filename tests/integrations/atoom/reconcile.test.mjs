import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDemo,demoScope as scope} from '../../../src/integrations/atoom/demo.js';
import {previewReconciliation,applyReconciliationSimulation} from '../../../src/integrations/atoom/reconcile.js';
async function fixture(){
 const d=await loadDemo();
 return {scope,state:{scope,sites:d.sites.map(s=>({...s,status:'active',budget:1234,tasks:[{id:9}]})),links:[],metadata:[]},snapshot:{scope,id:'run-1',complete:true,expectedCount:d.projects.length,projects:d.projects},choices:{11:'101',12:'create',13:'102'},allocateSiteId:id=>1000+id};
}
const apply=a=>applyReconciliationSimulation({...a,reviewedPreview:previewReconciliation(a)});
test('reviewed import preserves IDs, budgets, tasks and historical projects',async()=>{
 const a=await fixture(),r=apply(a);
 assert.deepEqual(r.summary,{created:1,linked:2,updated:0,conflicts:0});
 assert.equal(r.state.sites.find(s=>s.id===101).name,'Résidence Alpha - Phase 1');
 assert.equal(r.state.sites.find(s=>s.id===101).budget,1234);
 assert.deepEqual(r.state.sites.find(s=>s.id===101).tasks,[{id:9}]);
 assert.equal(r.state.sites.find(s=>s.id===103).name,'Projet historique');
 assert.equal(a.state.links.length,0);assert.equal(r.state.links.length,3);
});
test('repeated snapshot updates linked rows without another creation',async()=>{
 const a=await fixture(),r=apply(a),again=apply({...a,state:r.state,choices:{}});
 assert.equal(again.summary.created,0);assert.equal(again.state.sites.length,r.state.sites.length);assert.equal(again.state.links.length,3);
});
test('billing hides service and inspections, reopening restores availability without changing local status',async()=>{
 const a=await fixture(),r=apply(a);
 const b={...a,state:r.state,choices:{},snapshot:{...a.snapshot,id:'run-2',projects:a.snapshot.projects.map(p=>p.externalId===12||p.externalId===13?{...p,stageId:6,availability:'hidden'}:p)}};
 const closed=apply(b);
 assert.equal(closed.state.metadata.find(m=>m.siteId===1012).availability,'hidden');
 assert.equal(closed.state.metadata.find(m=>m.siteId===102).availability,'hidden');
 assert.equal(closed.state.sites.find(s=>s.id===102).status,'active');
 assert.equal(apply({...a,state:closed.state,choices:{}}).state.metadata.find(m=>m.siteId===102).availability,'available');
});
test('incomplete snapshots rejected; missing linked project preserved',async()=>{
 const a=await fixture();
 assert.throws(()=>previewReconciliation({...a,snapshot:{...a.snapshot,complete:false}}),/Incomplete/);
 assert.throws(()=>previewReconciliation({...a,snapshot:{...a.snapshot,expectedCount:99}}),/Incomplete/);
 const r=apply(a);
 const b={...a,state:r.state,choices:{},snapshot:{...a.snapshot,expectedCount:3,projects:a.snapshot.projects.filter(p=>p.externalId!==13)}};
 assert.ok(previewReconciliation(b).conflicts.some(c=>c.externalId===13&&c.reason==='missing_linked_project_preserved'));
 assert.equal(apply(b).state.sites.find(s=>s.id===102).status,'active');
});
test('stale preview and arbitrary edited patch rejected',async()=>{
 const a=await fixture(),p=previewReconciliation(a);
 const changed=structuredClone(a.state);changed.sites[0].name='Changed';
 assert.throws(()=>applyReconciliationSimulation({...a,state:changed,reviewedPreview:p}),/review again/);
 const tampered=structuredClone(p);tampered.actions[0].name='Tampered';
 assert.throws(()=>applyReconciliationSimulation({...a,reviewedPreview:tampered}),/review again/);
});
test('manual categories preserved and billing policy follows override',async()=>{
 const a=await fixture(),r=apply(a);
 r.state.metadata.find(m=>m.siteId===1012).manualCategory='construction';
 const b={...a,state:r.state,choices:{},snapshot:{...a.snapshot,projects:a.snapshot.projects.map(p=>p.externalId===12?{...p,stageId:6,availability:'hidden'}:p)}};
 assert.ok(previewReconciliation(b).conflicts.some(c=>c.externalId===12));
 const after=apply(b);
 assert.equal(after.state.metadata.find(m=>m.siteId===1012).category,'construction');
 assert.equal(after.state.metadata.find(m=>m.siteId===1012).availability,'available');
});
test('unreviewed projects and duplicate creation blocked; tenant separation enforced',async()=>{
 const a=await fixture();
 assert.equal(previewReconciliation({...a,choices:{}}).actions.length,0);
 assert.throws(()=>previewReconciliation({...a,choices:{13:'create'}}),/duplicate/);
 assert.throws(()=>previewReconciliation({...a,state:{...a.state,sites:[...a.state.sites,{id:999,company_id:'other',name:'Other'}]}}),/scope/);
});
