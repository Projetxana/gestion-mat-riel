import React,{useState} from 'react';
import {AlertTriangle,ChevronRight,Package,ShieldCheck} from 'lucide-react';
const money=n=>new Intl.NumberFormat('fr-CA',{style:'currency',currency:'CAD'}).format(n);
const comparableStatuses=new Set(['ok','above','below']);
const Card=({children})=><section className="rounded-xl border border-slate-700 bg-slate-800/60 p-4 space-y-3">{children}</section>;
const Jump=({label,detail,value,onClick})=><button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg border border-slate-700 p-3 text-left hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"><span className="min-w-0 flex-1"><strong className="block text-sm">{label}</strong><span className="block text-xs text-slate-300">{detail}</span></span><strong className="shrink-0 text-sm tabular-nums">{value}</strong><ChevronRight size={16} aria-hidden="true"/></button>;
export default function PurchaseDashboardSummary({ready,budget,totals,itemsView,priceComparison,priceEnabled,initialComparison,initialReferences,references,orders,orderTotals,onNavigate}){
 const [remaining,setRemaining]=useState('');
 if(!ready)return <p role="status" className="text-sm text-slate-300">Données en attente de chargement ou indisponibles.</p>;
 const comparable=priceComparison.lines.filter(row=>comparableStatuses.has(row.status));
 const coverage=priceComparison.lines.length;
 const known=priceEnabled&&comparable.length>0;
 const unpriced=coverage-comparable.length;
 const hasForecast=Boolean(budget)&&remaining.trim()!==''&&Number.isFinite(Number(remaining))&&Number(remaining)>=0;
 const forecast=hasForecast?Math.round((totals.committed+Number(remaining))*100)/100:null;
 const variance=hasForecast?Math.round((totals.initial-forecast)*100)/100:null;
 const savings=comparable.filter(row=>row.status==='below').reduce((c,row)=>c+Math.round(-row.deltaPerUnit*Number(row.quantity)*100),0)/100;
 const latest=[...orders].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))).slice(0,3);
 return <div className="space-y-4">
  <Card>
   <div className="flex items-center gap-2"><ShieldCheck size={20} aria-hidden="true"/><h3 className="font-semibold">Respect des prix fournisseurs</h3></div>
   <p className={known&&priceComparison.overpriceCount===0?'text-emerald-200 text-sm':'text-amber-200 text-sm'}>{!known?'Contrôle indisponible ou aucune ligne comparable':priceComparison.overpriceCount>0?'Hausses détectées sur les lignes comparables':'Aucune hausse détectée sur les lignes comparables'}</p>
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
    <div><p className="text-xs text-slate-300">Surcoûts détectés</p><strong className="text-xl tabular-nums">{known?money(priceComparison.impact):'—'}</strong></div>
    <div><p className="text-xs text-slate-300">Économies de prix</p><strong className="text-xl tabular-nums">{known?money(savings):'—'}</strong></div>
    <div><p className="text-xs text-slate-300">Couverture des lignes</p><strong className="text-xl tabular-nums">{priceEnabled&&coverage?comparable.length+' / '+coverage:'—'}</strong></div>
   </div>
   <p className="text-xs text-slate-300">Comparaison aux références actives{priceEnabled?' · '+unpriced+' ligne(s) non comparables':''}. Les avoirs ne sont pas inclus dans les écarts de prix.</p>
   {priceEnabled&&references.length>0&&<p className="text-xs text-slate-300">{references.map(q=>q.supplier+' · '+(q.quote_number||'Référence active')).join(' ; ')}</p>}
   <div className="rounded-lg border border-slate-700 p-3 space-y-1">
    <p className="font-semibold text-sm">Comparaison avec la soumission initiale</p>
    {priceEnabled&&initialReferences.length>0?<><p className="text-xs text-slate-300">{initialComparison.comparableCount} / {initialComparison.lines.length} lignes comparables</p><p className="text-sm">Surcoûts : <strong>{initialComparison.comparableCount?money(initialComparison.impact):'—'}</strong> · Économies : <strong>{initialComparison.comparableCount?money(initialComparison.savings):'—'}</strong></p></>:<p className="text-xs text-slate-300">Référence initiale non identifiée avec certitude.</p>}
   </div>
   <Jump label="Voir le contrôle des prix" detail="Prix unitaires et références fournisseurs" value={known?String(priceComparison.overpriceCount)+' hausse(s)':'—'} onClick={()=>onNavigate('prices')}/>
  </Card>
  <Card>
   <h3 className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} aria-hidden="true"/> Points de surveillance</h3>
   <Jump label="Achats hors soumission" detail={priceEnabled?priceComparison.notInQuoteCount+' ligne(s) · incluses dans les engagements':'Contrôle indisponible'} value={priceEnabled?money(priceComparison.notInQuoteAmount):'—'} onClick={()=>onNavigate('prices','not_in_quote')}/>
   <Jump label="Dépassements de quantité" detail="Au-delà des quantités prévues" value={budget?String(itemsView.counts.over):'—'} onClick={()=>onNavigate('budget','over')}/>
   <Jump label="Correspondances incertaines" detail="À examiner si nécessaire" value={priceEnabled?String(priceComparison.needsReview.length):'—'} onClick={()=>onNavigate('prices','review')}/>
  </Card>
  {budget&&<Card>
   <h3 className="font-semibold">Prévision du coût final</h3>
   <label className="block text-sm">Achats encore nécessaires (CAD HT)
    <input type="number" min="0" step="0.01" inputMode="decimal" value={remaining} onChange={e=>setRemaining(e.target.value)} placeholder="Estimation à saisir" className="mt-2 min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 p-2"/>
   </label>
   <div className="grid grid-cols-2 gap-3">
    <div><p className="text-xs text-slate-300">Coût final prévisionnel</p><strong className="text-lg tabular-nums">{hasForecast?money(forecast):'—'}</strong></div>
    <div><p className="text-xs text-slate-300">{variance!==null&&variance<0?'Dépassement prévisionnel':'Solde prévisionnel'}</p><strong className={'text-lg tabular-nums '+(variance===null?'':variance<0?'text-red-200':'text-emerald-200')}>{hasForecast?money(Math.abs(variance)):'—'}</strong></div>
   </div>
   <p className="text-xs text-slate-300">Simulation locale, non enregistrée. À ajuster selon les besoins réels du chantier; ne modifie pas le budget.</p>
  </Card>}
  <Card>
   <h3 className="flex items-center gap-2 font-semibold"><Package size={18} aria-hidden="true"/> Derniers documents de commande</h3>
   {!latest.length&&<p className="text-sm text-slate-300">Aucun document enregistré.</p>}
   {latest.map(o=><Jump key={o.id} label={'PO '+(o.po_number||'Sans PO')} detail={(o.supplier||'Fournisseur')+' · '+(o.document_kind==='credit'?'Avoir':'Confirmation')} value={money(orderTotals.get(o.id)||0)} onClick={()=>onNavigate('orders')}/>)}
   <button type="button" onClick={()=>onNavigate('orders')} className="min-h-11 w-full rounded-lg border border-slate-600 text-sm font-semibold text-blue-200">Toutes les commandes</button>
  </Card>
 </div>;
}
