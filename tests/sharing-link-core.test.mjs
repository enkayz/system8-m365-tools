import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../public/tools/sharing-link-review/core.mjs',import.meta.url);
let core; if(existsSync(path))core=await import(path);
const FIXTURE=[
 'LinkId,Resource,Scope,Expiry,Owner',
 'L1,/sites/team/Shared/plan.docx,anonymous,2026-12-01,owner@example.com',
 'L2,/sites/team/Shared/budget.xlsx,organization,2026-12-20,owner@example.com',
 'L3,/sites/team/Shared/roadmap.pdf,users,2027-06-01,owner@example.com',
 'L4,/sites/team/Shared/archive.zip,existingAccess,NoExpiry,a@EXAMPLE.COM',
 'L5,/sites/team/Shared/notes.txt,anonymous,2026-12-07,b@example.com',
].join('\n');
const OPTS={reviewDate:'2026-12-07',expiringSoonDays:30,longLivedDays:90,ownerLinkThreshold:2};
test('strict CSV, scopes, dates, duplicates and bounds fail closed',()=>{
 assert.ok(core,'sharing-link core exists');
 const ok=core.review('\uFEFFLinkId,Resource,Scope,Expiry,Owner\r\n"L 1","/sites/a/f.pdf","anonymous","2026-12-31","A@EXAMPLE.COM"\r\n',OPTS);
 assert.deepEqual(ok.input,[{linkId:'L 1',resource:'/sites/a/f.pdf',scope:'anonymous',expiry:'2026-12-31',owner:'a@example.com'}]);
 for(const text of [
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,Anyone,2026-12-31,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,31/12/2026,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-02-30,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31T00:00:00Z,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,never,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,a@example.com\nL1,/b,users,2026-12-31,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\n,/a,anonymous,2026-12-31,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,,anonymous,2026-12-31,a@example.com',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,not-an-email',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,a@example.com,extra',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,a@example.com\n\n',
  'LinkId,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,a@example.com\r',
  'LinkId,Resource,Scope,Expiry,Owner',
  'linkid,Resource,Scope,Expiry,Owner\nL1,/a,anonymous,2026-12-31,a@example.com',
 ])assert.throws(()=>core.review(text,OPTS),undefined,text);
 assert.throws(()=>core.review('LinkId,Resource,Scope,Expiry,Owner\n'+Array.from({length:1001},(_,i)=>`L${i},/a,users,2026-12-31,a@example.com`).join('\n'),OPTS),/1-1,000|1,000/);
 assert.throws(()=>core.review('LinkId,Resource,Scope,Expiry,Owner\nL1,/a,users,2026-12-31,a@example.com\n'+'x'.repeat(1048576),OPTS),/1 MiB/);
});
test('options validate integers, date and long-lived exceeds soon window',()=>{
 for(const opts of [
  {...OPTS,reviewDate:'2026-13-01'},{...OPTS,reviewDate:'07/12/2026'},{...OPTS,reviewDate:''},
  {...OPTS,expiringSoonDays:-1},{...OPTS,expiringSoonDays:366},{...OPTS,expiringSoonDays:1.5},{...OPTS,expiringSoonDays:'30'},
  {...OPTS,longLivedDays:0},{...OPTS,longLivedDays:3651},{...OPTS,longLivedDays:30},
  {...OPTS,ownerLinkThreshold:0},{...OPTS,ownerLinkThreshold:1001},{...OPTS,ownerLinkThreshold:null},
 ])assert.throws(()=>core.review(FIXTURE,opts),undefined,JSON.stringify(opts));
 assert.deepEqual(core.review(FIXTURE,{reviewDate:'2026-12-07'}).options,{reviewDate:'2026-12-07',expiringSoonDays:30,longLivedDays:90,ownerLinkThreshold:10});
 assert.throws(()=>core.review(FIXTURE),/review date/i);
});
test('findings separate expired, soon, long-lived, no-expiry, anonymous and wide owners',()=>{
 const data=core.review(FIXTURE,OPTS);
 const byType=t=>data.findings.filter(f=>f.type===t);
 assert.deepEqual(byType('ExpiredLink').map(f=>f.linkId),['L1']);
 assert.deepEqual(byType('ExpiringSoonLink').map(f=>f.linkId).sort(),['L2','L5']);
 assert.deepEqual(byType('LongLivedLink').map(f=>f.linkId),['L3']);
 assert.deepEqual(byType('NoExpiryLink').map(f=>f.linkId),['L4']);
 assert.deepEqual(byType('AnonymousLink').map(f=>f.linkId).sort(),['L1','L5']);
 assert.deepEqual(byType('OwnerWithManyLinks').map(f=>[f.owner,f.count]),[['owner@example.com',3]]);
 assert.equal(data.counts.links,5);assert.equal(data.counts.owners,3);
 assert.equal(data.ownerSummary.find(o=>o.owner==='owner@example.com').links,3);
 assert.equal(data.ownerSummary.find(o=>o.owner==='owner@example.com').anonymous,1);
 assert.equal(data.findings.find(f=>f.type==='LongLivedLink').daysUntilExpiry>90,true);
 assert.equal(data.findings.find(f=>f.type==='NoExpiryLink').daysUntilExpiry,null);
 // review date itself is not expired; a raised owner threshold suppresses only that finding
 const raised=core.review(FIXTURE,{...OPTS,ownerLinkThreshold:4});
 assert.equal(raised.findings.filter(f=>f.type==='OwnerWithManyLinks').length,0);
 assert.equal(raised.findings.filter(f=>f.type==='AnonymousLink').length,2);
});
test('input order does not change review; exports complete, protected and carry every finding type',()=>{
 const lines=FIXTURE.split('\n');const reversed=[lines[0],...lines.slice(1).reverse()].join('\n');
 assert.deepEqual(core.review(reversed,OPTS),core.review(FIXTURE,OPTS));
 const data=core.review(FIXTURE,OPTS);
 const json=JSON.parse(core.exportJSON(data));
 assert.equal(json.input.length,5);assert.equal(json.counts.links,5);assert.ok(json.limitation);
 assert.deepEqual(Object.keys(json.counts.byType).sort(),['AnonymousLink','ExpiredLink','ExpiringSoonLink','LongLivedLink','NoExpiryLink','OwnerWithManyLinks']);
 const csv=core.exportCSV(data);const rows=csv.trimEnd().split('\r\n');
 assert.equal(rows.length,6);
 for(const t of ['ExpiredLink','ExpiringSoonLink','LongLivedLink','NoExpiryLink','AnonymousLink','OwnerWithManyLinks'])assert.match(csv,new RegExp(t),t);
 assert.match(csv,/2026-12-07/);assert.match(csv,/OwnerLinkThreshold/);
 assert.doesNotMatch(csv,/^=/m);
 // formula-like resource is protected, including whitespace-prefixed triggers
 const evil=core.review('LinkId,Resource,Scope,Expiry,Owner\nL9,=2+5,users,2027-01-01,a@example.com\n',OPTS);
 assert.match(core.exportCSV(evil),/"'=2\+5"/);
 for(const [id,res] of [['L9',' =2+5'],['L9','\t=2+5'],['L9','\u00A0-2+5'],['L9',' +cmd'],['L9',' @SUM(1)']]){
  const d=core.review(`LinkId,Resource,Scope,Expiry,Owner\n${id},"${res.replaceAll('"','""')}",users,2027-01-01,a@example.com\n`,OPTS);
  const out=core.exportCSV(d);
  assert.ok(out.includes(`"'${res.replaceAll('"','""')}"`),JSON.stringify(res)+' not protected in '+out.split('\r\n')[1]);
 }
});
