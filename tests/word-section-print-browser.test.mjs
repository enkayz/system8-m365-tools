// Synthetic, numeric pagination only. No Word document, print service or tenant.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';

const require = createRequire(import.meta.url);
function playwrightPath() {
  if (process.env.PLAYWRIGHT_MODULE) return process.env.PLAYWRIGHT_MODULE;
  try { return require.resolve('playwright'); }
  catch { return '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright'; }
}
const {chromium} = require(playwrightPath());
const shell = '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || (existsSync(shell) ? shell : undefined);
const route = '/tools/word-section-print-range/';
const assets = ['style.css', 'app.mjs', 'core.mjs'];
const evidence = process.env.WSP_EVIDENCE_DIR;
let url = process.env.WSP_TOOL_URL, server, browser;

before(async () => {
  if (evidence) {
    assert.ok(path.isAbsolute(evidence), 'WSP_EVIDENCE_DIR must be absolute');
    await mkdir(evidence, {recursive:true});
  }
  if (!url) {
    const mime = {'index.html':'text/html', 'style.css':'text/css', 'app.mjs':'text/javascript', 'core.mjs':'text/javascript'};
    server = createServer(async (req, res) => {
      const name = req.url === route ? 'index.html' : assets.find(asset => req.url === route+asset);
      if (!name || req.method !== 'GET') return res.writeHead(404).end();
      try {
        const bytes = await readFile(new URL(`../public${route}${name}`, import.meta.url));
        res.writeHead(200, {'Content-Type':mime[name]+'; charset=utf-8', 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}).end(bytes);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve));
    url = `http://127.0.0.1:${server.address().port}${route}`;
  }
  browser = await chromium.launch({executablePath, headless:true, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']});
});
after(async () => {
  try { await browser?.close(); }
  finally { if (server) await new Promise(r => server.close(r)); }
});

async function visit(t, width = 1280) {
  const context = await browser.newContext({viewport:{width, height:width < 600 ? 800 : 900}, acceptDownloads:true});
  const page = await context.newPage(); page.setDefaultTimeout(3200);
  const allowed = [url, ...assets.map(a => new URL(a,url).href)], errors = [], requests = [];
  await context.route('**/*', async r => {
    const req = r.request(); requests.push(req.url());
    if (allowed.includes(req.url()) && req.method() === 'GET' && req.postData() === null) return r.continue();
    errors.push('Unexpected request: '+req.url()); await r.abort();
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  page.on('requestfailed', req => errors.push('Request failed: '+req.url()));
  page.on('response', r => { if (!r.ok()) errors.push('HTTP '+r.status()+': '+r.url()); });
  t.after(async () => { await context.close(); assert.deepEqual(errors,[]); });
  const response = await page.goto(url);
  assert.equal(response.status(),200, 'The local worksheet must open');
  return {page,context,requests,allowed};
}

const byButton = (p,name) => p.getByRole('button',{name,exact:true});
const count = (p,n) => p.getByRole('textbox',{name:`Physical page count, section ${n}`,exact:true});
const first = (p,n) => p.getByRole('textbox',{name:`First logical page, section ${n}`,exact:true});
const positions = p => p.getByRole('textbox',{name:'Physical positions to print',exact:true});

test('opens a blank worksheet with numeric scope and contextual Word instructions', async t => {
  const {page} = await visit(t);
  assert.equal(await page.locator('h1').innerText(),'Word Section Print Range');
  for (const el of [count(page,1), first(page,1), positions(page)]) assert.equal(await el.inputValue(),'');
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.ok(await byButton(page,'Build Pages text').isVisible());
  assert.match(await page.locator('#map-help').innerText(),/document order/);
  assert.match(await page.locator('#positions-help').innerText(),/cover/);
  assert.match(await page.locator('#scope').innerText(),/whole pages/);
  assert.match(await page.locator('body').innerText(),/English.*Word.*Windows/);
  assert.equal(await page.locator('input[type=file], form[action]').count(),0);
});

const fixture = {rows:[['2','5'], ['3','1'], ['4','4']], positions:'9, 3-5, 4, 2-3, 7, 7', range:'p6s1,p1s2-p3s2,p5s3,p7s3'};
async function fillFixture(page) {
  for (const [i,[pages,start]] of fixture.rows.entries()) {
    if (i) await byButton(page,'Add section').click();
    await count(page,i+1).fill(pages); await first(page,i+1).fill(start);
  }
  await positions(page).fill(fixture.positions);
  await byButton(page,'Build Pages text').click();
}

test('builds selectable Pages text and shows how each selected piece maps back to the document', async t => {
  const {page} = await visit(t);
  await fillFixture(page);
  assert.equal(await page.locator('#range').inputValue(),fixture.range);
  assert.ok(await page.locator('#range').evaluate(e=>e.readOnly));
  assert.match(await page.locator('#summary').innerText(),/6 of 9 physical pages/);
  assert.match(await page.locator('#normalized').innerText(),/2-5,7,9/);
  assert.match(await page.locator('#normalized').innerText(),/order.*once/);
  assert.deepEqual(await page.locator('#pieces tr').allTextContents(), ['21p6s1','3-52p1s2-p3s2','73p5s3','93p7s3']);
  assert.deepEqual(await page.locator('#section-map tr').allTextContents(), ['11-25-6','23-51-3','36-94-7']);
  assert.match(await page.locator('#word-check').innerText(),/File → Print → Custom Print → Pages/);
  assert.match(await page.locator('#word-check').innerText(),/PDF/);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'result-title');
});

test('flags the offending field, preserves inputs and never offers stale text after any edit', async t => {
  const {page} = await visit(t); await fillFixture(page);
  await first(page,2).fill('iv');
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.locator('#range').inputValue(),'');
  await byButton(page,'Build Pages text').click();
  assert.equal(await first(page,2).getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#error').innerText(),/Section 2.*first logical page/);
  assert.equal(await first(page,2).evaluate(el=>el===document.activeElement),true);
  await first(page,2).fill('1'); await positions(page).fill('2,10');
  await byButton(page,'Build Pages text').click();
  assert.equal(await positions(page).getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#error').innerText(),/Item 2.*9 physical pages/);
  assert.equal(await count(page,1).inputValue(),'2');
  await positions(page).fill('1'); await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#range').inputValue(),'p5s1');
  await byButton(page,'Add section').click();
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await count(page,4).inputValue(),'');
});

test('removing a middle section renumbers and keeps later values; clearing returns to one blank row', async t => {
  const {page} = await visit(t); await fillFixture(page);
  await byButton(page,'Remove section 2').click();
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await count(page,2).inputValue(),'4');
  assert.equal(await first(page,2).inputValue(),'4');
  assert.equal(await count(page,3).count(),0);
  assert.equal(await count(page,2).evaluate(e=>e===document.activeElement),true);
  await positions(page).fill('3-6'); await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#range').inputValue(),'p4s2-p7s2');
  await byButton(page,'Clear inputs').click();
  assert.equal(await count(page,1).inputValue(),''); assert.equal(await first(page,1).inputValue(),'');
  assert.equal(await positions(page).inputValue(),''); assert.equal(await count(page,2).count(),0);
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.ok(await count(page,1).evaluate(e=>e===document.activeElement));
});

test('selects the exact Pages text without clipboard permission and downloads the matching review', async t => {
  const {page, context} = await visit(t);
  await context.clearPermissions();
  await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{value:undefined}));
  await fillFixture(page);
  await byButton(page,'Select Pages text').click();
  assert.equal(await page.locator('#range').evaluate(e => e.value.slice(e.selectionStart,e.selectionEnd)),fixture.range);
  const wait = page.waitForEvent('download');
  await byButton(page,'Download review (.txt)').click();
  const file = await wait; assert.equal(file.suggestedFilename(),'word-section-print-range.txt');
  const text = await readFile(await file.path(),'utf8');
  assert.match(text,/System8.*Version 1\.0\.0.*Format 1/);
  assert.match(text,/Physical positions: 2-5,7,9/);
  assert.ok(text.includes('\n'+fixture.range+'\n'));
  for (const line of ['2 | 1 | p6s1','3-5 | 2 | p1s2-p3s2','7 | 3 | p5s3','9 | 3 | p7s3','1 | 1-2 | 5-6','2 | 3-5 | 1-3','3 | 6-9 | 4-7']) {
    assert.ok(text.split('\n').includes(line),line);
  }
  assert.match(text,/File → Print → Custom Print → Pages/); assert.match(text,/PDF/);
  if (evidence) await writeFile(path.join(evidence,'synthetic-review.txt'),text,{flag:'wx'});
});

test('silent source change before handoff refuses stale selection and download', async t => {
  const {page} = await visit(t); await fillFixture(page);
  let downloads = 0; page.on('download',()=>downloads++);
  await first(page,1).evaluate(el=>{el.value='7';});
  await byButton(page,'Download review (.txt)').click();
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.locator('#range').inputValue(),'');
  assert.equal(downloads,0);
  await byButton(page,'Build Pages text').click();
  await positions(page).evaluate(el=>{el.value='1';});
  await byButton(page,'Select Pages text').click();
  assert.equal(await page.locator('#result').isVisible(),false);
});

test('a multiline numeric paste is not silently collapsed into another valid page count', async t => {
  const {page} = await visit(t); await fillFixture(page);
  const field = count(page,1);
  const prevented = await field.evaluate(el=>{
    const data=new DataTransfer(); data.setData('text/plain','1\n2');
    const evt=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data});
    el.dispatchEvent(evt); return evt.defaultPrevented;
  });
  assert.ok(prevented);
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.match(await page.locator('#error').innerText(),/one.*number/i);
  await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#result').isVisible(),false);
  await field.fill('3'); await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#result').isVisible(),true);
});

test('validates an edited field on leaving it without shifting focus or generating a result', async t => {
  const {page} = await visit(t);
  await count(page,1).fill('1e2'); await count(page,1).press('Tab');
  assert.equal(await count(page,1).getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#error').innerText(),/whole number/);
  assert.ok(await first(page,1).evaluate(e=>e===document.activeElement));
  await count(page,1).fill('3'); await first(page,1).fill('1');
  await positions(page).fill('2-1'); await positions(page).press('Tab');
  assert.equal(await positions(page).getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#error').innerText(),/smaller position first/);
  assert.equal(await page.locator('#result').isVisible(),false);
});

async function capture(page, name, options = {}) {
  const bytes = await page.screenshot(options);
  if (evidence) await writeFile(path.join(evidence,name+'.png'),bytes,{flag:'wx'});
}

test('desktop keyboard path uses visible focus, skip navigation and a selectable output', async t => {
  const {page} = await visit(t);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Skip to tool');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'All tools');
  const focus = await page.evaluate(()=>{
    const s=getComputedStyle(document.activeElement); return [s.outlineColor,s.outlineStyle,parseFloat(s.outlineWidth)];
  });
  assert.deepEqual(focus,['rgb(255, 255, 255)','solid',3]);
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  assert.ok(await page.locator('.map-panel details').evaluate(e=>e.open));
  await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
  assert.ok(await count(page,1).evaluate(e=>e===document.activeElement));
  await page.keyboard.type('6'); await page.keyboard.press('Tab'); await page.keyboard.type('8');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  assert.ok(await positions(page).evaluate(e=>e===document.activeElement));
  await page.keyboard.type('4'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  assert.equal(await page.locator('#range').inputValue(),'p11s1');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  assert.ok(await page.locator('#range').evaluate(e=>e.selectionEnd-e.selectionStart===5));
  await page.reload(); await fillFixture(page); await page.evaluate(()=>window.scrollTo(0,0));
  await capture(page,'desktop-worksheet');
  await page.locator('#result').scrollIntoViewIfNeeded(); await capture(page,'desktop-review',{fullPage:true});
});

test('mobile form and reviewed mapping fit narrow windows and retain usable control sizes', async t => {
  const {page} = await visit(t,360); await fillFixture(page);
  await page.getByText('Full section map',{exact:true}).click();
  for (const width of [320,360,768]) {
    await page.setViewportSize({width,height:800});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    for (const el of [count(page,1),first(page,1),positions(page),byButton(page,'Remove section 2'),byButton(page,'Build Pages text')]) {
      const rect = await el.boundingBox(); assert.ok(rect.height>=40 && rect.width>=40, await el.getAttribute('aria-label'));
    }
    if (width<600) {
      const map=await page.locator('.map-panel').boundingBox(), sel=await page.locator('.selection-panel').boundingBox();
      assert.ok(map.y+map.height<=sel.y+1);
    }
  }
  await page.setViewportSize({width:360,height:800});
  await page.evaluate(()=>scrollTo(0,0)); await capture(page,'mobile-worksheet');
  await page.locator('#result').evaluate(e=>e.scrollIntoView()); await capture(page,'mobile-review');
});

test('the Section column heading remains a single word at 320px', async t => {
  const {page} = await visit(t,320); await fillFixture(page);
  const header = page.locator('#result table').first().getByRole('columnheader',{name:'Section',exact:true});
  assert.equal(await header.evaluate(el=>{
    const selection = document.createRange(); selection.selectNodeContents(el); return selection.getClientRects().length;
  }),1);
});

test('change-only updates clear the result before manual copying', async t => {
  const {page} = await visit(t); await fillFixture(page);
  await positions(page).evaluate(el=>{el.value='2'; el.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.locator('#range').inputValue(),'');
  assert.ok(await page.locator('#download').isDisabled());
});

test('out-of-bounds output and a nonnumeric selection never expose partial results', async t => {
  const {page} = await visit(t);
  await count(page,1).fill('100'); await first(page,1).fill('988');
  const odd = n => Array.from({length:n}, (_,i)=>String(2*i+1)).join(',');
  await positions(page).fill(odd(26)); await byButton(page,'Build Pages text').click();
  assert.match(await page.locator('#error').innerText(),/200.*Split/);
  assert.equal(await page.locator('#range').inputValue(),''); assert.ok(await page.locator('#download').isDisabled());
  await positions(page).fill(odd(25)); await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#pieces tr').count(),25);
  await positions(page).fill('<b>1</b>'); await byButton(page,'Build Pages text').click();
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.locator('#pieces tr').count(),0);
  assert.doesNotMatch(await page.locator('#error').innerText(),/<b>/);
});

test('the worksheet needs only four static GETs, no stored data; reload starts empty', async t => {
  const {page,context,requests,allowed} = await visit(t);
  await fillFixture(page);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  for (const directive of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) {
    assert.ok(policy.split(';').map(s=>s.trim()).includes(directive),directive);
  }
  assert.deepEqual([...new Set(requests)].sort(), [...allowed].sort());
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  assert.deepEqual(await context.cookies(),[]);
  await page.reload(); assert.equal(await count(page,1).inputValue(),''); assert.equal(await positions(page).inputValue(),'');
  assert.equal(await page.locator('#result').isVisible(),false); assert.ok(await page.locator('#download').isDisabled());
});

test('download failure leaves the exact pasteable range available', async t => {
  const {page} = await visit(t); await fillFixture(page);
  await page.evaluate(()=>{URL.createObjectURL=()=>{throw new Error('synthetic refusal');};});
  await byButton(page,'Download review (.txt)').click();
  assert.match(await page.locator('#export-status').innerText(),/could not start.*copy it manually/);
  assert.equal(await page.locator('#range').inputValue(),fixture.range);
});

test('the cleared status does not remain after entering new figures', async t => {
  const {page} = await visit(t);
  await byButton(page,'Clear inputs').click(); await count(page,1).fill('4');
  assert.doesNotMatch(await page.locator('#status').textContent(),/cleared/i);
});
