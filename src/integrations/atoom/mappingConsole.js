const kinds=['projects','employees','tasks'];
const id=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const label=v=>typeof v==='string'&&v.trim()&&v.length<=512;
export function readMappingResult(response,{runId,kind,externalId=null}){
 const r=response?.result;
 if(response?.mode!=='simulation'||r?.mode!=='simulation'||r.runId!==runId||!kinds.includes(kind)||r.kind!==kind)throw Error('Invalid review scope');
 if(externalId===null){
  if(!Array.isArray(r.rows)||r.rows.length>51||r.rows.some(x=>!id(x.externalId)||!label(x.label)||typeof x.eligible!=='boolean'||(x.externalProjectId!==null&&!id(x.externalProjectId)))||r.rows.some((x,i)=>i>0&&BigInt(x.externalId)<=BigInt(r.rows[i-1].externalId)))throw Error('Invalid page');
  return {rows:r.rows.slice(0,50),next:r.rows.length===51?r.rows[49].externalId:null};
 }
 const validLocal=kind==='employees'?uuid:id;
 if(r.externalId!==externalId||!id(externalId)||!label(r.label)||typeof r.eligible!=='boolean'||typeof r.applied!=='boolean'||(r.linkedId!==null&&!validLocal(r.linkedId))||(r.linkedName!==null&&!label(r.linkedName))||!Array.isArray(r.candidates)||r.candidates.length>250||r.candidates.some(x=>!validLocal(x.id)||!label(x.label))||new Set(r.candidates.map(x=>x.id)).size!==r.candidates.length)throw Error('Invalid review detail');
 return r;
}
export function mappingAction(detail,choice){
 if(!detail||detail.applied)throw Error('Already applied');
 if(choice==='create'&&detail.kind==='projects'&&detail.eligible&&detail.linkedId===null)return {action:'apply_project_snapshot',runId:detail.runId,choices:[{externalId:detail.externalId,action:'create'}]};
 if(choice==='update'&&detail.kind==='projects'&&detail.linkedId&&detail.linkedName)return {action:'apply_project_snapshot',runId:detail.runId,choices:[{externalId:detail.externalId,action:'update',expectedName:detail.linkedName}]};
 if(detail.eligible&&detail.linkedId===null&&detail.candidates.some(c=>c.id===choice))return {action:'apply_mappings',runId:detail.runId,choices:[{externalId:detail.externalId,localId:choice}]};
 throw Error('Invalid choice');
}
