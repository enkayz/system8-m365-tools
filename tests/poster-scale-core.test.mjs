import test from 'node:test';
import assert from 'node:assert/strict';
import { planPoster } from '../public/tools/powerpoint-poster-scale/core.mjs';

// Synthetic measurements only. Width always precedes height.
const plan = (unit, width, height, body = '32') => planPoster({ unit, width, height, body });

test('full-size poster retains finished dimensions and body type in the slide setup', () => {
  assert.deepEqual(plan('cm', '84.10', '118.90', '32'), {
    kind: 'plan', unit: 'cm', divisor: 1, finishedWidth: '84.1', finishedHeight: '118.9', printedBody: '32',
    slideWidth: '84.1', slideHeight: '118.9', slideBody: '32'
  });
});

test('a long edge selects half or quarter scale for both axes and body text without rounding', () => {
  for (const [unit, w, h, d, sw, sh, sb] of [
    ['in','48','72',2,'24','36','16'], ['in','112.01','4.01',4,'28.0025','1.0025','8'],
    ['cm','10.17','284.49',4,'2.5425','71.1225','8'], ['cm','142.25','80.01',2,'71.125','40.005','16']
  ]) {
    const p = plan(unit, w, h);
    assert.deepEqual([p.divisor, p.slideWidth, p.slideHeight, p.slideBody], [d,sw,sh,sb]);
  }
});

test('inclusive slide boundaries and unequal axes distinguish no supported fit from a valid scale', () => {
  for (const [unit, small, large, expected] of [
    ['in','1','56',1], ['in','0.99','56',0], ['in','1.99','56.01',0], ['in','2','112',2],
    ['in','3.99','112.01',0], ['in','4','224',4], ['in','4','224.01',0],
    ['cm','2.54','142.24',1], ['cm','2.53','142.24',0], ['cm','5.08','284.48',2],
    ['cm','5.07','142.25',0], ['cm','10.16','568.96',4], ['cm','10.15','284.49',0], ['cm','10.16','568.97',0]
  ]) {
    for (const [w,h] of [[small,large],[large,small]]) {
      const p = plan(unit,w,h);
      if (expected) assert.deepEqual([p.kind,p.divisor],['plan',expected]);
      else assert.deepEqual(p, {kind:'no-fit', unit});
    }
  }
});

test('rejects invalid or oversize raw entries before parsing; never repairs signs, markup or units', () => {
  for (const bad of ['', '0', '0.00', '-3', '+6', '23.', '.5', '1,5', '1e2', '14.678', '1 in', ' 40', '40\n',
    '２４', '<b>20</b>', '1'.repeat(10000), 30, null]) {
    for (const field of ['width','height']) {
      const p = planPoster({unit:'in',width:'36',height:'48',body:'32',[field]:bad});
      assert.deepEqual([p.kind,p.field], ['invalid',field]);
    }
  }
  for (const bad of ['inches','px',null,'CM']) {
    const p = plan(bad,'36','48'); assert.deepEqual([p.kind,p.field],['invalid','unit']);
  }
  for (const bad of ['', '3', '401', '+4','-8','16.0','32\n', '20pt','<b>32</b>', '9'.repeat(10000),16,null]) {
    const p = plan('in','36','48',bad); assert.deepEqual([p.kind,p.field], ['invalid','body']);
  }
  assert.equal(plan('cm','9999.99','100').kind, 'no-fit');
  assert.equal(plan('cm','10000','100').kind, 'invalid');
  assert.equal(plan('in','36','48','4').slideBody,'4');
  assert.equal(plan('in','36','48','400').slideBody,'400');
});

test('offers a body-size correction at the chosen scale instead of silently rounding a fractional point', () => {
  for (const [w,h,body,d] of [['72','48','33',2],['200','80','34',4]]) {
    const p = plan('in',w,h,body);
    assert.equal(p.kind,'invalid'); assert.equal(p.field,'body');
    assert.match(p.message, new RegExp(`multiple of ${d}`));
    assert.equal(plan('in',w,h,'36').slideBody, String(36/d));
  }
  assert.equal(plan('in','48','36','33').slideBody,'33');
});

test('round-trips the exact dimensions at every candidate edge against an integer oracle', () => {
  // Independent unit: 1/10,000. Probe +/- one input hundredth around each candidate limit on each axis.
  const ticks = text => BigInt((text.split('.')[0] + (text.split('.')[1] ?? '').padEnd(4,'0')));
  for (const [unit,min,max] of [['in',10000n,560000n],['cm',25400n,1422400n]]) {
    const values = [min,max].flatMap(b => [1n,2n,4n].flatMap(d => [-100n,0n,100n].map(offset => b*d+offset)));
    const input = v => `${v/10000n}.${String(v%10000n).padStart(4,'0').slice(0,2)}`;
    for (const w of values) for (const h of values) {
      const d = [1n,2n,4n].find(f => [w,h].every(v => v >= min*f && v <= max*f));
      const p = plan(unit,input(w),input(h));
      if (!d) { assert.equal(p.kind,'no-fit'); continue; }
      assert.equal(BigInt(p.divisor),d);
      assert.deepEqual([ticks(p.slideWidth)*d,ticks(p.slideHeight)*d,BigInt(p.slideBody)*d],[w,h,32n]);
    }
  }
});
