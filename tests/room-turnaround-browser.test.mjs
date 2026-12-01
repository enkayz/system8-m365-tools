import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const URL=process.env.ROOM_TOOL_URL, evidence=process.env.ROOM_EVIDENCE_DIR;
assert.ok(URL,'ROOM_TOOL_URL is required');assert.ok(evidence&&path.isAbsolute(evidence),'ROOM_EVIDENCE_DIR must be absolute');
await mkdir(evidence,{recursive:true});
async function session(width=1440) {
 const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});
 const context=await browser.newContext({viewport:{width,height:1000},acceptDownloads:true});
 const page=await context.newPage(),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
 return {browser,context,page,errors,requests};
}
async function download(page,id) {const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
async function example(page) {await page.locator('#example').click();await page.locator('#scope').check();await page.locator('#review').click();}
const header='Room,EventId,StartUtc,EndUtc,SetupMinutes,ResetMinutes';
const file=(text,name='synthetic.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
test('strict UTF-8 import, pending invalidation and stale read cancellation',async()=>{
 const {browser,page,errors}=await session();page.setDefaultTimeout(3000);
 try {
  await page.goto(URL);await example(page);const original=await page.locator('#schedule').inputValue();
  const text=header+'\nNorth,File,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0';
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(t=>document.getElementById('schedule').value===t,text);
  assert.equal(await page.locator('#download-json').isDisabled(),true);await page.locator('#review').click();assert.equal(await page.locator('#pairs > details').count(),0);
  for(const [payload,pattern] of [[file('a'.repeat(1048577)),/1 MiB/],[file(text,'wrong.txt'),/\.csv/],[{name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from([0xc3,0x28])},/UTF-8/],[file('bad'),/header/],[file(header+'\n'),/1–500/]]) {
   await page.locator('#schedule-file').setInputFiles(payload);await page.waitForFunction(()=>document.getElementById('error').textContent.length>0);
   assert.match(await page.locator('#error').innerText(),pattern);assert.equal(await page.locator('#schedule').inputValue(),text);assert.equal(await page.locator('#review').isDisabled(),true);assert.equal(await page.locator('#download-csv').isDisabled(),true);
  }
  await page.locator('#schedule').fill(original);assert.equal(await page.locator('#review').isDisabled(),false);await page.locator('#review').click();
  await page.evaluate(()=>{globalThis.pending=[];File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>pending.push({resolve,reject}));};});
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(()=>pending.length===1);assert.equal(await page.locator('#schedule').getAttribute('aria-busy'),'true');assert.equal(await page.locator('#review').isDisabled(),true);assert.equal(await page.locator('#download-json').isDisabled(),true);
  await page.locator('#schedule').fill(original);await page.evaluate(t=>pending[0].resolve(new TextEncoder().encode(t).buffer),text);assert.equal(await page.locator('#schedule').inputValue(),original);assert.equal(await page.locator('#review').isDisabled(),false);
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(()=>pending.length===2);await page.locator('#schedule-file').setInputFiles(file(text,'new.csv'));await page.waitForFunction(()=>pending.length===3);
  await page.evaluate(t=>pending[2].resolve(new TextEncoder().encode(t).buffer),text);await page.waitForFunction(t=>document.getElementById('schedule').value===t,text);await page.evaluate(()=>pending[1].reject(Error('PRIVATE-OLD-ERROR')));assert.equal(await page.locator('#error').innerText(),'');
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(()=>pending.length===4);await page.locator('#clear').click();await page.evaluate(t=>pending[3].resolve(new TextEncoder().encode(t).buffer),text);assert.equal(await page.locator('#schedule').inputValue(),'');assert.equal(await page.locator('#schedule-file').inputValue(),'');
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(()=>pending.length===5);await page.evaluate(()=>pending[4].reject(Error('PRIVATE-READ-ERROR')));await page.waitForFunction(()=>document.getElementById('error').textContent.includes('Could not read'));assert.equal((await page.locator('body').innerText()).includes('PRIVATE-'),false);
  await page.locator('#schedule-file').setInputFiles(file(text));await page.waitForFunction(()=>pending.length===6);await page.locator('#example').click();await page.evaluate(t=>pending[5].resolve(new TextEncoder().encode(t).buffer),text);assert.equal(await page.locator('#schedule').inputValue(),original);assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
test('empty CSV template download is explicit and leaves input empty',async()=>{
 const {browser,page}=await session();page.setDefaultTimeout(3000);
 try {await page.goto(URL);const template=await download(page,'#template');assert.equal(template,header+'\r\n');assert.equal(await page.locator('#schedule').inputValue(),'');}finally{await browser.close();}
});
test('every paged pair, row evidence and exact room filtering',async()=>{
 const {browser,page,errors}=await session();page.setDefaultTimeout(3000);
 try {
  await page.goto(URL);
  const rows=Array.from({length:16},(_,i)=>`North,E${i},2026-12-01T09:00Z,2026-12-01T10:00Z,0,0`);
  rows.push('north,Other,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0');
  await page.locator('#schedule').fill([header,...rows].join('\n'));await page.locator('#scope').check();await page.locator('#review').click();
  assert.equal(await page.locator('#pairs > details').count(),100);assert.match(await page.locator('#pair-count').innerText(),/of 120/);
  await page.locator('#pair-next').click();assert.equal(await page.locator('#pairs > details').count(),20);assert.match(await page.locator('#pair-page').innerText(),/Page 2 of 2/);assert.match(await page.locator('#pairs').innerText(),/Pair 120/);assert.equal(await page.locator('#pair-next').isDisabled(),true);
  const packet=JSON.parse(await download(page,'#download-json'));assert.equal(packet.conflicts.length,120);
  await page.locator('#room-filter').selectOption({label:'north'});assert.equal(await page.locator('#pairs > details').count(),0);await page.locator('#room-filter').selectOption({label:'North'});assert.equal(await page.locator('#pairs > details').count(),100);
  const many=[header,...Array.from({length:101},(_,i)=>`R${i},A,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0`)].join('\n');await page.locator('#schedule').fill(many);await page.locator('#review').click();await page.locator('.evidence > summary').click();assert.equal(await page.locator('#source-rows tr').count(),100);await page.locator('#row-next').click();assert.equal(await page.locator('#source-rows tr').count(),1);assert.match(await page.locator('#row-page').innerText(),/101–101 of 101/);await page.locator('#row-prev').click();assert.equal(await page.locator('#source-rows tr').count(),100);
  await page.locator('#schedule').fill([header,'<img src=x onerror=alert(1)>,=1+1,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0','<img src=x onerror=alert(1)>,@B,2026-12-01T09:30Z,2026-12-01T10:30Z,0,0'].join('\n'));await page.locator('#review').click();assert.equal(await page.locator('img').count(),0);assert.match(await page.locator('#pairs').innerText(),/<img/);assert.match(await download(page,'#download-csv'),/"'=1\+1"/);
  const dense=[header,...Array.from({length:142},(_,i)=>`N,E${i},2026-12-01T09:00Z,2026-12-01T10:00Z,0,0`)].join('\n');await page.locator('#schedule').fill(dense);await page.locator('#review').click();assert.match(await page.locator('#error').innerText(),/10,000/);assert.equal(await page.locator('#download-json').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),false);assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
test('failed file stays blocked across acknowledgement changes and Clear removes all label-bearing DOM',async()=>{
 const {browser,page}=await session();
 try {
  await page.goto(URL);await example(page);
  await page.locator('#schedule-file').setInputFiles(file('invalid'));await page.waitForFunction(()=>document.getElementById('error').textContent.includes('header'));
  await page.locator('#scope').uncheck();await page.locator('#scope').check();assert.equal(await page.locator('#review').isDisabled(),true,'acknowledgement cannot revive rejected file input');
  await page.locator('#example').click();await page.locator('#review').click();await page.locator('#clear').click();
  assert.equal(await page.locator('#room-filter').innerText(),'All rooms');assert.equal(await page.locator('#pairs').innerText(),'');assert.equal(await page.locator('#source-rows').innerText(),'');
 }finally{await browser.close();}
});
test('evidence column headings stay on one line rather than stacking letters',async()=>{
 const {browser,page}=await session(320);
 try {await page.goto(URL);await example(page);await page.locator('.evidence > summary').click();assert.equal(await page.locator('.evidence th').first().evaluate(e=>getComputedStyle(e).whiteSpace),'nowrap');}finally{await browser.close();}
});
for(const width of [1440,390,320])test(`keyboard review, complete downloads and local custody at ${width}px`,async()=>{
 const {browser,context,page,errors,requests}=await session(width);let downloads=0;page.on('download',()=>downloads++);
 try {
  assert.equal((await page.goto(URL)).status(),200,'tool page exists');
  assert.equal(await page.locator('#schedule').inputValue(),'');assert.equal(await page.locator('#review').isDisabled(),true);
  await page.keyboard.press('Tab');assert.equal(await page.locator('.skip').evaluate(e=>e===document.activeElement),true);await page.keyboard.press('Enter');await page.keyboard.press('Tab');assert.equal(await page.locator('#schedule').evaluate(e=>e===document.activeElement),true);
  await page.screenshot({path:path.join(evidence,`empty-${width}.png`),fullPage:true});
  await page.locator('header a').focus();assert.equal(await page.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  await example(page);assert.equal(await page.locator('#results-heading').evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.locator('#pairs > details').count(),2);assert.match(await page.locator('#summary').innerText(),/Meeting overlaps: 1/);assert.match(await page.locator('#summary').innerText(),/Buffer-only: 1/);assert.equal(downloads,0);
  await page.locator('#pairs > details').first().locator('summary').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#pairs > details').first().getAttribute('open'),'');
  assert.match(await page.locator('#pairs').innerText(),/2026-12-01T09:50Z/);
  const json=await download(page,'#download-json'),packet=JSON.parse(json);assert.equal(packet.schemaVersion,1);assert.equal(packet.toolVersion,'1.0.0');assert.equal(packet.rows.length,3);assert.equal(packet.conflicts.length,2);
  const csv=await download(page,'#download-csv');assert.match(csv,/"phase"/);await writeFile(path.join(evidence,`packet-${width}.json`),json);await writeFile(path.join(evidence,`packet-${width}.csv`),csv);
  await page.locator('#kind-filter').selectOption('buffer-only');assert.equal(await page.locator('#pairs > details').count(),1);await page.locator('#kind-filter').selectOption('all');
  await page.locator('#pairs > details').first().locator('summary').click();await page.locator('.evidence > summary').click();
  const sourceTable=page.locator('.evidence .table-wrap');await sourceTable.focus();await page.keyboard.press('ArrowRight');if(await sourceTable.evaluate(e=>e.scrollWidth>e.clientWidth))await page.waitForFunction(()=>document.querySelector('.evidence .table-wrap').scrollLeft>0);
  // Allow Chromium's native keyboard-scroll animation to settle before resetting the capture position.
  await page.waitForTimeout(300);
  await page.locator('#pairs > details').nth(1).locator('summary').click();await sourceTable.evaluate(e=>e.scrollTo({left:0,behavior:'instant'}));assert.equal(await sourceTable.evaluate(e=>e.scrollLeft),0);
  await page.waitForFunction(()=>document.querySelector('.evidence .table-wrap').scrollLeft===0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(evidence,`review-${width}.png`),fullPage:true});
  await page.locator('#schedule').fill('invalid');assert.equal(await page.locator('#download-json').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),false);assert.match(await page.locator('#error').innerText(),/header/);
  await example(page);await page.locator('#scope').uncheck();assert.equal(await page.locator('#download-csv').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);assert.deepEqual(await context.cookies(),[]);assert.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);assert.deepEqual(await page.evaluate(()=>navigator.serviceWorker.getRegistrations().then(x=>x.map(r=>r.scope))),[]);
  assert.deepEqual([...new Set(requests)].sort(),[URL,URL+'app.mjs',URL+'core.mjs',URL+'style.css'].sort());
  await page.locator('#clear').click();assert.equal(await page.locator('#schedule').inputValue(),'');assert.equal(await page.locator('#scope').isChecked(),false);assert.equal(await page.locator('#schedule-file').inputValue(),'');
  await page.reload();assert.equal(await page.locator('#schedule').inputValue(),'');assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
