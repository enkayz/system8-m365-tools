import test from 'node:test';
import assert from 'node:assert/strict';

import { handoff } from '../public/tools/excel-date-handoff/core.mjs';

// All serials and dates in this suite are synthetic or published examples.
const sample = { column: '\r\n40729\r\n\r\n40730\r\n\r\n', row: '2', date: '2011-07-05', target: '1904' };
const convert = (changes = {}) => handoff({ ...sample, ...changes });

test('an original date on pasted row two identifies the source and preserves all blank positions', () => {
  const result = convert();
  assert.equal(result.ok, true);
  assert.equal(result.source, '1900');
  assert.equal(result.target, '1904');
  assert.equal(result.text, '\n39267\n\n39268\n\n');
  assert.deepEqual(result.rows, [null, { before: 40729, after: 39267, date: '2011-07-05' }, null,
    { before: 40730, after: 39268, date: '2011-07-06' }, null]);
});

function blocked(result, field, pattern, row) {
  assert.equal(result.ok, false, 'no invalid row may produce a result');
  for (const key of ['rows', 'text']) assert.ok(!(key in result), 'no partial output on failure');
  const issue = result.issues.find(i => i.field === field && (row === undefined || i.row === row));
  assert.ok(issue, `expected ${field} issue at ${row ?? 'form'}`);
  assert.match(issue.message, pattern);
}

test('only real days representable in both systems reach the target, including epoch and upper boundaries', () => {
  const single = (column, date, target) => convert({ column, row: '1', date, target });
  for (const [n, d] of [['1','1900-01-01'], ['59','1900-02-28'], ['61','1900-03-01']]) {
    assert.equal(single(n, d, '1900').text, n + '\n');
    blocked(single(n, d, '1904'), 'column', /before.*1904/i, 1);
  }
  assert.equal(single('0', '1904-01-01', '1900').text, '1462\n');
  assert.equal(single('60', '1904-03-01', '1900').text, '1522\n');
  assert.equal(single('1462', '1904-01-01', '1904').text, '0\n');
  blocked(convert({column:'60\n40729'}), 'column', /60.*1900.*not a real/i, 1);
  blocked(convert({column:'0\n40729'}), 'column', /zero|0.*1904/i, 1);
  for (const [target, sourceMax, targetMax] of [['1900',2957003,2958465], ['1904',2958465,2957003]]) {
    assert.equal(single(String(sourceMax), '9999-12-31', target).text, targetMax + '\n');
    blocked(convert({column:`${sourceMax}\n${sourceMax + 1}`,row:'1',date:'9999-12-31',target}), 'column', /9999-12-31/i, 2);
  }
});

test('a real matching source anchor and a stated destination are required; never guess either', () => {
  for (const target of ['', undefined, 'automatic', 1900, 'toString']) blocked(convert({target}), 'target', /choose.*destination/i);
  for (const row of ['', '0', '6', '-1', '2.0', '2e0', ' 2', '2\t', '00', null]) blocked(convert({row}), 'row', /pasted row/i);
  blocked(convert({row:'1'}), 'row', /blank/i, 1);
  for (const date of ['', '1900-02-29', '2011-02-29', '2011-7-5', '2011-07-32', '2011-07-05T00:00:00Z', '0000-01-01']) {
    blocked(convert({date}), 'date', /real.*date/i);
  }
  blocked(convert({date:'2011-07-06'}), 'date', /2011-07-05.*2015-07-06/i, 2);
  blocked(convert({column:'60', row:'1', date:'1900-03-01'}), 'date', /1900.*not a real date.*1904.*1904-03-01/i, 1);
  assert.equal(convert({target:'1900'}).text, '\n40729\n\n40730\n\n');
  assert.equal(convert({column:'35123',row:'1',date:'2000-02-29',target:'1900'}).text, '36585\n');
});

test('one raw numeric cell per line: report every bad row without coercion, hiding or echoing its content', () => {
  const cases = [
    [' 40729', /space/i], ['40729 ', /space/i], [' ', /space/i], ['\u00a0', /space/i],
    ['40729\t', /tab|column/i], ['\t', /tab|column/i], ['40729\t40730', /tab|column/i],
    ['40729.5', /time|fraction/i], ['40729.0', /decimal|whole/i],
    ['Date', /header/i], ['=1+1', /formula/i], ['<b>synthetic</b>', /digits|text/i],
    ['+40729', /digits/i], ['-1', /digits/i], ['4e4', /digits/i], ['12,345', /digits/i],
    ['１', /digits/i], ['\u2028', /space|digits/i], ['9007199254740993', /digits|range/i], ['12345678', /digits|range/i],
  ];
  const result = convert({column:['40729', ...cases.map(([v]) => v)].join('\n'),row:'1'});
  assert.equal(result.ok, false);
  assert.equal(result.issues.length, cases.length);
  for (const [i,[,re]] of cases.entries()) blocked(result, 'column', re, i+2);
  assert.ok(!JSON.stringify(result).includes('synthetic'));
  for (const column of ['', '\r\n\r\n', '\n', undefined]) blocked(convert({column}), 'column', /paste.*serial/i);
  for (const eol of ['\n','\r','\r\n']) {
    for (const ending of ['', eol]) assert.equal(convert({column:['','0040729'].join(eol)+ending}).text, '\n39267\n');
  }
});

test('bound column work without truncating a paste or dropping a blank row', () => {
  const args = {row:'1',column:'40729\n'.repeat(10_000)};
  const full = convert(args);
  assert.equal(full.rows.length, 10_000);
  assert.equal(full.text, '39267\n'.repeat(10_000));
  blocked(convert({...args,column:args.column+'\n'}), 'column', /10,000 rows/);
  blocked(convert({column:'9'.repeat(100_001)}), 'column', /100,000 characters/);
  blocked(convert({column:'9'.repeat(100_000)}), 'column', /digits/, 1);
});
