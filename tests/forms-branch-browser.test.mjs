import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dashboard = path.join(homedir(), 'projects/system8-m365-dashboard');
let modulePath = process.env.PLAYWRIGHT_MODULE;
if (!modulePath) { try { modulePath = require.resolve('playwright'); } catch { modulePath = path.join(dashboard,'node_modules/playwright'); } }
const { chromium } = require(modulePath);
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE || (existsSync('/opt/google/chrome/chrome') ? '/opt/google/chrome/chrome' : undefined);
const url = process.env.FORMS_BRANCH_TOOL_URL, evidence = process.env.FORMS_BRANCH_EVIDENCE_DIR;
assert.ok(url, 'FORMS_BRANCH_TOOL_URL is required (trailing slash or index.html)');
assert.ok(evidence && path.isAbsolute(evidence), 'FORMS_BRANCH_EVIDENCE_DIR must be absolute');
await mkdir(evidence, { recursive:true });

async function visit(t, width = 1260) {
  const browser = await chromium.launch({ executablePath, headless:true, args:['--disable-dev-shm-usage','--disable-gpu','--no-sandbox'] });
  t.after(() => browser.close());
  const mobile = width < 600;
  const context = await browser.newContext({ viewport:{width,height:mobile ? 820 : 880}, isMobile:mobile, hasTouch:mobile, acceptDownloads:true });
  const errors = [], requests = [], allowed = new Set([url, ...['app.mjs','style.css','core.mjs'].map(p => new URL(p,url).href)]);
  await context.route('**/*', async r => {
    const req = r.request(); requests.push(req.url());
    if (allowed.has(req.url()) && req.method() === 'GET' && !req.postData()) await r.continue();
    else { errors.push('Unexpected request: ' + req.url()); await r.abort(); }
  });
  await context.addInitScript(() => {
    window.storageAttempts = [];
    for (const [obj, method] of [[Storage.prototype,'setItem'],[IDBFactory.prototype,'open'],[CacheStorage.prototype,'open'],[ServiceWorkerContainer.prototype,'register']]) {
      obj[method] = () => { window.storageAttempts.push(method); throw new Error('Persistent storage is not available'); };
    }
  });
  const p = await context.newPage(); p.setDefaultTimeout(3500);
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (['warning','error'].includes(m.type())) errors.push(m.text()); });
  const response = await p.goto(url); assert.equal(response.status(),200);
  t.after(() => assert.deepEqual(errors, []));
  return {p,context,requests,allowed};
}

// All form titles, choices, routes, screenshots and downloads are synthetic test fixtures only.
const titles = 'Request type\nLegacy review\nContact method\nReceipt';
const button = (p, name) => p.getByRole('button',{name,exact:true});
async function start(p, raw = titles) {
  await p.getByLabel('Question titles',{exact:true}).fill(raw);
  await button(p,'Set up answers').click();
}
const selectQ = (p,n) => p.getByLabel('Question to edit',{exact:true}).selectOption(String(n));
const answer = (p,q,a) => p.locator(`#answer-${q}-${a}`);
const dest = (p,q,a) => p.locator(`#to-${q}-${a}`);

test('empty start to keyboard-accessible route editor with specific forward destinations and retained choices', async t => {
  const {p} = await visit(t);
  assert.equal(await p.getByLabel('Question titles',{exact:true}).count(),1,'the title list is available');
  assert.equal(await p.getByLabel('Question titles',{exact:true}).inputValue(),'');
  assert.equal(await p.locator('#results').isVisible(),false);
  await start(p);
  assert.equal(await answer(p,1,1).evaluate(e => e === document.activeElement),true);
  assert.equal(await answer(p,1,1).inputValue(),''); assert.equal(await dest(p,1,1).inputValue(),'next');
  assert.deepEqual(await dest(p,1,1).locator('option').allTextContents(),['Next (Q2 · Legacy review)','End of form','Q2 · Legacy review','Q3 · Contact method','Q4 · Receipt']);
  await answer(p,1,1).fill('Standard'); await p.keyboard.press('Tab');
  assert.equal(await dest(p,1,1).evaluate(e => e === document.activeElement),true);
  await dest(p,1,1).selectOption('q3'); await button(p,'Add answer').click();
  assert.equal(await answer(p,1,2).evaluate(e => e === document.activeElement),true);
  await answer(p,1,2).fill('Express'); await selectQ(p,4);
  assert.deepEqual(await dest(p,4,1).locator('option').allTextContents(),['Next (End of form)','End of form']);
  await selectQ(p,1); assert.equal(await answer(p,1,2).inputValue(),'Express'); assert.equal(await dest(p,1,1).inputValue(),'q3');
});

async function sample(p) {
  await start(p); await answer(p,1,1).fill('Standard'); await dest(p,1,1).selectOption('q3');
  await button(p,'Add answer').click(); await answer(p,1,2).fill('Express'); await dest(p,1,2).selectOption('q3');
  await button(p,'Add answer').click(); await answer(p,1,3).fill('Cancel'); await dest(p,1,3).selectOption('end');
  await selectQ(p,2); await answer(p,2,1).fill('Archive');
  await selectQ(p,3); await answer(p,3,1).fill('Email'); await button(p,'Add answer').click(); await answer(p,3,2).fill('Phone');
  await selectQ(p,4); await answer(p,4,1).fill('Done');
}
const build = p => button(p,'Build preview checklist').click();
const download = p => button(p,'Download all walks (.txt)');
async function readDownload(p) {
  const waiting = p.waitForEvent('download'); await download(p).click();
  const file = await waiting; assert.equal(await file.failure(),null); assert.equal(file.suggestedFilename(),'forms-branch-checklist.txt');
  return readFile(await file.path(),'utf8');
}

test('builds browsable end-to-end walks and hands off the full manual checklist, including unreachable answers', async t => {
  const {p} = await visit(t); await sample(p);
  assert.equal(await button(p,'Build preview checklist').count(),1,'can build from supplied routes');
  await build(p);
  assert.equal(await p.locator('#result-title').evaluate(e => e === document.activeElement),true);
  assert.match(await p.locator('#summary').innerText(),/3 walks.*6 of 7 supplied answers reachable/);
  assert.match(await p.locator('#missing').innerText(),/Q2.*Legacy review[\s\S]*Archive.*Q3.*Contact method/);
  assert.deepEqual(await p.locator('#steps li').allTextContents(),[
    'Q1 "Request type"Choose A1 "Standard"Expect Q3 "Contact method"',
    'Q3 "Contact method"Choose A1 "Email"Expect Q4 "Receipt"',
    'Q4 "Receipt"Choose A1 "Done"Expect End of form']);
  await p.getByLabel('Walk to follow').selectOption('2');
  assert.match(await p.locator('#steps').innerText(),/Express[\s\S]*Phone[\s\S]*Done/);
  await p.getByLabel('Walk to follow').selectOption('3'); assert.equal(await p.locator('#steps li').count(),1);
  assert.match(await p.locator('#steps').innerText(),/Cancel[\s\S]*Expect End of form/);
  const text = await readDownload(p); assert.match(text,/^Forms Branch Checklist · 1\.0\.0/);
  assert.equal(text.match(/^Walk [123] of 3/gm).length,3); assert.equal(text.match(/^  \[ \] Q/gm).length,7);
  assert.ok(text.includes('Not covered: A1 "Archive" | Expect Q3 "Contact method"'));
  assert.match(text,/Unknown: omitted/); assert.match(text,/not every answer combination/i);
  await writeFile(path.join(evidence,'synthetic-checklist.txt'),text);
});

test('edits invalidate the result and download; invalid choices focus the right question and can be corrected', async t => {
  const {p} = await visit(t); const downloads = []; p.on('download', d => downloads.push(d.suggestedFilename()));
  await start(p,'A\nB'); await answer(p,1,1).fill('One'); await selectQ(p,2); await answer(p,2,1).fill('Two'); await build(p);
  await selectQ(p,1); assert.equal(await p.locator('#results').isVisible(),true,'navigation is not an edit');
  await dest(p,1,1).selectOption('end'); assert.equal(await p.locator('#results').isVisible(),false);
  assert.equal(await p.locator('#download').isDisabled(),true); assert.equal(await p.locator('#steps').textContent(),'');
  await build(p); await button(p,'Add answer').click(); assert.equal(await p.locator('#results').isVisible(),false);
  await answer(p,1,2).fill('Earlier\nLater'); assert.equal(await answer(p,1,2).getAttribute('aria-invalid'),'true');
  await selectQ(p,2); await build(p);
  assert.equal(await answer(p,1,2).evaluate(e => e === document.activeElement),true);
  assert.match(await p.locator('#answer-1-2-error').textContent(),/one line/);
  await answer(p,1,2).fill('Later'); assert.equal(await answer(p,1,2).getAttribute('aria-invalid'),null);
  await build(p); assert.equal(await p.locator('#results').isVisible(),true);
  await answer(p,1,1).evaluate(e => {e.value='Became different';});
  await download(p).click(); assert.equal(await p.locator('#results').isVisible(),false);
  assert.deepEqual(downloads,[]); assert.match(await p.locator('#status').innerText(),/changed.*build/i);
});

test('editing a question list never silently retargets answers; cancel recovers, in-place renames keep numbered routes, replacement is confirmed', async t => {
  const {p} = await visit(t); await sample(p); await build(p);
  const edit = button(p,'Edit question list'); assert.equal(await edit.count(),1);
  await edit.click(); assert.equal(await p.locator('#results').isVisible(),false); assert.equal(await p.locator('#route-panel').isVisible(),false);
  await p.locator('#titles').fill('Mistake'); await button(p,'Cancel list edits').click();
  await selectQ(p,1); assert.equal(await answer(p,1,2).inputValue(),'Express'); assert.equal(await dest(p,1,1).inputValue(),'q3');
  await edit.click(); await p.locator('#titles').fill('Legacy review\nRequest type\nContact method\nReceipt');
  assert.equal(await button(p,'Apply titles to existing numbers').isDisabled(),true,'recognized moves cannot be applied as renames');
  await p.locator('#titles').fill(titles.replace('Contact method','Contact details'));
  await button(p,'Apply titles to existing numbers').click();
  assert.equal(await dest(p,1,1).inputValue(),'q3'); assert.match(await dest(p,1,1).locator('option:checked').innerText(),/Q3 · Contact details/);
  await selectQ(p,3); assert.equal(await answer(p,3,2).inputValue(),'Phone');
  await edit.click(); await p.locator('#titles').fill('New question');
  assert.equal(await button(p,'Apply titles to existing numbers').isDisabled(),true);
  p.once('dialog',d => d.dismiss()); await button(p,'Replace list and reset answers').click();
  assert.equal(await p.locator('#titles').inputValue(),'New question'); await button(p,'Cancel list edits').click();
  await selectQ(p,1); assert.equal(await answer(p,1,3).inputValue(),'Cancel');
  await edit.click(); await p.locator('#titles').fill('New question');
  p.once('dialog',d => d.accept()); await button(p,'Replace list and reset answers').click();
  assert.equal(await answer(p,1,1).inputValue(),''); assert.equal(await answer(p,1,2).count(),0);
  assert.equal(await p.locator('#question option').count(),1);
});

async function paste(field, value) {
  return field.evaluate((e,v) => {
    e.select(); const data = new DataTransfer(); data.setData('text/plain',v);
    return e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },value);
}
test('rejects whole ambiguous or excessive pastes and blocks reuse until that field is corrected', async t => {
  const {p} = await visit(t); const raw = p.locator('#titles');
  await raw.fill('Saved title'); assert.equal(await paste(raw,'First\rSecond'),false);
  assert.equal(await raw.inputValue(),'Saved title'); await button(p,'Set up answers').click();
  assert.equal(await p.locator('#route-panel').isVisible(),false);
  await raw.fill('Corrected'); await button(p,'Set up answers').click(); await answer(p,1,1).fill('Original');
  for (const bad of ['x'.repeat(30_000),'One\nTwo','Left\u202eRight','a\u2069']) {
    await build(p); assert.equal(await p.locator('#results').isVisible(),true);
    assert.equal(await paste(answer(p,1,1),bad),false); assert.equal(await answer(p,1,1).inputValue(),'Original');
    assert.equal(await p.locator('#download').isDisabled(),true); assert.equal(await answer(p,1,1).getAttribute('aria-invalid'),'true');
    await dest(p,1,1).selectOption('end'); await build(p); assert.equal(await p.locator('#results').isVisible(),false);
    await answer(p,1,1).fill('New'); await answer(p,1,1).fill('Original');
  }
  await build(p); assert.equal(await p.locator('#results').isVisible(),true);
  await p.evaluate(() => { URL.createObjectURL = () => { throw new Error('Synthetic download denial'); }; });
  await download(p).click(); assert.match(await p.locator('#export-status').innerText(),/could not.*download/i);
  assert.equal(await p.locator('#results').isVisible(),true);
});

test('removes only the last choice on purpose and resets the tab only with confirmation', async t => {
  const {p} = await visit(t); await start(p,'One'); await answer(p,1,1).fill('Stay');
  const remove = button(p,'Remove last answer'); assert.equal(await remove.count(),1); assert.equal(await remove.isDisabled(),true);
  await button(p,'Add answer').click(); await answer(p,1,2).fill('Spare'); await build(p);
  p.once('dialog',d => d.dismiss()); await remove.click(); assert.equal(await p.locator('#results').isVisible(),true);
  p.once('dialog',d => d.accept()); await remove.click(); assert.equal(await answer(p,1,2).count(),0);
  assert.equal(await p.locator('#results').isVisible(),false); assert.equal(await answer(p,1,1).inputValue(),'Stay');
  for (let n=2;n<=8;n++) await button(p,'Add answer').click(); assert.equal(await button(p,'Add answer').isDisabled(),true);
  assert.match(await p.locator('#row-count').innerText(),/8 of 8/);
  const clear = button(p,'Clear entries'); p.once('dialog',d => d.dismiss()); await clear.click();
  assert.equal(await answer(p,1,1).inputValue(),'Stay'); p.once('dialog',d => d.accept()); await clear.click();
  assert.equal(await p.locator('#titles').inputValue(),''); assert.equal(await p.locator('#route-panel').isVisible(),false);
  assert.equal(await p.locator('#titles').evaluate(e => e === document.activeElement),true);
  assert.match(await p.locator('#status').innerText(),/downloads.*unchanged/i);
});

for (const width of [1260,390]) test(`offline ${width}px journey: keyboard, literal download, custody and responsive states`, async t => {
  const {p,context,requests,allowed} = await visit(t,width);
  assert.equal(await p.locator('footer a').count(),1,'source and version are available');
  assert.equal(await p.locator('footer a').getAttribute('href'),'https://github.com/enkayz/system8-m365-tools/tree/daily-2026-12-20/public/tools/forms-branch-checklist');
  await p.keyboard.press('Tab'); assert.equal(await p.locator('.skip').evaluate(e => e === document.activeElement),true);
  await p.keyboard.press('Tab'); assert.equal(await p.locator('header a').evaluate(e => getComputedStyle(e).outlineColor),'rgb(255, 255, 255)');
  await p.keyboard.press('Tab'); const raw = p.getByLabel('Question titles',{exact:true});
  assert.equal(await raw.evaluate(e => e === document.activeElement),true);
  assert.ok(await raw.evaluate(e => e.getBoundingClientRect().height >= 44));
  await p.screenshot({path:path.join(evidence,`synthetic-${width}-start.png`)});
  const requestsAtLoad = requests.length; await context.setOffline(true);
  await p.keyboard.insertText('Intake <sheet>\nFinal step'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
  assert.equal(await answer(p,1,1).evaluate(e => e === document.activeElement),true);
  await p.keyboard.insertText('Résumé <sample-branch>'); await p.keyboard.press('Tab');
  assert.equal(await dest(p,1,1).evaluate(e => e === document.activeElement),true);
  await button(p,'Add answer').click(); await answer(p,1,2).fill('Close'); await dest(p,1,2).selectOption('end');
  await p.locator('#route-panel').evaluate(e => e.scrollIntoView());
  await p.screenshot({path:path.join(evidence,`synthetic-${width}-routes.png`)});
  await selectQ(p,2); await answer(p,2,1).fill('Done'); await build(p);
  assert.equal(await p.locator('#results sample-branch, #results sheet').count(),0);
  assert.match(await p.locator('#steps').innerText(),/Résumé <sample-branch>/);
  await p.locator('#results').evaluate(e => e.scrollIntoView());
  await p.screenshot({path:path.join(evidence,`synthetic-${width}-walk.png`)});
  await p.getByLabel('Walk to follow').focus(); await p.keyboard.press('ArrowDown');
  assert.equal(await p.locator('#steps li').count(),1); assert.match(await p.locator('#steps').innerText(),/Close/);
  const text = await readDownload(p); assert.match(text,/Résumé <sample-branch>/);
  assert.equal(text.match(/^  \[ \] Q/gm).length,3); assert.match(text,/Q1 "Intake <sheet>" \| Choose A2 "Close" \| Expect End of form/);
  await writeFile(path.join(evidence,`synthetic-${width}-literal.txt`),text);
  if (width < 600) {
    await p.setViewportSize({width:320,height:700}); await selectQ(p,1);
    await answer(p,1,1).fill('葉'.repeat(100)); await build(p);
  }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  assert.deepEqual(await p.evaluate(() => [window.storageAttempts,localStorage.length,sessionStorage.length,document.cookie]),[[],0,0,'']);
  assert.deepEqual(await context.cookies(),[]); assert.deepEqual(new Set(requests),allowed);
  assert.equal(requests.length,requestsAtLoad);
  await writeFile(path.join(evidence,`synthetic-${width}-custody.json`),JSON.stringify({requests,afterLoadRequests:requests.length-requestsAtLoad,storageAttempts:await p.evaluate(() => window.storageAttempts)},null,2)+'\n');
  await context.setOffline(false); await p.reload(); assert.equal(await raw.inputValue(),''); assert.equal(await p.locator('#results').isVisible(),false);
});

test('question progress and Next question guide entry and do not count invalid or refused answers', async t => {
  const {p} = await visit(t); await start(p,'First\nSecond'); const progress = p.locator('#progress');
  assert.equal(await progress.count(),1,'route completion is visible'); assert.match(await progress.innerText(),/0 of 2/);
  await answer(p,1,1).fill('Continue'); assert.match(await progress.innerText(),/1 of 2/);
  await button(p,'Next question').click(); assert.equal(await answer(p,2,1).evaluate(e => e === document.activeElement),true);
  assert.equal(await button(p,'Next question').count(),0); await answer(p,2,1).fill('Stop'); assert.match(await progress.innerText(),/2 of 2/);
  await button(p,'Add answer').click(); assert.match(await progress.innerText(),/1 of 2/);
  await button(p,'Remove last answer').click(); assert.match(await progress.innerText(),/2 of 2/);
  await paste(answer(p,2,1),'a\u202eb'); assert.match(await progress.innerText(),/1 of 2/);
  await answer(p,2,1).fill('Done'); assert.match(await progress.innerText(),/2 of 2/);
  assert.doesNotMatch(await p.locator('#status').textContent(),/edit this field/i);
});
