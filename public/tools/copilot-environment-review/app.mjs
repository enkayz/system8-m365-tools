import {parseSettings,validateSettings,MAX_BYTES} from '../copilot-config-shared/native-validation.mjs';
import {reviewEnvironments,parseReview,exampleReview} from './core.mjs';
const multi=true;
const $=id=>document.getElementById(id);
const empty=()=>({EnvironmentVariables:[],ConnectionReferences:[]});
const blankEnvironment=()=>({name:'',target:'',settings:empty()});
const initial=()=>multi?{schemaVersion:1,solution:'',release:'',environments:[blankEnvironment(),blankEnvironment()],intentions:[]}:empty();
let state=initial(),revision=0,reviewed=null,sequence=0;
function node(tag,text,parent){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(parent)parent.append(e);return e;}
function button(parent,text,action,fn){const e=node('button',text,parent);e.type='button';if(action)e.dataset.action=action;e.addEventListener('click',fn);return e;}
function field(parent,label,value,fn,placeholder='',key=''){const wrap=node('div',undefined,parent);const id='field-'+(++sequence);const l=node('label',label,wrap);l.htmlFor=id;const input=node('input',undefined,wrap);input.type='text';input.id=id;input.value=value;input.placeholder=placeholder;if(key)input.dataset.field=key;input.addEventListener('input',()=>{invalidate();fn(input.value);});return input;}
function invalidate(message='Inputs changed. Review again before downloading.'){revision++;reviewed=null;$('results').hidden=true;$('summary').replaceChildren();$('matrix').replaceChildren();$('output').textContent='';$('native-downloads').replaceChildren();$('download-json').disabled=true;$('download-matrix').disabled=true;$('status').textContent=message;$('error').textContent='';}
function error(messages){$('error').textContent=messages.join('\n');$('error').focus();}
function rowCount(){return multi?state.environments.reduce((n,e)=>n+e.settings.EnvironmentVariables.length+e.settings.ConnectionReferences.length,0):state.EnvironmentVariables.length+state.ConnectionReferences.length;}
function settingsEditor(parent,settings){
 for(const [kind,title,keys] of [['EnvironmentVariables','Environment variables',['SchemaName','Value']],['ConnectionReferences','Connection references',['LogicalName','ConnectionId','ConnectorId']]]){
  node('h3',title,parent);
  node('p',kind==='EnvironmentVariables'?'Use the exact schema name (for example demo_Stage); Value is non-secret text. A blank Value stays unset.':'Use exact logical names and target connection IDs. Completed IDs may be 32 characters without hyphens. ConnectorId example: /providers/Microsoft.PowerApps/apis/shared_github. Blank IDs remain unset.',parent).className='help';
  settings[kind].forEach((r,i)=>{const row=node('div',undefined,parent);row.className='row';for(const k of keys)field(row,k,r[k],v=>r[k]=v,k==='ConnectorId'?'/providers/Microsoft.PowerApps/apis/shared_github':k==='SchemaName'?'demo_Stage':k==='LogicalName'?'demo_GitHub':k==='Value'?'Test':'Target connection identifier',k);button(row,'Remove '+(kind==='EnvironmentVariables'?'variable':'connection')+' '+(i+1),'remove-row',()=>{invalidate();settings[kind].splice(i,1);render();});});
  const add=button(parent,'Add '+(kind==='EnvironmentVariables'?'variable':'connection'),kind==='EnvironmentVariables'?'add-variable':'add-connection',()=>{if(rowCount()>=200)return;invalidate();settings[kind].push(Object.fromEntries(keys.map(k=>[k,''])));render();});add.disabled=rowCount()>=200;
 }
}
async function readFile(file,token,apply){if(!file)return;if(file.size>MAX_BYTES){if(token===revision)error(['File exceeds 1 MiB. Choose a smaller JSON file.']);return;}try{const text=await file.text();if(token!==revision)return;apply(text);}catch{if(token===revision)error(['File could not be read. Choose it again or paste JSON.']);}}
function applyNative(text,environment){const r=parseSettings(text);if(!r.ok){error(r.errors);return;}invalidate('Native settings imported. Confirm non-secret values and review.');$('ack').checked=false;if(environment)environment.settings=r.value;else state=r.value;render();}
function render(){
 const editor=$('editor');editor.replaceChildren();sequence=0;
 if(!multi){settingsEditor(editor,state);return;}
 const identity=node('div',undefined,editor);identity.className='identity';field(identity,'Solution unique name',state.solution,v=>state.solution=v,'DemoAgent','solution');field(identity,'Same tested release / artifact version',state.release,v=>state.release=v,'1.0.0.0','release');
 node('p','Declare the same tested solution artifact for every target. These are operator declarations, not discovered environment inventory or verified connection ownership.',editor).className='help';
 state.environments.forEach((env,i)=>{
  const box=node('fieldset',undefined,editor);box.className='environment';node('legend','Target environment '+(i+1),box);
  const identity=node('div',undefined,box);identity.className='identity';field(identity,'Environment name',env.name,v=>env.name=v,'Production','name');field(identity,'Exact environment ID or HTTPS organization origin',env.target,v=>env.target=v,'11111111-1111-1111-1111-111111111111','target');
  const remove=button(box,'Remove environment','remove-environment',()=>{invalidate();state.environments.splice(i,1);render();});remove.disabled=state.environments.length<=2;
  const details=node('details',undefined,box);node('summary','Import native settings for this environment',details);const pid='native-paste-'+i;const label=node('label','Paste native settings JSON',details);label.htmlFor=pid;const paste=node('textarea',undefined,details);paste.id=pid;paste.dataset.nativePaste=String(i);paste.addEventListener('input',()=>invalidate());button(details,'Import these native settings','import-native',()=>{invalidate();applyNative(paste.value,env);});const flabel=node('label','Or choose native settings file',details);flabel.htmlFor='native-file-'+i;const file=node('input',undefined,details);file.id=flabel.htmlFor;file.type='file';file.accept='.json,application/json';file.addEventListener('change',()=>{invalidate('Reading local file…');const token=revision;readFile(file.files[0],token,text=>applyNative(text,env));});
  settingsEditor(box,env.settings);
 });
 const add=button(editor,'Add target environment','add-environment',()=>{invalidate();state.environments.push(blankEnvironment());render();});add.disabled=state.environments.length>=10;
 node('h3','Intentional configuration differences',editor);node('p','A reason documents intent, not approval or connector compatibility. Unset values remain unset even with a reason. Differences without a reason are flagged for review.',editor).className='help';
 state.intentions.forEach((intent,i)=>{const row=node('div',undefined,editor);row.className='row';const wrap=node('div',undefined,row);const label=node('label','Setting kind',wrap);label.htmlFor='kind-'+i;const select=node('select',undefined,wrap);select.id=label.htmlFor;for(const k of ['EnvironmentVariables','ConnectionReferences']){const o=node('option',k,select);o.value=k;}select.value=intent.kind;select.addEventListener('change',()=>{invalidate();intent.kind=select.value;});field(row,'Exact schema / logical name',intent.identifier,v=>intent.identifier=v,'demo_Stage','identifier');field(row,'Reason for intended difference',intent.reason,v=>intent.reason=v,'Stage-specific service endpoint','reason');button(row,'Remove reason','remove-reason',()=>{invalidate();state.intentions.splice(i,1);render();});});
 const addReason=button(editor,'Add difference reason','add-reason',()=>{invalidate();state.intentions.push({kind:'EnvironmentVariables',identifier:'',reason:''});render();});addReason.disabled=state.intentions.length>=200;
}
function importText(text){const r=multi?parseReview(text):parseSettings(text);if(!r.ok){error(r.errors);return;}invalidate('JSON imported. Confirm non-secret values and review.');state=r.value;$('ack').checked=false;render();}
$('import-help').textContent=multi?'Import a version 1 configuration draft or a previously exported System8 review bundle. Import native Microsoft settings separately inside each target environment.':'Native keys only: EnvironmentVariables[{SchemaName, Value}] and ConnectionReferences[{LogicalName, ConnectionId, ConnectorId}]. No wrapper, type or secret metadata. At most 200 total rows.';
$('download-json').textContent=multi?'Download review bundle JSON':'Download native settings JSON';$('download-matrix').hidden=!multi;
$('paste').addEventListener('input',()=>invalidate());$('ack').addEventListener('change',()=>invalidate());
$('import-paste').addEventListener('click',()=>{invalidate();importText($('paste').value);});
$('file').addEventListener('change',()=>{invalidate('Reading local JSON…');const token=revision;readFile($('file').files[0],token,importText);});
$('example').addEventListener('click',()=>{invalidate('Synthetic example loaded. Replace example identifiers before use.');state=multi?exampleReview():exampleSettings();$('paste').value='';$('file').value='';$('ack').checked=false;render();});
$('clear').addEventListener('click',()=>{invalidate('Cleared this tab. Previous downloads and source files are unchanged.');state=initial();$('paste').value='';$('file').value='';$('ack').checked=false;render();});
$('review').addEventListener('click',()=>{
 invalidate();const r=multi?reviewEnvironments(state,$('ack').checked):reviewSettings(state,$('ack').checked);if(!r.ok){error(r.errors);return;}reviewed={revision,result:r};$('results').hidden=false;$('download-json').disabled=false;$('download-matrix').disabled=!multi;
 if(!multi){$('summary').textContent=r.draft?'Draft — '+r.unset.length+' unset field(s). Not deployment-ready.':'All supplied fields are set. Compatibility and connection access are unverified.';for(const item of r.unset)node('p',item,$('summary'));$('output').textContent=r.json;}
 else{
  $('summary').textContent=`${state.solution} · ${state.release} · ${state.environments.length} declared targets. Unset and unexplained differences need operator review. Different connectors require compatibility checks; reasons do not verify them.`;
  const wrap=node('div',undefined,$('matrix'));wrap.className='matrix-wrap';wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','Environment configuration matrix');const table=node('table',undefined,wrap);const tr=node('tr',undefined,node('thead',undefined,table));for(const title of ['Setting','Review state',...state.environments.map(e=>e.name),'Reason'])node('th',title,tr).scope='col';const body=node('tbody',undefined,table);
  for(const row of r.matrix){const tr=node('tr',undefined,body);node('th',row.kind+' / '+row.identifier,tr).scope='row';node('td',row.status+(row.different?' · differs':''),tr);for(const v of row.values)node('td',v.value?Object.entries(v.value).filter(([k])=>!['SchemaName','LogicalName'].includes(k)).map(([k,v])=>k+': '+(v||'[unset]')).join('\n'):'[missing row]',tr);node('td',row.reason||'No reason recorded',tr);}
  r.nativeFiles.forEach((f,i)=>{const b=button($('native-downloads'),'Download '+f.environment+' native settings',null,()=>save(f.name,f.json));b.dataset.native=String(i);});
 }
 $('status').textContent='Review generated locally; no tenant verification or deployment performed.';$('results-heading').focus();
});
function save(name,text){if(!reviewed||reviewed.revision!==revision)return;const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('download-json').addEventListener('click',()=>{if(reviewed)save(multi?'environment-review.json':'deployment-settings.json',multi?reviewed.result.bundle:reviewed.result.json);});
$('download-matrix').addEventListener('click',()=>{if(reviewed&&multi)save('environment-matrix.json',reviewed.result.matrixJson);});
render();
