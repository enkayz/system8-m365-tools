import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url=process.env.DELEGATION_TOOL_URL||'http://127.0.0.1:3398/tools/mailbox-delegation-review/';
const evidence=process.env.DELEGATION_EVIDENCE_DIR;
assert.ok(evidence&&isAbsolute(evidence),'Set fresh absolute DELEGATION_EVIDENCE_DIR');await mkdir(evidence,{recursive:true});
async function open(t,width=1440){const b=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});t.after(()=>b.close());return b.newPage({viewport:{width,height:1000},acceptDownloads:true});}
const fixture=[
 'Mailbox,Delegate,Permission',
 'owner@example.com,assistant@example.com,FullAccess',
 'owner@example.com,assistant@example.com,SendAs',
 'team@example.com,assistant@example.com,FullAccess',
 'team@example.com,exec@example.com,SendOnBehalfOf',
 'self@example.com,self@example.com,FullAccess',
 'outside@example.com,ghost@example.com,SendAs',
].join('\n');
async function download(page,id){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
test('review, finding filter, threshold change, downloads and clear',async t=>{
 const p=await open(t);const errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()));
 await p.goto(url);
 assert.equal(await p.locator('#input').inputValue(),'');
 assert.equal(await p.locator('#full-threshold').inputValue(),'5');
 await p.locator('#input').fill(fixture);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Confirm/);
 await p.locator('#confirm').check();
 await p.locator('#full-threshold').fill('2');await p.locator('#mailbox-threshold').fill('2');
 await p.locator('#review').click();
 assert.equal(await p.locator('#results').isVisible(),true);
 assert.match(await p.locator('#summary').textContent(),/6 grants/);
 assert.ok(await p.locator('.result-row').count()>=4);
 const total=await p.locator('.result-row').count();
 await p.locator('#filter').selectOption('FullAccessAndSendAs');
 assert.equal(await p.locator('.result-row').count(),1);
 assert.match(await p.locator('#rows').innerText(),/owner@example\.com/);
 await p.locator('#filter').selectOption('');assert.equal(await p.locator('.result-row').count(),total);
 const json=JSON.parse(await download(p,'#json'));assert.equal(json.input.length,6);assert.equal(json.thresholds.delegateFullAccessThreshold,2);
 const csv=await download(p,'#csv');assert.match(csv,/FullAccessAndSendAs/);assert.equal(csv.trimEnd().split('\r\n').length,7);
 // threshold and input edits withdraw results
 await p.locator('#full-threshold').fill('5');assert.equal(await p.locator('#results').isVisible(),false);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.equal(await p.locator('#filter').locator('option[value="WideFullAccessDelegate"]').count(),0,'threshold 5 hides wide finding');
 await p.locator('#input').fill(fixture+'\nbad');assert.equal(await p.locator('#results').isVisible(),false);
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Row 9|three columns/);
 await p.locator('#clear').click();
 assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#confirm').isChecked(),false);assert.equal(await p.locator('#full-threshold').inputValue(),'5');
 assert.equal(await p.locator('#input').evaluate(e=>e===document.activeElement),true);
 assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.startsWith(url)));
});
test('strict UTF-8 local files, failed reads and in-flight races retain inputs',async t=>{
 const p=await open(t);await p.goto(url);
 await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#review').click();
 const file=buffer=>({name:'grants.csv',mimeType:'text/csv',buffer});
 await p.locator('#file').setInputFiles(file(Buffer.from([0xff])));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/UTF-8/);assert.equal(await p.locator('#input').inputValue(),fixture);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#file').setInputFiles(file(Buffer.alloc(1048577,65)));assert.match(await p.locator('#error').textContent(),/1 MiB/);
 await p.locator('#file').setInputFiles(file(Buffer.from('Mailbox,Delegate,Permission\nfile@example.com,d@example.com,FullAccess')));await p.waitForFunction(()=>document.querySelector('#input').value.includes('file@example.com'));assert.equal(await p.locator('#results').isVisible(),false);
 await p.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>{window.completeRead=()=>original.call(this).then(resolve,reject);});};});
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#input').fill('Mailbox,Delegate,Permission\nnew@example.com,d@example.com,SendAs');await p.evaluate(()=>window.completeRead());await p.waitForTimeout(100);assert.match(await p.locator('#input').inputValue(),/new@example\.com/);assert.equal(await p.locator('#review').isDisabled(),false,'Editing while reading restores review');
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#clear').click();await p.evaluate(()=>window.completeRead());await p.waitForTimeout(100);assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#json').isDisabled(),true);
 await p.evaluate(()=>{File.prototype.arrayBuffer=()=>Promise.reject(Error('synthetic read failure'));});await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/read/);
});
test('custody: no storage, network destinations or persistence beyond downloads',async t=>{
 const p=await open(t);const requests=[];p.on('request',r=>requests.push({url:r.url(),method:r.method()}));
 await p.addInitScript(()=>{window.custodyCalls=[];for(const [o,k] of [[Storage.prototype,'setItem'],[window,'fetch'],[XMLHttpRequest.prototype,'open'],[navigator,'sendBeacon'],[IDBFactory.prototype,'open']])o[k]=function(){window.custodyCalls.push(k);throw Error('Unexpected custody call');};});
 await p.goto(url);await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#review').click();assert.equal(await p.locator('#results').isVisible(),true);
 assert.deepEqual(await p.evaluate(()=>window.custodyCalls),[]);assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.equal(await p.evaluate(()=>document.cookie),'');
 await p.reload();assert.equal(await p.locator('#input').inputValue(),'');assert.ok(requests.every(r=>r.method==='GET'&&r.url.startsWith(url)&&!new URL(r.url).search));
 await writeFile(join(evidence,'build-custody.json'),JSON.stringify({requests,custodyCalls:[]},null,2),{flag:'wx'});
});
for(const width of [320,390,1440])test(`${width}px keyboard workflow, long addresses wrap and screenshots`,async t=>{
 const p=await open(t,width);const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(url);
 await p.keyboard.press('Tab');assert.match(await p.locator(':focus').textContent(),/Skip/);assert.equal(await p.locator(':focus').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');await p.keyboard.press('Enter');
 const long='a'.repeat(64)+'@'+['b'.repeat(63),'c'.repeat(63),'d'.repeat(61)].join('.');
 await p.locator('#input').fill(`Mailbox,Delegate,Permission\n${long},${long},FullAccess\nteam@example.com,assistant@example.com,FullAccess\nteam@example.com,assistant@example.com,SendAs`);
 await p.locator('#confirm').check();await p.locator('#review').focus();await p.keyboard.press('Enter');
 assert.equal(await p.locator('#results').evaluate(e=>e===document.activeElement),true);
 assert.ok(await p.locator('.result-row').count()>=2);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await p.locator('header a').focus();assert.equal(await p.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
 await p.screenshot({path:join(evidence,`build-ui-${width}.png`),fullPage:true});
 // literal HTML in an address is rejected, never injected
 await p.locator('#input').fill('Mailbox,Delegate,Permission\n<img src=x onerror=alert(1)>,b@example.com,FullAccess');
 await p.locator('#review').click();assert.equal(await p.locator('#error img').count(),0);assert.equal(await p.locator('#json').isDisabled(),true);
 assert.deepEqual(errors,[]);
 await writeFile(join(evidence,`build-browser-${width}.json`),JSON.stringify({errors},null,2),{flag:'wx'});
});
