import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {reviewPlan,toJSON,toCSV,toICS} from '../public/tools/handoff-workback-calendar/core.mjs';
const make=(title,stage)=>reviewPlan({title,deadline:'2000-03-02',stages:[{label:stage,days:2,weekdays:[0,1,2,3,4,5,6],closures:'2000-03-01'}]});
// Independent quoted-CSV reader: exports deliberately quote every cell.
function parseCSV(csv) {
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<csv.length;i++){
  const c=csv[i];
  if(c==='"'){if(quoted&&csv[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
  else if(!quoted&&c===','){row.push(field);field='';}
  else if(!quoted&&c==='\r'){assert.equal(csv[++i],'\n');row.push(field);rows.push(row);row=[];field='';}
  else field+=c;
 }
 assert.equal(quoted,false);assert.equal(field,'');return rows;
}
const textValue=text=>text.replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?'\n':c);
function parseCalendar(ics) {
 const physical=ics.split('\r\n');assert.equal(physical.pop(),'');
 const lines=[];for(const line of physical){assert.ok(Buffer.byteLength(line)<=75);if(/^[ \t]/.test(line)){assert.ok(lines.length);lines[lines.length-1]+=line.slice(1);}else lines.push(line);}
 const stack=[],events=[];let event=null;
 for(const line of lines){
  const i=line.indexOf(':');assert.ok(i>0);const key=line.slice(0,i),value=line.slice(i+1);
  if(key==='BEGIN'){stack.push(value);if(value==='VEVENT')event={};}
  else if(key==='END'){assert.equal(stack.pop(),value);if(value==='VEVENT'){events.push(event);event=null;}}
  else if(event){assert.equal(event[key],undefined,'no duplicated event properties');event[key]=value;}
 }
 assert.deepEqual(stack,[]);return events;
}
test('typed CSV independently parses every row and protects formula labels while JSON stays exact',()=>{
 for(const title of ['=HYPERLINK("x")','+SUM(1,2)','-2+3','@formula',"'literal",'Comma, quote"']){
  const plan=make(title,'=Stage, "quoted"'),rows=parseCSV(toCSV(plan)),header=rows.shift();
  assert.equal(header.length,14);for(const row of rows)assert.equal(row.length,header.length);
  const records=rows.map(row=>Object.fromEntries(header.map((h,i)=>[h,row[i]])));
  assert.equal(records[0].RecordType,'plan');assert.equal(records[0].Project,/^[=+\-@]/.test(title)?"'"+title:title);
  assert.equal(records[1].Stage,"'=Stage, \"quoted\"");assert.equal(records[1].Closures,'["2000-03-01"]');
  assert.deepEqual(records.filter(r=>r.RecordType==='date').map(r=>r.Date),plan.stages[0].audit.map(a=>a.date));
  assert.equal(JSON.parse(toJSON(plan)).title,title);
 }
});
test('calendar independent parser roundtrip preserves UTF-8 TEXT and leap-day exclusive ends',()=>{
 const plan=make('Unicode 😀, and; slash\\','Stage 😀; , \\');
 const events=parseCalendar(toICS(plan,{id:'550e8400-e29b-41d4-a716-446655440000',stamp:'20261203T010203Z'}));
 assert.deepEqual(events.map(e=>e['DTSTART;VALUE=DATE']),['20000228','20000229']);
 assert.deepEqual(events.map(e=>e['DTEND;VALUE=DATE']),['20000229','20000301']);
 for(const e of events){assert.equal(textValue(e.SUMMARY),plan.title+' — '+plan.stages[0].label);assert.ok(textValue(e.DESCRIPTION).includes('\nStage 1: '+plan.stages[0].label+'\n'));assert.equal(e.TRANSP,'TRANSPARENT');}
});
test('static source has no content network/storage/auth sinks or DOM HTML interpolation',async()=>{
 const root=new URL('../public/tools/handoff-workback-calendar/',import.meta.url);
 const app=await readFile(new URL('app.mjs',root),'utf8'),core=await readFile(new URL('core.mjs',root),'utf8'),html=await readFile(new URL('index.html',root),'utf8');
 assert.doesNotMatch(app+core,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|eval)\b|innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
 assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);assert.match(html,/header/);assert.match(html,/daily-2026-12-03\/public\/tools\/handoff-workback-calendar/);
 assert.doesNotMatch(html,/<input[^>]+type="(?:file|password)"|<iframe|<script[^>]+src="https:/);
 const tests=await readFile(new URL('handoff-core.test.mjs',import.meta.url),'utf8');assert.doesNotMatch(tests,/receipts\/|research\.md/);
});
