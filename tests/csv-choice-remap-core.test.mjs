import test from 'node:test';
import assert from 'node:assert/strict';
const core = await import('../public/tools/csv-choice-remap/core.mjs').catch(()=>({}));
test('CSV parser preserves exact quoted data, BOM, multiline and CRLF',()=>{
 assert.equal(typeof core.parseCSV,'function','parser must exist');
 assert.deepEqual(core.parseCSV('\ufeffName,State\r\n"A, B","a""b"\r\n"line\nnext", \r\n'),{headers:['Name','State'],rows:[['A, B','a"b'],['line\nnext',' ']]});
});test('CSV fails closed on bounds, invalid structure and controls',()=>{
 for(const s of ['', 'A', 'A\n', 'A,A\nx,y', 'A, \nx,y','A,B\nx', 'A\nx,y','A\n"x"z','A\nx"z','A\n"x','A\nx\u0000','A\nx\u000b','A\n'+ 'x'.repeat(2001),'A\n'+Array(2001).fill('x').join('\n'),Array(51).fill('h').map((v,i)=>v+i).join(',')+'\n'+Array(51).fill('x').join(','),'A\n'+'x'.repeat(1048577)]) assert.throws(()=>core.parseCSV(s),s.slice(0,20));
 assert.deepEqual(core.parseCSV('A\n""').rows,[['']]);
 assert.equal(core.parseCSV('A\n'+Array(2000).fill('x').join('\n')).rows.length,2000);
 assert.equal(core.parseCSV('A\n"\t\r\nx"').rows[0][0],'\t\r\nx');
});
test('exact decisions cover blanks, occurrences and simultaneous remap with disclosed merges',()=>{
 assert.equal(typeof core.values,'function','value decisions must exist');
 const d=core.parseCSV('Name,State\na,A\nb,B\nc,\nd, \ne,A\nf,__proto__');
 const values=core.values(d,1);
 assert.deepEqual(values.map(x=>[x.source,x.count,x.rows]),[['A',2,[2,6]],['B',1,[3]],['',1,[4]],[' ',1,[5]],['__proto__',1,[7]]]);
 assert.throws(()=>core.remap(d,1,[]),/decision/);
 const decisions=values.map(x=>({source:x.source,action:'keep',target:x.source}));
 decisions[0]={source:'A',action:'map',target:'B'};
 decisions[1]={source:'B',action:'map',target:'C'};
 decisions[3]={source:' ',action:'blank',target:''};
 const r=core.remap(d,1,decisions);
 assert.deepEqual(r.rows,[['a','B'],['b','C'],['c',''],['d',''],['e','B'],['f','__proto__']]);
 assert.equal(r.changed,4);
 assert.deepEqual(r.merges,[{target:'',sources:['',' ']}]);
 assert.throws(()=>core.remap(d,1,decisions.concat(decisions[0])),/decision/);
 assert.throws(()=>core.values(d,2),/column/);
 assert.throws(()=>core.values(core.parseCSV('A\n'+Array.from({length:101},(_,i)=>i).join('\n')),0),/100/);
 for(const x of [{source:'A',action:'keep',target:'B'},{source:'A',action:'blank',target:'x'},{source:'A',action:'map',target:''},{source:'A',action:'map',target:'x'.repeat(2001)}])assert.throws(()=>core.remap(d,1,[x,...decisions.slice(1)]));
});
test('complete protected audit and lossless strict resumable JSON require merge acknowledgement',()=>{
 assert.equal(typeof core.exportJSON,'function','handoff exports must exist');
 const source='Label,State\n" =1+1",A\n"\t@evil",B\n"<img onerror=x>",""';
 const d=core.parseCSV(source), decisions=core.values(d,1).map(x=>({source:x.source,action:'blank',target:''}));
 assert.throws(()=>core.exportJSON(source,1,decisions,false),/acknowledge/i);
 const json=core.exportJSON(source,1,decisions,true), packet=JSON.parse(json);
 assert.equal(packet.sourceCSV,source);assert.equal(packet.schema,1);assert.equal(packet.tool,'csv-choice-remap');
 assert.equal(packet.results.rows.length,3);
 assert.deepEqual(core.resumeJSON(json),packet);
 const audit=core.auditCSV(source,1,decisions,true);
 assert.match(audit,/"' =1\+1"/);assert.match(audit,/"'\t@evil"/);assert.match(audit,/<img onerror=x>/);
 assert.equal(core.parseCSV(audit).rows.length,3);
 assert.equal(core.parseCSV(audit).rows[2][2],'');
 for(const mutate of [p=>{p.token='secret';},p=>{p.schema=2;},p=>{p.version='other';},p=>{p.results.rows[0][0]='forged';},p=>{p.sourceCSV='X\nx';},p=>{p.mergeAcknowledged=false;},p=>{p.decisions[0].extra='secret';},p=>{p.results.extra='secret';},p=>{p.column=0;}]){const p=JSON.parse(json);mutate(p);assert.throws(()=>core.resumeJSON(JSON.stringify(p)));}
 assert.throws(()=>core.resumeJSON('{"__proto__":{"token":"secret"}}'));
 assert.throws(()=>core.resumeJSON('['));
});
test('C1 controls are rejected in source and targets; export growth fails closed',()=>{
 for(const c of ['\u0080','\u0085','\u009f'])assert.throws(()=>core.parseCSV('A\nx'+c),/controls/);
 const short=core.parseCSV('A\nx');assert.throws(()=>core.remap(short,0,[{source:'x',action:'map',target:'\u0085=1'}]),/controls/);
 const source='Label,State\n'+Array(2000).fill('x'.repeat(480)+',A').join('\n');
 const decisions=[{source:'A',action:'map',target:'界'.repeat(2000)}];
 assert.throws(()=>core.exportJSON(source,1,decisions,false),/12 MiB/);
 assert.throws(()=>core.auditCSV(source,1,decisions,false),/12 MiB/);
 assert.throws(()=>core.resumeJSON('x'.repeat(12582913)),/12 MiB/);
});
