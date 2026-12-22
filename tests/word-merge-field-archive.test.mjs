import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const read = (p, enc) => readFile(new URL('../' + p, import.meta.url), enc);
const slug = 'word-merge-field-check', imported = 'shared-channel-creation-events';
test('22 December has both entries with date navigation, source and unchanged catalogue routes', async () => {
  const archive = await read('public/tools/index.html', 'utf8');
  for (const token of ['href="#date-2026-12-22"','id="date-2026-12-22"','href="./'+slug+'/"','href="./'+imported+'/"','tree/daily-2026-12-22/public/tools/'+slug,'Full catalogue and status']) assert.ok(archive.includes(token), token);
  const conf = await read('ops/365-tools.nginx.conf', 'utf8');
  for (const [id, files] of [[slug,['','index.html','app.mjs','style.css','core.mjs']],[imported,['','index.html','LICENSE.txt','OfficeActivity-SharedTeamsChannelCreated.kql']]]) {
    for (const file of files) assert.equal(conf.split(`location = /tools/${id}/${file} {`).length, 2);
    assert.ok(!conf.includes(`location /tools/${id}`));
  }
  assert.equal((conf.match(/location = \/catalogue(?:[\s/{])/g) || []).length, 8);
});
test('the named Changelog opens with the new tool and the separate source download', async () => {
  const archive = await read('public/tools/index.html', 'utf8');
  const log = archive.match(/<summary>Changelog<\/summary>([\s\S]*?)<\/details>/)?.[1];
  assert.ok(log, 'Changelog disclosure missing');
  const rows = [...log.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(x => x[1]);
  const dates = [...archive.matchAll(/<section id="date-(\d{4}-\d{2}-\d{2})"/g)].map(x => x[1]).sort().reverse();
  assert.ok(rows[0].includes(`<time datetime="${dates[0]}">`), 'Newest archived date starts the changelog');
  const dated = rows.filter(x => x.includes('<time datetime="2026-12-22">'));
  assert.equal(dated.length, 1);
  for (const token of ['Word Merge Field Check 1.0.0','Teams shared channel creation events','source download']) assert.ok(dated[0].includes(token), token);
});
test('attributed query and licence are pinned verbatim and source-only', async () => {
  const base = 'public/tools/'+imported+'/';
  const archive = await read('public/tools/index.html','utf8');
  assert.ok(archive.includes(imported), 'missing source download');
  for (const [file, sha] of [['OfficeActivity-SharedTeamsChannelCreated.kql','9171939409c8ee96136a409912ac76a4ab113f845291d48504578fdcbd993d1b'],['LICENSE.txt','cd48bd7119618f0d09214c4f928b3955d29b6025e740e3e004dd2f380a6648ce']]) {
    assert.equal(createHash('sha256').update(await read(base+file)).digest('hex'), sha);
  }
  const page = await read(base+'index.html','utf8');
  for (const token of ['Source download only','https://github.com/enkayz/Sentinel-Queries/blob/96b1908558c5d5201dbf61c63cedce4c53e8f672/Office%20365/OfficeActivity-SharedTeamsChannelCreated.kql','OfficeActivity','OfficeActivity-SharedTeamsChannelCreated.kql','LICENSE.txt','reprise99','not run']) assert.ok(page.includes(token),token);
});