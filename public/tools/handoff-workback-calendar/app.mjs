import {reviewPlan,PlanError,toJSON,toCSV,toICS} from './core.mjs';
const $=id=>document.getElementById(id);
const weekdays=[[1,'Monday','Mon'],[2,'Tuesday','Tue'],[3,'Wednesday','Wed'],[4,'Thursday','Thu'],[5,'Friday','Fri'],[6,'Saturday','Sat'],[0,'Sunday','Sun']];
const emptyStage=()=>({label:'',days:'1',weekdays:[1,2,3,4,5],closures:''});
let stages=[emptyStage()],reviewed=null;
function exportState() {
 for(const type of ['json','csv'])$('download-'+type).disabled=!reviewed;
 $('calendar-confirm').disabled=!reviewed;$('download-ics').disabled=!reviewed||!$('calendar-confirm').checked;
}
function invalidate(message='Inputs changed. Review the workback again.') {
 reviewed=null;$('calendar-confirm').checked=false;$('download-status').textContent='';exportState();
 $('results').hidden=true;$('stage-results').replaceChildren();$('summary').textContent='';$('error').textContent='';
 document.querySelectorAll('[aria-invalid]').forEach(e=>e.removeAttribute('aria-invalid'));$('edit-status').textContent=message;
}

function element(tag,text,attrs={}) {
 const node=document.createElement(tag);if(text!==undefined)node.textContent=text;
 for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));return node;
}
function labelledInput(parent,id,text,value,attrs={}) {
 const group=element('div');group.append(element('label',text,{for:id}));
 const input=element('input',undefined,{type:'text',id,autocomplete:'off','aria-describedby':'error',...attrs});input.value=value;group.append(input);parent.append(group);return input;
}
function renderStages() {
 $('stages').replaceChildren();
 stages.forEach((s,i)=>{
  const base='stage-'+i,field=element('fieldset',undefined,{class:'stage'});field.append(element('legend',`Stage ${i+1}`));
  const fields=element('div',undefined,{class:'stage-fields'});
  labelledInput(fields,base+'-label','Stage label',s.label,{maxlength:80}).addEventListener('input',e=>s.label=e.target.value);
  labelledInput(fields,base+'-days','Working days',s.days,{maxlength:16,inputmode:'numeric','aria-describedby':'stage-rules error'}).addEventListener('input',e=>s.days=e.target.value);field.append(fields);
  const week=element('fieldset',undefined,{class:'weekdays',id:base+'-weekdays',tabindex:-1,'aria-describedby':'error'});week.append(element('legend','Working weekdays'));
  for(const [n,full,short] of weekdays){const label=element('label',undefined,{for:base+'-day-'+n});const check=element('input',undefined,{type:'checkbox',id:base+'-day-'+n,'aria-label':full});check.checked=s.weekdays.includes(n);check.addEventListener('change',()=>s.weekdays=weekdays.filter(([day])=>$(base+'-day-'+day).checked).map(([day])=>day));label.append(check,document.createTextNode(short));week.append(label);}field.append(week);
  const closure=element('details');closure.append(element('summary','Closure dates (optional)'));
  closure.append(element('label','One YYYY-MM-DD date per line',{for:base+'-closures'}));
  const dates=element('textarea',undefined,{id:base+'-closures',rows:3,maxlength:4096,spellcheck:false,'aria-describedby':'closure-rules error'});dates.value=s.closures;dates.addEventListener('input',()=>s.closures=dates.value);closure.append(dates);field.append(closure);
  const actions=element('div',undefined,{class:'stage-actions'});
  for(const [action,text,disabled] of [['up','Move earlier',i===0],['down','Move later',i===stages.length-1],['remove','Remove stage',stages.length===1]]) {
   const button=element('button',text,{type:'button','data-action':action,'aria-label':`${text}: stage ${i+1}`});button.disabled=disabled;
   button.addEventListener('click',()=>{
    invalidate();let next=i;
    if(action==='remove'){stages.splice(i,1);next=Math.min(i,stages.length-1);}
    else {next=i+(action==='up'?-1:1);[stages[i],stages[next]]=[stages[next],stages[i]];}
    renderStages();$('stage-'+next+'-label').focus();
   });actions.append(button);
  }
  field.append(actions);$('stages').append(field);
 });
 $('add-stage').disabled=stages.length>=10;
}
function renderPlan(plan) {
 $('results').hidden=false;$('stage-results').replaceChildren();
 const allocated=plan.stages.reduce((n,s)=>n+s.days,0);
 $('summary').textContent=`${plan.title} · Start ${plan.start} · Required date ${plan.deadline} (not counted) · ${plan.stages.length} stage(s), ${allocated} working date(s).`;
 plan.stages.forEach((s,i)=>{
  const section=element('section',undefined,{class:'result-stage'});section.append(element('h3',`${i+1}. ${s.label}`));
  section.append(element('p',`${s.start} to ${s.end} · ${s.days} counted date(s) · Must finish before ${s.boundary}.`));
  const working=weekdays.filter(([n])=>s.weekdays.includes(n)).map(([,full])=>full).join(', ');
  section.append(element('p',`Working weekdays: ${working}. Closures: ${s.closures.length?s.closures.join(', '):'None entered'}.`,{class:'help'}));
  const details=element('details');details.append(element('summary',`Counted and skipped dates — ${s.counted.length} counted, ${s.audit.length-s.counted.length} skipped`));
  const wrap=element('div',undefined,{class:'audit-wrap',tabindex:0,role:'region','aria-label':`Stage ${i+1} complete date audit, scroll horizontally`});
  const table=element('table');table.append(element('caption',`Stage ${i+1}: every date from first counted date through the day before ${s.boundary}`));
  const head=element('thead'),row=element('tr');for(const title of ['Date','Disposition','Reason'])row.append(element('th',title,{scope:'col'}));head.append(row);table.append(head);
  const body=element('tbody');for(const a of s.audit){const tr=element('tr');tr.append(element('td',a.date),element('td',a.counted?'Counted':'Skipped'),element('td',a.counted?'Working weekday; no entered closure':a.reasons.join('; ')));body.append(tr);}table.append(body);wrap.append(table);details.append(wrap);section.append(details);$('stage-results').append(section);
 });
 $('edit-status').textContent='Plan reviewed. Check each stage’s dates before using the handoff.';$('results-heading').focus();
}
 $('review').addEventListener('click',()=>{
 invalidate('Reviewing entered plan.');
 try {
  const plan=reviewPlan({title:$('title').value,deadline:$('deadline').value,stages});
  plan.calendarIdentity={id:crypto.randomUUID(),stamp:new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')};
  renderPlan(plan);reviewed=plan;exportState();
 }
 catch(e) {
  $('results').hidden=true;$('stage-results').replaceChildren();$('summary').textContent='';
  $('error').textContent=e instanceof PlanError?e.message:'Could not review this plan. Check the inputs and try again.';
  const target=$(e instanceof PlanError?e.field:'title')||$('title');target.setAttribute('aria-invalid','true');const details=target.closest('details');if(details)details.open=true;target.focus();
 }
});
$('stages').addEventListener('input',()=>invalidate());
for(const id of ['title','deadline'])$(id).addEventListener('input',()=>invalidate());
$('add-stage').addEventListener('click',()=>{if(stages.length>=10)return;invalidate();stages.push(emptyStage());renderStages();$('stage-'+(stages.length-1)+'-label').focus();});
$('example').addEventListener('click',()=>{
 invalidate('Labelled synthetic example loaded. Review or replace its values.');$('title').value='Synthetic example — publication handoff';$('deadline').value='2026-12-09';
 stages=[{label:'Draft',days:'2',weekdays:[1,2,3,4,5],closures:'2026-12-01'},{label:'Review',days:'2',weekdays:[1,3,5],closures:'2026-12-04\n2026-12-05'}];renderStages();$('title').focus();
});
$('clear').addEventListener('click',()=>{invalidate('Local page data cleared. Original files, downloads and calendar entries are not deleted.');$('title').value='';$('deadline').value='';stages=[emptyStage()];renderStages();$('title').focus();});
$('calendar-confirm').addEventListener('change',exportState);
for(const type of ['json','csv','ics'])$('download-'+type).addEventListener('click',()=>{
 if(!reviewed||(type==='ics'&&!$('calendar-confirm').checked))return;
 try {
  const text=type==='json'?toJSON(reviewed):type==='csv'?toCSV(reviewed):toICS(reviewed,reviewed.calendarIdentity);
  const mime={json:'application/json',csv:'text/csv',ics:'text/calendar'}[type];
  const url=URL.createObjectURL(new Blob([text],{type:mime+';charset=utf-8'}));
  const link=element('a',undefined,{href:url,download:'handoff-workback.'+type});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('download-status').textContent=`${type.toUpperCase()} file prepared. Downloads contain your entered plan; clearing this page will not delete them.`;
 } catch { $('download-status').textContent='Could not prepare the download. Review the plan and try again.'; }
});
renderStages();
exportState();
