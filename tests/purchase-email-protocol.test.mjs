import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256,signEmail,verifyEmail,readBounded,pdfAttachment} from '../supabase/functions/_shared/purchaseEmailProtocol.js';
import {resolveInboundRecipient} from '../src/utils/purchaseEmailRouting.js';
const secret='a'.repeat(64), now=1796850000000, ts=String(now);
const sender='pilot@example.com',base='example@reception.buildtrackapp.ca',project='example+dj4@reception.buildtrackapp.ca';
const bytes=new TextEncoder().encode('original email');
test('signature binds sender, envelope, timestamp and original bytes',async()=>{
 const hash=await sha256(bytes),sig=await signEmail(secret,ts,sender,project,hash);
 assert.equal(await verifyEmail(secret,ts,sender,project,hash,sig,now),true);
 for(const [s,r,d] of [['other@example.com',project,hash],[sender,base,hash],[sender,project,'0'.repeat(64)]])
  assert.equal(await verifyEmail(secret,ts,s,r,d,sig,now),false);
 assert.equal(await verifyEmail(secret,ts,sender,project,hash,sig,now+300001),false);
 assert.equal(await verifyEmail('b'.repeat(64),ts,sender,project,hash,sig,now),false);
});
test('bounded stream limits bytes even without content length',async()=>{
 const stream=()=>new ReadableStream({start(c){c.enqueue(Uint8Array.of(1,2));c.enqueue(Uint8Array.of(3,4));c.close();}});
 assert.deepEqual(await readBounded(stream(),4),Uint8Array.of(1,2,3,4));
 await assert.rejects(readBounded(stream(),3),/oversize/);
});
test('PDF bytes required, filename cannot supply storage path',()=>{
 const pdf=new TextEncoder().encode('%PDF-1.7\n'+ 'x'.repeat(60));
 assert.equal(pdfAttachment({filename:'../../file.pdf',content:pdf}).name,'file.pdf');
 assert.equal(pdfAttachment({filename:'file.pdf',content:bytes}),null);
 assert.equal(pdfAttachment({filename:'file.exe',content:pdf}),null);
});
test('route is a hint only; unrelated tenant or archived project rejected',()=>{
 const row={address:project,enabled:true,companyActive:true,companyId:'a',siteId:1,siteActive:true,siteCompanyId:'a'};
 assert.equal(resolveInboundRecipient(project,[row]).status,'accepted_for_review');
 assert.equal(resolveInboundRecipient(project,[{...row,siteCompanyId:'b'}]).status,'reject');
 assert.equal(resolveInboundRecipient(project,[{...row,siteActive:false}]).status,'reject');
});
