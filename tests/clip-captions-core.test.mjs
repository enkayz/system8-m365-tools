// Synthetic captions only; no files or network resources are required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/tools/powerpoint-clip-captions/core.mjs';

const safeError = pattern => error =>
  error instanceof Error && pattern.test(error.message) && !error.message.includes('PRIVATE');

test('parseTime reads whole seconds and exact dot or comma milliseconds', () => {
  assert.equal(core.parseTime('01:02:03.004'), 3723004);
  assert.equal(core.parseTime('01:02:03,004'), 3723004);
  assert.equal(core.parseTime('01:02:03'), 3723000);
  assert.equal(core.parseTime('00:00:00'), 0);
  assert.equal(core.parseTime('99:59:59,999'), 359999999);
});

test('parseTime rejects inexact fields, out-of-range clocks and coercion without echoing input', () => {
  for (const bad of [
    ' 00:00:00', '00:00:00 ', '00:00:00\n', '0:00:00', '00:0:00', '00:00:0',
    '00:00', '100:00:00', '00:60:00', '00:00:60', '00:00:00.1', '00:00:00.0000',
    '00:00:00x000', '00:00:00:000', '-1:00:00', 'PRIVATE', ['00:00:00'], 0, null,
  ]) {
    assert.throws(() => core.parseTime(bad), safeError(/HH:MM:SS/));
  }
});

test('formatTime includes hours and exact zero-padded milliseconds', () => {
  assert.equal(core.formatTime(0), '00:00:00.000');
  assert.equal(core.formatTime(1), '00:00:00.001');
  assert.equal(core.formatTime(59999), '00:00:59.999');
  assert.equal(core.formatTime(60000), '00:01:00.000');
  assert.equal(core.formatTime(3723004), '01:02:03.004');
  assert.equal(core.formatTime(359999999), '99:59:59.999');
});

test('formatTime refuses invalid millisecond values instead of rounding or wrapping', () => {
  for (const bad of [-1, 0.1, 360000000, NaN, Infinity, '1000', null]) {
    assert.throws(() => core.formatTime(bad), /milliseconds/i);
  }
});

const cue = (id, from, to, text) => `${id}\n${from} --> ${to}\n${text}`;
const sample = [
  cue(1, '00:00:00,000', '00:00:01,000', 'Before'),
  cue(4, '00:00:01,000', '00:00:02,125', 'First'),
  cue(6, '00:00:02,125', '00:00:03,250', 'Café & 音楽\nمرحبًا 🎤'),
  cue(7, '00:00:04,100', '00:00:05,000', 'Last'),
  cue(9, '00:00:05,000', '00:00:06,000', 'After'),
].join('\n\n');
const leftEdge = '00:00:01.750';
const rightEdge = '00:00:04,500';

test('planClip keeps original ids and rebases the intersection, marking only cut edges', () => {
  assert.deepEqual(core.planClip(sample, leftEdge, rightEdge), {
    start: 1750, end: 4500, before: 1, after: 1,
    rows: [
      { id: 4, start: 0, end: 375, text: 'First', left: true, right: false },
      { id: 6, start: 375, end: 1500, text: 'Café & 音楽\nمرحبًا 🎤', left: false, right: false },
      { id: 7, start: 2350, end: 2750, text: 'Last', left: false, right: true },
    ],
  });
  const exact = core.planClip(sample, '00:00:01', '00:00:05');
  assert.deepEqual([exact.before, exact.after], [1, 1]);
  assert.deepEqual(exact.rows.map(row => row.id), [4, 6, 7]);
  assert.ok(exact.rows.every(row => !row.left && !row.right));
  const inside = core.planClip(sample, '00:00:02.126', '00:00:02.127');
  assert.deepEqual(inside.rows, [
    { id: 6, start: 0, end: 1, text: 'Café & 音楽\nمرحبًا 🎤', left: true, right: true },
  ]);
});

test('planClip requires a valid forward clip range in the same strict clock syntax', () => {
  assert.throws(() => core.planClip(sample, leftEdge, leftEdge), /end.*after.*start/i);
  assert.throws(() => core.planClip(sample, rightEdge, leftEdge), /end.*after.*start/i);
  assert.throws(() => core.planClip(sample, '00:00:01 ', rightEdge), /HH:MM:SS/);
  assert.throws(() => core.planClip(sample, leftEdge, '00:00:60'), /HH:MM:SS/);
});

test('planClip refuses an empty intersection even when cues touch either end', () => {
  assert.throws(() => core.planClip(sample, '00:00:03.250', '00:00:04.100'), /overlap/i);
  assert.throws(() => core.planClip(sample, '00:00:06', '00:00:07'), /overlap/i);
});

test('planClip accepts BOM, CRLF or LF and trailing newlines without trimming speech', () => {
  const srt = sample.replace('Last', '  Last  ');
  const expected = core.planClip(srt, leftEdge, rightEdge);
  assert.equal(expected.rows.at(-1).text, '  Last  ');
  for (const newline of ['\n', '\r\n']) {
    const source = `\uFEFF${srt}\n\n\n`.replaceAll('\n', newline);
    assert.doesNotThrow(() => core.planClip(source, leftEdge, rightEdge));
    assert.deepEqual(core.planClip(source, leftEdge, rightEdge), expected);
  }
});

const whole = srt => core.planClip(srt, '00:00:00', '99:59:59.999');
const one = text => cue(1, '00:00:00,000', '00:00:01,000', text);

test('planClip enforces 512 KiB of original UTF-8, including BOM and CRLF', () => {
  const header = `\uFEFF${one('🎤')}`.replaceAll('\n', '\r\n');
  const maxSize = header + 'a'.repeat(512 * 1024 - Buffer.byteLength(header) - 2) + '\r\n';
  assert.equal(whole(maxSize).rows.length, 1);
  assert.throws(() => whole(maxSize + '\n'), /512 KiB/);
  assert.throws(() => whole(one('é'.repeat(256 * 1024))), /512 KiB/);
  for (const bad of [null, {}, ['PRIVATE'], new Uint8Array(1)]) {
    assert.throws(() => whole(bad), /SRT/i);
  }
});

test('planClip accepts 2000 cues but counts excluded cues toward the limit', () => {
  const clock = ms => new Date(ms).toISOString().slice(11, 23).replace('.', ',');
  const blocks = Array.from({ length: 2001 }, (_, i) => cue(i + 1, clock(i), clock(i + 1), 'A'));
  assert.equal(whole(blocks.slice(0, 2000).join('\n\n')).rows.length, 2000);
  assert.throws(() => core.planClip(blocks.join('\n\n'), '00:00:00', '00:00:01'), /2000/);
});

test('planClip rejects incomplete blocks, blank captions and broken separators', () => {
  for (const bad of [
    one(''), '', '\n', '1', '1\n', '1\n\nText', 'PRIVATE', one('  '), one('first\n \nnext'),
    `\n${sample}`, `${sample}\n\n2`, `${sample}\n\nPRIVATE`, sample.replace('\n\n', '\n\n\n'),
    sample.replace('\n\n', '\n \n'), `${sample}\n\ntrailer`, one('text\n\nmore'),
  ]) {
    assert.throws(() => whole(bad), safeError(/block|line|cue|caption/i));
  }
});

test('planClip requires positive, safe, strictly increasing decimal cue numbers throughout', () => {
  for (const id of ['0', '-1', '1.0', '+1', ' 1', '1 ', '1e2', '0x1', 'PRIVATE', '9007199254740992']) {
    assert.throws(() => whole(one('A').replace(/^1/, id)), safeError(/number/i));
  }
  for (const id of ['7', '6', '007']) {
    const excluded = sample.replace('\n\n9\n', `\n\n${id}\n`);
    assert.throws(() => core.planClip(excluded, leftEdge, rightEdge), /increas/i);
  }
});

test('planClip accepts only strict SRT timestamps, arrow spacing and no positioning suffix', () => {
  for (const timing of [
    '00:00:00.000 --> 00:00:01.000', '00:00:00 --> 00:00:01', '00:00:00,00 --> 00:00:01,000',
    '00:00:00,000 --> 00:00:01,000 X1:1 X2:2 Y1:3 Y2:4', '00:00:00,000 --> 00:00:01,000 align:start',
    '00:00:00,000  --> 00:00:01,000', '00:00:00,000-->00:00:01,000', '00:00:00,000 -> 00:00:01,000',
    '00:00:00,000 --> 00:00:01,000 --> 00:00:02,000', '00:00:00,000 --> 00:00:01,000 ',
    '00:00:00,000 --> 00:60:00,000', '00:00:60,000 --> 00:02:00,000', 'PRIVATE',
  ]) {
    assert.throws(() => whole(`1\n${timing}\nA`), safeError(/HH:MM:SS,mmm/));
  }
});

test('planClip rejects zero, reversed, overlapping or out-of-order intervals, even outside the clip', () => {
  for (const from of ['00:00:01,000', '00:00:01,001']) {
    assert.throws(() => whole(cue(1, from, '00:00:01,000', 'A')), /end.*after.*start/i);
  }
  for (const from of ['00:00:04,999', '00:00:00,000']) {
    const excluded = sample.replace('00:00:05,000 -->', `${from} -->`);
    assert.throws(() => core.planClip(excluded, leftEdge, rightEdge), /overlap/i);
  }
  assert.throws(() => whole(`${sample}\n\n${cue(10, '00:00:01,000', '00:00:02,000', 'A')}`), /overlap/i);
});

test('planClip detects merged blocks, timing injection, markup and position commands in speech', () => {
  for (const srt of [
    sample.replace('\n\n', '\n'), sample.replaceAll('\n\n', '\n'),
    one('A\n00:00:03,000 --> 00:00:04,000\nB'), one('A --> B'), one('<i>PRIVATE</i>'),
    one('2 < 3'), one('3 > 2'), one('{\\an8}PRIVATE'), one('{\\pos(2,4)}A'),
    sample.replace('Before', '<u>PRIVATE</u>'),
  ]) {
    assert.throws(() => core.planClip(srt, '00:00:00', '00:00:01'), safeError(/plain|markup|merged/i));
  }
});

const unsafeCharacters = [
  '\0', '\t', '\r', '\u001B', '\u007F', '\u0085', '\u009F', '\u2028', '\u2029',
  '\u202E', '\u2066', '\uFEFF', '\uFFFD', '\uD800', '\uDC00',
];

test('planClip rejects controls, damaged Unicode and a second BOM without echoing any caption', () => {
  for (const bad of unsafeCharacters) {
    assert.throws(() => whole(one(`PRIVATE${bad}A`)), safeError(/UTF-8|control/i));
  }
  assert.throws(() => whole(`\uFEFF\uFEFF${sample}`), /number|UTF-8|control/i);
  const text = '👩🏽‍🏫 says: 123\nA & B\ne\u0301';
  assert.equal(whole(one(text)).rows[0].text, text);
});

test('exportVtt writes exact LF-delimited WebVTT with no ids, escaping literal ampersands only', () => {
  const plan = core.planClip(sample, '00:00:01', '00:00:05');
  assert.equal(core.exportVtt(plan, new Map()), [
    'WEBVTT', '',
    '00:00:00.000 --> 00:00:01.125', 'First', '',
    '00:00:01.125 --> 00:00:02.250', 'Café &amp; 音楽', 'مرحبًا 🎤', '',
    '00:00:03.100 --> 00:00:04.000', 'Last', '',
  ].join('\n'));
  const literal = whole(one(' A &amp; B && C '));
  assert.equal(core.exportVtt(literal, new Map()),
    'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n A &amp;amp; B &amp;&amp; C \n');
});

const clipped = () => core.planClip(sample, leftEdge, rightEdge);

test('exportVtt applies confirmed edits or omissions by original id without retiming or mutation', () => {
  const plan = clipped();
  const decisions = new Map([[7, null], [4, ' First & second\n世界 ']]);
  assert.equal(core.exportVtt(plan, decisions), [
    'WEBVTT', '',
    '00:00:00.000 --> 00:00:00.375', ' First &amp; second', '世界 ', '',
    '00:00:00.375 --> 00:00:01.500', 'Café &amp; 音楽', 'مرحبًا 🎤', '',
  ].join('\n'));
  assert.deepEqual(plan, clipped());
  assert.deepEqual([...decisions], [[7, null], [4, ' First & second\n世界 ']]);
  const omitFirst = new Map([[4, null], [7, 'Last']]);
  assert.equal(core.exportVtt(plan, omitFirst), [
    'WEBVTT', '',
    '00:00:00.375 --> 00:00:01.500', 'Café &amp; 音楽', 'مرحبًا 🎤', '',
    '00:00:02.350 --> 00:00:02.750', 'Last', '',
  ].join('\n'));
  const both = core.planClip(sample, '00:00:02.126', '00:00:02.127');
  assert.equal(core.exportVtt(both, new Map([[6, '音']])),
    'WEBVTT\n\n00:00:00.000 --> 00:00:00.001\n音\n');
});

test('exportVtt requires an explicit decision on every cut row, including a double cut', () => {
  for (const decisions of [new Map(), new Map([[4, 'First']]), new Map([[7, null]])]) {
    assert.throws(() => core.exportVtt(clipped(), decisions), /confirm|review/i);
  }
  const both = core.planClip(sample, '00:00:02.126', '00:00:02.127');
  assert.throws(() => core.exportVtt(both, new Map()), /confirm|review/i);
});

test('exportVtt accepts decisions only in a Map keyed by ids of cut captions', () => {
  for (const key of [6, 1, 9, 0, '4', 'PRIVATE', {}, NaN]) {
    const decisions = new Map([[4, 'First'], [7, 'Last'], [key, null]]);
    assert.throws(() => core.exportVtt(clipped(), decisions), safeError(/cut/i));
  }
  assert.throws(() => core.exportVtt(whole(sample), new Map([[1, 'Changed']])), /cut/i);
  for (const bad of [undefined, null, [], { 4: 'First', 7: 'Last' }, new Set()]) {
    assert.throws(() => core.exportVtt(whole(sample), bad), /Map/);
  }
});

test('exportVtt refuses to write an empty track after omissions', () => {
  const both = core.planClip(sample, '00:00:02.126', '00:00:02.127');
  assert.throws(() => core.exportVtt(both, new Map([[6, null]])), /at least one/i);
  const two = core.planClip(sample, '00:00:00.500', '00:00:01.100');
  assert.throws(() => core.exportVtt(two, new Map([[1, null], [4, null]])), /at least one/i);
});

test('exportVtt validates each confirmed caption as nonblank plain text, never as a new cue', () => {
  const plan = clipped();
  for (const bad of [
    '', '   ', 'A\n', '\nA', 'A\n\nB', 'A\n \nB', 'A\r\n\r\nB', 'A\n\u00A0\nB',
    '<b>PRIVATE</b>', 'A > B', '{\\an8}PRIVATE', 'PRIVATE\n00:00:00.000 --> 00:00:01.000\nB',
    ...unsafeCharacters.map(char => `PRIVATE${char}A`),
    undefined, false, 0, [], {}, new String('PRIVATE'),
  ]) {
    assert.throws(() => core.exportVtt(plan, new Map([[4, null], [7, bad]])), safeError(/caption|text/i));
  }
  const result = core.exportVtt(plan, new Map([[4, null], [7, 'A\r\nB & C']]));
  assert.ok(result.endsWith('\nA\nB &amp; C\n'));
});

test('a line of invisible formatting alone is not a confirmed or imported caption', () => {
  for (const text of ['\u200B', ' \u200D ', '\u2060', 'Visible\n\u200C\nVisible']) {
    assert.throws(() => whole(one(text)), /blank/i);
    assert.throws(() => core.exportVtt(clipped(), new Map([[4, text], [7, null]])), /blank/i);
  }
});

test('exportVtt rejects injected text even if an uncut row was modified after review', () => {
  const plan = whole(one('Speech'));
  for (const bad of ['PRIVATE\n\n00:00:01.000 --> 00:00:02.000\nInjected', '<b>PRIVATE</b>', null]) {
    plan.rows[0].text = bad;
    assert.throws(() => core.exportVtt(plan, new Map()), safeError(/caption|text/i));
  }
});
