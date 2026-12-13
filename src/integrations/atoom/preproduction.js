// Client safety gate only; server authorization remains authoritative.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function canReadPreproduction({enabled,url,ref,companyId,fixtureCompanyId,origin,previewOrigin}){
 if(enabled!=='true'||typeof ref!=='string'||!/^[a-z0-9]{20}$/.test(ref)||ref==='hxjkhkpgacaioghcanhp'||url!=='https://'+ref+'.supabase.co'||!uuid(companyId)||!uuid(fixtureCompanyId)||companyId.toLowerCase()!==fixtureCompanyId.toLowerCase()||origin!==previewOrigin)return false;
 try{const u=new URL(previewOrigin);return u.origin===previewOrigin&&u.protocol==='https:'&&!['app.buildtrackapp.ca','buildtrackapp.ca'].includes(u.hostname);}catch{return false;}
}
export const statusKeys=Object.freeze(['projectLinks','employeeLinks','taskLinks','contactLinks','runs','blockedHours','reviewHours','calendarReviews','materializedReviews']);
export function normalizeStatusResponse(value){
 if(value?.mode!=='simulation'||value.outboundEnabled!==false||!value.counts||statusKeys.some(k=>!Number.isSafeInteger(value.counts[k])||value.counts[k]<0))throw Error('Invalid simulation status');
 return Object.fromEntries(statusKeys.map(k=>[k,value.counts[k]]));
}
