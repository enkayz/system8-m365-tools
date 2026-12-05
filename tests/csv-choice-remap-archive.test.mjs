import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('CSV Choice Remap has dated archive navigation, source and bounded static routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 for(const token of ['href="#date-2026-12-05"','id="date-2026-12-05"','./csv-choice-remap/','CSV Choice Remap','5 December 2026','tree/daily-2026-12-05/public/tools/csv-choice-remap'])assert.ok(archive.includes(token),token);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const suffix of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(config.includes('location = /tools/csv-choice-remap/'+suffix+' {'),suffix);
 assert.ok(!config.includes('location /tools/csv-choice-remap/ {'));
 const tool=await readFile(new URL('public/tools/csv-choice-remap/index.html',root),'utf8');
 assert.ok(tool.includes('href="/tools/"'));
 assert.ok(tool.includes('tree/daily-2026-12-05/public/tools/csv-choice-remap'));
});
