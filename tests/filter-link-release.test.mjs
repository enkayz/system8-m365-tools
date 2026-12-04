import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('4 December filter pack has dated archive, source/version and exact route integration',async()=>{
 const index=await readFile(new URL('public/tools/index.html',root),'utf8');
 for(const text of ['date-2026-12-04','4 December 2026','./sharepoint-filter-link-pack/','daily-2026-12-04/public/tools/sharepoint-filter-link-pack','1.0.0'])assert.ok(index.includes(text),text);
 const page=await readFile(new URL('public/tools/sharepoint-filter-link-pack/index.html',root),'utf8');
 assert.match(page,/https:\/\/github.com\/enkayz\/system8-m365-tools\/tree\/daily-2026-12-04\/public\/tools\/sharepoint-filter-link-pack/);
 const nginx=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const p of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(nginx.includes('location = /tools/sharepoint-filter-link-pack/'+p+' {'),p);
 const doc=await readFile(new URL('docs/sharepoint-filter-link-pack.md',root),'utf8');assert.match(doc,/2026-12-04/);
});
