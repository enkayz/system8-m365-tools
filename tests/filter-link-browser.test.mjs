import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const target=process.env.FILTER_LINK_TOOL_URL;
const evidence=process.env.FILTER_LINK_EVIDENCE_DIR;
assert.ok(target,'FILTER_LINK_TOOL_URL required');assert.ok(evidence && isAbsolute(evidence),'fresh absolute FILTER_LINK_EVIDENCE_DIR required');
await mkdir(evidence,{recursive:false});
const executablePath=process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
async function open(t,width=1440){
 const b=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});t.after(()=>b.close());
 const page=await b.newPage({viewport:{width,height:1000},acceptDownloads:true});page.setDefaultTimeout(4000);
 page.audit={requests:[],errors:[],storage:[]};page.on('request',r=>page.audit.requests.push(r.url()));page.on('pageerror',e=>page.audit.errors.push(e.message));
 await page.exposeFunction('storageAttempt',s=>page.audit.storage.push(s));
 await page.addInitScript(()=>{for(const name of ['getItem','setItem','removeItem','clear'])Storage.prototype[name]=function(){window.storageAttempt(name);throw Error('storage forbidden');};indexedDB.open=()=>{window.storageAttempt('indexedDB');throw Error('storage forbidden');};});
 await page.addInitScript(()=>{window.blobAudit={created:[],revoked:[]};const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const u=create(b);window.blobAudit.created.push(u);return u;};URL.revokeObjectURL=u=>{window.blobAudit.revoked.push(u);return revoke(u);};});
 await page.goto(target);return page;
}
async function checkAudit(p){await p.waitForFunction(()=>window.blobAudit.created.length===window.blobAudit.revoked.length);assert.deepEqual(await p.evaluate(()=>window.blobAudit.created),await p.evaluate(()=>window.blobAudit.revoked));assert.deepEqual(p.audit.errors,[]);assert.deepEqual(p.audit.storage,[]);for(const u of p.audit.requests)assert.ok([target,new URL('style.css',target).href,new URL('app.mjs',target).href,new URL('core.mjs',target).href].includes(u),u);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
for(const width of [320,390,1440])test(`form → named presets → review → edit invalidation → clear at ${width}`,async t=>{
 const p=await open(t,width);assert.equal(await p.locator('h1').count(),1,'tool UI is present');
 assert.equal(await p.locator('.preset').count(),1);assert.equal(await p.locator('.condition').count(),1);assert.equal(await p.locator('#base-url').inputValue(),'');
 await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.className),'skip');await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>getComputedStyle(document.activeElement).outlineColor),'rgb(255, 255, 255)');
 await p.locator('#review').click();assert.match(await p.locator('#error').innerText(),/clean HTTPS/);
 await p.locator('#base-url').fill('https://example.sharepoint.com/sites/Operations/Lists/Tasks/AllItems.aspx');
 await p.locator('[data-key="name"]').fill('Open work');await p.locator('[data-key="field"]').fill('Title');await p.locator('[data-key="value"]').fill('Café & + % ? # 日本語');
 await p.getByRole('button',{name:'Add condition',exact:true}).click();await p.locator('[data-key="field"]').nth(1).fill('Complete');await p.locator('[data-key="type"]').nth(1).selectOption('boolean');await p.locator('[data-key="value"]').nth(1).selectOption('0');
 await p.locator('#add-preset').click();await p.locator('[data-key="name"]').nth(1).fill('Other');await p.locator('[data-key="field"]').nth(2).fill('Status');await p.locator('[data-key="value"]').nth(2).fill('Ready');
 await p.locator('#review').click();assert.equal(await p.locator('.result').count(),2);assert.equal(await p.evaluate(()=>document.activeElement.id),'results-heading');
 const link=await p.locator('.link-output').first().inputValue();assert.equal(new URL(link).searchParams.get('FilterValue1'),'Café & + % ? # 日本語');assert.equal(new URL(link).searchParams.get('FilterValue2'),'0');
 assert.equal(await p.locator('#download-json').isEnabled(),true);
 await p.screenshot({path:join(evidence,`review-${width}.png`),fullPage:true});
 await p.locator('[data-key="value"]').first().fill('Edited');assert.equal(await p.locator('#results').isVisible(),false);assert.equal(await p.locator('#download-json').isDisabled(),true);assert.equal(await p.locator('.result').count(),0);
 await p.getByRole('button',{name:'Remove condition',exact:true}).first().click();assert.equal(await p.locator('.condition').count(),2);
 await p.getByRole('button',{name:'Remove preset',exact:true}).last().click();assert.equal(await p.locator('.preset').count(),1);
 await p.locator('#clear').click();assert.equal(await p.locator('#base-url').inputValue(),'');assert.equal(await p.locator('[data-key="value"]').inputValue(),'');assert.equal(await p.locator('#download-json').isDisabled(),true);assert.equal(await p.evaluate(()=>document.activeElement.id),'base-url');
 await p.screenshot({path:join(evidence,`blank-${width}.png`),fullPage:true});await checkAudit(p);await writeFile(join(evidence,`audit-${width}.json`),JSON.stringify(p.audit,null,2));
});

for(const width of [320,390,1440])test(`downloads, resume, copy fallback and atomic asynchronous import at ${width}`,async t=>{
 const p=await open(t,width);assert.equal(await p.locator('#example').count(),1,'explicit synthetic example control exists');
 await p.locator('#example').click();assert.match(await p.locator('#edit-status').innerText(),/synthetic/i);await p.locator('#review').click();
 const original=await p.locator('.link-output').first().inputValue();const files={};
 for(const kind of ['txt','json','csv']){const event=p.waitForEvent('download');await p.locator('#download-'+kind).click();const d=await event;const path=join(evidence,`${width}-${d.suggestedFilename()}`);await d.saveAs(path);files[kind]=await readFile(path,'utf8');}
 assert.ok(files.txt.includes(original));assert.ok(files.csv.includes(original));const pack=JSON.parse(files.json);assert.equal(pack.schema,'system8.sharepoint-filter-link-pack');assert.equal(pack.presets.length,2);
 await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied');}},configurable:true}));
 await p.getByRole('button',{name:'Copy link',exact:true}).first().click();assert.match(await p.locator('#copy-status').innerText(),/Ctrl\+C|Command\+C/);assert.equal(await p.locator('.link-output').first().evaluate(n=>n.selectionEnd-n.selectionStart),original.length);
 await p.locator('#clear').click();await p.locator('#import-file').setInputFiles({name:'resume.json',mimeType:'application/json',buffer:Buffer.from(files.json)});await p.waitForFunction(()=>document.getElementById('edit-status').textContent.includes('Imported'));assert.equal(await p.locator('.preset').count(),2);assert.equal(await p.locator('#download-json').isDisabled(),true);await p.locator('#review').click();assert.equal(await p.locator('.link-output').first().inputValue(),original);
 // Imported output URLs and unknown fields cannot be trusted or retained.
 const bad={...pack,results:[{url:'https://evil.example'}]};await p.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))});await p.waitForFunction(()=>document.getElementById('error').textContent.includes('unexpected'));assert.equal(await p.locator('.result').count(),0);assert.equal(await p.locator('#download-json').isDisabled(),true);
 await p.locator('#import-file').setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.alloc(1048577,32)});await p.waitForFunction(()=>document.getElementById('error').textContent.includes('1 MiB'));
 // Delay real file reads, then invalidate with an edit, clear, and replacement upload.
 await p.evaluate(()=>{const text=File.prototype.text;window.releases=[];File.prototype.text=function(){if(this.name==='slow.json')return new Promise((resolve,reject)=>window.releases.push(()=>text.call(this).then(resolve,reject)));return text.call(this);};});
 for(const action of ['edit','clear','replace']){
  await p.locator('#example').click();await p.locator('#review').click();
  await p.locator('#import-file').setInputFiles({name:'slow.json',mimeType:'application/json',buffer:Buffer.from(files.json)});await p.waitForFunction(()=>window.releases.length===1);assert.equal(await p.locator('.result').count(),0);assert.equal(await p.locator('#download-json').isDisabled(),true);
  if(action==='edit')await p.locator('#base-url').fill('https://changed.sharepoint.com/Lists/Work/AllItems.aspx');
  if(action==='clear')await p.locator('#clear').click();
  if(action==='replace'){const replacement=structuredClone(pack);replacement.presets[0].name='Replacement';await p.locator('#import-file').setInputFiles({name:'new.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(replacement))});await p.waitForFunction(()=>document.querySelector('[data-key="name"]').value==='Replacement');}
  await p.evaluate(async()=>{await window.releases.shift()();await new Promise(r=>setTimeout(r,30));});
  if(action==='edit')assert.match(await p.locator('#base-url').inputValue(),/changed/);
  if(action==='clear')assert.equal(await p.locator('#base-url').inputValue(),'');
  if(action==='replace')assert.equal(await p.locator('[data-key="name"]').first().inputValue(),'Replacement');
 }
 await p.locator('#review').click();await p.screenshot({path:join(evidence,`handoff-${width}.png`),fullPage:true});await checkAudit(p);await writeFile(join(evidence,`handoff-audit-${width}.json`),JSON.stringify(p.audit,null,2));
});

test('malicious literals stay text, oversized links have no copy action, successful copy is generation-guarded',async t=>{
 const p=await open(t);await p.locator('#example').click();await p.locator('[data-key="name"]').first().fill('<img src=x onerror=alert(1)>');await p.locator('[data-key="value"]').first().fill('<script>alert(1)</script> & + % ? #');await p.locator('#review').click();
 assert.equal(await p.locator('#results img,#results script').count(),0);assert.match(await p.locator('.result h3').first().innerText(),/^<img/);
 await p.evaluate(()=>{window.copied='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}},configurable:true});});await p.getByRole('button',{name:'Copy link',exact:true}).first().click();assert.match(await p.locator('#copy-status').innerText(),/copied/);assert.equal(await p.evaluate(()=>window.copied),await p.locator('.link-output').first().inputValue());
 await p.evaluate(()=>{navigator.clipboard.writeText=()=>new Promise(resolve=>window.finishCopy=resolve);});await p.getByRole('button',{name:'Copy link',exact:true}).first().click();await p.locator('[data-key="name"]').first().fill('Edited');await p.evaluate(()=>window.finishCopy());assert.equal(await p.locator('#copy-status').innerText(),'');assert.equal(await p.locator('.result').count(),0);
 await p.locator('[data-key="value"]').first().fill('日'.repeat(500));await p.locator('#review').click();assert.match(await p.locator('.result').first().innerText(),/2000/);assert.equal(await p.locator('.result').first().locator('.link-output,button').count(),0);assert.equal(await p.locator('.result').nth(1).locator('.link-output').count(),1);await checkAudit(p);
});
