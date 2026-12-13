import test from 'node:test';import assert from 'node:assert/strict';
import {readMappingResult,mappingAction} from '../../../src/integrations/atoom/mappingConsole.js';
const runId='90000000-0000-0000-0000-000000000001',kind='projects';
const d={mode:'simulation',runId,kind,externalId:'9007199254740993',label:'Fictif',eligible:true,linkedId:null,linkedName:null,applied:false,candidates:[{id:'9007199254740994',label:'Local'}]};
test('exact bigint strings and explicit candidate required',()=>{
 const detail=readMappingResult({mode:'simulation',result:d},{runId,kind,externalId:d.externalId});
 assert.equal(mappingAction(detail,'9007199254740994').choices[0].localId,'9007199254740994');
 assert.throws(()=>mappingAction(detail,'11'));assert.equal(mappingAction(detail,'create').action,'apply_project_snapshot');
 assert.throws(()=>mappingAction({...detail,eligible:false},'create'));
 assert.throws(()=>readMappingResult({mode:'simulation',result:{...d,runId:'other'}},{runId,kind,externalId:d.externalId}));
});
test('linked project update includes expected name; applied and ineligible mapping rejected',()=>{
 const detail={...d,linkedId:'1',linkedName:'Old name',eligible:false};
 assert.deepEqual(mappingAction(detail,'update').choices,[{externalId:d.externalId,action:'update',expectedName:'Old name'}]);
 assert.throws(()=>mappingAction({...detail,applied:true},'update'));assert.throws(()=>mappingAction(detail,'create'));
});
test('ordered cursor page validates monotonic IDs',()=>{
 const rows=Array.from({length:51},(_,i)=>({externalId:String(i+1),label:'P'+i,eligible:true,externalProjectId:null}));
 const r={mode:'simulation',result:{mode:'simulation',runId,kind,rows}};
 assert.equal(readMappingResult(r,{runId,kind}).next,'50');
 assert.throws(()=>readMappingResult({...r,result:{...r.result,rows:[rows[1],rows[0]]}},{runId,kind}));
});
