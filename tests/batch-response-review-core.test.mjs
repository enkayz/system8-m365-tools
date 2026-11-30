import test from 'node:test';
import assert from 'node:assert/strict';
const core = await import('../public/tools/batch-response-review/core.mjs').catch(()=>({}));
const req=(id,extra={})=>({id,method:'GET',url:'/me',...extra});
const review=(requests,responses)=>core.reviewBatch(JSON.stringify({requests}),JSON.stringify({responses}));
test('correlates unordered responses without changing original IDs or request order',()=>{
 assert.equal(typeof core.reviewBatch,'function','reviewBatch is implemented');
 const out=review([req('First'),req('SECOND'),req('Missing')],[{id:'second',status:202},{id:'FIRST',status:200}]);
 assert.deepEqual(out.rows.map(r=>[r.id,r.status,r.outcome]),[['First',200,'HTTP 2xx'],['SECOND',202,'Pending'],['Missing',null,'Unavailable']]);
 assert.equal(out.requestCount,3);assert.equal(out.responseCount,2);
});
test('rejects malformed envelopes without echoing input secrets',()=>{
 for(const text of ['{"SECRET":','null','[]','{}','{"error":{"message":"SECRET"},"responses":[]}']){
  assert.throws(()=>core.reviewBatch(JSON.stringify({requests:[req('a')]}),text),e=>/response/i.test(e.message)&&!e.message.includes('SECRET'));
 }
 for(const requests of [[],null,{},Array.from({length:21},(_,i)=>req(String(i)))]) assert.throws(()=>review(requests,[]),/request/i);
 assert.throws(()=>review([req('a')],Array.from({length:21},()=>({id:'a',status:200}))),/response/i);
});
test('enforces exact bounded IDs, uppercase methods and relative Graph resources',()=>{
 for(const id of [' a','a ','','a/b','x'.repeat(65),5,null]) assert.throws(()=>review([req(id)],[]),/ID/);
 for(const method of ['get','TRACE','CONNECT','GET ',null]) assert.throws(()=>review([req('a',{method})],[]),/method/);
 for(const url of ['', 'https://graph.microsoft.com/me','//host/me','me\\\\x','/me#fragment','/me\u0001','?query','/',' x','x '.repeat(1100)]) assert.throws(()=>review([req('a',{url})],[]),/URL/);
 for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(review([req('a',{method,url:'v1.0/me?$select=id'})],[]).rows[0].path,'v1.0/me');
 assert.equal(review([req('x'.repeat(64))],[]).requestCount,1);
});
test('rejects duplicate or unknown response IDs and invalid statuses',()=>{
 assert.throws(()=>review([req('a'),req('A')],[]),/duplicate/i);
 for(const responses of [[{id:'A',status:200},{id:'a',status:201}],[{id:'other',status:200}],[{id:' a',status:200}]]) assert.throws(()=>review([req('a')],responses),/ID/);
 for(const status of [0,199,600,200.5,'200',null]) assert.throws(()=>review([req('a')],[{id:'a',status}]),/status/);
 assert.equal(review([req('a')],[{id:'A',status:599}]).rows[0].status,599);
});
test('limits UTF-8 bytes, accepts BOM and does not treat missing evidence as zero',()=>{
 assert.throws(()=>core.reviewBatch('é'.repeat(524289),'{}'),/1 MiB/);
 assert.throws(()=>core.reviewBatch(JSON.stringify({requests:[req('a')]}),'x'.repeat(1048577)),/1 MiB/);
 assert.throws(()=>core.reviewBatch(42,'{}'),/request/i);
 assert.equal(core.reviewBatch('\ufeff'+JSON.stringify({requests:[req('a')]}),'{"responses":[]}').rows[0].status,null);
});
test('rejects unknown, self, duplicate, malformed or cyclic declared dependencies',()=>{
 for(const dependsOn of [null,{},'a',[null],['unknown'],['a'],['b','B']]) assert.throws(()=>review([req('a',{dependsOn}),req('b')],[]),/depend/i);
 assert.throws(()=>review([req('a',{dependsOn:['b']}),req('b',{dependsOn:['c']}),req('c',{dependsOn:['A']})],[]),/cycle/i);
});
test('traverses declared ancestry in request order, preserves observed status and flags unresolved ancestors',()=>{
 const requests=[req('Root'),req('branch',{dependsOn:['ROOT']}),req('Leaf',{dependsOn:['branch','root']})];
 for(const status of [null,202,403,429,424,500]){
  const rows=review(requests,[...(status===null?[]:[{id:'root',status}]),{id:'branch',status:204},{id:'leaf',status:200}]).rows;
  assert.deepEqual(rows[2].dependsOn,['branch','Root']);
  assert.deepEqual(rows[2].ancestors.map(a=>[a.id,a.status,a.direct]),[['Root',status,true],['branch',204,true]]);
  assert.equal(rows[2].status,200);assert.equal(rows[2].outcome,'HTTP 2xx');assert.ok(rows[2].concerns.includes('2xx with unresolved ancestry'));
  assert.equal(rows[2].ancestors[0].needsReview,true);
 }
 const rows=review(requests,[{id:'root',status:200},{id:'branch',status:204},{id:'leaf',status:200}]).rows;
 assert.deepEqual(rows[2].concerns,[]);assert.equal(rows[1].ancestors[0].direct,true);
 const chain=review([req('c',{dependsOn:['b']}),req('b',{dependsOn:['a']}),req('a')],[{id:'a',status:401}]).rows;
 assert.deepEqual(chain[0].ancestors.map(a=>[a.id,a.direct]),[['b',true],['a',false]]);
});
test('states are evidence, with recovery guidance and write replay warnings at every status',()=>{
 const labels=new Map([[202,'Pending'],[401,'Sign-in / permission recovery'],[403,'Denied'],[429,'Throttled'],[424,'Failed dependency'],[302,'HTTP failure / redirect'],[500,'HTTP failure / redirect']]);
 for(const [status,label] of labels) {const r=review([req('a')],[{id:'a',status}]).rows[0];assert.equal(r.outcome,label);assert.ok(r.guidance.length>10);}
 for(const method of ['POST','PUT','PATCH','DELETE']) for(const status of [null,200,202,403,429]){
  const r=review([req('a',{method})],status===null?[]:[{id:'a',status}]).rows[0];assert.ok(r.concerns.includes('Write method: status alone never approves replay'));
 }
});
test('normalizes only unambiguous numeric Retry-After evidence, never invents missing seconds',()=>{
 for(const value of ['0','120',0,30]){
  const r=review([req('a')],[{id:'a',status:429,headers:{'rEtRy-AfTeR':value,Authorization:'SECRET'}}]).rows[0];
  assert.deepEqual(r.retryAfter,{kind:'seconds',seconds:String(value)});assert.ok(!JSON.stringify(r).includes('SECRET'));
 }
 for(const headers of [{'Retry-After':'Mon, 30 Nov 2026 00:00:00 GMT'},{'Retry-After':'-1'},{'Retry-After':'1.5'},{'Retry-After':null},{'Retry-After':' 3 '},{'Retry-After':'3','retry-after':'3'},['SECRET'],'SECRET']){
  const evidence=review([req('a')],[{id:'a',status:429,headers}]).rows[0].retryAfter;assert.deepEqual(evidence,{kind:'original-client-review'});
 }
 assert.deepEqual(review([req('a')],[{id:'a',status:429}]).rows[0].retryAfter,{kind:'absent'});
 assert.deepEqual(review([req('a')],[]).rows[0].retryAfter,{kind:'absent'});
});
test('retains continuation presence only, never body or completeness claims',()=>{
 for(const body of [undefined,null,{}, {'@odata.nextLink':''}]) assert.equal(review([req('a')],[{id:'a',status:200,body}]).rows[0].continuationPresent,false);
 const out=review([req('a')],[{id:'a',status:200,body:{'@odata.nextLink':'https://SECRET',value:[{secret:'SECRET'}]}}]);
 assert.equal(out.rows[0].continuationPresent,true);assert.ok(!JSON.stringify(out).includes('SECRET'));assert.match(out.limitations,/not.*complete/i);
});
test('exports every normalized row with quoted formula-protected CSV including ancestry',()=>{
 const out=review([req('-a',{url:'=FORMULA(\"x\")?SECRET',dependsOn:['B']}),req('B')],[{id:'-A',status:200}]);
 assert.equal(typeof core.toCSV,'function');const csv=core.toCSV(out);
 assert.match(csv,/"'-a"/);assert.match(csv,/"'=FORMULA\(""x""\)"/);assert.match(csv,/Unavailable/);assert.match(csv,/2xx with unresolved ancestry/);assert.ok(!csv.includes('SECRET'));
 assert.equal(csv.split('\r\n').length,4);assert.match(csv,/ancestors/);
});
test('fatal UTF-8 file decoding enforces limits before and after decode',()=>{
 assert.equal(typeof core.decodeFileBytes,'function');
 assert.throws(()=>core.decodeFileBytes(new Uint8Array([255])),/UTF-8/);
 assert.throws(()=>core.decodeFileBytes(new Uint8Array(1048577)),/1 MiB/);
 assert.equal(core.decodeFileBytes(new TextEncoder().encode('\ufeff{}')),'{}');
 assert.equal(core.decodeFileBytes(new TextEncoder().encode('é')),'é');
});
test('accepts Graph-style query spaces while rejecting resource double slashes and C1 controls',()=>{
 assert.equal(review([req('a',{url:"users?$filter=city eq null&$count=true"})],[]).rows[0].path,'users');
 for(const url of ['/users//memberOf','/me\u0085','/me?x=\u009f'])assert.throws(()=>review([req('a',{url})],[]),/URL/);
});
test('maximum batch and deep ancestry evidence stay complete with selected-only fields',()=>{
 const requests=Array.from({length:20},(_,i)=>req(`R${i}`,{url:'/me?SECRET',dependsOn:i?[`R${i-1}`]:[],secret:'SECRET'}));
 const responses=requests.map((r,i)=>({id:r.id.toLowerCase(),status:i===0?403:200,body:{secret:'SECRET'},headers:{'x-secret':'SECRET'}})).reverse();
 const out=review(requests,responses);assert.equal(out.rows.length,20);assert.equal(out.rows[19].ancestors.length,19);assert.equal(out.rows[19].ancestors[0].status,403);assert.ok(!JSON.stringify(out).includes('SECRET'));
 const base=JSON.stringify({requests:[req('a')]});assert.equal(core.reviewBatch(base+' '.repeat(1048576-Buffer.byteLength(base)),'{"responses":[]}').rows.length,1);
 assert.throws(()=>core.reviewBatch(base+' '.repeat(1048577-Buffer.byteLength(base)),'{"responses":[]}'),/1 MiB/);
});
test('keeps only selected evidence; path excludes query and arbitrary secret fields',()=>{
 const out=review([req('a',{url:'/users/internal?$filter=SECRET',body:{secret:'SECRET'},headers:{Authorization:'SECRET'}})],[{id:'a',status:204,secret:'SECRET',body:{secret:'SECRET'}}]);
 assert.equal(out.rows[0].path,'/users/internal');assert.ok(!JSON.stringify(out).includes('SECRET'));
});
