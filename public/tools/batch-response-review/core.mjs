export const MAX_BYTES = 1048576;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=message=>{throw new Error(message);};
function envelope(text,side,key,min) {
 if(typeof text!=='string') fail(`Supply ${side} JSON text.`);
 if(new TextEncoder().encode(text).length>MAX_BYTES) fail(`${side} input exceeds 1 MiB UTF-8. Use one smaller batch.`);
 let value;try{value=JSON.parse(text.replace(/^\ufeff/,''));}catch{fail(`Invalid ${side} JSON. Check syntax and try again.`);}
 if(!object(value)||Object.hasOwn(value,'error')||!Array.isArray(value[key])||value[key].length<min||value[key].length>20) fail(`Supply a ${side} object with ${min}–20 ${key}; top-level errors are not batch evidence.`);
 return value[key];
}
function idKey(id) {
 if(typeof id!=='string'||!/^[A-Za-z0-9._-]{1,64}$/.test(id)) fail('Invalid ID. Use 1–64 ASCII letters, digits, dot, underscore or hyphen; do not trim IDs.');
 return id.toLowerCase();
}
function normalizeRequest(r) {
 if(!object(r)) fail('Each request must be an object with an ID, method and URL.');
 const key=idKey(r.id);
 if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(r.method)) fail('Invalid request method. Use an exact supported uppercase method.');
 if(typeof r.url!=='string'||r.url.length>2048||!r.url||/[\\#\u0000-\u001f\u007f-\u009f]/.test(r.url)||r.url.includes('//')||/^[a-z][a-z0-9+.-]*:/i.test(r.url)||!r.url.split('?')[0].replace(/^\//,'')||/\s/.test(r.url.split('?')[0])) fail('Invalid request URL. Use a relative Graph resource, at most 2048 characters, without scheme, double slash, backslash, fragment, controls or resource-path whitespace.');
 return {key,id:r.id,method:r.method,path:r.url.split('?')[0],rawDependencies:Object.hasOwn(r,'dependsOn')?r.dependsOn:[]};
}
function outcome(status) {
 return status===null?'Unavailable':new Map([[202,'Pending'],[401,'Sign-in / permission recovery'],[403,'Denied'],[429,'Throttled'],[424,'Failed dependency']]).get(status)||(status<300?'HTTP 2xx':'HTTP failure / redirect');
}
function guidance(status) {
 if(status===null) return 'No matching response supplied. Obtain the missing evidence from the original client; do not infer success.';
 if(status===202) return 'Accepted / pending evidence, not completion. Review the original client operation state.';
 if(status===401) return 'Review sign-in and permission context in the original authorized client. This tool cannot recover access.';
 if(status===403) return 'Access denied. Review the original client permissions, consent, policy and resource access; no entitlement is inferred.';
 if(status===429) return 'Individually throttled. Review supplied Retry-After evidence and the original client before any retry.';
 if(status===424) return 'Failed dependency. Inspect declared ancestors and the original client evidence.';
 return status<300?'Observed HTTP 2xx only; not proof of business completion or complete data.':'HTTP failure or redirect. Review the original client evidence; this tool does not follow redirects or send requests.';
}
function retryEvidence(response) {
 if(!response||!Object.hasOwn(response,'headers')) return {kind:'absent'};
 if(!object(response.headers)) return {kind:'original-client-review'};
 const keys=Object.keys(response.headers).filter(k=>k.toLowerCase()==='retry-after');
 if(keys.length===0) return {kind:'absent'};
 if(keys.length!==1) return {kind:'original-client-review'};
 const value=response.headers[keys[0]];
 if((typeof value==='string'&&/^\d+$/.test(value)&&value.length<=64)||(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0)) return {kind:'seconds',seconds:String(value)};
 return {kind:'original-client-review'};
}
export function decodeFileBytes(bytes) {
 if(bytes.byteLength>MAX_BYTES) fail('File exceeds 1 MiB UTF-8. Choose a smaller batch file.');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('Invalid UTF-8 file. Save the JSON as UTF-8 and try again.');}
 if(new TextEncoder().encode(text).length>MAX_BYTES) fail('Decoded file exceeds 1 MiB UTF-8.');
 return text;
}
export function toCSV(review) {
 const fields=['id','method','path','status','outcome','guidance','dependsOn','ancestors','concerns','retryAfter','continuationPresent'];
 const cell=v=>{let text=typeof v==='object'?JSON.stringify(v):String(v??'');if(/^[\s]*[=+\-@\t\r\n]/.test(text)) text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 return [fields.map(cell).join(','),...review.rows.map(r=>fields.map(f=>cell(r[f])).join(','))].join('\r\n')+'\r\n';
}
export function reviewBatch(requestText,responseText) {
 const requests=envelope(requestText,'request','requests',1).map(normalizeRequest), responses=envelope(responseText,'response','responses',0);
 const known=new Map();for(const r of requests){if(known.has(r.key)) fail('Duplicate request ID (case-insensitive).');known.set(r.key,r);}
 const byId=new Map();for(const r of responses){if(!object(r)) fail('Each response must be an object with an ID and status.');const key=idKey(r.id);
  if(!known.has(key)) fail('Unknown response ID. Supply the matching request batch.');if(byId.has(key)) fail('Duplicate response ID (case-insensitive).');
  if(!Number.isInteger(r.status)||r.status<200||r.status>599) fail('Invalid response status. Use an integer from 200 to 599.');byId.set(key,r);
 }
 for(const r of requests){
  if(!Array.isArray(r.rawDependencies)||r.rawDependencies.length>20) fail('Invalid dependencies: dependsOn must be an array of at most 20 IDs.');
  r.dependencies=[];
  for(const id of r.rawDependencies){let key;try{key=idKey(id);}catch{fail('Invalid dependency ID. Use the documented ID subset.');}
   if(!known.has(key)) fail('Unknown dependency ID.');if(key===r.key) fail('Self dependency is not allowed.');if(r.dependencies.includes(key)) fail('Duplicate dependency ID (case-insensitive).');r.dependencies.push(key);
  }
 }
 const ancestors=new Map(),visiting=new Set();
 function visit(key){if(visiting.has(key)) fail('Dependency cycle detected. Supply acyclic declared evidence.');if(ancestors.has(key)) return ancestors.get(key);
  visiting.add(key);const all=new Set();for(const dep of known.get(key).dependencies){all.add(dep);for(const a of visit(dep)) all.add(a);}visiting.delete(key);ancestors.set(key,all);return all;
 }
 requests.forEach(r=>visit(r.key));
 const rows=requests.map(r=>{
  const status=byId.get(r.key)?.status??null;
  const lineage=requests.filter(a=>ancestors.get(r.key).has(a.key)).map(a=>{const status=byId.get(a.key)?.status??null;return {id:a.id,status,outcome:outcome(status),direct:r.dependencies.includes(a.key),needsReview:status===null||status===202||status>=300};});
  const concerns=[];if(status!==null&&status<300&&lineage.some(a=>a.needsReview)) concerns.push('2xx with unresolved ancestry');
  if(['POST','PUT','PATCH','DELETE'].includes(r.method)) concerns.push('Write method: status alone never approves replay');
  const response=byId.get(r.key);
  return {id:r.id,method:r.method,path:r.path,status,outcome:outcome(status),guidance:guidance(status),dependsOn:r.dependencies.map(d=>known.get(d).id),ancestors:lineage,concerns,retryAfter:retryEvidence(response),continuationPresent:object(response?.body)&&typeof response.body['@odata.nextLink']==='string'&&response.body['@odata.nextLink'].length>0};
 });
 return {tool:'Graph Batch Response Review',version:'1.0.0',requestCount:requests.length,responseCount:responses.length,limitations:'HTTP evidence only, not business completion or complete data. Declared ancestry is not an executable order, full Graph validation, entitlement or replay approval. Paths and IDs are internal metadata; query, body and arbitrary headers are discarded, not a full redaction guarantee.',rows};
}
