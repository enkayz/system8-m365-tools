import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url);
let pw,builderFallback=false;try {pw=require(process.env.PLAYWRIGHT_MODULE||'playwright');}catch(e){if(process.env.PLAYWRIGHT_MODULE)throw e;pw=require('/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');builderFallback=true;}
const {chromium}=pw;
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE || (builderFallback?'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell':undefined);
const url=process.env.HANDOFF_TOOL_URL,evidence=process.env.HANDOFF_EVIDENCE_DIR;
assert.ok(url,'HANDOFF_TOOL_URL required');assert.ok(evidence&&path.isAbsolute(evidence),'fresh absolute HANDOFF_EVIDENCE_DIR required');
await mkdir(evidence,{recursive:false});
async function session(width=1440){
 const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});
 const context=await browser.newContext({viewport:{width,height:1000},acceptDownloads:true});const page=await context.newPage(),errors=[],requests=[];page.setDefaultTimeout(3000);
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));return {browser,context,page,errors,requests};
}
async function example(page){await page.locator('#example').click();await page.locator('#review').click();}
async function download(page,id){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
test('empty editor requires real values, reviews a full local workback and focuses useful errors',async()=>{
 const {browser,page,errors}=await session();let downloads=0;page.on('download',()=>downloads++);
 try {
  assert.equal((await page.goto(url)).status(),200);
  assert.equal(await page.locator('#title').inputValue(),'');assert.equal(await page.locator('#deadline').inputValue(),'');assert.equal(await page.locator('.stage').count(),1);
  assert.equal(await page.locator('#stage-0-label').inputValue(),'');assert.equal(await page.locator('#stage-0-days').inputValue(),'1');assert.equal(await page.locator('.weekdays input:checked').count(),5);
  await page.locator('#review').click();assert.match(await page.locator('#error').innerText(),/1–80/);assert.equal(await page.locator('#title').evaluate(e=>e===document.activeElement),true);
  await page.locator('#title').fill('Actual project');await page.locator('#deadline').fill('2026-12-07');await page.locator('#stage-0-label').fill('Preparation');await page.locator('#stage-0-days').fill('2');await page.locator('#review').click();
  assert.equal(await page.locator('#results').isVisible(),true);assert.match(await page.locator('#summary').innerText(),/2026-12-03/);assert.match(await page.locator('#stage-results').innerText(),/2026-12-04/);
  await page.locator('#stage-results details summary').click();assert.match(await page.locator('#stage-results').innerText(),/2026-12-06/);assert.match(await page.locator('#stage-results').innerText(),/non-working weekday/);
  assert.equal(await page.locator('#results-heading').evaluate(e=>e===document.activeElement),false); // focus moved to opened audit by click
  assert.equal(downloads,0);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('explicit exports contain complete review; ICS requires separate-calendar confirmation and stable reviewed identities',async()=>{
 const {browser,page}=await session();let downloads=0;page.on('download',()=>downloads++);
 try{
  await page.goto(url);for(const id of ['json','csv','ics'])assert.equal(await page.locator('#download-'+id).isDisabled(),true);
  assert.equal(await page.locator('#calendar-confirm').isDisabled(),true);
  await example(page);assert.equal(downloads,0);assert.equal(await page.locator('#download-ics').isDisabled(),true);
  const packet=JSON.parse(await download(page,'#download-json'));assert.equal(packet.stages.length,2);assert.equal(packet.schemaVersion,1);assert.equal(packet.stages[1].audit.length,7);
  assert.match(await download(page,'#download-csv'),/"skipped","non-working weekday; closure"/);
  await page.locator('#calendar-confirm').check();const ics=await download(page,'#download-ics');assert.equal(ics,await download(page,'#download-ics'));assert.equal(ics.split('BEGIN:VEVENT').length-1,4);assert.doesNotMatch(ics,/DTSTART;VALUE=DATE:20261209/);
  await writeFile(path.join(evidence,'review.json'),JSON.stringify(packet,null,2));await writeFile(path.join(evidence,'review.ics'),ics);
  await page.locator('#calendar-confirm').uncheck();assert.equal(await page.locator('#download-ics').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),true);
  await page.locator('#title').fill('Edited project');for(const id of ['json','csv','ics'])assert.equal(await page.locator('#download-'+id).isDisabled(),true);assert.equal(await page.locator('#calendar-confirm').isChecked(),false);
  await page.locator('#review').click();await page.locator('#calendar-confirm').check();assert.notEqual(await download(page,'#download-ics'),ics);
  await page.locator('[data-action=down]').first().click();for(const id of ['json','csv','ics'])assert.equal(await page.locator('#download-'+id).isDisabled(),true);
  await page.locator('#review').click();await page.locator('.stage details summary').first().click();await page.locator('#stage-0-closures').fill('2026-12-03');assert.equal(await page.locator('#download-json').isDisabled(),true);
  assert.match(await page.locator('#calendar-help').innerText(),/duplicate/i);assert.match(await page.locator('#calendar-help').innerText(),/not been tested/i);assert.match(await page.locator('#calendar-help').innerText(),/rollback/i);
 }finally{await browser.close();}
});
test('stage editing, reorder and every input invalidate review; Clear and labelled example are explicit',async()=>{
 const {browser,page}=await session();
 try{
  await page.goto(url);await example(page);assert.equal(await page.locator('.stage').count(),2);
  assert.equal(await page.locator('#results-heading').evaluate(e=>e===document.activeElement),true);
  for(const [selector,value] of [['#title','Changed'],['#deadline','2026-12-10'],['#stage-0-label','Changed stage'],['#stage-0-days','3']]){
   await page.locator(selector).fill(value);assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#stage-results').innerText(),'');await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),true);
  }
  await page.locator('#stage-0-day-6').check();assert.equal(await page.locator('#results').isVisible(),false);await page.locator('#review').click();
  await page.locator('.stage details summary').first().click();await page.locator('#stage-0-closures').fill('2026-12-01');assert.equal(await page.locator('#results').isVisible(),false);await page.locator('#review').click();
  await page.locator('[data-action=down]').first().click();assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#stage-1-label').inputValue(),'Changed stage');assert.equal(await page.locator('#stage-1-closures').inputValue(),'2026-12-01');
  await page.locator('[data-action=up]').nth(1).click();assert.equal(await page.locator('#stage-0-label').inputValue(),'Changed stage');
  await page.locator('#review').click();await page.locator('#add-stage').click();assert.equal(await page.locator('.stage').count(),3);assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#stage-2-label').evaluate(e=>e===document.activeElement),true);
  await page.locator('[data-action=remove]').nth(2).click();assert.equal(await page.locator('.stage').count(),2);
  for(let i=0;i<8;i++)await page.locator('#add-stage').click();assert.equal(await page.locator('#add-stage').isDisabled(),true);assert.equal(await page.locator('.stage').count(),10);
  await page.locator('#clear').click();assert.equal(await page.locator('#title').inputValue(),'');assert.equal(await page.locator('#deadline').inputValue(),'');assert.equal(await page.locator('.stage').count(),1);assert.equal(await page.locator('[data-action=remove]').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),false);
  await page.locator('#title').fill('Preserved');await page.locator('#deadline').fill('2026-02-29');await page.locator('#stage-0-label').fill('Stage');await page.locator('#review').click();assert.equal(await page.locator('#deadline').evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('#title').inputValue(),'Preserved');
  await page.locator('#deadline').fill('2026-12-07');await page.locator('.stage details summary').click();await page.locator('#stage-0-closures').fill('2026-02-29');await page.locator('#review').click();assert.equal(await page.locator('#stage-0-closures').evaluate(e=>e===document.activeElement),true);
 }finally{await browser.close();}
});
test('malformed date suffixes and oversized day tokens are not silently truncated into valid values',async()=>{
 const {browser,page}=await session();
 try {
  await page.goto(url);await example(page);await page.locator('#deadline').fill('2026-12-07junk');await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#deadline').inputValue(),'2026-12-07junk');assert.equal(await page.locator('#deadline').evaluate(e=>e===document.activeElement),true);
  await page.locator('#deadline').fill('2026-12-09');await page.locator('#stage-0-days').fill('300');await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#stage-0-days').inputValue(),'300');assert.match(await page.locator('#error').innerText(),/1–30/);
 }finally{await browser.close();}
});
test('oversized closure paste is rejected rather than truncated into a valid calendar',async()=>{
 const {browser,page}=await session();
 try {
  await page.goto(url);await example(page);await page.locator('.stage details summary').first().click();const text=Array(301).fill('2026-12-01').join('\n');await page.locator('#stage-0-closures').fill(text);await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#stage-0-closures').inputValue(),text);assert.match(await page.locator('#error').innerText(),/300/);assert.equal(await page.locator('#download-json').isDisabled(),true);
 }finally{await browser.close();}
});
test('project title matches full-height controls; narrow date audit is keyboard-scrollable',async()=>{
 const {browser,page}=await session(390);
 try {
  await page.goto(url);const box=await page.locator('#title').boundingBox(),date=await page.locator('#deadline').boundingBox();assert.ok(box.height>=44,'title needs a full-height control');assert.equal(box.width,date.width);
  await example(page);await page.locator('#stage-results details summary').first().click();const region=page.locator('.audit-wrap').first();await region.focus();await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('.audit-wrap').scrollLeft>0);assert.ok(await region.evaluate(e=>e.scrollWidth>e.clientWidth));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }finally{await browser.close();}
});
for(const width of [1440,390,320])test(`keyboard, malicious labels, complete downloads and local custody at ${width}px`,async()=>{
 const {browser,context,page,errors,requests}=await session(width);let downloads=0;page.on('download',()=>downloads++);
 try{
  await page.goto(url);await page.keyboard.press('Tab');assert.equal(await page.locator('.skip').evaluate(e=>e===document.activeElement),true);await page.keyboard.press('Enter');await page.keyboard.press('Tab');assert.equal(await page.locator('#title').evaluate(e=>e===document.activeElement),true);
  await page.locator('header a').focus();assert.equal(await page.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(evidence,`empty-${width}.png`),fullPage:true});
  await example(page);assert.equal(downloads,0);assert.equal(await page.locator('#results-heading').evaluate(e=>e===document.activeElement),true);
  const first=page.locator('#stage-results details summary').first();await first.focus();await page.keyboard.press('Enter');assert.equal(await first.locator('..').getAttribute('open'),'');
  await page.locator('#stage-results details summary').nth(1).click();await page.locator('#calendar-confirm').check();
  assert.equal(JSON.parse(await download(page,'#download-json')).stages.length,2);assert.match(await download(page,'#download-csv'),/"date"/);assert.equal((await download(page,'#download-ics')).split('BEGIN:VEVENT').length-1,4);
  await page.evaluate(()=>scrollTo(0,0));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(evidence,`review-${width}.png`),fullPage:true});
  await page.locator('#title').fill('<img src=x onerror=alert(1)>');await page.locator('#stage-0-label').fill('=1+1');await page.locator('#review').click();assert.equal(await page.locator('img').count(),0);assert.match(await page.locator('#summary').innerText(),/<img/);assert.match(await download(page,'#download-csv'),/"'=1\+1"/);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);assert.deepEqual(await context.cookies(),[]);assert.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);assert.deepEqual(await page.evaluate(()=>navigator.serviceWorker.getRegistrations().then(x=>x.map(r=>r.scope))),[]);
  assert.deepEqual([...new Set(requests)].sort(),[url,url+'app.mjs',url+'core.mjs',url+'style.css'].sort());
  await page.locator('#clear').click();assert.equal(await page.locator('#stage-results').innerText(),'');assert.equal(await page.locator('#summary').innerText(),'');assert.equal(await page.locator('#download-ics').isDisabled(),true);assert.equal(await page.locator('#calendar-confirm').isChecked(),false);assert.doesNotMatch(await page.locator('body').innerText(),/<img|=1\+1/);
  await page.reload();assert.equal(await page.locator('#title').inputValue(),'');assert.equal(await page.locator('#stage-0-label').inputValue(),'');assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
