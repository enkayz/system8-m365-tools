import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makePacket} from '../public/tools/purview-shared/common.mjs';
test('public tests use distributable synthetic fixtures, not private research',()=>{
 for(const name of ['browser','group-a','group-b','group-c']){
  const source=readFileSync(new URL(`./purview-${name}.test.mjs`,import.meta.url),'utf8');
  assert.ok(!source.includes('../receipts/purview-batch-20261130/spec.json'),name);
 }
 const fixtures=JSON.parse(readFileSync(new URL('./purview-fixtures.json',import.meta.url),'utf8'));
 assert.equal(fixtures.synthetic,true);assert.equal(fixtures.tools.length,10);
 assert.equal(new Set(fixtures.tools.map(t=>t.slug)).size,10);
});
test('review packet identifies the actual tool release version',()=>{
 assert.equal(makePacket({slug:'test',limitations:[]},{},{summary:{},rows:[]}).toolVersion,'1.0.0');
});
