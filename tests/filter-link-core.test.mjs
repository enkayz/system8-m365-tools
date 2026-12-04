import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/tools/sharepoint-filter-link-pack/core.mjs';
const base='https://example.sharepoint.com/sites/Operations/Lists/Tasks/AllItems.aspx';
test('accept one clean commercial list view and optional exact view GUID',()=>{
 assert.equal(typeof core.validateBaseURL,'function');
 assert.equal(core.validateBaseURL(base),base);
 assert.equal(core.validateBaseURL(base+'?viewid=%7B12345678-1234-1234-1234-123456789abc%7D'),base+'?viewid=%7B12345678-1234-1234-1234-123456789abc%7D');
});
test('deny unsafe or unsupported view URLs without repair',()=>{
 for(const value of [' '+base,base+' ',base+'#x',base+'#',base+'?FilterField1=Title',base+'?viewid=x',base+'?viewid=12345678-1234-1234-1234-123456789abc&viewid=12345678-1234-1234-1234-123456789abc',base+'?Source=https://evil.example',base.replace('https:','http:'),base.replace('example.','a.example.'),base.replace('example.','user@example.'),base.replace('.com/','.com:444/'),base.replace('/Lists/Tasks/','/_layouts/15/'),base.replace('/Lists/Tasks/','/SitePages/'),base.replace('/Lists/Tasks/','/Lists/%2e%2e/'),base.replace('/Lists/Tasks/','/Lists/Tasks%2fSecret/'),base.replace('/Lists/Tasks/','/Lists/%255c/'),base.replace('/Lists/Tasks/','/Lists/Tasks\\/'),base.replace('AllItems.aspx','redirect.aspx'),base+'?x=1',base+'?VIEWID=12345678-1234-1234-1234-123456789abc']) assert.throws(()=>core.validateBaseURL(value),undefined,value);
});

const input = () => ({schema:core.SCHEMA,version:1,toolVersion:'1.0.0',baseURL:base,presets:[{name:'Open work',conditions:[{field:'Title',type:'text',value:'Café & + % ? # 日本語'},{field:'Complete',type:'boolean',value:'0'}]}]});
test('review creates literal encoded AND equality pairs anew',()=>{
 assert.equal(typeof core.reviewPack,'function');
 const result=core.reviewPack(input()); const u=new URL(result.results[0].url);
 assert.equal(u.searchParams.get('FilterField1'),'Title');
 assert.equal(u.searchParams.get('FilterValue1'),'Café & + % ? # 日本語');
 assert.equal(u.searchParams.get('FilterValue2'),'0');
 assert.equal(u.searchParams.get('useFiltersInViewXml'),'1');
 assert.equal(result.pack.presets[0].name,'Open work');
});
test('strict pack rejects unsupported/secret/invalid fields, duplicates and missing data',()=>{
 const mutations=[p=>p.token='secret',p=>p.version=2,p=>p.toolVersion='2',p=>p.presets=[],p=>p.presets=Array(21).fill(p.presets[0]),p=>p.presets.push({...p.presets[0],name:'OPEN WORK'}),p=>p.presets[0].name=' ',p=>p.presets[0].conditions=[],p=>p.presets[0].conditions=Array(11).fill(p.presets[0].conditions[0]),p=>p.presets[0].conditions.push({field:'title',type:'text',value:'x'}),p=>p.presets[0].conditions[0].field=' Title',p=>p.presets[0].conditions[0].field='a-b',p=>p.presets[0].conditions[0].field='x'.repeat(129),p=>p.presets[0].conditions[0].type='person',p=>p.presets[0].conditions[0].value='',p=>p.presets[0].conditions[0].value='  ',p=>p.presets[0].conditions[0].value='a;#b',p=>p.presets[0].conditions[0].value='\ud800',p=>p.presets[0].conditions[0].value='a\nb',p=>p.presets[0].conditions[1].value='yes',p=>p.presets[0].url='https://evil.example',p=>p.presets[0].conditions[0].operator='OR',p=>p.presets[0].conditions[0].value=1];
 for(const mutate of mutations){const p=input();mutate(p);assert.throws(()=>core.reviewPack(p),undefined,mutate.toString());}
});
test('each overlong result is blocked without truncating or poisoning other presets',()=>{
 const p=input();p.presets.push({name:'Long',conditions:[{field:'Title',type:'text',value:'日'.repeat(500)}]});
 const r=core.reviewPack(p); assert.ok(r.results[0].url);assert.equal(r.results[1].url,null);assert.match(r.results[1].error,/2000/);
});

test('resume JSON roundtrips validated inputs only, recomputes links, rejects oversized and unknown fields',()=>{
 assert.equal(typeof core.exportJSON,'function');
 const p=input();const text=core.exportJSON(p);
 assert.deepEqual(core.importJSON(text),p);
 assert.deepEqual(core.reviewPack(core.importJSON(text)),core.reviewPack(p));
 assert.throws(()=>core.importJSON(' '.repeat(1048577)));
 assert.throws(()=>core.importJSON('{bad}'));
 const raw=JSON.parse(text);raw.results=[{url:'https://evil.example'}];assert.throws(()=>core.importJSON(JSON.stringify(raw)));
});
test('complete TXT and typed protected CSV include metadata, every condition, exact links and blocked reasons',()=>{
 assert.equal(typeof core.exportTXT,'function');assert.equal(typeof core.exportCSV,'function');
 const p=input();p.presets[0].name='=SUM(1,1)';p.presets[0].conditions[0].value='  +formula,"quoted"';
 p.presets.push({name:'Too long',conditions:[{field:'Title',type:'text',value:'日'.repeat(500)}]});
 const txt=core.exportTXT(p),csv=core.exportCSV(p);
 for(const v of [core.SCHEMA,'1.0.0',base,'Too long','2000','Title','Complete','  +formula,"quoted"']) assert.ok(txt.includes(v),v);
 assert.match(csv,/"recordType"/);assert.match(csv,/"'\=SUM\(1,1\)"/);assert.match(csv,/"'  \+formula,""quoted"""/);
 assert.ok(csv.includes(core.reviewPack(p).results[0].url)); assert.match(csv,/2000/);
});

test('deny terminal control characters in field identifiers and encoded view identifiers',()=>{
 const p=input();p.presets[0].conditions[0].field='Title\n';assert.throws(()=>core.reviewPack(p));
 assert.throws(()=>core.validateBaseURL(base+'?viewid=12345678-1234-1234-1234-123456789abc%0A'));
});
test('maximum supported presets and unique condition counts are complete and independent',()=>{
 const p=input();p.presets=Array.from({length:20},(_,i)=>({name:`Preset ${i}`,conditions:Array.from({length:10},(_,j)=>({field:`Field_${j}`,type:'text',value:`Value ${i}-${j}`}))}));
 const r=core.reviewPack(p);assert.equal(r.results.length,20);for(const result of r.results){assert.equal(result.conditions.length,10);assert.ok(result.url);assert.equal(new URL(result.url).searchParams.get('FilterField10'),'Field_9');}
});
