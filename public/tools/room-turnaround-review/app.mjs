import {HEADER,MAX_BYTES,parseSchedule,reviewSchedule,toJSON,toCSV} from './core.mjs';
const $=id=>document.getElementById(id);
const input=$('schedule');
let report=null,pairPage=0,rowPage=0,generation=0,reading=false,fileError='';
function cancelImport() {generation++;reading=false;fileError='';input.setAttribute('aria-busy','false');$('schedule-file').value='';}
const PAGE_SIZE=100;
function element(tag,text,className) {const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(className)node.className=className;return node;}
function invalidate() {
 report=null;pairPage=0;rowPage=0;$('results').hidden=true;$('pairs').replaceChildren();$('source-rows').replaceChildren();$('summary').textContent='';
 $('download-json').disabled=true;$('download-csv').disabled=true;
 $('room-filter').replaceChildren(new Option('All rooms','all'));$('kind-filter').value='all';
 for(const id of ['pair-count','pair-page','row-page'])$(id).textContent='';
}
function validate() {
 let valid=false;$('error').textContent=fileError;input.removeAttribute('aria-invalid');
 if(reading||fileError){$('review').disabled=true;return;}
 if(input.value)try{parseSchedule(input.value);valid=true;}catch(e){$('error').textContent=e.message;input.setAttribute('aria-invalid','true');}
 $('review').disabled=!valid||!$('scope').checked;
}
function table(headers,rows,label) {
 const wrap=element('div',undefined,'table-wrap');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);
 const t=element('table'),caption=element('caption',label),head=element('thead'),tr=element('tr'),body=element('tbody');
 for(const title of headers){const th=element('th',title);th.scope='col';tr.append(th);}head.append(tr);
 for(const cells of rows){const row=element('tr');for(const value of cells)row.append(element('td',value));body.append(row);}
 t.append(caption,head,body);wrap.append(t);return wrap;
}
function renderPairs() {
 if(!report)return;
 const filtered=report.conflicts.filter(c=>($('room-filter').value==='all'||c.room===$('room-filter').selectedOptions[0].textContent)&&($('kind-filter').value==='all'||c.kind===$('kind-filter').value));
 const start=pairPage*PAGE_SIZE,shown=filtered.slice(start,start+PAGE_SIZE);$('pairs').replaceChildren();
 $('pair-count').textContent=filtered.length?`Showing ${start+1}–${start+shown.length} of ${filtered.length} matching pairs. Up to 100 per page; full exports include every conflict.`:'No matching conflict pairs in the supplied evidence. This is not an availability check.';
 for(const c of shown) {
  const details=element('details'),summary=element('summary');
  const badge=element('span',c.kind==='meeting-overlap'?'Meeting overlap':'Buffer-only',`pair-kind${c.kind==='meeting-overlap'?' meeting':''}`);
  summary.append(badge,document.createTextNode(`Pair ${c.pairId} · ${c.room} · ${c.aEventId} ↔ ${c.bEventId} · ${c.minutes} min`));
  details.append(summary,element('p',`A: ${c.aEventId} (source row ${c.aSourceRow}) · B: ${c.bEventId} (source row ${c.bSourceRow})`,'help'),element('p',`Occupied intersection: ${c.startUtc} → ${c.endUtc} · ${c.minutes} minutes`),table(['A phase','B phase','Start UTC','End UTC','Minutes'],c.phases.map(p=>[p.aPhase,p.bPhase,p.startUtc,p.endUtc,p.minutes]),`Pair ${c.pairId} phase intersections`));
  $('pairs').append(details);
 }
 $('pair-prev').disabled=pairPage===0;$('pair-next').disabled=start+PAGE_SIZE>=filtered.length;
 $('pair-page').textContent=`Page ${pairPage+1} of ${Math.max(1,Math.ceil(filtered.length/PAGE_SIZE))}`;
}
function renderRows() {
 if(!report)return;const start=rowPage*PAGE_SIZE;$('source-rows').replaceChildren();
 for(const r of report.rows.slice(start,start+PAGE_SIZE)){
  const tr=element('tr');for(const key of ['sourceRow','room','eventId','startUtc','endUtc','setupMinutes','resetMinutes','occupiedStartUtc','occupiedEndUtc'])tr.append(element('td',r[key],key.includes('Utc')?'time':undefined));$('source-rows').append(tr);
 }
 $('row-prev').disabled=rowPage===0;$('row-next').disabled=start+PAGE_SIZE>=report.rows.length;$('row-page').textContent=`Rows ${start+1}–${Math.min(start+PAGE_SIZE,report.rows.length)} of ${report.rows.length}`;
}
function render() {
 const s=report.summary;$('summary').textContent=`${s.rows} supplied rows · ${s.rooms} rooms · ${s.conflictPairs} conflict pairs · Meeting overlaps: ${s.meetingOverlapPairs} · Buffer-only: ${s.bufferOnlyPairs}`;
 $('room-filter').replaceChildren(new Option('All rooms','all'));
 for(const [i,room] of [...new Set(report.rows.map(r=>r.room))].entries())$('room-filter').append(new Option(room,String(i)));
 $('kind-filter').value='all';renderPairs();renderRows();$('results').hidden=false;$('download-json').disabled=false;$('download-csv').disabled=false;$('results-heading').focus();
}
function download(text,name,type) {const blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
input.addEventListener('input',()=>{cancelImport();invalidate();$('source-status').textContent='Pasted schedule. Review again after any change.';validate();});
$('scope').addEventListener('change',()=>{invalidate();validate();});
$('example').addEventListener('click',()=>{
 cancelImport();invalidate();input.value=HEADER+'\nNorth,A,2026-12-01T09:00Z,2026-12-01T10:00Z,10,15\nNorth,B,2026-12-01T10:00Z,2026-12-01T11:00Z,10,0\nNorth,C,2026-12-01T09:30Z,2026-12-01T09:45Z,0,0';$('source-status').textContent='Synthetic example loaded — not a real room schedule.';validate();
});
$('review').addEventListener('click',()=>{invalidate();try{report=reviewSchedule(input.value,$('scope').checked);render();}catch(e){$('error').textContent=e.message;input.setAttribute('aria-invalid','true');}});
$('clear').addEventListener('click',()=>{cancelImport();invalidate();input.value='';$('scope').checked=false;$('source-status').textContent='Local data cleared. Original files and previous downloads are unchanged.';validate();input.focus();});
for(const id of ['room-filter','kind-filter'])$(id).addEventListener('change',()=>{pairPage=0;renderPairs();});
for(const [id,delta] of [['pair-prev',-1],['pair-next',1]])$(id).addEventListener('click',()=>{pairPage+=delta;renderPairs();$('pair-count').focus();});
for(const [id,delta] of [['row-prev',-1],['row-next',1]])$(id).addEventListener('click',()=>{rowPage+=delta;renderRows();});
$('download-json').addEventListener('click',()=>{if(report)download(toJSON(report),'room-turnaround-review.json','application/json;charset=utf-8');});
$('download-csv').addEventListener('click',()=>{if(report)download(toCSV(report),'room-turnaround-review.csv','text/csv;charset=utf-8');});
$('template').addEventListener('click',()=>download(HEADER+'\r\n','room-turnaround-template.csv','text/csv;charset=utf-8'));
$('schedule-file').addEventListener('change',async()=>{
 const file=$('schedule-file').files[0];cancelImport();invalidate();
 if(!file){$('source-status').textContent='No file selected. Existing pasted text is unchanged.';validate();return;}
 const token=generation;reading=true;input.setAttribute('aria-busy','true');$('source-status').textContent='Reading local CSV…';validate();
 let stage='read';
 try {
  if(!/\.csv$/i.test(file.name)){fileError='Choose a .csv file. Paste CSV instead if your source has another extension.';return;}
  if(file.size>MAX_BYTES){fileError='CSV exceeds 1 MiB. Split the supplied schedule.';return;}
  const bytes=await file.arrayBuffer();if(token!==generation)return;
  if(bytes.byteLength>MAX_BYTES){fileError='CSV exceeds 1 MiB. Split the supplied schedule.';return;}
  stage='decode';const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);stage='validate';parseSchedule(text);
  if(token!==generation)return;
  input.value=text;$('source-status').textContent='CSV file loaded locally. Review the supplied scope before continuing.';
 }catch(e){
  if(token!==generation)return;
  fileError=stage==='read'?'Could not read the local file. Choose it again or paste CSV.':stage==='decode'?'File must be valid UTF-8. Save as UTF-8 CSV and choose it again.':e.message;
 }finally{
  if(token===generation){reading=false;input.setAttribute('aria-busy','false');if(fileError)$('source-status').textContent='File not loaded. Existing text is unchanged; choose another file or edit the text to continue.';validate();}
 }
});
validate();
