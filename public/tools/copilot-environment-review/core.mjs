import {validateSettings,exportSettings,exactObject,boundedText,strictParse} from '../copilot-config-shared/native-validation.mjs';
export function reviewEnvironments(value,acknowledged) {
 try {
  validateReview(value);
  const matrix=[]; const all=new Map();
  value.environments.forEach(e=>{const r=validateSettings(e.settings);if(!r.ok)throw new Error(r.errors.join('; '));for(const kind of ['EnvironmentVariables','ConnectionReferences'])for(const row of e.settings[kind]){const identifier=row.SchemaName||row.LogicalName;const key=kind+':'+identifier;if(!all.has(key))all.set(key,{kind,identifier});}});
  for(const row of all.values()){
   const values=value.environments.map(e=>{const r=e.settings[row.kind].find(x=>(x.SchemaName||x.LogicalName)===row.identifier);return {environment:e.name,value:r||null};});
   const unset=values.some(x=>!x.value||Object.entries(x.value).some(([k,v])=>!['SchemaName','LogicalName'].includes(k)&&v===''));
   const different=new Set(values.map(x=>JSON.stringify(x.value?Object.keys(x.value).sort().map(k=>[k,x.value[k]]):null))).size>1;
   const reason=value.intentions.find(x=>x.kind===row.kind&&x.identifier===row.identifier)?.reason||'';
   matrix.push({...row,values,status:unset?'unset':different?(reason?'intentional difference':'unexplained difference'):'same',different,reason});
  }
  if(acknowledged!==true)throw new Error('Confirm that every Value is non-secret.');
  const nativeFiles=value.environments.map((e,i)=>({name:`environment-${i+1}.settings.json`,environment:e.name,target:e.target,json:exportSettings(e.settings)}));
  const packet={schemaVersion:1,kind:'system8-environment-review',solution:value.solution,release:value.release,environments:structuredClone(value.environments),intentions:structuredClone(value.intentions),matrix,limitations:'Offline declarations only. No live inventory, connection ownership, compatibility, deployment or approval verification.'};
  return {ok:true,errors:[],matrix,nativeFiles,bundle:JSON.stringify(packet,null,2)+'\n',matrixJson:JSON.stringify({schemaVersion:1,solution:value.solution,release:value.release,matrix},null,2)+'\n'};
 }catch(e){return {ok:false,errors:[e.message]};}
}
function required(v,name,max=200){if(typeof v!=='string'||!v.trim()||v.length>max||v!==v.trim()||/[\u0000-\u001f]/.test(v))throw new Error(`${name}: required exact text, at most ${max} characters`);}
function denseArray(v,max,name){if(!Array.isArray(v)||v.length>max||Object.getPrototypeOf(v)!==Array.prototype||Reflect.ownKeys(v).length!==v.length+1||Array.from({length:v.length},(_,i)=>Object.getOwnPropertyDescriptor(v,String(i))).some(d=>!d||!('value' in d)))throw new Error(`${name}: expected dense plain array, at most ${max} entries`);}
export function validateReview(value){
 exactObject(value,['schemaVersion','solution','release','environments','intentions'],'Review');
 if(value.schemaVersion!==1)throw new Error('Review schemaVersion must be 1');
 required(value.solution,'Solution');required(value.release,'Release');
 denseArray(value.environments,10,'Environments');denseArray(value.intentions,200,'Intentions');
 if(!Array.isArray(value.environments)||value.environments.length<2||value.environments.length>10)throw new Error('Use 2–10 target environments');
 const names=new Set(),targets=new Set(),known=new Set();let count=0;
 for(const e of value.environments){exactObject(e,['name','target','settings'],'Environment');required(e.name,'Environment name',80);required(e.target,'Target');
 if(!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(e.target)&&!/^https:\/\/[A-Za-z0-9-]+\.(?:[A-Za-z0-9-]+\.)*[A-Za-z]{2,}\/?$/.test(e.target))throw new Error('Target must be an exact environment GUID or HTTPS organization origin');
 const targetKey=e.target.toLowerCase().replace(/\/$/,'');if(names.has(e.name)||targets.has(targetKey))throw new Error('Duplicate environment name or target');names.add(e.name);targets.add(targetKey);
 const r=validateSettings(e.settings);if(!r.ok)throw new Error(`${e.name}: ${r.errors.join('; ')}`);
 for(const kind of ['EnvironmentVariables','ConnectionReferences'])for(const row of e.settings[kind]){count++;known.add(kind+':'+(row.SchemaName||row.LogicalName));}
 }
 if(count>200)throw new Error('At most 200 settings rows across all environments');
 if(!Array.isArray(value.intentions)||value.intentions.length>200)throw new Error('At most 200 intention records');
 const seen=new Set();for(const x of value.intentions){exactObject(x,['kind','identifier','reason'],'Intention');required(x.reason,'Difference reason',2000);const key=x.kind+':'+x.identifier;if(!known.has(key)||seen.has(key))throw new Error('Unknown or duplicate difference identifier');seen.add(key);}
 boundedText(JSON.stringify(value));return structuredClone(value);
}
export function parseReview(text){try{let value=strictParse(text);if(value?.kind==='system8-environment-review'){
 exactObject(value,['schemaVersion','kind','solution','release','environments','intentions','matrix','limitations'],'Review bundle');
 const draft={schemaVersion:value.schemaVersion,solution:value.solution,release:value.release,environments:value.environments,intentions:value.intentions};const r=reviewEnvironments(draft,true);if(!r.ok)throw new Error(r.errors.join('; '));const expected=JSON.parse(r.bundle);if(JSON.stringify(expected.matrix)!==JSON.stringify(value.matrix)||expected.limitations!==value.limitations)throw new Error('Review bundle derived matrix or limitations changed. Import an editable draft instead.');value=draft;
 }value=validateReview(value);return {ok:true,value};}catch(e){return {ok:false,errors:[e.message]};}}
export const exampleReview=()=>({schemaVersion:1,solution:'DemoAgent',release:'1.0.0.0',environments:['Test','Production'].map((name,i)=>({name,target:`${i+1}1111111-1111-1111-1111-111111111111`,settings:{EnvironmentVariables:[{SchemaName:'demo_Stage',Value:name}],ConnectionReferences:[{LogicalName:'demo_GitHub',ConnectionId:'',ConnectorId:'/providers/Microsoft.PowerApps/apis/shared_github'}]}})),intentions:[{kind:'EnvironmentVariables',identifier:'demo_Stage',reason:'Stage-specific environment label'}]});
