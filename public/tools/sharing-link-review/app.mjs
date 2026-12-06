import {review,exportJSON,exportCSV,FINDING_TYPES} from './core.mjs';
const $=id=>document.getElementById(id);
let result=null,revision=0;
function invalidate(){
 revision++;$('review').disabled=false;$('file-status').textContent='';result=null;
 $('results').hidden=true;$('rows').replaceChildren();
 $('filter').replaceChildren(new Option('All findings',''));
 $('json').disabled=$('csv').disabled=true;$('error').hidden=true;
 $('status').textContent='Input changed. Review again to produce current results.';
}
function error(message){$('error').textContent=message;$('error').hidden=false;$('error').focus();}
function text(tag,value,className){const e=document.createElement(tag);e.textContent=value;if(className)e.className=className;return e;}
function subject(f){return f.type==='OwnerWithManyLinks'?f.owner:`${f.linkId} · ${f.resource}`;}
function render(){
 if(!result)return;
 const selected=$('filter').value,rows=selected?result.findings.filter(f=>f.type===selected):result.findings;
 $('view-count').textContent=`Showing ${Math.min(rows.length,100)} of ${rows.length} matching findings. ${result.counts.links} links in each download.`;
 $('rows').replaceChildren(...rows.slice(0,100).map(f=>{
  const article=document.createElement('article');article.className='result-row';
  article.append(text('h3',`${f.type} · ${subject(f)}`,'result-heading'),text('p',f.detail));
  return article;
 }));
}
function optionsFromInputs(){
 const parse=id=>{const raw=$(id).value.trim();return raw===''?'':Number(raw);};
 return {reviewDate:$('review-date').value,expiringSoonDays:parse('soon-days'),longLivedDays:parse('long-days'),ownerLinkThreshold:parse('owner-threshold')};
}
$('input').addEventListener('input',invalidate);
$('confirm').addEventListener('change',invalidate);
for(const id of ['review-date','soon-days','long-days','owner-threshold']){$(id).addEventListener('input',invalidate);$(id).addEventListener('change',invalidate);}
$('review').addEventListener('click',()=>{
 invalidate();
 if(!$('confirm').checked){error('Confirm the supplied-data scope before reviewing.');return;}
 try{
  result=review($('input').value,optionsFromInputs());
  $('summary').textContent=`${result.counts.links} links · ${result.counts.owners} owners · ${result.counts.findings} findings in the supplied data as at ${result.reviewDate}.`;
  for(const type of FINDING_TYPES)if(result.counts.byType[type]>0)$('filter').append(new Option(`${type} (${result.counts.byType[type]})`,type));
  render();$('results').hidden=false;$('json').disabled=$('csv').disabled=false;
  $('status').textContent='Review complete for the supplied data.';
  $('results').focus();
 }catch(e){error(e.message);}
});
$('file').addEventListener('change',async()=>{
 invalidate();const ticket=revision,file=$('file').files[0];if(!file)return;
 if(file.size>1048576){error('Use a UTF-8 file of at most 1 MiB.');return;}
 $('review').disabled=true;$('file-status').textContent='Reading local file…';
 try{
  const buffer=await file.arrayBuffer();if(ticket!==revision)return;
  let value;try{value=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{throw Error('File is not valid UTF-8. Save it as UTF-8 CSV and try again.');}
  $('input').value=value;$('file-status').textContent='Local file loaded. Confirm the scope and choose Review links.';
 }catch(e){if(ticket===revision){error(e.message.includes('UTF-8')?e.message:'Could not read this file. Choose it again or paste the CSV.');$('file-status').textContent='File not loaded; previous input retained.';}}
 finally{if(ticket===revision)$('review').disabled=false;}
});
$('filter').addEventListener('change',render);
$('clear').addEventListener('click',()=>{invalidate();$('input').value='';$('file').value='';$('file-status').textContent='';$('confirm').checked=false;$('soon-days').value='30';$('long-days').value='90';$('owner-threshold').value='10';setToday();$('status').textContent='Cleared. Supply your CSV, confirm its scope, then review.';$('input').focus();});
function setToday(){const d=new Date();$('review-date').value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
setToday();
for(const ext of ['json','csv'])$(ext).addEventListener('click',()=>{
 if(!result)return;
 const blob=new Blob([ext==='json'?exportJSON(result):exportCSV(result)],{type:ext==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sharing-link-review.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
