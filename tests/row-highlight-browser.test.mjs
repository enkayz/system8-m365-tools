// Synthetic rules only. No Excel or tenant access.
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
const url = process.env.ROW_TOOL_URL, evidence = process.env.ROW_EVIDENCE_DIR;
assert.ok(url && url.endsWith('/tools/excel-row-highlight/') && evidence, 'Set ROW_TOOL_URL and ROW_EVIDENCE_DIR');
let browser;
before(async () => {
  await mkdir(evidence, {recursive:true});
  browser = await chromium.launch({headless:true});
});
after(async () => { await browser?.close(); });
async function check(width, action) {
  const context = await browser.newContext({ viewport:{width,height:900}, acceptDownloads:true,
    isMobile:width<600, hasTouch:width<600 });
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {if (['warning','error'].includes(m.type())) errors.push(m.text());});
  page.on('request', r => requests.push([r.method(),r.url(),r.postData()]));
  page.setDefaultTimeout(3000);
  try {
    const response = await page.goto(url);
    assert.equal(response.status(), 200, 'Worksheet route must serve HTML');
    assert.equal(await page.locator('h1').textContent(), 'Excel Row Highlight');
    await action(page);
    assert.deepEqual(errors, []);
    assert.ok(requests.every(([method,u,body]) => method==='GET' && u.startsWith(url) && !body && !/[?#]/.test(u)));
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  } finally { await context.close(); }
}
for (const width of [1366,390]) test(`Build from the keyboard, inspect the rule at ${width}`, () => check(width, async p=>{
  await p.keyboard.press('Tab');
  assert.equal(await p.locator(':focus').getAttribute('href'),'#main');
  await p.keyboard.press('Tab');
  assert.equal(await p.locator(':focus').getAttribute('href'),'/tools/');
  assert.equal(await p.locator(':focus').evaluate(el=>getComputedStyle(el).outlineColor),'rgb(255, 255, 255)');
  await p.keyboard.press('Tab');
  assert.equal(await p.locator(':focus').getAttribute('id'),'range');
  await p.fill('#range','B8:AG95'); await p.fill('#column','aa'); await p.fill('#status','In review');
  await p.press('#status','Enter');
  await p.locator('#formula').waitFor();
  assert.equal(await p.innerText('#formula'),'=$AA8="In review"');
  assert.equal(await p.innerText('#applies'),'=$B$8:$AG$95');
  assert.deepEqual(await p.locator('tbody tr').allTextContents(),['B8AA8','AG8AA8','B95AA95','AG95AA95']);
  assert.match(await p.innerText('#setup'),/B8:AG95/);
  await p.screenshot({path:path.join(evidence,`row-${width}.png`),fullPage:true});
}));

test('an existing reference is checked across the range, including off-grid moves', () => check(375, async p=>{
  const current = p.locator('#current');
  assert.equal(await current.count(),1);
  await p.fill('#status','On hold');
  for (const [ref,last,verdict] of [['D2','I80','different'],['$D$2','D2','different'],['$D2','D80','same'],['XFD2','Outside grid','outside']]) {
    await current.fill(ref);
    await p.click('button.primary');
    assert.equal(await p.locator('tbody tr:last-child td:last-child').textContent(),last);
    assert.ok((await p.innerText('#verdict')).includes(verdict));
    assert.equal(await p.innerText('#formula'),'=$D2="On hold"');
  }
}));

test('rejects malformed fields, hides stale output and preserves unrelated inputs', () => check(320, async p=>{
  await p.fill('#status','Pending'); await p.click('button.primary');
  for (const [id,invalid,value] of [['range','XFE2:XFE3','A2:F80'],['column','2A','D'],['status','X"&1&"','Pending'],['current','<img src=x>','$D2']]) {
    await p.fill('#'+id,invalid);
    assert.equal(await p.isVisible('#result'), false);
    assert.equal(await p.getAttribute('#'+id,'aria-invalid'),'true');
    assert.ok(await p.innerText('#'+id+'-error'));
    await p.click('button.primary');
    assert.equal(await p.locator(':focus').getAttribute('id'),id);
    await p.fill('#'+id,value); await p.click('button.primary');
    assert.equal(await p.innerText('#formula'),'=$D2="Pending"');
  }
  const changed = await p.locator('#column').evaluate(el=>{
    const cb = new DataTransfer(); cb.setData('text/plain','A\nB');
    return el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cb,cancelable:true,bubbles:true}));
  });
  assert.equal(changed,false);
  assert.equal(await p.isVisible('#result'),false);
  assert.match(await p.innerText('#column-error'),/one value/);
  await p.click('button.primary'); assert.equal(await p.isVisible('#result'),false);
  await p.fill('#column','A'); await p.click('button.primary');
  assert.equal(await p.innerText('#formula'),'=$A2="Pending"');
  await p.click('#clear');
  assert.equal(await p.isVisible('#result'),false);
  for (const id of ['column','range','status','current']) assert.equal(await p.inputValue('#'+id),'');
  assert.ok(!(await p.locator('body').textContent()).includes('Pending'));
}));

test('text note contains the exact selection, rule, comparison and recovery', () => check(390, async p=>{
  await p.fill('#range','Z6:AB120'); await p.fill('#column','AB');
  await p.fill('#status','On  hold'); await p.fill('#current','AB$6');
  await p.click('button.primary');
  assert.equal(await p.locator('#download').count(),1);
  const pending = p.waitForEvent('download'); await p.click('#download');
  const downloaded = await pending;
  assert.equal(downloaded.suggestedFilename(),'excel-row-highlight.txt');
  const text = await readFile(await downloaded.path(),'utf8');
  for (const part of ['1.0.0','Z6:AB120','=$AB6="On  hold"','=$Z$6:$AB$120','AB$6','AB120','AD6','Manage Rules','Fill','remove']) assert.ok(text.includes(part),part);
  assert.doesNotMatch(text,/columns below/, 'The note lists the checks before the verdict');
  await p.evaluate(()=>{document.querySelector('#status').value='Other';});
  await p.click('#download');
  assert.equal(await p.isVisible('#result'),false);
}));

test('explicit formula copy with manual recovery when denied', () => check(1366, async p=>{
  await p.fill('#status','Pending'); await p.click('button.primary');
  assert.equal(await p.locator('#copy').count(),1);
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true, value:{
    writeText: async value=>{ window.copied = value; }
  }}));
  await p.click('#copy');
  assert.equal(await p.evaluate(()=>window.copied),'=$D2="Pending"');
  assert.match(await p.innerText('#notice'),/copied/);
  await p.evaluate(()=>{navigator.clipboard.writeText = async ()=>{ throw new DOMException('Denied','NotAllowedError'); };});
  await p.click('#copy');
  assert.match(await p.innerText('#notice'),/manually/);
  assert.equal(await p.innerText('#formula'),'=$D2="Pending"');
  await p.fill('#range','B8:D8');
  assert.equal(await p.innerText('#notice'),'');
}));

test('reports a reference error immediately even with a missing status', () => check(390, async p=>{
  await p.fill('#current','D0');
  assert.equal(await p.getAttribute('#current','aria-invalid'),'true');
  await p.fill('#current','$D2');
  assert.equal(await p.getAttribute('#current','aria-invalid'),'false');
  await p.fill('#status','Pending'); await p.click('button.primary');
  assert.ok((await p.innerText('#verdict')).includes('same'));
}));
