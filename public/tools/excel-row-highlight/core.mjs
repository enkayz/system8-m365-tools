const MAX_COLUMN = 16384;
const MAX_ROW = 1048576;
const STATUS = /^\p{L}[\p{L}\p{M}\p{Nd} ./-]{0,59}$/u;

function invalid(field) {
  const message = {
    range: 'Enter one range from top left to bottom right, like A2:F80, within A1:XFD1048576.',
    column: 'Enter column letters from A to XFD, like D, without a row or $ sign.',
    status: 'Start with a letter. Use up to 60 letters, marks, digits, spaces, hyphens, slashes or periods. '
      + 'Remove trailing spaces and invisible characters.',
    current: 'Enter one cell from A1 to XFD1048576, like $D2, or leave it blank.',
  }[field];
  throw Object.assign(new Error(message), { field });
}

function columnNumber(letters) {
  let number = 0;
  for (const letter of letters) number = number * 26 + letter.charCodeAt(0) - 64;
  return number;
}

function columnLetters(number) {
  let letters = '';
  while (number > 0) {
    number -= 1;
    letters = String.fromCharCode(65 + number % 26) + letters;
    number = Math.floor(number / 26);
  }
  return letters;
}

function parseCell(value, field) {
  if (typeof value !== 'string') invalid(field);
  const match = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]{0,6})$/.exec(value);
  if (!match) invalid(field);
  const [, lockCol, letters, lockRow, digits] = match;
  const col = letters.toUpperCase();
  const x = columnNumber(col);
  const row = Number(digits);
  if (x > MAX_COLUMN || row > MAX_ROW) invalid(field);
  return { col, x, row, lockCol, lockRow };
}

function shifted(ref, dx, dy) {
  if (!ref) return null;
  const x = ref.x + (ref.lockCol ? 0 : dx);
  const row = ref.row + (ref.lockRow ? 0 : dy);
  if (x > MAX_COLUMN || row > MAX_ROW) return null;
  return columnLetters(x) + row;
}

function parseRange(range) {
  if (typeof range !== 'string' || range.length > '$XFD$1048576:$XFD$1048576'.length) invalid('range');
  const parts = range.split(':');
  if (parts.length !== 2) invalid('range');
  const [start, end] = parts.map(value => parseCell(value, 'range'));
  if (start.x > end.x || start.row > end.row) invalid('range');
  return [start, end];
}

function parseColumn(rawColumn) {
  if (typeof rawColumn !== 'string' || !/^[A-Za-z]{1,3}$/.test(rawColumn)) invalid('column');
  const column = rawColumn.toUpperCase();
  if (columnNumber(column) > MAX_COLUMN) invalid('column');
  return column;
}

function checkStatus(status) {
  if (typeof status !== 'string' || !STATUS.test(status) || status.endsWith(' ') ||
      /\p{Default_Ignorable_Code_Point}/u.test(status)) invalid('status');
}

function parseCurrent(current) {
  return current === '' ? null : parseCell(current, 'current');
}

export function validateField(field, value) {
  switch (field) {
    case 'range': return parseRange(value);
    case 'column': return parseColumn(value);
    case 'status': return checkStatus(value);
    case 'current': return parseCurrent(value);
    default: throw new TypeError('Unknown rule field');
  }
}

export function build(input) {
  const { range, column: rawColumn, status, current = '' } = input ?? {};
  const [start, end] = parseRange(range);
  const column = parseColumn(rawColumn);
  checkStatus(status);
  const ref = parseCurrent(current);

  const { col: left, row: top } = start;
  const { col: right, row: bottom } = end;
  const first = left + top;
  // Only the two endpoints on each axis matter, even for a whole-sheet selection.
  const corners = [];
  const rows = top === bottom ? [top] : [top, bottom];
  const cols = left === right ? [start] : [start, end];
  for (const row of rows) {
    for (const { col, x } of cols) {
      const actual = shifted(ref, x - start.x, row - top);
      corners.push({ cell: col + row, expected: column + row, actual });
    }
  }
  return {
    formula: `=$${column}${top}="${status}"`,
    appliesTo: `=$${left}$${top}:$${right}$${bottom}`,
    selection: `${first}:${right}${bottom}`,
    first,
    current: current.toUpperCase(),
    corners,
    matches: ref ? corners.every(c => c.expected === c.actual) : null,
  };
}
