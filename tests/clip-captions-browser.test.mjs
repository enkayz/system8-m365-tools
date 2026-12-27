// Synthetic captions only. No PowerPoint or tenant access.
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
const url = process.env.CLIP_TOOL_URL, evidence = process.env.CLIP_EVIDENCE_DIR;
assert.ok(url && url.endsWith('/tools/powerpoint-clip-captions/') && evidence, 'Set CLIP_TOOL_URL and CLIP_EVIDENCE_DIR');
let browser;
before(async () => {
  await mkdir(evidence, {recursive:true});
  browser = await chromium.launch({headless:true});
});
after(async () => { await browser?.close(); });
const start = '00:00:02.250', end = '00:00:05.000';
const whole = '2\n00:00:02,500 --> 00:00:04,000\nStop & listen.\nSecond line.\n';
const expected = 'WEBVTT\n\n00:00:00.250 --> 00:00:01.750\nStop &amp; listen.\nSecond line.\n';
async function use(width, action) {
  const ctx = await browser.newContext({ viewport:{ width, height:880 }, isMobile:width<600, hasTouch:width<600 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(2500);
  const faults = [], network = [];
  page.on('pageerror', e => faults.push(e.message));
  page.on('console', m => { if (['error','warning'].includes(m.type())) faults.push(m.text()); });
  page.on('request', r => network.push([r.method(), r.url()]));
  try {
    await page.goto(url);
    assert.equal(await page.locator('h1').textContent().catch(() => ''), 'PowerPoint Clip Captions');
    const input = buf => page.locator('#srt').setInputFiles({name:'fixture.srt',mimeType:'text/plain',buffer:Buffer.from(buf)});
    const set = async (text, from=start, to=end) => {
      await input(text);
      await page.fill('#start',from);
      await page.fill('#end',to);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
    };
    await action(page, set, input);
    assert.deepEqual(faults, []);
    assert.ok(network.every(([verb, u]) => verb==='GET' && [url, ...['core.mjs','app.mjs','style.css'].map(f=>url+f)].includes(u)), JSON.stringify(network));
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]), [0,0,'']);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  } finally { await ctx.close(); }
}
test('keyboard review preserves the gap from the clip start and shows plain captions', () => use(1280,async(p,set)=>{
  await p.keyboard.press('Tab');
  assert.ok(await p.locator('.skip').evaluate(el=>el===document.activeElement));
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(()=>getComputedStyle(document.activeElement).outlineColor),'rgb(255, 255, 255)');
  await set(whole);
  await p.waitForSelector('#preview');
  assert.equal(await p.inputValue('#preview'),expected);
  assert.match(await p.innerText('#counts'),/1 caption/);
}));
const cut = '1\n00:00:01,000 --> 00:00:02,500\nFirst words\n\n'+whole+'\n3\n00:00:04,000 --> 00:00:05,300\nLast words';
test('a caption cut at each end needs a decision; changes invalidate confirmation',()=>use(360, async (p,set)=>{
  await set(cut);
  await p.waitForSelector('#edge-1');
  assert.ok(await p.isHidden('#preview'));
  await p.fill('#edge-1','Words');
  await p.click('#keep-1');
  await p.click('#omit-3');
  assert.equal(await p.inputValue('#preview'),expected.replace('WEBVTT\n\n','WEBVTT\n\n00:00:00.000 --> 00:00:00.250\nWords\n\n'));
  await p.fill('#edge-1','<i>oops</i>');
  assert.ok(await p.isHidden('#preview'));
  await p.click('#keep-1');
  assert.match(await p.innerText('#notice'),/markup|plain text/i);
  assert.equal(await p.locator('main i').count(),0);
  await p.fill('#edge-1','Adjusted & ready');
  await p.click('#keep-1');
  assert.match(await p.inputValue('#preview'),/Adjusted &amp; ready/);
}));
test('edits and Clear discard old results and pending file reads cannot restore them',()=>use(390,async(p,set,input)=>{
  await set(whole);
  await p.waitForSelector('#preview');
  await p.fill('#end','00:00:02');
  assert.ok(await p.isHidden('#result'));
  await p.locator('#end').blur();
  assert.match(await p.innerText('#error'),/after/);
  await p.fill('#end',end);
  await p.click('[type=submit]');
  await p.waitForSelector('#preview');
  await input(Buffer.from([0xff,0xfe]));
  assert.ok(await p.isHidden('#result'));
  await p.click('[type=submit]');
  await p.waitForFunction(()=>document.querySelector('#error').textContent.includes('UTF-8'));
  await input('1\n00:00:00,000 --> 00:00:01,000\n<img src=x>');
  await p.click('[type=submit]');
  await p.waitForFunction(()=>document.querySelector('#error').textContent.includes('markup'));
  assert.equal(await p.locator('img').count(),0);
  await input(Buffer.alloc(524289,65));
  assert.match(await p.innerText('#error'), /512 KiB/);
  await p.evaluate(()=>{
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function(){return new Promise(resolve=>{window.finish = () => resolve(read.call(this));});};
  });
  await set(whole);
  await p.waitForFunction(()=>!!window.finish);
  await p.click('#clear');
  await p.evaluate(()=>window.finish());
  await p.waitForFunction(()=>document.querySelector('#progress').textContent==='');
  await p.evaluate(()=>new Promise(r=>setTimeout(r,60)));
  assert.ok(await p.isHidden('#result'));
  assert.equal(await p.inputValue('#srt'),'');
  assert.equal(await p.inputValue('#preview'),'');
}));
test('explicit save exports the reviewed bytes to a neutral name and blocks stale selection',()=>use(1280,async(p,set)=>{
  await p.screenshot({path:path.join(evidence,'initial.png'),fullPage:true});
  await set(cut);
  await p.fill('#edge-1','Ready');
  await p.click('#keep-1');
  await p.click('#omit-3');
  const save = p.getByRole('button',{name:'Download .vtt',exact:true});
  assert.equal(await save.count(),1);
  const wait = p.waitForEvent('download');
  await save.focus();
  await p.keyboard.press('Enter');
  const file = await wait;
  assert.equal(file.suggestedFilename(),'clip.vtt');
  assert.equal(await readFile(await file.path(),'utf8'),expected.replace('WEBVTT\n\n','WEBVTT\n\n00:00:00.000 --> 00:00:00.250\nReady\n\n'));
  assert.match(await p.innerText('#output'),/Playback.*Insert Captions/);
  await p.screenshot({path:path.join(evidence,'review.png'),fullPage:true});
  let count = 0;
  p.on('download',()=>count++);
  await p.evaluate(()=>document.querySelector('#edge-1').value='not reviewed');
  await save.click();
  assert.ok(await p.isHidden('#output'));
  await p.click('#keep-1');
  await p.evaluate(()=>document.querySelector('#start').value='00:00:01');
  await save.click();
  assert.ok(await p.isHidden('#result'));
  assert.equal(count,0);
}));
test('returning to review without changing source or times keeps corrected words',()=>use(375,async(p,set)=>{
  await set('1\n00:00:01,000 --> 00:00:08,000\nOld words');
  await p.fill('#edge-1','Kept words');
  await p.click('#keep-1');
  await p.click('[type=submit]');
  await p.waitForSelector('#edge-1');
  assert.equal(await p.inputValue('#edge-1'),'Kept words');
  assert.match(await p.innerText('#counts'),/1 caption overlaps/);
  assert.equal(await p.inputValue('#preview'),'WEBVTT\n\n00:00:00.000 --> 00:00:02.750\nKept words\n');
  await p.screenshot({path:path.join(evidence,'phone.png'),fullPage:true});
}));
for (const width of [1366, 320]) {
  test(`one Clear activation from an invalid time empties the selected file at ${width}px`,()=>use(width, async (p,set)=>{
    for (const value of ['oops','00:00:00']) {
      await set('1\n00:00:00,000 --> 00:00:02,000\nSynthetic','00:00:00','00:00:03');
      await p.waitForSelector('#preview');
      await p.fill('#end',value);
      assert.equal(await p.evaluate(()=>document.activeElement.id),'end');
      const clear = p.getByRole('button',{name:'Clear',exact:true});
      if (width===320) await clear.tap();
      else await clear.click();
      assert.equal(await p.locator('#srt').evaluate(el=>el.files.length),0);
      assert.equal(await p.inputValue('#end'),'');
      assert.equal(await p.innerText('#error'),'');
      assert.equal(await p.evaluate(()=>document.activeElement.id),'srt');
      assert.ok(await p.isHidden('#result'));
    }
  }));
}
