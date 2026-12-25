import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../public/tools/excel-row-highlight/core.mjs';

// Synthetic inputs only.
const sample = { range: 'A2:F80', column: 'D', status: 'Pending' };

test('builds a row rule and four expected checks without a current reference', () => {
  assert.deepEqual(build(sample), {
    formula: '=$D2="Pending"', appliesTo: '=$A$2:$F$80', selection: 'A2:F80', first: 'A2',
    current: '', matches: null,
    corners: [
      { cell: 'A2', expected: 'D2', actual: null },
      { cell: 'F2', expected: 'D2', actual: null },
      { cell: 'A80', expected: 'D80', actual: null },
      { cell: 'F80', expected: 'D80', actual: null },
    ],
  });
});

test('accepts mixed range anchors, canonicalises case and keeps only the endpoints', () => {
  let result;
  assert.doesNotThrow(() => { result = build({ ...sample, range: '$z$1:xfD$1048576', current: '' }); });
  assert.equal(result.selection, 'Z1:XFD1048576');
  assert.equal(result.first, 'Z1');
  assert.equal(result.appliesTo, '=$Z$1:$XFD$1048576');
  assert.equal(result.formula, '=$D1="Pending"');
  assert.deepEqual(result.corners.map(c => c.cell), ['Z1', 'XFD1', 'Z1048576', 'XFD1048576']);
});

function rejects(field, values) {
  for (const value of values) {
    assert.throws(() => build({ ...sample, [field]: value }), error => {
      assert.ok(error instanceof Error);
      assert.equal(error.field, field);
      assert.match(error.message, /[A-Za-z]{3,} .+/);
      assert.doesNotMatch(error.message, /PrivateMarker/i);
      return true;
    }, `${field}: ${String(value)}`);
  }
}

test('rejects anything except one ordered, literal in-grid rectangle', () => {
  rejects('range', [
    'B2:A3', 'A3:B2', 'AA1:Z2', 'A10:B9', 'A0:B1', 'A1:B02', 'A1:XFE1', 'XFE1:XFE1',
    'A1:A1048577', 'A1048577:A1048577', 'A1:AAAA2', 'A1', 'A:B', '1:2', 'A1:B2:C3',
    'A1:B2,D4:E5', 'PrivateMarker!A1:B2', '=A1:B2', ' A1:B2', 'A1: B2', 'A1:B2\n',
    'A1:B2 ', 'A1$:B2', '$$A1:B2', 'A1:B$$2', 'ſ1:T2', 'ı1:J2', 'Ａ1:B2', '', null, ['A1:B2'],
  ]);
});

test('accepts only ASCII column letters up to XFD, even outside the selection', () => {
  const result = build({ ...sample, column: 'xfD' });
  assert.equal(result.formula, '=$XFD2="Pending"');
  assert.equal(result.corners[3].expected, 'XFD80');
  rejects('column', ['XFE', 'ZZZ', 'AAAA', '$D', 'D2', 'D:D', 'd ', '\tD', 'D\n', 'ı', 'ſ', 'ß',
    'Ａ', 'D=PrivateMarker', '', null, 1, ['D']]);
});

test('preserves literal Unicode labels of 1–60 code points and rejects unsafe text', () => {
  for (const status of ['É', 'E\u0301tape  ٢/3-A.', '審査中', 'नया', '𐐀'.repeat(60)]) {
    assert.equal(build({ ...sample, status }).formula, `=$D2="${status}"`);
  }
  rejects('status', [
    '𐐀'.repeat(61), 'A'.repeat(61), '', ' ', ' Open', 'Open ', 'Open\t', 'Open\n', 'A\rB',
    'A\u0000B', 'A\u00a0B', 'A\u200bB', 'A\u202eB', '\u0301a', '2nd', '-Open', '=1+1',
    'A"&PrivateMarker&"', 'A"', "Can't", 'A,B', 'A_B', 'A*', 'A?', 'A👍', 'A\ud800', null, ['Open'],
  ]);
});

test('invisible control marks and filler letters cannot hide inside a status', () => {
  rejects('status', ['A\u034fB', 'A\ufe0f', '\u3164', 'A\u{e0100}']);
});

test('current is optional but must be exactly one valid in-grid A1 reference if supplied', () => {
  rejects('current', [
    '=D2', 'D2="Pending"', 'PrivateMarker!D2', 'D2:D3', 'D', '2', 'D0', 'D02', '$D$1048577',
    'XFE1', 'D$2$', '$$D2', 'D$$2', 'D 2', ' D2', 'D2\n', ' ', 'ſ1', 'ı1', null, 0, false, ['D2'],
  ]);
});

test('relative references shift from the actual top left across Z to AA', () => {
  const result = build({ ...sample, range: '$F7:G$10', column: 'Z', current: 'z7' });
  assert.equal(result.current, 'Z7');
  assert.deepEqual(result.corners, [
    { cell: 'F7', expected: 'Z7', actual: 'Z7' },
    { cell: 'G7', expected: 'Z7', actual: 'AA7' },
    { cell: 'F10', expected: 'Z10', actual: 'Z10' },
    { cell: 'G10', expected: 'Z10', actual: 'AA10' },
  ]);
  assert.equal(result.matches, false);
});

test('honours each anchor independently and compares addresses, not just lock styles', () => {
  for (const [current, actual, matches] of [
    ['$D2', ['D2', 'D2', 'D80', 'D80'], true],
    ['$D3', ['D3', 'D3', 'D81', 'D81'], false],
    ['$E2', ['E2', 'E2', 'E80', 'E80'], false],
    ['D$2', ['D2', 'I2', 'D2', 'I2'], false],
    ['$D$2', ['D2', 'D2', 'D2', 'D2'], false],
  ]) {
    const result = build({ ...sample, current: current.toLowerCase() });
    assert.equal(result.current, current);
    assert.deepEqual(result.corners.map(c => c.actual), actual, current);
    assert.equal(result.matches, matches, current);
  }
});

test('collapsed axes produce unique corners and do not require a specific anchor', () => {
  for (const [range, current, cells, matches] of [
    ['B2:F2', '$D$2', ['B2', 'F2'], true],
    ['B2:F2', 'D2', ['B2', 'F2'], false],
    ['B2:B5', 'D2', ['B2', 'B5'], true],
    ['B2:B5', '$D$2', ['B2', 'B5'], false],
    ['$B$2:$B$2', 'D$2', ['B2'], true],
    ['B2:B2', '$D3', ['B2'], false],
  ]) {
    const result = build({ ...sample, range, current });
    assert.deepEqual(result.corners.map(c => c.cell), cells, range);
    assert.equal(result.matches, matches, `${range} ${current}`);
  }
});

test('reports out-of-grid shifts as null without wrapping or losing valid corners', () => {
  const input = { ...sample, range: 'A1:XFD1048576', column: 'XFD' };
  const last = 'XFD1048576';
  for (const [current, actual, matches] of [
    ['XFD1', ['XFD1', null, last, null], false],
    ['$XFD2', ['XFD2', 'XFD2', null, null], false],
    [last, [last, null, null, null], false],
    ['A1', ['A1', 'XFD1', 'A1048576', last], false],
    ['$XFD1', ['XFD1', 'XFD1', last, last], true],
  ]) {
    const result = build({ ...input, current });
    assert.deepEqual(result.corners.map(c => c.actual), actual, current);
    assert.equal(result.matches, matches);
  }
});

test('missing input identifies the first field to fix', () => {
  for (const input of [undefined, null, {}]) assert.throws(() => build(input), { field: 'range' });
  assert.throws(() => build({ range: sample.range }), { field: 'column' });
  assert.throws(() => build({ ...sample, status: undefined }), { field: 'status' });
});
