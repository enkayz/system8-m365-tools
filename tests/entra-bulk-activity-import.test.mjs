import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base = new URL('../public/tools/', import.meta.url);
test('archive import is source only, with pinned query and matching MIT terms', async () => {
  const archive = await readFile(new URL('index.html',base),'utf8');
  assert.ok(archive.includes('href="./entra-bulk-activity-query/"'));
  const root = new URL('entra-bulk-activity-query/',base);
  const html = await readFile(new URL('index.html',root),'utf8');
  for (const token of ['reprise99', 'MIT', 'AuditLogs', '96b1908558c5d5201dbf61c63cedce4c53e8f672', 'Source download only', 'not been run']) assert.ok(html.includes(token),token);
  for (const [file,hash] of [["Audit-ListBulkActivities.kql", "c22001496cec84b7fe7f0b536f98d7f3454ac2427f080a773442835ced751dc7"], ["LICENSE.txt", "cd48bd7119618f0d09214c4f928b3955d29b6025e740e3e004dd2f380a6648ce"]]) {
    assert.ok(html.includes('href="./'+file+'" download'));
    assert.equal(createHash('sha256').update(await readFile(new URL(file,root))).digest('hex'),hash);
  }
});
