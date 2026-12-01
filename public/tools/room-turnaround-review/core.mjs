export const VERSION = '1.0.0';
export const HEADER = 'Room,EventId,StartUtc,EndUtc,SetupMinutes,ResetMinutes';
export const MAX_BYTES = 1048576;
const MINUTE = 60000;
const utc = ms => new Date(ms).toISOString().slice(0,16)+'Z';
const fail = message => { throw new Error(message); };

// Strict single-physical-line CSV: quoted commas and doubled quotes, no multiline labels.
function fields(line, sourceRow) {
 const result=[]; let value='',state='start';
 for(const ch of line) {
  if(state==='quoted') { if(ch==='"') state='closed'; else value+=ch; }
  else if(state==='closed') {
   if(ch==='"') { value+='"';state='quoted'; }
   else if(ch===',') { result.push(value);value='';state='start'; }
   else fail(`Row ${sourceRow}: invalid CSV after closing quote.`);
  } else if(ch===',') { result.push(value);value='';state='start'; }
  else if(ch==='"') { if(state!=='start') fail(`Row ${sourceRow}: invalid CSV quote.`);state='quoted'; }
  else { value+=ch;state='plain'; }
 }
 if(state==='quoted') fail(`Row ${sourceRow}: unclosed CSV quote.`);
 result.push(value);return result;
}
function label(value,name,row) {
 if(!value || value.length>128 || value!==value.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) fail(`Row ${row}: ${name} must be 1–128 characters, without edge whitespace, controls or invisible format characters. Labels are not repaired.`);
 return value;
}
function timestamp(value,name,row) {
 if(!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(value)) fail(`Row ${row}: ${name} needs exact YYYY-MM-DDTHH:mmZ, years 2000–2099.`);
 const time=Date.parse(value);
 if(!Number.isFinite(time) || utc(time)!==value) fail(`Row ${row}: ${name} is not a valid UTC date and minute.`);
 return time;
}
function minutes(value,name,row) {
 if(!/^(0|[1-9]\d{0,3})$/.test(value) || Number(value)>1440) fail(`Row ${row}: ${name} must be a canonical integer 0–1440.`);
 return Number(value);
}
function phases(row) {
 return [['setup',row.occupiedStartUtc,row.startUtc],['meeting',row.startUtc,row.endUtc],['reset',row.endUtc,row.occupiedEndUtc]].map(([name,start,end])=>({name,start:Date.parse(start),end:Date.parse(end)}));
}
function intersection(startA,endA,startB,endB) {
 const start=Math.max(startA,startB),end=Math.min(endA,endB);
 return end>start ? {startUtc:utc(start),endUtc:utc(end),minutes:(end-start)/MINUTE} : null;
}
export function reviewSchedule(text, acknowledged) {
 if(acknowledged!==true) fail('Acknowledge the supplied-occurrence scope before reviewing.');
 const rows=parseSchedule(text),conflicts=[];
 // Prepare the fixed phase partition once per row, not once per pair.
 const prepared=rows.map(row=>({row,intervals:phases(row)}));
 for(let i=0;i<prepared.length;i++) for(let j=i+1;j<prepared.length;j++) {
  const {row:a,intervals:aPhases}=prepared[i],{row:b,intervals:bPhases}=prepared[j];
  if(a.room!==b.room) continue;
  const occupied=intersection(aPhases[0].start,aPhases[2].end,bPhases[0].start,bPhases[2].end);
  if(!occupied) continue;
  if(conflicts.length===10000) fail('More than 10,000 conflict pairs. No report or partial exports were produced. Split the supplied schedule by room or explicitly bounded period; keep boundary buffers.');
  const intersections=[];
  for(const x of aPhases) for(const y of bPhases) {
   const overlap=intersection(x.start,x.end,y.start,y.end);
   if(overlap) intersections.push({aPhase:x.name,bPhase:y.name,...overlap});
  }
  intersections.sort((x,y)=>x.startUtc.localeCompare(y.startUtc));
  const kind=intersections.some(p=>p.aPhase==='meeting'&&p.bPhase==='meeting') ? 'meeting-overlap' : 'buffer-only';
  conflicts.push({pairId:conflicts.length+1,room:a.room,aSourceRow:a.sourceRow,bSourceRow:b.sourceRow,aEventId:a.eventId,bEventId:b.eventId,kind,...occupied,phases:intersections});
 }
 const meetingOverlapPairs=conflicts.filter(c=>c.kind==='meeting-overlap').length;
 return {rows,conflicts,summary:{rows:rows.length,rooms:new Set(rows.map(r=>r.room)).size,conflictPairs:conflicts.length,meetingOverlapPairs,bufferOnlyPairs:conflicts.length-meetingOverlapPairs}};
}
export const LIMITATIONS = 'Supplied individual active expanded occurrences only; unknown calendar completeness. Not live calendar availability, recurrence/status analysis, staffing, booking action or approval. Touching half-open intervals do not overlap. Pair minutes must not be summed as room downtime. Acquisition is separately authorized.';
export function toJSON(report) {
 return JSON.stringify({tool:'room-turnaround-review',schemaVersion:1,toolVersion:VERSION,scopeAcknowledged:true,limitations:LIMITATIONS,...report},null,2);
}
const CSV_COLUMNS=['RecordType','SchemaVersion','ToolVersion','SourceRow','Room','EventId','StartUtc','EndUtc','SetupMinutes','ResetMinutes','OccupiedStartUtc','OccupiedEndUtc','PairId','ASourceRow','BSourceRow','AEventId','BEventId','Kind','Minutes','APhase','BPhase','Note'];
function csvCell(value) {
 let text=String(value??'');
 // Prefix formula triggers and apostrophes; JSON remains the exact-label handoff.
 if(/^[\s]*[=+\-@']/.test(text)) text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
export function toCSV(report) {
 const records=[{RecordType:'metadata',Note:LIMITATIONS}, {RecordType:'summary',Note:JSON.stringify(report.summary)}];
 for(const r of report.rows) records.push({RecordType:'row',SourceRow:r.sourceRow,Room:r.room,EventId:r.eventId,StartUtc:r.startUtc,EndUtc:r.endUtc,SetupMinutes:r.setupMinutes,ResetMinutes:r.resetMinutes,OccupiedStartUtc:r.occupiedStartUtc,OccupiedEndUtc:r.occupiedEndUtc});
 for(const c of report.conflicts) {
  const base={Room:c.room,PairId:c.pairId,ASourceRow:c.aSourceRow,BSourceRow:c.bSourceRow,AEventId:c.aEventId,BEventId:c.bEventId,Kind:c.kind};
  records.push({RecordType:'pair',...base,StartUtc:c.startUtc,EndUtc:c.endUtc,Minutes:c.minutes});
  for(const p of c.phases) records.push({RecordType:'phase',...base,StartUtc:p.startUtc,EndUtc:p.endUtc,Minutes:p.minutes,APhase:p.aPhase,BPhase:p.bPhase});
 }
 return [CSV_COLUMNS.map(csvCell).join(','),...records.map(r=>CSV_COLUMNS.map(k=>csvCell(k==='SchemaVersion'?1:k==='ToolVersion'?VERSION:r[k])).join(','))].join('\r\n')+'\r\n';
}
export function parseSchedule(text) {
 if(typeof text!=='string') fail('CSV must be text.');
 if(!text.isWellFormed()) fail('CSV contains invalid Unicode.');
 if(new TextEncoder().encode(text).length>MAX_BYTES) fail('CSV exceeds 1 MiB. Split the supplied schedule.');
 const lines=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').split('\n');
 if(lines.at(-1)==='') lines.pop();
 if(lines[0]!==HEADER) fail(`Use the exact CSV header: ${HEADER}`);
 if(lines.length<2 || lines.length>501) fail('Supply 1–500 data rows. Split the schedule explicitly if larger.');
 const seen=new Map();
 return lines.slice(1).map((line,i)=>{
  const sourceRow=i+2;
  if(line.includes('\r')) fail(`Row ${sourceRow}: CSV requires LF or CRLF line endings.`);
  const cells=fields(line,sourceRow);
  if(cells.length!==6) fail(`Row ${sourceRow}: expected exactly 6 columns.`);
  const [rawRoom,rawEvent,startUtc,endUtc,setup,reset]=cells;
  const room=label(rawRoom,'Room',sourceRow),eventId=label(rawEvent,'EventId',sourceRow);
  const key=JSON.stringify([room,eventId]);
  if(seen.has(key)) fail(`Row ${sourceRow}: duplicate (Room,EventId), first at row ${seen.get(key)}.`);
  seen.set(key,sourceRow);
  const start=timestamp(startUtc,'StartUtc',sourceRow),end=timestamp(endUtc,'EndUtc',sourceRow);
  if(end<=start) fail(`Row ${sourceRow}: EndUtc must be after StartUtc.`);
  if(end-start>7*24*60*MINUTE) fail(`Row ${sourceRow}: meeting must be at most 7 days.`);
  const setupMinutes=minutes(setup,'SetupMinutes',sourceRow),resetMinutes=minutes(reset,'ResetMinutes',sourceRow);
  return {sourceRow,room,eventId,startUtc,endUtc,setupMinutes,resetMinutes,occupiedStartUtc:utc(start-setupMinutes*MINUTE),occupiedEndUtc:utc(end+resetMinutes*MINUTE)};
 });
}
