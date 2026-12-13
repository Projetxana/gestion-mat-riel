import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {normalizeAdminHistory,normalizeCycleResult} from '../integrations/atoom/adminConsole.js';
const labels={morning:'6 h — Général',afternoon:'13 h — Services et inspections',running:'En cours',complete:'Collecte complète',failed:'Échec',incomplete:'Incomplet',unconfirmed:'Résultat non confirmé',not_due:'Créneau non atteint',slot_unavailable:'Créneau indisponible'};
const reasons={active_status_unknown:'État actif inconnu',missing_title:'Titre absent',all_day_duration_unknown:'Durée de journée entière inconnue',all_day_status_unknown:'Type de journée inconnu',invalid_event_fields:'Données de rendez-vous invalides',project_unmapped:'Projet non associé',technician_unmapped:'Technicien non associé',contact_unmapped:'Contact Atoom non associé'};
const base='min-h-11 rounded-lg border border-slate-400 px-4 py-2 font-semibold text-sm disabled:opacity-50';
async function checked(query,max,sample=false){
 const {data,error}=await query.limit(sample?max:max+1);
 if(error||!Array.isArray(data)||data.length>max)throw Error('Lecture incomplète');
 return data;
}
export default function AtoomAdminCycles({companyId,integrationId,enabled,disabled}){
 const [history,setHistory]=useState(null),[result,setResult]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const seq=useRef(0),busy=useRef(false);
 useEffect(()=>{return()=>{seq.current++;};},[]);
 const read=async()=>{
  const scope=q=>q.eq('company_id',companyId).eq('integration_id',integrationId);
  const slots=await checked(scope(supabase.from('bt_atoom_sync_slots').select('company_id,integration_id,work_date,slot,state,claimed_at,finished_at')).order('work_date',{ascending:false}).order('slot'),30,true);
  if(!slots.length)return [];
  const dates=[...new Set(slots.map(r=>r.work_date))];
  const runs=await checked(scope(supabase.from('bt_atoom_project_slot_runs').select('company_id,integration_id,work_date,slot,run_id')).in('work_date',dates),30);
  const keys=new Set(slots.map(r=>r.work_date+':'+r.slot));
  const projectRuns=runs.filter(r=>keys.has(r.work_date+':'+r.slot));
  const calendarRuns=projectRuns.length?await checked(scope(supabase.from('bt_atoom_calendar_slot_runs').select('company_id,integration_id,project_run_id,week_start,calendar_run_id,issue_count')).in('project_run_id',projectRuns.map(r=>r.run_id)),210):[];
  // Display a bounded sample, not a claim to have read every issue.
  const issues=calendarRuns.length?await checked(scope(supabase.from('bt_atoom_calendar_issues').select('id,company_id,integration_id,calendar_run_id,event_id,reason')).in('calendar_run_id',calendarRuns.map(r=>r.calendar_run_id)).order('id'),100,true):[];
  return normalizeAdminHistory({slots,projectRuns,calendarRuns,issues},{companyId,integrationId});
 };
 async function execute(slot=null){
  if(!enabled||disabled||busy.current)return;
  busy.current=true;const ticket=++seq.current;setLoading(true);setError('');setHistory(null);setResult(null);
  try{
   if(slot){
    const {data,error}=await supabase.functions.invoke('atoom-simulation',{body:{action:'run_simulation_cycle',companyId,integrationId,slot}});
    if(error)throw error;
    const verified=normalizeCycleResult(data,slot);
    if(seq.current===ticket)setResult(verified);
   }
   const h=await read();
   if(seq.current===ticket)setHistory(h);
  }catch{if(seq.current===ticket)setError('Lecture ou exécution non confirmée. Consultez l’historique avant toute relance.');}
  finally{busy.current=false;if(seq.current===ticket)setLoading(false);}
 }
 if(!enabled)return null;
 return <section className="space-y-3 border-t border-slate-200 pt-4">
  <h3 className="font-semibold text-base">Synchronisations et anomalies</h3>
  <p className="text-sm text-slate-600">Collecte fictive seulement. Une collecte complète ne signifie pas que les projets ont été appliqués. Aucun envoi vers Atoom.</p>
  <div className="flex flex-wrap gap-2">
   <button className={base} type="button" disabled={disabled||loading} onClick={()=>void execute()}>Consulter l’historique</button>
   <button className={base} type="button" disabled={disabled||loading} onClick={()=>void execute('morning')}>Simuler 6 h</button>
   <button className={base} type="button" disabled={disabled||loading} onClick={()=>void execute('afternoon')}>Simuler 13 h</button>
  </div>
  {loading&&<p role="status">Traitement en cours…</p>}
  {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
  {result&&<div className="border rounded-lg p-3 text-sm space-y-1" role="status"><p className="font-semibold">{labels[result.state]} · {result.workDate} · {labels[result.slot]}</p>
   {result.expectedWeeks===7&&<p>{result.publishedWeeks}/7 semaines publiées · {result.incompleteWeeks} incomplètes · {result.missingWeeks} manquantes.</p>}
   {result.interrupted&&<p>Une étape a été interrompue. Consultez les états persistants.</p>}
   <p>Transmission externe bloquée.</p>
  </div>}
  {history&&<div className="space-y-2"><p className="text-sm text-slate-600">Jusqu’à 30 créneaux et 100 anomalies affichés. Aucun créneau absent n’est supposé réussi.</p>
   {!history.length&&<p>Aucun créneau enregistré.</p>}
   {history.map(r=><details key={r.work_date+':'+r.slot} className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer min-h-11 font-medium">{r.work_date} · {labels[r.slot]} · {labels[r.state]}</summary>
    <p className="text-sm">{r.weeks.length}/7 semaines préparées · {r.weeks.reduce((n,w)=>n+w.issue_count,0)} anomalies recensées.</p>
    {!r.runId&&<p className="text-sm">Aucun relevé de projets associé.</p>}
    {r.runId&&<p className="text-xs break-all text-slate-600">Relevé : {r.runId}</p>}
    {[...r.weeks].sort((a,b)=>a.week_start.localeCompare(b.week_start)).map(w=><p className="text-sm" key={w.calendar_run_id}>Semaine du {w.week_start} : {w.issue_count?w.issue_count+' anomalie(s) — non publiée':'sans anomalie recensée'}</p>)}
    {!!r.issues.length&&<ul className="list-disc pl-5 text-sm">{r.issues.map(i=><li key={i.id}>Intervention {i.event_id} : {reasons[i.reason]}</li>)}</ul>}
    {r.weeks.reduce((n,w)=>n+w.issue_count,0)>r.issues.length&&<p className="text-sm">D’autres anomalies existent hors de l’échantillon affiché.</p>}
   </details>)}
  </div>}
 </section>;
}
