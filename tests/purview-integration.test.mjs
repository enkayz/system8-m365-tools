import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const slugs=['dlp-scope-matrix','dlp-threshold-review','dlp-test-review','dlp-exception-review','dlp-alert-review','sensitivity-label-tree','label-publication-review','retention-schedule-review','purview-classifier-dependencies','dlp-rollout-checklist'];
test('on-demand Purview batch links exactly ten distinct tools without replacing daily archive',()=>{
 const html=readFileSync(new URL('public/tools/index.html',root),'utf8');
 const section=html.match(/<section id="purview-dlp">([\s\S]*?)<\/section>/)?.[1];
 assert.ok(section,'Dedicated Purview and DLP batch section is present');
 assert.match(section,/On-demand batch/);
 for(const slug of slugs)assert.ok(section.includes(`href="./${slug}/"`),slug);
 assert.equal([...section.matchAll(/<h3>/g)].length,10);
 assert.match(html,/href="\.\/batch-response-review\/"/);
 assert.match(html,/id="date-2026-11-30"/);
});
test('nginx allows exact tool/shared assets without broadening dashboard/catchalls',()=>{
 const conf=readFileSync(new URL('ops/365-tools.nginx.conf',root),'utf8');
 for(const slug of slugs){
  assert.ok(conf.includes(`location = /tools/${slug}/ {`),slug);
  assert.ok(conf.includes(`location = /tools/${slug}/core.mjs {`),slug);
 }
 for(const asset of ['common.mjs','app.mjs','style.css'])assert.ok(conf.includes(`location = /tools/purview-shared/${asset} {`),asset);
 assert.ok(conf.includes('location / { return 404; }'));
 assert.ok(conf.includes('root /var/www/365.system8.com.au/current;'));
 assert.ok(!conf.includes('location /tools/ {'));
});
