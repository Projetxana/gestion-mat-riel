import test from 'node:test';
import assert from 'node:assert/strict';
import {readSyntheticProjects} from '../../../supabase/functions/atoom-simulation/projectSource.js';
const args={companyId:'10000000-0000-0000-0000-000000000001',integration:{environment:'simulation',enabled:false,instanceKey:'fixture',externalCompanyId:1}};
test('server synthetic source reads paginated normalized scoped projects including archived',async()=>{
 const r=await readSyntheticProjects(args);
 assert.equal(r.length,4);assert.deepEqual(r.map(x=>x.externalId),['101','104','105','106']);
 assert.equal(r[0].category,'inspection');assert.equal(r[0].stageId,'6');
 assert.equal(r[3].active,false);assert.ok(r.every(x=>x.companyId==='1'));
});
test('test, production, active and invalid company rejected',async()=>{
 for(const o of [{environment:'test'},{environment:'production'},{enabled:true},{externalCompanyId:0},{externalCompanyId:1.1}])await assert.rejects(readSyntheticProjects({...args,integration:{...args.integration,...o}}));
});

test('afternoon source contains only operational categories and simulates a service closing',async()=>{
 const r=await readSyntheticProjects({...args,slot:'afternoon'});
 assert.deepEqual(r.map(x=>x.externalId),['101','105']);
 assert.ok(r.every(x=>['service','inspection'].includes(x.category)));
 assert.equal(r[1].stageId,'6');
 await assert.rejects(readSyntheticProjects({...args,slot:'other'}));
});
