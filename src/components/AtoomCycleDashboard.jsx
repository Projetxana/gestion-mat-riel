import React,{useState} from 'react';
import {runCycleDemo} from '../integrations/atoom/cycleDemo.js';
const reasons={unreviewed_project:'Projet à examiner',missing_linked_project_preserved:'Projet absent — conservé',phase_or_category_review:'Phase ou catégorie à vérifier',unreviewed_employee:'Employé à associer',unreviewed_task:'Tâche à associer',contact_unmapped:'Contact non associé',project_unmapped:'Projet non associé',mapping_missing_or_inactive:'Correspondance manquante ou inactive',approval_changed:'Validation modifiée',missing_project_or_task:'Projet ou tâche manquante',before_cutover:'Avant la date de bascule',remote_contract_unverified:'Écriture Atoom non autorisée',rounding_unverified:'Arrondi à vérifier'};
const label=v=>reasons[v]||v;
const stateLabels={blocked:'Bloquée',review_required:'À examiner',excluded:'Exclue'};
export default function AtoomCycleDashboard(){
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[stage,setStage]=useState('initial');
 async function run(){
  if(busy)return;
  setBusy(true);setError(false);setResult(null);
  try{setResult(await runCycleDemo());setStage('initial');}catch{setError(true);}finally{setBusy(false);}
 }
 const current=result?.[stage];
 return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 text-slate-900">
  <h2 className="text-lg font-bold">Tableau de bord — cycle complet</h2>
  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Simulation avec des données fictives. Aucune lecture ou écriture réelle, aucun envoi Atoom.</p>
  <button type="button" disabled={busy} onClick={()=>void run()} className="min-h-11 rounded-lg bg-blue-700 px-4 font-semibold text-white disabled:opacity-50">{busy?'Simulation en cours…':'Exécuter les deux synchronisations simulées'}</button>
  {error&&<p role="alert" className="text-sm text-red-700">Simulation refusée. Aucun changement appliqué.</p>}
  {current&&<>
   <div role="group" aria-label="Cycle de synchronisation" className="grid grid-cols-2 gap-2">{[['initial','Import initial'],['followup','Synchronisation suivante']].map(([id,title])=><button key={id} type="button" aria-pressed={stage===id} onClick={()=>setStage(id)} className={'min-h-11 rounded-lg border px-2 text-sm font-semibold '+(stage===id?'bg-blue-700 text-white':'border-slate-300')}>{title}</button>)}</div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[['Créations',current.summary.created],['Associations',current.summary.linked],['Actualisations',current.summary.updated],['Anomalies',current.summary.conflictCount],['Interventions suggérées',current.summary.calendarSuggestions],['Heures bloquées (saisies)',current.summary.blockedHours]].map(([title,value])=><div key={title} className="rounded-lg border border-slate-200 p-3"><p className="text-sm text-slate-600">{title}</p><p className="text-2xl font-bold">{value}</p></div>)}</div>
   <h3 className="font-semibold">Disponibilité des projets</h3>
   {current.state.metadata.map(m=><div key={m.siteId} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-2 text-sm"><span>{current.state.sites.find(s=>String(s.id)===String(m.siteId))?.name}</span><strong>{m.availability==='hidden'?'Masqué au nouveau pointage':m.availability==='available'?'Disponible':'À vérifier'}</strong></div>)}
   <h3 className="font-semibold">Anomalies</h3>
   {current.conflicts.length?current.conflicts.map((c,i)=><p key={i} className="text-sm">{label(c.reason)} · Réf. {c.externalId??c.eventId}</p>):<p className="text-sm">Aucune anomalie.</p>}
   <h3 className="font-semibold">Heures préparées</h3>
   {current.hours.map(r=><div key={r.sessionId} className="rounded-lg border border-slate-200 p-2 text-sm"><strong>Saisie #{r.sessionId} — {stateLabels[r.state]}</strong><p>{label(r.reason)}{r.remotePreview?' · '+r.remotePreview.unit_amount+' h proposées':''}</p></div>)}
   <h3 className="font-semibold">Suggestions du calendrier</h3>
   {current.calendar.map(s=><div key={s.key} className="rounded-lg border border-slate-200 p-2 text-sm"><strong>{s.date} · {s.title}</strong><p>{s.plannedMinutes==null?'Durée à renseigner':(s.plannedMinutes/60)+' h prévues'}{s.existingEntryIds.length?' · Saisie existante à vérifier':''}</p></div>)}
   <h3 className="font-semibold">Créneaux proposés</h3>
   <p className="text-sm">{current.scheduled.map(s=>s.slot==='morning'?'6 h':'13 h').join(' et ')||'Aucun nouveau créneau'}. Aucun Cron installé.</p>
  </>}
 </section>;
}
