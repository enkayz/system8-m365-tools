import {reviewBatch,toCSV,decodeFileBytes,MAX_BYTES} from './core.mjs';
const $=id=>document.getElementById(id);
let result=null;
let epoch=0;
function stopRead(){epoch++;$('review').disabled=false;$('cancel-read').hidden=true;}
const urls=new Set();
function text(tag,value,className){const e=document.createElement(tag);e.textContent=value;if(className)e.className=className;return e;}
function invalidate(message='Input changed. Review again to refresh the evidence.'){
 stopRead();result=null;for(const u of urls)URL.revokeObjectURL(u);urls.clear();
 $('results').hidden=true;$('rows').replaceChildren();$('request-select').replaceChildren();$('request-details').replaceChildren();$('summary').textContent='';$('json').disabled=true;$('csv').disabled=true;$('error').hidden=true;$('status').textContent=message;
}
function statusText(r){return r.status===null?'Unavailable':`${r.status} · ${r.outcome}`;}
function evidenceClass(r){return r.status===null?'neutral':r.status===202?'pending':r.status>=300?'denied':'neutral';}
function inspect(){
 if(!result)return;const r=result.rows[Number($('request-select').value)];const target=$('request-details');target.replaceChildren();
 target.append(text('h3',`Request ${r.id}`),text('p',`${r.method} ${r.path}`),text('p',statusText(r),'evidence '+evidenceClass(r)),text('p',r.guidance));
 for(const concern of r.concerns)target.append(text('p',concern,'concern'));
 const retry=r.retryAfter;
 target.append(text('p',retry.kind==='seconds'?`Retry-After: ${retry.seconds} supplied seconds of wait evidence; not a countdown or deadline.`:retry.kind==='absent'?'Retry-After evidence absent; no wait is inferred.':'Retry-After needs original-client review (unsupported, malformed or ambiguous header).','help'));
 target.append(text('p',r.continuationPresent?'Continuation present in the supplied response; the link was discarded.':'No continuation marker retained. An omitted body or absent marker does not prove complete data.','help'));
 target.append(text('h3','Declared ancestors'));
 if(!r.ancestors.length)target.append(text('p','No declared ancestors. This does not rule out undeclared relationships.','help'));
 else{const list=document.createElement('ul');for(const a of r.ancestors)list.append(text('li',`${a.id} — ${a.direct?'direct':'transitive'} — ${statusText(a)}${a.needsReview?' — needs review':''}`,a.needsReview?'concern':''));target.append(list);}
}
function render(){
 const missing=result.rows.filter(r=>r.status===null).length,pending=result.rows.filter(r=>r.status===202).length;
 $('summary').textContent=`${result.requestCount} requests · ${result.responseCount} responses · ${missing} unavailable · ${pending} pending. All requests shown.`;
 for(const [index,r] of result.rows.entries()){
  const row=document.createElement('tr');row.append(text('td',r.id),text('td',`${r.method} ${r.path}`),text('td',statusText(r),'evidence '+evidenceClass(r)),text('td',r.concerns.join('; ')||'No additional declared-ancestry or write concern.','concern'));$('rows').append(row);
  const option=text('option',`${r.id} · ${statusText(r)}`);option.value=String(index);$('request-select').append(option);
 }
 inspect();$('results').hidden=false;$('json').disabled=false;$('csv').disabled=false;$('status').textContent='Review ready. Inspect a request or download all evidence.';$('results').focus();
}
$('review').addEventListener('click',()=>{
 invalidate('Reviewing supplied evidence…');
 try{result=reviewBatch($('requests').value,$('responses').value);render();}catch(e){$('error').textContent=e.message;$('error').hidden=false;$('status').textContent='Review blocked. Correct the input and try again; your text is preserved.';$('error').focus();}
});
for(const id of ['requests','responses'])$(id).addEventListener('input',()=>invalidate());
$('request-select').addEventListener('change',inspect);
$('clear').addEventListener('click',()=>{invalidate('Inputs and results cleared.');for(const id of ['requests','responses','request-file','response-file'])$(id).value='';$('requests').focus();});
function fileError(message){$('error').textContent=message;$('error').hidden=false;$('error').focus();$('status').textContent='File not loaded. Prior text is preserved; choose a UTF-8 JSON file or paste the input.';}
for(const [fileId,textId,label] of [['request-file','requests','Request'],['response-file','responses','Response']]){
 const input=$(fileId);
 input.addEventListener('click',()=>invalidate('File selection opened. Prior text is preserved; choose a file or cancel.'));
 input.addEventListener('cancel',()=>invalidate('File selection cancelled. Prior text is preserved.'));
 input.addEventListener('change',async()=>{
  invalidate('Reading local file…');const file=input.files?.[0];if(!file){$('status').textContent='File selection cancelled. Prior text is preserved.';return;}
  const token=epoch;if(file.size>MAX_BYTES){fileError('File exceeds 1 MiB UTF-8. Choose a smaller batch file.');return;}
  $('review').disabled=true;$('cancel-read').hidden=false;
  let buffer;try{buffer=await file.arrayBuffer();}catch{if(token===epoch){stopRead();fileError('Could not read the local file. Try again or paste the JSON.');}return;}
  if(token!==epoch)return;
  let value;try{value=decodeFileBytes(buffer);}catch(e){stopRead();fileError(e.message);return;}
  stopRead();$(textId).value=value;$('status').textContent=`${label} file loaded. Review both inputs to refresh the evidence.`;
 });
}
$('cancel-read').addEventListener('click',()=>invalidate('File read cancelled. Prior text is preserved.'));
function download(kind){if(!result)return;const content=kind==='json'?JSON.stringify(result,null,2):toCSV(result);const blob=new Blob([content],{type:kind==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);urls.add(url);const a=document.createElement('a');a.href=url;a.download=`graph-batch-response-review.${kind}`;a.click();setTimeout(()=>{URL.revokeObjectURL(url);urls.delete(url);},1000);}
$('json').addEventListener('click',()=>download('json'));$('csv').addEventListener('click',()=>download('csv'));
