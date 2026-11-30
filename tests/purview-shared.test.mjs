import test from 'node:test';
import assert from 'node:assert/strict';
const moduleUrl = '../public/tools/purview-shared/common.mjs';
test('exports retain nested evidence, null, empty containers and protect formulas',async()=>{
 const {makePacket,toCSV}=await import(moduleUrl);
 const definition={slug:'test',limitations:['local only']};
 const input={id:'=cmd',list:[]}; const result={summary:{unknown:null},rows:[{id:'=cmd',nested:{a:['x,y','"quote"']}}],details:{empty:{}}};
 const packet=makePacket(definition,input,result);
 assert.deepEqual(packet.input,input);assert.deepEqual(packet.result,result);assert.equal(packet.schemaVersion,1);
 const csv=toCSV(packet);assert.ok(csv.startsWith('recordType,path,value'));assert.ok(csv.includes('rows'));assert.ok(csv.includes("'=cmd"));assert.ok(csv.includes('[]'));assert.ok(csv.includes('{}'));assert.ok(csv.includes('null'));assert.ok(csv.includes('valueType'));assert.ok(csv.includes('"array"'));assert.ok(csv.includes('"object"'));assert.ok(csv.includes('""quote""'));
});
test('validate enforces declared shape before calculation', async()=>{
 const {validate}=await import(moduleUrl);
 const schema={type:'object',required:['items'],additionalProperties:false,properties:{items:{type:'array',maxItems:1,items:{type:'integer',minimum:0,maximum:4}}}};
 assert.doesNotThrow(()=>validate({items:[2]},schema));
 for(const value of [{},{items:[2],extra:1},{items:[2,3]},{items:[true]},{items:[5]},{items:[-1]}])assert.throws(()=>validate(value,schema));
 });
test('strict JSON rejects ambiguity and global bound violations',async()=>{
 const {parseStrict,validate}=await import(moduleUrl);
 assert.deepEqual(parseStrict('{"ok":[1,null,true]}'),{ok:[1,null,true]});
 for(const text of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"x":"\\u007f"}','{"x":"\\n"}','{"x":9007199254740992}', '['.repeat(13)+'0'+']'.repeat(13),' '.repeat(1048577),'{} trailing'])assert.throws(()=>parseStrict(text),text.slice(0,60));
 for(const value of [{x:'a\u0085'}, {x:'a\u009f'}, {x:'a\n'}, {x:Infinity}, {x:9007199254740992}])assert.throws(()=>validate(value,{}));
 const date={type:'string',format:'date'};
 for(const value of ['2023-02-29','2000-02-30','1999-12-31','2100-01-01'])assert.throws(()=>validate(value,date));
 assert.doesNotThrow(()=>validate('2000-02-29',date));
 assert.throws(()=>validate('no',{anyOf:[{type:'null'},{type:'integer'}]}));
 assert.throws(()=>validate('abc',{type:'string',minLength:4}));
 assert.throws(()=>validate('abc',{type:'string',maxLength:2}));
 assert.throws(()=>validate('abc',{pattern:'^x'}));
 assert.throws(()=>validate('abc',{enum:['def']}));
});
