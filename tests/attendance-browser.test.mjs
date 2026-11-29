import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url=process.env.ATTENDANCE_TOOL_URL||'http://127.0.0.1:3380/tools/teams-attendance-segment/';
const evidence=process.env.ATTENDANCE_EVIDENCE_DIR;
assert.ok(evidence&&isAbsolute(evidence),'Set fresh absolute ATTENDANCE_EVIDENCE_DIR');await mkdir(evidence,{recursive:true});
async function open(t,width=1440){const b=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});t.after(()=>b.close());const p=await b.newPage({viewport:{width,height:1000},acceptDownloads:true});p.setDefaultTimeout(5000);return p;}
const interval=(a,b)=>({joinDateTime:`2026-11-29T10:00:${a}Z`,leaveDateTime:`2026-11-29T10:00:${b}Z`});
const data={meetingStartDateTime:'2026-11-29T10:00:00Z',meetingEndDateTime:'2026-11-29T10:01:00Z',attendanceRecords:[{identity:{displayName:'Synthetic record'},attendanceIntervals:[interval('05','20'),interval('15','30'),interval('40.0000001','50')]},{attendanceIntervals:[]}]};
const fixture=JSON.stringify(data);
async function review(p,text=fixture){await p.locator('#input').fill(text);await p.locator('#confirm').check();await p.locator('#review').click();}
async function download(p,ext){const next=p.waitForEvent('download');await p.locator('#'+ext).click();const d=await next;return readFile(await d.path(),'utf8');}
test('all edits withdraw stale results and revoke download URLs; clear resets the task',async t=>{
 const p=await open(t);await p.addInitScript(()=>{window.created=[];window.revoked=[];const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const u=create(b);window.created.push(u);return u;};URL.revokeObjectURL=u=>{window.revoked.push(u);revoke(u);};});await p.goto(url);
 for(const id of ['input','segment-start','segment-end','confirm']){
  await p.locator('#segment-start').fill('');await p.locator('#segment-end').fill('');await review(p);await download(p,'json');
  if(id==='confirm')await p.locator('#confirm').uncheck();else await p.locator('#'+id).fill(id==='input'?fixture+' ':'2026-11-29T10:00:10Z');
  assert.equal(await p.locator('#json').isDisabled(),true,`${id} invalidates export`);assert.equal(await p.locator('#results').isVisible(),false);assert.equal(await p.locator('.result-row').count(),0);assert.equal(await p.locator('#record-details').textContent(),'');assert.ok(await p.evaluate(()=>window.created.every(u=>window.revoked.includes(u))));
 }
 await p.locator('#clear').click();for(const id of ['input','segment-start','segment-end'])assert.equal(await p.locator('#'+id).inputValue(),'');assert.equal(await p.locator('#confirm').isChecked(),false);assert.equal(await p.locator('#input').evaluate(e=>e===document.activeElement),true);assert.equal(await p.locator('#json').isDisabled(),true);
});
test('real UTF-8 file import bounds, replacement, cancellation, stale reads and failures',async t=>{
 const p=await open(t);await p.goto(url);await review(p);const file=buffer=>({name:'synthetic-report.json',mimeType:'application/json',buffer});
 await p.locator('#file').setInputFiles(file(Buffer.from([0xff])));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/UTF-8/);assert.equal(await p.locator('#input').inputValue(),fixture);assert.equal(await p.locator('#json').isDisabled(),true);
 await p.locator('#file').setInputFiles(file(Buffer.alloc(1048577,65)));assert.match(await p.locator('#error').textContent(),/1 MiB/);
 await p.locator('#file').setInputFiles(file(Buffer.from('\ufeff'+fixture)));await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('loaded'));assert.equal(await p.locator('#confirm').isChecked(),false);await p.locator('#confirm').check();await p.locator('#review').click();assert.equal(JSON.parse(await download(p,'json')).rows.length,2);
 await p.evaluate(()=>{const original=File.prototype.arrayBuffer;window.reads=[];File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>{window.reads.push(()=>original.call(this).then(resolve,reject));});};});
 const finish=()=>p.evaluate(()=>window.reads.shift()());
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));assert.equal(await p.locator('#review').isDisabled(),true);await p.locator('#input').fill('{"new":true}');await finish();await p.waitForTimeout(80);assert.equal(await p.locator('#input').inputValue(),'{"new":true}');assert.equal(await p.locator('#review').isDisabled(),false);
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#cancel-read').click();await finish();await p.waitForTimeout(80);assert.equal(await p.locator('#input').inputValue(),'{"new":true}');assert.match(await p.locator('#status').textContent(),/cancel/i);
 await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#clear').click();await finish();await p.waitForTimeout(80);assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#file').inputValue(),'');
 const replacement=fixture.replace('Synthetic record','Replacement record');await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.locator('#file').setInputFiles(file(Buffer.from(replacement)));await p.evaluate(()=>window.reads.pop()());await p.waitForFunction(()=>document.querySelector('#input').value.includes('Replacement record'));await finish();await p.waitForTimeout(80);assert.match(await p.locator('#input').inputValue(),/Replacement record/);
 await p.locator('#confirm').check();await p.locator('#review').click();await p.locator('#file').dispatchEvent('cancel');assert.equal(await p.locator('#json').isDisabled(),true);assert.equal(await p.locator('#results').isVisible(),false);
 await p.evaluate(()=>{File.prototype.arrayBuffer=()=>Promise.reject(Error('SECRET read error'));});await p.locator('#file').setInputFiles(file(Buffer.from(fixture)));await p.waitForFunction(()=>!document.querySelector('#error').hidden);assert.match(await p.locator('#error').textContent(),/read/);assert.ok(!(await p.locator('#error').textContent()).includes('SECRET'));assert.match(await p.locator('#input').inputValue(),/Replacement record/);
});
test('500 records export completely while browser custody stays memory-only',async t=>{
 const p=await open(t),requests=[],errors=[];p.on('request',r=>requests.push({url:r.url(),method:r.method()}));p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await p.addInitScript(()=>{window.custodyCalls=[];window.addEventListener('securitypolicyviolation',e=>window.custodyCalls.push('CSP '+e.violatedDirective));for(const [o,k] of [[Storage.prototype,'setItem'],[window,'fetch'],[XMLHttpRequest.prototype,'open'],[navigator,'sendBeacon'],[IDBFactory.prototype,'open']])o[k]=function(){window.custodyCalls.push(k);throw Error('Unexpected custody call');};});
 await p.goto(url);const many=structuredClone(data);many.secret='PRIVATE-DISCARD';many.attendanceRecords=Array.from({length:500},(_,i)=>({...structuredClone(data.attendanceRecords[0]),emailAddress:'PRIVATE-DISCARD',identity:{displayName:`Synthetic ${i+1}`}}));await review(p,JSON.stringify(many));assert.equal(await p.locator('.result-row').count(),100);assert.match(await p.locator('#view-count').textContent(),/100 of 500/);assert.equal(await p.locator('#record-select option').count(),500);await p.locator('#record-select').selectOption('500');assert.match(await p.locator('#record-details h3').textContent(),/Record 500/);
 const json=await download(p,'json');assert.equal(JSON.parse(json).rows.length,500);assert.ok(!json.includes('PRIVATE-DISCARD'));assert.equal((await download(p,'csv')).split('\r\n').length,502);
 assert.deepEqual(await p.evaluate(()=>window.custodyCalls),[]);assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.equal(await p.evaluate(()=>document.cookie),'');assert.equal(await p.evaluate(async()=> (await caches.keys()).length),0);assert.equal(await p.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).length),0);assert.ok(requests.every(r=>r.method==='GET'&&r.url.startsWith(url)&&!new URL(r.url).search));assert.deepEqual(errors,[]);
 await p.reload();assert.equal(await p.locator('#input').inputValue(),'');assert.equal(await p.locator('#json').isDisabled(),true);await writeFile(join(evidence,'build-custody.json'),JSON.stringify({requests,errors,custodyCalls:[]},null,2),{flag:'wx'});
});
test('mobile and desktop keep malicious labels inert, keyboard focus visible and layout within viewport',async t=>{
 for(const width of [1440,390,320]){
  const p=await open(t,width),errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});p.on('request',r=>requests.push(r.url()));await p.goto(url);
  await p.keyboard.press('Tab');assert.match(await p.locator(':focus').textContent(),/Skip/);assert.equal(await p.locator(':focus').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');await p.keyboard.press('Enter');await p.locator('header a').focus();assert.equal(await p.locator('header a').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');assert.equal(await p.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  const malicious=structuredClone(data);malicious.attendanceRecords[0].identity.displayName='= <img src=x onerror=alert(1)> '+ 'x'.repeat(300);await review(p,JSON.stringify(malicious));assert.equal(await p.locator('img').count(),0);assert.ok((await p.locator('#rows').textContent()).includes('<img'));assert.equal(JSON.parse(await download(p,'json')).rows[0].displayName.length,200);assert.match(await download(p,'csv'),/"'= <img/);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await review(p);await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:join(evidence,'build-ui-'+width+'.png'),fullPage:true});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.startsWith(url)));await writeFile(join(evidence,'build-browser-'+width+'.json'),JSON.stringify({width,errors,requests},null,2),{flag:'wx'});
  await p.locator('#input').fill('x'.repeat(1048577));await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/1 MiB/);assert.equal(await p.locator('#csv').isDisabled(),true);await p.locator('#clear').click();assert.equal(await p.locator('#input').inputValue(),'');
 }
});
test('opening a new file chooser immediately withdraws results before a replacement is chosen',async t=>{
 const p=await open(t);await p.goto(url);await review(p);const next=p.waitForEvent('filechooser');await p.locator('#file').click();const chooser=await next;assert.equal(await p.locator('#json').isDisabled(),true);assert.equal(await p.locator('#results').isVisible(),false);await chooser.setFiles([]);assert.equal(await p.locator('#input').inputValue(),fixture);
});
test('keyboard review, actionable errors, per-record details and exact export readback',async t=>{
 const p=await open(t);await p.goto(url);assert.equal(await p.locator('#review').count(),1,'Review segment action exists');
 await p.keyboard.press('Tab');assert.match(await p.locator(':focus').textContent(),/Skip/);await p.keyboard.press('Enter');
 await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/Confirm/);
 await p.locator('#input').fill(fixture);await p.locator('#confirm').check();await p.locator('#review').focus();await p.keyboard.press('Enter');assert.equal(await p.locator('#results').evaluate(e=>e===document.activeElement),true);
 assert.equal(await p.locator('.result-row').count(),2);assert.match(await p.locator('#record-details').textContent(),/34.9999999/);await p.locator('#record-select').selectOption('2');assert.match(await p.locator('#record-details').textContent(),/Unavailable/);assert.match(await p.locator('#record-details').textContent(),/Empty/);
 const json=JSON.parse(await download(p,'json'));assert.equal(json.rows[0].connectedSeconds,'34.9999999');assert.equal(json.rows[1].connectedSeconds,undefined);assert.equal(json.rows[0].uncoveredSpans.length,3);assert.match(await download(p,'csv'),/connected_seconds/);
 await p.locator('#segment-start').fill('2026-11-29T10:00:10.0000001Z');await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/both/);await p.locator('#segment-end').fill('2026-11-29T10:00:45Z');await p.locator('#review').click();assert.equal(JSON.parse(await download(p,'json')).segment.seconds,'34.9999999');
 await p.locator('#input').fill('{"SECRET":');await p.locator('#review').click();assert.match(await p.locator('#error').textContent(),/JSON/);assert.ok(!(await p.locator('#error').textContent()).includes('SECRET'));
});
