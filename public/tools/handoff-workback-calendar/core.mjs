// All calculations use date-only Gregorian values; UTC is arithmetic, not a user timezone.
const DAY=86400000;
const iso=n=>new Date(n).toISOString().slice(0,10);
export class PlanError extends Error {
 constructor(message,field) { super(message);this.name='PlanError';this.field=field; }
}
const fail=(message,field)=>{throw new PlanError(message,field);};
function validDate(value,field) {
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||iso(Date.parse(value+'T00:00:00Z'))!==value) fail('Use a real date in YYYY-MM-DD, years 2000–2099. No spaces or repairs.',field);
 return value;
}
function label(value,field) {
 if(typeof value!=='string'||value.length<1||value.length>80||value!==value.trim()||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) fail('Enter 1–80 characters without edge spaces, control or invisible format characters.',field);
 return value;
}
function validate(input) {
 if(!input||typeof input!=='object') fail('Enter a project and stages.','title');
 const title=label(input.title,'title'),deadline=validDate(input.deadline,'deadline');
 if(!Array.isArray(input.stages)||input.stages.length<1||input.stages.length>10) fail('Use 1–10 stages.','stages');
 const stages=input.stages.map((s,i)=>{
  const field='stage-'+i;
  if(!s||typeof s!=='object') fail('Enter a stage.',field+'-label');
  const name=label(s.label,field+'-label');
  if(!['number','string'].includes(typeof s.days)||! /^(?:[1-9]|[12]\d|30)$/.test(String(s.days))) fail('Working days must be an integer from 1–30, without spaces or leading zeros.',field+'-days');
  if(!Array.isArray(s.weekdays)||s.weekdays.length<1||s.weekdays.length>7||new Set(s.weekdays).size!==s.weekdays.length||s.weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)) fail('Choose at least one working weekday.',field+'-weekdays');
  if(typeof s.closures!=='string'||s.closures.length>3299) fail('Use at most 300 closure dates, one per line (3,299 characters).',field+'-closures');
  const closures=s.closures===''?[]:s.closures.split('\n');
  if(closures.length>300) fail('Use at most 300 closure dates.',field+'-closures');
  closures.forEach(d=>validDate(d,field+'-closures'));
  return {label:name,days:Number(s.days),weekdays:[...s.weekdays].sort(),closures:[...new Set(closures)].sort()};
 });
 if(stages.reduce((n,s)=>n+s.days,0)>300) fail('Use at most 300 allocated working days.','stages');
 return {title,deadline,stages};
}
export function reviewPlan(raw) {
 const input=validate(raw);
 let boundary=input.deadline;
 const stages=[];let searched=0;
 for (const s of [...input.stages].reverse()) {
  let cursor=Date.parse(boundary+'T00:00:00Z'),counted=[],audit=[];
  while (counted.length<Number(s.days)) {
   if(++searched>3660) fail('The complete chain exceeds the 3,660-calendar-day search limit. Reduce days or closures.','deadline');
   cursor-=DAY;
   if(cursor<Date.UTC(2000,0,1)) fail('The chain would start before 2000-01-01. Choose a later deadline or reduce working days.','deadline');
   const date=iso(cursor),reasons=[];
   if (!s.weekdays.includes(new Date(cursor).getUTCDay())) reasons.push('non-working weekday');
   if (s.closures.includes(date)) reasons.push('closure');
   if (!reasons.length) counted.unshift(date);
   audit.unshift({date,counted:!reasons.length,reasons});
  }
  stages.unshift({...s,days:Number(s.days),boundary,start:counted[0],end:counted.at(-1),counted,audit});boundary=counted[0];
 }
 return {schemaVersion:1,toolVersion:'1.0.0',title:input.title,deadline:input.deadline,start:boundary,stages};
}
export const toJSON=plan=>JSON.stringify(plan,null,2)+'\n';
export function toCSV(plan) {
 const headers=['RecordType','Project','Deadline','StageOrder','Stage','WorkingDays','Weekdays','Closures','Boundary','Date','Disposition','Reasons','ToolVersion','SchemaVersion'];
 const base=[plan.title,plan.deadline],version=[plan.toolVersion,plan.schemaVersion];
 const rows=[headers,['plan',...base,'','','','','','',plan.start,'','',...version]];
 plan.stages.forEach((s,i)=>{
  const prefix=[...base,i+1,s.label,s.days,JSON.stringify(s.weekdays),JSON.stringify(s.closures),s.boundary];
  rows.push(['stage',...prefix,'','','',...version]);
  for(const a of s.audit) rows.push(['date',...prefix,a.date,a.counted?'counted':'skipped',a.reasons.join('; '),...version]);
 });
 const cell=value=>{let text=String(value);if(/^[=+\-@\t\r\n]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 return rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
const escapeText=text=>text.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(';','\\;').replaceAll(',','\\,');
function foldLine(text) {
 const encoder=new TextEncoder();let line='',octets=0;const lines=[];
 for(const cp of text) {
  const size=encoder.encode(cp).length;
  if(octets+size>75){lines.push(line);line=' ';octets=1;}
  line+=cp;octets+=size;
 }
 lines.push(line);return lines.join('\r\n');
}
export function toICS(plan,identity) {
 if(!identity||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(identity.id)||! /^20\d{6}T\d{6}Z$/.test(identity.stamp)) throw new Error('A calendar export identity is required.');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//System8//Handoff Workback Calendar 1.0.0//EN','CALSCALE:GREGORIAN'];
 plan.stages.forEach((s,i)=>s.counted.forEach(date=>{
  lines.push('BEGIN:VEVENT',`UID:${identity.id}-${i+1}-${date}@system8.local`,`DTSTAMP:${identity.stamp}`,
   'DTSTART;VALUE=DATE:'+date.replaceAll('-',''),'DTEND;VALUE=DATE:'+iso(Date.parse(date+'T00:00:00Z')+DAY).replaceAll('-',''),
   'SUMMARY:'+escapeText(`${plan.title} — ${s.label}`),
   'DESCRIPTION:'+escapeText(`System8 Handoff Workback Calendar 1.0.0\nStage ${i+1}: ${s.label}\nWorking date ${date}; ${s.days} allocated working days.\nStage boundary ${s.boundary} is not counted.\nDeadline ${plan.deadline} is not included.\nPlanning note only; no hours, capacity or availability check.`),
   'TRANSP:TRANSPARENT','END:VEVENT');
 }));
 lines.push('END:VCALENDAR');return lines.map(foldLine).join('\r\n')+'\r\n';
}
