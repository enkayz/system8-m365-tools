import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../public/tools/mailbox-delegation-review/core.mjs',import.meta.url);
let core; if(existsSync(path))core=await import(path);
const FIXTURE=[
 'Mailbox,Delegate,Permission',
 'owner@example.com,assistant@example.com,FullAccess',
 'owner@example.com,assistant@example.com,SendAs',
 'team@example.com,assistant@example.com,FullAccess',
 'team@example.com,assistant@example.com,SendOnBehalfOf',
 'team@example.com,exec@example.com,SendOnBehalfOf',
 'self@example.com,self@example.com,FullAccess',
 'outside@example.com,ghost@example.com,SendAs',
].join('\n');
test('strict CSV, exact permissions, duplicates and bounds fail closed',()=>{
 assert.ok(core,'delegation core exists');
 const ok=core.review('\uFEFFMailbox,Delegate,Permission\r\n"A@EXAMPLE.COM","B@EXAMPLE.COM","FullAccess"\r\n');
 assert.deepEqual(ok.input,[{mailbox:'a@example.com',delegate:'b@example.com',permission:'FullAccess'}]);
 for(const text of [
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,fullaccess',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,Full Access',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,SendOnBehalf',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess\na@example.com,b@example.com,FullAccess',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess\nA@EXAMPLE.COM,B@EXAMPLE.COM,FullAccess',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess,extra',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess\n\n',
  'Mailbox,Delegate,Permission\n a@example.com,b@example.com,FullAccess',
  'Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess\r',
  'Mailbox,Delegate,Permission',
  'mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess',
 ])assert.throws(()=>core.review(text),undefined,text);
 assert.throws(()=>core.review('Mailbox,Delegate,Permission\n'+Array.from({length:1001},(_,i)=>`a${i}@example.com,b@example.com,FullAccess`).join('\n')),/1,000|1000/);
 assert.throws(()=>core.review('Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess\n'+'x'.repeat(1048576)),/1 MiB/);
});
test('thresholds are validated integers and default to five',()=>{
 for(const opts of [{delegateFullAccessThreshold:0},{delegateFullAccessThreshold:1001},{delegateFullAccessThreshold:1.5},{delegateFullAccessThreshold:'5'},{mailboxDelegateThreshold:-1},{mailboxDelegateThreshold:2.5},{mailboxDelegateThreshold:null}])
  assert.throws(()=>core.review(FIXTURE,opts),undefined,JSON.stringify(opts));
 assert.deepEqual(core.review(FIXTURE).thresholds,{delegateFullAccessThreshold:5,mailboxDelegateThreshold:5});
 assert.equal(core.review('Mailbox,Delegate,Permission\na@example.com,b@example.com,FullAccess',{delegateFullAccessThreshold:1000,mailboxDelegateThreshold:1}).findings.length>=0,true);
});
test('summaries count distinct reach per mailbox and per delegate',()=>{
 const data=core.review(FIXTURE,{delegateFullAccessThreshold:2,mailboxDelegateThreshold:2});
 assert.deepEqual(data.counts.grants,7);assert.equal(data.counts.mailboxes,4);assert.equal(data.counts.delegates,4);
 const owner=data.mailboxSummary.find(r=>r.mailbox==='owner@example.com');
 assert.deepEqual(owner,{mailbox:'owner@example.com',delegates:['assistant@example.com'],distinctDelegates:1,grants:2,fullAccess:1,sendAs:1,sendOnBehalfOf:0});
 const team=data.mailboxSummary.find(r=>r.mailbox==='team@example.com');
 assert.equal(team.distinctDelegates,2);assert.equal(team.sendOnBehalfOf,2);
 const assistant=data.delegateSummary.find(r=>r.delegate==='assistant@example.com');
 assert.deepEqual(assistant.fullAccessMailboxes,['owner@example.com','team@example.com']);
 assert.deepEqual(assistant.sendOnBehalfOfMailboxes,['team@example.com']);
 assert.equal(assistant.suppliedAsMailbox,false);
 assert.equal(data.delegateSummary.find(r=>r.delegate==='self@example.com').suppliedAsMailbox,true);
});
test('findings separate self, combined, wide-reach and unsupplied delegates',()=>{
 const data=core.review(FIXTURE,{delegateFullAccessThreshold:2,mailboxDelegateThreshold:2});
 const byType=t=>data.findings.filter(f=>f.type===t);
 assert.deepEqual(byType('SelfDelegation').map(f=>[f.mailbox,f.delegate]),[['self@example.com','self@example.com']]);
 assert.deepEqual(byType('FullAccessAndSendAs').map(f=>[f.mailbox,f.delegate]),[['owner@example.com','assistant@example.com']]);
 assert.deepEqual(byType('WideFullAccessDelegate').map(f=>[f.delegate,f.count]),[['assistant@example.com',2]]);
 assert.deepEqual(byType('WidelyDelegatedMailbox').map(f=>[f.mailbox,f.count]),[['team@example.com',2]]);
 assert.deepEqual(byType('DelegateNotSuppliedMailbox').map(f=>f.delegate).sort(),['assistant@example.com','exec@example.com','ghost@example.com']);
 assert.equal(data.counts.byType.SelfDelegation,1);assert.equal(data.counts.byType.FullAccessAndSendAs,1);
 // threshold 3 suppresses the two wide findings but keeps pair-level findings
 const raised=core.review(FIXTURE,{delegateFullAccessThreshold:3,mailboxDelegateThreshold:3});
 assert.equal(raised.findings.filter(f=>f.type==='WideFullAccessDelegate').length,0);
 assert.equal(raised.findings.filter(f=>f.type==='WidelyDelegatedMailbox').length,0);
 assert.equal(raised.findings.filter(f=>f.type==='FullAccessAndSendAs').length,1);
 // SendOnBehalfOf with FullAccess is not reported as FullAccessAndSendAs
 assert.equal(data.findings.some(f=>f.type==='FullAccessAndSendAs'&&f.mailbox==='team@example.com'),false);
});
test('input order does not change the review and exports are complete and protected',()=>{
 const lines=FIXTURE.split('\n');const reversed=[lines[0],...lines.slice(1).reverse()].join('\n');
 assert.deepEqual(core.review(reversed,{delegateFullAccessThreshold:2,mailboxDelegateThreshold:2}),core.review(FIXTURE,{delegateFullAccessThreshold:2,mailboxDelegateThreshold:2}));
 const data=core.review(FIXTURE);
 const json=JSON.parse(core.exportJSON(data));assert.equal(json.input.length,7);assert.equal(json.counts.grants,7);assert.ok(json.limitation);
 const csv=core.exportCSV(data);const rows=csv.trimEnd().split('\r\n');assert.equal(rows.length,8);assert.match(csv,/owner@example\.com/);assert.match(csv,/FullAccessAndSendAs/);
 // every finding type is represented in CSV with reviewer thresholds (2/2)
 const wide=core.review(FIXTURE,{delegateFullAccessThreshold:2,mailboxDelegateThreshold:2});const wideCSV=core.exportCSV(wide);
 for(const token of ['SelfDelegation','FullAccessAndSendAs','WideFullAccessDelegate','WidelyDelegatedMailbox','DelegateNotSuppliedMailbox','DelegateFullAccessThreshold','MailboxDelegateThreshold'])assert.ok(wideCSV.includes(token),token);
 assert.match(wideCSV,/"2","2"/);
 const formula=core.review('Mailbox,Delegate,Permission\n=lead@example.com,b@example.com,FullAccess');
 assert.ok(core.exportCSV(formula).includes('"\'=lead@example.com"'));
 const full=core.review('Mailbox,Delegate,Permission\n'+Array.from({length:1000},(_,i)=>`m${i}@example.com,m${i}@example.com,FullAccess`).join('\n'),{delegateFullAccessThreshold:1000,mailboxDelegateThreshold:1000});
 assert.equal(full.counts.grants,1000);assert.equal(full.counts.byType.SelfDelegation,1000);
});
