// A deterministic, read-only provider; does not fetch, send or persist anything.
// Domain support is intentionally limited to simple AND clauses used in tests.
export function createMockProvider(data,{truncateAbove=Infinity}={}){
 return Object.freeze({async searchRead({model,domain=[],fields,limit,offset,order}){
  if(!Object.hasOwn(data,model)||order!=='id asc')throw new Error('Unsupported mock model/order');
  const match=(row,[key,op,value])=>{
   const raw=row[key],actual=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw.id:raw;
   if(op==='=')return actual===value;
   if(op==='in'&&Array.isArray(value))return value.includes(actual);
   throw new Error('Unsupported mock domain');
  };
  const all=data[model].filter(row=>domain.every(clause=>match(row,clause))).slice().sort((a,b)=>a.id-b.id);
  const records=all.slice(offset,offset+limit).map(row=>Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,structuredClone(row[k])])));
  if(JSON.stringify(records).length>truncateAbove)return {truncated:true,character_limit:truncateAbove};
  const next=offset+records.length,has_more=next<all.length;
  return {model,total:all.length,count:records.length,offset,records,has_more,...(has_more?{next_offset:next}:{})};
 }});
}
