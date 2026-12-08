import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('App Consent Review has dated archive navigation, source and bounded static routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 for(const token of ['href="#date-2026-12-08"','id="date-2026-12-08"','./app-consent-review/','App Consent Review','8 December 2026','tree/daily-2026-12-08/public/tools/app-consent-review'])assert.ok(archive.includes(token),token);
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const suffix of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(config.includes('location = /tools/app-consent-review/'+suffix+' {'),suffix);
 assert.ok(!config.includes('location /tools/app-consent-review/ {'));
 const tool=await readFile(new URL('public/tools/app-consent-review/index.html',root),'utf8');
 assert.ok(tool.includes('href="/tools/"'));
 assert.ok(tool.includes('tree/daily-2026-12-08/public/tools/app-consent-review'));
 const docs=await readFile(new URL('docs/app-consent-review.md',root),'utf8');
 assert.match(docs,/PublisherVerified/);assert.match(docs,/admin/);assert.match(docs,/BroadAllPermission/);
});
