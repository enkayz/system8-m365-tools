import {review,exportJSON,exportCSV} from './core.mjs';
const $=id=>document.getElementById(id);
let result=null,revision=0;
const downloads=new Set();
function revokeDownloads(){for(const url of downloads)URL.revokeObjectURL(url);downloads.clear();}
function invalidate(){revision++;revokeDownloads();result=null;$('results').hidden=true;$('rows').replaceChildren();$('record-select').replaceChildren();$('record-details').replaceChildren();$('summary').textContent='';$('view-count').textContent='';$('json').disabled=$('csv').disabled=true;$('review').disabled=false;$('cancel-read').hidden=true;$('error').hidden=true;$('error').textContent='';$('status').textContent='Input changed. Review again to produce current results.';}
for(const id of ['input','segment-start','segment-end'])$(id).addEventListener('input',invalidate);
$('confirm').addEventListener('change',invalidate);
$('clear').addEventListener('click',()=>{invalidate();for(const id of ['input','segment-start','segment-end'])$(id).value='';$('file').value='';$('confirm').checked=false;$('status').textContent='Cleared. Supply your report, choose a segment if needed, then confirm and review.';$('input').focus();});
window.addEventListener('pagehide',revokeDownloads);
function text(tag,value,className){const e=document.createElement(tag);e.textContent=value;if(className)e.className=className;return e;}
function error(message){$('error').textContent=message;$('error').hidden=false;$('error').focus();}
function showSpans(title,spans){
 const details=document.createElement('details');details.append(text('summary',`${title} (${spans.length})`));
 if(!spans.length)details.append(text('p','No spans.'));
 else {const list=document.createElement('ul');for(const s of spans.slice(0,100))list.append(text('li',`${s.intervalNumber?'Interval '+s.intervalNumber+': ':''}${s.start??'Missing join'} → ${s.end??'Missing leave'}${s.seconds!==undefined?' · '+s.seconds+' s':''}${s.outsideReport?' · outside report bounds':''}`,'time'));details.append(list);if(spans.length>100)details.append(text('p','Showing the first 100. Download JSON for every span.','help'));}
 return details;
}
function selectRecord(){
 const r=result?.rows[Number($('record-select').value)-1];if(!r)return;
 const out=$('record-details');out.replaceChildren(text('h3',`Record ${r.recordNumber}${r.displayName?' — '+r.displayName:''}`));
 if(r.status==='unavailable')out.append(text('p','Unavailable — '+r.reason),text('p','No connection time or uncovered-span metrics are assigned.'));
 else {out.append(text('p',`Connected: ${r.connectedSeconds} s · Uncovered: ${r.uncoveredSeconds} s · Overlap excess: ${r.overlapExcessSeconds} s`),text('p',`Source intervals: ${r.sourceIntervalCount} · Positive clipped intervals: ${r.clippedIntervalCount} · Outside segment: ${r.outsideSegmentIntervalCount} · Extending outside report: ${r.outsideReportIntervalCount}`,'help'));const gaps=showSpans('Uncovered spans',r.uncoveredSpans);gaps.open=true;out.append(gaps);}
 out.append(showSpans('Original interval evidence',r.originalSpans));
 if(r.status==='available')out.append(showSpans('Clipped to segment',r.clippedSpans),showSpans('Union of clipped spans',r.unionSpans));
}
function render(){
 $('summary').textContent=`${result.rows.length} source records · ${result.segment.start} → ${result.segment.end} · ${result.segment.seconds} seconds.`;
 $('view-count').textContent=`Showing ${Math.min(100,result.rows.length)} of ${result.rows.length} records. Select any record below; both downloads include every record.`;
 $('rows').replaceChildren(...result.rows.slice(0,100).map(r=>{const tr=document.createElement('tr');tr.className='result-row';for(const value of [`${r.recordNumber}${r.displayName?' — '+r.displayName:''}`,r.status==='available'?'Available':'Unavailable',r.connectedSeconds??'Not available',r.uncoveredSeconds??'Not available',r.overlapExcessSeconds??'Not available'])tr.append(text('td',value));return tr;}));
 $('record-select').replaceChildren(...result.rows.map(r=>new Option(`Record ${r.recordNumber}${r.displayName?' — '+r.displayName:''}`,String(r.recordNumber))));selectRecord();
}
$('review').addEventListener('click',()=>{
 invalidate();
 if(!$('confirm').checked){error('Confirm the supplied complete interval evidence and record-label limits before reviewing.');return;}
 try{result=review($('input').value,$('segment-start').value,$('segment-end').value);render();$('results').hidden=false;$('json').disabled=$('csv').disabled=false;$('status').textContent='Review complete for the supplied evidence.';$('results').focus();}catch(e){error(e.message);}
});
function cancelRead(){invalidate();$('file').value='';$('status').textContent='File read or selection cancelled. Previous text retained; review again when ready.';}
$('file').addEventListener('click',invalidate);
$('file').addEventListener('cancel',cancelRead);
$('cancel-read').addEventListener('click',cancelRead);
$('file').addEventListener('change',async()=>{
 invalidate();const ticket=revision,file=$('file').files[0];if(!file)return;
 $('confirm').checked=false;
 if(file.size>1048576){error('Use a UTF-8 JSON file of at most 1 MiB.');return;}
 $('review').disabled=true;$('cancel-read').hidden=false;$('status').textContent='Reading local file…';
 try{
  const buffer=await file.arrayBuffer();if(ticket!==revision)return;
  if(buffer.byteLength>1048576){error('Use a UTF-8 JSON file of at most 1 MiB.');return;}
  let value;try{value=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{error('File is not valid UTF-8. Save it as UTF-8 JSON and try again.');$('status').textContent='File not loaded; previous text retained.';return;}
  $('input').value=value;$('status').textContent='Local file loaded. Confirm the evidence and choose Review segment.';
 }catch{if(ticket===revision){error('Could not read this file. Choose it again or paste the JSON.');$('status').textContent='File not loaded; previous text retained.';}}
 finally{if(ticket===revision){$('review').disabled=false;$('cancel-read').hidden=true;$('file').value='';}}
});
$('record-select').addEventListener('change',selectRecord);
for(const ext of ['json','csv'])$(ext).addEventListener('click',()=>{if(!result)return;const blob=new Blob([ext==='json'?exportJSON(result):exportCSV(result)],{type:ext==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='teams-attendance-segment.'+ext;downloads.add(url);a.click();setTimeout(()=>{URL.revokeObjectURL(url);downloads.delete(url);},1000);});
