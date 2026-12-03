import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('3 December archive, source and exact nginx allowlist expose only the complete handoff tool',async()=>{
 const html=await readFile(new URL('public/tools/index.html',root),'utf8');
 assert.equal((html.match(/id="date-2026-12-03"/g)||[]).length,1);
 for(const token of ['href="#date-2026-12-03"','href="./handoff-workback-calendar/"','Handoff Workback Calendar','daily-2026-12-03/public/tools/handoff-workback-calendar','No permissions required'])assert.ok(html.includes(token),token);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const p of ['','index.html','style.css','app.mjs','core.mjs'])assert.equal(config.split(`location = /tools/handoff-workback-calendar/${p} {`).length-1,1,p);
 assert.ok(!config.includes('location /tools/handoff-workback-calendar/'));
 const readme=await readFile(new URL('README.md',root),'utf8');assert.match(readme,/HANDOFF_TOOL_URL/);assert.match(readme,/Handoff Workback Calendar/);
});
