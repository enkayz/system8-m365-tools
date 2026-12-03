import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidence=process.env.COPILOT_EVIDENCE_DIR||path.join(root,'receipts/copilot-studio-batch-20261203/settings-browser-'+Date.now());
const require=createRequire(import.meta.url);let pw,fallback=false;try{pw=require('playwright');}catch{pw=require('/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');fallback=true;}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://local');let p=path.join(root,'public',u.pathname);if(p.endsWith('/'))p+='index.html';if(!p.startsWith(path.join(root,'public')))throw Error();const b=await readFile(p);res.setHeader('Content-Type',p.endsWith('.mjs')?'text/javascript':p.endsWith('.css')?'text/css':'text/html');res.end(b);}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=process.env.COPILOT_ORIGIN||`http://127.0.0.1:${server.address().port}`;
const browser=await pw.chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||(fallback?'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell':undefined),args:['--no-sandbox','--disable-dev-shm-usage']});
async function download(page,id){const wait=page.waitForEvent('download');await page.locator(id).click();const d=await wait;assert.equal(await d.failure(),null);return JSON.parse(await readFile(await d.path(),'utf8'));}
try{
for(const width of [1440,390,320])for(const slug of ['copilot-deployment-settings','copilot-environment-review'])test(`${slug} real Chromium local editing, review, explicit export and invalidation at ${width}`,async()=>{
 const context=await browser.newContext({viewport:{width,height:1000},acceptDownloads:true});const page=await context.newPage();const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));let downloads=0;page.on('download',()=>downloads++);
 try{
 await page.goto(origin+'/tools/'+slug+'/');assert.equal(await page.locator('#example').count(),1);
 await page.keyboard.press('Tab');assert.equal(await page.locator('.skip').evaluate(e=>e===document.activeElement),true);
 await page.locator('header a').first().focus();assert.equal(await page.locator('header a').first().evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
 assert.equal(await page.locator('#download-json').isDisabled(),true);await page.locator('#example').click();await page.locator('#ack').check();await page.locator('#review').click();assert.equal(await page.locator('#results').isVisible(),true);assert.equal(downloads,0);
 const exported=await download(page,'#download-json');if(slug==='copilot-deployment-settings'){assert.ok(Array.isArray(exported.EnvironmentVariables));assert.equal('schemaVersion' in exported,false);}else{assert.equal(exported.schemaVersion,1);assert.equal(exported.environments.length,2);assert.ok((await download(page,'[data-native="0"]')).EnvironmentVariables);assert.ok((await download(page,'#download-matrix')).matrix);}
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,JSON.stringify(await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,x:scrollX,wide:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right+scrollX>innerWidth+1).map(e=>[e.tagName,e.id,e.className,e.getBoundingClientRect().width]).slice(0,20)}))));
 await mkdir(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,`${slug}-${width}.png`),fullPage:true});
 await page.locator('[data-field="Value"]').first().fill('=1+1 <img src=x onerror=alert(1)>');assert.equal(await page.locator('#download-json').isDisabled(),true);assert.equal(await page.locator('#results').isVisible(),false);await page.locator('#review').click();assert.equal(await page.locator('img').count(),0);
 await page.locator('[data-action="add-variable"]').first().click();assert.equal(await page.locator('#download-json').isDisabled(),true);await page.locator('[data-action="remove-row"]').last().click();
 await page.locator('#clear').click();assert.equal(await page.locator('#ack').isChecked(),false);assert.equal(await page.locator('#download-json').isDisabled(),true);assert.equal(await page.locator('#paste').inputValue(),'');
 await page.locator('details').first().locator('summary').click();await page.locator('#paste').fill('{"__proto__":{}}');await page.locator('#import-paste').click();assert.match(await page.locator('#error').innerText(),/unsafe|required|fields/i);
 assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);assert.deepEqual(await context.cookies(),[]);assert.equal(requests.every(u=>u.startsWith(origin+'/tools/')),true);assert.deepEqual(errors,[]);
 }finally{await context.close();}
});
}finally{await new Promise(r=>setTimeout(r,0));}
for(const slug of ['copilot-deployment-settings','copilot-environment-review'])test(`${slug} file imports, malformed/oversize rejection, stale asynchronous read protection`,async()=>{
 const page=await browser.newPage();page.setDefaultTimeout(4000);try{
 await page.goto(origin+'/tools/'+slug+'/');await page.locator('#example').click();await page.locator('#ack').check();await page.locator('#review').click();const fixture=await download(page,'#download-json');
 await page.locator('details').first().locator('summary').click();await page.locator('#file').setInputFiles({name:'draft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('JSON imported'));assert.equal(await page.locator('#ack').isChecked(),false);await page.locator('#ack').check();await page.locator('#review').click();assert.deepEqual(await download(page,'#download-json'),fixture);
 await page.locator('#file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{')});assert.equal(await page.locator('#download-json').isDisabled(),true);await page.waitForFunction(()=>document.querySelector('#error').textContent.length>0);
 await page.locator('#file').setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.alloc(1048577,32)});assert.match(await page.locator('#error').innerText(),/1 MiB/);
 for(const action of ['clear','example','edit']){
 await page.locator('#example').click();await page.evaluate(()=>{File.prototype.text=function(){return new Promise(resolve=>window.finishRead=()=>resolve(window.delayedFixture));};});await page.evaluate(x=>window.delayedFixture=JSON.stringify(x),fixture);
 await page.locator('#file').setInputFiles({name:'slow.json',mimeType:'application/json',buffer:Buffer.from('{}')});await page.waitForFunction(()=>typeof window.finishRead==='function');
 if(action==='edit')await page.locator('[data-field="Value"]').first().fill('Preserved edit');else await page.locator('#'+action).click();await page.evaluate(()=>window.finishRead());await page.waitForTimeout(30);
 if(action==='clear')assert.equal(await page.locator('[data-field="Value"]').count(),0);else if(action==='edit')assert.equal(await page.locator('[data-field="Value"]').first().inputValue(),'Preserved edit');else assert.equal(await page.locator('[data-field="Value"]').first().inputValue(),'Test');assert.equal(await page.locator('#download-json').isDisabled(),true);
 }
 }finally{await page.close();}
});
after(async()=>{await browser.close();await new Promise(r=>server.close(r));});
