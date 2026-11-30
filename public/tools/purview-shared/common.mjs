export function makePacket(definition,input,result){return {tool:definition.slug,toolVersion:'1.0.0',schemaVersion:1,limits:{bytes:1048576,depth:12,pageSize:100},limitations:definition.limitations,input:structuredClone(input),result:structuredClone(result)};}
export function toCSV(packet){
 const rows=[['recordType','path','value','valueType','csvProtected']];
 const escapePath=s=>s.replaceAll('~','~0').replaceAll('/','~1');
 function walk(value,path,recordType){
  const type=value===null?'null':Array.isArray(value)?'array':typeof value;
  const cell=type==='array'?'[]':type==='object'?'{}':type==='string'?value:JSON.stringify(value);
  const protectedCell=/^[=+\-@\t\r\n]/.test(cell);
  const parts=path.split('/');const section=parts[1]==='result'?(parts[2]||'result'):(parts[1]||recordType);
  rows.push([section,path,protectedCell?"'"+cell:cell,type,String(protectedCell)]);
  if(type==='array'||type==='object')for(const [k,v] of Object.entries(value))walk(v,`${path}/${escapePath(k)}`,recordType);
 }
 walk(packet,'','packet');
 // Every container and leaf is typed; JSON Pointer escaping and the explicit
 // protection flag make the evidence view reversible without type guessing.
 return rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n').replace('"recordType","path","value","valueType","csvProtected"','recordType,path,value,valueType,csvProtected');
}
function fail(path, message) { throw new Error(`${path}: ${message}`); }
function match(value, schema, path) {
 if(schema.anyOf && !schema.anyOf.some(s=>{try{match(value,s,path);return true;}catch{return false;}}))fail(path,'does not match an allowed shape');
 const type=value===null?'null':Array.isArray(value)?'array':typeof value;
 if(schema.type && !(schema.type===type || schema.type==='integer'&&Number.isSafeInteger(value)))fail(path,`expected ${schema.type}`);
 if(schema.enum && !schema.enum.some(v=>JSON.stringify(v)===JSON.stringify(value)))fail(path,'not an allowed value');
 if(type==='object'){
  for(const key of schema.required||[])if(!Object.hasOwn(value,key))fail(path,`missing ${key}`);
  for(const key of Object.keys(value)) { if(schema.additionalProperties===false&&!Object.hasOwn(schema.properties||{},key))fail(path,'unknown field'); if(Object.hasOwn(schema.properties||{},key))match(value[key],schema.properties[key],`${path}.${key}`); }
 }
 if(type==='array'){if(schema.maxItems!==undefined&&value.length>schema.maxItems)fail(path,`maximum ${schema.maxItems} items`);value.forEach((v,i)=>match(v,schema.items||{},`${path}[${i}]`));}
 if(type==='string'){
  const length=Array.from(value).length;
  if(schema.minLength!==undefined&&length<schema.minLength || schema.maxLength!==undefined&&length>schema.maxLength)fail(path,'string length outside bounds');
  if(schema.pattern&&!new RegExp(schema.pattern,'u').test(value))fail(path,'invalid format');
  if(schema.format==='date'){
   if(!/^20\d{2}-\d{2}-\d{2}$/.test(value))fail(path,'expected Gregorian date 2000..2099');
   const d=new Date(value+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)fail(path,'invalid Gregorian date');
  }
 }
 if(type==='number'&&(schema.minimum!==undefined&&value<schema.minimum||schema.maximum!==undefined&&value>schema.maximum))fail(path,'number outside bounds');
}
const controls=/[\u0000-\u001f\u007f-\u009f]/u;
function checkGlobal(value,depth=0,seen=new Set()) {
 if(depth>12)fail('$','maximum depth 12');
 if(typeof value==='string'&&controls.test(value))fail('$','control character');
 if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value)))fail('$','unsafe number');
 if(value!==null&&typeof value==='object'){
  if(seen.has(value))fail('$','cyclic value');seen.add(value);
  for(const [k,v] of Object.entries(value)){if(controls.test(k))fail('$','control character in key');checkGlobal(v,depth+1,seen);}seen.delete(value);
 } else if(!['string','number','boolean'].includes(typeof value)&&value!==null)fail('$','not JSON data');
}
export function validate(input,schema){checkGlobal(input);if(new TextEncoder().encode(JSON.stringify(input)).length>1048576)fail('$','maximum 1 MiB');match(input,schema,'$');return input;}
export function parseStrict(text){
 if(typeof text!=='string')fail('$','expected JSON text');
 if(new TextEncoder().encode(text).length>1048576)fail('$','maximum 1 MiB');
 let i=0;
 const space=()=>{while(/[ \t\r\n]/.test(text[i]||'!'))i++;};
 function string(){const start=i++;while(i<text.length){const c=text[i++];if(c==='"'){const s=JSON.parse(text.slice(start,i));if(controls.test(s))fail('$','control character');return s;}if(c==='\\')i++;}fail('$','unterminated string');}
 function value(depth){space();if(depth>12)fail('$','maximum depth 12');
  if(text[i]==='"')return string();
  if(text[i]==='{'||text[i]==='['){const object=text[i++]==='{',end=object?'}':']',out=object?{}:[],keys=new Set();space();if(text[i]===end){i++;return out;}
   while(i<text.length){space();let key;if(object){if(text[i]!=='"')fail('$','expected object key');key=string();if(keys.has(key))fail('$','duplicate object key');keys.add(key);space();if(text[i++]!==':')fail('$','expected colon');}
    const v=value(depth+1);if(object)Object.defineProperty(out,key,{value:v,writable:true,enumerable:true,configurable:true});else out.push(v);
    space();const c=text[i++];if(c===end)return out;if(c!==',')fail('$','expected comma');
   }fail('$','unterminated collection');
  }
  const m=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));if(!m)fail('$','invalid JSON token');i+=m[0].length;return JSON.parse(m[0]);
 }
 const result=value(0);space();if(i!==text.length)fail('$','unexpected trailing data');checkGlobal(result);return result;
}
