import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const route = '/tools/excel-tab-rename-plan/';
const evidence = process.env.EXCEL_TAB_EVIDENCE_DIR;
const assets = ['style.css','app.mjs','core.mjs'];
let url = process.env.EXCEL_TAB_TOOL_URL, preview;

before(async () => {
  if (evidence) {
    assert.ok(path.isAbsolute(evidence), 'EXCEL_TAB_EVIDENCE_DIR must be absolute');
    await mkdir(evidence, {recursive:true});
  }
  if (url) return;
  // Self-contained loopback fallback; never require a particular working directory.
  const types = {'index.html':'text/html', 'style.css':'text/css', 'app.mjs':'text/javascript', 'core.mjs':'text/javascript'};
  preview = createServer(async (req, res) => {
    const name = req.url === route ? 'index.html' : assets.find(a => req.url === route + a);
    if (req.method !== 'GET' || !name) { res.writeHead(404).end(); return; }
    try {
      const data = await readFile(new URL('../public'+route+name, import.meta.url));
      res.writeHead(200, {'Content-Type':types[name]+'; charset=utf-8', 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"}).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => preview.once('error', reject).listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${preview.address().port}${route}`;
});
after(async () => { if (preview) await new Promise(resolve => preview.close(resolve)); });

async function visit(t, width = 1280, instrument) {
  const browser = await chromium.launch({executablePath, headless:true, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width,height:width < 600 ? 812 : 900}, isMobile:width < 600, hasTouch:width < 600, acceptDownloads:true});
  const allowed = new Set([url,...assets.map(a => new URL(a,url).href)]);
  const unexpected = [], errors = [], requests = [];
  await context.route('**/*', async interceptor => {
    const r = interceptor.request(); requests.push(r.url());
    if (!allowed.has(r.url()) || r.method() !== 'GET' || r.postData() !== null) {
      unexpected.push(r.url()); return interceptor.abort();
    }
    await interceptor.continue();
  });
  if (instrument) await context.addInitScript(instrument);
  const page = await context.newPage(); page.setDefaultTimeout(4000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  t.after(() => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  assert.equal((await page.goto(url)).status(), 200);
  return {page, context, requests};
}

// Synthetic inputs only. No connection to a workbook or tenant is used.
const build = p => p.getByRole('button', {name:'Build rename plan', exact:true});
const row = (p,n) => p.getByRole('group', {name:`Sheet ${n}`, exact:true});
const field = (p,n,name) => row(p,n).getByRole('textbox', {name, exact:true});

test('one entered pair produces both manual sequences, without altering the source fields', async t => {
  const {page} = await visit(t);
  const from = field(page,1,'Current name'), to = field(page,1,'Desired name');
  assert.equal(await from.inputValue(), ''); assert.equal(await to.inputValue(), '');
  await from.fill('Q1'); await to.fill('Q2'); await build(page).click();
  assert.deepEqual(await page.locator('#forward li').allTextContents(), ['Rename “Q1” to “Q2”']);
  assert.deepEqual(await page.locator('#undo li').allTextContents(), ['Rename “Q2” to “Q1”']);
  assert.equal(await from.inputValue(), 'Q1'); assert.equal(await to.inputValue(), 'Q2');
});

const focused = control => control.evaluate(e => e === document.activeElement);
async function emptyResult(page) {
  assert.equal(await page.locator('#result').isVisible(), false);
  assert.equal(await page.locator('#forward li, #undo li').count(), 0);
  assert.equal(await page.locator('#download').isDisabled(), true);
}

test('editable rows reject conflicts and bad text, direct focus to repairs and revoke stale plans', async t => {
  const {page} = await visit(t);
  const from = field(page,1,'Current name'), to = field(page,1,'Desired name');
  await build(page).click();
  assert.equal(await from.getAttribute('aria-invalid'), 'true'); assert.ok(await focused(from));
  assert.match(await row(page,1).innerText(), /enter the current name/i);
  await from.fill('A'); await build(page).click();
  assert.match(await page.locator('#summary').innerText(), /no renames needed/i);
  await to.fill('B'); await emptyResult(page);
  await page.getByRole('button', {name:'Add sheet',exact:true}).click();
  const next = field(page,2,'Current name'); assert.ok(await focused(next));
  await next.fill('b'); await build(page).click(); await emptyResult(page);
  assert.match(await row(page,2).innerText(), /row 2.*row 1.*final/i);
  const other = field(page,2,'Desired name'); assert.ok(await focused(other));
  const text = '<b id="bad-name">literal</b>';
  await other.fill(text);
  assert.equal(await other.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#bad-name').count(), 0);
  await build(page).click(); assert.equal(await other.inputValue(), text); await emptyResult(page);
  await other.fill('Two'); await build(page).click();
  assert.equal(await page.locator('#forward li').count(),2);
  await row(page,2).getByRole('button').click(); await emptyResult(page);
  assert.equal(await page.locator('#rows fieldset').count(),1); assert.ok(await focused(from));
  await build(page).click(); await page.getByRole('button',{name:'Clear inputs'}).click();
  await emptyResult(page); assert.equal(await from.inputValue(),''); assert.equal(await to.inputValue(),'');
  assert.ok(await focused(from));
});

const openPaste = async page => { if (!(await page.locator('#paste-panel').evaluate(d => d.open))) await page.getByText('Paste several sheets', {exact:true}).click(); };
const bulk = p => p.getByRole('textbox',{name:'Sheet list'});
const addPasted = p => p.getByRole('button',{name:'Add pasted sheets'});

test('bulk entry appends pairs atomically, blocks unadded text and enforces the shared row limit', async t => {
  const {page} = await visit(t);
  await openPaste(page); await bulk(page).fill('First\tLast\nKeep\t\n'); await addPasted(page).click();
  assert.equal(await page.locator('#rows fieldset').count(), 2);
  assert.equal(await field(page,1,'Desired name').inputValue(),'Last');
  assert.equal(await field(page,2,'Current name').inputValue(),'Keep');
  await build(page).click(); assert.equal(await page.locator('#forward li').count(),1);
  await openPaste(page); await bulk(page).fill('Bad\t<w>\nNext'); await emptyResult(page);
  await page.getByText('Paste several sheets', {exact:true}).click(); await build(page).click();
  assert.ok(await focused(bulk(page))); assert.match(await page.locator('#bulk-error').innerText(),/add.*clear/i);
  await addPasted(page).click(); assert.equal(await page.locator('#rows fieldset').count(),2);
  assert.equal(await bulk(page).inputValue(),'Bad\t<w>\nNext');
  assert.equal(await page.locator('w').count(),0); assert.match(await page.locator('#bulk-error').innerText(),/row 1/i);
  await bulk(page).fill('X'.repeat(13001)); await addPasted(page).click();
  assert.match(await page.locator('#bulk-error').innerText(),/13,000/);
  const extra = Array.from({length:199},(_,i) => `Sheet_${i}`).join('\n');
  await bulk(page).fill(extra); await addPasted(page).click();
  assert.match(await page.locator('#bulk-error').innerText(),/200/); assert.equal(await page.locator('#rows fieldset').count(),2);
  await bulk(page).fill(extra.slice(0, extra.lastIndexOf('\n'))); await addPasted(page).click();
  assert.equal(await page.locator('#rows fieldset').count(),200);
  assert.equal(await page.getByRole('button',{name:'Add sheet',exact:true}).isDisabled(),true);
  await build(page).click(); assert.deepEqual(await page.locator('#forward li').allTextContents(),['Rename “First” to “Last”']);
});

function checkMoves(start, moves) {
  const names = [...start];
  for (const [from,to] of moves) {
    const i = names.indexOf(from);
    assert.notEqual(i,-1); assert.ok(!names.some(s => s.toLowerCase() === to.toLowerCase()));
    names[i] = to;
  }
  return names;
}
const getMoves = (text, heading) => text.split(heading+'\n')[1].split('\n\n')[0].split('\n').map((line,i) => {
  const m = line.match(/^(\d+)\. Rename "([^"]+)" to "([^"]+)"$/);
  assert.ok(m, line); assert.equal(Number(m[1]), i+1); return m.slice(2);
});

test('user-initiated TXT includes a versioned, collision-free swap and exact reverse checklist', async t => {
  const {page} = await visit(t);
  const downloads = []; page.on('download', d => downloads.push(d));
  await openPaste(page); await bulk(page).fill('North\tSouth\nSouth\tNorth\nQ4  Data\tQ4  DATA\nS8_TEMP_1');
  await addPasted(page).click(); await build(page).click();
  assert.equal(downloads.length,0); const button = page.getByRole('button',{name:'Download checklist (.txt)'});
  assert.equal(await button.isEnabled(),true);
  const pending = page.waitForEvent('download'); await button.click(); const file = await pending;
  assert.equal(await file.failure(), null); assert.equal(file.suggestedFilename(),'excel-tab-rename-plan.txt');
  if (evidence) await file.saveAs(path.join(evidence,'synthetic-checklist.txt'));
  const text = await readFile(await file.path(),'utf8');
  assert.match(text,/Excel Tab Rename Plan.*1\.0\.0/); assert.match(text,/protection/i); assert.match(text,/macros/i);
  assert.match(text,/copy/i); assert.match(text,/reverse only the completed steps/i);
  const before = ['North','South','Q4  Data','S8_TEMP_1'], after = ['South','North','Q4  DATA','S8_TEMP_1'];
  const steps = getMoves(text,'Rename in this order'), undo = getMoves(text,'Undo in this order');
  assert.equal(steps.length,5); assert.deepEqual(checkMoves(before, steps), after);
  assert.deepEqual(checkMoves(after, undo), before); assert.deepEqual(undo, steps.slice().reverse().map(([a,b]) => [b,a]));
  for (const [id,moves] of [['forward',steps],['undo',undo]]) {
    assert.deepEqual(await page.locator(`#${id} li`).allTextContents(),moves.map(([a,b]) => `Rename “${a}” to “${b}”`));
  }
  await field(page,1,'Desired name').evaluate(e => { e.value = 'Changed silently'; });
  await button.click(); await emptyResult(page); assert.equal(downloads.length,1);
});

async function tabTo(page, locator) {
  for (let i = 0; i < 24; i++) {
    if (await focused(locator)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail('Control was not reached with Tab');
}
for (const width of [320,390,1280]) test(`${width}px: use the keyboard from empty form to a readable rename and undo checklist`, async t => {
  const {page} = await visit(t,width);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && window.innerWidth === document.documentElement.clientWidth);
  assert.ok(await fits());
  if (evidence) await page.screenshot({path:path.join(evidence,`empty-${width}.png`),fullPage:true});
  await page.keyboard.press('Tab'); assert.ok(await focused(page.getByRole('link',{name:'Skip to tool'})));
  await page.keyboard.press('Tab');
  assert.deepEqual(await page.getByRole('link',{name:'All tools'}).evaluate(a => [a.matches(':focus-visible'), getComputedStyle(a).outlineColor, getComputedStyle(a).outlineWidth]), [true,'rgb(255, 255, 255)','3px']);
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter');
  assert.ok(await focused(page.locator('main')));
  const from = field(page,1,'Current name'), to = field(page,1,'Desired name');
  const [a,b] = await Promise.all([from.boundingBox(),to.boundingBox()]);
  assert.ok(a.height >= 40 && b.height >= 40);
  if (width < 600) assert.ok(b.y >= a.y + a.height); else assert.equal(b.y, a.y);
  await tabTo(page,from); await page.keyboard.type('Forecast  Q1');
  await page.keyboard.press('Tab'); assert.ok(await focused(to)); await page.keyboard.type('Forecast  Q2');
  const add = page.getByRole('button',{name:'Add sheet',exact:true}); await tabTo(page,add); await page.keyboard.press('Enter');
  assert.ok(await focused(field(page,2,'Current name'))); await page.keyboard.type('Forecast  Q2');
  await page.keyboard.press('Tab'); await page.keyboard.type('Forecast  Q1');
  await tabTo(page,build(page)); await page.keyboard.press('Enter');
  assert.ok(await focused(page.getByRole('heading',{name:'Rename checklist'})));
  assert.equal(await page.locator('#forward li').count(),3);
  await tabTo(page,page.locator('#undo-panel summary')); await page.keyboard.press('Space');
  assert.equal(await page.locator('#undo').isVisible(),true);
  assert.match(await page.locator('#undo-help').innerText(),/whole plan.*unchanged.*partway/i);
  assert.equal(await page.locator('#forward strong').first().evaluate(el => getComputedStyle(el).whiteSpace),'pre-wrap');
  assert.ok(await fits());
  if (evidence) await page.locator('#result').screenshot({path:path.join(evidence,`checklist-${width}.png`)});
  const button = page.getByRole('button',{name:'Download checklist (.txt)'}); await tabTo(page,button);
  const wait = page.waitForEvent('download'); await page.keyboard.press('Enter');
  const file = await wait; assert.equal(file.suggestedFilename(),'excel-tab-rename-plan.txt');
  const text = await readFile(await file.path(),'utf8');
  assert.deepEqual(checkMoves(['Forecast  Q2','Forecast  Q1'],getMoves(text,'Undo in this order')),['Forecast  Q1','Forecast  Q2']);
});

test('bad bulk input is flagged in place before adding anything; individual names are never shortened', async t => {
  const {page} = await visit(t); await openPaste(page);
  await bulk(page).fill('Sample\nFine\tHistory');
  assert.equal(await bulk(page).getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#bulk-error').innerText(), /row 2.*reserved/i);
  assert.equal(await page.locator('#rows fieldset').count(),1);
  await bulk(page).fill(''); assert.equal(await bulk(page).getAttribute('aria-invalid'),null);
  const from = field(page,1,'Current name'), to = field(page,1,'Desired name');
  await from.fill('Example');
  for (const invalid of [' A','A ','a'.repeat(32),'wrong\nname','Two\tcolumns','naïve']) {
    await to.fill(invalid); await build(page).click();
    assert.equal(await to.inputValue(),invalid); assert.ok(await focused(to));
    assert.equal(await to.getAttribute('aria-invalid'),'true'); await emptyResult(page);
  }
});

test('only the four static assets are read; no storage, clipboard, service worker or workbook access', async t => {
  const {page,context,requests} = await visit(t,1280,() => {
    window.custodyCalls = [];
    for (const [obj,methods] of [[Storage.prototype,['setItem','getItem','removeItem','clear']],
      [globalThis.IDBFactory?.prototype,['open','deleteDatabase']], [navigator.clipboard,['readText','read','writeText','write']],
      [navigator.serviceWorker,['register']], [globalThis.CacheStorage?.prototype,['open','delete']],
      [navigator,['sendBeacon']], [window,['fetch','WebSocket','Worker','SharedWorker']]]) {
      if (obj) for (const method of methods) if (typeof obj[method] === 'function') {
        obj[method] = () => { window.custodyCalls.push(method); throw new Error('Unexpected '+method); };
      }
    }
  });
  assert.deepEqual(new Set(requests),new Set([url,...assets.map(a => new URL(a,url).href)]));
  const initialRequests = requests.length;
  const downloads = []; page.on('download', d => downloads.push(d));
  await field(page,1,'Current name').fill('Constructor'); await build(page).click();
  assert.match(await page.locator('#summary').innerText(), /no renames needed/i);
  assert.equal(await page.locator('input[type=file]').count(),0); assert.equal(downloads.length,0);
  const waiting = page.waitForEvent('download'); await page.locator('#download').click();
  const text = await readFile(await (await waiting).path(),'utf8');
  assert.match(text, /no renames needed/i); assert.match(text, /"Constructor" to "Constructor"/);
  assert.equal(requests.length,initialRequests); assert.equal(downloads.length,1);
  assert.equal(new URL(page.url()).search,'');
  assert.deepEqual(await page.evaluate(async () => ({calls:window.custodyCalls,local:localStorage.length,
    session:sessionStorage.length,db:await indexedDB.databases(),caches:await caches.keys(),
    workers:(await navigator.serviceWorker.getRegistrations()).length})),{calls:[],local:0,session:0,db:[],caches:[],workers:0});
  assert.deepEqual(await context.cookies(),[]);
  await page.reload(); assert.equal(await field(page,1,'Current name').inputValue(),''); await emptyResult(page);
});

test('a failed download leaves the checklist usable and a retry downloads the exact names', async t => {
  const {page} = await visit(t);
  await field(page,1,'Current name').fill('From'); await field(page,1,'Desired name').fill('To'); await build(page).click();
  await page.evaluate(() => { const real = URL.createObjectURL; URL.createObjectURL = function(blob) {
    URL.createObjectURL = real; throw new Error('Synthetic local download unavailable');
  }; });
  await page.locator('#download').click(); assert.match(await page.locator('#export-status').innerText(),/could not start/i);
  assert.equal(await page.locator('#forward li').count(),1);
  const pending = page.waitForEvent('download'); await page.locator('#download').click();
  const txt = await readFile(await (await pending).path(),'utf8');
  assert.deepEqual(getMoves(txt,'Rename in this order'),[['From','To']]);
});

test('ambiguous pasted line endings are rejected before the browser converts them into extra sheets', async t => {
  const {page} = await visit(t); await openPaste(page);
  const cancelled = await bulk(page).evaluate(e => {
    const data = new DataTransfer(); data.setData('text/plain','North\rSouth');
    return !e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  assert.equal(cancelled,true); assert.equal(await bulk(page).inputValue(),'');
  assert.match(await page.locator('#bulk-error').innerText(), /line ending/i);
  assert.equal(await page.locator('#rows fieldset').count(),1); await emptyResult(page);
});
