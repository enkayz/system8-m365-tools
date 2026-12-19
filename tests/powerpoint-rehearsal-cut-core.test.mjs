import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../public/tools/powerpoint-rehearsal-cut/core.mjs';

// Synthetic fixtures only; numbers and cue labels do not describe a real presentation.
const slide = (time, fixed = false, label = '') => ({ time, fixed, label });
const plan = (slot, reserve, ...slides) => buildPlan({ slot, reserve, slides });

test('a short rehearsal leaves a gap before reserved Q&A, without stretching slides', () => {
  assert.deepEqual(plan('3:00', '0:30', slide('1:00'), slide('0:45', true, 'Demo')), {
    slot: 180, reserve: 30, qaAt: 150, rehearsed: 105, target: 105, cut: 0, slack: 45,
    cues: [
      { number: 1, label: '', fixed: false, rehearsed: 60, target: 60, cut: 0, finish: 60 },
      { number: 2, label: 'Demo', fixed: true, rehearsed: 45, target: 45, cut: 0, finish: 105 }
    ]
  });
});

test('cuts use reducible seconds, largest remainders and input order, excluding a fixed cue', () => {
  // Capacities 0, 1, 1, 4. Three seconds to cut: floors 0, 0, 0, 2; the first tie gets 1.
  const result = plan('0:17', '0:05', slide('0:06', true), slide('0:02'), slide('0:02'), slide('0:05'));
  assert.deepEqual(result.cues.map(c => [c.target, c.cut, c.finish]), [[6,0,6], [1,1,7], [2,0,9], [3,2,12]]);
  assert.deepEqual([result.rehearsed, result.target, result.cut, result.slack], [15,12,3,0]);
});

test('an impossible slot reports the exact gap instead of cutting a fixed or last second', () => {
  for (const [slot, reserve, slides, short] of [
    ['0:08','0:03',[slide('0:05', true), slide('0:10')],'0:01'],
    ['0:20','0:21',[slide('0:01')],'0:02'],
    ['0:02','0:01',[slide('0:02', true)],'0:01']
  ]) assert.throws(() => plan(slot, reserve, ...slides), e => e.field === 'budget' && e.message.includes(`short by ${short}`));
});

test('accepts only complete bounded M:SS strings; zero is allowed only for reserve', () => {
  for (const bad of ['', ' 1:02', '1:02 ', '1:2', '1:60', '1:02.5', '1:02\n', '1:\t02', '1:０2', '1:02\u200b', '1000:00', '0:00:01', 12, null]) {
    for (const [field, action] of [
      ['slot', () => plan(bad, '0:00', slide('0:01'))], ['reserve', () => plan('1:00', bad, slide('0:01'))],
      ['time-1', () => plan('1:00','0:00',slide(bad))]
    ]) assert.throws(action, e => e.field === field && /M:SS/.test(e.message), field);
  }
  assert.throws(() => plan('0:00','0:00',slide('0:01')), e => e.field === 'slot');
  assert.throws(() => plan('1:00','0:00',slide('0:00')), e => e.field === 'time-1');
  assert.equal(plan('999:59','0:00',slide('999:59')).target, 59999);
});

test('rejects out-of-range rows, wrong field types, control or hidden label characters', () => {
  for (const slides of [null, [], Array(101).fill(slide('0:01')), Array(2)]) {
    assert.throws(() => buildPlan({ slot:'1:00', reserve:'0:00', slides }), e => ['slides','time-1'].includes(e.field));
  }
  assert.throws(() => plan('1:00','0:00',slide('0:01','false')), e => e.field === 'fixed-1');
  for (const label of [null, 'x'.repeat(81), 'ok\nnot', 'a\t', 'a\u202eb', 'a\u200bb', '\u034f', '\u2060', '\u2028', '\u00a0']) {
    assert.throws(() => plan('1:00','0:00',slide('0:01', false, label)), e => e.field === 'label-1');
  }
  const label = '<Deck #8> · Résumé';
  assert.equal(plan('1:00','0:00',slide('0:01', false, label)).cues[0].label, label);
  assert.equal(plan('10:00','0:00',...Array(100).fill(slide('0:06', false, 'X'.repeat(80)))).cues.length,100);
});

test('a TXT sheet includes editable-source numbers, finish cues and the Q&A boundary', async () => {
  const { cueSheet } = await import('../public/tools/powerpoint-rehearsal-cut/core.mjs');
  assert.equal(typeof cueSheet, 'function', 'a cue sheet can be produced from valid inputs');
  const input = { slot: '4:00', reserve: '1:00', slides: [slide('0:30', false, 'Intro'), slide('1:00', true)] };
  const expected = [
    'PowerPoint Rehearsal Cut · 1.0.0', 'Presenter cue sheet — elapsed from the start (M:SS)', '',
    'Presentation slot: 4:00 | Q&A reserve: 1:00', 'Rehearsed: 1:30 | Target: 1:30 | Cut: 0:00', '',
    'Cue 1 · Intro', '  Rehearsed 0:30 | Target 0:30 | Cut 0:00 | Finish at 0:30',
    'Cue 2 [fixed]', '  Rehearsed 1:00 | Target 1:00 | Cut 0:00 | Finish at 1:30', '',
    'Finish slides at 1:30', 'Slack before Q&A: 1:30', 'Start reserved Q&A at 3:00', 'End slot at 4:00', ''
  ].join('\r\n');
  assert.equal(cueSheet(input), expected);
  assert.throws(() => cueSheet({ ...input, slot: '0:01' }), e => e.field === 'budget');
  const neither = cueSheet({ ...input, reserve:'0:00' });
  assert.match(neither, /Unused slot time: 2:30/);
  assert.doesNotMatch(neither, /Start reserved Q&A/);
});

test('independent quota checks cover floors, residual rank, exact totals and impossible slots', () => {
  const time = n => `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;
  // Small synthetic schedules; check inequalities with integer products, not a second allocator.
  for (const a of [1,2,4,9]) for (const b of [1,3,7]) for (const c of [1,5,13]) {
    const durations = [a,b,c], total = a+b+c;
    for (let mask=0; mask<8; mask++) {
      const rows = durations.map((d,i) => slide(time(d), Boolean(mask & (1<<i))));
      const caps = rows.map((s,i) => s.fixed ? 0 : durations[i]-1), available = caps.reduce((x,y) => x+y);
      for (let budget=0; budget<=total+1; budget++) {
        const needed = Math.max(0,total-budget);
        if (needed > available) {
          assert.throws(() => plan(time(budget+1),'0:01',...rows), e => e.field === 'budget' && e.message.includes(`short by ${time(needed-available)}`));
          continue;
        }
        const p = plan(time(budget+1),'0:01',...rows);
        assert.equal(p.target, Math.min(total,budget));
        assert.equal(p.slack, Math.max(0,budget-total));
        let finish=0;
        const raised=[], notRaised=[];
        p.cues.forEach((cue,i) => {
          assert.ok(cue.target>=1 && cue.target<=durations[i]);
          if (rows[i].fixed) assert.equal(cue.cut,0);
          assert.equal(cue.target+cue.cut,durations[i]);
          assert.equal(cue.finish,finish+=cue.target);
          if (!available) return;
          const quotaNumerator=needed*caps[i];
          assert.ok(Math.abs(cue.cut*available-quotaNumerator)<available);
          const entry={i, residual:quotaNumerator%available};
          (cue.cut*available>quotaNumerator ? raised : notRaised).push(entry);
        });
        assert.equal(finish,p.target);
        for(const x of raised) for(const y of notRaised) assert.ok(x.residual>y.residual || (x.residual===y.residual && x.i<y.i));
      }
    }
  }
});

test('maximum-size schedules stay in exact integer range and do not mutate caller data', () => {
  const locked = Object.freeze(slide('999:59',true));
  const flex = Object.freeze(slide('999:58'));
  const rows = Object.freeze([locked,...Array(99).fill(flex)]);
  assert.throws(() => buildPlan({slot:'999:59',reserve:'0:00',slides:rows}), e => e.message.includes('short by 1:39'));
  const p=plan('999:59','0:00',...Array(100).fill(flex));
  assert.equal(p.target,59999);
  assert.equal(p.cues.at(-1).finish,59999);
  assert.equal(p.cues[0].target,599);
  assert.equal(p.cues.at(-1).target,600);
});
