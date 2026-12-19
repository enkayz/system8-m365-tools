import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dashboard = path.join(homedir(), 'projects/system8-m365-dashboard');
let playwright = process.env.PLAYWRIGHT_MODULE;
if (!playwright) {
  try { playwright = require.resolve('playwright'); }
  catch {
    playwright = path.join(dashboard, 'node_modules/playwright');
    const cache = path.join(dashboard, 'test-results/playwright-browsers');
    if (existsSync(cache)) process.env.PLAYWRIGHT_BROWSERS_PATH ??= cache;
  }
}
const { chromium } = require(playwright);
const url = process.env.POWERPOINT_CUT_TOOL_URL, evidence = process.env.POWERPOINT_CUT_EVIDENCE_DIR;
assert.ok(url, 'POWERPOINT_CUT_TOOL_URL is required');
assert.ok(evidence && path.isAbsolute(evidence), 'POWERPOINT_CUT_EVIDENCE_DIR must be absolute');
await mkdir(evidence, { recursive: true });

async function visit(t, width = 1280, init) {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'] });
  t.after(() => browser.close());
  const mobile = width < 600;
  const context = await browser.newContext({ viewport: { width, height: mobile ? 820 : 900 }, hasTouch: mobile,
    isMobile: mobile, acceptDownloads: true, serviceWorkers: 'block' });
  const requests = [], errors = [], downloads = [];
  const allowed = new Set([url, ...['app.mjs','core.mjs','style.css'].map(f => new URL(f, url).href)]);
  await context.route('**/*', async route => {
    const r = route.request();
    requests.push(r.url());
    if (allowed.has(r.url()) && r.method() === 'GET' && r.postData() === null) await route.continue();
    else { errors.push('Unexpected network request'); await route.abort(); }
  });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('download', d => downloads.push(d.suggestedFilename()));
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  t.after(() => assert.deepEqual(errors, []));
  return { page, context, requests, downloads };
}

// All inputs, expected cue sheets and screenshots in this suite are labelled synthetic fixtures here.
const build = p => p.getByRole('button', { name: 'Build cue sheet' }).click();
const add = p => p.getByRole('button', { name: 'Add slide' }).click();
async function syntheticTalk(page) {
  await page.getByLabel('Presentation slot (M:SS)', { exact: true }).fill('3:00');
  await page.getByLabel('Q&A reserve (M:SS)', { exact: true }).fill('0:30');
  await page.getByLabel('Cue 1 name').fill('Opening');
  await page.getByLabel('Cue 1 rehearsed time').fill('2:00');
  await add(page);
  await page.getByLabel('Cue 2 name').fill('Demo');
  await page.getByLabel('Cue 2 rehearsed time').fill('1:00');
  await page.getByLabel('Keep fixed (cue 2)').check();
}

test('builds an ordered cut list from actual entries, then hands off to reserved Q&A', async t => {
  const { page, downloads } = await visit(t);
  assert.equal(await page.getByRole('heading', { name: 'PowerPoint Rehearsal Cut', exact: true }).count(), 1);
  assert.equal(await page.getByLabel('Cue 1 rehearsed time').inputValue(), '');
  assert.equal(await page.locator('#results').isVisible(), false);
  await syntheticTalk(page);
  await build(page);
  assert.equal(await page.locator('#result-title').evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await page.locator('#cut-list li h3').allTextContents(), ['Cue 1 · Opening','Cue 2 · Demo [fixed]']);
  assert.deepEqual(await page.locator('#cut-list li dd').allTextContents(), ['2:00','1:30','0:30','1:30','1:00','1:00','0:00','2:30']);
  assert.match(await page.locator('#finish').innerText(), /Start reserved Q&A at 2:30/);
  assert.match(await page.locator('#finish').innerText(), /End slot at 3:00/);
  assert.deepEqual(downloads, []);
});

test('downloads explicit UTF-8 TXT bytes for the reviewed plan', async t => {
  const { page, downloads } = await visit(t);
  await syntheticTalk(page);
  await page.getByLabel('Cue 1 name').fill('Résumé');
  await build(page);
  const button = page.getByRole('button', { name: 'Download cue sheet (.txt)' });
  assert.equal(await button.count(), 1, 'download is available for a feasible plan');
  const waiting = page.waitForEvent('download');
  await button.click();
  const d = await waiting;
  assert.equal(await d.failure(), null);
  assert.equal(d.suggestedFilename(), 'powerpoint-rehearsal-cut.txt');
  const bytes = await readFile(await d.path());
  const exact = ['PowerPoint Rehearsal Cut · 1.0.0','Presenter cue sheet — elapsed from the start (M:SS)','',
    'Presentation slot: 3:00 | Q&A reserve: 0:30','Rehearsed: 3:00 | Target: 2:30 | Cut: 0:30','',
    'Cue 1 · Résumé','  Rehearsed 2:00 | Target 1:30 | Cut 0:30 | Finish at 1:30',
    'Cue 2 · Demo [fixed]','  Rehearsed 1:00 | Target 1:00 | Cut 0:00 | Finish at 2:30','',
    'Finish slides at 2:30','Slack before Q&A: 0:00','Start reserved Q&A at 2:30','End slot at 3:00',''].join('\r\n');
  assert.deepEqual(bytes, Buffer.from(exact));
  await writeFile(path.join(evidence, 'synthetic-cue-sheet.txt'), bytes);
  assert.deepEqual(downloads, ['powerpoint-rehearsal-cut.txt']);
});

test('every edit invalidates visible and downloadable results until rebuilt', async t => {
  const { page, downloads } = await visit(t);
  await syntheticTalk(page);
  for (const change of [
    () => page.locator('#slot').fill('3:01'), () => page.locator('#reserve').fill('0:31'),
    () => page.getByLabel('Cue 1 name').fill('Revised'), () => page.getByLabel('Cue 1 rehearsed time').fill('2:01'),
    () => page.getByLabel('Keep fixed (cue 2)').uncheck(), () => add(page)
  ]) {
    await build(page);
    await change();
    assert.equal(await page.locator('#results').isVisible(), false, 'removed stale plan');
    assert.equal(await page.locator('#download').isDisabled(), true);
    assert.equal(await page.locator('#cut-list').textContent(), '');
    assert.match(await page.locator('#status').innerText(), /changed/i);
  }
  await page.getByLabel('Cue 3 rehearsed time').fill('0:05');
  await build(page);
  // Even a programmatic replacement that emits no input event must not export the wrong plan.
  await page.locator('#slot').evaluate(e => { e.value = '2:00'; });
  await page.locator('#download').click();
  assert.equal(await page.locator('#results').isVisible(), false);
  assert.deepEqual(downloads, []);
});

test('invalid times and impossible budgets explain recovery without losing entries or exporting', async t => {
  const { page, downloads } = await visit(t);
  await build(page);
  assert.equal(await page.locator('#slot').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#slot').evaluate(el => el === document.activeElement), true);
  await syntheticTalk(page);
  await page.getByLabel('Cue 1 rehearsed time').fill('2:60');
  assert.match(await page.locator('#err-time-1').innerText(), /M:SS/);
  await build(page);
  assert.equal(await page.getByLabel('Cue 1 rehearsed time').inputValue(), '2:60');
  assert.equal(await page.getByLabel('Cue 1 rehearsed time').evaluate(el => el === document.activeElement), true);
  await page.getByLabel('Cue 1 rehearsed time').fill('2:00');
  await page.locator('#slot').fill('1:30');
  await build(page);
  assert.match(await page.locator('#budget-error').innerText(), /short by 0:01.*[Ll]engthen/);
  assert.equal(await page.locator('#budget-error').evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('#results').isVisible(), false);
  assert.equal(await page.locator('#download').isDisabled(), true);
  await page.locator('#slot').fill('1:31');
  assert.equal(await page.locator('#budget-error').innerText(), '');
  await build(page);
  assert.deepEqual(await page.locator('#cut-list li').first().locator('dd').allTextContents(), ['2:00','0:01','1:59','0:01']);
  assert.deepEqual(downloads, []);
});

test('removing a cue renumbers retained slides, protects fixed time and clears its old result', async t => {
  const { page } = await visit(t);
  await syntheticTalk(page);
  await build(page);
  const remove = page.getByRole('button', {name:'Remove cue 1'});
  assert.equal(await remove.count(), 1);
  await remove.click();
  assert.equal(await page.locator('#results').isVisible(), false);
  assert.equal(await page.getByLabel('Cue 1 name').inputValue(), 'Demo');
  assert.equal(await page.getByLabel('Keep fixed (cue 1)').isChecked(), true);
  assert.equal(await page.getByLabel('Cue 2 name').count(), 0);
  assert.equal(await page.getByLabel('Cue 1 name').evaluate(el => el === document.activeElement), true);
  await build(page);
  assert.deepEqual(await page.locator('#cut-list li h3').allTextContents(), ['Cue 1 · Demo [fixed]']);
  assert.deepEqual(await page.locator('#cut-list li dd').allTextContents(), ['1:00','1:00','0:00','1:00']);
  assert.match(await page.locator('#finish').innerText(), /Slack before Q&A: 1:30/);
});

test('pastes are not silently repaired or truncated into valid timings or cue names', async t => {
  const { page, downloads } = await visit(t);
  await syntheticTalk(page);
  const paste = (selector, text) => page.locator(selector).evaluate((input, value) => {
    input.select();
    const transfer = new DataTransfer(); transfer.setData('text/plain', value);
    return input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
  }, text);
  for (const [field, raw] of [['#slot','3:\n00'],['#label-2','X'.repeat(81)],['#label-2','ok\u200b'],['#time-1','000:300']]) {
    await build(page);
    assert.equal(await paste(field, raw), false, 'refuse unsafe paste before browser normalization');
    assert.equal(await page.locator(field).getAttribute('aria-invalid'), 'true');
    assert.equal(await page.locator('#download').isDisabled(), true);
    await page.locator('#reserve').fill('0:29');
    await build(page);
    assert.equal(await page.locator('#results').isVisible(), false, 'unrelated edit cannot revive old input');
    const original = await page.locator(field).inputValue();
    await page.locator(field).fill('');
    await page.locator(field).fill(original);
  }
  await build(page);
  assert.equal(await page.locator('#results').isVisible(), true);
  assert.deepEqual(downloads, []);
});

test('export failure does not announce success or discard the valid cue sheet', async t => {
  const { page, downloads } = await visit(t);
  await syntheticTalk(page);
  await build(page);
  await page.evaluate(() => { URL.createObjectURL = () => { throw new Error('Synthetic denied download'); }; });
  await page.locator('#download').click();
  assert.match(await page.locator('#export-status').innerText(), /couldn’t prepare.*copy/i);
  assert.equal(await page.locator('#results').isVisible(), true);
  assert.deepEqual(downloads, []);
});

test('clears all entries and results only after confirmation, without claiming to delete downloads', async t => {
  const { page } = await visit(t);
  await syntheticTalk(page);
  await build(page);
  const clear = page.getByRole('button', { name: 'Clear inputs' });
  assert.equal(await clear.count(),1);
  page.once('dialog', d => d.dismiss());
  await clear.click();
  assert.equal(await page.locator('#results').isVisible(),true);
  page.once('dialog', d => d.accept());
  await clear.click();
  assert.equal(await page.locator('#results').isVisible(),false);
  assert.equal(await page.locator('#download').isDisabled(),true);
  assert.equal(await page.locator('#slot').inputValue(),'');
  assert.equal(await page.locator('#reserve').inputValue(),'0:00');
  assert.equal(await page.locator('.cue-row').count(),1);
  assert.equal(await page.getByLabel('Cue 1 name').inputValue(),'');
  assert.equal(await page.getByLabel('Cue 1 rehearsed time').inputValue(),'');
  assert.equal(await page.getByLabel('Keep fixed (cue 1)').isChecked(),false);
  assert.equal(await page.locator('#slot').evaluate(e => e === document.activeElement),true);
  assert.match(await page.locator('#status').innerText(),/downloads.*unchanged/i);
});

test('shows the slide budget while the slot and reserve are being edited', async t => {
  const { page } = await visit(t);
  assert.equal(await page.locator('#available').count(), 1);
  await page.locator('#slot').fill('14:05');
  await page.locator('#reserve').fill('2:10');
  assert.equal(await page.locator('#available').innerText(),'11:55 for slides');
  await page.locator('#reserve').fill('2:99');
  assert.equal(await page.locator('#available').textContent(),'');
  await page.locator('#reserve').fill('15:00');
  assert.match(await page.locator('#available').innerText(), /reserve exceeds the slot by 0:55/i);
});

test('dropping text on a timing field cannot bypass the single-line paste check', async t => {
  const { page } = await visit(t);
  await syntheticTalk(page); await build(page);
  const accepted = await page.locator('#slot').evaluate(el => {
    const data = new DataTransfer(); data.setData('text/plain','3:\n00');
    return el.dispatchEvent(new DragEvent('drop', { dataTransfer:data, bubbles:true, cancelable:true }));
  });
  assert.equal(accepted, false);
  await build(page);
  assert.match(await page.locator('#err-slot').innerText(), /type or paste/i);
  assert.equal(await page.locator('#download').isDisabled(),true);
});

const activeIs = (page, selector) => page.locator(selector).evaluate(el => el === document.activeElement);
const noPageOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
for (const width of [1280,390,320]) test(`keyboard workflow and readable cue sheet at ${width}px`, async t => {
  const { page } = await visit(t, width);
  const key = value => page.keyboard.press(value);
  const type = value => page.keyboard.type(value);
  assert.equal(await noPageOverflow(page), true);
  await page.screenshot({path:path.join(evidence, `empty-${width}.png`), fullPage:true});
  await key('Tab'); assert.equal(await activeIs(page,'.skip'),true);
  await key('Tab'); assert.equal(await activeIs(page,'header a'),true);
  assert.equal(await page.locator('header a').evaluate(e=>getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  await key('Shift+Tab'); await key('Enter'); await key('Tab'); assert.equal(await activeIs(page,'#slot'),true);
  await type('4:00'); await key('Tab'); assert.equal(await activeIs(page,'#reserve'),true);
  await key('ControlOrMeta+a'); await type('0:30'); await key('Tab');
  assert.equal(await activeIs(page,'#label-1'),true); await type('Recorded demo'); await key('Tab');
  await type('1:00'); await key('Tab'); await key('Space'); await key('Tab');
  assert.equal(await activeIs(page,'#add'),true); await key('Enter');
  assert.equal(await activeIs(page,'#label-2'),true); await type('Closing'); await key('Tab'); await type('3:00');
  for (let i=0;i<4;i++) await key('Tab');
  assert.equal(await activeIs(page,'button[type=submit]'),true); await key('Enter');
  assert.equal(await activeIs(page,'#result-title'),true);
  assert.deepEqual(await page.locator('#cut-list li dd').allTextContents(), ['1:00','1:00','0:00','1:00','3:00','2:30','0:30','3:30']);
  assert.equal(await noPageOverflow(page),true);
  for (const row of await page.locator('#cut-list li').all()) {
    for (const dd of await row.locator('dd').all()) {
      const box=await dd.boundingBox(); assert.ok(box.x>=0 && box.x+box.width<=width && box.width>0 && box.height>0);
    }
  }
  await page.screenshot({path:path.join(evidence,`review-${width}.png`),fullPage:true});
  await page.locator('#results').screenshot({path:path.join(evidence,`cues-${width}.png`)});
  await writeFile(path.join(evidence,`accessibility-${width}.txt`), await page.locator('body').ariaSnapshot());
  await key('Tab'); assert.equal(await activeIs(page,'#download'),true);
  const download=page.waitForEvent('download'); await key('Enter');
  const bytes=await readFile(await (await download).path()); assert.match(bytes.toString(), /Start reserved Q&A at 3:30\r\n/);
});

test('local custody with denied storage, literal markup, no interaction requests and no restored entries', async t => {
  const { page, context, requests } = await visit(t, 390, () => {
    window.custodyCalls = [];
    const blocked = name => () => { window.custodyCalls.push(name); throw new Error('Unavailable in synthetic test'); };
    for (const name of ['localStorage','sessionStorage','indexedDB','caches']) {
      Object.defineProperty(window, name, { configurable:true, get:blocked(name) });
    }
    Object.defineProperty(document,'cookie',{get:blocked('cookie read'),set:blocked('cookie write')});
    for (const name of ['fetch','XMLHttpRequest','WebSocket','EventSource']) window[name]=blocked(name);
    navigator.sendBeacon=blocked('beacon');
    document.addEventListener('securitypolicyviolation', () => window.custodyCalls.push('CSP violation'));
  });
  const initialRequests=[...requests];
  assert.deepEqual([...new Set(requests)].sort(), [url,...['app.mjs','core.mjs','style.css'].map(f=>new URL(f,url).href)].sort());
  const markup='<b data-synthetic="1">Deck 8</b>';
  await syntheticTalk(page); await page.getByLabel('Cue 1 name').fill(markup); await build(page);
  assert.match(await page.locator('#cut-list h3').first().innerText(), /<b data-synthetic="1">Deck 8<\/b>/);
  assert.equal(await page.locator('[data-synthetic]').count(),0);
  const download=page.waitForEvent('download'); await page.locator('#download').click();
  assert.ok((await readFile(await (await download).path(),'utf8')).includes(markup));
  await page.getByLabel('Cue 1 name').fill('X'.repeat(80)); await build(page);
  assert.equal(await noPageOverflow(page),true);
  assert.deepEqual(await context.cookies(),[]);
  assert.deepEqual(await page.evaluate(()=>window.custodyCalls),[]);
  assert.deepEqual(requests,initialRequests); assert.equal(page.url(),url);
  await page.reload();
  assert.equal(await page.getByLabel('Cue 1 name').inputValue(),'');
  assert.equal(await page.getByLabel('Cue 1 rehearsed time').inputValue(),'');
  assert.equal(await page.locator('#slot').inputValue(),''); assert.equal(await page.locator('#results').isVisible(),false);
  assert.equal(await page.locator('input[type=file]').count(),0);
});

test('row limit prevents a 101st cue without truncating the last cue or trapping editing', async t => {
  const { page } = await visit(t);
  await page.locator('#slot').fill('1:40');
  await page.locator('#add').evaluate(button => { for(let i=0;i<101;i++) button.click(); });
  assert.equal(await page.locator('.cue-row').count(),100); assert.equal(await page.locator('#add').isDisabled(),true);
  assert.match(await page.locator('#limit').innerText(), /100/);
  await page.locator('.time').evaluateAll(fields => { for(const f of fields){ f.value='0:01'; f.dispatchEvent(new Event('input',{bubbles:true})); } });
  await page.getByLabel('Cue 100 name').fill('Last cue'); await build(page);
  assert.equal(await page.locator('#cut-list li').count(),100);
  assert.match(await page.locator('#cut-list li').last().innerText(), /Last cue/);
  assert.equal(await page.locator('#cut-list dd').last().innerText(),'1:40');
  await page.getByRole('button',{name:'Remove cue 99',exact:true}).click();
  assert.equal(await page.getByLabel('Cue 99 name').inputValue(),'Last cue');
  assert.equal(await page.locator('#add').isDisabled(),false); assert.equal(await page.locator('#results').isVisible(),false);
});

test('checkbox names include their visible label and allocation help can be opened where results are read', async t => {
  const {page}=await visit(t);
  assert.equal(await page.getByRole('checkbox',{name:'Keep fixed (cue 1)',exact:true}).count(),1);
  await syntheticTalk(page); await build(page);
  const summary=page.locator('#results summary');
  await summary.focus(); await page.keyboard.press('Enter');
  assert.match(await page.locator('#results details').innerText(),/one second/);
  assert.match(await page.locator('#results details').innerText(),/slack/i);
});

test('at 390px the first rehearsed time input starts within the opening viewport', async t => {
  const {page}=await visit(t,390);
  const r=await page.getByLabel('Cue 1 rehearsed time').boundingBox();
  assert.ok(r.y<820,`First time field starts at ${r.y}px`);
});

test('change-only input from assistive tools refreshes the budget, marks errors and invalidates the sheet', async t => {
  const {page}=await visit(t);
  await syntheticTalk(page); await build(page);
  const change = value => page.locator('#slot').evaluate((field,v) => { field.value=v; field.dispatchEvent(new Event('change',{bubbles:true})); }, value);
  await change('4:00');
  assert.equal(await page.locator('#results').isVisible(),false);
  assert.equal(await page.locator('#available').innerText(),'3:30 for slides');
  await change('4:99');
  assert.equal(await page.locator('#slot').getAttribute('aria-invalid'),'true');
  assert.equal(await page.locator('#available').textContent(),'');
  await page.locator('#slot').fill('3:00'); await page.locator('#slot').press('Enter');
  assert.equal(await page.locator('#results').isVisible(),true);
  assert.equal(await page.locator('#download').isDisabled(),false);
});
