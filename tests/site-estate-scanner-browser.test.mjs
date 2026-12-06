import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || '/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const url = process.env.SCANNER_TOOL_URL || 'http://127.0.0.1:3411/tools/site-estate-scanner/';
const evidence = process.env.SCANNER_EVIDENCE_DIR;
assert.ok(evidence && isAbsolute(evidence), 'Set fresh absolute SCANNER_EVIDENCE_DIR');
await mkdir(evidence, { recursive: true });
const fixture = [
  'SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount',
  'S-risk,https://contoso.sharepoint.com/sites/risk,Risky Hub,,unknown,0,Unknown,public,allowed,none,900',
  'S-departed,https://contoso.sharepoint.com/sites/old,Old Project,left@example.com,left,1,2024-01-01,private,blocked,Confidential,10',
  'S-clean,https://contoso.sharepoint.com/sites/team,Team Hub,owner@example.com,active,3,2026-11-01,private,blocked,Confidential,42',
].join('\n');
async function download(page, id) {
  const pending = page.waitForEvent('download');
  await page.locator(id).click();
  const d = await pending;
  assert.equal(await d.failure(), null);
  return readFile(await d.path(), 'utf8');
}
test('scan, filter, downloads, invalidation and clear', async (t) => {
  const b = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'] });
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [], requests = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => requests.push(r.url()));
  await p.goto(url);
  assert.equal(await p.locator('#input').inputValue(), '');
  await p.locator('#input').fill(fixture);
  await p.locator('#scan').click();
  assert.match(await p.locator('#error').textContent(), /Confirm/);
  await p.locator('#confirm').check();
  await p.locator('#review-date').fill('2026-12-07');
  await p.locator('#scan').click();
  assert.equal(await p.locator('#results').isVisible(), true);
  assert.match(await p.locator('#summary').textContent(), /3 sites · 2 primary owners · 10 findings/);
  const queue = await p.locator('#queue-rows h3').allInnerTexts();
  assert.match(queue[0], /Risky Hub — PublicExternalSite/);
  assert.match(queue[1], /Old Project — DepartedOwnerSite/);
  assert.match(queue[2], /Team Hub — No findings/);
  await p.locator('#filter').selectOption('DepartedOwnerSite');
  assert.equal(await p.locator('#rows .result-row').count(), 1);
  await p.locator('#filter').selectOption('');
  const json = JSON.parse(await download(p, '#json'));
  assert.equal(json.queue.length, 3);
  assert.equal(json.queue[0].topFinding, 'PublicExternalSite');
  assert.equal(json.findings.length, 10);
  const csv = await download(p, '#csv');
  assert.match(csv, /"1","S-risk"/);
  assert.match(csv, /OwnerlessSite/);
  assert.equal(csv.trimEnd().split('\r\n').length, 4);
  await p.locator('#stale-days').fill('30');
  assert.equal(await p.locator('#results').isVisible(), false);
  assert.equal(await p.locator('#json').isDisabled(), true);
  await p.locator('#clear').click();
  assert.equal(await p.locator('#input').inputValue(), '');
  assert.equal(await p.locator('#confirm').isChecked(), false);
  assert.equal(await p.locator('#stale-days').inputValue(), '365');
  assert.equal(await p.locator('#input').evaluate((e) => e === document.activeElement), true);
  assert.deepEqual(errors, []);
  assert.ok(requests.every((r) => r.startsWith(url)));
  await p.screenshot({ path: evidence + '/scanner-js-desktop.png' });
});
