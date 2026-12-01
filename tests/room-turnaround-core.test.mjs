import test from 'node:test';
import assert from 'node:assert/strict';
// Optional import makes the initial RED an explicit missing-behavior assertion.
const core = await import('../public/tools/room-turnaround-review/core.mjs').catch(e => { if(e.code==='ERR_MODULE_NOT_FOUND') return {}; throw e; });
const header='Room,EventId,StartUtc,EndUtc,SetupMinutes,ResetMinutes';
const row=(room='North',id='A',start='2026-12-01T09:00Z',end='2026-12-01T10:00Z',setup='10',reset='15')=>[room,id,start,end,setup,reset].join(',');
const csv=(...rows)=>[header,...rows].join('\n');
test('strict schema, bounds, identity and minute UTC validation fail closed',()=>{
 const invalid=[['',/header/i],[header,/1–500/],[csv(row()).replace('Room,','room,'),/header/i],[csv(row())+'\n',null],
 [csv(row(' North')),/Row 2.*Room/],[csv(row('North ')),/Room/],[csv(row('')), /Room/],[csv(row('a'.repeat(129))),/Room/],
 [csv(row('a\t')),/Room/],[csv(row('a\u202e')),/Room/],[csv(row('North','')), /EventId/],[csv(row('North','a'.repeat(129))), /EventId/],
 [csv(row(),row()),/Row 3.*duplicate/i],[csv(row('North','A','2026-02-30T09:00Z')),/StartUtc/],
 ...['1999-12-01T09:00Z','2100-01-01T09:00Z','2026-12-01T09:00:00Z','2026-12-01T09:00+00:00','2026-12-01T24:00Z',' 2026-12-01T09:00Z'].map(s=>[csv(row('N','A',s)),/StartUtc/]),
 [csv(row('N','A',undefined,'2026-12-01T09:00Z')),/EndUtc/],[csv(row('N','A',undefined,'2026-12-08T09:01Z')),/7 days/],
 ...['-1','1441','1.5',' 1','1 ','01','1e2',''].map(s=>[csv(row('N','A',undefined,undefined,s)),/SetupMinutes/]),
 [csv(row('N','A',undefined,undefined,'0','-1')),/ResetMinutes/],
 [csv(row())+'\n\n',/Row 3/],[csv(row())+',extra',/6 columns/],[csv(row())+'\r',/CSV/],
 [csv('"North,A,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0'),/CSV/],
 [csv('"North"x,A,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0'),/CSV/],
 ['x'.repeat(1048577),/1 MiB/],[csv(...Array.from({length:501},(_,i)=>row('N',String(i)))),/1–500/],
 [csv(row('N','A\ud800')),/Unicode/]];
 for(const [text,pattern] of invalid) if(pattern)assert.throws(()=>core.parseSchedule(text),pattern,JSON.stringify(text).slice(0,100));
 const parsed=core.parseSchedule(csv('"North, "+"",A,2026-12-01T09:00Z,2026-12-01T10:00Z,0,0').replace('"North, "+""','"North, ""quoted"""'));
 assert.equal(parsed[0].room,'North, "quoted"');
 assert.equal(core.parseSchedule(csv(row('N','A'),row('n','A'),row('N','a'))).length,3);
 assert.equal(core.parseSchedule(csv(row('N','A','2024-02-29T00:00Z','2024-03-07T00:00Z','1440','1440')))[0].resetMinutes,1440);
 assert.equal(core.parseSchedule(csv(...Array.from({length:500},(_,i)=>row('N',String(i))))).length,500);
 assert.throws(()=>core.parseSchedule(csv(row('N\nA'))),/CSV|columns/);
});
test('all same-room occupied pairs include nested/nonadjacent phases but exclude touching',()=>{
 assert.equal(typeof core.reviewSchedule,'function','reviewSchedule must exist');
 const input=csv(row('N','long','2026-12-01T09:00Z','2026-12-01T12:00Z','0','0'),row('N','nested','2026-12-01T09:30Z','2026-12-01T10:00Z','15','15'),row('N','later','2026-12-01T11:00Z','2026-12-01T11:30Z','0','0'),row('N','touch','2026-12-01T12:00Z','2026-12-01T13:00Z','0','0'),row('n','separate','2026-12-01T09:00Z','2026-12-01T12:00Z','0','0'));
 assert.throws(()=>core.reviewSchedule(input,false),/acknowledge/i);
 const report=core.reviewSchedule(input,true);
 assert.equal(report.rows.length,5);assert.equal(report.conflicts.length,2);
 assert.deepEqual(report.summary,{rows:5,rooms:2,conflictPairs:2,meetingOverlapPairs:2,bufferOnlyPairs:0});
 assert.deepEqual(report.conflicts[0],{pairId:1,room:'N',aSourceRow:2,bSourceRow:3,aEventId:'long',bEventId:'nested',kind:'meeting-overlap',startUtc:'2026-12-01T09:15Z',endUtc:'2026-12-01T10:15Z',minutes:60,phases:[
 {aPhase:'meeting',bPhase:'setup',startUtc:'2026-12-01T09:15Z',endUtc:'2026-12-01T09:30Z',minutes:15},
 {aPhase:'meeting',bPhase:'meeting',startUtc:'2026-12-01T09:30Z',endUtc:'2026-12-01T10:00Z',minutes:30},
 {aPhase:'meeting',bPhase:'reset',startUtc:'2026-12-01T10:00Z',endUtc:'2026-12-01T10:15Z',minutes:15}]});
 const buffer=core.reviewSchedule(csv(row('N','A'),row('N','B','2026-12-01T10:00Z','2026-12-01T11:00Z','10','0')),true).conflicts[0];
 assert.equal(buffer.kind,'buffer-only');assert.equal(buffer.minutes,25);
 assert.deepEqual(buffer.phases.map(p=>[p.aPhase,p.bPhase,p.minutes]),[['meeting','setup',10],['reset','meeting',15]]);
 assert.equal(core.reviewSchedule(csv(row('N','A',undefined,undefined,'0','0'),row('N','B','2026-12-01T10:00Z','2026-12-01T11:00Z','0','0')),true).conflicts.length,0);
});
test('dense schedules fail closed at 10,000 conflict pairs',()=>{
 const dense=Array.from({length:142},(_,i)=>row('N',String(i)));
 assert.throws(()=>core.reviewSchedule(csv(...dense),true),/10,000.*No report/i);
 assert.equal(core.reviewSchedule(csv(...dense.slice(0,141)),true).conflicts.length,9870);
});
test('complete versioned review packet and formula-protected multi-record CSV retain all evidence',()=>{
 assert.equal(typeof core.toJSON,'function','toJSON must exist');assert.equal(typeof core.toCSV,'function','toCSV must exist');
 const report=core.reviewSchedule(csv(row('=1+1',"@A"),row('=1+1',"-B"),row('safe',"'C")),true);
 const packet=JSON.parse(core.toJSON(report));
 assert.equal(packet.schemaVersion,1);assert.equal(packet.toolVersion,'1.0.0');assert.equal(packet.tool,'room-turnaround-review');
 assert.equal(packet.scopeAcknowledged,true);assert.match(packet.limitations,/not.*availability/i);assert.deepEqual(packet.rows,report.rows);assert.deepEqual(packet.conflicts,report.conflicts);
 const out=core.toCSV(report);assert.match(out,/RecordType/);assert.match(out,/"row"/);assert.match(out,/"pair"/);assert.match(out,/"phase"/);
 assert.match(out,/"'=1\+1"/);assert.match(out,/"'@A"/);assert.match(out,/"'-B"/);assert.match(out,/"''C"/);
 assert.equal(out.split('\r\n').filter(l=>l.startsWith('"row"')).length,3);assert.equal(out.split('\r\n').filter(l=>l.startsWith('"pair"')).length,1);
 assert.equal(out.split('\r\n').filter(l=>l.startsWith('"phase"')).length,report.conflicts[0].phases.length);
 assert.equal(JSON.parse(core.toJSON(core.reviewSchedule(csv(row()),true))).conflicts.length,0);
});
test('post-green minute-grid oracle verifies all phase types and pair partitions',()=>{
 let seed=20261201;const rand=n=>{seed=(1664525*seed+1013904223)>>>0;return seed%n;};
 const base=Date.parse('2026-12-01T00:00Z');const at=m=>new Date(base+m*60000).toISOString().slice(0,16)+'Z';
 const phaseTypes=new Set();
 for(let trial=0;trial<50;trial++) {
  const fixture=Array.from({length:24},(_,i)=>{const start=40+rand(100),end=start+1+rand(60);return {room:String(rand(3)),id:String(i),start,end,setup:rand(35),reset:rand(35)};});
  const input=csv(...fixture.map(r=>row(r.room,r.id,at(r.start),at(r.end),String(r.setup),String(r.reset))));
  const report=core.reviewSchedule(input,true),actual=new Map(report.conflicts.map(c=>[`${c.aSourceRow}:${c.bSourceRow}`,c]));
  let expected=0;
  for(let i=0;i<fixture.length;i++)for(let j=i+1;j<fixture.length;j++) {
   const a=fixture[i],b=fixture[j];if(a.room!==b.room)continue;
   const slots=[];
   const phase=(r,m)=>m<r.start-r.setup||m>=r.end+r.reset?null:m<r.start?'setup':m<r.end?'meeting':'reset';
   for(let m=0;m<240;m++){const x=phase(a,m),y=phase(b,m);if(x&&y)slots.push({m,x,y});}
   const found=actual.get(`${i+2}:${j+2}`);
   if(!slots.length){assert.equal(found,undefined);continue;}
   expected++;assert.ok(found);assert.equal(found.minutes,slots.length);assert.equal(found.startUtc,at(slots[0].m));assert.equal(found.endUtc,at(slots.at(-1).m+1));
   assert.equal(found.kind,slots.some(s=>s.x==='meeting'&&s.y==='meeting')?'meeting-overlap':'buffer-only');
   assert.equal(found.phases.reduce((n,p)=>n+p.minutes,0),found.minutes);
   const expanded=found.phases.flatMap(p=>{phaseTypes.add(`${p.aPhase}:${p.bPhase}`);const start=(Date.parse(p.startUtc)-base)/60000;return Array.from({length:p.minutes},(_,k)=>({m:start+k,x:p.aPhase,y:p.bPhase}));});
   assert.deepEqual(expanded,slots);
  }
  assert.equal(report.conflicts.length,expected);
 }
 assert.equal(phaseTypes.size,9,'all nine phase pair types exercised');
});
test('post-green exact 10,000 boundary, UTC buffer rollover and prototype-shaped labels',()=>{
 const dense=Array.from({length:141},(_,i)=>row('N',String(i),'2026-12-01T09:00Z',i<130?'2026-12-01T11:00Z':'2026-12-01T10:00Z','0','0'));
 assert.equal(core.reviewSchedule(csv(...dense,row('N','last','2026-12-01T10:00Z','2026-12-01T11:00Z','0','0')),true).conflicts.length,10000);
 const earliest=core.parseSchedule(csv(row('__proto__','constructor','2000-01-01T00:00Z','2000-01-01T00:01Z','1440','0')))[0];assert.equal(earliest.occupiedStartUtc,'1999-12-31T00:00Z');
 const latest=core.parseSchedule(csv(row('constructor','__proto__','2099-12-31T23:58Z','2099-12-31T23:59Z','0','1440')))[0];assert.equal(latest.occupiedEndUtc,'2100-01-01T23:59Z');
});
test('custom CSV preserves labels and normalized source evidence',()=>{
 assert.equal(typeof core.parseSchedule,'function','parseSchedule must exist');
 const rows=core.parseSchedule('\uFEFF'+csv(row('North','A'),row('north','B'))+'\r\n');
 assert.equal(rows.length,2);assert.equal(rows[0].sourceRow,2);assert.equal(rows[1].room,'north');
 assert.equal(rows[0].eventId,'A');assert.equal(rows[0].startUtc,'2026-12-01T09:00Z');
 assert.equal(rows[0].setupMinutes,10);assert.equal(rows[0].occupiedStartUtc,'2026-12-01T08:50Z');
 assert.equal(rows[0].occupiedEndUtc,'2026-12-01T10:15Z');
});
