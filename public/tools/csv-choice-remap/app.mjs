import {parseCSV,values,remap,exportJSON,auditCSV,resumeJSON,LIMITS} from './core.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const showValue=s=>JSON.stringify(s);
let sourceCSV='',data=null,decisions=[],result=null,page=0,epoch=0;
const example='Item,Status\nAlpha,Open\nBeta,open\nGamma,\nDelta, \nEpsilon,Open';
function downloads(enabled=false){$('download-json').disabled=!enabled;$('download-csv').disabled=!enabled;}
function invalidateReview(){result=null;page=0;$('results').hidden=true;$('review-rows').replaceChildren();$('page-status').textContent='';$('prev').disabled=true;$('next').disabled=true;$('merge-section').hidden=true;$('summary').textContent='';$('merges').replaceChildren();$('merge-ack').checked=false;downloads();}
function invalidateSource(){epoch++;$('source').removeAttribute('aria-busy');data=null;decisions=[];invalidateReview();$('column').replaceChildren();$('mapping-rows').replaceChildren();$('mapping').hidden=true;$('remaining').textContent='';$('review').disabled=true;$('error').textContent='';$('source').removeAttribute('aria-invalid');$('read').disabled=!$('source').value.length;}
function error(message){$('error').textContent=message;}
function updateDecisions(){invalidateReview();const n=decisions.filter(d=>!d.action||(d.action==='map'&&!d.target)).length;$('remaining').textContent=`${n} unresolved of ${decisions.length} exact values`;$('review').disabled=Boolean(n)||!data;}
function drawMapping(saved){
 invalidateReview();$('mapping-rows').replaceChildren();
 const column=Number($('column').value);
 try{
 const distinct=values(data,column);decisions=distinct.map(x=>saved?.find(d=>d.source===x.source)||{source:x.source,action:'',target:''});
 distinct.forEach((v,i)=>{
  const row=el('tr'),source=el('td'),count=el('td'),decisionCell=el('td'),targetCell=el('td');
  source.append(el('code',showValue(v.source)));count.append(el('strong',String(v.count)),el('span',`Records: ${v.rows.join(', ')}`));count.lastChild.className='records';
  const select=el('select');select.className='decision';select.setAttribute('aria-label',`Decision for ${showValue(v.source)}`);
  for(const [value,label] of [['','Choose decision'],['keep','Keep exact value'],['map','Map to target'],['blank','Set blank']]){const opt=el('option',label);opt.value=value;select.append(opt);}
  select.value=decisions[i].action;
  const target=el('textarea');target.className='target';target.rows=2;target.maxLength=2000;target.setAttribute('aria-label',`Target for ${showValue(v.source)}`);target.spellcheck=false;
  const sync=()=>{const d=decisions[i];target.disabled=d.action!=='map';target.value=d.target;};sync();
  select.addEventListener('change',()=>{const action=select.value;decisions[i]={source:v.source,action,target:action==='keep'?v.source:action==='map'?target.value:''};sync();updateDecisions();});
  target.addEventListener('input',()=>{decisions[i].target=target.value;updateDecisions();});
  decisionCell.append(select);targetCell.append(target);row.append(source,count,decisionCell,targetCell);$('mapping-rows').append(row);
 });$('error').textContent='';updateDecisions();
 }catch(e){decisions=[];$('remaining').textContent='';$('review').disabled=true;error(e.message);}
}
function loadColumns(savedColumn,savedDecisions){
 $('column').replaceChildren(el('option','Choose a column'));$('column').firstChild.value='';
 data.headers.forEach((h,i)=>{const opt=el('option',h);opt.value=String(i);$('column').append(opt);});$('mapping').hidden=false;
 if(savedColumn!==undefined){$('column').value=String(savedColumn);drawMapping(savedDecisions);}
}
function renderRows(){
 $('review-rows').replaceChildren();const start=page*50,end=Math.min(start+50,data.rows.length),column=Number($('column').value);
 for(let i=start;i<end;i++){const row=el('tr');for(const text of [String(i+2),showValue(data.rows[i][column]),showValue(result.rows[i][column]),data.rows[i][column]===result.rows[i][column]?'Unchanged':'Changed'])row.append(el('td',text));$('review-rows').append(row);}
 $('page-status').textContent=`Records ${start+1}–${end} of ${data.rows.length} · 50 per page`;$('prev').disabled=page===0;$('next').disabled=end===data.rows.length;
}
function save(text,name,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('source').addEventListener('input',()=>{invalidateSource();sourceCSV=$('source').value;$('source-status').textContent=$('source').value?'Pasted CSV · read columns to continue.':'No CSV supplied.';});
$('example').addEventListener('click',()=>{invalidateSource();sourceCSV=example;$('source').value=example;$('read').disabled=false;$('csv-file').value='';$('resume-file').value='';$('source-status').textContent='Synthetic example loaded · not tenant data.';});
$('read').addEventListener('click',()=>{invalidateSource();try{data=parseCSV(sourceCSV);loadColumns();$('source-status').textContent=`${data.rows.length} data records · ${data.headers.length} columns`;$('mapping-heading').focus();}catch(e){$('source').setAttribute('aria-invalid','true');error(e.message);}});
$('column').addEventListener('change',()=>{if($('column').value===''){decisions=[];$('mapping-rows').replaceChildren();updateDecisions();$('review').disabled=true;}else drawMapping();});
function reviewDownloads(){downloads(Boolean(result)&&(!result.merges.length||$('merge-ack').checked));}
$('merge-ack').addEventListener('change',reviewDownloads);
$('review').addEventListener('click',()=>{try{result=remap(data,Number($('column').value),decisions);page=0;$('merge-ack').checked=false;$('merges').replaceChildren();for(const merge of result.merges)$('merges').append(el('li',`${merge.sources.map(showValue).join(' + ')} → ${showValue(merge.target)}`));$('merge-section').hidden=!result.merges.length;$('summary').textContent=`${data.rows.length} records · ${result.changed} changed · ${data.rows.length-result.changed} unchanged · ${result.merges.length} merge ${result.merges.length===1?'group':'groups'}`;$('results').hidden=false;renderRows();reviewDownloads();$('results-heading').focus();}catch(e){invalidateReview();error(e.message);}});
$('prev').addEventListener('click',()=>{page--;renderRows();});$('next').addEventListener('click',()=>{page++;renderRows();});
$('back').addEventListener('click',()=>{invalidateReview();$('mapping-heading').focus();});
for(const [id,fn,name,type] of [['download-json',exportJSON,'csv-choice-remap-handoff.json','application/json'],['download-csv',auditCSV,'csv-choice-remap-protected-audit.csv','text/csv;charset=utf-8']])$(id).addEventListener('click',()=>{if(!result)return;try{save(fn(sourceCSV,Number($('column').value),decisions,$('merge-ack').checked),name,type);}catch(e){downloads();error(e.message);}});
$('clear').addEventListener('click',()=>{invalidateSource();sourceCSV='';$('source').value='';$('csv-file').value='';$('resume-file').value='';$('read').disabled=true;$('source-status').textContent='No CSV supplied.';$('source').focus();});
async function importFile(input,resume){
 const file=input.files[0];if(!file)return;
 invalidateSource();const token=epoch;$('read').disabled=true;$('source').setAttribute('aria-busy','true');$('source-status').textContent='Reading local file…';
 const fail=message=>{if(token!==epoch)return;$('source').removeAttribute('aria-busy');$('read').disabled=!$('source').value.length;$('source-status').textContent='Import not loaded. Previous CSV text is preserved; correct the file, paste a replacement or read the previous text again.';error(message);};
 const extension=resume?'.json':'.csv',limit=resume?LIMITS.output:LIMITS.input;
 if(!file.name.toLowerCase().endsWith(extension)){fail(`Choose a ${extension} file.`);return;}
 if(!file.size||file.size>limit){fail(`Choose a nonempty ${extension} file up to ${resume?'12':'1'} MiB.`);return;}
 let buffer;try{buffer=await file.arrayBuffer();}catch{fail('Could not read the file. Choose it again or paste CSV text.');return;}
 if(token!==epoch)return;
 let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer);}catch{fail('The file is not valid UTF-8. Export it as UTF-8 and try again.');return;}
 try{
  const packet=resume?resumeJSON(text):null;
  const source=resume?packet.sourceCSV:text,parsed=parseCSV(source);
  if(token!==epoch)return;
  $('source').removeAttribute('aria-busy');sourceCSV=source;$('source').value=source;data=parsed;$('read').disabled=false;
  $('source-status').textContent=resume?'Saved handoff revalidated · review the restored decisions before downloading.':'CSV file loaded · read columns to continue.';
  if(resume){loadColumns(packet.column,packet.decisions);$('mapping-heading').focus();}
 }catch(e){fail(e.message);}
}
$('csv-file').addEventListener('change',()=>importFile($('csv-file'),false));
$('resume-file').addEventListener('change',()=>importFile($('resume-file'),true));
