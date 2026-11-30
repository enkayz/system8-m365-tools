import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const origin=process.env.PURVIEW_ORIGIN||'http://127.0.0.1:3391';
const evidence=resolve(process.env.PURVIEW_EVIDENCE_DIR||`receipts/purview-batch-20261130/shell-browser-${Date.now()}`);
const spec=JSON.parse(await readFile(new URL('./purview-fixtures.json',import.meta.url),'utf8'));

function decodeCSV(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
 else if(c===','&&!quoted){row.push(cell);cell='';}
 else if(c==='\r'&&!quoted&&text[i+1]==='\n'){row.push(cell);rows.push(row);row=[];cell='';i++;}
 else cell+=c;}
 row.push(cell);rows.push(row);const [, ...data]=rows;let root;
 for(const [,path,raw,type,protectedCell] of data){let value=protectedCell==='true'?raw.slice(1):raw;
  if(type==='array')value=[];else if(type==='object')value={};else if(type!=='string')value=JSON.parse(value);
  if(path===''){root=value;continue;}const parts=path.slice(1).split('/').map(k=>k.replaceAll('~1','/').replaceAll('~0','~'));let parent=root;for(const k of parts.slice(0,-1))parent=parent[k];Object.defineProperty(parent,parts.at(-1),{value,enumerable:true,writable:true,configurable:true});
 }return root;
}
async function download(page,label){const waiting=page.waitForEvent('download');await page.getByRole('button',{name:label,exact:true}).click();const d=await waiting;return readFile(await d.path(),'utf8');}
test('ten tools desktop/mobile local workflow and custody',async t=>{
 await mkdir(evidence,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});t.after(()=>browser.close());
 for(const width of [1440,390])for(const tool of spec.tools)await t.test(`${tool.slug} ${width}`,async()=>{
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600,acceptDownloads:true});
  const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[],requests=[],logs=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>logs.push(m.text()));page.on('request',r=>requests.push({url:r.url(),method:r.method(),body:r.postData()}));
  await page.goto(`${origin}/tools/${tool.slug}/`);
  await page.getByRole('heading',{name:tool.name,exact:true}).waitFor();
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'solid');
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineColor),'rgb(255, 255, 255)');
  const input=page.getByLabel('Worksheet JSON',{exact:true});
  assert.equal(await input.inputValue(),'');assert.equal(await page.getByRole('button',{name:'Download JSON',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Load synthetic example',exact:true}).click();assert.deepEqual(JSON.parse(await input.inputValue()),tool.example);
  await page.getByRole('button',{name:'Review worksheet',exact:true}).click();
  await page.getByRole('button',{name:'Download JSON',exact:true}).waitFor({state:'visible'});
  assert.ok(await page.getByText('Scroll horizontally to view all columns.',{exact:true}).count());
  const packet=JSON.parse(await download(page,'Download JSON'));
  assert.deepEqual(packet.input,tool.example);assert.ok(Array.isArray(packet.result.rows));assert.equal(packet.tool,tool.slug);
  const csv=await download(page,'Download CSV');assert.ok(csv.includes('recordType,path,value'));assert.ok(csv.includes('/input/'));assert.deepEqual(decodeCSV(csv),packet);
  const schema=JSON.parse(await download(page,'Download input schema'));assert.deepEqual(schema,tool.input_schema);
  assert.ok(await page.getByText('Downloads contain internal policy metadata',{exact:false}).count());
  await page.screenshot({path:`${evidence}/${tool.slug}-${width}.png`,fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  if(width===390)assert.ok(await page.locator('#results > .table-scroll').evaluate(e=>{if(e.scrollWidth<=e.clientWidth)return true;e.scrollLeft=200;return e.scrollLeft>0;}));
  await input.fill('{}');assert.equal(await page.getByRole('button',{name:'Download JSON',exact:true}).isDisabled(),true);
  await input.fill('{"x":1,"x":2}');await page.getByRole('button',{name:'Review worksheet',exact:true}).click();assert.ok(await page.getByRole('alert').innerText());assert.equal(await input.inputValue(),'{"x":1,"x":2}');
  await page.getByLabel('Import worksheet JSON',{exact:true}).setInputFiles({name:'worksheet.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tool.example))});
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Local file loaded.'));
  await page.getByRole('button',{name:'Review worksheet',exact:true}).click();assert.deepEqual(JSON.parse(await download(page,'Download JSON')).input,tool.example);
  await page.getByRole('button',{name:'Clear',exact:true}).click();assert.equal(await input.inputValue(),'');assert.equal(await page.getByRole('button',{name:'Download CSV',exact:true}).isDisabled(),true);
  if(tool.slug==='dlp-scope-matrix'){
   const hostile='<img src=x onerror="window.__xss=1">';const attack=structuredClone(tool.example);attack.requirements[0].id=hostile;attack.policies[0].id='=SUM(1,1)';
   await input.fill(JSON.stringify(attack));await page.getByRole('button',{name:'Review worksheet',exact:true}).click();
   assert.deepEqual(JSON.parse(await download(page,'Download JSON')).input,attack);assert.ok((await download(page,'Download CSV')).includes("'=SUM(1,1)"));
   assert.equal(await page.evaluate(()=>window.__xss),undefined);assert.equal(await page.locator('#results img').count(),0);
   const many=structuredClone(tool.example);many.requirements=Array.from({length:101},(_,i)=>({...many.requirements[0],id:`R${i}`}));
   await input.fill(JSON.stringify(many));await page.getByRole('button',{name:'Review worksheet',exact:true}).click();
   assert.equal(JSON.parse(await download(page,'Download JSON')).result.rows.length,101);
   assert.equal(await page.locator('#results > .table-scroll tbody tr').count(),100);
   await page.locator('#results > .pager').getByRole('button',{name:'Next 100'}).click();assert.equal(await page.locator('#results > .table-scroll tbody tr').count(),1);
   await page.evaluate(()=>{const native=File.prototype.text;window.__nativeFileText=native;File.prototype.text=async function(){await new Promise(r=>setTimeout(r,200));return native.call(this);};});
   await page.getByLabel('Import worksheet JSON',{exact:true}).setInputFiles({name:'delayed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tool.example))});
   await input.fill('newer editor text');await page.waitForTimeout(300);assert.equal(await input.inputValue(),'newer editor text');
   await page.getByLabel('Import worksheet JSON',{exact:true}).setInputFiles({name:'delayed2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tool.example))});
   await page.getByRole('button',{name:'Clear',exact:true}).click();await page.waitForTimeout(300);assert.equal(await input.inputValue(),'');
   await page.evaluate(()=>{File.prototype.text=window.__nativeFileText;});
   await input.fill(JSON.stringify(tool.example));await page.getByRole('button',{name:'Review worksheet',exact:true}).click();
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   assert.equal(await input.inputValue(),'');assert.equal(await page.getByRole('button',{name:'Download JSON',exact:true}).isDisabled(),true);
  }
  await page.keyboard.press('Tab');assert.ok(await page.evaluate(()=>document.activeElement!==document.body));
  assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
  assert.deepEqual(await page.evaluate(async()=>({databases:(await indexedDB.databases()).length,caches:(await caches.keys()).length,workers:(await navigator.serviceWorker.getRegistrations()).length})),{databases:0,caches:0,workers:0});
  assert.deepEqual(errors,[]);assert.deepEqual(logs,[]);
  assert.ok(requests.every(r=>r.method==='GET'&&r.body===null&&r.url.startsWith(origin+'/')&&!r.url.includes('?')&&!r.url.includes('#')));
  await context.close();
 });
});
