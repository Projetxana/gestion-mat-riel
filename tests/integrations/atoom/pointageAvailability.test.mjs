import test from 'node:test';
import assert from 'node:assert/strict';
import {mergePointageAvailability} from '../../../src/integrations/atoom/pointageAvailability.js';
import {selectableProjects} from '../../../src/integrations/atoom/pointage.js';
const sites=[{id:1,company_id:'c',status:'active',name:'Inspection'},{id:2,company_id:'c',status:'active',name:'Local'},{id:3,company_id:'c',status:'active',name:'Service'},{id:4,company_id:'c',status:'archived',name:'Archived'},{id:5,company_id:'other',status:'active',name:'Other'}];
const remote=[{company_id:'c',site_id:1,category:'inspection',availability:'hidden'},{company_id:'c',site_id:3,category:'service',availability:'available'}];
test('billing projects hidden from new entries, local and other teams preserved',()=>{
 const a=selectableProjects(mergePointageAvailability(sites,{companyId:'c',remote,ready:true}),{companyId:'c'});
 assert.deepEqual(a.map(s=>s.id),[2,3]);
 assert.deepEqual(selectableProjects(a,{companyId:'c',filter:'service'}).map(s=>s.id),[3]);
 assert.equal(sites.length,5);
});
test('reopening restores site and explicit local category wins; local restrictions remain',()=>{
 const next=remote.map(r=>({...r,availability:'available'}));
 const a=mergePointageAvailability(sites,{companyId:'c',remote:next,categories:[{site_id:1,category:'construction'}],ready:true});
 assert.equal(a.find(s=>s.id===1).project_category,'construction');
 assert.equal(a.find(s=>s.id===1).available_for_time_entry,true);
 const b=mergePointageAvailability([{...sites[0],available_for_time_entry:false}],{companyId:'c',remote:next,ready:true});
 assert.equal(b[0].available_for_time_entry,false);
});
test('incomplete or cross-company projection fails closed; review state not selectable',()=>{
 assert.deepEqual(mergePointageAvailability(sites,{companyId:'c',remote,ready:false}),[]);
 assert.throws(()=>mergePointageAvailability(sites,{companyId:'c',remote:[{...remote[0],company_id:'other'}],ready:true}));
 assert.throws(()=>mergePointageAvailability(sites,{companyId:'c',remote:[remote[0],remote[0]],ready:true}));
 const a=mergePointageAvailability(sites,{companyId:'c',remote:[{...remote[0],availability:'review'}],ready:true});
 assert.equal(a.find(s=>s.id===1).available_for_time_entry,false);
});
