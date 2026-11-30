import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as publication from '../public/tools/label-publication-review/core.mjs';
import * as retention from '../public/tools/retention-schedule-review/core.mjs';
import * as dependency from '../public/tools/purview-classifier-dependencies/core.mjs';
import * as rollout from '../public/tools/dlp-rollout-checklist/core.mjs';
const copy = x => structuredClone(x);
const pub = () => copy(publication.definition.example);
const ret = () => copy(retention.definition.example);
const dep = () => copy(dependency.definition.example);
const roll = () => copy(rollout.definition.example);

test("publication missing declared pair preserves provenance", () => {
const r=publication.evaluate(pub());
assert.equal(r.rows[0].status,'not-declared-published');
assert.equal(r.rows[0].sourceRowIndex,0);
assert.deepEqual(r.rows[0].qualifyingPublicationIds,[]);
});

test("publication exclusions are policy-specific with independent states", () => {
const x=pub(); x.publications=[
{id:'excluded',labels:['L2'],audiences:['Finance'],excludeAudiences:['Finance'],state:'enabled'},
{id:'enabled',labels:['L2'],audiences:['Finance'],excludeAudiences:[],state:'enabled'},
{id:'unknown',labels:['L2'],audiences:['Finance'],excludeAudiences:[],state:'unknown'},
{id:'disabled',labels:['L2'],audiences:['Finance'],excludeAudiences:[],state:'disabled'}];
let r=publication.evaluate(x).rows[0];
assert.deepEqual(r.qualifyingPublicationIds,['enabled']);
assert.deepEqual(r.excludedPublicationIds,['excluded']);
assert.deepEqual(r.unknownPublicationIds,['unknown']);
assert.deepEqual(r.disabledPublicationIds,['disabled']);
assert.equal(r.status,'declared-published');
x.publications=x.publications.filter(p=>p.id!=='enabled');
assert.equal(publication.evaluate(x).rows[0].status,'unknown-declaration');
});

test("unknown required label cannot qualify even if mapped", () => {
const x=pub(); x.required[0].label='missing'; x.publications[0].labels=['missing'];
const r=publication.evaluate(x).rows[0];
assert.equal(r.status,'unknown-label'); assert.deepEqual(r.qualifyingPublicationIds,[]);
});

test("publication secondary evidence retains every unknown reference and enabled absence", () => {
const x=pub(); x.publications[0].labels.push('missing'); x.required[0].label='other';
const r=publication.evaluate(x);
assert.deepEqual(r.details.notListedInEnabledPublications.map(x=>x.label),['L2']);
assert.deepEqual(r.details.unknownLabelReferences.map(x=>[x.sourceCollection,x.sourceRowIndex,x.label]),[['required',0,'other'],['publications',0,'missing']]);
assert.equal(r.details.publicationRows.length,1);
});

test("publication exact unique identifiers lists and audience-label tuples", () => {
for(const mutate of [x=>x.required.push({...x.required[0]}),x=>x.required.push({...x.required[0],id:'R2'}),x=>x.knownLabels.push('L1'),x=>x.publications.push({...x.publications[0]}),x=>x.publications[0].labels.push('L1'),x=>x.publications[0].audiences.push('Finance'),x=>x.publications[0].excludeAudiences.push('a','a')]) {const x=pub();mutate(x);assert.throws(()=>publication.evaluate(x),/duplicate/i);}
const x=pub();x.required.push({id:'__proto__',audience:'finance',label:'L2'}); assert.equal(publication.evaluate(x).rows.length,2);
});

test("publication empty collections explicitly mean no supplied evidence", () => {
const r=publication.evaluate({required:[],knownLabels:[],publications:[]});
assert.equal(r.summary.evidenceState,'no-supplied-evidence');assert.deepEqual(r.rows,[]);
});

test("retention finite duration compares matching trigger with day deficit", () => {
const r=retention.evaluate(ret()).rows[0];
assert.equal(r.durationStatus,'below-minimum');assert.equal(r.belowMinimum,true);assert.equal(r.daysBelowMinimum,185);assert.equal(r.sourceRowIndex,0);
});

test("retention unresolved references and different triggers never pass", () => {
let x=ret();x.schedules[0].trigger='other';let r=retention.evaluate(x).rows[0];assert.equal(r.durationStatus,'incomparable-trigger');assert.equal(r.belowMinimum,false);
x.schedules[0].requirementId='__proto__';r=retention.evaluate(x).rows[0];assert.equal(r.durationStatus,'unresolved-requirement');assert.equal(r.triggerComparable,false);
});

test("retention indefinite unknown and finite zero remain distinct", () => {
const x=ret();x.requirements[0].minimumDays=0;
x.schedules[0].mode='unknown';x.schedules[0].days=null;assert.equal(retention.evaluate(x).rows[0].durationStatus,'unavailable');
x.schedules[0].mode='indefinite';assert.equal(retention.evaluate(x).rows[0].aboveMaximum,true);
x.requirements[0].maximumDays=null;assert.equal(retention.evaluate(x).rows[0].durationStatus,'no-finite-maximum-comparison');
x.schedules[0].mode='finite';x.schedules[0].days=0;assert.equal(retention.evaluate(x).rows[0].durationStatus,'within-entered-bounds');
});

test("retention missing and multiple schedules retain all source rows", () => {
const x=ret();x.requirements.push({...x.requirements[0],id:'B2'});x.schedules.push({...x.schedules[0],id:'S2'});const r=retention.evaluate(x);
assert.equal(r.rows.length,3);assert.equal(r.rows[0].multipleSchedules,true);assert.equal(r.rows[1].multipleSchedules,true);
assert.equal(r.rows[2].missingSchedule,true);assert.equal(r.rows[2].sourceCollection,'requirements');assert.equal(r.rows[2].sourceRowIndex,1);
assert.equal(r.details.requirementRows.length,2);
});

test("retention semantic bounds and mode days validation precede calculations", () => {
for(const mutate of [x=>x.requirements.push({...x.requirements[0]}),x=>x.schedules.push({...x.schedules[0]}),x=>{x.requirements[0].minimumDays=null;x.requirements[0].maximumDays=null;},x=>x.requirements[0].minimumDays=1000,x=>x.schedules[0].days=null,x=>x.schedules[0].mode='unknown',x=>x.schedules[0].mode='indefinite']){const x=ret();mutate(x);assert.throws(()=>retention.evaluate(x));}
});

test("retention empty evidence is explicit", () => {
const r=retention.evaluate({requirements:[],schedules:[]});assert.equal(r.summary.evidenceState,'no-supplied-evidence');assert.deepEqual(r.rows,[]);
});

test("dependency reverse reachability returns shortest source paths", () => {
const r=dependency.evaluate(dep());assert.deepEqual(r.rows[0].affectedSuppliedRuleIds,['R1']);assert.deepEqual(r.rows[0].shortestPaths,[{ruleId:'R1',path:['R1','C1']}]);assert.equal(r.rows[0].sourceRowIndex,0);
});

test("dependency missing endpoints preserved as findings without phantom graph nodes", () => {
const x=dep();x.edges.push({fromId:'absent',toId:'K1'});const r=dependency.evaluate(x);
assert.deepEqual(r.details.missingReferences,[{sourceRowIndex:1,fromId:'C1',toId:'K-missing',missingEndpointIds:['K-missing']},{sourceRowIndex:2,fromId:'absent',toId:'K1',missingEndpointIds:['absent']}]);assert.equal(r.details.edgeRows.length,3);assert.equal(r.details.nodeRows.length,3);
});

test("dependency unknown changed IDs stay unavailable even with dangling endpoint names", () => {
const x=dep();x.changedIds=['K-missing','__proto__'];const r=dependency.evaluate(x);assert.deepEqual(r.rows.map(x=>x.status),['unavailable','unavailable']);assert.deepEqual(r.rows[0].affectedSuppliedRuleIds,[]);
});

test("dependency SCC cycles distinguish diamond self edge and multi-node cycles", () => {
const x={nodes:['R','A','B','C','D','E'].map((id,i)=>({id,kind:i===0?'rule':'resource'})),edges:[['R','A'],['R','B'],['A','C'],['B','C']].map(([fromId,toId])=>({fromId,toId})),changedIds:['C']};
assert.deepEqual(dependency.evaluate(x).details.cycleComponents,[]);assert.deepEqual(dependency.evaluate(x).rows[0].shortestPaths[0].path,['R','A','C']);
x.edges.push({fromId:'D',toId:'D'},{fromId:'C',toId:'E'},{fromId:'E',toId:'C'});
assert.deepEqual(dependency.evaluate(x).details.cycleComponents,[['C','E'],['D']]);
});

test("dependency unreachable is distinct from zero inbound including orphan components", () => {
const x=dep();x.nodes.push({id:'A',kind:'resource'},{id:'B',kind:'resource'});x.edges.push({fromId:'A',toId:'B'});const d=dependency.evaluate(x).details;
assert.deepEqual(d.unreachableFromSuppliedRules,['A','B','K1']);assert.deepEqual(d.zeroInboundNonRuleIds,['A','K1']);
});

test("dependency rejects exact duplicate nodes edges and changed IDs without delimiter collisions", () => {
for(const mutate of [x=>x.nodes.push({...x.nodes[0]}),x=>x.edges.push({...x.edges[0]}),x=>x.changedIds.push('C1')]){const x=dep();mutate(x);assert.throws(()=>dependency.evaluate(x),/duplicate/i);}
const x={nodes:['__proto__','constructor','a|b','a','b|c','c'].map(id=>({id,kind:'resource'})),edges:[{fromId:'a|b',toId:'c'},{fromId:'a',toId:'b|c'},{fromId:'__proto__',toId:'constructor'}],changedIds:['constructor']};assert.equal(dependency.evaluate(x).rows[0].status,'available');
});

test("dependency cumulative 50000 path-node cap fails closed", () => {
const nodes=Array.from({length:500},(_,i)=>({id:`n${i}`,kind:i<250?'rule':'resource'}));const edges=nodes.slice(1).map((n,i)=>({fromId:nodes[i].id,toId:n.id}));const changedIds=nodes.slice(-100).map(n=>n.id);assert.throws(()=>dependency.evaluate({nodes,edges,changedIds}),/50000.*path|path.*50000/i);
});

test("dependency empty graph is no supplied evidence", () => {
const r=dependency.evaluate({nodes:[],edges:[],changedIds:[]});assert.equal(r.summary.evidenceState,'no-supplied-evidence');assert.deepEqual(r.rows,[]);
});

test("rollout local evidence is incomplete without rollback even when approved", () => {
const r=rollout.evaluate(roll()).rows[0];assert.equal(r.localEvidenceStatus,'incomplete-entered-evidence');assert.deepEqual(r.missingEvidence,['missing-rollback-reference']);assert.equal(r.enteredDecision,'approved');assert.equal(r.sourceRowIndex,0);
});

test("rollout independently flags missing future rejected failed unavailable evidence", () => {
const x=roll();Object.assign(x.stages[0],{owner:null,approver:null,approvedOn:'2026-12-01',testState:'unavailable',testRef:null,decision:'rejected'});let r=rollout.evaluate(x).rows[0];assert.deepEqual(r.missingEvidence,['missing-owner','missing-approver','future-approval','decision-rejected','tests-unavailable','missing-test-reference','missing-rollback-reference']);
Object.assign(x.stages[0],{approvedOn:null,testState:'fail',decision:'not-recorded'});r=rollout.evaluate(x).rows[0];assert.ok(r.missingEvidence.includes('missing-approval-date'));assert.ok(r.missingEvidence.includes('tests-failed'));assert.ok(r.missingEvidence.includes('decision-not-recorded'));
});

test("rollout complete local enforcement still blocked by missing named prerequisites", () => {
const x=roll();Object.assign(x.stages[0],{stage:'enforcement',rollbackRef:'rollback'});const r=rollout.evaluate(x);assert.equal(r.rows[0].localEvidenceStatus,'complete-entered-evidence');assert.equal(r.rows[0].stageEvidenceStatus,'prerequisite-blocked');assert.deepEqual(r.rows[0].prerequisiteBlockers,['missing-stage:pilot','missing-stage:simulation']);assert.deepEqual(r.details.missingNamedStages[0].missingStages,['simulation','pilot']);
});

test("rollout earlier incomplete planned stages block complete later evidence per policy", () => {
const x=roll();const base=x.stages[0];x.stages=[{...base,id:'E',sequence:3,stage:'enforcement',rollbackRef:'r'},{...base,id:'P',sequence:2,stage:'pilot',rollbackRef:'r'},base,{...base,id:'Other',policy:'__proto__',rollbackRef:'r'}];const r=rollout.evaluate(x);assert.deepEqual(r.rows.map(r=>r.stageId),['E','P','S1','Other']);assert.deepEqual(r.rows[0].prerequisiteStageIds,['P','S1']);assert.deepEqual(r.rows[0].prerequisiteBlockers,['incomplete-stage:S1']);assert.equal(r.rows[1].stageEvidenceStatus,'prerequisite-blocked');assert.deepEqual(r.rows[3].prerequisiteBlockers,[]);
});

test("rollout rejects duplicate IDs sequence and nonmonotonic named stage order", () => {
for(const mutate of [x=>x.stages.push({...x.stages[0]}),x=>x.stages.push({...x.stages[0],id:'b'}),x=>x.stages.push({...x.stages[0],id:'b',sequence:2}),x=>{x.stages[0].stage='pilot';x.stages.push({...x.stages[0],id:'b',sequence:2,stage:'simulation'});}]){const x=roll();mutate(x);assert.throws(()=>rollout.evaluate(x));}
const x=roll();x.stages.push({...x.stages[0],id:'b',policy:'other'});assert.equal(rollout.evaluate(x).rows.length,2);
});

test("rollout empty stages means no supplied evidence", () => {
const r=rollout.evaluate({asOf:'2026-11-30',stages:[]});assert.equal(r.summary.evidenceState,'no-supplied-evidence');assert.deepEqual(r.rows,[]);
});

test("publication enforces exact worksheet schema before review", () => {
for(const mutate of [x=>x.extra=true,x=>x.required[0].extra=1,x=>x.required[0].id='',x=>x.required[0].label='bad\u0000',x=>x.knownLabels=Array(501).fill('x'),x=>x.required[0].id='x'.repeat(161),x=>x.publications[0].state='enabled ',x=>x.knownLabels=null]){const x=pub();mutate(x);assert.throws(()=>publication.evaluate(x));}
});

test("retention enforces schema numeric safety types and bounds before review", () => {
for(const mutate of [x=>x.extra=true,x=>x.schedules[0].days=true,x=>x.schedules[0].days=1.5,x=>x.schedules[0].days=-1,x=>x.schedules[0].days=100001,x=>x.schedules[0].days=Number.MAX_SAFE_INTEGER+1,x=>x.requirements[0].maximumDays=NaN,x=>x.requirements[0].trigger='bad\u007f',x=>x.schedules=Array(501).fill(x.schedules[0])]){const x=ret();mutate(x);assert.throws(()=>retention.evaluate(x));}
});

test("dependency enforces worksheet limits and enum types before graph processing", () => {
for(const mutate of [x=>x.extra=true,x=>x.nodes[0].kind='unknown',x=>x.nodes[0].id='bad\n',x=>x.changedIds=Array(101).fill('C1'),x=>x.edges=Array(1001).fill(x.edges[0]),x=>x.nodes=Array(501).fill(x.nodes[0]),x=>x.edges[0].toId=null]){const x=dep();mutate(x);assert.throws(()=>dependency.evaluate(x));}
});

test("rollout validates real Gregorian dates sequence bounds and exact schema", () => {
for(const mutate of [x=>x.extra=true,x=>x.asOf='2025-02-29',x=>x.asOf='2100-01-01',x=>x.stages[0].approvedOn='2026-04-31',x=>x.stages[0].sequence=true,x=>x.stages[0].sequence=0,x=>x.stages[0].sequence=101,x=>x.stages[0].sequence=1.1,x=>x.stages[0].owner='bad\r',x=>x.stages=Array(101).fill(x.stages[0])]){const x=roll();mutate(x);assert.throws(()=>rollout.evaluate(x));}
const x=roll();x.asOf='2024-02-29';x.stages[0].approvedOn='2024-02-29';assert.equal(rollout.evaluate(x).rows[0].missingEvidence.includes('future-approval'),false);
});

test("publication summary totals retain all independent review states", () => {
const x=pub();x.required.push({id:'bad',audience:'A',label:'__proto__'});const s=publication.evaluate(x).summary;assert.equal(s.notDeclaredPublished,1);assert.equal(s.unknownLabel,1);assert.equal(s.declaredPublished,0);
});

test("retention summary totals separate unavailable incomparable and duration findings", () => {
const x=ret();x.schedules.push({...x.schedules[0],id:'u',mode:'unknown',days:null},{...x.schedules[0],id:'t',trigger:'other'},{...x.schedules[0],id:'o',requirementId:'missing'});const s=retention.evaluate(x).summary;assert.equal(s.belowMinimum,1);assert.equal(s.unavailable,1);assert.equal(s.incomparableTrigger,1);assert.equal(s.unresolvedRequirement,1);assert.equal(s.withinEnteredBounds,0);
});

test("dependency summary counts graph anomalies separately from change availability", () => {
const x=dep();x.changedIds.push('missing');const s=dependency.evaluate(x).summary;assert.equal(s.unavailableChanges,1);assert.equal(s.unreachableNodes,1);assert.equal(s.zeroInboundNonRuleNodes,1);assert.equal(s.cycleComponents,0);assert.equal(s.emittedPathNodeEntries,2);
});

test("rollout summary counts local completeness prerequisite blocks and evidence findings independently", () => {
const x=roll();x.stages.push({...x.stages[0],id:'E',sequence:3,stage:'enforcement',rollbackRef:'r'});const s=rollout.evaluate(x).summary;assert.equal(s.locallyComplete,1);assert.equal(s.locallyIncomplete,1);assert.equal(s.prerequisiteBlocked,1);assert.equal(s['missing-rollback-reference'],1);assert.equal(s.missingNamedStagePolicies,1);
});


test('all four definitions exactly preserve the frozen input schemas and synthetic examples',()=>{
 const spec=JSON.parse(readFileSync(new URL('./purview-fixtures.json',import.meta.url),'utf8'));
 for(const mod of [publication,retention,dependency,rollout]) {
  const expected=spec.tools.find(t=>t.slug===mod.definition.slug);
  assert.deepEqual(mod.definition.schema,expected.input_schema);
  assert.deepEqual(mod.definition.example,expected.example);
  assert.deepEqual(mod.definition.limitations,expected.limitations);
 }
});
test('strict shared parser rejects malformed duplicate escaped keys depth controls and byte overflow', async()=>{
 const {parseStrict}=await import('../public/tools/purview-shared/common.mjs');
 for(const text of ['{','{} trailing','{"x":1,"x":2}','{"x":1,"\\u0078":2}','{"x":"bad\\u0000"}','['.repeat(14)+']'.repeat(14),'"'+'x'.repeat(1048576)+'"'])assert.throws(()=>parseStrict(text));
 for(const mod of [publication,retention,dependency,rollout])assert.deepEqual(mod.evaluate(parseStrict(JSON.stringify(mod.definition.example))),mod.evaluate(copy(mod.definition.example)));
});
test('all cores reject oversize and cyclic object inputs without partial results',()=>{
 for(const mod of [publication,retention,dependency,rollout]) {
  let x=copy(mod.definition.example);x.extra='x'.repeat(1048576);assert.throws(()=>mod.evaluate(x),/1 MiB/);
  x=copy(mod.definition.example);x.extra=x;assert.throws(()=>mod.evaluate(x),/cyclic/);
 }
});
test('dependency exact 50000 cumulative path-node boundary is accepted without truncation',()=>{
 const nodes=[...Array.from({length:100},(_,i)=>({id:`R${i}`,kind:'rule'})),...['C1','C2','C3'].map(id=>({id,kind:'classifier'})),...Array.from({length:100},(_,i)=>({id:`K${i}`,kind:'resource'}))];
 const edges=[...nodes.filter(n=>n.kind==='rule').map(n=>({fromId:n.id,toId:'C1'})),{fromId:'C1',toId:'C2'},{fromId:'C2',toId:'C3'},...nodes.filter(n=>n.kind==='resource').map(n=>({fromId:'C3',toId:n.id}))];
 const r=dependency.evaluate({nodes,edges,changedIds:nodes.filter(n=>n.kind==='resource').map(n=>n.id)});
 assert.equal(r.summary.emittedPathNodeEntries,50000);assert.equal(r.rows.length,100);assert.equal(r.rows[99].shortestPaths.length,100);
});
test('prototype identifiers and markup remain exact inert strings in all cores',()=>{
 const token='<img src=x onerror=alert(1)>',formula='=SUM(A1:A2)';
 const p={required:[{id:'__proto__',audience:token,label:formula}],knownLabels:[formula],publications:[{id:'constructor',labels:[formula],audiences:[token],excludeAudiences:[],state:'enabled'}]};
 assert.equal(publication.evaluate(p).rows[0].status,'declared-published');assert.equal(publication.evaluate(p).rows[0].audience,token);
 const r=ret();r.requirements[0].id='__proto__';r.schedules[0].requirementId='__proto__';r.schedules[0].id=token;assert.equal(retention.evaluate(r).rows[0].scheduleId,token);
 const d={nodes:[{id:'__proto__',kind:'rule'},{id:formula,kind:'resource'}],edges:[{fromId:'__proto__',toId:formula}],changedIds:[formula]};assert.deepEqual(dependency.evaluate(d).rows[0].shortestPaths[0].path,['__proto__',formula]);
 const w=roll();Object.assign(w.stages[0],{id:'__proto__',policy:'constructor',owner:token,testRef:formula});assert.equal(rollout.evaluate(w).rows[0].stageId,'__proto__');
});
test('base order derived lexical order no normalization and complete rows survive above page size',()=>{
 const x={required:Array.from({length:130},(_,i)=>({id:`R${i}`,audience:'A',label:'L'})),knownLabels:['L'],publications:[]};
 // Pairs must be distinct even though audience IDs can contain whitespace.
 x.required.forEach((r,i)=>r.audience=` A${i}`);
 const result=publication.evaluate(x);assert.equal(result.rows.length,130);assert.equal(result.rows[129].requirementId,'R129');
 const p=pub();p.publications[0].labels=['L2'];p.publications[0].audiences=['finance'];assert.equal(publication.evaluate(p).rows[0].status,'not-declared-published');
 const r=ret();r.schedules[0].trigger='Contract-ended';assert.equal(retention.evaluate(r).rows[0].durationStatus,'incomparable-trigger');
});
test('complete named rollout with arbitrary input ordering is locally complete without granting safety',()=>{
 const x=roll();const base={...x.stages[0],rollbackRef:'r'};
 x.stages=[{...base,id:'E',sequence:9,stage:'enforcement'},{...base,id:'P',sequence:4,stage:'pilot'},base];
 const r=rollout.evaluate(x);assert.equal(r.summary.locallyComplete,3);assert.equal(r.summary.prerequisiteBlocked,0);assert.deepEqual(r.details.missingNamedStages,[]);
 assert.equal(Object.hasOwn(r.summary,'safe'),false);assert.deepEqual(r.rows.map(r=>r.stageId),['E','P','S1']);
});
test('cores are deterministic and do not mutate frozen caller worksheets',()=>{
 const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
 for(const mod of [publication,retention,dependency,rollout]){const input=freeze(copy(mod.definition.example));const before=JSON.stringify(input);assert.deepEqual(mod.evaluate(input),mod.evaluate(input));assert.equal(JSON.stringify(input),before);for(const value of Object.values(mod.evaluate(input).summary))assert.ok(value===null||['string','number','boolean'].includes(typeof value));}
});
test('JSON packets and CSV unit exports retain secondary graph and reference evidence',async()=>{
 const {makePacket,toCSV}=await import('../public/tools/purview-shared/common.mjs');
 for(const mod of [publication,retention,dependency,rollout]){
  const input=copy(mod.definition.example),result=mod.evaluate(input),packet=makePacket(mod.definition,input,result);
  assert.deepEqual(packet.result,result);assert.deepEqual(packet.input,input);const csv=toCSV(packet);assert.ok(csv.includes('/result/details/'));assert.ok(csv.includes('/result/rows/0/'));
 }
});


test('retention inclusive bounds single-sided comparisons and absent schedules remain explicit',()=>{
 for(const days of [365,730]){const x=ret();x.schedules[0].days=days;assert.equal(retention.evaluate(x).rows[0].durationStatus,'within-entered-bounds');}
 const x=ret();x.schedules[0].days=731;let r=retention.evaluate(x).rows[0];assert.equal(r.aboveMaximum,true);assert.equal(r.daysAboveMaximum,1);
 x.requirements[0].minimumDays=null;x.schedules[0].days=0;assert.equal(retention.evaluate(x).rows[0].durationStatus,'within-entered-bounds');
 x.schedules=[];r=retention.evaluate(x).rows[0];assert.equal(r.durationStatus,'missing-schedule');assert.equal(r.scheduleId,null);
});
test('publication only disabled or excluded mappings do not qualify',()=>{
 for(const state of ['disabled','enabled','unknown']){const x=pub();x.publications[0].labels=['L2'];x.publications[0].state=state;x.publications[0].excludeAudiences=['Finance'];const r=publication.evaluate(x).rows[0];assert.equal(r.status,'not-declared-published');assert.deepEqual(r.excludedPublicationIds,['PUB1']);}
 const x=pub();x.publications[0].labels=['L2'];x.publications[0].state='disabled';assert.equal(publication.evaluate(x).rows[0].status,'not-declared-published');
});
test('dependency exhaustive three-node graphs agree with independent reachability and SCC oracle',()=>{
 const ids=['R','A','B'],nodes=ids.map((id,i)=>({id,kind:i?'resource':'rule'}));
 for(let mask=0;mask<512;mask++){
  const edges=[];for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(mask&(1<<(i*3+j)))edges.push({fromId:ids[i],toId:ids[j]});
  const reachable=start=>{const found=new Set([start]),q=[start];for(let i=0;i<q.length;i++)for(const e of edges.filter(e=>e.fromId===q[i]))if(!found.has(e.toId)){found.add(e.toId);q.push(e.toId);}return found;};
  const reach=new Map(ids.map(id=>[id,reachable(id)])),seen=new Set(),components=[];
  for(const id of ids)if(!seen.has(id)){const c=ids.filter(other=>reach.get(id).has(other)&&reach.get(other).has(id)).sort();c.forEach(id=>seen.add(id));if(c.length>1||edges.some(e=>e.fromId===id&&e.toId===id))components.push(c);}
  components.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const result=dependency.evaluate({nodes,edges,changedIds:['B']});
  assert.deepEqual(result.details.cycleComponents,components,`SCC mask ${mask}`);
  assert.deepEqual(result.details.unreachableFromSuppliedRules,ids.filter(id=>!reach.get('R').has(id)).sort(),`reach mask ${mask}`);
  assert.deepEqual(result.rows[0].affectedSuppliedRuleIds,reach.get('R').has('B')?['R']:[],`impact mask ${mask}`);
  for(const {path} of result.rows[0].shortestPaths){assert.equal(path[0],'R');assert.equal(path.at(-1),'B');for(let i=1;i<path.length;i++)assert.ok(edges.some(e=>e.fromId===path[i-1]&&e.toId===path[i]));}
 }
});

test("publication rejects Unicode C1 controls as nonprintable tokens", () => {
for(const char of ['\u0080','\u0085','\u009f']){const x=pub();x.required[0].id=char;assert.throws(()=>publication.evaluate(x),/control/i);}
});

test("retention rejects Unicode C1 controls as nonprintable tokens", () => {
for(const char of ['\u0080','\u0085','\u009f']){const x=ret();x.requirements[0].id=char;assert.throws(()=>retention.evaluate(x),/control/i);}
});

test("dependency rejects Unicode C1 controls as nonprintable tokens", () => {
for(const char of ['\u0080','\u0085','\u009f']){const x=dep();x.nodes[0].id=char;assert.throws(()=>dependency.evaluate(x),/control/i);}
});

test("rollout rejects Unicode C1 controls as nonprintable tokens", () => {
for(const char of ['\u0080','\u0085','\u009f']){const x=roll();x.stages[0].id=char;assert.throws(()=>rollout.evaluate(x),/control/i);}
});
