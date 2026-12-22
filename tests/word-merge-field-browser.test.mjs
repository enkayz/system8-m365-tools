// All labels below are synthetic test fixtures. No Office files or recipient data.
import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
function playwrightModule() {
  if (process.env.PLAYWRIGHT_MODULE) return process.env.PLAYWRIGHT_MODULE;
  try { return require.resolve('playwright'); }
  catch { return '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright'; }
}
const {chromium} = require(playwrightModule());
const localShell = '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || (existsSync(localShell) ? localShell : undefined);
const route = '/tools/word-merge-field-check/';
const assets = ['style.css','app.mjs','core.mjs'];
const evidence = process.env.WORD_MERGE_EVIDENCE_DIR;
let url = process.env.WORD_MERGE_TOOL_URL, server;

before(async () => {
  if (evidence) {
    assert.ok(path.isAbsolute(evidence), 'WORD_MERGE_EVIDENCE_DIR must be absolute');
    await mkdir(evidence, {recursive:true});
  }
  if (url) return;
  const mime = {'index.html':'text/html','style.css':'text/css','app.mjs':'text/javascript','core.mjs':'text/javascript'};
  server = createServer(async (req, res) => {
    const name = req.url === route ? 'index.html' : assets.find(a => req.url === route+a);
    if (req.method !== 'GET' || !name) return res.writeHead(404).end();
    try {
      const data = await readFile(new URL(`../public${route}${name}`,import.meta.url));
      res.writeHead(200, {'Content-Type':mime[name]+'; charset=utf-8', 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"}).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve));
  url = `http://127.0.0.1:${server.address().port}${route}`;
});
after(async () => { if (server) await new Promise(r => server.close(r)); });

async function visit(t, width = 1280, instrument) {
  const browser = await chromium.launch({executablePath, headless:true, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width,height:width < 600 ? 812 : 900},isMobile:width < 600,hasTouch:width < 600,acceptDownloads:true});
  const allowed = [url,...assets.map(a => new URL(a,url).href)];
  const errors = [], unexpected = [], requests = [];
  await context.route('**/*', async route => {
    const req = route.request(); requests.push(req.url());
    if (!allowed.includes(req.url()) || req.method() !== 'GET' || req.postData() !== null) {
      unexpected.push(req.url()); return route.abort();
    }
    return route.continue();
  });
  if (instrument) await context.addInitScript(instrument);
  const page = await context.newPage(); page.setDefaultTimeout(4000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('requestfailed', r => errors.push('Request failed: '+r.url()));
  page.on('response', r => { if (!r.ok()) errors.push('HTTP '+r.status()+': '+r.url()); });
  t.after(() => { assert.deepEqual(unexpected,[]); assert.deepEqual(errors,[]); });
  assert.equal((await page.goto(url)).status(),200);
  const fields = page.getByRole('textbox',{name:'Word merge field names',exact:true});
  const headers = page.getByRole('textbox',{name:'Excel column headings',exact:true});
  const compare = page.getByRole('button',{name:'Compare names',exact:true});
  const download = page.getByRole('button',{name:'Download checklist (.txt)',exact:true});
  return {page,context,fields,headers,compare,download,requests,allowed};
}

const sample = {fields:'«Project ID»\nStage\nPhase\nCode\nMissing\n<mark>Label</mark>\nCode',headers:'Project_ID\tprojectid \tSTAGE\tPhase\tCode\tCode\t<mark>Label</mark>\tOther'};
async function enter(u) { await u.fields.fill(sample.fields); await u.headers.fill(sample.headers); await u.compare.click(); }

test('compare shows literal field verdicts and all source positions; inert markup remains text', async t => {
  const u = await visit(t); await enter(u);
  const result = u.page.locator('#result');
  assert.ok(await result.isVisible(), 'Compare must reveal the findings');
  const rows = await result.locator('#field-list > li').allTextContents();
  assert.equal(rows.length,6);
  for (const rx of [/Word line 1.*Project ID.*several candidates.*column 1 "Project_ID".*column 2 "projectid "/i,
    /Word line 2.*Stage.*no exact heading.*column 3 "STAGE"/i,/Word line 3.*Phase.*exact spelling.*column 4/i,
    /Word lines 4, 7.*Code.*ambiguous.*columns 5, 6/i,/Word line 5.*Missing.*missing heading/i,
    /Word line 6.*<mark>Label<\/mark>.*exact spelling.*column 7/i]) assert.ok(rows.some(s => rx.test(s)),String(rx));
  assert.match(await result.locator('#duplicates').innerText(),/Code.*columns 5, 6/i);
  assert.match(await result.locator('#unused').innerText(),/column 8 "Other"/i);
  assert.equal(await result.locator('mark').count(),0);
  assert.match(await result.innerText(),/Preview Results/);
  assert.equal(await u.fields.inputValue(),sample.fields); assert.equal(await u.headers.inputValue(),sample.headers);
});

const focused = loc => loc.evaluate(e => e === document.activeElement);
async function noResult(u) {
  assert.equal(await u.page.locator('#result').isVisible(),false);
  assert.equal(await u.page.locator('#result li').count(),0);
  assert.equal(await u.page.locator('#download').isDisabled(),true);
}

test('every edit clears findings immediately; errors identify the input and corrections require a new comparison', async t => {
  const u = await visit(t); await enter(u);
  await u.headers.fill('Heading\nEXTRA-ROW'); await noResult(u);
  assert.equal(await u.headers.getAttribute('aria-invalid'),'true');
  assert.match(await u.page.locator('#headers-error').innerText(),/one header row/i);
  await u.compare.click(); assert.ok(await focused(u.headers)); await noResult(u);
  assert.ok(!(await u.page.locator('main').innerText()).includes('EXTRA-ROW'));
  await u.headers.fill('Heading'); assert.equal(await u.headers.getAttribute('aria-invalid'),null);
  await u.fields.fill('«AddressBlock»'); await noResult(u); await u.compare.click();
  assert.ok(await focused(u.fields)); assert.match(await u.page.locator('#fields-error').innerText(),/line 1.*individual/i);
  await u.fields.fill('Heading'); await noResult(u); await u.compare.click();
  assert.match(await u.page.locator('#summary').innerText(),/1 of 1/);
  await u.page.getByRole('button',{name:'Clear inputs'}).click(); await noResult(u);
  assert.equal(await u.fields.inputValue(),''); assert.equal(await u.headers.inputValue(),''); assert.ok(await focused(u.fields));
  await u.compare.click(); assert.ok(await focused(u.fields)); assert.match(await u.page.locator('#fields-error').innerText(),/enter/i);
});

test('reject a multi-row clipboard paste before inserting it and keep export blocked until repaired', async t => {
  const u = await visit(t); await enter(u);
  const paste = (loc, text) => loc.evaluate((e,s) => {
    e.select(); const data = new DataTransfer(); data.setData('text/plain',s);
    return !e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },text);
  assert.equal(await paste(u.headers,'Heading\r\nREJECTED-ROW\r\n'),true,'prevent native insertion');
  assert.equal(await u.headers.inputValue(),sample.headers); await noResult(u);
  await u.compare.click(); await noResult(u); assert.ok(await focused(u.headers));
  assert.match(await u.page.locator('#headers-error').innerText(),/paste.*one header row/i);
  await u.fields.fill('New'); await u.compare.click(); await noResult(u);
  await u.headers.fill('New'); await u.compare.click(); assert.match(await u.page.locator('#summary').innerText(),/1 of 1/);
  assert.equal(await paste(u.fields,'New\rGhost'),true); await noResult(u); assert.equal(await u.fields.inputValue(),'New');
  assert.equal(await paste(u.headers,'x'.repeat(20001)),true); assert.match(await u.page.locator('#headers-error').innerText(),/20,000/);
  assert.equal(await paste(u.headers,'New\tOther\r\n'),false,'allow one valid clipboard row with its CRLF terminator');
});

async function readDownload(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  assert.equal(file.suggestedFilename(),'word-merge-field-check.txt'); assert.equal(await file.failure(),null);
  return readFile(await file.path(),'utf8');
}
function verifyPacket(text) {
  for (const rx of [/Word Merge Field Check · 1\.0\.0/,/Checked: \d{4}-\d\d-\d\dT.*UTC/i,
    /\[ \] Word line 1: "Project ID".*no exact heading.*column 1 "Project_ID"; column 2 "projectid "/i,
    /\[ \] Word line 3: "Phase".*exact spelling.*column 4/i,/Word lines 4, 7: "Code".*columns 5, 6/i,
    /Word line 5: "Missing".*missing heading/i,/Duplicate headings[\s\S]+"Code" — Excel columns 5, 6/i,
    /Unused headings[\s\S]+column 8 "Other"/i,/Preview Results[\s\S]*Next and Previous[\s\S]*expected value/i,
    /Stop before Finish & Merge/i]) assert.match(text,rx);
  const unused = text.split('\nUnused headings\n')[1].split('\n\n')[0];
  const columns = [...unused.matchAll(/^\[ \] Excel column (\d+)/gm)].map(m => Number(m[1]));
  assert.deepEqual(columns,[1,2,3,8]);
}

test('download the manual checklist only on request and reject a silently changed input at click time', async t => {
  const u = await visit(t); const files = []; u.page.on('download', d => files.push(d));
  await enter(u); assert.ok(await u.download.isEnabled(),'compared input enables TXT'); assert.equal(files.length,0);
  const text = await readDownload(u.page,() => u.download.click()); verifyPacket(text);
  if (evidence) await writeFile(path.join(evidence,'synthetic-checklist.txt'),text,{flag:'wx'});
  await u.headers.evaluate(e => { e.value = 'Changed'; });
  await u.download.click(); await noResult(u); assert.equal(files.length,1);
  assert.match(await u.page.locator('#status').innerText(),/compare/i);
});

test('an unavailable local download reports a recoverable failure without removing the findings', async t => {
  const u = await visit(t); await enter(u);
  await u.page.evaluate(() => { const real = URL.createObjectURL; URL.createObjectURL = () => {
    URL.createObjectURL = real; throw new Error('Synthetic unavailability');
  }; });
  await u.download.click(); assert.match(await u.page.locator('#export-status').innerText(),/could not start/i);
  assert.ok(await u.download.isEnabled()); verifyPacket(await readDownload(u.page,() => u.download.click()));
});

async function nativeCopy(u,text) {
  // An isolated headless clipboard: keyboard copy in a blank test tab. No clipboard API in the app.
  const source = await u.context.newPage();
  await source.setContent('<textarea aria-label="Synthetic fixture"></textarea>');
  await source.locator('textarea').fill(text); await source.keyboard.press('Control+a'); await source.keyboard.press('Control+c');
  await source.close(); await u.page.bringToFront();
}
const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && innerWidth === document.documentElement.clientWidth);
for (const width of [320,390,1280]) test(`${width}px keyboard journey: paste a header, review, download, invalidate`, async t => {
  const u = await visit(t,width), {page} = u;
  assert.ok(await fits(page)); await noResult(u);
  assert.equal(await u.fields.inputValue(),''); assert.equal(await u.headers.inputValue(),'');
  await page.keyboard.press('Tab'); assert.ok(await focused(page.getByRole('link',{name:'Skip to tool'})));
  await page.keyboard.press('Tab');
  assert.deepEqual(await page.getByRole('link',{name:'All tools'}).evaluate(e => [e.matches(':focus-visible'),getComputedStyle(e).outlineColor,getComputedStyle(e).outlineWidth]),[true,'rgb(255, 255, 255)','3px']);
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter'); assert.ok(await focused(page.locator('main')));
  await page.keyboard.press('Tab'); assert.ok(await focused(u.fields));
  assert.ok((await u.fields.getAttribute('aria-describedby')).includes('fields-help'));
  assert.ok((await u.headers.getAttribute('aria-describedby')).includes('headers-help'));
  const [a,b] = await Promise.all([u.fields.boundingBox(),u.headers.boundingBox()]);
  if (width < 600) assert.ok(b.y >= a.y+a.height); else assert.equal(a.y,b.y);
  assert.ok(a.width >= 220 && a.height >= 80);
  if (evidence) await page.screenshot({path:path.join(evidence,`inputs-${width}.png`),fullPage:true});
  await page.keyboard.insertText(sample.fields); await page.keyboard.press('Tab'); assert.ok(await focused(u.headers));
  await nativeCopy(u,sample.headers+'\n'); await page.keyboard.press('Control+v');
  assert.equal((await u.headers.inputValue()).replace(/\n$/,''),sample.headers);
  await page.keyboard.press('Tab'); assert.ok(await focused(u.compare)); await page.keyboard.press('Enter');
  assert.ok(await focused(page.getByRole('heading',{name:'Comparison results'})));
  assert.match(await page.locator('#summary').innerText(),/2 of 6/);
  assert.equal(await page.locator('.literal').first().evaluate(e => getComputedStyle(e).whiteSpace),'pre-wrap');
  assert.ok(await fits(page));
  if (evidence) await page.locator('#result').screenshot({path:path.join(evidence,`results-${width}.png`)});
  await page.keyboard.press('Tab'); assert.ok(await focused(u.download));
  verifyPacket(await readDownload(page,() => page.keyboard.press('Enter')));
  await u.headers.fill('Key\nExtra'); await noResult(u); assert.equal(await u.headers.getAttribute('aria-invalid'),'true');
  assert.ok(await fits(page)); assert.deepEqual([...u.requests].sort(),[...u.allowed].sort());
});

test('only static assets load; names stay out of storage and are discarded on pagehide and reload', async t => {
  const u = await visit(t,1280,() => {
    window.unexpectedAPIs = [];
    for (const [obj,methods] of [[Storage.prototype,['getItem','setItem','removeItem','clear']],
      [globalThis.IDBFactory?.prototype,['open','deleteDatabase']], [globalThis.CacheStorage?.prototype,['open','delete']],
      [navigator.clipboard,['read','readText','write','writeText']], [navigator.serviceWorker,['register']],
      [navigator,['sendBeacon']], [window,['fetch','WebSocket','Worker','SharedWorker','XMLHttpRequest','EventSource','showOpenFilePicker']]]) {
      if (obj) for (const key of methods) if (typeof obj[key] === 'function') {
        obj[key] = () => { window.unexpectedAPIs.push(key); throw new Error('Unexpected '+key); };
      }
    }
  });
  assert.equal(await u.page.locator('input[type=file]').count(),0);
  await enter(u); verifyPacket(await readDownload(u.page,() => u.download.click()));
  assert.deepEqual(u.requests.slice().sort(),u.allowed.slice().sort());
  assert.deepEqual(await u.context.cookies(),[]);
  assert.deepEqual(await u.page.evaluate(async () => [window.unexpectedAPIs,localStorage.length,sessionStorage.length,
    await indexedDB.databases(),await caches.keys(),(await navigator.serviceWorker.getRegistrations()).length]),[[],0,0,[],[],0]);
  assert.equal(new URL(u.page.url()).search,'');
  await u.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  assert.equal(await u.fields.inputValue(),''); assert.equal(await u.headers.inputValue(),''); await noResult(u);
  await enter(u); await u.page.reload(); assert.equal(await u.fields.inputValue(),''); assert.equal(await u.headers.inputValue(),''); await noResult(u);
});

test('file drops and clipboard file items are refused without reading them or importing a filename', async t => {
  const u = await visit(t); await enter(u);
  const events = await u.headers.evaluate(e => {
    const transfer = new DataTransfer(); transfer.items.add(new File(['test-only'],'fixture.txt'));
    transfer.setData('text/plain','Filename'); e.select();
    return [!e.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer})),
      !e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}))];
  });
  assert.deepEqual(events,[true,true]); assert.equal(await u.headers.inputValue(),sample.headers); await noResult(u);
  assert.match(await u.page.locator('#headers-error').innerText(),/plain text/i);
});

test('one repeated literal name is not inflated into multiple exact names, even alongside a similar heading', async t => {
  const u = await visit(t); await u.fields.fill('« Code »\n Code '); await u.headers.fill(' Code \tCode'); await u.compare.click();
  assert.match(await u.page.locator('#summary').innerText(),/one exact heading: 1 of 1/i);
  assert.match(await u.page.locator('#field-list').innerText(),/Word lines 1, 2[\s\S]+" Code "[\s\S]+Exact spelling[\s\S]+column 1[\s\S]+similar heading[\s\S]+column 2 "Code"/i);
  assert.match(await u.page.locator('#scope').innerText(),/pasted inputs/i);
  assert.match(await u.page.locator('#unused').innerText(),/column 2 "Code"/i);
});

test('native paste refuses an extra record, then accepts a replacement without retaining the rejected row', async t => {
  const u = await visit(t); await enter(u);
  const replace = async text => {
    await nativeCopy(u,text); await u.headers.focus(); await u.page.keyboard.press('Control+a'); await u.page.keyboard.press('Control+v');
  };
  await replace('Key\tStage\nREJECTED-ROW'); await noResult(u);
  assert.equal(await u.headers.inputValue(),sample.headers); assert.equal(await u.headers.getAttribute('aria-invalid'),'true');
  assert.ok(!(await u.page.locator('main').innerText()).includes('REJECTED-ROW'));
  await replace('Phase\tCode\n'); await u.compare.click(); assert.ok(await u.download.isEnabled());
  const text = await readDownload(u.page,() => u.download.click()); assert.doesNotMatch(text,/REJECTED-ROW|Project_ID/);
  assert.match(text,/Word lines 4, 7: "Code".*exact spelling.*column 2/i);
});

test('surface duplicate and unused counts even when every listed Word field has one exact heading', async t => {
  const u = await visit(t); await u.fields.fill('Code'); await u.headers.fill('Code\tOther\tOther\tSpare'); await u.compare.click();
  const summary = await u.page.locator('#summary').innerText();
  assert.match(summary,/1 of 1/); assert.match(summary,/duplicate heading names: 1/i); assert.match(summary,/unused columns: 3/i);
  assert.match(await u.page.locator('#field-help').innerText(),/suggestions.*case.*spaces.*underscores/i);
  await u.headers.fill('Code'); await u.compare.click();
  assert.match(await u.page.locator('#duplicates').innerText(),/none/i); assert.equal(await u.page.locator('#duplicate-help').isVisible(),false);
  assert.match(await u.page.locator('#unused').innerText(),/none/i); assert.equal(await u.page.locator('#unused-help').isVisible(),false);
});
