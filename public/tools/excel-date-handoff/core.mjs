const DAY = 86_400_000;
const maxRows = 10_000;
const maxChars = 100_000;
// For 1900, this base includes Excel's inserted day; serials before 60 need one day added.
const epochs = { '1900': Date.UTC(1899, 11, 30), '1904': Date.UTC(1904, 0, 1) };

const last = Date.UTC(9999, 11, 31);
const march1900 = Date.UTC(1900, 2, 1);

function dayFor(serial, system) {
  if (!Number.isSafeInteger(serial) || serial < 0) return null;
  if (system === '1900' && (serial === 0 || serial === 60)) return null;
  const early = system === '1900' && serial < 60;
  const day = epochs[system] + (serial + (early ? 1 : 0)) * DAY;
  return day <= last ? day : null;
}

function serialFor(day, system) {
  if (system === '1904' && day < epochs['1904']) return null;
  return (day - epochs[system]) / DAY - (system === '1900' && day < march1900 ? 1 : 0);
}

const systems = ['1900', '1904'];
const iso = day => new Date(day).toISOString().slice(0, 10);
const failure = (field, message, row) => ({ ok: false, issues: [{ field, message, row }] });

function cellProblem(line) {
  if (line.includes('\t')) return 'Tab found. Copy one column only, without tabs.';
  if (line.startsWith('=')) return 'Paste the numeric result, not a formula.';
  if (/\s/u.test(line)) return 'Remove spaces and other whitespace. For a blank cell, leave the line empty.';
  if (/^[0-9]*\.[0-9]+$/.test(line)) return 'Decimal serials can include a time. Supply a whole date; nothing is rounded.';
  if (line.length > 7 || /[^0-9]/.test(line)) return 'Use 1–7 digits only. Remove headers, text, signs and separators.';
  return '';
}

export function handoff({ column, row, date, target }) {
  if (typeof column !== 'string') return failure('column', 'Paste a column of whole-date serials.');
  if (column.length > maxChars) return failure('column', 'Paste no more than 100,000 characters at a time.');
  const lines = column.split(/\r\n|[\r\n]/, maxRows + 2);
  if (lines.at(-1) === '') lines.pop(); // One final newline terminates the preceding row.
  if (lines.length > maxRows) return failure('column', 'Paste no more than 10,000 rows, including blanks.');
  const issues = [];
  const values = lines.map((line, i) => {
    if (line === '') return null;
    const message = cellProblem(line);
    if (message) issues.push({ field: 'column', row: i + 1, message });
    return message ? null : Number(line);
  });
  if (issues.length) return { ok: false, issues };
  if (values.every(v => v === null)) return failure('column', 'Paste at least one whole-date serial.');
  const index = typeof row === 'string' && /^[1-9][0-9]{0,4}$/.test(row) ? Number(row) : 0;
  if (index < 1 || index > values.length) {
    return failure('row', `Enter a pasted row number from 1 to ${values.length}. Count blank rows too.`);
  }
  const anchor = values[index - 1];
  if (anchor === null) return failure('row', 'This row is blank. Choose a row with a known original date.', index);
  const known = typeof date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) ? Date.parse(date + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(known) || date < '1900-01-01' || iso(known) !== date) {
    return failure('date', 'Enter a real original date between 1900-01-01 and 9999-12-31.');
  }
  const matches = systems.filter(system => dayFor(anchor, system) === known);
  if (matches.length !== 1) {
    const candidates = systems.map(system => {
      const day = dayFor(anchor, system);
      return `${system}: ${day === null ? 'not a real date in range' : iso(day)}`;
    });
    return failure('date', `Check the original date and pasted row. ${candidates.join('; ')}.`, index);
  }
  if (!systems.includes(target)) return failure('target', 'Choose the destination workbook’s date system.');
  const source = matches[0];
  const rows = values.map((before, i) => {
    if (before === null) return null;
    const day = dayFor(before, source);
    const after = day === null ? null : serialFor(day, target);
    if (after === null) {
      let message = 'Outside the source date range. Check the original value; the last date is 9999-12-31.';
      if (day !== null) message = 'This date is before 1904-01-01. The destination cannot represent it; handle this row separately.';
      else if (before === 60) message = 'Serial 60 in the 1900 system is not a real date. Check the original cell.';
      else if (before === 0) message = 'Zero is a date only in the 1904 system. Check the original cell.';
      issues.push({ field: 'column', row: i + 1, message });
      return null;
    }
    return { before, after, date: iso(day) };
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, source, target, rows, text: rows.map(r => (r?.after ?? '') + '\n').join('') };
}
