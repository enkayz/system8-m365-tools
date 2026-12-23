// Synthetic, hand-entered pagination only; no documents or customer data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPlan} from '../public/tools/word-section-print-range/core.mjs';
const row = (count, first) => ({count, first});

test('physical position is offset from the supplied first logical page', () => {
  assert.equal(buildPlan([row('6','8')], '4').range, 'p11s1');
});

test('a selection across a restart and a continuation splits at both section boundaries', () => {
  const p = buildPlan([row(2,5),row(3,1),row(4,4)], '2-7');
  assert.equal(p.range, 'p6s1,p1s2-p3s2,p4s3-p5s3');
  assert.deepEqual(p.pieces, [
    {section:1, from:2, to:2, logicalFrom:6, logicalTo:6, token:'p6s1'},
    {section:2, from:3, to:5, logicalFrom:1, logicalTo:3, token:'p1s2-p3s2'},
    {section:3, from:6, to:7, logicalFrom:4, logicalTo:5, token:'p4s3-p5s3'}
  ]);
  assert.deepEqual(p.sections.map(s=>[s.section,s.from,s.to,s.first,s.last]), [[1,1,2,5,6],[2,3,5,1,3],[3,6,9,4,7]]);
  assert.equal(p.total, 9);
});

test('unordered, repeated, overlapping and adjacent requests produce one ascending physical union', () => {
  const p = buildPlan([row(2,5),row(3,1),row(4,4)], ' 9, 3 - 5, 4, 2-3, 7, 7 ');
  assert.equal(p.range, 'p6s1,p1s2-p3s2,p5s3,p7s3');
  assert.equal(p.physical, '2-5,7,9');
  assert.equal(p.selected, 6);
  assert.equal(buildPlan([row(3,7)], '2,3,1').range, 'p7s1-p9s1');
});

test('rejects incomplete, non-decimal or oversized section maps without inferring missing numbers', () => {
  for (const rows of [[], null, Array(65).fill(row(1,1)), Array(2), [null], [{}],
    [row('',1)], [row(0,1)], [row(1,0)], [row(1,'')], [row('03',1)], [row(1,'iv')],
    [row(1,'1-1')], [row(' 1',1)], [row('1\n',1)], [row('1e2',1)], [row(true,1)],
    [row('９',1)], [row(1.5,1)], [row(Infinity,1)], [row(1,null)], [row(1, {})],
    [row(9999,1),row(1,1)], [row(2,9999)], [row('1'.repeat(10000),1)]]) {
    assert.throws(() => buildPlan(rows,'1'), /section/i);
  }
  assert.equal(buildPlan([row(9999,1)],'9999').range, 'p9999s1');
  assert.equal(buildPlan(Array(64).fill(row(1,1)), '64').range, 'p1s64');
});

test('rejects an entire physical selection instead of clipping, coercing or silently skipping a term', () => {
  for (const sel of [null, 1, '', ' ', '2,', ',1', '2,,3', '0', '01', '-1', '3-', '5-4',
    '3,9-11', '11', '1e1', '1.0', '+1', '1/2', '1;2', '1–3', '1\n2', '1\n', '１', 'p1s1',
    '<b>2</b>', '1\u202e', ' '.repeat(2048)+'1', Array(129).fill('1').join(',')]) {
    assert.throws(() => buildPlan([row(10,1)],sel), e => e.field === 'positions', String(sel).slice(0,12));
  }
  assert.equal(buildPlan([row(1,3)], ' '.repeat(2047)+'1').range, 'p3s1');
  assert.equal(buildPlan([row(1,3)], Array(128).fill('1').join(',')).range, 'p3s1');
});

test('output ceiling blocks the entire range and advises splitting, never silently truncates', () => {
  const odd = n => Array.from({length:n}, (_,i)=>String(1+2*i)).join(',');
  const fixtures = [[199, 25, 1000], [200, 26, 986], [201, 26, 988]];
  for (const [length, n, first] of fixtures) {
    const run = () => buildPlan([row(100,first)], odd(n)).range;
    if (length <= 200) assert.equal(run().length, length);
    else assert.throws(run, /200.*[Ss]plit/);
  }
});

// Independent page-by-page oracle: decode Word references against a synthetic booklet,
// rather than recomputing physical-to-logical offsets with the production interval algorithm.
test('every nonempty subset round-trips to the exact physical pages, once, in document order', () => {
  const layouts = [
    [[5,6], [1,2,3], [4,5,6]],
    [[1], [1], [1], [7,8], [7], [7,8]],
    [[9,10,11,12,13,14,15,16]]
  ];
  for (const layout of layouts) {
    const pages = layout.flatMap((nums,i)=>nums.map(n => `p${n}s${i+1}`));
    const sections = layout.map(nums => row(nums.length,nums[0]));
    for (let mask=1; mask<2**pages.length; mask++) {
      const wanted = pages.map((_,i)=>i+1).filter(n => mask & (1 << (n-1)));
      const shuffled = [...wanted].reverse().concat(wanted[0]);
      const p = buildPlan(sections, shuffled.join(','));
      const actual = p.range.split(',').flatMap(token => {
        assert.match(token, /^p\d+s\d+(?:-p\d+s\d+)?$/);
        const [a,b=a] = token.split('-');
        assert.equal(a.split('s')[1], b.split('s')[1]);
        const i = pages.indexOf(a), j = pages.indexOf(b);
        assert.ok(i >= 0 && j >= i);
        return Array.from({length:j-i+1}, (_,k)=>i+k+1);
      });
      assert.deepEqual(actual,wanted);
      assert.equal(p.selected, wanted.length);
    }
  }
  assert.equal(buildPlan(Array(12).fill(row(1,4)), '9-12').range, 'p4s9,p4s10,p4s11,p4s12');
});

test('oversized selection is reported as oversized even when it begins with a long run of spaces', () => {
  assert.throws(() => buildPlan([row(1,1)], ' '.repeat(2050)+'1'), /2048.*[Ss]plit/);
});
