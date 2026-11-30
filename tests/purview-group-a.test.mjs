import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStrict, validate } from '../public/tools/purview-shared/common.mjs';
import * as scope from '../public/tools/dlp-scope-matrix/core.mjs';
import * as threshold from '../public/tools/dlp-threshold-review/core.mjs';
import * as review from '../public/tools/dlp-test-review/core.mjs';
const clone = x => structuredClone(x);
const req = {id:'R1',workload:'sharepoint',audience:'Finance',minimumMode:'enforce'};
const pol = {id:'P1',workload:'sharepoint',includeAudiences:['Finance'],excludeAudiences:[],mode:'enforce'};
const band = {id:'B1',classifier:'C1',minCount:1,maxCount:10,minConfidence:'low',maxConfidence:'high',outcome:'audit'};
const item = {id:'T1',policy:'P1',workload:'exchange',expected:'allow',observed:'allow',evidenceRef:'run1'};

test('scope partitions independent candidates with exclusion precedence and source rows', () => {
  const ex=scope.evaluate(scope.definition.example).rows[0];
  assert.equal(ex.status,'simulation-only'); assert.deepEqual(ex.qualifyingPolicyIds,[]);
  const policies=[{...pol,id:'Z',excludeAudiences:['Finance']},{...pol,id:'A'}, {...pol,id:'S',mode:'simulation'}, {...pol,id:'U',mode:'unknown'}, {...pol,id:'D',mode:'disabled'}];
  const r=scope.evaluate({requirements:[req],policies}).rows[0];
  assert.equal(r.status,'declared-requirement-met');assert.deepEqual(r.qualifyingPolicyIds,['A']);
  for(const [field,ids] of Object.entries({excludedPolicyIds:['Z'],enforcePolicyIds:['A'],simulationPolicyIds:['S'],unknownPolicyIds:['U'],disabledPolicyIds:['D']})) assert.deepEqual(r[field],ids);
  assert.equal(r.sourceRowIndex,0);
});

test('scope rejects duplicate exact IDs and duplicate audience lists', () => {
  assert.throws(()=>scope.evaluate({requirements:[req,req],policies:[]}), /duplicate/);
  assert.throws(()=>scope.evaluate({requirements:[],policies:[pol,pol]}), /duplicate/);
  for(const field of ['includeAudiences','excludeAudiences']) assert.throws(()=>scope.evaluate({requirements:[req],policies:[{...pol,[field]:['x','x']}]}),/duplicate/);
});
test('scope treats tokens exactly and covers all status branches including empty evidence', () => {
  assert.equal(scope.evaluate({requirements:[],policies:[]}).summary.status,'no-supplied-evidence');
  for (const [policies,status] of [[[],'no-qualifying-declaration'],[[{...pol,mode:'unknown'}],'unknown-declaration'],[[{...pol,mode:'disabled'}],'no-qualifying-declaration'],[[{...pol,excludeAudiences:['Finance']}],'excluded-only'],[[{...pol,includeAudiences:[],excludeAudiences:['Finance']}],'excluded-only'],[[{...pol,workload:'other'}],'no-qualifying-declaration'],[[{...pol,includeAudiences:['finance']}],'no-qualifying-declaration']]) assert.equal(scope.evaluate({requirements:[req],policies}).rows[0].status,status);
  assert.equal(scope.evaluate({requirements:[{...req,minimumMode:'simulation'}],policies:[{...pol,mode:'simulation'}]}).rows[0].status,'declared-requirement-met');
  const r=scope.evaluate({requirements:[req],policies:[{...pol,id:'z',mode:'simulation'},{...pol,id:'a',mode:'unknown'}]}).rows[0]; assert.equal(r.status,'unknown-declaration');assert.deepEqual(r.simulationPolicyIds,['z']);
  const exact=scope.evaluate({requirements:[{...req,id:'__proto__'},{...req,id:'R1 '},{...req,id:'r1'}],policies:[]});assert.deepEqual(exact.rows.map(r=>r.requirementId),['__proto__','R1 ','r1']);
});

test('threshold emits inclusive source-band geometry, gaps, and no priority winner', () => {
  const r=threshold.evaluate(threshold.definition.example).rows;
  const overlap=r.find(r=>r.confidenceTier==='high'&&r.countStart===10);
  assert.equal(overlap.regionKind,'differing-outcome-overlap');assert.equal(overlap.countEndInclusive,10);assert.deepEqual(overlap.bandIds,['B1','B2']);assert.deepEqual(overlap.outcomes,['audit','block']);assert.deepEqual(overlap.sourceRowIndexes,[0,1]);
  for(const tier of ['low','medium']) assert.ok(r.some(r=>r.confidenceTier===tier&&r.countStart===11&&r.countEndInclusive===20&&r.regionKind==='uncovered'));
  assert.ok(r.some(r=>r.regionKind==='single-band'&&r.sourceRowIndex===0));
});

test('threshold rejects empty, duplicate, reversed and out-of-domain geometry', () => {
  const run=(bands,domain={minCount:1,maxCount:20})=>threshold.evaluate({bands,domain});
  assert.throws(()=>run([]),/empty/);assert.throws(()=>run([band,band]),/duplicate/);
  assert.throws(()=>run([band],{minCount:20,maxCount:1}),/reversed/);
  assert.throws(()=>run([{...band,minCount:11}]),/reversed/);
  assert.throws(()=>run([{...band,minConfidence:'high',maxConfidence:'low'}]),/reversed/);
  assert.throws(()=>run([{...band,minCount:0}]),/outside/);
  assert.throws(()=>run([{...band,maxCount:21}]),/outside/);
});
test('threshold adjacency, domain edges, independent exact classifiers, and merged memberships',()=>{
  const input={domain:{minCount:1,maxCount:20},bands:[{...band,maxCount:9},{...band,id:'B2',minCount:10,maxCount:20}]};
  assert.ok(threshold.evaluate(input).rows.every(r=>r.regionKind==='single-band'));
  input.bands[0].maxCount=10;
  assert.equal(threshold.evaluate(input).rows.filter(r=>r.regionKind==='same-outcome-overlap').length,3);
  const edge=threshold.evaluate({domain:{minCount:10000,maxCount:10000},bands:[{...band,minCount:10000,maxCount:10000}]}).rows;
  assert.equal(edge.length,3);assert.ok(edge.every(r=>r.countStart===10000&&r.countEndInclusive===10000));
  const separated=threshold.evaluate({domain:{minCount:1,maxCount:20},bands:[{...band,classifier:'__proto__'},{...band,id:'B2',classifier:'C1 '},{...band,id:'B3',classifier:'C1'}]}).rows;
  assert.deepEqual([...new Set(separated.map(r=>r.classifier))],['C1','C1 ','__proto__']);
  assert.ok(separated.every(r=>r.bandIds.length<=1));
  const tierSplit=threshold.evaluate({domain:{minCount:1,maxCount:20},bands:[{...band,maxCount:20,minConfidence:'low',maxConfidence:'low'},{...band,id:'B2',minCount:5,maxCount:7,minConfidence:'high',maxConfidence:'high'}]}).rows;
  assert.deepEqual(tierSplit.filter(r=>r.confidenceTier==='low').map(r=>[r.countStart,r.countEndInclusive,r.bandIds]),[[1,20,['B1']]]);
});

test('test evidence counts 3 by 4 outcomes with an explicit evaluated denominator',()=>{
  const result=review.evaluate(review.definition.example);
  assert.deepEqual([result.summary.evaluated,result.summary.mismatched,result.summary.unavailable,result.summary.agreement],[1,1,1,0]);
  assert.equal(result.summary.agreementDenominator,1);assert.equal(result.details.confusionTable.length,3);
  const all=review.evaluate({cases:[{...item,observed:'unavailable',evidenceRef:null}]});
  assert.equal(all.summary.agreement,null);assert.equal(all.summary.evaluated,0);assert.equal(all.rows[0].reviewStatus,'unavailable');
  assert.equal(review.evaluate({cases:[]}).summary.status,'no-supplied-evidence');
  const audit=review.evaluate({cases:[{...item,observed:'audit'}]});assert.equal(audit.rows[0].reviewStatus,'mismatched');
  const cases=['allow','block','audit'].flatMap(expected=>['allow','block','audit','unavailable'].map(observed=>({...item,id:expected+observed,expected,observed})));
  const r=review.evaluate({cases});assert.equal(r.summary.supplied,12);assert.equal(r.summary.passed,3);assert.equal(r.summary.mismatched,6);assert.equal(r.summary.unavailable,3);assert.equal(r.summary.agreement,1/3);
  for(const row of r.details.confusionTable) for(const observed of ['allow','block','audit','unavailable']) assert.equal(row[observed],1);
  assert.deepEqual(r.rows.map(r=>r.sourceRowIndex),Array.from({length:12},(_,i)=>i));
});

test('test review rejects duplicate case IDs without merging equal policy/workload rows',()=>{
 assert.throws(()=>review.evaluate({cases:[item,item]}),/duplicate/);
 assert.equal(review.evaluate({cases:[item,{...item,id:'T2'}]}).summary.supplied,2);
});

test('test review requires evidence reference for every available observed outcome',()=>{
 for(const observed of ['allow','block','audit']) assert.throws(()=>review.evaluate({cases:[{...item,observed,evidenceRef:null}]}),/evidenceRef/);
 assert.equal(review.evaluate({cases:[{...item,observed:'unavailable',evidenceRef:null}]}).summary.unavailable,1);
});

test('test review keeps exact policy/workload groups with separate denominators and source rows',()=>{
 const cases=[{...item,id:'1',policy:'__proto__'}, {...item,id:'2',policy:'__proto__',observed:'unavailable',evidenceRef:null}, {...item,id:'3',policy:'P|exchange',workload:'teams',observed:'audit'}, {...item,id:'4',policy:'P',workload:'exchange',observed:'unavailable',evidenceRef:null}, {...item,id:'5',policy:'P',workload:'teams'}];
 const r=review.evaluate({cases});
 assert.equal(r.details.perPolicyWorkload.length,4);
 const proto=r.details.perPolicyWorkload.find(g=>g.policy==='__proto__');assert.equal(proto.evaluated,1);assert.equal(proto.agreement,1);assert.deepEqual(proto.sourceRowIndexes,[0,1]);
 const unknown=r.details.perPolicyWorkload.find(g=>g.policy==='P'&&g.workload==='exchange');assert.equal(unknown.agreement,null);assert.equal(unknown.agreementDenominator,0);
 assert.equal(r.details.perPolicyWorkload.reduce((n,g)=>n+g.supplied,0),cases.length);
 assert.deepEqual(r.details.perPolicyWorkload.map(g=>[g.policy,g.workload]),[['P','exchange'],['P','teams'],['P|exchange','teams'],['__proto__','exchange']]);
 for(const g of r.details.perPolicyWorkload) assert.equal(g.confusionTable.flatMap(row=>['allow','block','audit','unavailable'].map(k=>row[k])).reduce((a,b)=>a+b),g.supplied);
});

test('definitions preserve the exact frozen worksheet schemas and synthetic examples',()=>{
 const spec=JSON.parse(readFileSync(new URL('./purview-fixtures.json',import.meta.url),'utf8'));
 for(const module of [scope,threshold,review]) {
   const t=spec.tools.find(t=>t.slug===module.definition.slug);
   assert.deepEqual(module.definition.schema,t.input_schema);assert.deepEqual(module.definition.example,t.example);
 }
});
test('shared schema validation rejects unknown fields, missing fields, controls, wrong types and length violations at each schema level',()=>{
 for(const module of [scope,threshold,review]) {
   const input=clone(module.definition.example);
   assert.throws(()=>module.evaluate({...input,extra:true}),/unknown field/);
   for(const key of Object.keys(input)) { const missing=clone(input);delete missing[key];assert.throws(()=>module.evaluate(missing)); }
   const collection=module===scope?'requirements':module===threshold?'bands':'cases';
   const row=input[collection][0];
   for(const key of Object.keys(row)) {const bad=clone(input);delete bad[collection][0][key];assert.throws(()=>module.evaluate(bad));}
   for(const id of ['', 'x'.repeat(161), 'control\u0000', 'newline\n', 'delete\u007f']) {const bad=clone(input);bad[collection][0].id=id;assert.throws(()=>module.evaluate(bad));}
   const bad=clone(input);bad[collection][0].extra=true;assert.throws(()=>module.evaluate(bad),/unknown field/);
   for(const value of [null, true, 4, [], 'input']) assert.throws(()=>module.evaluate(value));
 }
 assert.throws(()=>threshold.evaluate({domain:{minCount:0,maxCount:20,extra:true},bands:[band]}),/unknown field/);
 for(const value of [true,1.1,-1,10001,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'1']) {
   assert.throws(()=>threshold.evaluate({domain:{minCount:value,maxCount:20},bands:[band]}));
   assert.throws(()=>threshold.evaluate({domain:{minCount:0,maxCount:20},bands:[{...band,minCount:value}]}));
 }
 assert.throws(()=>scope.evaluate({requirements:[{...req,minimumMode:'disabled'}],policies:[]}),/allowed/);
 assert.throws(()=>review.evaluate({cases:[{...item,evidenceRef:''}]}));
 assert.throws(()=>review.evaluate({cases:[{...item,observed:'unknown'}]}));
});
test('array bounds accept the exact maximum and reject overflow',()=>{
 const requirements=Array.from({length:500},(_,i)=>({...req,id:String(i)}));
 assert.equal(scope.evaluate({requirements,policies:[]}).rows.length,500);
 assert.throws(()=>scope.evaluate({requirements:[...requirements,{...req,id:'overflow'}],policies:[]}),/maximum 500/);
 const policies=Array.from({length:500},(_,i)=>({...pol,id:String(i)}));
 assert.equal(scope.evaluate({requirements:[req],policies}).rows[0].qualifyingPolicyIds.length,500);
 assert.throws(()=>scope.evaluate({requirements:[],policies:[...policies,pol]}),/maximum 500/);
 const tokens=Array.from({length:500},(_,i)=>String(i));
 assert.doesNotThrow(()=>scope.evaluate({requirements:[],policies:[{...pol,includeAudiences:tokens,excludeAudiences:tokens}]}));
 for(const field of ['includeAudiences','excludeAudiences']) assert.throws(()=>scope.evaluate({requirements:[],policies:[{...pol,[field]:[...tokens,'overflow']}]}),/maximum 500/);
 const bands=Array.from({length:100},(_,i)=>({...band,id:String(i)}));
 assert.equal(threshold.evaluate({domain:{minCount:0,maxCount:10000},bands}).summary.suppliedBands,100);
 assert.throws(()=>threshold.evaluate({domain:{minCount:0,maxCount:10000},bands:[...bands,band]}),/maximum 100/);
 const cases=Array.from({length:1000},(_,i)=>({...item,id:String(i)}));
 assert.equal(review.evaluate({cases}).summary.supplied,1000);
 assert.throws(()=>review.evaluate({cases:[...cases,item]}),/maximum 1000/);
});
test('strict parser rejects malformed JSON, duplicate keys, controls, oversized and deeply nested input',()=>{
 for(const text of ['{','{"cases":[],}','{"cases":[],"cases":[]}','{"cases":[{"id":"x","id":"y"}]}','null true','[01]','{"x":"\\u0000"}']) assert.throws(()=>parseStrict(text));
 assert.throws(()=>parseStrict(' '.repeat(1048577)),/1 MiB/);
 assert.throws(()=>parseStrict('['.repeat(14)+'0'+']'.repeat(14)),/depth/);
 const cyclic={};cyclic.self=cyclic;assert.throws(()=>review.evaluate(cyclic),/cyclic/);
 // These three worksheets have no dates; exercise the delegated common date validator explicitly.
 const dateSchema={type:'string',format:'date'};
 for(const date of ['2025-02-29','2024-02-30','1999-12-31','2100-01-01','2026-13-01']) assert.throws(()=>validate(date,dateSchema));
 assert.equal(validate('2024-02-29',dateSchema),'2024-02-29');
});
test('HTML and formula-like identifiers remain exact inert strings and input stays unchanged',()=>{
 const token='<img src=x onerror=alert(1)>';
 const inputs=[{requirements:[{...req,id:token,audience:'=SUM(A1:A2)'}],policies:[{...pol,id:'@policy',includeAudiences:['=SUM(A1:A2)']}]},{domain:{minCount:1,maxCount:10},bands:[{...band,id:token,classifier:'__proto__'}]},{cases:[{...item,id:token,evidenceRef:'javascript:alert(1)',policy:'constructor'}]}];
 const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
 for(const [index,module] of [scope,threshold,review].entries()) {const input=inputs[index],snapshot=clone(input);freeze(input);const result=module.evaluate(input);assert.deepEqual(input,snapshot);assert.deepEqual(module.evaluate(input),result);assert.ok(JSON.stringify(result).includes(token));}
});
test('threshold segmented geometry equals a small exhaustive membership oracle',()=>{
 for(let seed=0;seed<12;seed++) {
   const bands=Array.from({length:5},(_,i)=>{const start=(seed+i*2)%7;return {...band,id:`b${i}`,classifier:i%2?'C':'C|x',minCount:start,maxCount:Math.min(8,start+1+i),minConfidence:i%2?'medium':'low',maxConfidence:'high',outcome:i%2?'block':'audit'};});
   const result=threshold.evaluate({domain:{minCount:0,maxCount:8},bands});
   for(const classifier of ['C','C|x']) for(const [rank,tier] of ['low','medium','high'].entries()) for(let count=0;count<=8;count++) {
     const hits=result.rows.filter(r=>r.classifier===classifier&&r.confidenceTier===tier&&r.countStart<=count&&r.countEndInclusive>=count);
     assert.equal(hits.length,1);
     const expected=bands.filter(b=>b.classifier===classifier&&b.minCount<=count&&b.maxCount>=count&&['low','medium','high'].indexOf(b.minConfidence)<=rank).map(b=>b.id).sort();
     assert.deepEqual(hits[0].bandIds,expected);
   }
 }
});

test('evaluate enforces the UTF-8 byte ceiling before semantic work and does not accept prototype-shaped extra keys',()=>{
 const long=Array.from({length:500},(_,i)=>String(i).padEnd(160,'x'));
 const policies=Array.from({length:20},(_,i)=>({...pol,id:String(i),includeAudiences:long,excludeAudiences:long}));
 assert.throws(()=>scope.evaluate({requirements:[],policies}),/1 MiB/);
 assert.throws(()=>review.evaluate(parseStrict('{"cases":[],"__proto__":{}}')),/unknown field/);
 assert.throws(()=>scope.evaluate({requirements:[req],policies:[{...pol,includeAudiences:['x','x']}]}),/duplicate/);
 const edge=threshold.evaluate({domain:{minCount:0,maxCount:0},bands:[{...band,minCount:0,maxCount:0}]}).rows;
 assert.equal(edge.length,3);assert.ok(edge.every(r=>r.countStart===0&&r.countEndInclusive===0));
});
