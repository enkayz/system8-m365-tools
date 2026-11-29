import test from 'node:test';
import assert from 'node:assert/strict';
import {review,exportCSV} from '../public/tools/teams-attendance-segment/core.mjs';
const report=records=>({meetingStartDateTime:'2026-11-29T10:00:00Z',meetingEndDateTime:'2026-11-29T10:01:00Z',attendanceRecords:records});
const record=intervals=>({attendanceIntervals:intervals});
const interval=(joinDateTime,leaveDateTime)=>({joinDateTime,leaveDateTime});
const go=r=>review(JSON.stringify(r));
test('exact precision accepts every supported fractional width and real leap calendar dates',()=>{
 for(let digits=0;digits<=7;digits++){
  const frac=digits?'.'+'1'.repeat(digits):'',f=report([record([interval('2026-11-29T10:00:00'+frac+'Z','2026-11-29T10:00:01'+frac+'Z')])]);assert.equal(go(f).rows[0].connectedSeconds,'1');
 }
 for(const date of ['2000-02-29','2099-12-31']){const f=report([record([interval(date+'T00:00:00Z',date+'T00:00:01Z')])]);f.meetingStartDateTime=date+'T00:00:00Z';f.meetingEndDateTime=date+'T00:01:00Z';assert.equal(go(f).rows[0].connectedSeconds,'1');}
 const f=report([record([interval('2026-11-29T10:00:00Z','2026-11-29T10:00:00Z')])]);f.meetingEndDateTime='2026-12-06T10:00:00Z';assert.equal(go(f).segment.seconds,'604800');f.meetingEndDateTime='2026-12-06T10:00:00.0000001Z';assert.throws(()=>go(f),/7 days/);
});
test('record and total interval limits accept upper bounds without silent truncation',()=>{
 const v=interval('2026-11-29T10:00:00Z','2026-11-29T10:00:01Z');const f=report(Array.from({length:500},()=>record(Array(20).fill(v))));const raw=JSON.stringify(f);assert.ok(Buffer.byteLength(raw)<1048576);const r=review(raw);assert.equal(r.rows.length,500);assert.equal(r.rows.reduce((n,r)=>n+r.sourceIntervalCount,0),10000);assert.equal(r.rows[499].overlapExcessSeconds,'19');
 f.attendanceRecords[0].attendanceIntervals.push(v);assert.throws(()=>go(f),/10,000 source intervals/);
});
test('missing endpoint never conceals malformed sibling evidence, and unavailable CSV metrics are blank',()=>{
 for(const bad of [false,0,'',{},[], '2026-11-29T10:00:00Z\n','2026-11-29T10:00:00z',' 2026-11-29T10:00:00Z']){const f=report([record([interval(null,null),interval(bad,'2026-11-29T10:00:01Z')])]);assert.throws(()=>go(f),/Record 1, interval 2/);}
 const r=go(report([record([])]));const csv=exportCSV(r);assert.match(csv,/"unavailable","Empty attendanceIntervals array\.","","",""/);
});
test('seeded independent discrete-coverage oracle checks union, excess and gaps at 100ns resolution',()=>{
 let seed=17;const next=()=>{seed=(seed*1664525+1013904223)>>>0;return seed;};const time=n=>'2026-11-29T10:00:00.'+String(n).padStart(7,'0')+'Z';const decimal=n=>n===0?'0':'0.'+String(n).padStart(7,'0').replace(/0+$/,'');
 for(let trial=0;trial<200;trial++){
  const spans=Array.from({length:1+next()%30},()=>{const a=next()%100,b=next()%100;return [Math.min(a,b),Math.max(a,b)];});
  const f=report([record(spans.map(([a,b])=>interval(time(a),time(b))))]),r=review(JSON.stringify(f),time(10),time(90)).rows[0];
  const cells=Array.from({length:80},(_,i)=>spans.filter(([a,b])=>a<=i+10&&b>i+10).length),covered=cells.filter(n=>n>0).length,sum=cells.reduce((a,b)=>a+b,0);
  assert.equal(r.connectedSeconds,decimal(covered));assert.equal(r.uncoveredSeconds,decimal(80-covered));assert.equal(r.overlapExcessSeconds,decimal(sum-covered));
  const expected=[];for(let i=0;i<80;){if(cells[i]){i++;continue;}const start=i;while(i<80&&!cells[i])i++;expected.push([start+10,i+10]);}const ordinal=s=>Number((s.match(/\.(\d+)Z$/)?.[1]??'').padEnd(7,'0'));assert.deepEqual(r.uncoveredSpans.map(s=>[ordinal(s.start),ordinal(s.end)]),expected);
 }
});
