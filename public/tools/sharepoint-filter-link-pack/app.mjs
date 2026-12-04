import {SCHEMA,VERSION,TOOL_VERSION,MAX_BYTES,reviewPack,importJSON,exportJSON,exportTXT,exportCSV} from './core.mjs';
const $ = id => document.getElementById(id);
const blankCondition = () => ({field:'',type:'text',value:''});
const blankPreset = () => ({name:'',conditions:[blankCondition()]});
let presets = [blankPreset()], reviewed = null, generation = 0;
function element(tag,text,attributes={}) {
 const node = document.createElement(tag);
 if (text !== null) node.textContent = text;
 for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
 return node;
}
function invalidate(message='Inputs changed. Review links again before copying or downloading.') {
 generation++; reviewed = null;
 $('results').hidden = true; $('result-list').replaceChildren();
 for (const kind of ['txt','json','csv']) $('download-'+kind).disabled = true;
 $('error').textContent = ''; $('copy-status').textContent = ''; $('edit-status').textContent = message;
}
function button(text,action,p,c) {
 const node = element('button',text,{type:'button','data-action':action,'data-p':p});
 if (c !== undefined) node.dataset.c = c;
 return node;
}
function control(label,key,p,c,value,type='text') {
 const wrap=element('div',null),id=`p${p}-${c ?? 'name'}-${key}`;
 wrap.append(element('label',label,{for:id}));
 const node=element(type === 'select' ? 'select' : 'input',null,{id,'data-key':key,'data-p':p});
 if (c !== undefined) node.dataset.c=c;
 if (type !== 'select') {node.type='text';node.autocomplete='off';node.spellcheck=false;}
 else {
  const options = key === 'type' ? [['text','Text / single choice'],['boolean','Yes/No']] : [['','Choose Yes or No'],['1','Yes (1)'],['0','No (0)']];
  for(const [v,text] of options)node.append(element('option',text,{value:v}));
 }
 node.value=value;wrap.append(node);return wrap;
}
function render() {
 $('presets').replaceChildren();
 presets.forEach((preset,p)=>{
  const fieldset=element('fieldset',null,{class:'preset'});
  fieldset.append(element('legend',`Preset ${p+1}`),control('Preset name','name',p,undefined,preset.name));
  preset.conditions.forEach((c,i)=>{
   const row=element('div',null,{class:'condition'});
   row.append(control('Internal field name','field',p,i,c.field),control('Column type','type',p,i,c.type,'select'),control('Equality value','value',p,i,c.value,c.type === 'boolean' ? 'select' : 'text'));
   const remove=button('Remove condition','remove-condition',p,i);remove.disabled=preset.conditions.length===1;row.append(remove);fieldset.append(row);
  });
  const actions=element('div',null,{class:'actions'}),add=button('Add condition','add-condition',p),remove=button('Remove preset','remove-preset',p);
  add.disabled=preset.conditions.length===10;remove.disabled=presets.length===1;
  actions.append(add,remove);fieldset.append(actions);$('presets').append(fieldset);
 });
 $('add-preset').disabled=presets.length===20;
}
function currentPack() {return {schema:SCHEMA,version:VERSION,toolVersion:TOOL_VERSION,baseURL:$('base-url').value,presets};}
$('presets').addEventListener('input',event=>{
 const node=event.target;if (!node.dataset.key) return;
 invalidate();const {key,p,c}=node.dataset;
 if(key==='name')presets[p].name=node.value;
 else {
  presets[p].conditions[c][key]=node.value;
  if(key==='type'){presets[p].conditions[c].value='';render();document.getElementById(`p${p}-${c}-value`).focus();}
 }
});
$('base-url').addEventListener('input',()=>invalidate());
$('presets').addEventListener('click',event=>{
 const node=event.target.closest('button[data-action]');if(!node)return;
 const p=Number(node.dataset.p),c=Number(node.dataset.c);invalidate();
 if(node.dataset.action==='add-condition' && presets[p].conditions.length<10){presets[p].conditions.push(blankCondition());render();document.getElementById(`p${p}-${presets[p].conditions.length-1}-field`).focus();}
 else if(node.dataset.action==='remove-condition' && presets[p].conditions.length>1){presets[p].conditions.splice(c,1);render();document.getElementById(`p${p}-${Math.min(c,presets[p].conditions.length-1)}-field`).focus();}
 else if(node.dataset.action==='remove-preset' && presets.length>1){presets.splice(p,1);render();document.getElementById(`p${Math.min(p,presets.length-1)}-name-name`).focus();}
});
$('add-preset').addEventListener('click',()=>{if(presets.length>=20)return;invalidate();presets.push(blankPreset());render();document.getElementById(`p${presets.length-1}-name-name`).focus();});
$('review').addEventListener('click',()=>{
 invalidate('Reviewing links.');
 try {
  reviewed=reviewPack(currentPack());
  for(const [i,result] of reviewed.results.entries()){
   const section=element('section',null,{class:'result'});section.append(element('h3',result.name));
   const list=element('ul',null);for(const c of result.conditions)list.append(element('li',`${c.field} (${c.type === 'boolean' ? 'Yes/No' : 'Text / single choice'}) equals ${c.value}`));section.append(list);
   if(result.url){section.append(element('label','Complete filtered link',{for:`link-${i}`}));const output=element('textarea',null,{id:`link-${i}`,class:'link-output',readonly:'',rows:'4',spellcheck:'false'});output.value=result.url;section.append(output);const copy=element('button','Copy link',{type:'button'});const copyGeneration=generation;copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(result.url);if(copyGeneration===generation)$('copy-status').textContent='Link copied. Check it in the target view before distributing.';}catch{if(copyGeneration!==generation)return;output.focus();output.select();$('copy-status').textContent='Clipboard unavailable. The complete link is selected; press Ctrl+C or Command+C to copy manually.';}});section.append(copy);}
   else section.append(element('p',result.error,{class:'error'}));
   $('result-list').append(section);
  }
  $('results').hidden=false;for(const kind of ['txt','json','csv'])$('download-'+kind).disabled=false;
  $('edit-status').textContent='Review ready. Test each link in its target view before distributing.';$('results-heading').focus();
 }catch(error){$('error').textContent=error.message;$('edit-status').textContent='Review blocked. Correct the inputs and review again.';}
});
$('clear').addEventListener('click',()=>{invalidate('Local data cleared. Original files and previous downloads are not deleted.');presets=[blankPreset()];$('base-url').value='';render();$('base-url').focus();});
render();

$('example').addEventListener('click',()=>{
 invalidate('Loaded synthetic example; replace the tenant, view and internal names before use.');
 $('base-url').value='https://example.sharepoint.com/sites/Operations/Lists/Tasks/AllItems.aspx';
 presets=[{name:'Synthetic — open work',conditions:[{field:'Status',type:'text',value:'In progress'},{field:'Complete',type:'boolean',value:'0'}]},{name:'Synthetic — ready',conditions:[{field:'Status',type:'text',value:'Ready'}]}];
 render();$('base-url').focus();
});
$('import-file').addEventListener('change',async()=>{
 const file=$('import-file').files[0];
 invalidate('Reading local JSON; editing or clearing cancels this import.');
 const ticket=generation;$('import-file').value='';
 if(!file){$('edit-status').textContent='No file selected. Review the current inputs again.';return;}
 try{
  if(file.size>MAX_BYTES)throw new Error('JSON must be at most 1 MiB UTF-8.');
  const text=await file.text();
  if(ticket!==generation)return;
  const pack=importJSON(text);
  if(ticket!==generation)return;
  $('base-url').value=pack.baseURL;presets=pack.presets;render();
  $('edit-status').textContent='Imported inputs. Review links again before copying or downloading.';
  $('base-url').focus();
 }catch(error){if(ticket===generation){$('error').textContent=error.message;$('edit-status').textContent='Import blocked. Current form preserved; choose a valid resume pack or review it again.';}}
});
for(const [kind,format,mime] of [['txt',exportTXT,'text/plain'],['json',exportJSON,'application/json'],['csv',exportCSV,'text/csv']]){
 $('download-'+kind).addEventListener('click',()=>{
  if(!reviewed)return;
  const blob=new Blob([format(reviewed.pack)],{type:mime+';charset=utf-8'}),url=URL.createObjectURL(blob),anchor=element('a',null,{href:url,download:'sharepoint-filter-link-pack.'+kind});
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
}
