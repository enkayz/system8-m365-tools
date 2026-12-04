import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('on-demand licensing workspace has archive, source, four workflows and exact bounded routes',async()=>{
 const archive=await readFile(new URL('public/tools/index.html',root),'utf8');
 assert.ok(archive.includes('./licensing-cost/'));
 assert.ok(archive.includes('licensing-cost-batch-20261204/public/tools/licensing-cost'));
 const config=await readFile(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const p of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(config.includes('location = /tools/licensing-cost/'+p+' {'),p);
 assert.ok(!config.includes('location /tools/licensing-cost/'));
 const files=await readdir(new URL('public/tools/licensing-cost/',root));
 assert.deepEqual(files.sort(),['app.mjs','core.mjs','index.html','style.css']);
 for(const f of ['core.mjs','app.mjs']){
  const s=await readFile(new URL('public/tools/licensing-cost/'+f,root),'utf8');
  assert.ok(!/\b(fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB|eval)\s*\(/.test(s));
 }
});
