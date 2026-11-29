const SECOND=10000000n, MAX_DURATION=604800n*SECOND;
const own=(o,k)=>Object.hasOwn(o,k);
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
function fail(message){throw Error(message);}
function ticks(value,where){
 const m=typeof value==='string'&&/^(20\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,7}))?Z$/.exec(value);
 if(!m)fail(`${where}: use an exact UTC timestamp, 2000–2099, with seconds and up to seven fractional digits (Z, no offset).`);
 const [year,month,day,hour,minute,second]=m.slice(1,7).map(Number);
 const ms=Date.UTC(year,month-1,day,hour,minute,second),d=new Date(ms);
 if(d.getUTCFullYear()!==year||d.getUTCMonth()!==month-1||d.getUTCDate()!==day||hour>23||minute>59||second>59)fail(`${where}: invalid calendar timestamp. Check the UTC date and time.`);
 return BigInt(ms)*10000n+BigInt((m[7]||'').padEnd(7,'0'));
}
function seconds(value){const whole=value/SECOND,fraction=(value%SECOND).toString().padStart(7,'0').replace(/0+$/,'');return whole.toString()+(fraction?'.'+fraction:'');}
function parse(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>1048576)fail('Use JSON of at most 1 MiB UTF-8.');
 let data;try{data=JSON.parse(text.replace(/^\uFEFF/,''));}catch{fail('Invalid JSON. Supply one expanded meetingAttendanceReport object, not a CSV or collection response.');}
 if(!object(data)||own(data,'error')||own(data,'value'))fail('Supply one expanded meetingAttendanceReport object, not a Graph error or collection envelope.');
 if(own(data,'@odata.nextLink')||own(data,'attendanceRecords@odata.nextLink'))fail('Report is paginated or incomplete. Obtain the complete expanded attendanceRecords evidence first.');
 const start=ticks(data.meetingStartDateTime,'Report start'),end=ticks(data.meetingEndDateTime,'Report end');
 if(end<=start||end-start>MAX_DURATION)fail('Report must have a positive elapsed duration of at most 7 days.');
 if(!Array.isArray(data.attendanceRecords)||!data.attendanceRecords.length||data.attendanceRecords.length>500)fail('Report requires an explicit attendanceRecords array with 1–500 records.');
 let count=0;
 const records=data.attendanceRecords.map((r,i)=>{
  const where=`Record ${i+1}`;
  if(!object(r)||own(r,'attendanceIntervals@odata.nextLink')||!Array.isArray(r.attendanceIntervals))fail(`${where}: supply a complete explicit attendanceIntervals array, without pagination.`);
  count+=r.attendanceIntervals.length;if(count>10000)fail('Report exceeds 10,000 source intervals.');
  const spans=r.attendanceIntervals.map((v,j)=>{
   const at=`${where}, interval ${j+1}`;
   if(!object(v))fail(`${at}: expected an interval object.`);
   const a=v.joinDateTime==null?null:ticks(v.joinDateTime,at+' join'),b=v.leaveDateTime==null?null:ticks(v.leaveDateTime,at+' leave');
   if(a!==null&&b!==null&&b<a)fail(`${at}: leave precedes join. Correct the source evidence.`);
   return {start:a,end:b};
  });
  const displayName=typeof r.identity?.displayName==='string'?[...r.identity.displayName.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,'').trim()].slice(0,200).join(''):'';
  return {spans,displayName};
 });return {data,start,end,records};
}
function timestamp(t){const base=new Date(Number(t/10000n)).toISOString().slice(0,19),fraction=(t%SECOND).toString().padStart(7,'0').replace(/0+$/,'');return base+(fraction?'.'+fraction:'')+'Z';}
function span(a,b){return {start:timestamp(a),end:timestamp(b),seconds:seconds(b-a)};}
function analyze(r,index,a,b,reportStart,reportEnd){
 const base={recordNumber:index+1,displayName:r.displayName,sourceIntervalCount:r.spans.length};
 const missing=r.spans.findIndex(s=>s.start===null||s.end===null);
 if(!r.spans.length||missing!==-1)return {...base,status:'unavailable',reason:!r.spans.length?'Empty attendanceIntervals array.':`Missing join or leave endpoint at interval ${missing+1}.`,originalSpans:r.spans.map((s,i)=>({intervalNumber:i+1,start:s.start===null?null:timestamp(s.start),end:s.end===null?null:timestamp(s.end),outsideReport:(s.start!==null&&(s.start<reportStart||s.start>reportEnd))||(s.end!==null&&(s.end<reportStart||s.end>reportEnd))}))};
 const originalSpans=r.spans.map((s,i)=>({...span(s.start,s.end),intervalNumber:i+1,outsideReport:s.start<reportStart||s.end>reportEnd}));
 const clipped=r.spans.map((s,i)=>({start:s.start>a?s.start:a,end:s.end<b?s.end:b,intervalNumber:i+1})).filter(s=>s.end>s.start);
 const sorted=clipped.slice().sort((x,y)=>x.start<y.start?-1:x.start>y.start?1:0),union=[];
 for(const s of sorted){const last=union.at(-1);if(last&&s.start<=last.end){if(s.end>last.end)last.end=s.end;}else union.push({start:s.start,end:s.end});}
 const gaps=[];let cursor=a,connected=0n,sum=0n;
 for(const s of clipped)sum+=s.end-s.start;
 for(const s of union){if(cursor<s.start)gaps.push(span(cursor,s.start));connected+=s.end-s.start;cursor=s.end;}
 if(cursor<b)gaps.push(span(cursor,b));
 return {...base,status:'available',connectedSeconds:seconds(connected),uncoveredSeconds:seconds(b-a-connected),overlapExcessSeconds:seconds(sum-connected),sourceIntervalCount:r.spans.length,clippedIntervalCount:clipped.length,outsideSegmentIntervalCount:r.spans.filter(s=>s.end<=a||s.start>=b).length,outsideReportIntervalCount:originalSpans.filter(s=>s.outsideReport).length,originalSpans,clippedSpans:clipped.map(s=>({...span(s.start,s.end),intervalNumber:s.intervalNumber})),unionSpans:union.map(s=>span(s.start,s.end)),uncoveredSpans:gaps};
}
export function review(text,segmentStart='',segmentEnd=''){
 const {start,end,records}=parse(text);
 if((segmentStart==='')!==(segmentEnd===''))fail('Segment: enter both UTC bounds, or leave both blank for the whole report.');
 const a=segmentStart===''?start:ticks(segmentStart,'Segment start'),b=segmentEnd===''?end:ticks(segmentEnd,'Segment end');
 if(a<start||b>end||b<=a||b-a>MAX_DURATION)fail('Segment must be inside the report with a positive elapsed duration of at most 7 days.');
 return {version:'1.0.0',evidence:'Supplied complete interval evidence confirmed by the reviewer; labels do not identify unique humans. Not proof of complete tenant data or engagement.',report:span(start,end),segment:span(a,b),rows:records.map((r,i)=>analyze(r,i,a,b,start,end))};
}
export function exportJSON(result){return JSON.stringify(result,null,2);}
function csvCell(value){let s=String(value??'');if(/^\s*[=+\-@]/u.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function exportCSV(result){
 const fields=['record_number','display_name','status','reason','connected_seconds','uncovered_seconds','overlap_excess_seconds','source_intervals','clipped_intervals','outside_segment_intervals','outside_report_intervals','segment_start_utc','segment_end_utc'];
 const rows=result.rows.map(r=>[r.recordNumber,r.displayName,r.status,r.reason,r.connectedSeconds,r.uncoveredSeconds,r.overlapExcessSeconds,r.sourceIntervalCount,r.clippedIntervalCount,r.outsideSegmentIntervalCount,r.outsideReportIntervalCount,result.segment.start,result.segment.end]);
 return [fields,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
