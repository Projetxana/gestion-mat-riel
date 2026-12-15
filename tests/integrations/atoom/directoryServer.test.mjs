import test from 'node:test';
import assert from 'node:assert/strict';
import {readSyntheticDirectory} from '../../../supabase/functions/atoom-simulation/directorySource.js';
const args={companyId:'10000000-0000-0000-0000-000000000001',integration:{environment:'simulation',enabled:false,instanceKey:'fixture',externalCompanyId:1}};
test('directory retains inactive employees, task containers and hierarchical paths',async()=>{
 const d=await readSyntheticDirectory(args);
 assert.equal(d.employees.length,3);
 assert.equal(d.employees.find(e=>e.externalId==='203').active,false);
 assert.equal(d.tasks.length,5);
 assert.equal(d.tasks.find(t=>t.externalId==='301').pathLabel,'Interventions / Inspection');
 assert.equal(d.tasks.find(t=>t.externalId==='300').type,'tasklist');
 assert.equal(d.tasks.find(t=>t.externalId==='302').active,false);
 assert.ok(d.tasks.every(t=>t.companyId==='1'));
});
test('directory cannot read live or enabled integration',async()=>{
 for(const i of [{environment:'test'},{environment:'production'},{enabled:true}])await assert.rejects(readSyntheticDirectory({...args,integration:{...args.integration,...i}}));
});
