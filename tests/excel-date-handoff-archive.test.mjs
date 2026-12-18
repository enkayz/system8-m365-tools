import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
test('18 December navigation, source and exact routes preserve the catalogue', async () => {
  const archive = await read('public/tools/index.html');
  for (const token of ['href="#date-2026-12-18"','id="date-2026-12-18"','href="./excel-date-handoff/"','Excel Date Handoff','18 December 2026','tree/daily-2026-12-18/public/tools/excel-date-handoff','Full catalogue and status']) assert.ok(archive.includes(token), token);
  const conf = await read('ops/365-tools.nginx.conf');
  for (const file of ['', 'index.html', 'app.mjs', 'core.mjs', 'style.css']) assert.equal(conf.split('location = /tools/excel-date-handoff/' + file + ' {').length, 2, file);
  assert.equal((conf.match(/location = \/catalogue(?:[\s/{])/g) || []).length, 8);
  assert.ok(!conf.includes('location /tools/excel-date-handoff'));
  assert.match(await read('public/tools/excel-date-handoff/index.html'), /href="\/tools\/"/);
});
