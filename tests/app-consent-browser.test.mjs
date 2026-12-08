import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url=process.env.APP_CONSENT_TOOL_URL||'http://127.0.0.1:3400/tools/app-consent-review/';
const evidence=process.env.APP_CONSENT_EVIDENCE_DIR;
assert.ok(evidence&&isAbsolute(evidence),'Set fresh absolute APP_CONSENT_EVIDENCE_DIR');await mkdir(evidence,{recursive:true});
async function open(t,width=1440){const b=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});t.after(()=>b.close());return b.newPage({viewport:{width,height:1000},acceptDownloads:true});}
const A='11111111-1111-1111-1111-111111111111',B='22222222-2222-2222-2222-222222222222',C='33333333-3333-3333-3333-333333333333';
const fixture=[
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
async function download(page,id){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
test('review, filter, threshold edits, downloads and clear',async t=>{
 const p=await open(t);const errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()));
 await p.goto(url);
 assert.equal(await p.locator('#input').inputValue(),'');
 assert.equal(await p.locator('#permission-threshold').inputValue(),'10');
 await p.locator('#input').fill(fixture);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Confirm/);
 await p.locator('#confirm').check();
 await p.locator('#permission-threshold').fill('3');
 await p.locator('#review').click();
 assert.equal(await p.locator('#results').isVisible(),true);
 assert.match(await p.locator('#summary').textContent(),/8 consent rows/);
 const total=await p.locator('.result-row').count();
 assert.equal(total,9,'expected 9 findings, got '+total);
 await p.locator('#filter').selectOption('BroadAllPermission');
 assert.equal(await p.locator('.result-row').count(),3);
 assert.match(await p.locator('#rows').innerText(),/Mail\.Read\.All/);
 await p.locator('#filter').selectOption('');assert.equal(await p.locator('.result-row').count(),total);
 const json=JSON.parse(await download(p,'#json'));assert.equal(json.input.length,8);assert.equal(json.options.permissionThreshold,3);assert.equal(json.counts.apps,3);
 const csv=await download(p,'#csv');assert.match(csv,/UnverifiedPublisherBroad/);assert.match(csv,/MixedConsentApp/);assert.equal(csv.trimEnd().split('\r\n').length,9);
 await p.locator('#permission-threshold').fill('10');assert.equal(await p.locator('#results').isVisible(),false);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.equal(await p.locator('#filter').locator('option[value="ManyPermissionsApp"]').count(),0,'threshold 10 hides many-permissions finding');
 await p.locator('#input').fill(fixture+'\nbad');assert.equal(await p.locator('#results').isVisible(),false);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Row 10|six columns/);
 await p.locator('#clear').click();
 assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#confirm').isChecked(),false);assert.equal(await p.locator('#permission-threshold').inputValue(),'10');
 assert.equal(await p.locator('#input').evaluate(e=>e===document.activeElement),true);
 assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.startsWith(url)));
});
test('strict UTF-8 local files and race edits retain prior input',async t=>{
 const p=await open(t);await p.goto(url);
 await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#permission-threshold').fill('3');await p.locator('#review').click();
 const file=buffer=>({name:'consents.csv',mimeType:'text/csv',buffer});
 await p.locator('#file').setInputFiles(file(Buffer.from([0xff])));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/UTF-8/);assert.equal(await p.locator('#input').inputValue(),fixture);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#file').setInputFiles(file(Buffer.alloc(1048577,65)));assert.match(await p.locator('#error').textContent(),/1 MiB/);
 await p.locator('#file').setInputFiles(file(Buffer.from(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},File App,File Pub,yes,User.Read,admin`)));await p.waitForFunction(()=>document.querySelector('#input').value.includes('File App'));assert.equal(await p.locator('#results').isVisible(),false);
 await p.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>{window.completeRead=()=>original.call(this).then(resolve,reject);});};});
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#input').fill(`AppId,AppName,Publisher,PublisherVerified,Permission,Consent\n${A},New App,New Pub,yes,User.Read,admin`);await p.evaluate(()=>window.completeRead());await p.waitForTimeout(100);assert.match(await p.locator('#input').inputValue(),/New App/);assert.equal(await p.locator('#review').isDisabled(),false);
});
test('custody: no storage or external network destinations',async t=>{
 const p=await open(t);const requests=[];p.on('request',r=>requests.push({url:r.url(),method:r.method()}));
 await p.addInitScript(()=>{window.custodyCalls=[];for(const [o,k] of [[Storage.prototype,'setItem'],[window,'fetch'],[XMLHttpRequest.prototype,'open'],[navigator,'sendBeacon']])o[k]=function(){window.custodyCalls.push(k);throw Error('Unexpected custody call');};});
 await p.goto(url);await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#permission-threshold').fill('3');await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.deepEqual(await p.evaluate(()=>window.custodyCalls),[]);
 assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0);
 assert.equal(await p.evaluate(()=>document.cookie),'');
 assert.ok(requests.every(r=>r.url.startsWith(url)&&r.method==='GET'));
});
