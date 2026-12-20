import test from 'node:test';
import assert from 'node:assert/strict';

// Synthetic fixtures only. No live Microsoft Form is accessed or represented.
import * as api from '../public/tools/forms-branch-checklist/core.mjs';
const q = (title, ...answers) => ({ title, answers: answers.map(([label, to = 'next']) => ({ label, to })) });

test('same-destination answers each get a complete Preview walk from the first question', () => {
  const plan = api.buildPlan([q('Intake', ['Visit'], ['Call']), q('Finish', ['Done'])]);
  assert.deepEqual(plan.walks, [[[0,0,1], [1,0,null]], [[0,1,1], [1,0,null]]]);
});

const fixture = () => [
  q('Request type', ['Standard','q3'], ['Express','q3'], ['Cancel','end']),
  q('Legacy review', ['Archive']), q('Contact method', ['Email'], ['Phone']), q('Receipt', ['Done'])
];

test('jump and early-end branches cover all reachable choices and identify every unreachable choice', () => {
  const source = fixture(), before = structuredClone(source), plan = api.buildPlan(source);
  assert.deepEqual(plan.walks, [
    [[0,0,2],[2,0,3],[3,0,null]], [[0,1,2],[2,1,3],[3,0,null]], [[0,2,null]]
  ]);
  assert.deepEqual(plan.unreachable, [1]);
  assert.equal(plan.questions[1].answers[0].label, 'Archive');
  assert.deepEqual([plan.reachableAnswers, plan.totalAnswers], [6,7]);
  assert.deepEqual(api.buildPlan(source), plan);
  assert.deepEqual(source, before);
});

test('rejects ambiguous, incomplete or oversized input before walking even an unreachable question', () => {
  const fail = (model, field) => assert.throws(() => api.buildPlan(model), e => e.field === field, field);
  fail([], 'titles'); fail(null, 'titles'); fail(Array(25).fill(q('a', ['b'])), 'titles');
  fail(Array(2), 'title-1'); fail([q('Ok')], 'answers-1');
  fail([q('Ok', ...Array(9).fill(['a']))], 'answers-1');
  for (const bad of ['', '    ', null, true, 'x'.repeat(101), 'a\nb', 'a\rb', 'a\tb', 'a\u202eb', 'a\u2069b', 'a\u2028b', 'a\u200bb', '\ud800', '\u00ad', '\u034f']) {
    fail([q(bad, ['OK'])], 'title-1');
    fail([q('First', ['Stop','end']),q('Second', [bad])], 'answer-2-1');
  }
  for (const bad of ['q0','q1','q02','q3','q2 ','Q2','q2\n',2,null, false, {}, 'later','']) {
    fail([q('First', ['Bad',bad]),q('Again',['OK'])], 'to-1-1');
  }
  fail([q('First',['Go']),q('Again',['Back','q1'])], 'to-2-1');
  const literal = ' "á <tag> | & ? = ±" ';
  const model = [q(literal, [literal], [literal]), q(literal,['終'])];
  const plan = api.buildPlan(model); model[0].answers[0].label = 'Changed elsewhere';
  assert.equal(plan.questions[0].answers[0].label, literal); // snapshot, not aliases
  assert.equal(plan.reachableAnswers, 3);
});

test('reads ordered titles without merging duplicates, dropping blank rows or truncating a paste', () => {
  assert.deepEqual(api.parseTitles('One\r\nTwo\r\nOne\r\n'), ['One','Two','One']);
  assert.deepEqual(api.parseTitles(' End \nnext'), [' End ','next']);
  for (const raw of ['','\n','A\n\nB', 'A\n\n','A\rB','A\u2028B','A\u2066B','x'.repeat(101),
    Array(25).fill('A').join('\n'), 'x'.repeat(100_000)]) {
    assert.throws(() => api.parseTitles(raw), e => e.field === 'titles' && e.message.length < 180);
  }
  assert.equal(api.parseTitles(Array(24).fill('X'.repeat(100)).join('\r\n') + '\r\n').length,24);
});

test('text handoff includes complete unverified walks and the unreachable choices with their destinations', () => {
  const model = fixture(); model[2].answers[0].label = 'Email <test> "R&D"';
  const text = api.checklistText(api.buildPlan(model));
  assert.match(text ?? '', /^Forms Branch Checklist · 1\.0\.0\r\n/);
  assert.match(text, /not every answer combination/i);
  assert.match(text, /not verified|unverified/i); assert.match(text, /[Uu]nknown.*omitted/i);
  assert.match(text, /6 of 7 supplied answers reachable/);
  assert.match(text, /Unreachable questions and answers[\s\S]*Q2 "Legacy review"[\s\S]*A1 "Archive".*Q3 "Contact method"/);
  assert.equal(text.match(/^Walk \d+ of 3/gm).length,3);
  assert.equal(text.match(/^  \[ \] Q/gm).length,7);
  assert.ok(text.includes('Q3 "Contact method" | Choose A1 "Email <test> \\"R&D\\"" | Expect Q4 "Receipt"'));
  assert.ok(text.includes('Q1 "Request type" | Choose A3 "Cancel" | Expect End of form'));
  assert.match(text, /Start.*Preview/i); assert.match(text, /do not submit/i);
});

test('independent forward flood and step replay agree across synthetic route tables, including a full-size chain', () => {
  function replay(source) {
    const resolve = (i,a) => a.to === 'end' || (a.to === 'next' && i+1 === source.length) ? null : a.to === 'next' ? i+1 : +a.to.substring(1)-1;
    const expected = new Set(), reachable = new Set([0]);
    source.forEach((q,i) => { if (reachable.has(i)) q.answers.forEach((a,j) => {
      expected.add(`${i}/${j}`); const next = resolve(i,a); if (next !== null) reachable.add(next);
    }); });
    const found = new Set(), plan = api.buildPlan(source);
    for (const walk of plan.walks) {
      let position = 0; const before = found.size;
      for (const [i,j,to] of walk) {
        assert.equal(i,position); position = resolve(i,source[i].answers[j]); assert.equal(to,position);
        found.add(`${i}/${j}`);
      }
      assert.equal(position,null); assert.ok(found.size > before); assert.ok(walk.length <= source.length);
    }
    assert.deepEqual(found,expected); assert.equal(plan.reachableAnswers,expected.size);
    assert.deepEqual(plan.unreachable,source.flatMap((_,i) => reachable.has(i) ? [] : [i]));
    assert.ok(plan.walks.length <= expected.size);
    return plan;
  }
  for (let k = 0; k < 160; k++) {
    const size = 1 + k % 12;
    replay(Array.from({length:size}, (_,i) => q(`Node ${i}`, ...Array.from({length:1+(k+i)%8}, (_,j) => {
      const d = (k*7+i*11+j*17) % (size-i+1);
      return [`Choice ${j}`, d === 0 ? 'end' : d === size-i ? 'next' : `q${i+d+1}`];
    }))));
  }
  const dense = Array.from({length:24}, () => q('名'.repeat(100),...Array.from({length:8}, () => ['字'.repeat(100)])));
  const plan = replay(dense);
  assert.equal(plan.walks.length,8); assert.equal(plan.reachableAnswers,192);
  assert.ok(Buffer.byteLength(api.checklistText(plan)) < 6*1024*1024);
});

test('text export revalidates its bounded source rather than trusting caller-supplied walks or reachability', () => {
  const plan = api.buildPlan(fixture()), expected = api.checklistText(plan);
  plan.walks = []; plan.reachableAnswers = 0; plan.unreachable = [];
  assert.equal(api.checklistText(plan),expected);
  plan.questions[0].answers[0].label = 'break\nrow';
  assert.throws(() => api.checklistText(plan),e => e.field === 'answer-1-1');
});
