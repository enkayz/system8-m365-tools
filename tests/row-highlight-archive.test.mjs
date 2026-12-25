import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const read = (p, enc) => readFile(new URL('../' + p, import.meta.url), enc);
const slug = 'excel-row-highlight', imported = 'm365-new-audit-operations';
test('25 December has both entries with date navigation, source and unchanged catalogue routes', async () => {
  const archive = await read('public/tools/index.html', 'utf8');
  for (const token of ['href="#date-2026-12-25"','id="date-2026-12-25"','href="./'+slug+'/"','href="./'+imported+'/"','tree/daily-2026-12-25/public/tools/'+slug,'Full catalogue and status']) assert.ok(archive.includes(token), token);
  const section = archive.match(/<section id="date-2026-12-25">([\s\S]+?)<\/section>/)?.[1];
  assert.equal((section.match(/<article /g) || []).length, 2);
  assert.ok(section.includes('Excel Row Highlight') && section.includes('New Microsoft 365 audit operations'));
  const conf = await read('ops/365-tools.nginx.conf', 'utf8');
  for (const [id, files] of [[slug,['','index.html','app.mjs','style.css','core.mjs']],[imported,['','index.html','LICENSE.txt','OfficeActivity-FindNewOperations.kql']]]) {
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
  const dated = rows.filter(x => x.includes('<time datetime="2026-12-25">'));
  assert.equal(dated.length, 1);
  for (const token of ['Excel Row Highlight 1.0.0','New Microsoft 365 audit operations','source download']) assert.ok(dated[0].includes(token), token);
});
test('attributed query and licence are pinned verbatim and source-only', async () => {
  const base = 'public/tools/'+imported+'/';
  const archive = await read('public/tools/index.html','utf8');
  assert.ok(archive.includes(imported), 'missing source download');
  for (const [file, sha] of [['OfficeActivity-FindNewOperations.kql','1cdffb344b4dea9e350f1eedae8ffd945c0ddddc47d429c7f5a854fd491e1088'],['LICENSE.txt','cd48bd7119618f0d09214c4f928b3955d29b6025e740e3e004dd2f380a6648ce']]) {
    assert.equal(createHash('sha256').update(await read(base+file)).digest('hex'), sha);
  }
  const page = await read(base+'index.html','utf8');
  for (const token of ['Source download only','https://github.com/enkayz/Sentinel-Queries/blob/96b1908558c5d5201dbf61c63cedce4c53e8f672/Office%20365/OfficeActivity-FindNewOperations.kql','OfficeActivity','OfficeActivity-FindNewOperations.kql','LICENSE.txt','reprise99','not run']) assert.ok(page.includes(token),token);
});