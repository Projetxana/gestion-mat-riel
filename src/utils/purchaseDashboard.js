import { normalizeToken } from './purchaseBudget.js';
import { compareSupplierPrices } from './supplierPriceWatch.js';

// Only a verified initial import or an exact recovery of the historical base
// establishes an initial quote. Never infer it from quote order or filenames.
export function initialPurchaseReferences({site,history=[],quotes=[],quoteLines=[]}){
 const candidates=history.filter(d=>d.status==='imported'&&d.kind==='quotation'&&d.quote_id&&
  ['initial','recovered'].includes(d.budget_mode)&&String(d.company_id)===String(site.company_id)&&String(d.site_id)===String(site.id));
 const matches=new Map();
 for(const d of candidates){
  const q=quotes.find(q=>String(q.id)===String(d.quote_id));
  if(!q||!normalizeToken(q.supplier)||normalizeToken(q.supplier)!==normalizeToken(d.supplier))continue;
  const key=normalizeToken(q.supplier);
  const list=matches.get(key)||new Map();
  list.set(String(q.id),q);
  matches.set(key,list);
 }
 const initial=[...matches.values()].filter(list=>list.size===1).map(list=>[...list.values()][0]);
 const ids=new Set(initial.map(q=>String(q.id)));
 return {quotes:initial,quoteLines:quoteLines.filter(l=>ids.has(String(l.quote_id)))};
}

export function summarizePriceComparison(input){
 const result=compareSupplierPrices(input);
 const comparable=result.lines.filter(row=>['ok','above','below'].includes(row.status));
 const savings=comparable.filter(row=>row.status==='below').reduce((sum,row)=>sum+Math.round(-row.deltaPerUnit*Number(row.quantity)*100),0)/100;
 return {...result,comparableCount:comparable.length,savings,netImpact:Math.round((result.impact-savings)*100)/100};
}
