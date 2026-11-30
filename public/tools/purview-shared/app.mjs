import {parseStrict,validate,makePacket,toCSV} from './common.mjs';
const allowed=new Set(['dlp-scope-matrix','dlp-threshold-review','dlp-test-review','dlp-exception-review','dlp-alert-review','sensitivity-label-tree','label-publication-review','retention-schedule-review','purview-classifier-dependencies','dlp-rollout-checklist']);
const $=id=>document.getElementById(id);
const slug=document.body.dataset.tool;
const label=key=>key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[-_]/g,' ').replace(/^./,s=>s.toUpperCase());
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
let generation=0,packet=null;
function invalidate(message='Input changed. Review the worksheet to produce current results.'){
 generation++;packet=null;$('json').disabled=true;$('csv').disabled=true;$('results').replaceChildren();$('status').textContent=message;$('error').textContent='';
}
function save(text,name,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=node('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function display(value){return value===null?'Unavailable / no supplied evidence':typeof value==='object'?JSON.stringify(value):String(value);}
function table(rows,container){
 if(!rows.length){container.append(node('p','No supplied evidence rows. This is not a tenant-health determination.'));return;}
 let page=0;const controls=node('div'),previous=node('button','Previous 100'),next=node('button','Next 100'),count=node('span'),scroll=node('div'),table=node('table');
 controls.className='pager';scroll.className='table-scroll';scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Scrollable evidence table');scroll.append(table);controls.append(previous,count,next);container.append(controls,scroll);
 function render(){table.replaceChildren(node('caption','Scroll horizontally to view all columns.'));const visible=rows.slice(page*100,(page+1)*100),keys=[...new Set(visible.flatMap(r=>r!==null&&typeof r==='object'&&!Array.isArray(r)?Object.keys(r):['value']))];const head=node('thead'),tr=node('tr');for(const k of keys){const th=node('th',label(k));th.scope='col';tr.append(th);}head.append(tr);const body=node('tbody');for(const row of visible){const tr=node('tr');for(const k of keys){const td=node('td',display(row!==null&&typeof row==='object'&&!Array.isArray(row)?row[k]??null:row));tr.append(td);}body.append(tr);}table.append(head,body);count.textContent=`Rows ${page*100+1}–${Math.min((page+1)*100,rows.length)} of ${rows.length}`;previous.disabled=page===0;next.disabled=(page+1)*100>=rows.length;}
 previous.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};render();
}
function findings(value,container){
 if(Array.isArray(value)){table(value,container);return;}
 if(value!==null&&typeof value==='object'){const dl=node('dl');for(const [key,v] of Object.entries(value)){const dt=node('dt',label(key)),dd=node('dd');if(v!==null&&typeof v==='object')findings(v,dd);else dd.textContent=display(v);dl.append(dt,dd);}if(!Object.keys(value).length)dl.append(node('dt','No additional supplied evidence'));container.append(dl);return;}
 container.append(node('p',display(value)));
}
function schemaHelp(schema,parent,path='Worksheet'){
 const li=node('li'),types=schema.type||(schema.anyOf?schema.anyOf.map(s=>s.type||'value').join(' or '):schema.enum?'choice':'value');
 const parts=[`${path}: ${types}`];if(schema.enum)parts.push(`Allowed: ${schema.enum.join(', ')}`);for(const [key,title] of [['minLength','minimum characters'],['maxLength','maximum characters'],['maxItems','maximum items'],['minimum','minimum'],['maximum','maximum'],['format','format'],['pattern','pattern']])if(schema[key]!==undefined)parts.push(`${title}: ${schema[key]}`);
 li.append(node('span',parts.join(' · ')));parent.append(li);
 if(schema.properties){const ul=node('ul');for(const [key,s] of Object.entries(schema.properties))schemaHelp(s,ul,`${label(key)}${schema.required?.includes(key)?' (required)':''}`);li.append(ul);}
 if(schema.items){const ul=node('ul');schemaHelp(schema.items,ul,'Each item');li.append(ul);}
 if(schema.anyOf){const ul=node('ul');for(const s of schema.anyOf)schemaHelp(s,ul,'Allowed shape');li.append(ul);}
}
try{
 if(!allowed.has(slug))throw new Error('Unknown tool');
 const {definition,evaluate}=await import(`../${slug}/core.mjs`);
 document.title=`${definition.name} | System8`;$('name').textContent=definition.name;$('purpose').textContent=definition.purpose;
 const limits=$('limitations');for(const item of Array.isArray(definition.limitations)?definition.limitations:[definition.limitations])limits.append(node('li',String(item)));
 schemaHelp(definition.schema,$('fields'));$('example-json').textContent=JSON.stringify(definition.example,null,2);
 $('worksheet').addEventListener('input',()=>invalidate());
 $('example').onclick=()=>{invalidate('Synthetic example loaded. Review it to see worksheet findings.');$('worksheet').value=JSON.stringify(definition.example,null,2);$('file').value='';};
 const clear=()=>{invalidate('Cleared. Paste or import a worksheet to begin.');$('worksheet').value='';$('file').value='';};
 $('clear').onclick=clear;window.addEventListener('pagehide',clear);window.addEventListener('pageshow',event=>{if(event.persisted)clear();});
 $('file').addEventListener('change',async()=>{
  invalidate('Reading local file…');const current=generation,file=$('file').files[0];if(!file)return;
  try{if(file.size>1048576)throw new Error('File exceeds 1 MiB.');const text=await file.text();if(current!==generation)return;parseStrict(text);$('worksheet').value=text;$('status').textContent='Local file loaded. Review the worksheet to validate its fields.';}
  catch{if(current===generation){$('error').textContent='Import rejected: use valid JSON without duplicate keys or controls, up to 1 MiB and depth 12. Previous editor text is preserved.';$('status').textContent='No current results.';}}
 });
 $('review').onclick=async()=>{
  invalidate('Reviewing worksheet…');const current=generation,text=$('worksheet').value;
  try{const input=parseStrict(text);validate(input,definition.schema);const result=await evaluate(input);if(current!==generation)return;packet=makePacket(definition,input,result);const target=$('results');target.append(node('h2','Worksheet findings'),node('h3','Summary'));findings(result.summary,target);target.append(node('h3','Evidence rows'));table(result.rows,target);if(result.details!==undefined){target.append(node('h3','Additional findings and source evidence'));findings(result.details,target);}const source=node('details');source.append(node('summary','Reviewed input snapshot'));findings(input,source);target.append(source);$('json').disabled=false;$('csv').disabled=false;$('status').textContent='Worksheet review complete. Findings cover only supplied evidence.';}
  catch(error){if(current!==generation)return;$('error').textContent=error instanceof SyntaxError?'Invalid JSON. Correct the worksheet and review again.':`Review blocked. ${error.message} Correct the worksheet and review again.`;$('status').textContent='No current results.';}
 };
 $('json').onclick=()=>{if(packet)save(JSON.stringify(packet,null,2),`${slug}-review.json`,'application/json');};
 $('csv').onclick=()=>{if(packet)save(toCSV(packet),`${slug}-review.csv`,'text/csv;charset=utf-8');};
 $('schema').onclick=()=>save(JSON.stringify(definition.schema,null,2),`${slug}-input-schema.json`,'application/json');
 $('review').disabled=false;$('example').disabled=false;$('schema').disabled=false;$('file').disabled=false;
}catch{$('error').textContent='This worksheet could not load. Reload the page or contact the tool maintainer.';}
