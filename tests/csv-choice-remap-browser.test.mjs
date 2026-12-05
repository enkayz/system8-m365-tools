import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {parseCSV,resumeJSON} from '../public/tools/csv-choice-remap/core.mjs';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const URL=process.env.CSV_CHOICE_TOOL_URL,evidence=process.env.CSV_CHOICE_EVIDENCE_DIR;
assert.ok(URL,'CSV_CHOICE_TOOL_URL is required');assert.ok(evidence&&path.isAbsolute(evidence),'CSV_CHOICE_EVIDENCE_DIR must be absolute');await mkdir(evidence,{recursive:true});
async function session(width=1440){const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});const context=await browser.newContext({viewport:{width,height:1000},acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(3000);const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.goto(URL);return {browser,page,context,errors,requests};}
async function download(page,id){const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;assert.equal(await d.failure(),null);return readFile(await d.path(),'utf8');}
const file=(text,name='synthetic.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
test('blank input to exact decisions and reviewed complete downloads, then clear',async()=>{
 const {browser,page,errors,requests}=await session();try{
 assert.equal(await page.locator('#source').inputValue(),'');assert.equal(await page.locator('#mapping').isVisible(),false);assert.equal(await page.locator('#download-json').isDisabled(),true);
 await page.locator('#example').click();await page.locator('#read').click();await page.locator('#column').selectOption('1');
 assert.equal(await page.locator('.decision').count(),4);assert.match(await page.locator('#remaining').innerText(),/4 unresolved/);
 for(const select of await page.locator('.decision').all())await select.selectOption('keep');
 await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),true);
 const packet=JSON.parse(await download(page,'#download-json'));assert.equal(packet.results.rows.length,5);assert.equal(packet.results.changed,0);
 assert.match(await download(page,'#download-csv'),/Original: Item/);
 await page.locator('#clear').click();assert.equal(await page.locator('#source').inputValue(),'');assert.equal(await page.locator('#page-status').innerText(),'');assert.equal(await page.locator('#mapping-rows').innerText(),'');assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#download-json').isDisabled(),true);
 assert.deepEqual(errors,[]);assert.equal(requests.every(u=>u.startsWith(new globalThis.URL(URL).origin)),true);
 }finally{await browser.close();}
});
for(const width of [320,390,1440])test(`${width}px complete remap, merge acknowledgement, paged exports, edit and keyboard`,async()=>{
 const {browser,page,errors}=await session(width);try{
 await page.screenshot({path:path.join(evidence,`initial-${width}.png`),fullPage:true});
 await page.keyboard.press('Tab');assert.equal(await page.locator('.skip').evaluate(e=>e===document.activeElement),true);await page.keyboard.press('Enter');assert.equal(await page.locator('#main').evaluate(e=>e===document.activeElement),true);
 const states=['A','B','',' '];const csv=['Item,State',...Array.from({length:55},(_,i)=>`${i===0?' =1+1':'Item '+i},${states[i%4]}`)].join('\n');
 await page.locator('#source').fill(csv);await page.locator('#read').click();await page.locator('#column').selectOption('1');
 await page.locator('.decision').nth(0).selectOption('map');await page.locator('.target').nth(0).fill('B');
 await page.locator('.decision').nth(1).selectOption('map');await page.locator('.target').nth(1).fill('C');
 await page.locator('.decision').nth(2).selectOption('blank');await page.locator('.decision').nth(3).selectOption('blank');
 await page.locator('#review').click();assert.match(await page.locator('#mapping').innerText(),/Scroll.*horizontally/);assert.doesNotMatch(await page.locator('#summary').innerText(),/1 merge groups/);assert.equal(await page.locator('#merge-section').isVisible(),true);assert.match(await page.locator('#merges').innerText(),/" "/);assert.equal(await page.locator('#download-json').isDisabled(),true);
 await page.locator('#merge-ack').check();assert.equal(await page.locator('#review-rows tr').count(),50);await page.locator('#next').click();assert.equal(await page.locator('#review-rows tr').count(),5);
 const packet=JSON.parse(await download(page,'#download-json'));assert.equal(packet.results.rows.length,55);assert.equal(packet.results.rows[0][1],'B');assert.equal(packet.results.rows[1][1],'C');assert.equal(packet.sourceCSV,csv);
 const audit=await download(page,'#download-csv');assert.match(audit,/"' =1\+1"/);assert.match(audit,/Item 54/);const auditRows=parseCSV(audit).rows;assert.equal(auditRows.length,55);assert.equal(auditRows.at(-1)[0],'56');assert.deepEqual(resumeJSON(JSON.stringify(packet)),packet);await writeFile(path.join(evidence,`synthetic-handoff-${width}.json`),JSON.stringify(packet,null,2));await writeFile(path.join(evidence,`synthetic-audit-${width}.csv`),audit);
 if(width<600){
  for(const [section,name] of [['#mapping','mapping'],['#results','rows']]){
   const region=page.locator(`${section} .table-wrap`);await region.evaluate(e=>{e.scrollLeft=0;});await region.screenshot({path:path.join(evidence,`${name}-left-${width}.png`)});await region.hover();await page.mouse.wheel(700,0);await page.waitForFunction(sel=>document.querySelector(sel).scrollLeft>0,`${section} .table-wrap`);await region.screenshot({path:path.join(evidence,`${name}-right-${width}.png`)});
  }
 }
 await page.screenshot({path:path.join(evidence,`review-${width}.png`),fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.locator('#merge-ack').uncheck();assert.equal(await page.locator('#download-csv').isDisabled(),true);await page.locator('#merge-ack').check();
 await page.locator('#back').click();assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('.target').nth(0).inputValue(),'B');assert.equal(await page.locator('#download-json').isDisabled(),true);
 await page.locator('#review').click();await page.locator('#merge-ack').check();await page.locator('.target').nth(0).fill('Changed');assert.equal(await page.locator('#results').isVisible(),false);
 await page.locator('#review').click();await page.locator('#source').fill('A\nx');assert.equal(await page.locator('#mapping').isVisible(),false);assert.equal(await page.locator('#download-json').isDisabled(),true);
 await page.locator('#read').click();await page.locator('#column').selectOption('0');assert.equal(await page.locator('.decision').inputValue(),'');
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('UTF-8 files, lossless resume, failed imports and delayed reads never restore stale data',async()=>{
 const {browser,page,errors}=await session();try{
 const csv='Name,State\r\n"<img src=x onerror=alert(1)>\r\nline",A\r\nBeta,B\r\n',visibleCSV=csv.replaceAll('\r\n','\n');
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(t=>document.getElementById('source').value===t,visibleCSV);
 await page.locator('#read').click();await page.locator('#column').selectOption('1');for(const s of await page.locator('.decision').all())await s.selectOption('keep');await page.locator('#review').click();const json=await download(page,'#download-json');
 assert.equal(JSON.parse(json).sourceCSV,csv);assert.equal(JSON.parse(json).results.rows[0][0],'<img src=x onerror=alert(1)>\r\nline');assert.equal(await page.locator('img').count(),0);
 await page.locator('#clear').click();await page.locator('.resume > summary').click();await page.locator('#resume-file').setInputFiles(file(json,'handoff.json'));await page.waitForFunction(()=>document.querySelectorAll('.decision').length===2);
 assert.equal(await page.locator('#source').inputValue(),visibleCSV);assert.equal(await page.locator('#results').isVisible(),false);assert.equal(await page.locator('#download-json').isDisabled(),true);await page.locator('#review').click();assert.deepEqual(JSON.parse(await download(page,'#download-json')),JSON.parse(json));
 for(const [payload,pattern] of [[file('A\nx','wrong.txt'),/\.csv/],[file('A\nx'.repeat(400000)),/1 MiB/],[{name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from([0xc3,0x28])},/UTF-8/],[file('A,B\nx'),/same number/],[file('{"token":"secret"}','bad.json'),/structure/]]){
  const target=payload.name.endsWith('.json')?'#resume-file':'#csv-file';await page.locator(target).setInputFiles(payload);await page.waitForFunction(()=>document.getElementById('error').textContent.length>0);assert.match(await page.locator('#error').innerText(),pattern);assert.equal(await page.locator('#source').inputValue(),visibleCSV);assert.equal(await page.locator('#download-json').isDisabled(),true);
 }
 await page.locator('#source').fill('A\nx');await page.locator('#read').click();await page.locator('#column').selectOption('0');
 await page.evaluate(()=>{globalThis.pending=[];File.prototype.arrayBuffer=function(){return new Promise((resolve,reject)=>pending.push({resolve,reject}));};});
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(()=>pending.length===1);assert.equal(await page.locator('#read').isDisabled(),true);
 await page.locator('#source').fill('A\npasted');await page.evaluate(t=>pending[0].resolve(new TextEncoder().encode(t).buffer),csv);assert.equal(await page.locator('#source').inputValue(),'A\npasted');
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(()=>pending.length===2);await page.locator('#clear').click();await page.evaluate(t=>pending[1].resolve(new TextEncoder().encode(t).buffer),csv);assert.equal(await page.locator('#source').inputValue(),'');assert.equal(await page.locator('#mapping').isVisible(),false);
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(()=>pending.length===3);await page.locator('#csv-file').setInputFiles(file('A\nnew','new.csv'));await page.waitForFunction(()=>pending.length===4);await page.evaluate(()=>pending[3].resolve(new TextEncoder().encode('A\nnew').buffer));await page.waitForFunction(()=>document.getElementById('source').value==='A\nnew');await page.evaluate(()=>pending[2].reject(Error('PRIVATE-OLD')));assert.equal(await page.locator('#error').innerText(),'');
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(()=>pending.length===5);await page.evaluate(()=>pending[4].reject(Error('PRIVATE-ERROR')));await page.waitForFunction(()=>document.getElementById('error').textContent.includes('Could not read'));assert.equal((await page.locator('body').innerText()).includes('PRIVATE-'),false);assert.equal(await page.locator('#source').inputValue(),'A\nnew');
 await page.locator('#csv-file').setInputFiles(file(csv));await page.waitForFunction(()=>pending.length===6);await page.locator('#example').click();await page.evaluate(t=>pending[5].resolve(new TextEncoder().encode(t).buffer),csv);assert.match(await page.locator('#source').inputValue(),/Alpha/);
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
