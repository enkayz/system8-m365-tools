import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('room tool has dated archive, source, contract and exact routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 assert.equal((archive.match(/id="date-2026-12-01"/g)||[]).length,1);
 assert.match(archive,/href="#date-2026-12-01"/);
 assert.match(archive,/href="\.\/room-turnaround-review\/"/);
 assert.match(archive,/https:\/\/github.com\/enkayz\/system8-m365-tools\/tree\/daily-2026-12-01\/public\/tools\/room-turnaround-review/);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const p of ['', 'index.html','app.mjs','core.mjs','style.css'])assert.equal(config.split(`location = /tools/room-turnaround-review/${p} {`).length-1,1);
 const readme=await readFile(new URL('README.md',root),'utf8');assert.match(readme,/Room Turnaround Review/);assert.match(readme,/ROOM_TOOL_URL/);
 const doc=await readFile(new URL('docs/room-turnaround-review.md',root),'utf8');assert.match(doc,/1\.0\.0/);
});
test('room browser harness permits portable browser prerequisites',async()=>{
 const source=await readFile(new URL('tests/room-turnaround-browser.test.mjs',root),'utf8');
 assert.match(source,/process\.env\.PLAYWRIGHT_MODULE/);assert.match(source,/process\.env\.PLAYWRIGHT_EXECUTABLE/);
 assert.doesNotMatch(source,/receipts\//);
});
