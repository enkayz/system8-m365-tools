export const MAX_BYTES=1048576;
export const MAX_ROWS=200;
const id=/^[A-Za-z_][A-Za-z0-9_]*$/;
export function exactObject(v,keys,path='Object') {
 if(!v || typeof v!=='object' || Array.isArray(v) || ![Object.prototype,null].includes(Object.getPrototypeOf(v))) throw new Error(`${path}: expected plain object`);
 const actual=Reflect.ownKeys(v);
 if(actual.length!==keys.length || actual.some(k=>!keys.includes(k))) throw new Error(`${path}: use only required fields ${keys.join(', ')}; secret/type metadata is not supported`);
 for(const k of actual) if(!Object.getOwnPropertyDescriptor(v,k)?.enumerable || !('value' in Object.getOwnPropertyDescriptor(v,k))) throw new Error(`${path}: data fields required`);
}
export function boundedText(text) {
 if(typeof text!=='string' || new TextEncoder().encode(text).length>MAX_BYTES) throw new Error('Input must be at most 1 MiB UTF-8');
}
export function strictParse(text) {
 boundedText(text);
 // Tokenise first, then reject duplicate object keys before JSON.parse can discard them.
 const tokens=text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/g)||[];
 let i=0;
 function walk(depth=0){
  if(depth>20) throw new Error('JSON nesting limit exceeded');
  const t=tokens[i++];
  if(t==='{') {const seen=new Set(); if(tokens[i]==='}') {i++;return;}
   while(i<tokens.length){const k=JSON.parse(tokens[i++]); if(typeof k!=='string'||seen.has(k)||['__proto__','constructor','prototype'].includes(k))throw new Error('Duplicate or unsafe JSON key');seen.add(k);if(tokens[i++]!==':')throw new Error('Malformed JSON');walk(depth+1);const end=tokens[i++];if(end==='}')return;if(end!==',')throw new Error('Malformed JSON');}throw new Error('Malformed JSON');
  }
  if(t==='['){if(tokens[i]===']'){i++;return;}while(i<tokens.length){walk(depth+1);const end=tokens[i++];if(end===']')return;if(end!==',')throw new Error('Malformed JSON');}throw new Error('Malformed JSON');}
  if(t===undefined || /^[}\]:,]$/.test(t))throw new Error('Malformed JSON');JSON.parse(t);
 }
 walk();if(i!==tokens.length)throw new Error('Malformed JSON');return JSON.parse(text);
}
export function validateSettings(value) {
 const errors=[],unset=[];
 try {
  exactObject(value,['EnvironmentVariables','ConnectionReferences'],'Settings');
  let count=0;
  for(const [group,keys,identity] of [['EnvironmentVariables',['SchemaName','Value'],'SchemaName'],['ConnectionReferences',['LogicalName','ConnectionId','ConnectorId'],'LogicalName']]){
   const rows=value[group];if(!Array.isArray(rows)||rows.length>MAX_ROWS||Object.getPrototypeOf(rows)!==Array.prototype||Reflect.ownKeys(rows).length!==rows.length+1||Array.from({length:rows.length},(_,i)=>Object.getOwnPropertyDescriptor(rows,String(i))).some(d=>!d||!('value' in d)))throw new Error(`${group}: expected dense plain array with no extra keys`);count+=rows.length;if(count>MAX_ROWS)throw new Error('At most 200 total settings rows');
   const seen=new Set();
   rows.forEach((r,i)=>{const path=`${group} row ${i+1}`;exactObject(r,keys,path);
    for(const k of keys)if(typeof r[k]!=='string')throw new Error(`${path}: ${k} must be a string`);
    if(!id.test(r[identity])||['__proto__','constructor','prototype'].includes(r[identity]))throw new Error(`${path}: invalid exact ${identity}; do not add spaces`);
    if(seen.has(r[identity]))throw new Error(`${path}: duplicate ${identity}`);seen.add(r[identity]);
    if(group==='ConnectionReferences'){
     if(r.ConnectionId!==''&&!/^[A-Za-z0-9][A-Za-z0-9_.\/-]*$/.test(r.ConnectionId))throw new Error(`${path}: invalid exact ConnectionId`);
     if(r.ConnectorId!==''&&!/^\/providers\/Microsoft\.PowerApps\/apis\/[A-Za-z0-9_-]+$/.test(r.ConnectorId))throw new Error(`${path}: expected exact /providers/Microsoft.PowerApps/apis/connector identifier`);
    }
    for(const k of keys.filter(k=>k!==identity))if(r[k]==='')unset.push(`${r[identity]}: ${k} unset`);
   });
  }
  boundedText(JSON.stringify(value));
 }catch(e){errors.push(e.message);}
 return {ok:errors.length===0,errors,unset,value:errors.length?null:structuredClone(value)};
}
export function parseSettings(text) {try{return validateSettings(strictParse(text));}catch(e){return {ok:false,errors:[e.message],unset:[],value:null};}}
export function exportSettings(value) {const r=validateSettings(value);if(!r.ok)throw new Error(r.errors.join('\n'));return JSON.stringify(r.value,null,2)+'\n';}
