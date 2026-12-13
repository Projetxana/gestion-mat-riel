import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import AtoomAdminCycles from './AtoomAdminCycles';
import AtoomMappingConsole from './AtoomMappingConsole';
import {canReadPreproduction,normalizeStatusResponse,normalizeBatchResponse,statusKeys} from '../integrations/atoom/preproduction.js';
const labels={projectLinks:'Projets associés',employeeLinks:'Employés associés',taskLinks:'Tâches associées',contactLinks:'Contacts associés',runs:'Synchronisations enregistrées',blockedHours:'Saisies bloquées',reviewHours:'Saisies à examiner',calendarReviews:'Décisions du calendrier',materializedReviews:'Saisies issues du calendrier',approvalReviews:'Validations à examiner (incl. non préparées)'};
export function isAtoomPreproduction(companyId){
 return canReadPreproduction({enabled:import.meta.env.VITE_BUILDTRACK_ATOOM_PREPRODUCTION,url:import.meta.env.VITE_SUPABASE_URL,ref:import.meta.env.VITE_ATOOM_ISOLATED_PROJECT_REF,companyId,fixtureCompanyId:import.meta.env.VITE_ATOOM_SYNTHETIC_COMPANY_ID,origin:typeof window==='undefined'?'':window.location.origin,previewOrigin:import.meta.env.VITE_ATOOM_PREVIEW_ORIGIN});
}
export default function AtoomPreproductionStatus({companyId}){
 const [integrations,setIntegrations]=useState([]),[selected,setSelected]=useState(''),[counts,setCounts]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[batch,setBatch]=useState('');
 const sequence=useRef(0);
 const enabled=isAtoomPreproduction(companyId);
 useEffect(()=>{
  if(!enabled){setLoading(false);return;}
  let live=true;
  setLoading(true);setError('');setCounts(null);
  supabase.from('bt_integrations').select('id,instance_key,external_company_id,environment,enabled').eq('company_id',companyId).eq('environment','simulation').eq('enabled',false).order('instance_key').limit(51).then(({data,error})=>{
   if(!live)return;
   if(error||!Array.isArray(data)||data.length>50){setError('Impossible de lire les intégrations de préproduction.');setIntegrations([]);}
   else {setIntegrations(data);setSelected(data[0]?.id||'');}
  }).catch(()=>{if(live)setError('Préproduction indisponible.');}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;sequence.current++;};
 },[companyId,enabled]);
 async function refresh(id=selected){
  if(!enabled||!id||!integrations.some(i=>i.id===id))return;
  const ticket=++sequence.current;
  setLoading(true);setCounts(null);setError('');
  try{
   const {data,error}=await supabase.functions.invoke('atoom-simulation',{body:{action:'status',companyId,integrationId:id}});
   if(error)throw error;
   const verified=normalizeStatusResponse(data);
   if(ticket===sequence.current)setCounts(verified);
  }catch{if(ticket===sequence.current)setError('Le serveur de préproduction est indisponible ou a refusé la demande.');}
  finally{if(ticket===sequence.current)setLoading(false);}
 }
 async function processApprovals(){
  if(!enabled||loading||!selected||!integrations.some(i=>i.id===selected))return;
  const ticket=++sequence.current;
  setLoading(true);setError('');setCounts(null);setBatch('');
  try{
   const {data,error}=await supabase.functions.invoke('atoom-simulation',{body:{action:'process_approvals',companyId,integrationId:selected,limit:20}});
   if(error)throw error;
   const r=normalizeBatchResponse(data);
   if(ticket===sequence.current){setBatch(r.busy?'Un autre traitement est en cours.':r.processed+' validation(s) traitée(s) · '+r.blocked+' préparée(s) et bloquée(s) · '+r.review+' à examiner · '+r.excluded+' exclue(s).');}
  }catch{if(ticket===sequence.current)setError('Traitement non confirmé. Actualisez avant de relancer.');}
  finally{if(ticket===sequence.current)setLoading(false);}
 }
 if(!enabled)return null;
 return <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 text-slate-900 space-y-4">
  <h2 className="text-lg font-bold">Atoom — préproduction isolée</h2>
  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Compteurs lus depuis la base de simulation isolée, sans transmission Atoom. Aucune donnée de production autorisée.</p>
  <label className="block text-sm font-medium">Intégration<select className="mt-1 min-h-11 block w-full rounded-lg border border-slate-300 px-3" value={selected} disabled={loading} onChange={e=>{sequence.current++;setSelected(e.target.value);setCounts(null);setError('');setBatch('');}}>
   <option value="">Sélectionner</option>{integrations.map(i=><option key={i.id} value={i.id}>{i.instance_key} · société {i.external_company_id}</option>)}
  </select></label>
  <button type="button" disabled={!selected||loading} onClick={()=>void refresh()} className="min-h-11 rounded-lg bg-blue-700 px-4 font-semibold text-white disabled:opacity-50">Actualiser les compteurs</button>
  <button type="button" disabled={!selected||loading} onClick={()=>void processApprovals()} className="min-h-11 rounded-lg border border-slate-400 px-4 font-semibold text-sm disabled:opacity-50">Préparer les validations (simulation, max. 20)</button>
  {batch&&<p role="status" className="text-sm">{batch} Aucun envoi. Actualisez les compteurs.</p>}
  {loading&&<p role="status">Chargement…</p>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  {!loading&&!error&&!integrations.length&&<p className="text-sm">Aucune intégration de simulation configurée.</p>}
  {counts&&<><div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{statusKeys.map(k=><div key={k} className="rounded-lg border border-slate-200 p-3"><p className="text-sm text-slate-600">{labels[k]}</p><p className="text-2xl font-bold">{counts[k]}</p></div>)}</div><p className="text-sm text-slate-600" role="status">Lecture réussie. Transmission externe bloquée. Les compteurs sont lus séparément.</p></>}
  {selected&&<AtoomAdminCycles key={companyId+':'+selected} companyId={companyId} integrationId={selected} enabled={enabled} disabled={loading}/>}
  {selected&&<AtoomMappingConsole key={'mapping:'+companyId+':'+selected} companyId={companyId} integrationId={selected} enabled={enabled} disabled={loading}/>}
 </section>;
}
