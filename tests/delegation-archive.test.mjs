import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('Mailbox Delegation Review has dated archive navigation, source and bounded static routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 for(const token of ['href="#date-2026-12-06"','id="date-2026-12-06"','./mailbox-delegation-review/','Mailbox Delegation Review','6 December 2026','tree/daily-2026-12-06/public/tools/mailbox-delegation-review'])assert.ok(archive.includes(token),token);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const suffix of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(config.includes('location = /tools/mailbox-delegation-review/'+suffix+' {'),suffix);
 assert.ok(!config.includes('location /tools/mailbox-delegation-review/ {'));
 const tool=await readFile(new URL('public/tools/mailbox-delegation-review/index.html',root),'utf8');
 assert.ok(tool.includes('href="/tools/"'));
 assert.ok(tool.includes('tree/daily-2026-12-06/public/tools/mailbox-delegation-review'));
});
