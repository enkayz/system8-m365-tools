import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
test('30-Nov dated archive exposes exactly one new tool and preserves prior permalinks',async()=>{
 const archive=await read('public/tools/index.html');
 assert.equal((archive.match(/id="date-2026-11-30"/g)||[]).length,1);
 assert.match(archive,/<a href="#date-2026-11-30">30 November 2026<\/a>/);
 assert.equal((archive.match(/href="\.\/batch-response-review\/"/g)||[]).length,1);
 for(const slug of ['teams-attendance-segment','forwarding-route-review','credential-coverage','change-window-review','exchange-alias-claims','mail-dns-cutover','sharepoint-path-budget','license-assignment-reconcile','permission-change-review','redirect-uri-audit'])assert.ok(archive.includes('./'+slug+'/'),slug);
 assert.match(archive,/Graph Batch Response Review/);
});
test('only five exact Graph batch static routes are added to incumbent allowlist',async()=>{
 const config=await read('ops/365-tools.nginx.conf');
 const routes=config.split('\n').filter(l=>l.includes('location = /tools/batch-response-review/'));
 assert.equal(routes.length,5);
 for(const p of ['','index.html','style.css','core.mjs','app.mjs'])assert.ok(routes.some(l=>l.includes('location = /tools/batch-response-review/'+p+' {')),p);
 assert.ok(!config.includes('location /tools/'));
 assert.ok(config.includes("if ($args != \"\") { return 400; }"));
});
test('public documentation describes the task without research or operational receipts',async()=>{
 const readme=await read('README.md');assert.match(readme,/## Graph Batch Response Review/);assert.match(readme,/BATCH_TOOL_URL/);
 const html=await read('public/tools/batch-response-review/index.html');
 assert.ok(!/world.first|novelty|independent-review|receipts\/|best.in.class/i.test(html));
});
