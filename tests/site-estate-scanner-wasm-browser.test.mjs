import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url = process.env.SCANNER_WASM_TOOL_URL || 'http://127.0.0.1:3411/tools/site-estate-scanner-wasm/';
const evidence = process.env.SCANNER_WASM_EVIDENCE_DIR;
assert.ok(evidence && isAbsolute(evidence), 'Set fresh absolute SCANNER_WASM_EVIDENCE_DIR');
await mkdir(evidence, { recursive: true });
const fixture = [
  'SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount',
  'S-risk,https://contoso.sharepoint.com/sites/risk,Risky Hub,,unknown,0,Unknown,public,allowed,none,900',
  'S-departed,https://contoso.sharepoint.com/sites/old,Old Project,left@example.com,left,1,2024-01-01,private,blocked,Confidential,10',
  'S-clean,https://contoso.sharepoint.com/sites/team,Team Hub,owner@example.com,unknown,3,2026-11-01,private,blocked,Confidential,42',
].join('\n');
async function download(page, id) {
  const pending = page.waitForEvent('download');
  await page.locator(id).click();
  const d = await pending;
  assert.equal(await d.failure(), null);
  return readFile(await d.path(), 'utf8');
}
test('python wasm runtime loads locally and scans on this device', { timeout: 240000 }, async (t) => {
  const b = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'] });
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [], requests = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => requests.push(r.url()));
  await p.addInitScript(() => {
    window.custodyCalls = [];
    for (const [o, k] of [[Storage.prototype, 'setItem'], [navigator, 'sendBeacon']]) o[k] = function () { window.custodyCalls.push(k); throw Error('Unexpected custody call'); };
  });
  await p.goto(url);
  await p.waitForFunction(() => window.__scannerReady === true, null, { timeout: 180000 });
  assert.match(await p.locator('#python-version').textContent(), /Python 3\./);
  assert.match(await p.locator('#runtime-status').textContent(), /ready/);
  await p.locator('#input').fill(fixture);
  await p.locator('#confirm').check();
  await p.locator('#review-date').fill('2026-12-07');
  await p.locator('#scan').click();
  assert.equal(await p.locator('#results').isVisible(), true);
  assert.match(await p.locator('#summary').textContent(), /3 sites · 2 primary owners · 11 findings/);
  const queue = await p.locator('#queue-rows h3').allInnerTexts();
  assert.match(queue[0], /Risky Hub — PublicExternalSite/);
  assert.match(queue[2], /Team Hub — OwnerStatusUnknown/);
  const json = JSON.parse(await download(p, '#json'));
  assert.equal(json.findings.length, 11);
  assert.equal(json.counts.byType.OwnerStatusUnknown, 1);
  const csv = await download(p, '#csv');
  assert.match(csv, /OwnerStatusUnknown/);
  assert.equal(csv.trimEnd().split('\r\n').length, 4);
  assert.deepEqual(await p.evaluate(() => window.custodyCalls), []);
  assert.equal(await p.evaluate(() => localStorage.length + sessionStorage.length), 0);
  assert.ok(requests.every((r) => r.startsWith(url)), 'all requests same-origin under the tool: ' + requests.join(','));
  assert.deepEqual(errors, []);
  await p.screenshot({ path: evidence + '/scanner-wasm-desktop.png' });
});
