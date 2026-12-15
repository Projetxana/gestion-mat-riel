import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {readMappingResult,mappingAction} from '../integrations/atoom/mappingConsole.js';
const kinds={projects:'Projets',employees:'Employés',tasks:'Tâches'};
const button='min-h-11 rounded-lg border border-slate-400 px-3 py-2 text-sm font-medium disabled:opacity-50';
const field='block w-full min-h-11 border border-slate-300 rounded-lg px-2 mt-1 text-sm';
export default function AtoomMappingConsole({companyId,integrationId,enabled,disabled}){
 const [runs,setRuns]=useState([]),[run,setRun]=useState(''),[page,setPage]=useState(null),[detail,setDetail]=useState(null),[choice,setChoice]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const seq=useRef(0),busy=useRef(false);
 useEffect(()=>()=>{seq.current++;},[]);
 const current=runs.find(r=>r.id===run);
 const call=async body=>{const {data,error}=await supabase.functions.invoke('atoom-simulation',{body:{companyId,integrationId,...body}});if(error)throw error;return data;};
 async function work(fn){
  if(!enabled||disabled||busy.current)return;
  busy.current=true;const ticket=++seq.current;setLoading(true);setError('');setNotice('');
  const live=()=>ticket===seq.current;
  try{await fn(live);}catch{if(live())setError('Opération non confirmée. Rechargez le relevé avant de poursuivre.');}finally{busy.current=false;if(live())setLoading(false);}
 }
 function clear(){setPage(null);setDetail(null);setChoice('');}
 const readPage=(r,after='0')=>call({action:'read_mapping_page',runId:r.id,after}).then(x=>readMappingResult(x,{runId:r.id,kind:r.kind}));
 const readDetail=(r,externalId)=>call({action:'read_mapping_page',runId:r.id,externalId}).then(x=>readMappingResult(x,{runId:r.id,kind:r.kind,externalId}));
 function loadRuns(){void work(async live=>{
  const {data,error}=await supabase.from('bt_integration_runs').select('id,kind,started_at,project_scope').eq('company_id',companyId).eq('integration_id',integrationId).eq('state','complete').in('kind',Object.keys(kinds)).order('started_at',{ascending:false}).order('id',{ascending:false}).limit(30);
  if(error||!Array.isArray(data))throw Error('Read failed');
  if(live()){setRuns(data);setRun('');clear();}
 });}
 function loadPage(r,after='0'){void work(async live=>{const p=await readPage(r,after);if(live()){setPage(p);setDetail(null);setChoice('');}});}
 function openRow(row){if(!current)return;void work(async live=>{const d=await readDetail(current,row.externalId);if(live()){setDetail(d);setChoice('');}});}
 function apply(){
  if(!detail||!current||!choice)return;
  void work(async live=>{
   const action=mappingAction(detail,choice);
   const response=await call(action);
   if(response?.mode!=='simulation'||response.result!==1)throw Error('Unconfirmed');
   if(!live())return;
   const d=await readDetail(current,detail.externalId);
   if(live()){setDetail(d);setChoice('');setNotice('Décision enregistrée. Pour un projet nouvellement associé, actualisez-le ensuite pour publier son état au pointage.');}
  });
 }
 if(!enabled)return null;
 return <section className="border-t border-slate-200 pt-4 space-y-3">
  <h3 className="font-semibold">Correspondances Atoom / BuildTrack</h3>
  <p className="text-sm text-slate-600">Choisissez une association explicitement. Aucun rapprochement automatique par nom. Les relevés anciens peuvent être refusés par le serveur.</p>
  <button type="button" className={button} disabled={disabled||loading} onClick={loadRuns}>Charger les relevés</button>
  <label className="block text-sm">Relevé<select className={field} disabled={disabled||loading} value={run} onChange={e=>{setRun(e.target.value);clear();setNotice('');setError('');}}><option value="">Sélectionner</option>{runs.map(r=><option key={r.id} value={r.id}>{kinds[r.kind]} · {r.project_scope==='operational'?'Service/inspections · ':''}{new Date(r.started_at).toLocaleString('fr-CA',{timeZone:'America/Toronto'})}</option>)}</select></label>
  <button type="button" className={button} disabled={disabled||loading||!current} onClick={()=>loadPage(current)}>Afficher les éléments</button>
  {page&&<div className="space-y-2">{page.rows.length===0&&<p className="text-sm">Aucun élément.</p>}{page.rows.map(r=><button type="button" className="block text-left w-full min-h-11 border rounded-lg px-3 py-2 text-sm disabled:opacity-50" disabled={disabled||loading} key={r.externalId} onClick={()=>openRow(r)}>{r.label} · #{r.externalId}{!r.eligible?' — nouvelle association non admissible':''}</button>)}{page.next&&<button type="button" className={button} disabled={disabled||loading} onClick={()=>loadPage(current,page.next)}>Page suivante</button>}</div>}
  {detail&&<div className="border rounded-lg p-3 space-y-2"><h4 className="font-semibold">{detail.label} · #{detail.externalId}</h4>
   {detail.linkedId&&<p className="text-sm">Associé à {detail.linkedName||detail.linkedId}{detail.applied?' — état appliqué':''}</p>}
   {!detail.linkedId&&!detail.eligible&&<p className="text-sm">Non admissible à une nouvelle association.</p>}
   <label className="block text-sm">Décision<select className={field} value={choice} onChange={e=>setChoice(e.target.value)} disabled={loading||disabled||detail.applied}><option value="">Aucune décision</option>{!detail.linkedId&&detail.eligible&&detail.candidates.map(c=><option key={c.id} value={c.id}>Associer : {c.label} (#{c.id})</option>)}{detail.kind==='projects'&&!detail.linkedId&&detail.eligible&&<option value="create">Créer un projet distinct</option>}{detail.kind==='projects'&&detail.linkedId&&detail.linkedName&&!detail.applied&&<option value="update">Actualiser nom et disponibilité</option>}</select></label>
   <button type="button" className={button} disabled={loading||disabled||!choice||detail.applied} onClick={apply}>Confirmer cette décision</button>
  </div>}
  {loading&&<p role="status">Traitement en cours…</p>}{notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
 </section>;
}
