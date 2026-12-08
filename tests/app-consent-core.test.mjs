import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../public/tools/app-consent-review/core.mjs',import.meta.url);
let core; if(existsSync(path))core=await import(path);
const A='11111111-1111-1111-1111-111111111111',B='22222222-2222-2222-2222-222222222222',C='33333333-3333-3333-3333-333333333333';
const FIXTURE=[
 'AppId,AppName,Publisher,PublisherVerified,Permission,Consent',
 `${A},Contoso Sync,Contoso Ltd,yes,Mail.Read.All,admin`,
 `${A},Contoso Sync,Contoso Ltd,yes,User.Read,admin`,
 `${A},Contoso Sync,Contoso Ltd,yes,Files.Read.All,user`,
 `${B},Fabrikam Reports,Fabrikam,no,Mail.Read.All,user`,
 `${B},Fabrikam Reports,Fabrikam,no,offline_access,user`,
 `${C},Tailspin Forms,Tailspin,yes,openid,admin`,
 `${C},Tailspin Forms,Tailspin,yes,profile,admin`,
 `${C},Tailspin Forms,Tailspin,yes,email,admin`,
].join('\n');
const OPTS={permissionThreshold:3};
test('strict CSV, GUIDs, verified/consent values, permissions, duplicates and bounds fail closed',()=>{
 assert.ok(core,'app-consent core exists');
 const ok=core.review(`\uFEFFAppId,AppName,Publisher,PublisherVerified,Permission,Consent\r\n"${A.toUpperCase()}","My App","My Pub",yes,User.Read,admin\r\n`,OPTS);
 assert.equal(ok.input[0].appId,A);
 assert.equal(ok.input[0].publisherVerified,true);
 const badRows=[
  'not-a-guid,App,Pub,yes,User.Read,admin',
  `${A},,Pub,yes,User.Read,admin`,
  `${A},App,,yes,User.Read,admin`,
  `${A},App,Pub,Verified,User.Read,admin`,
  `${A},App,Pub,YES,User.Read,admin`,
  `${A},App,Pub,yes,User.Read,AllPrincipals`,
  `${A},App,Pub,yes,User.Read,Admin`,
  `${A},App,Pub,yes,User Read,admin`,
  `${A},App,Pub,yes,Mail.Read.All;User.Read,admin`,
  `${A},App,Pub,yes,.Read,admin`,
  `${A},App,Pub,yes,User.Read.,admin`,
  `${A},App,Pub,yes,,admin`,
 ];
 for(const row of badRows)assert.throws(()=>core.review('AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n'+row+'\n',OPTS),undefined,row);
 // duplicate app+permission+consent rejected; same permission under both consents allowed
 assert.throws(()=>core.review(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin\n${A},App,Pub,yes,User.Read,admin\n`,OPTS),/duplicate/i);
 const both=core.review(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin\n${A},App,Pub,yes,User.Read,user\n`,OPTS);
 assert.equal(both.counts.rows,2);
 // conflicting app metadata rejected
 for(const row of [`${A},Other,Pub,yes,Group.Read,admin`,`${A},App,OtherPub,yes,Group.Read,admin`,`${A},App,Pub,no,Group.Read,admin`])
  assert.throws(()=>core.review(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin\n${row}\n`,OPTS),/conflict/i,row);
 for(const text of [
  `AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read`,
  `AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin,extra`,
  `AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin\n\n`,
  `AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin\r`,
  'AppId,AppName,Publisher,PublisherVerified,Permission,Consent',
  `appid,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},App,Pub,yes,User.Read,admin`,
 ])assert.throws(()=>core.review(text,OPTS),undefined,text.slice(0,60));
 assert.throws(()=>core.review('AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n'+Array.from({length:1001},()=>`${A},App,Pub,yes,User.Read,admin`).join('\n'),OPTS),/1-1,000|1,000/);
 assert.throws(()=>core.review('AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n'+'x'.repeat(1048576),OPTS),/1 MiB/);
});
test('options validate permission threshold',()=>{
 for(const opts of [{permissionThreshold:0},{permissionThreshold:101},{permissionThreshold:1.5},{permissionThreshold:'10'},{permissionThreshold:null}])
  assert.throws(()=>core.review(FIXTURE,opts),undefined,JSON.stringify(opts));
 assert.deepEqual(core.review(FIXTURE).options,{permissionThreshold:10});
 assert.deepEqual(core.review(FIXTURE,{}).options,{permissionThreshold:10});
});
test('findings separate broad, unverified-broad, user-consented-broad, mixed consent and many permissions',()=>{
 const data=core.review(FIXTURE,OPTS);
 const byType=t=>data.findings.filter(f=>f.type===t);
 assert.deepEqual(byType('BroadAllPermission').map(f=>f.permission).sort(),['Files.Read.All','Mail.Read.All','Mail.Read.All']);
 assert.deepEqual(byType('UnverifiedPublisherBroad').map(f=>f.appId),[B]);
 assert.deepEqual(byType('UserConsentedBroad').map(f=>f.permission).sort(),['Files.Read.All','Mail.Read.All']);
 assert.deepEqual(byType('MixedConsentApp').map(f=>f.appId),[A]);
 assert.deepEqual(byType('ManyPermissionsApp').map(f=>[f.appId,f.count]),[[A,3],[C,3]]);
 assert.equal(data.counts.rows,8);assert.equal(data.counts.apps,3);
 const summaryA=data.appSummary.find(a=>a.appId===A);
 assert.deepEqual([summaryA.permissions,summaryA.broadAll,summaryA.userConsented,summaryA.adminConsented],[3,2,1,2]);
 assert.equal(data.appSummary.find(a=>a.appId===B).publisherVerified,false);
 // a raised threshold suppresses only the count finding
 const raised=core.review(FIXTURE,{permissionThreshold:4});
 assert.equal(raised.findings.filter(f=>f.type==='ManyPermissionsApp').length,0);
 assert.equal(raised.findings.filter(f=>f.type==='BroadAllPermission').length,3);
});
test('input order does not change review; exports complete, protected and carry findings and threshold',()=>{
 const lines=FIXTURE.split('\n');const reversed=[lines[0],...lines.slice(1).reverse()].join('\n');
 assert.deepEqual(core.review(reversed,OPTS),core.review(FIXTURE,OPTS));
 const data=core.review(FIXTURE,OPTS);
 const json=JSON.parse(core.exportJSON(data));
 assert.equal(json.input.length,8);assert.equal(json.counts.apps,3);assert.ok(json.limitation);
 assert.deepEqual(Object.keys(json.counts.byType).sort(),['BroadAllPermission','ManyPermissionsApp','MixedConsentApp','UnverifiedPublisherBroad','UserConsentedBroad']);
 const csv=core.exportCSV(data);const rows=csv.trimEnd().split('\r\n');
 assert.equal(rows.length,9);
 for(const t of ['BroadAllPermission','ManyPermissionsApp','MixedConsentApp','UnverifiedPublisherBroad','UserConsentedBroad'])assert.match(csv,new RegExp(t),t);
 assert.match(csv,/PermissionThreshold/);assert.doesNotMatch(csv,/^=/m);
 const evil=core.review(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},=2+5,Pub,yes,User.Read,admin\n`,OPTS);
 assert.match(core.exportCSV(evil),/"'=2\+5"/);
 for(const name of [' =2+5','\t=2+5','\u00A0-2+5',' +cmd',' @SUM(1)']){
  const d=core.review(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},"${name.replaceAll('"','""')}",Pub,yes,User.Read,admin\n`,OPTS);
  const out=core.exportCSV(d);
  assert.ok(out.includes(`"'${name.replaceAll('"','""')}"`),JSON.stringify(name)+' not protected in '+out.split('\r\n')[1]);
 }
});
