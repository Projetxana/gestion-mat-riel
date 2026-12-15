import {positiveId} from './contracts.js';
// Provider contract: searchRead({model,domain,fields,limit,offset,order,lang,response_format}).
// A complete snapshot is returned or the entire operation rejects. No writes.
export async function readAllPages(provider,contract,{domain=[],pageSize=50,maxPages=200}={}){
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>300)throw new Error('Invalid page size');
 if(!Number.isInteger(maxPages)||maxPages<1)throw new Error('Invalid page limit');
 const seen=new Set(),records=[];
 let offset=0,previousId=0,limit=pageSize,expectedTotal=null;
 for(let i=0;i<maxPages;i++){
  const page=await provider.searchRead({model:contract.name,domain,fields:[...contract.fields],limit,offset,order:'id asc',lang:'fr_CA',response_format:'json'});
  if(page?.truncated===true){
   if(limit===1)throw new Error('Atoom response truncated even at one record');
   limit=Math.max(1,Math.floor(limit/2));continue;
  }
  if(!page||page.model!==contract.name||!Array.isArray(page.records)||page.offset!==offset||page.count!==page.records.length||page.count>limit||typeof page.has_more!=='boolean')throw new Error('Invalid Atoom page');
  if(page.total!==null&&page.total!==undefined){
   if(!Number.isSafeInteger(page.total)||page.total<0||(expectedTotal!==null&&page.total!==expectedTotal))throw new Error('Atoom snapshot changed during pagination');
   expectedTotal=page.total;
  }
  for(const row of page.records){
   const id=positiveId(row?.id);
   if(seen.has(id)||id<=previousId)throw new Error('Duplicate or unordered Atoom record');
   seen.add(id);previousId=id;
   // Project to the whitelist even if the provider returns additional fields.
   records.push(Object.fromEntries(contract.fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]])));
  }
  offset+=page.records.length;
  if(!page.has_more){
   if(expectedTotal!==null&&offset!==expectedTotal)throw new Error('Incomplete Atoom snapshot');
   return records;
  }
  if(!page.records.length||page.next_offset!==offset)throw new Error('Invalid Atoom pagination cursor');
 }
 throw new Error('Atoom page limit reached');
}
