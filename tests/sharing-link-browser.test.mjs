import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url=process.env.SHARING_LINK_TOOL_URL||'http://127.0.0.1:3399/tools/sharing-link-review/';
const evidence=process.env.SHARING_LINK_EVIDENCE_DIR;
assert.ok(evidence&&isAbsolute(evidence),'Set fresh absolute SHARING_LINK_EVIDENCE_DIR');await mkdir(evidence,{recursive:true});
async function open(t,width=1440){const b=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});t.after(()=>b.close());return b.newPage({viewport:{width,height:1000},acceptDownloads:true});}
const fixture=[
 'LinkId,Resource,Scope,Expiry,Owner',
 'L1,/sites/team/Shared/plan.docx,anonymous,2026-12-01,owner@example.com',
 'L2,/sites/team/Shared/budget.xlsx,organization,2026-12-20,owner@example.com',
 'L3,/sites/team/Shared/roadmap.pdf,users,2027-06-01,owner@example.com',
 'L4,/sites/team/Shared/archive.zip,existingAccess,NoExpiry,a@example.com',
].join('\n');
async function download(page,id){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
test('review, filter, threshold/date edits, downloads and clear',async t=>{
 const p=await open(t);const errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()));
 await p.goto(url);
 assert.equal(await p.locator('#input').inputValue(),'');
 assert.equal(await p.locator('#soon-days').inputValue(),'30');
 await p.locator('#input').fill(fixture);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Confirm/);
 await p.locator('#confirm').check();
 await p.locator('#review-date').fill('2026-12-07');
 await p.locator('#owner-threshold').fill('2');
 await p.locator('#review').click();
 assert.equal(await p.locator('#results').isVisible(),true);
 assert.match(await p.locator('#summary').textContent(),/4 links/);
 const total=await p.locator('.result-row').count();
 assert.ok(total>=5,'expected several findings, got '+total);
 await p.locator('#filter').selectOption('ExpiredLink');
 assert.equal(await p.locator('.result-row').count(),1);
 assert.match(await p.locator('#rows').innerText(),/L1/);
 await p.locator('#filter').selectOption('');assert.equal(await p.locator('.result-row').count(),total);
 const json=JSON.parse(await download(p,'#json'));assert.equal(json.input.length,4);assert.equal(json.options.ownerLinkThreshold,2);assert.equal(json.reviewDate,'2026-12-07');
 const csv=await download(p,'#csv');assert.match(csv,/OwnerWithManyLinks/);assert.match(csv,/NoExpiryLink/);assert.equal(csv.trimEnd().split('\r\n').length,5);
 await p.locator('#owner-threshold').fill('10');assert.equal(await p.locator('#results').isVisible(),false);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.equal(await p.locator('#filter').locator('option[value="OwnerWithManyLinks"]').count(),0,'threshold 10 hides owner finding for 3 links');
 await p.locator('#input').fill(fixture+'\nbad');assert.equal(await p.locator('#results').isVisible(),false);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Row 6|five columns/);
 await p.locator('#clear').click();
 assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#confirm').isChecked(),false);assert.equal(await p.locator('#soon-days').inputValue(),'30');
 assert.equal(await p.locator('#input').evaluate(e=>e===document.activeElement),true);
 assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.startsWith(url)));
});
test('strict UTF-8 local files and race edits retain prior input',async t=>{
 const p=await open(t);await p.goto(url);
 await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#review-date').fill('2026-12-07');await p.locator('#review').click();
 const file=buffer=>({name:'links.csv',mimeType:'text/csv',buffer});
 await p.locator('#file').setInputFiles(file(Buffer.from([0xff])));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/UTF-8/);assert.equal(await p.locator('#input').inputValue(),fixture);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#file').setInputFiles(file(Buffer.alloc(1048577,65)));assert.match(await p.locator('#error').textContent(),/1 MiB/);
 await p.locator('#file').setInputFiles(file(Buffer.from('LinkId,Resource,Scope,Expiry,Owner\nLX,/x,users,2027-01-01,file@example.com')));await p.waitForFunction(()=>document.querySelector('#input').value.includes('file@example.com'));assert.equal(await p.locator('#results').isVisible(),false);
 await p.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>{window.completeRead=()=>original.call(this).then(resolve,reject);});};});
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#input').fill('LinkId,Resource,Scope,Expiry,Owner\nLY,/y,users,2027-01-01,new@example.com');await p.evaluate(()=>window.completeRead());await p.waitForTimeout(100);assert.match(await p.locator('#input').inputValue(),/new@example\.com/);assert.equal(await p.locator('#review').isDisabled(),false);
});
test('custody: no storage or external network destinations',async t=>{
 const p=await open(t);const requests=[];p.on('request',r=>requests.push({url:r.url(),method:r.method()}));
 await p.addInitScript(()=>{window.custodyCalls=[];for(const [o,k] of [[Storage.prototype,'setItem'],[window,'fetch'],[XMLHttpRequest.prototype,'open'],[navigator,'sendBeacon']])o[k]=function(){window.custodyCalls.push(k);throw Error('Unexpected custody call');};});
 await p.goto(url);await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#review-date').fill('2026-12-07');await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.deepEqual(await p.evaluate(()=>window.custodyCalls),[]);
 assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0);
 assert.equal(await p.evaluate(()=>document.cookie),'');
 assert.ok(requests.every(r=>r.url.startsWith(url)&&r.method==='GET'));
});
