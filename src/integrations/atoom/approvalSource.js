import {durationInMinutes,effectiveStartAt,effectiveEndAt} from '../../utils/weeklyApproval.js';
import {integrationScope,sameScope} from './contracts.js';
import {torontoDate} from './calendar.js';
// Only a genuine captured approval + current matching employee session may
// become a preview. A deletion/correction invalidates it; never infer from a
// project's completed_hours. No direct insert, approval or outbound write.
export function inspectApprovedSession({scope,session,event,cutoverDate}){
 const c=integrationScope(scope);
 if(c.environment!=='simulation')throw new Error('Simulation only');
 if(!event||!sameScope(event.scope,c))throw new Error('Invalid approval scope');
 if(event.eventKind!=='approved')return {state:'review_required',reason:'approval_changed'};
 if(!session||String(session.company_id)!==c.companyId||String(session.id)!==String(event.sessionId)||String(session.user_id)!==String(event.userId))return {state:'review_required',reason:'source_missing_or_changed'};
 const start=Date.parse(effectiveStartAt(session)),end=Date.parse(effectiveEndAt(session));
 if(session.approved!==true||!session.punch_end_at||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>86400000)return {state:'review_required',reason:'invalid_approval'};
 if(start!==Date.parse(event.start)||end!==Date.parse(event.end)||String(session.site_id)!==String(event.siteId)||String(session.section_id)!==String(event.taskId))return {state:'review_required',reason:'source_changed'};
 const day=torontoDate(start);
 if(typeof cutoverDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(cutoverDate)||!Number.isFinite(Date.parse(cutoverDate+'T00:00Z'))||new Date(cutoverDate+'T00:00Z').toISOString().slice(0,10)!==cutoverDate)throw new Error('Invalid cutover date');
 if(day<cutoverDate)return {state:'excluded',reason:'before_cutover'};
 if(torontoDate(end-1)!==day)return {state:'review_required',reason:'cross_midnight'};
 if(session.site_id==null||session.section_id==null)return {state:'review_required',reason:'missing_project_or_task'};
 const minutes=durationInMinutes(session);
 if(minutes<=0)return {state:'review_required',reason:'invalid_duration'};
 // Keep the exact elapsed seconds alongside the rounded minutes used in
 // weekly approval display; the payroll/export rounding contract is pending.
 return {state:'blocked',reason:'remote_contract_unverified',candidate:{id:String(session.id),companyId:c.companyId,approved:true,kind:'employee_timesheet',employeeId:String(session.user_id),projectId:session.site_id,taskId:session.section_id,workDate:day,displayMinutes:minutes,elapsedSeconds:(end-start)/1000,manualEntry:session.manual_entry===true}};
}
