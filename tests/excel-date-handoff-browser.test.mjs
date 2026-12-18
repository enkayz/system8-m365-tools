import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url = process.env.EXCEL_HANDOFF_TOOL_URL;
const evidence = process.env.EXCEL_HANDOFF_EVIDENCE_DIR;
assert.ok(url, 'EXCEL_HANDOFF_TOOL_URL is required');
assert.ok(evidence && path.isAbsolute(evidence), 'EXCEL_HANDOFF_EVIDENCE_DIR must be absolute');
await mkdir(evidence, { recursive: true });

async function visit(t, width = 1280, instrument) {
  const browser = await chromium.launch({ executablePath, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 820 : 920 }, acceptDownloads: true });
  const requests = [];
  const allowed = new Set([url, ...['style.css','app.mjs','core.mjs'].map(file => new URL(file, url).href)]);
  await context.route('**/*', async route => {
    const req = route.request();
    requests.push({ url: req.url(), method: req.method(), body: req.postData() });
    if (allowed.has(req.url()) && req.method() === 'GET' && req.postData() === null) await route.continue();
    else await route.abort();
  });
  if (instrument) await context.addInitScript(instrument);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(url);
  return { page, context, requests, allowed };
}

// Only synthetic inputs are written to test artifacts.
async function fillSample(page) {
  await page.getByLabel('Raw serials', { exact: true }).fill('\n40729\n\n40730\n\n');
  await page.getByLabel('Pasted row', { exact: true }).fill('2');
  await page.getByLabel('Original date', { exact: true }).fill('2011-07-05');
  await page.getByLabel('1904 system', { exact: true }).check();
}

test('empty start to a verified, downloadable, aligned numeric column', async t => {
  const { page } = await visit(t);
  assert.equal(await page.getByRole('heading', { name: 'Excel Date Handoff', exact: true }).count(), 1);
  assert.equal(await page.getByLabel('Raw serials', { exact: true }).inputValue(), '');
  assert.equal(await page.locator('input[type=radio]:checked').count(), 0);
  assert.equal(await page.getByRole('button', {name: 'Download TXT'}).count(), 0);
  await fillSample(page);
  await page.getByRole('button', { name: 'Review dates' }).click();
  const expected = '\n39267\n\n39268\n\n';
  assert.equal(await page.getByLabel('Destination serials', { exact: true }).inputValue(), expected);
  assert.match(await page.locator('#summary').innerText(), /1900.*1904/);
  assert.deepEqual(await page.locator('#date-rows tr').nth(1).locator('th,td').allInnerTexts(), ['2','40729','2011-07-05','39267']);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download TXT'}).click();
  const dl = await waiting;
  assert.equal(await dl.failure(), null);
  assert.equal(dl.suggestedFilename(), 'excel-date-handoff-1904.txt');
  const destination = path.join(evidence, 'synthetic-1904.txt');
  await dl.saveAs(destination);
  assert.deepEqual(await readFile(destination), Buffer.from(expected));
});

async function noResult(page) {
  assert.equal(await page.locator('#results').isVisible(), false);
  assert.equal(await page.locator('#output').inputValue(), '');
  assert.equal(await page.locator('#date-rows').textContent(), '');
  assert.equal(await page.locator('#summary').textContent(), '');
  assert.equal(await page.locator('#download').isDisabled(), true);
  assert.equal(await page.locator('#select').isDisabled(), true);
}

test('edits immediately revoke review and export; row-specific errors preserve input for repair', async t => {
  const { page } = await visit(t);
  const review = page.getByRole('button', {name:'Review dates'});
  await fillSample(page);
  for (const change of [
    () => page.locator('#column').fill('60\n40729'),
    () => page.locator('#row').fill('1'),
    () => page.locator('#date').fill('2011-07-06'),
    () => page.getByLabel('1900 system', { exact:true }).check(),
  ]) {
    await review.click();
    assert.equal(await page.locator('#results').isVisible(), true);
    await change();
    await noResult(page);
    await fillSample(page);
  }
  const bad = '40729\n=1+1\n<em id="synthetic">text</em>\n1.5\n\t';
  await page.locator('#column').fill(bad);
  assert.match(await page.locator('#column-error').innerText(), /Row 2:.*formula/i);
  await review.click();
  await noResult(page);
  assert.equal(await page.locator('#column').inputValue(), bad);
  assert.equal(await page.locator('#column').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#column').evaluate(e => document.activeElement === e), true);
  assert.match(await page.locator('#column-error').innerText(), /Row 5:.*tab/i);
  assert.equal(await page.locator('#synthetic').count(), 0);
  await fillSample(page);
  await review.click();
  await page.getByRole('button', {name:'Select column'}).click();
  assert.deepEqual(await page.locator('#output').evaluate(e => [document.activeElement === e, e.selectionStart, e.selectionEnd]), [true,0,'\n39267\n\n39268\n\n'.length]);
  // Even a silent field restore between review and a button activation must not export the old result.
  await page.locator('#row').evaluate(e => { e.value = '1'; });
  await page.getByRole('button', {name:'Select column'}).click();
  await noResult(page);
  await fillSample(page);
  await review.click();
  await page.getByRole('button', {name:'Clear inputs'}).click();
  await noResult(page);
  for (const id of ['column','date','row']) assert.equal(await page.locator('#'+id).inputValue(), '');
  assert.equal(await page.locator(':checked').count(), 0);
});

async function tabTo(page, selector) {
  for (let i = 0; i < 24; i++) {
    if (await page.locator(selector).evaluate(e => e === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`Tab never reached ${selector}`);
}

for (const width of [320, 390, 1280]) test(`${width}px keyboard handoff, paged date review and complete TXT`, async t => {
  const { page } = await visit(t, width);
  const snap = name => page.screenshot({ path: path.join(evidence, `${name}-${width}.png`), fullPage: true });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.ok(await fits());
  await snap('initial');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.skip').evaluate(e => e.matches(':focus-visible')), true);
  await page.keyboard.press('Tab');
  const headerFocus = await page.locator('header a').evaluate(e => [e.matches(':focus-visible'), getComputedStyle(e).outlineColor, getComputedStyle(e).outlineWidth]);
  assert.deepEqual(headerFocus, [true,'rgb(255, 255, 255)','3px']);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#main').evaluate(e => document.activeElement === e), true);
  await tabTo(page, '#column');
  const source = ['0', ...Array(23).fill('60'), '', '2957003', '0'];
  await page.locator('#column').fill(source.join('\n'));
  await tabTo(page, '#row'); await page.keyboard.type('1');
  await tabTo(page, '#date'); await page.locator('#date').fill('1904-01-01');
  await tabTo(page, '#target'); await page.keyboard.press('Space');
  await tabTo(page, '#review'); await page.keyboard.press('Enter');
  assert.equal(await page.locator('#review-heading').evaluate(e => document.activeElement === e), true);
  assert.equal(await page.locator('#date-rows tr').count(), 25);
  assert.equal(await page.locator('#prev').isDisabled(), true);
  await tabTo(page, '#next'); await page.keyboard.press('Enter');
  assert.deepEqual(await page.locator('#date-rows tr').first().locator('th,td').allInnerTexts(), ['26','2957003','9999-12-31','2958465']);
  assert.equal(await page.locator('#next').isDisabled(), true);
  assert.match(await page.locator('#range').innerText(), /26–27 of 27/);
  assert.ok(await fits());
  await snap('review');
  const pending = page.waitForEvent('download');
  await tabTo(page, '#download'); await page.keyboard.press('Enter');
  const dl = await pending;
  assert.equal(dl.suggestedFilename(), 'excel-date-handoff-1900.txt');
  const expected = ['1462', ...Array(23).fill('1522'), '', '2958465', '1462'].join('\n') + '\n';
  assert.equal(await readFile(await dl.path(), 'utf8'), expected);
  await page.locator('#prev').click();
  assert.equal(await page.locator('#date-rows tr').count(), 25);
  await page.locator('#target').focus(); await page.keyboard.press('ArrowRight');
  await noResult(page);
  await tabTo(page, '#review'); await page.keyboard.press('Enter');
  assert.match(await page.locator('#summary').innerText(), /same system.*unchanged/i);
  assert.equal(await page.locator('#output').inputValue(), source.join('\n') + '\n');
});

test('entered values stay in the tab, including when download creation is denied', async t => {
  const { page, context, requests, allowed } = await visit(t, 1280, () => {
    window.deniedCalls = [];
    function deny(obj, key) {
      Object.defineProperty(obj, key, {configurable:true, get() {
        window.deniedCalls.push(key);
        throw new DOMException('Unavailable in this test', 'NotAllowedError');
      }});
    }
    for (const key of ['localStorage','sessionStorage','indexedDB','caches']) deny(window, key);
    for (const key of ['clipboard', 'permissions', 'serviceWorker']) deny(navigator, key);
  });
  assert.deepEqual([...new Set(requests.map(r => r.url))].sort(), [...allowed].sort());
  const requestCount = requests.length;
  assert.equal(await page.locator('input[type=file]').count(), 0);
  const cookieJar = await context.cookies();
  await fillSample(page);
  await page.getByRole('button', {name:'Review dates'}).click();
  const requested = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download TXT'}).click();
  assert.equal(await readFile(await (await requested).path(), 'utf8'), '\n39267\n\n39268\n\n');
  await page.evaluate(() => { URL.createObjectURL = () => { throw new DOMException('Blocked', 'NotAllowedError'); }; });
  await page.getByRole('button', {name:'Download TXT'}).click();
  assert.match(await page.locator('#export-status').innerText(), /download.*select column/i);
  await page.getByRole('button', {name:'Select column'}).click();
  assert.equal(await page.locator('#output').inputValue(), '\n39267\n\n39268\n\n');
  assert.deepEqual(await page.evaluate(() => window.deniedCalls), []);
  assert.deepEqual(await context.cookies(), cookieJar);
  assert.equal(requests.length, requestCount);
  assert.ok(requests.every(r => allowed.has(r.url) && r.method === 'GET' && r.body === null));
  assert.equal(new URL(page.url()).search, '');
  await writeFile(path.join(evidence, 'custody.json'), JSON.stringify({duringUse: requests.length - requestCount,
    initialAssets: requests.map(r => new URL(r.url).pathname), restrictedApiCalls: await page.evaluate(() => window.deniedCalls)}, null, 2));
  await page.reload();
  await noResult(page);
  assert.equal(await page.locator('#column').inputValue(), '');
  assert.equal(await page.locator(':checked').count(), 0);
});

test('320px: show custody before paste, align the anchor fields and explain the unchecked setting without selecting it', async t => {
  const { page } = await visit(t, 320);
  const note = page.getByText('In this tab only · No sign-in or upload', {exact:true});
  const position = async locator => (await locator.boundingBox()).y;
  assert.ok(await position(note) < await position(page.locator('#column')), 'show custody before data entry');
  assert.ok(Math.abs(await position(page.locator('#row')) - await position(page.locator('#date'))) <= 1);
  await page.getByText('Where to check in Excel', {exact:true}).click();
  assert.match(await page.locator('.settings details[open]').innerText(), /Checked means 1904; unchecked means 1900/);
  assert.equal(await page.locator(':checked').count(), 0);
  await fillSample(page);
  await page.getByRole('button', {name:'Clear inputs'}).click();
  await page.locator('#column').fill('40729');
  await page.locator('#row').fill('1');
  await page.locator('#date').fill('2011-07-05');
  await page.getByRole('button', {name:'Review dates'}).click();
  await noResult(page);
  assert.equal(await page.locator('#target').evaluate(e => e === document.activeElement), true);
  assert.match(await page.locator('#target-error').innerText(), /choose the destination/i);
  await page.getByLabel('1904 system', {exact:true}).check();
  await page.locator('#column').fill('40729\n60');
  await page.getByRole('button', {name:'Review dates'}).click();
  assert.match(await page.locator('#column-error').innerText(), /Row 2:.*60.*1900.*not a real date/i);
  await noResult(page);
  await page.locator('#column').fill('40729\n40730');
  await page.getByRole('button', {name:'Review dates'}).click();
  assert.equal(await page.locator('#output').inputValue(), '39267\n39268\n');
});
