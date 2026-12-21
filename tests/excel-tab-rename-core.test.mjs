import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/tools/excel-tab-rename-plan/core.mjs';

// All sheet names and scenarios in this suite are synthetic.
test('free a held name before reusing it; undo restores the original spellings', () => {
  const plan = core.plan([['North', 'South'], ['South', 'Q4  Actual'], ['Index', '']]);
  assert.deepEqual(plan.steps, [['South', 'Q4  Actual'], ['North', 'South']]);
  assert.deepEqual(plan.undo, [['South', 'North'], ['Q4  Actual', 'South']]);
});

function simulate(names, moves) {
  const live = [...names];
  for (const [from, to] of moves) {
    const index = live.indexOf(from);
    assert.notEqual(index, -1, `Missing exact source ${from}`);
    assert.ok(!live.some(n => n.toLowerCase() === to.toLowerCase()), `Occupied: ${to}`);
    live[index] = to;
  }
  return live;
}

test('break a swap, a 3-cycle and a case-only change without borrowing any current or final name', () => {
  const rows = [['A','B'],['B','A'],['C','D'],['D','E'],['E','C'],['North','NORTH'],
    ['s8_temp_1','Spare'],['Other','S8_TEMP_2'],['S8_Temp_3','']];
  const before = rows.map(r => r[0]);
  const after = rows.map(([a,b]) => b || a);
  const reserved = new Set([...before,...after].map(x => x.toLowerCase()));
  const {steps, undo} = core.plan(rows);
  assert.equal(steps.length, 11);
  const temporary = steps.filter(([,to]) => !after.includes(to)).map(([,to]) => to);
  assert.equal(temporary.length, 3);
  for (const name of temporary) {
    assert.ok(!reserved.has(name.toLowerCase()));
    assert.match(name, /^[A-Za-z0-9_-]{1,31}$/);
  }
  assert.deepEqual(simulate(before, steps), after);
  assert.deepEqual(simulate(after, undo), before);
  for (let k = 0; k <= steps.length; k++) {
    assert.deepEqual(simulate(simulate(before, steps.slice(0,k)), undo.slice(steps.length-k)), before);
  }
});

test('duplicate current names and duplicate final names (including kept tabs) identify both rows', () => {
  for (const [rows, col, issue] of [
    [[['Data','One'],['DATA','Two']], 0, /current/i],
    [[['A','Report'],['B','REPORT']], 1, /final/i],
    [[['A','Kept'],['KEPT','']], 1, /final/i],
    [[['Kept',''],['A','KEPT']], 1, /final/i],
  ]) {
    assert.throws(() => core.plan(rows), e => e.row === 1 && e.col === col &&
      /row 1/i.test(e.message) && /row 2/i.test(e.message) && issue.test(e.message));
  }
});

test('reject unsupported names literally in either column instead of normalising them', () => {
  const bad = [' A','A ','   ','HiStOrY','a'.repeat(32),'A:B','A/B','A\\B','A?','A*','[A]',
    "O'Brien",'é','E\u0301','K','Ａ','A\u00a0B','A\tB','A\n','A\r','A\u200b','A\u2028','A\0',
    '=SUM(1)','<b>sheet</b>', 1, null, undefined];
  for (const name of bad) for (const col of [0,1]) {
    const pair = ['A','B']; pair[col] = name;
    assert.throws(() => core.plan([pair]), e => e.row === 0 && e.col === col && /row 1/i.test(e.message));
  }
  assert.throws(() => core.plan([['','B']]), /current name/i);
  for (const rows of [[],Array.from({length:201}, (_,i) => [`S${i}`, '']),null,[['A']], [['A','','C']]]) {
    assert.throws(() => core.plan(rows), /row|sheet/i);
  }
});

test('limits include 200 kept names and a 31-character name; blank desired means keep exactly', () => {
  const rows = Array.from({length:199}, (_,i) => [`S${i}`,'']);
  rows.push(['A'.repeat(31),'A'.repeat(31)]);
  assert.deepEqual(core.plan(rows).steps, []);
  assert.deepEqual(core.plan([['_-2  A','_-2  a']]).undo.at(-1)[1], '_-2  A');
});

test('bulk entry keeps pairs on their own line, without trimming or silently dropping blank rows', () => {
  assert.deepEqual(core.parseList('Q1\tQ  2\r\nQ2\t\r\nQ3\n'), [['Q1','Q  2'],['Q2',''],['Q3','']]);
  for (const [text, issue] of [['',/paste/i], ['A\tB\tC',/row 1/i], ['A\n\nB',/row 2/i],
    ['A\n\n',/row 2/i], ['\tB',/row 1/i], ['A \tB',/row 1/i], ['A\t B',/row 1/i],
    ['A\rB',/row 1/i], ['A\nB\r\nC\tHiStory',/row 3/i], ['X'.repeat(13001),/13,000/],
    [Array(201).fill('A').join('\n'),/200/]]) assert.throws(() => core.parseList(text), issue);
});

test('all small injective mappings with vacancies, case variants and kept names replay both ways', () => {
  const initial = ['A','B','C','S8_Temp_1'];
  const pool = [...initial,'Z'];
  let checked = 0;
  function visit(targets) {
    if (targets.length < initial.length) {
      for (const name of pool) if (!targets.includes(name)) visit([...targets,name]);
      return;
    }
    for (let mask = 0; mask < 16; mask++) {
      const final = targets.map((s,i) => mask & (1 << i) ? s.toLowerCase() : s);
      const rows = initial.map((a,i) => Object.freeze([a, a === final[i] ? '' : final[i]]));
      const {steps, undo} = core.plan(Object.freeze(rows));
      assert.ok(steps.length <= 2 * rows.length);
      assert.deepEqual(simulate(initial,steps), final);
      assert.deepEqual(simulate(final,undo), initial);
      checked++;
    }
  }
  visit([]); assert.equal(checked,1920);
});
