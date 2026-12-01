// Build the detailed export from completed sessions, using the same effective
// timestamps and local week boundaries as the administrator review.
import {localDateKey} from './weeklyApproval.js';

export function buildWeeklyHoursExport({sessions=[],users=[],sites=[],tasks=[],companyId,weekStart,weekEnd}) {
    const days=Array.from({length:7},(_,i)=>{
        const date=new Date(weekStart);date.setDate(date.getDate()+i);return localDateKey(date);
    });
    const people=new Map();
    for(const u of users){
        const person={id:String(u.auth_user_id||u.id),name:u.name||u.email||'Employé'};
        people.set(String(u.id),person);
        if(u.auth_user_id)people.set(String(u.auth_user_id),person);
    }
    const tenantSites=new Map(sites.filter(s=>String(s.company_id)===String(companyId)).map(s=>[String(s.id),s]));
    const taskNames=new Map(tasks.filter(t=>tenantSites.has(String(t.project_id))).map(t=>[String(t.project_id)+':'+String(t.id),t.name]));
    const details=[], employees=new Map(), seen=new Set();
    for(const s of sessions){
        if(!companyId||String(s.company_id)!==String(companyId)||!s.punch_start_at||!s.punch_end_at)continue;
        const start=s.corrected_start_at||s.punch_start_at;
        const startMs=Date.parse(start),endMs=Date.parse(s.corrected_end_at||s.punch_end_at);
        if(!Number.isFinite(startMs)||startMs<+weekStart||startMs>=+weekEnd)continue;
        const day=localDateKey(start),dayIndex=days.indexOf(day);
        if(dayIndex<0)continue;
        const sessionId=String(s.id);
        if(seen.has(sessionId))throw new Error('Saisie répétée pendant l’export. Actualisez puis réessayez.');
        seen.add(sessionId);
        const userId=String(s.user_id??'');
        const person=people.get(userId)||{id:'unknown:'+userId,name:'Employé non identifié ('+(userId||'sans identifiant')+')'};
        const site=tenantSites.get(String(s.site_id));
        const task=taskNames.get(String(s.site_id)+':'+String(s.section_id));
        const valid=Number.isFinite(endMs)&&endMs>startMs&&endMs-startMs<=86400000;
        const hours=valid?(endMs-startMs)/3600000:0;
        const row={sessionId,employeeId:person.id,employee:person.name,date:day,startMs,
            site:site?.name||'Chantier non identifié',task:task||'Tâche non identifiée',
            hours,status:s.approved===true?'Validée':'En attente',source:s.manual_entry?'Manuelle':'Pointage',
            issue:[!people.has(userId)?'Employé non identifié':'',!site?'Chantier non identifié':'',!task?'Tâche non identifiée':'',!valid?'Durée invalide':''].filter(Boolean).join(' ; ')};
        details.push(row);
        const summary=employees.get(person.id)||{id:person.id,name:person.name,days:Array(7).fill(0),total:0,pending:0};
        summary.days[dayIndex]+=hours;summary.total+=hours;
        if(s.approved!==true)summary.pending+=hours;
        employees.set(person.id,summary);
    }
    const compare=(a,b)=>a.name.localeCompare(b.name,'fr-CA')||a.id.localeCompare(b.id);
    details.sort((a,b)=>compare({name:a.employee,id:a.employeeId},{name:b.employee,id:b.employeeId})||a.date.localeCompare(b.date)||a.startMs-b.startMs||a.sessionId.localeCompare(b.sessionId,'en',{numeric:true}));
    const summary=[...employees.values()].sort(compare);
    const total={days:Array(7).fill(0),total:0,pending:0};
    for(const row of summary){row.days.forEach((h,i)=>{total.days[i]+=h;});total.total+=row.total;total.pending+=row.pending;}
    return {days,details,summary,total};
}

export function createWeeklyHoursWorkbook(XLSX,report,title){
    const book=XLSX.utils.book_new();
    const detailHeaders=['Employé','Date','Jour','Chantier','Tâche','Heures (décimales)','Validation','Origine','À vérifier','ID saisie'];
    const dayLabel=day=>new Date(day+'T12:00:00').toLocaleDateString('fr-CA',{weekday:'long'});
    const details=XLSX.utils.aoa_to_sheet([
        [title],
        ['Pointages terminés, corrigés si applicable. Heures en attente incluses ; rapport à rapprocher avant paie.'],
        detailHeaders,
        ...report.details.map(r=>[r.employee,r.date,dayLabel(r.date),r.site,r.task,r.hours,r.status,r.source,r.issue,r.sessionId]),
    ]);
    details['!cols']=[30,13,14,30,35,19,16,14,42,16].map(wch=>({wch}));
    details['!autofilter']={ref:'A3:J'+(report.details.length+3)};
    for(let i=0;i<report.details.length;i++)details['F'+(i+4)].z='0.00';
    XLSX.utils.book_append_sheet(book,details,'Détail des heures');
    const summary=XLSX.utils.aoa_to_sheet([
        [title],
        ['Heures décimales par jour ; les heures en attente sont incluses dans le total.'],
        ['Employé',...report.days.map(d=>dayLabel(d)+' '+d.slice(8)+'/'+d.slice(5,7)),'Total semaine','Dont en attente'],
        ...report.summary.map(r=>[r.name,...r.days,r.total,r.pending]),
        ['TOTAL GÉNÉRAL',...report.total.days,report.total.total,report.total.pending],
    ]);
    summary['!cols']=[30,...Array(7).fill(18),18,20].map(wch=>({wch}));
    for(let r=4;r<=report.summary.length+4;r++)for(let c=1;c<=9;c++)summary[XLSX.utils.encode_cell({r:r-1,c})].z='0.00';
    XLSX.utils.book_append_sheet(book,summary,'Synthèse hebdomadaire');
    return book;
}
