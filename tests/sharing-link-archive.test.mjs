import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('Sharing Link Review has dated archive navigation, source and bounded static routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 for(const token of ['href="#date-2026-12-07"','id="date-2026-12-07"','./sharing-link-review/','Sharing Link Review','7 December 2026','tree/daily-2026-12-07/public/tools/sharing-link-review'])assert.ok(archive.includes(token),token);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const suffix of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(config.includes('location = /tools/sharing-link-review/'+suffix+' {'),suffix);
 assert.ok(!config.includes('location /tools/sharing-link-review/ {'));
 const tool=await readFile(new URL('public/tools/sharing-link-review/index.html',root),'utf8');
 assert.ok(tool.includes('href="/tools/"'));
 assert.ok(tool.includes('tree/daily-2026-12-07/public/tools/sharing-link-review'));
 const docs=await readFile(new URL('docs/sharing-link-review.md',root),'utf8');
 assert.match(docs,/NoExpiry/);assert.match(docs,/anonymous/);
});
