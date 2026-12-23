export const LIMITS = Object.freeze({sections: 64, page: 9999, input: 2048, terms: 128, output: 200});

function fail(message, field, section) {
  throw Object.assign(new RangeError(message), {field, section});
}

function sectionNumber(value, field, section) {
  if (typeof value === 'number' ? Number.isInteger(value) && value >= 1 && value <= LIMITS.page
    : typeof value === 'string' && value.length <= 4 && /^[1-9][0-9]*$/.test(value)) return Number(value);
  const label = field === 'count' ? 'physical page count' : 'first logical page';
  fail(`Section ${section}: enter the ${label} as a whole number from 1 to ${LIMITS.page}, without leading zeros.`, field, section);
}

function mapSections(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > LIMITS.sections) {
    fail(`Enter between 1 and ${LIMITS.sections} sections in document order.`, 'count', 1);
  }
  let total = 0;
  return Array.from(rows, (row, index) => {
    const section = index + 1;
    const count = sectionNumber(row?.count, 'count', section);
    const first = sectionNumber(row?.first, 'first', section);
    const from = total + 1, last = first + count - 1;
    total += count;
    if (total > LIMITS.page) fail(`Section ${section} takes the document beyond this tool’s ${LIMITS.page}-page limit.`, 'count', section);
    if (last > LIMITS.page) fail(`Section ${section} would end above logical page ${LIMITS.page}. Check its first page and count.`, 'first', section);
    return {section, from, to: total, first, last};
  });
}

function intersect(sections, intervals) {
  const pieces = [];
  for (const s of sections) {
    for (const [start, end] of intervals) {
      const from = Math.max(start, s.from), to = Math.min(end, s.to);
      if (to < from) continue;
      const logicalFrom = s.first + from - s.from, logicalTo = s.first + to - s.from;
      const ref = n => `p${n}s${s.section}`;
      const token = from === to ? ref(logicalFrom) : `${ref(logicalFrom)}-${ref(logicalTo)}`;
      pieces.push({section: s.section, from, to, logicalFrom, logicalTo, token});
    }
  }
  return pieces;
}

function parseIntervals(selection, total) {
  const reject = message => fail(message, 'positions');
  if (typeof selection === 'string' && selection.length > LIMITS.input) {
    reject(`Use at most ${LIMITS.input} characters. Split the selection into smaller jobs.`);
  }
  if (typeof selection !== 'string' || !/[^ ]/.test(selection)) {
    reject('Enter the physical positions to print, counting the cover as position 1.');
  }
  const terms = selection.split(',');
  if (terms.length > LIMITS.terms) reject(`Use at most ${LIMITS.terms} comma-separated items. Split the selection into smaller jobs.`);
  const intervals = terms.map((part, index) => {
    const match = /^ *([1-9][0-9]{0,3}) *(?:- *([1-9][0-9]{0,3}) *)?$/.exec(part);
    if (!match) reject(`Item ${index + 1}: enter a positive position or a range like 2-4. Separate items with commas; use digits without leading zeros.`);
    const from = Number(match[1]), to = Number(match[2] ?? match[1]);
    if (from > to) reject(`Item ${index + 1}: put the smaller position first.`);
    if (to > total) reject(`Item ${index + 1} goes beyond the ${total} physical ${total === 1 ? 'page' : 'pages'} in the section map.`);
    return [from, to];
  }).sort((a, b) => a[0] - b[0]);
  const union = [];
  for (const [from, to] of intervals) {
    const last = union.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else union.push([from, to]);
  }
  return union;
}

export function buildPlan(rows, selection) {
  const sections = mapSections(rows);
  const intervals = parseIntervals(selection, sections.at(-1).to);
  const pieces = intersect(sections, intervals);
  const physical = intervals.map(([a, b]) => a === b ? String(a) : `${a}-${b}`).join(',');
  const selected = intervals.reduce((sum, [a, b]) => sum + b - a + 1, 0);
  const range = pieces.map(p => p.token).join(',');
  if (range.length > LIMITS.output) {
    fail(`The Pages text exceeds this tool’s ${LIMITS.output}-character limit. Split the physical selection into smaller jobs; keep the full section map.`, 'positions');
  }
  return {sections, total: sections.at(-1).to, pieces, range, physical, selected};
}
