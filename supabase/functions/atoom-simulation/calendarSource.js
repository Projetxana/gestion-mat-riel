import {planCalendarSuggestions} from '../../../src/integrations/atoom/calendar.js';
import {integrationScope} from '../../../src/integrations/atoom/contracts.js';
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export function readSyntheticCalendar({companyId,integration,weekStart,links}){
 if(integration?.environment!=='simulation'||integration.enabled!==false)throw Error('Simulation only');
 const scope=integrationScope({companyId,instanceKey:integration.instanceKey,externalCompanyId:integration.externalCompanyId,environment:integration.environment});
 if(typeof weekStart!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)||addDays(weekStart,0)!==weekStart||new Date(weekStart+'T00:00Z').getUTCDay()!==1)throw Error('Monday required');
 const event=(id,day,project,partners,duration=4)=>({id,name:'Inspection fictive',start:addDays(weekStart,day)+'T14:00:00Z',stop:addDays(weekStart,day)+'T18:00:00Z',duration,active:true,allday:false,x_projet_bdv:{id:project},x_techniciens_prevus_ids:partners,x_acces_confirme:true});
 const events=[event(605,0,101,[401,402]),event('606-20261208140000',1,101,[401]),event(607,2,101,[401],3)];
 const employeeLinks=links.employees.map(r=>({scope,externalId:r.external_id,localId:r.user_id}));
 const projectLinks=links.projects.map(r=>({scope,externalId:r.external_id,localId:r.site_id}));
 const contactLinks=links.contacts.map(r=>({scope,partnerId:r.partner_id,employeeId:r.external_employee_id}));
 const result=planCalendarSuggestions({scope,events,employeeLinks,projectLinks,contactLinks,windowStart:weekStart,windowEnd:addDays(weekStart,7)});
 return {suggestions:result.suggestions.map(s=>({eventId:s.eventId,externalEmployeeId:String(s.externalEmployeeId),userId:s.employeeId,externalProjectId:String(s.externalProjectId),siteId:s.projectId,date:s.date,title:s.title,plannedMinutes:s.plannedMinutes,needsReview:s.needsDurationReview||s.possibleDuplicate||s.possibleRepeat})),issues:result.issues};
}
