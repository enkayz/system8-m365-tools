import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/tools/handoff-workback-calendar/core.mjs';
const stage=(label='Preparation',days='2',weekdays=[1,2,3,4,5],closures='')=>({label,days,weekdays,closures});
const input=(stages=[stage()],deadline='2026-12-07')=>({title:'Test project',deadline,stages});
test('one stage counts strictly before deadline with complete chronological weekend audit',()=>{
 assert.equal(typeof core.reviewPlan,'function','reviewPlan must exist');
 const p=core.reviewPlan(input());
 assert.equal(p.start,'2026-12-03');
 assert.deepEqual(p.stages[0].counted,['2026-12-03','2026-12-04']);
 assert.deepEqual(p.stages[0].audit,[{date:'2026-12-03',counted:true,reasons:[]},{date:'2026-12-04',counted:true,reasons:[]},{date:'2026-12-05',counted:false,reasons:['non-working weekday']},{date:'2026-12-06',counted:false,reasons:['non-working weekday']}]);
 assert.equal(p.stages[0].boundary,'2026-12-07');assert.equal(p.toolVersion,'1.0.0');assert.equal(p.schemaVersion,1);
});
test('sequential stage calendars and closure audit leave strictly separated counted dates',()=>{
 const p=core.reviewPlan(input([stage('Draft','2',[1,2,3,4,5],'2026-12-01'),stage('Review','2',[1,3,5],'2026-12-04\n2026-12-05')],'2026-12-09'));
 assert.deepEqual(p.stages.map(s=>s.counted),[['2026-11-27','2026-11-30'],['2026-12-02','2026-12-07']]);
 assert.deepEqual(p.stages[1].audit.find(a=>a.date==='2026-12-05').reasons,['non-working weekday','closure']);
 assert.deepEqual(p.stages[0].audit.find(a=>a.date==='2026-12-01').reasons,['closure']);
 assert.equal(p.stages[0].boundary,'2026-12-02');
});
test('validation rejects malformed or oversized inputs without repairing tokens',()=>{
 const bad=[
  {...input(),title:''},{...input(),title:'x'.repeat(81)},{...input(),title:' project'},
  ...['2026-02-29','2000-02-30','2100-01-01','1999-12-31','2026-1-01','2026-12-07 ','2026-12-07T00:00Z',''].map(d=>input([stage()],d)),
  input([]),input(Array.from({length:11},()=>stage())),
  ...['0','31','1.5','01','1e1',' 1','',true].map(d=>input([stage('Stage',d)])),
  ...['', 'x'.repeat(81),'bad\nlabel','\u202eabc',' leading'].map(l=>input([stage(l)])),
  ...[[],[7],[1,1],['1']].map(w=>input([stage('Stage','1',w)])),
  ...['2026-02-29','2026-12-01\n\n2026-12-02',' 2026-12-01','2026-12-01\n',Array(301).fill('2026-12-01').join('\n'),'x'.repeat(3301)].map(c=>input([stage('Stage','1',[1],c)])),
 ];
 for(const value of bad) assert.throws(()=>core.reviewPlan(value),e=>e.name==='PlanError'&&typeof e.field==='string',JSON.stringify(value));
 assert.doesNotThrow(()=>core.reviewPlan(input([stage('Leap','1',[0,1,2,3,4,5,6],'2000-02-29')],'2000-03-02')));
 assert.equal(core.reviewPlan(input([stage('Safe <script>','1')])).stages[0].label,'Safe <script>');
});
test('full backward search rejects date underflow and enforces one global 3660-day bound',()=>{
 assert.throws(()=>core.reviewPlan(input([stage('Stage','1',[0])],'2000-01-01')),/2000/);
 const sparse=Array.from({length:10},(_,i)=>stage('Stage '+i,'30',[1],Array.from({length:300},(_,j)=>new Date(Date.UTC(2098,0,1)-j*7*86400000).toISOString().slice(0,10)).join('\n')));
 // Every stage's exclusions differ so their delays accumulate over the entire chain.
 let cursor=Date.UTC(2099,11,31);
 for(const s of [...sparse].reverse()) {
  const exclusions=[];while(exclusions.length<300) {cursor-=86400000;if(new Date(cursor).getUTCDay()===1) exclusions.push(new Date(cursor).toISOString().slice(0,10));}
  s.closures=exclusions.join('\n');cursor-=30*7*86400000;
 }
 assert.throws(()=>core.reviewPlan(input(sparse,'2099-12-31')),/3,660/);
 const maximum=core.reviewPlan(input(Array.from({length:10},(_,i)=>stage('Stage '+i,'30',[0,1,2,3,4,5,6])),'2099-12-31'));
 assert.equal(maximum.stages.flatMap(s=>s.counted).length,300);
 assert.equal(maximum.stages.flatMap(s=>s.audit).length,300);
});
test('complete JSON and typed formula-protected CSV preserve full audit and exact labels',()=>{
 const p=core.reviewPlan({...input([stage('@Review','2')]),title:'=1+1'});
 assert.equal(typeof core.toJSON,'function');assert.equal(typeof core.toCSV,'function');
 assert.deepEqual(JSON.parse(core.toJSON(p)),p);
 const csv=core.toCSV(p);
 assert.match(csv,/^"RecordType","Project","Deadline"/);
 assert.match(csv,/"plan","'=1\+1"/);assert.match(csv,/"stage","'=1\+1","2026-12-07","1","'@Review"/);
 assert.match(csv,/"2026-12-06","skipped","non-working weekday"/);
 assert.equal(csv.split('\r\n').length,8);assert.equal(csv.endsWith('\r\n'),true);
});
test('ICS independently unfolds and parses counted-only transparent all-day notes with stable unique IDs',()=>{
 assert.equal(typeof core.toICS,'function');
 const title='Plan, semicolon; slash\\ '+ '😀'.repeat(25);
 const p=core.reviewPlan({...input([stage('Handoff; team, \\','2')],'2026-12-07'),title});
 const identity={id:'550e8400-e29b-41d4-a716-446655440000',stamp:'20261203T010203Z'};
 const ics=core.toICS(p,identity);
 assert.equal(ics,core.toICS(p,identity));assert.equal(ics.endsWith('\r\n'),true);
 for(const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line)<=75);
 assert.equal(ics.replaceAll('\r\n','').includes('\n'),false);
 assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(ics)),ics);
 const unfolded=ics.replace(/\r\n[ \t]/g,'');
 assert.match(unfolded,/VERSION:2.0\r\n/);assert.match(unfolded,/PRODID:-\/\/System8\/\//);
 assert.doesNotMatch(unfolded,/(?:METHOD|ATTENDEE|ORGANIZER|TRIGGER|BEGIN:VALARM|TZID):/);
 const events=unfolded.split('BEGIN:VEVENT\r\n').slice(1).map(e=>Object.fromEntries(e.split('END:VEVENT')[0].trim().split('\r\n').map(line=>{const colon=line.indexOf(':');return [line.slice(0,colon),line.slice(colon+1)];})));
 assert.equal(events.length,2);assert.equal(new Set(events.map(e=>e.UID)).size,2);
 assert.deepEqual(events.map(e=>e['DTSTART;VALUE=DATE']),['20261203','20261204']);
 assert.deepEqual(events.map(e=>e['DTEND;VALUE=DATE']),['20261204','20261205']);
 for(const e of events){assert.equal(e.TRANSP,'TRANSPARENT');assert.equal(e.DTSTAMP,identity.stamp);assert.match(e.SUMMARY,/Plan\\, semicolon\\; slash\\\\ /);assert.match(e.DESCRIPTION,/Deadline 2026-12-07 is not included/);}
 assert.notEqual(ics,core.toICS(p,{...identity,id:'650e8400-e29b-41d4-a716-446655440000'}));
 assert.throws(()=>core.toICS(p,{id:'x\r\nATTENDEE:evil',stamp:identity.stamp}));
});
export {stage,input};

test('independent calendar oracle verifies sequential calendars and every boundary day across deterministic variations',()=>{
 for(let k=0;k<80;k++) {
  const stages=Array.from({length:1+k%10},(_,i)=>stage('Stage '+i,String(1+(i+k)%7),[0,1,2,3,4,5,6].filter(d=>(d+i+k)%3===0),'2028-02-29\n2028-03-01'));
  const plan=core.reviewPlan(input(stages,'2028-03-20'));let boundary='2028-03-20';
  for(let i=stages.length-1;i>=0;i--) {
   const actual=plan.stages[i],s=stages[i];let date=new Date(boundary+'T12:00:00Z'),count=0,oracle=[];
   while(count<Number(s.days)) {date.setUTCDate(date.getUTCDate()-1);const key=date.toISOString().slice(0,10),reasons=[];if(!s.weekdays.includes(date.getUTCDay()))reasons.push('non-working weekday');if(s.closures.split('\n').includes(key))reasons.push('closure');if(!reasons.length)count++;oracle.unshift({date:key,counted:!reasons.length,reasons});}
   assert.equal(actual.boundary,boundary);assert.deepEqual(actual.audit,oracle);assert.deepEqual(actual.counted,oracle.filter(a=>a.counted).map(a=>a.date));boundary=actual.start;
  }
  assert.equal(plan.start,boundary);
 }
});
test('unknown fields and secrets are discarded; pathological values reject locally',()=>{
 const raw={...input(),token:'DO-NOT-EXPORT',stages:[{...stage(),secret:'DO-NOT-EXPORT'}]};
 assert.doesNotMatch(core.toJSON(core.reviewPlan(raw)),/DO-NOT-EXPORT|token|secret/);
 for(const bad of [null,{},[],{...input(),stages:[null]},{...input(),stages:[{...stage(),days:NaN}]},{...input(),stages:[{...stage(),closures:[]}]}])assert.throws(()=>core.reviewPlan(bad),{name:'PlanError'});
 const a=core.reviewPlan(input([stage('Stage','1',[1,2,3,4,5],'2026-12-04\n2026-12-04')]));assert.equal(a.stages[0].closures.length,1);assert.equal(a.start,'2026-12-03');
});
