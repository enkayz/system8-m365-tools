import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate as exceptions, definition as exceptionDefinition} from '../public/tools/dlp-exception-review/core.mjs';
import {evaluate as alerts, definition as alertDefinition} from '../public/tools/dlp-alert-review/core.mjs';
import {evaluate as labels, definition as labelDefinition} from '../public/tools/sensitivity-label-tree/core.mjs';
const ex = (overrides={}) => ({id:'E',policy:'P',scope:'scope',owner:'O',approver:'A',approvalDate:'2026-11-01',startsOn:'2026-11-01',expiresOn:'2026-12-01',...overrides});
const ei = (rows, overrides={}) => ({asOf:'2026-11-30',expiringWithinDays:30,exceptions:rows,...overrides});
const al = (overrides={}) => ({source:'S',id:'A',policy:'P',severity:'high',status:'new',...overrides});
const nd = (id,parent=null,overrides={}) => ({id,kind:'label',parent,rank:0,name:id,...overrides});
function run(fn,input) { let result; assert.doesNotThrow(()=>{result=fn(input);}, 'required review behavior must be implemented'); return result; }

test("exception-exclusive-expiry-and-UTC-days", () => {

const r=run(exceptions,ei([ex({id:'expired',expiresOn:'2026-11-30'}),ex({id:'future',startsOn:'2026-12-01',expiresOn:'2026-12-02'}),ex({id:'active'}),ex({id:'open',expiresOn:null})]));
assert.deepEqual(r.rows.map(x=>[x.exceptionId,x.lifecycle,x.daysUntilExpiry,x.sourceRowIndex]),[['expired','expired',0,0],['future','future',2,1],['active','active',1,2],['open','active',null,3]]);
assert.equal(run(exceptions,ei([ex({startsOn:'2024-02-28',expiresOn:'2024-03-01'})],{asOf:'2024-02-28'})).rows[0].daysUntilExpiry,2);

});

test("exception-independent-approval-and-expiry-flags", () => {

const r=run(exceptions,ei([ex({owner:null,approver:null,approvalDate:null,expiresOn:null}),ex({id:'F',startsOn:'2026-12-10',approvalDate:'2026-12-11',expiresOn:'2026-12-12'}),ex({id:'H',expiresOn:'2026-12-30'}),ex({id:'X',expiresOn:'2026-11-30'})]));
assert.deepEqual(r.rows[0].missingApprovalFields,['approver','approvalDate']);
assert.equal(r.rows[0].missingOwner,true); assert.equal(r.rows[0].noExpiry,true); assert.equal(r.rows[0].currentRecordedApproval,false);
assert.equal(r.rows[1].approvalInFuture,true); assert.equal(r.rows[1].approvalAfterStart,true); assert.equal(r.rows[1].currentRecordedApproval,false); assert.equal(r.rows[1].expiringSoon,false);
assert.equal(r.rows[2].expiringSoon,true); assert.equal(r.rows[3].expiringSoon,false);
assert.equal(run(exceptions,ei([ex()],{expiringWithinDays:0})).rows[0].expiringSoon,false);

});

test("exception-reconciled-independent-counts-empty-evidence", () => {

const r=run(exceptions,ei([ex({owner:null,approver:null,approvalDate:null,expiresOn:null}),ex({id:'X',expiresOn:'2026-11-30'})]));
assert.equal(r.summary.missingOwner,1); assert.equal(r.summary.missingApprover,1); assert.equal(r.summary.missingApprovalDate,1); assert.equal(r.summary.noExpiry,1); assert.equal(r.summary.active,1); assert.equal(r.summary.expired,1);
assert.equal(run(exceptions,ei([])).summary.evidenceStatus,'no-supplied-evidence');

});

test("exception-semantic-uniqueness-and-positive-period", () => {

assert.throws(()=>exceptions(ei([ex(),ex()])),/duplicate.*id/i);
for (const expiresOn of ['2026-11-01','2026-10-31']) assert.throws(()=>exceptions(ei([ex({expiresOn})])),/expiresOn.*after.*startsOn/);
assert.equal(run(exceptions,ei([ex({id:'__proto__'}),ex({id:'constructor'})])).rows.length,2);

});

test("alert-exact-tuple-deduplication-provenance", () => {

const r=run(alerts,{alerts:[al(),al(),al(),al({source:'T'}),al({source:'a|b',id:'c'}),al({source:'a',id:'b|c'}),al({source:'__proto__',id:'constructor'})]});
assert.equal(r.rows.length,5); assert.deepEqual(r.rows[0].inputRowIndexes,[0,1,2]); assert.equal(r.rows[0].copyCount,3); assert.equal(r.rows[0].sourceRowIndex,0);
assert.deepEqual(r.rows[0].variants[0].inputRowIndexes,[0,1,2]); assert.equal(r.rows[0].variants[0].copyCount,3);

});

test("alert-conflicts-preserve-all-variants-and-copies", () => {

const r=run(alerts,{alerts:[al(),al({severity:'low',status:'resolved'}),al()]});
assert.equal(r.rows[0].conflicted,true); assert.equal(r.rows[0].variants.length,2); assert.equal(r.rows[0].duplicateCopyCount,1);
assert.deepEqual(r.rows[0].variants.map(v=>v.inputRowIndexes),[[0,2],[1]]);
assert.equal(run(alerts,{alerts:[al()]}).rows[0].conflicted,false);

});

test("alert-aggregates-exclude-conflicts-reconcile-unknowns", () => {

const r=run(alerts,{alerts:[al(),al(),al({id:'B',policy:null,severity:'unknown'}),al({id:'C',policy:'unknown-policy',severity:'unknown'}),al({id:'D'}),al({id:'D',severity:'low'})]});
assert.equal(r.summary.inputRows,6); assert.equal(r.summary.identityGroups,4); assert.equal(r.summary.nonconflictingGroups,3); assert.equal(r.summary.conflictIdentityCount,1); assert.equal(r.summary.duplicateCopyCount,1);
assert.equal(r.rows.reduce((s,g)=>s+g.copyCount,0),r.summary.inputRows);
assert.equal(r.details.nonconflictingCountsByPolicySeverity.reduce((s,g)=>s+g.count,0),3);
assert.deepEqual(r.details.nonconflictingCountsByPolicySeverity.map(x=>[x.policy,x.severity,x.count]),[[null,'unknown',1],['P','high',1],['unknown-policy','unknown',1]]);
assert.equal(run(alerts,{alerts:[]}).summary.evidenceStatus,'no-supplied-evidence');
const sample=run(alerts,alertDefinition.example); assert.equal(sample.summary.conflictIdentityCount,1); assert.deepEqual(sample.details.nonconflictingCountsByPolicySeverity,[]);

});

test("label-scheme-shape-orphan-wrong-kind-findings", () => {

const r=run(labels,{scheme:'modern',nodes:[nd('A'),nd('B','A'),nd('O','missing'),nd('G','A',{kind:'group',rank:1}),nd('R',null,{kind:'group',rank:null})]});
assert.deepEqual(r.rows[1].structureFindings,['unsupported-shape','wrong-kind-parent']);
assert.deepEqual(r.rows[2].structureFindings,['orphan']); assert.ok(r.rows[3].structureFindings.includes('unsupported-shape'));
assert.equal(r.rows[4].structureFindings.length,0); assert.equal(r.rows[2].parent,'missing'); assert.equal(r.rows[2].sourceRowIndex,2);
assert.deepEqual(run(labels,{scheme:'classic',nodes:[nd('G',null,{kind:'group',rank:null}),nd('L','G')]}).rows.map(r=>r.structureFindings),[['unsupported-shape'],['unsupported-shape','wrong-kind-parent']]);

});

test("label-canonical-cycle-components-self-cycles", () => {

const nodes=[nd('B','A'),nd('A','B'),nd('Z','Z'),nd('C','A')];
const r=run(labels,{scheme:'classic',nodes});
assert.ok(r.details, 'cycle details must be supplied'); assert.deepEqual(r.details.cycleComponents,[['A','B'],['Z']]); assert.deepEqual(r.rows[0].cycleComponent,['A','B']); assert.equal(r.rows[3].cycleComponent,null); assert.ok(r.rows[0].structureFindings.includes('cycle'));
const shuffled=run(labels,{scheme:'classic',nodes:[...nodes].reverse()}); assert.deepEqual(shuffled.details.cycleComponents,r.details.cycleComponents);

});

test("label-sibling-integer-rank-ambiguity-missing-ranks", () => {

const r=run(labels,labelDefinition.example);
assert.deepEqual(r.rows[1].siblingRankFindings,['duplicate-rank']); assert.deepEqual(r.rows[1].duplicateRankSiblingIds,['L1','L2']); assert.deepEqual(r.rows[0].siblingRankFindings,[]);
const m=run(labels,{scheme:'classic',nodes:[nd('B'),nd('A'),nd('M',null,{rank:null}),nd('P','A'),nd('Q','missing',{rank:0})]});
assert.deepEqual(m.rows[0].duplicateRankSiblingIds,['A','B']); assert.deepEqual(m.rows[2].siblingRankFindings,['missing-rank']); assert.deepEqual(m.rows[3].siblingRankFindings,[]); assert.deepEqual(m.rows[4].siblingRankFindings,[]);

});

test("label-finite-paths-exclude-invalid-ancestors-flat-forest", () => {

const r=run(labels,{scheme:'classic',nodes:[nd('root'),nd('child','root'),nd('orphan','missing'),nd('descendant','orphan'),nd('A','B'),nd('B','A'),nd('cycle-child','A'),nd('bad',null,{kind:'group',rank:null}),nd('bad-child','bad')]});
assert.deepEqual(r.rows.map(x=>x.declaredPath),[['root'],['root','child'],null,null,null,null,null,null,null]);
assert.deepEqual(r.details.forest.map(x=>[x.nodeId,x.parent,x.declaredPath]),[['root',null,['root']],['child','root',['root','child']]]);
assert.equal(r.rows[3].pathStatus,'unavailable-invalid-ancestor');
const modern=run(labels,{scheme:'modern',nodes:[nd('G',null,{kind:'group',rank:null}),nd('L','G'),nd('Q','L'),nd('S')]});
assert.deepEqual(modern.rows.map(x=>x.declaredPath),[['G'],['G','L'],null,['S']]);

});

test("label-summary-no-supplied-evidence-and-semantic-duplicate-ids", () => {

assert.throws(()=>labels({scheme:'classic',nodes:[nd('A'),nd('A')]}),/duplicate.*id/i);
const empty=run(labels,{scheme:'modern',nodes:[]}); assert.equal(empty.summary.evidenceStatus,'no-supplied-evidence'); assert.deepEqual(empty.details.forest,[]);
const r=run(labels,labelDefinition.example); assert.equal(r.summary.duplicateRankNodes,2); assert.equal(r.summary.cycleComponents,0); assert.equal(r.summary.supplied,3);
const special=run(labels,{scheme:'classic',nodes:[nd('__proto__'),nd('constructor','__proto__')]}); assert.deepEqual(special.rows[1].declaredPath,['__proto__','constructor']);

});

test("exception-schema-validation-before-review", () => {

for (const input of [ei([ex()],{extra:true}),ei([ex({extra:true})]),ei([ex({startsOn:'2025-02-29'})]),ei([ex({approvalDate:'2026-02-30'})]),ei([ex({expiresOn:'2100-01-01'})]),ei([ex({id:'bad\u0000id'})]),ei([ex()],{expiringWithinDays:true}),ei([ex()],{expiringWithinDays:367}),ei(Array.from({length:501},(_,i)=>ex({id:String(i)})))]) assert.throws(()=>exceptions(input));
assert.equal(run(exceptions,ei([ex({startsOn:'2024-02-29',expiresOn:'2024-03-01',approvalDate:'2024-02-28'})],{asOf:'2024-02-29'})).rows[0].daysUntilExpiry,1);

});

test("alert-schema-validation-before-grouping", () => {

for (const input of [{alerts:[],extra:1},{alerts:[al({extra:1})]},{alerts:[al({source:''})]},{alerts:[al({severity:'critical'})]},{alerts:[al({policy:42})]},{alerts:[al({id:'a\nb'})]},{alerts:Array.from({length:2001},()=>al())}]) assert.throws(()=>alerts(input));

});

test("label-schema-validation-before-traversal", () => {

for (const input of [{scheme:'automatic',nodes:[]},{scheme:'modern',nodes:[],extra:true},{scheme:'classic',nodes:[nd('A',null,{extra:true})]},{scheme:'classic',nodes:[nd('A',null,{rank:true})]},{scheme:'classic',nodes:[nd('A',null,{rank:100001})]},{scheme:'classic',nodes:[nd('A',null,{rank:Number.MAX_SAFE_INTEGER+1})]},{scheme:'classic',nodes:[nd('A',null,{name:'x\u007f'})]},{scheme:'classic',nodes:Array.from({length:501},(_,i)=>nd(String(i)))}]) assert.throws(()=>labels(input));

});


// Verification of the supplied acceptance fixtures and already implemented contract.
test('all-three-exact-spec-definitions-and-fixtures', async () => {
  const {readFile} = await import('node:fs/promises');
  const spec=JSON.parse(await readFile(new URL('./purview-fixtures.json',import.meta.url),'utf8'));
  for (const definition of [exceptionDefinition,alertDefinition,labelDefinition]) {
    const source=spec.tools.find(tool=>tool.slug===definition.slug);
    assert.deepEqual(definition.schema,source.input_schema);
    for(const field of ['slug','name','purpose','example','limitations']) assert.deepEqual(definition[field],source[field]);
  }
  const expired=exceptions(exceptionDefinition.example).rows[0];
  assert.equal(expired.lifecycle,'expired'); assert.equal(expired.missingOwner,true); assert.equal(expired.expiringSoon,false);
  const conflict=alerts(alertDefinition.example); assert.equal(conflict.summary.conflictIdentityCount,1); assert.equal(conflict.summary.nonconflictingGroups,0);
  const tree=labels(labelDefinition.example); assert.equal(tree.summary.duplicateRankNodes,2); assert.equal(tree.summary.cycleNodes,0);
});

test('approval-flags-remain-independent-for-active-and-future-periods', () => {
  const result=exceptions(ei([
    ex({id:'active-future',approvalDate:'2026-12-01'}),
    ex({id:'active-late',approvalDate:'2026-11-20'}),
    ex({id:'future-open',startsOn:'2026-12-10',approvalDate:'2026-12-01',expiresOn:null}),
    ex({id:'past',expiresOn:'2026-11-29'}),
  ]));
  assert.deepEqual(result.rows.map(r=>[r.lifecycle,r.approvalInFuture,r.approvalAfterStart,r.currentRecordedApproval,r.noExpiry]),[
    ['active',true,true,false,false],['active',false,true,true,false],['future',true,false,false,true],['expired',false,false,true,false],
  ]);
  assert.equal(result.rows[3].daysUntilExpiry,-1);
});

test('single-metadata-field-differences-conflict-without-latest-wins', () => {
  for (const change of [{policy:null},{severity:'unknown'},{status:'resolved'}]) {
    const r=alerts({alerts:[al(),al(change),al(change),al()]});
    assert.equal(r.summary.conflictIdentityCount,1); assert.equal(r.summary.duplicateCopyCount,2);
    assert.equal(r.rows[0].copyCount,4); assert.deepEqual(r.rows[0].variants.map(v=>v.copyCount),[2,2]);
    assert.deepEqual(r.details.nonconflictingCountsByPolicySeverity,[]);
  }
  const r=alerts({alerts:[al({source:'S'}),al({source:'s'}),al({source:'S '})]}); assert.equal(r.summary.identityGroups,3);
});

test('valid-boundaries-preserve-all-rows-and-terminal-paths', () => {
  const exceptionRows=Array.from({length:500},(_,i)=>ex({id:String(i)}));
  const er=exceptions(ei(exceptionRows)); assert.equal(er.rows.length,500); assert.equal(er.rows[499].sourceRowIndex,499);
  const alertRows=Array.from({length:2000},(_,i)=>al({id:String(i)}));
  const ar=alerts({alerts:alertRows}); assert.equal(ar.rows.length,2000); assert.equal(ar.summary.identityGroups,2000);
  const nodes=Array.from({length:500},(_,i)=>nd(String(i),i===0?null:String(i-1)));
  const lr=labels({scheme:'classic',nodes}); assert.equal(lr.rows.length,500); assert.equal(lr.rows[499].declaredPath.length,500); assert.equal(lr.rows[499].declaredPath[0],'0');
  const cycle=labels({scheme:'classic',nodes:nodes.map((n,i)=>i===0?{...n,parent:'499'}:n)});
  assert.equal(cycle.details.cycleComponents.length,1); assert.equal(cycle.details.cycleComponents[0].length,500); assert.equal(cycle.details.forest.length,0);
});

test('schemas-reject-missing-fields-types-controls-depth-and-byte-overflow', async () => {
  for (const [fn,input] of [[exceptions,ei([ex()])],[alerts,{alerts:[al()]}],[labels,{scheme:'classic',nodes:[nd('A')]}]]) {
    assert.throws(()=>fn(null)); assert.throws(()=>fn([])); assert.throws(()=>fn({}));
    const deep=structuredClone(input); let cursor=deep; for(let i=0;i<14;i++) cursor=cursor.extra={};
    assert.throws(()=>fn(deep),/depth 12/);
    assert.throws(()=>fn({...input,extra:'x'.repeat(1048577)}),/1 MiB/);
    const control=structuredClone(input); control['bad\u0000key']=true; assert.throws(()=>fn(control),/control character/);
  }
  const {parseStrict}=await import('../public/tools/purview-shared/common.mjs');
  for (const invalid of ['{','{"alerts":[],"alerts":[]}','{"scheme":"classic","nodes":[],"sch\\u0065me":"modern"}','[1,]','{"alerts":[]} trailing','{"x":"\\u0000"}']) assert.throws(()=>parseStrict(invalid));
  const input=parseStrict('{"alerts":[{"source":"__proto__","id":"constructor","policy":null,"severity":"unknown","status":"unknown"}]}');
  assert.equal(alerts(input).rows[0].alertId,'constructor');
});

test('inert-adversarial-tokens-no-input-mutation-and-primitive-summary', () => {
  const token='<img src=x onerror=alert(1)>';
  const inputs=[ei([ex({id:token,scope:'=1+1',owner:'@owner'})]),{alerts:[al({source:token,id:'=A1',policy:'__proto__'})]},{scheme:'classic',nodes:[nd(token,null,{name:'=1+1'})]}];
  const evaluators=[exceptions,alerts,labels];
  for(let i=0;i<inputs.length;i++) {
    const input=inputs[i],snapshot=structuredClone(input),r=evaluators[i](input);
    assert.deepEqual(input,snapshot); assert.ok(JSON.stringify(r).includes(token));
    assert.ok(Object.values(r.summary).every(value=>value===null||['string','number','boolean'].includes(typeof value)));
    assert.deepEqual(evaluators[i](input),r);
  }
  assert.equal(inputs[0].exceptions[0].scope,'=1+1');
  assert.equal(labels(inputs[2]).rows[0].name,'=1+1');
});
