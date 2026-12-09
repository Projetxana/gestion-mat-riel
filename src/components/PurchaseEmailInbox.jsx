import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {readDigitalPdf} from '../utils/digitalPdfReader';
import {planPurchasePdf} from '../utils/unifiedPurchaseImport';
import PurchasePdfPreview from './PurchasePdfPreview';

const btn='min-h-11 rounded-lg border border-slate-600 px-3 py-2 disabled:opacity-50';
const label={order:'Confirmation',credit:'Avoir',quotation:'Soumission',estimate:'Estimation',invoice:'Facture',delivery:'Bon de livraison',unknown:'Document inconnu'};

export default function PurchaseEmailInbox({site,commitDocument,onSaved}) {
  const [messages,setMessages]=useState([]),[routes,setRoutes]=useState([]);
  const [selection,setSelection]=useState(null),[preview,setPreview]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const lock=useRef(false), alive=useRef(false);
  const company=site.company_id,active=site.status==='active';
  const refresh=async()=>{
    const [inbox,addresses]=await Promise.all([
      supabase.from('bt_purchase_email_messages').select('id,recipient,site_hint,subject,sender,attachments,status,received_at')
        .eq('company_id',company).order('received_at',{ascending:false}).limit(50),
      supabase.from('bt_purchase_email_routes').select('address,site_id').eq('company_id',company).eq('enabled',true)
    ]);
    if(!alive.current)return;
    if(inbox.error||addresses.error){setError('Réception courriel indisponible.');return;}
    const hashes=[...new Set((inbox.data||[]).flatMap(m=>m.attachments.map(a=>a.sha256)))];
    let imported=new Map();
    if(hashes.length){
      const result=await supabase.from('bt_purchase_inbox').select('file_sha256,site_id')
        .eq('company_id',company).eq('status','imported').in('file_sha256',hashes);
      if(!alive.current)return;
      if(result.error){setError('Impossible de vérifier les doublons.');return;}
      imported=new Map(result.data.map(d=>[d.file_sha256,d.site_id]));
    }
    setMessages((inbox.data||[]).map(m=>({...m,attachments:m.attachments.map(a=>({...a,imported:imported.has(a.sha256)}))})));
    setRoutes(addresses.data||[]);
  };
  useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false;};},[company]);
  const load=async a=>{
    const {data,error:downloadError}=await supabase.storage.from('bt-purchase-email-pdfs').download(a.path);
    if(downloadError||!data)throw new Error('PDF original indisponible.');
    return new File([data],a.name,{type:'application/pdf'});
  };
  const analyze=async (message,attachment)=>{
    if(lock.current||!active||attachment.imported)return;
    lock.current=true;setBusy(true);setError('');setNotice('');setSelection(null);setConfirmed(false);
    try{
      const file=await load(attachment), read=await readDigitalPdf(file);
      if(read.sha256!==attachment.sha256)throw new Error('Intégrité du PDF non confirmée.');
      const plan=planPurchasePdf(read,{site});
      if(alive.current)setSelection({message,attachment,file,plan,id:crypto.randomUUID()});
    }catch(e){if(alive.current)setError(e.message||'Analyse impossible.');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const conflicting=selection?.message.site_hint!=null&&String(selection.message.site_hint)!==String(site.id);
  const ready=active&&selection?.plan.status==='ready'&&['order','credit'].includes(selection.plan.kind);
  const save=async()=>{
    if(lock.current||!ready||!confirmed)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      // The original verification and transaction path rechecks server-side.
      // Never confirm a mismatched PDF or permit budget changes from this pilot.
      const result=await commitDocument({entry:{id:selection.id,name:selection.file.name,file:selection.file,plan:selection.plan},site,choice:{}});
      if(!alive.current)return;
      if(!['imported','duplicate'].includes(result?.status)){
        setError('Le serveur exige une vérification supplémentaire. Aucun import confirmé.');return;
      }
      setNotice(result.status==='imported'?'Document enregistré.':'Document déjà enregistré : aucun nouvel engagement.');
      setSelection(null);setConfirmed(false);
      await refresh();
      if(result.status==='imported')await onSaved();
    }catch(e){if(alive.current)setError(e.message||'Enregistrement non confirmé.');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <section className="space-y-3 rounded-xl border border-slate-700 p-4" aria-label="Réception courriel des achats">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Réception courriel · pilote</h3>
      <button type="button" className={btn} disabled={busy} onClick={()=>{setError('');void refresh();}}>Actualiser</button>
    </div>
    <p className="text-sm text-slate-300">Documents reçus pour votre entreprise. Ouvrez le chantier indiqué dans le PDF avant de confirmer. Aucun engagement automatique pendant le pilote.</p>
    {routes.filter(r=>r.site_id===null||String(r.site_id)===String(site.id)).map(r=>
      <div key={r.address} className="flex flex-wrap items-center gap-2 text-sm">
        <span className="break-all">{r.site_id===null?'Entreprise':'Ce chantier'} : {r.address}</span>
        <button type="button" className={btn} onClick={async()=>{try{await navigator.clipboard.writeText(r.address);setNotice('Adresse copiée.');}catch{setError('Copie indisponible.');}}}>Copier</button>
      </div>)}
    {error&&<p role="alert" className="text-red-200">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {messages.length===0&&<p>Aucun courriel affiché.</p>}
    {messages.map(m=><article key={m.id} className="space-y-2 rounded-lg border border-slate-700 p-3 text-sm">
      <strong className="break-all">{m.subject||'Sans objet'}</strong>
      <p className="break-all">{m.sender} → {m.recipient}</p>
      <p>{new Date(m.received_at).toLocaleString('fr-CA')}</p>
      {m.status==='no_pdf'&&<p>Aucun PDF exploitable détecté.</p>}
      {m.attachments.map(a=><div key={a.sha256} className="space-y-2">
        <p className="break-all">{a.name}{a.imported?' · Déjà enregistré':''}</p>
        <button type="button" className={btn} onClick={()=>setPreview({title:a.name,loadBytes:async()=>new Uint8Array(await (await load(a)).arrayBuffer())})}>Voir le PDF</button>
        <button type="button" className={btn+' ml-2'} disabled={busy||!active||a.imported} onClick={()=>void analyze(m,a)}>Analyser pour {site.name}</button>
      </div>)}
    </article>)}
    {selection&&<div className="space-y-2 rounded-lg border border-slate-500 p-3 text-sm" role="status">
      <strong>{selection.attachment.name}</strong>
      <p>Type : {label[selection.plan.kind]||'Inconnu'} · Chantier dans le PDF : {selection.plan.project||'Non reconnu'}</p>
      <p>Chantier sélectionné : {site.name}</p>
      {selection.plan.po&&<p>PO : {selection.plan.po}</p>}
      {Number.isFinite(selection.plan.total)&&<p>Total HT : {new Intl.NumberFormat('fr-CA',{style:'currency',currency:'CAD'}).format(selection.plan.total)}</p>}
      {conflicting&&<p className="text-amber-200">Le courriel a été envoyé à un autre chantier. Vérifiez le PDF et confirmez le changement de destination.</p>}
      {!ready&&<p className="text-amber-200">Import bloqué dans ce chantier : document non vérifié, chantier différent ou type hors pilote. Ouvrez le bon chantier ou utilisez le traitement manuel existant après vérification.</p>}
      {ready&&<><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>Je confirme le chantier et le document.</label>
        <button type="button" className={btn+' bg-blue-700'} disabled={busy||!confirmed} onClick={()=>void save()}>Enregistrer dans {site.name}</button></>}
    </div>}
    {preview&&<PurchasePdfPreview title={preview.title} loadBytes={preview.loadBytes} onClose={()=>setPreview(null)}/>}
  </section>;
}
