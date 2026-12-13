import {planCalendarSuggestions} from './calendar.js';
export function makePlanningDemo(weekStart){
 const scope={companyId:'planning-demo',instanceKey:'fictional',externalCompanyId:1,environment:'simulation'};
 const day=(offset)=>new Date(Date.parse(weekStart+'T00:00Z')+offset*86400000).toISOString().slice(0,10);
 const context={scope,employeeId:'demo-inspector',weekStart,weekEnd:day(7),today:day(6)};
 const projectLinks=[101,102,103].map(n=>({scope,externalId:n,localId:'demo-site-'+n}));
 const employeeLinks=[{scope,externalId:11,localId:context.employeeId}];
 const contactLinks=[{scope,partnerId:21,employeeId:11},{scope,partnerId:22,employeeId:11}];
 const event=(id,name,project,start,stop,duration)=>({id,name,active:true,allday:false,start,stop,duration,x_techniciens_prevus_ids:[21,22],x_projet_bdv:{id:project},x_rue_bdv:'Adresse fictive '+project,x_ville_bdv:'Ville exemple'});
 const events=[
 event(1,'Inspection annuelle',101,day(0)+'T13:00:00',day(0)+'T17:00:00',4),
 event(2,'Inspection réseau',102,day(0)+'T18:00:00',day(0)+'T21:30:00',3.5),
 event(3,'Intervention sur deux jours',103,day(1)+'T13:00:00',day(2)+'T20:00:00',31),
 event(4,'Inspection déjà pointée',101,day(3)+'T13:00:00',day(3)+'T17:00:00',4),
 event(5,'Inspection à vérifier',102,day(4)+'T13:00:00',day(4)+'T17:00:00',4),
 event(6,'Inspection à vérifier — autre rendez-vous',102,day(4)+'T13:02:00',day(4)+'T17:02:00',4)
 ];
 const existingEntries=[{id:'demo-punch-1',companyId:scope.companyId,employeeId:context.employeeId,projectId:'demo-site-101',workDate:day(3)}];
 return {context,...planCalendarSuggestions({scope,events,contactLinks,employeeLinks,projectLinks,existingEntries,windowStart:weekStart,windowEnd:context.weekEnd})};
}
