import test from 'node:test';
import assert from 'node:assert/strict';
const coreURL=new URL('../public/tools/teams-attendance-segment/core.mjs',import.meta.url);
const fixture=(intervals=[['2026-11-29T10:00:00.0000001Z','2026-11-29T10:00:00.0000003Z']])=>({meetingStartDateTime:'2026-11-29T10:00:00Z',meetingEndDateTime:'2026-11-29T10:01:00Z',attendanceRecords:[{identity:{displayName:'Example record'},attendanceIntervals:intervals.map(([joinDateTime,leaveDateTime])=>({joinDateTime,leaveDateTime}))}]});
const run=async (data=fixture(),start='',end='')=>(await import(coreURL)).review(JSON.stringify(data),start,end);
test('strict complete single-report evidence rejects unsupported inputs safely',async()=>{
 const {review}=await import(coreURL);
 const reject=(data,pattern=/report|record|interval|timestamp|UTC|JSON|MiB|segment|day/i)=>assert.throws(()=>review(typeof data==='string'?data:JSON.stringify(data)),pattern);
 for(const bad of [null,[],{value:[fixture()]},{error:{message:'SECRET'}},{...fixture(),'@odata.nextLink':'SECRET'},{...fixture(),'attendanceRecords@odata.nextLink':null},{...fixture(),attendanceRecords:[]},{...fixture(),attendanceRecords:null},{...fixture(),attendanceRecords:Array(501).fill(fixture().attendanceRecords[0])}])reject(bad);
 reject('{SECRET');reject(' '.repeat(1048577));
 const invalidDates=['1999-12-31T10:00:00Z','2100-01-01T00:00:00Z','2026-02-29T10:00:00Z','2026-04-31T10:00:00Z','2026-11-29T24:00:00Z','2026-11-29T10:60:00Z','2026-11-29T10:00:60Z','2026-11-29T10:00Z','2026-11-29T10:00:00+00:00','2026-11-29T10:00:00.12345678Z',42];
 for(const d of invalidDates){const f=fixture();f.attendanceRecords[0].attendanceIntervals[0].joinDateTime=d;reject(f,/Record 1, interval 1/);}
 for(const intervals of [null,undefined,'SECRET',[null],[42],[{joinDateTime:'2026-11-29T10:00:02Z',leaveDateTime:'2026-11-29T10:00:01Z'}]]){const f=fixture();f.attendanceRecords[0].attendanceIntervals=intervals;reject(f,/Record 1/);}
 const p=fixture();p.attendanceRecords[0]['attendanceIntervals@odata.nextLink']='SECRET';reject(p,/Record 1/);
 for(const changes of [{meetingEndDateTime:'2026-11-29T10:00:00Z'},{meetingEndDateTime:'2026-12-07T10:00:00Z'}])reject({...fixture(),...changes});
 const tooMany=fixture();tooMany.attendanceRecords[0].attendanceIntervals=Array(10001).fill(tooMany.attendanceRecords[0].attendanceIntervals[0]);reject(tooMany);
 const noCount=fixture();noCount.totalParticipantCount=999;assert.equal(review(JSON.stringify(noCount)).rows.length,1);
});
test('selected segment unions touching/overlapping spans and exposes exact boundary gaps and outside evidence',async()=>{
 const f=fixture([['2026-11-29T09:59:55Z','2026-11-29T10:00:12Z'],['2026-11-29T10:00:11Z','2026-11-29T10:00:15Z'],['2026-11-29T10:00:15Z','2026-11-29T10:00:20Z'],['2026-11-29T10:00:25.0000001Z','2026-11-29T10:00:28Z'],['2026-11-29T10:00:40Z','2026-11-29T10:00:40Z']]);
 const r=await run(f,'2026-11-29T10:00:10Z','2026-11-29T10:00:30Z'),row=r.rows[0];
 assert.equal(r.segment.seconds,'20');assert.equal(row.connectedSeconds,'12.9999999');assert.equal(row.uncoveredSeconds,'7.0000001');assert.equal(row.overlapExcessSeconds,'1');assert.equal(row.sourceIntervalCount,5);assert.equal(row.clippedIntervalCount,4);assert.equal(row.outsideSegmentIntervalCount,1);assert.equal(row.outsideReportIntervalCount,1);
 assert.deepEqual(row.uncoveredSpans.map(s=>[s.start,s.end,s.seconds]),[['2026-11-29T10:00:20Z','2026-11-29T10:00:25.0000001Z','5.0000001'],['2026-11-29T10:00:28Z','2026-11-29T10:00:30Z','2']]);
 assert.equal(row.originalSpans[0].start,'2026-11-29T09:59:55Z');assert.equal(row.clippedSpans[0].start,'2026-11-29T10:00:10Z');assert.equal(row.unionSpans.length,2);
 const beginning=await run(fixture([['2026-11-29T10:00:10Z','2026-11-29T10:00:20Z']]));assert.equal(beginning.rows[0].uncoveredSpans[0].seconds,'10');
 const {review}=await import(coreURL);
 for(const [a,b] of [['2026-11-29T10:00:10Z',''],['','2026-11-29T10:00:20Z'],['2026-11-29T09:00:00Z','2026-11-29T10:00:00Z'],['2026-11-29T10:00:30Z','2026-11-29T10:00:20Z'],['2026-11-29T10:00:20Z','2026-11-29T10:00:20Z'],['2026-11-29T10:00:20Z','2026-11-29T10:02:00Z']])assert.throws(()=>review(JSON.stringify(f),a,b),/segment/i);
});
test('missing endpoints make the whole record unavailable without hiding malformed known evidence',async()=>{
 for(const intervals of [[],[{joinDateTime:null,leaveDateTime:'2026-11-29T10:00:10Z'}],[{joinDateTime:'2026-11-29T10:00:10Z'}]]){
  const f=fixture();f.attendanceRecords[0].attendanceIntervals=intervals;const row=(await run(f)).rows[0];assert.equal(row.status,'unavailable');assert.match(row.reason,/empty|missing/i);for(const key of ['connectedSeconds','uncoveredSeconds','overlapExcessSeconds','uncoveredSpans','unionSpans'])assert.equal(row[key],undefined);
 }
 const f=fixture();f.attendanceRecords[0].attendanceIntervals.push({joinDateTime:null,leaveDateTime:'SECRET'});await assert.rejects(run(f),/Record 1, interval 2/);
 const knownZero=(await run(fixture([['2026-11-29T09:00:00Z','2026-11-29T09:01:00Z'],['2026-11-29T10:00:15Z','2026-11-29T10:00:15Z']]))).rows[0];assert.equal(knownZero.status,'available');assert.equal(knownZero.connectedSeconds,'0');assert.equal(knownZero.uncoveredSeconds,'60');assert.equal(knownZero.uncoveredSpans.length,1);
});
test('separate source records and allowlisted exports discard arbitrary metadata and guard CSV formulas',async()=>{
 const {exportJSON,exportCSV}=await import(coreURL);const f=fixture();
 f.secret='SECRET';f.attendanceRecords[0].id='SECRET';f.attendanceRecords[0].emailAddress='SECRET';f.attendanceRecords[0].identity.displayName='\u0000\u202e=HYPERLINK("x")'+ 'a'.repeat(300);f.attendanceRecords[0].attendanceIntervals[0].engagement='SECRET';f.attendanceRecords.push(structuredClone(f.attendanceRecords[0]));
 const r=await run(f);assert.equal(r.rows.length,2);assert.deepEqual(r.rows.map(x=>x.recordNumber),[1,2]);assert.equal(r.rows[0].displayName.length,200);assert.ok(!/[\u0000\u202e]/u.test(r.rows[0].displayName));
 const json=exportJSON(r);assert.ok(!json.includes('SECRET'));assert.equal(JSON.parse(json).version,'1.0.0');assert.equal(JSON.parse(json).rows[0].originalSpans[0].seconds,'0.0000002');const csv=exportCSV(r);assert.match(csv,/"'=HYPERLINK/);assert.match(csv,/connected_seconds/);assert.equal(csv.split('\r\n').length,4);
 const omitted=fixture();delete omitted.attendanceRecords[0].identity;assert.equal((await run(omitted)).rows[0].displayName,'');
});
test('timestamp tokens reject trailing whitespace and unavailable evidence still discloses known outside endpoints',async()=>{
 const f=fixture();f.attendanceRecords[0].attendanceIntervals[0].joinDateTime+='\n';await assert.rejects(run(f),/Record 1, interval 1/);
 const incomplete=fixture();incomplete.attendanceRecords[0].attendanceIntervals=[{joinDateTime:'2026-11-29T09:00:00Z',leaveDateTime:null},intervalFrom('2026-11-29T09:00:00Z','2026-11-29T09:01:00Z')];
 const row=(await run(incomplete)).rows[0];assert.equal(row.status,'unavailable');assert.equal(row.originalSpans[0].outsideReport,true);assert.equal(row.originalSpans[1].outsideReport,true);assert.equal(row.outsideReportIntervalCount,undefined);
});
function intervalFrom(joinDateTime,leaveDateTime){return {joinDateTime,leaveDateTime};}
test('one supplied record preserves 100ns precision and serializes safely',async()=>{
 const r=await run();assert.equal(r.rows[0].connectedSeconds,'0.0000002');assert.equal(r.segment.seconds,'60');assert.equal(r.rows[0].recordNumber,1);assert.doesNotThrow(()=>JSON.stringify(r));
});
