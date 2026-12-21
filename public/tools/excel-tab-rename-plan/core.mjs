export const MAX_ROWS = 200;

function invalid(message, row, col) {
  throw Object.assign(new Error(message), { row, col });
}

export function nameIssue(name, col) {
  if (typeof name !== 'string') return 'Use plain text for the name.';
  if (name === '') return col === 1 ? '' : 'Enter the current name or remove this row.';
  if (name.length > 31) return 'Use a name of 1–31 characters. Nothing is shortened.';
  if (name.startsWith(' ') || name.endsWith(' ')) return 'Spaces are allowed only inside a name.';
  if (/[^A-Za-z0-9 _-]/.test(name)) return 'Use only A–Z, a–z, 0–9, spaces, hyphens and underscores.';
  if (name.toLowerCase() === 'history') return 'History is reserved, in any letter case.';
  return '';
}

function checkPair(pair, row) {
  if (!Array.isArray(pair) || pair.length !== 2) invalid(`Row ${row + 1}: expected a current and a desired name.`, row, 0);
  for (const col of [0, 1]) {
    const issue = nameIssue(pair[col], col);
    if (issue) invalid(`Row ${row + 1}, ${col === 0 ? 'current' : 'desired'} name: ${issue}`, row, col);
  }
}

export function plan(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) invalid(`List 1–${MAX_ROWS} sheets.`);
  for (const [row, pair] of rows.entries()) checkPair(pair, row);
  const current = new Map(), final = new Map();
  rows.forEach(([a, b], row) => {
    for (const [col, name, seen, label] of [[0, a, current, 'current'], [1, b || a, final, 'final']]) {
      const key = name.toLowerCase();
      if (seen.has(key)) invalid(`Row ${row + 1} and row ${seen.get(key) + 1} have the same ${label} name, ignoring case. Check both rows.`, row, col);
      seen.set(key, row);
    }
  });
  const occupied = new Set(current.keys());
  const pending = rows.filter(([from, to]) => to !== '' && from !== to).map(pair => [...pair]);
  const reserved = new Set([...occupied, ...final.keys()]);
  let suffix = 0;
  const steps = [];
  while (pending.length) {
    const i = pending.findIndex(([, to]) => !occupied.has(to.toLowerCase()));
    let from, to;
    if (i === -1) {
      // With unique targets, every remaining move is in a cycle.
      from = pending[0][0];
      do { to = `S8_Temp_${++suffix}`; } while (reserved.has(to.toLowerCase()));
      pending[0][0] = to;
    } else {
      [from, to] = pending.splice(i, 1)[0];
    }
    occupied.delete(from.toLowerCase());
    occupied.add(to.toLowerCase());
    steps.push([from, to]);
  }
  return { steps, undo: steps.slice().reverse().map(([a, b]) => [b, a]) };
}

export function parseList(text) {
  if (typeof text !== 'string' || text === '') invalid('Paste at least one current name.');
  if (text.length > 13000) invalid('Paste at most 13,000 characters at a time.');
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop(); // A single final line ending terminates the last record.
  if (lines.length > MAX_ROWS) invalid(`List at most ${MAX_ROWS} sheets.`);
  return lines.map((line, i) => {
    const fields = line.split('\t');
    if (fields.length > 2) invalid(`Row ${i + 1}: paste at most two tab-separated columns.`);
    if (fields.length === 1) fields.push('');
    checkPair(fields, i);
    return fields;
  });
}
