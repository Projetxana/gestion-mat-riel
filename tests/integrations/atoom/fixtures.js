// Fabricated examples based on the audit's field types and observed reference
// IDs (team 1,6,7; stages 1,2,3,4,6,7). No customer or employee records copied.
export const scope={companyId:'tenant-a',instanceKey:'fixture-a',externalCompanyId:1,environment:'simulation'};
const rel=(id,name='Example')=>({id,name});
const project=(id,name,stage,lead,extra={})=>({id,name,project_sequence:'PR'+String(id).padStart(6,'0'),stage_id:rel(stage),active:true,mark_as_template:false,allow_timesheets:true,source_opportunity_id:lead===null?false:rel(lead),company_id:rel(1),is_fsm:true,write_date:'2026-12-11T15:00:00',...extra});
export const data={
 'project.project':[project(1,'Site Alpha Phase 1',3,10),project(2,'Intervention A',6,20),project(3,'Inspection B',3,30),project(4,'Site inconnu',3,null),project(5,'Service archivé',3,20,{active:false}),project(6,'Autre entreprise',3,10,{company_id:rel(2)}),project(7,'Modèle',1,10,{mark_as_template:true}),project(8,'Sans pointage',3,20,{allow_timesheets:false}),project(9,'Phase inconnue',99,10),project(10,'Construction à facturer',6,10)],
 'crm.lead':[{id:10,team_id:rel(1)},{id:20,team_id:rel(6)},{id:30,team_id:rel(7)}],
 'hr.employee':[{id:1,name:'Employé fictif',active:true,department_id:rel(3),job_id:rel(2),sinid:'FAKE-NOT-TO-BE-READ'}]
};
