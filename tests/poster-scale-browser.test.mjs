// Synthetic poster measurements only; no PowerPoint document, tenant or print service.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
// Same optional sibling-platform Playwright installation as the other browser suites.
const platform = path.join(homedir(), 'projects', 'system8-m365-dashboard');
const modulePath = process.env.PLAYWRIGHT_MODULE || require.resolve('playwright', { paths: [import.meta.dirname, platform] });
const cache = path.join(platform, 'test-results', 'playwright-browsers');
if (modulePath.startsWith(platform + path.sep) && existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;
const { chromium } = require(modulePath);
const url = process.env.POSTER_TOOL_URL, evidence = process.env.POSTER_EVIDENCE_DIR;
assert.ok(url && url.endsWith('/'), 'POSTER_TOOL_URL must be a complete tool URL ending in /');
assert.ok(evidence && path.isAbsolute(evidence), 'POSTER_EVIDENCE_DIR must be absolute');
const allowed = [url, ...['app.mjs','core.mjs','style.css'].map(file => new URL(file,url).href)];
let browser;
before(async () => {
  await mkdir(evidence, {recursive:true});
  browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE, headless:true,
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']});
});
after(async () => { await browser?.close(); });

async function visit(t, width = 1280) {
  const context = await browser.newContext({viewport:{width, height:width < 600 ? 800 : 900},
    hasTouch:width < 600, isMobile:width < 600, acceptDownloads:true, serviceWorkers:'block'});
  const requests = [], downloads = [], errors = [];
  await context.route('**/*', async route => {
    const r = route.request(); requests.push(r.url());
    if (allowed.includes(r.url()) && r.method() === 'GET' && r.postData() === null) return route.continue();
    errors.push('Unexpected network request: ' + r.url()); await route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(3500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (['warning','error'].includes(m.type())) errors.push(m.text()); });
  page.on('requestfailed', r => errors.push('Failed: ' + r.url()));
  page.on('response', r => { if (!r.ok()) errors.push('HTTP ' + r.status()); });
  page.on('download', d => downloads.push(d.suggestedFilename()));
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  assert.equal((await page.goto(url)).status(),200);
  return { page, context, requests, downloads };
}

const widthField = (page,unit='cm') => page.getByLabel(`Finished width (${unit})`,{exact:true});
const heightField = (page,unit='cm') => page.getByLabel(`Finished height (${unit})`,{exact:true});
const bodyField = page => page.getByLabel('Printed body text (pt)',{exact:true});
const calculate = page => page.getByRole('button',{name:'Calculate slide size',exact:true}).click();
async function enter(page, w='180.01', h='120', unit='cm') {
  await page.getByLabel('Measurement unit').selectOption(unit);
  await widthField(page,unit).fill(w); await heightField(page,unit).fill(h);
}

test('calculate the setup for a new blank presentation and the exact print-shop instruction', async t => {
  const {page,downloads} = await visit(t);
  assert.equal(await page.getByRole('heading',{name:'PowerPoint Poster Scale',exact:true}).count(),1);
  assert.equal(await widthField(page).inputValue(),''); assert.equal(await heightField(page).inputValue(),'');
  assert.equal(await bodyField(page).inputValue(),'32');
  assert.equal(await page.locator('#result').isVisible(),false);
  await enter(page); await calculate(page);
  assert.equal(await page.locator('#result-title').evaluate(e => e === document.activeElement),true);
  assert.match(await page.locator('#result-title').innerText(),/Half size/i);
  assert.deepEqual(await page.locator('#result dt').allTextContents(),['PowerPoint width','PowerPoint height','PowerPoint body text']);
  assert.deepEqual(await page.locator('#result dd').allTextContents(),['90.005 cm','60 cm','16 pt']);
  const text = await page.locator('#result').innerText();
  for (const part of ['new blank presentation', 'Custom Slide Size', 'slide-sized PDF','200%', '180.01 cm wide', '120 cm high','32 pt','fit-to-page','rounding','bleed']) assert.ok(text.includes(part),part);
  assert.deepEqual(downloads,[]);
});

test('switching units presents separate measurements and restores the previous draft without relabelling it', async t => {
  const {page} = await visit(t); await enter(page); await calculate(page);
  await page.getByLabel('Measurement unit').selectOption('in');
  assert.equal(await page.locator('#result').isVisible(),false,'old centimetre plan must disappear');
  assert.equal(await widthField(page,'in').inputValue(),''); assert.equal(await heightField(page,'in').inputValue(),'');
  await enter(page,'48','72','in'); await calculate(page);
  assert.deepEqual(await page.locator('#result dd').allTextContents(),['24 in','36 in','16 pt']);
  await page.getByLabel('Measurement unit').selectOption('cm');
  assert.equal(await widthField(page).inputValue(),'180.01'); assert.equal(await heightField(page).inputValue(),'120');
  assert.equal(await page.locator('#result').isVisible(),false);
  await calculate(page); assert.match(await page.locator('#slide-width').innerText(),/^90.005 cm$/);
});

test('flags signed, markup and oversize entries beside the field; a no-fit result explains only the tested scales', async t => {
  const {page,downloads} = await visit(t);
  const w = widthField(page), h = heightField(page);
  await calculate(page);
  assert.equal(await w.getAttribute('aria-invalid'),'true');
  assert.equal(await w.evaluate(e => e === document.activeElement),true);
  await enter(page);
  for (const raw of ['-60','+42','<b>1</b>','0','1e2','4.123','9'.repeat(900)]) {
    await calculate(page); await w.fill(raw);
    assert.equal(await page.locator('#result').isVisible(),false);
    assert.equal(await w.getAttribute('aria-invalid'),'true');
    assert.match(await page.locator('#error-width-cm').innerText(),/positive number/);
    await calculate(page); assert.equal(await w.inputValue(),raw);
    assert.equal(await w.evaluate(e => e === document.activeElement),true);
    await w.fill('180.01');
  }
  await bodyField(page).fill('33'); await calculate(page);
  assert.equal(await bodyField(page).evaluate(e=> e === document.activeElement),true);
  assert.match(await page.locator('#error-body').innerText(),/multiple of 2/);
  await bodyField(page).fill('32'); await h.fill('4'); await calculate(page);
  assert.match(await page.locator('#status').innerText(),/None of the three scales.*full, half or quarter/i);
  assert.equal(await page.locator('#status').evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.locator('#result').isVisible(),false);
  assert.equal(await page.locator('#slide-width').textContent(),'');
  assert.equal(await w.inputValue(),'180.01'); await h.fill('120'); await calculate(page);
  assert.equal(await page.locator('#result').isVisible(),true);
  assert.deepEqual(downloads,[]);
});

test('an explicit download contains the versioned, self-contained plain-text handoff at the reviewed scale', async t => {
  const {page,downloads} = await visit(t); await enter(page,'5.01','180.01','in');
  await bodyField(page).fill('36'); await calculate(page);
  const button = page.getByRole('button',{name:'Download print note (.txt)', exact:true});
  assert.equal(await button.count(),1); assert.deepEqual(downloads,[]);
  const waiting = page.waitForEvent('download'); await button.click(); const d = await waiting;
  assert.equal(await d.failure(),null); assert.equal(d.suggestedFilename(),'powerpoint-poster-scale.txt');
  const bytes = await readFile(await d.path()), text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  for (const line of ['PowerPoint Poster Scale · System8 · 1.0.0', 'Quarter size in PowerPoint',
    'PowerPoint width: 1.2525 in', 'PowerPoint height: 45.0025 in', 'PowerPoint body text: 9 pt']) assert.ok(text.split('\r\n').includes(line),line);
  for (const s of ['new blank presentation','Custom Slide Size','slide-sized PDF','400%','5.01 in wide by 180.01 in high',
    'fit-to-page','36 pt','PDF page size','rounding','margins','bleed','printer limits']) assert.ok(text.includes(s),s);
  await writeFile(path.join(evidence,'synthetic-print-note.txt'),bytes,{flag:'wx'});
  assert.deepEqual(downloads,['powerpoint-poster-scale.txt']);
});

test('every edit invalidates the result; a silent edit at download time cannot export a stale note', async t => {
  const {page,downloads} = await visit(t); await enter(page);
  const removed = async () => {
    assert.equal(await page.locator('#result').isVisible(),false);
    assert.equal(await page.locator('#download').isDisabled(),true);
    assert.equal(await page.locator('#instruction').textContent(),'');
    assert.match(await page.locator('#status').innerText(),/changed/i);
  };
  for (const [field,value] of [[widthField(page),'182'],[heightField(page),'122'],[bodyField(page),'36']]) {
    await calculate(page); await field.fill(value); await removed();
  }
  await calculate(page); await heightField(page).evaluate(e => {e.value='124'; e.dispatchEvent(new Event('change',{bubbles:true}));}); await removed();
  for (const [field,value] of [[widthField(page),'182.00'],[heightField(page),'124.00'],[bodyField(page),'40'],[page.getByLabel('Measurement unit'),'in']]) {
    await calculate(page);
    await field.evaluate((e,v) => {e.value=v;},value);
    await page.locator('#download').click(); await removed();
  }
  assert.deepEqual(downloads,[]);
});

test('pasted or dropped multi-line numbers are not silently joined into a different print dimension', async t => {
  const {page,downloads} = await visit(t); await enter(page);
  for (const kind of ['paste','drop']) {
    await calculate(page);
    const accepted = await widthField(page).evaluate((field, name) => {
      const data = new DataTransfer(); data.setData('text/plain','18\n0');
      const event = name === 'paste' ? new ClipboardEvent(name,{clipboardData:data,bubbles:true,cancelable:true})
        : new DragEvent(name,{dataTransfer:data,bubbles:true,cancelable:true});
      return field.dispatchEvent(event);
    },kind);
    assert.equal(accepted,false); assert.equal(await widthField(page).getAttribute('aria-invalid'),'true');
    await calculate(page); assert.equal(await page.locator('#result').isVisible(),false);
    await widthField(page).fill('180.01');
  }
  assert.deepEqual(downloads,[]);
});

test('when a download cannot be prepared the usable settings remain on screen', async t => {
  const {page,downloads} = await visit(t); await enter(page); await calculate(page);
  await page.evaluate(() => { URL.createObjectURL = () => {throw new Error('Synthetic download denial');}; });
  await page.locator('#download').click();
  assert.match(await page.locator('#export-status').innerText(),/could not.*copy/i);
  assert.equal(await page.locator('#result').isVisible(),true); assert.deepEqual(downloads,[]);
});

for (const width of [1280,320]) test(`keyboard handoff is readable and reachable at ${width} CSS pixels`, async t => {
  const {page,requests} = await visit(t,width);
  const tab = () => page.keyboard.press('Tab');
  const active = selector => page.locator(selector).evaluate(e=>e===document.activeElement);
  await tab(); assert.equal(await active('.skip'),true); await tab(); assert.equal(await active('header a'),true);
  assert.equal(await page.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter'); await tab(); assert.equal(await active('#unit'),true);
  const scrollWidth = () => page.evaluate(()=>document.documentElement.scrollWidth);
  assert.ok(await scrollWidth() <= width);
  const left = await page.locator('form').boundingBox(), right = await page.locator('.handoff').boundingBox();
  if (width > 600) assert.ok(right.x >= left.x + left.width - 1); else assert.ok(right.y >= left.y + left.height - 1);
  assert.ok((await page.locator('.primary').boundingBox()).y < (width>600?900:800));
  await page.screenshot({path:path.join(evidence,`empty-${width}.png`),fullPage:true});
  await tab(); assert.equal(await active('#width-cm'),true); await page.keyboard.type('568.96');
  await tab(); assert.equal(await active('#height-cm'),true); await page.keyboard.type('284.49');
  await tab(); assert.equal(await active('#body'),true); await tab(); assert.equal(await active('.primary'),true);
  await page.keyboard.press('Enter'); assert.equal(await active('#result-title'),true);
  assert.deepEqual(await page.locator('#result dd').allTextContents(),['142.24 cm','71.1225 cm','8 pt']);
  assert.ok(await scrollWidth() <= width);
  for (const e of await page.locator('#result dd, #download').all()) {
    const box = await e.boundingBox(); assert.ok(box.x>=0 && box.x+box.width<=width && box.height>0);
  }
  await page.screenshot({path:path.join(evidence,`result-${width}.png`),fullPage:true});
  await writeFile(path.join(evidence,`accessibility-${width}.txt`),await page.locator('body').ariaSnapshot(),{flag:'wx'});
  await tab(); assert.equal(await active('#download'),true);
  const waiting = page.waitForEvent('download'); await page.keyboard.press('Enter'); const d=await waiting;
  assert.match(await readFile(await d.path(),'utf8'),/568.96 cm wide by 284.49 cm high/);
  await tab(); assert.equal(await active('footer summary'),true); await page.keyboard.press('Enter');
  assert.ok(await page.getByRole('link',{name:/Microsoft Support: Change the size/}).isVisible());
  assert.deepEqual(requests.slice().sort(),allowed.slice().sort());
});

test('after static assets load, the worksheet works offline with no storage or account and reload clears entries', async t => {
  const {page,context,requests} = await visit(t);
  const initial = requests.slice(); assert.deepEqual(initial.slice().sort(),allowed.slice().sort());
  await page.evaluate(() => {
    window.storageCalls = [];
    for (const name of ['indexedDB','localStorage','sessionStorage','caches']) {
      Object.defineProperty(window,name,{get:() => {window.storageCalls.push(name); throw Error('Storage unavailable');}});
    }
    Object.defineProperty(document,'cookie',{get:() => {window.storageCalls.push('cookie read'); return '';},
      set:() => {window.storageCalls.push('cookie write');}});
  });
  await context.setOffline(true);
  await enter(page,'48','36','in'); await bodyField(page).fill('29'); await calculate(page);
  assert.deepEqual(await page.locator('#result dd').allTextContents(),['48 in','36 in','29 pt']);
  const waiting = page.waitForEvent('download'); await page.locator('#download').click();
  assert.match(await readFile(await (await waiting).path(),'utf8'),/100% in both directions: 48 in wide by 36 in high/);
  assert.equal(await page.locator('input[type=file]').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.storageCalls),[]); assert.deepEqual(await context.cookies(),[]);
  assert.deepEqual(requests,initial); assert.equal(page.url(),url);
  await context.setOffline(false); await page.reload();
  assert.equal(await page.locator('#result').isVisible(),false); assert.equal(await bodyField(page).inputValue(),'32');
  await page.getByLabel('Measurement unit').selectOption('in'); assert.equal(await widthField(page,'in').inputValue(),'');
  assert.equal(await heightField(page,'in').inputValue(),'');
});

test('the size limit and the contents of the download are visible beside their controls', async t => {
  const {page} = await visit(t);
  assert.match(await page.locator('#dimension-help').innerText(),/9999\.99/);
  await enter(page); await calculate(page);
  assert.match(await page.locator('#download-help').innerText(),/dimensions.*type size.*print instructions/i);
  assert.equal(await page.locator('#download').getAttribute('aria-describedby'),'download-help');
});

test('width and height stay on the same input line when the unit labels wrap on small screens', async t => {
  const {page} = await visit(t,390);
  for (const width of [320,360,375,390,412,768,820]) {
    await page.setViewportSize({width,height:800});
    for (const unit of ['in','cm']) {
      await page.getByLabel('Measurement unit').selectOption(unit);
      const w = await widthField(page,unit).boundingBox(), h = await heightField(page,unit).boundingBox();
      assert.ok(Math.abs(w.y-h.y)<1,`${width}px, ${unit}: width at ${w.y}, height at ${h.y}`);
    }
  }
});
