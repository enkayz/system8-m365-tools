// Input uses hundredths. Division by 1, 2 or 4 is exact in ten-thousandths.
function hundredths(text) {
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function measurement(count, divisor = 1) {
  const ticks = count * 100 / divisor;
  const fraction = String(ticks % 10000).padStart(4, '0').replace(/0+$/, '');
  return String(Math.floor(ticks / 10000)) + (fraction ? '.' + fraction : '');
}

export function inputIssue(field, text) {
  if (field === 'unit') return text === 'in' || text === 'cm' ? '' : 'Choose centimetres or inches.';
  if (field === 'body') {
    if (typeof text === 'string' && text.length <= 3 && /^[0-9]{1,3}$/.test(text) && Number(text) >= 4 && Number(text) <= 400) return '';
    return 'Enter a whole number from 4 to 400, without a sign or unit.';
  }
  if (typeof text === 'string' && text.length <= 7 && /^[0-9]{1,4}(?:\.[0-9]{1,2})?$/.test(text) && hundredths(text) > 0) return '';
  return 'Enter a positive number up to 9999.99, with no sign or unit and at most two decimal places.';
}

export function planPoster({ unit, width, height, body }) {
  for (const [field, value] of Object.entries({unit, width, height, body})) {
    const message = inputIssue(field, value);
    if (message) return { kind: 'invalid', field, message };
  }
  const w = hundredths(width), h = hundredths(height);
  const [min, max] = unit === 'in' ? [100, 5600] : [254, 14224];
  const divisor = [1, 2, 4].find(d => Math.min(w, h) >= min * d && Math.max(w, h) <= max * d);
  if (!divisor) return { kind: 'no-fit', unit };
  const points = Number(body);
  if (points % divisor !== 0) return { kind: 'invalid', field: 'body',
    message: `For a whole-point slide font at this scale, choose a printed size that is a multiple of ${divisor} pt (for example, 32 pt).` };
  return { kind: 'plan', unit, divisor, finishedWidth: measurement(w), finishedHeight: measurement(h),
    printedBody: String(points), slideWidth: measurement(w, divisor), slideHeight: measurement(h, divisor),
    slideBody: String(points / divisor) };
}
