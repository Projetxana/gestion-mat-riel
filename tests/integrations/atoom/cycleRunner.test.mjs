import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleWeeks,runSimulationCycle} from '../../../supabase/functions/atoom-simulation/cycleRunner.js';
const runId='90000000-0000-0000-0000-000000000001';
const scope={environment:'simulation',enabled:false};
function fixture(slot='morning',extra={}){
 const calls=[],date='2026-12-12';
 const args={companyId:'c',integrationId:'i',actor:'a',integration:scope,slot,now:new Date('2026-12-12T18:00Z'),readProjects:async()=>[],readDirectory:async()=>({employees:[],tasks:[]}),readCalendar:async()=>({suggestions:[],issues:[]}),rpc:async(name,args)=>{
 calls.push({name,args});
 if(name.endsWith('_projects'))return {data:{state:'prepared',runId}};
 if(name.endsWith('_directory'))return {data:{state:'prepared'}};
 if(name.endsWith('_week'))return {data:{state:'published'}};
 return {data:{state:'complete',runId,slot,workDate:date,outboundEnabled:false}};
 },...extra};return {args,calls};
}
test('window includes all seven weeks and respects local date',()=>{
 assert.deepEqual(cycleWeeks('2026-12-12'),['2026-11-23','2026-11-30','2026-12-07','2026-12-14','2026-12-21','2026-12-28','2027-01-04']);
 assert.equal(cycleWeeks('2026-12-14').length,7);
});
test('morning stages projects, directory, every week, then authoritative SQL completion',async()=>{
 const f=fixture();const r=await runSimulationCycle(f.args);assert.equal(r.state,'complete');
 assert.equal(f.calls.length,10);assert.equal(f.calls[0].name,'bt_atoom_stage_morning_projects');assert.equal(f.calls[1].name,'bt_atoom_stage_morning_directory');
 assert.deepEqual(f.calls.slice(2,9).map(x=>x.args.p_week),cycleWeeks('2026-12-12'));
 assert.equal(f.calls[9].name,'bt_atoom_finish_simulation_cycle');
 assert.ok(f.calls.every(x=>x.args.p_actor==='a'));
});
test('afternoon never stages directory; early or live run is not executed',async()=>{
 const f=fixture('afternoon');await runSimulationCycle(f.args);assert.equal(f.calls.length,9);assert.equal(f.calls[0].name,'bt_atoom_stage_afternoon_projects');
 const early=fixture('afternoon',{now:new Date('2026-12-12T17:59Z')});assert.equal((await runSimulationCycle(early.args)).state,'not_due');assert.equal(early.calls.length,0);
 await assert.rejects(runSimulationCycle({...f.args,integration:{environment:'production',enabled:false}}));
});
test('stage interruption and unknown finalization never fabricate completion',async()=>{
 const f=fixture('morning',{readDirectory:async()=>{throw Error('unavailable');}});
 f.args.rpc=async(name,args)=>{f.calls.push({name,args});return {data:name.endsWith('_projects')?{state:'already_prepared',runId}:{state:'incomplete',runId,slot:'morning',workDate:'2026-12-12',outboundEnabled:false}};};
 const r=await runSimulationCycle(f.args);assert.equal(r.state,'incomplete');assert.equal(r.failedStage,'directory');assert.equal(f.calls.length,2);
 const bad=fixture('afternoon');const rpc=bad.args.rpc;bad.args.rpc=async(name,args)=>name.endsWith('_cycle')?{error:true}:rpc(name,args);
 assert.equal((await runSimulationCycle(bad.args)).state,'unconfirmed');
});
