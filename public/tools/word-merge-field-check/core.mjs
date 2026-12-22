export const MAX_INPUT_UNITS = 20000;
const stripFinalTerminator = text => text.replace(/(?:\r\n|\n)$/, '');

function indexNames(names) {
  const groups = new Map();
  names.forEach((name, i) => {
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i + 1);
  });
  return groups;
}

function invalid(input, message) {
  throw Object.assign(new Error(message), {input});
}

function checkInput(text, input) {
  if (typeof text !== 'string') invalid(input, 'Supply plain text.');
  if (text.length > MAX_INPUT_UNITS) invalid(input, 'Limit each input to 20,000 UTF-16 code units. Nothing has been checked.');
}

function checkLabel(name, input, position) {
  if (name.length > 128) invalid(input, `${position}: limit each name to 128 UTF-16 code units. Do not shorten it to force a match.`);
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name)) invalid(input, `${position}: control characters, hidden formatting or invalid text cannot be compared. Check it manually.`);
}

export function parseHeaders(text) {
  checkInput(text, 'headers');
  const row = stripFinalTerminator(text);
  if (/[\r\n]/.test(row)) invalid('headers', 'Paste just one header row. Remove all other rows, including empty rows.');
  if (!row) invalid('headers', 'Paste the Excel header row.');
  const cells = row.split('\t');
  if (cells.length > 128) invalid('headers', 'Use at most 128 columns.');
  return cells.map((name, i) => {
    checkLabel(name, 'headers', `Column ${i+1}`);
    if (name.startsWith('"') && !/^"[^"]+"$/u.test(name)) {
      invalid('headers', `Column ${i+1}: ambiguous quoted text. Check the actual heading in Excel; quoted TSV or embedded tabs are not supported.`);
    }
    if (!name.trim()) invalid('headers', `Column ${i+1} is blank. Give it a heading in Excel and copy the row again.`);
    return name;
  });
}

function unsupportedField(name) {
  // Recognize display placeholders and instruction syntax, not substrings in identifiers.
  return /[«»{}\u0013-\u0015]/u.test(name)
    || /^\s*MERGEFIELD(?:\s|$)/i.test(name)
    || /(?:^|\s)\\\S|\\[*@#]/u.test(name)
    || (/^\s*IF\s+\S/i.test(name) && /[=<>]/u.test(name))
    || /^\s*(?:NEXTIF|SKIPIF)\s+.+/i.test(name)
    || /^\s*(?:address ?block|greeting ?line|next ?record(?: ?if)?|skip ?record ?if|skipif|nextif)\s*$/i.test(name);
}

export function parseFields(text) {
  checkInput(text, 'fields');
  const body = stripFinalTerminator(text);
  if (!body) invalid('fields', 'Enter at least one individual Word merge field name.');
  const lines = body.split(/\r?\n/);
  if (lines.length > 128) invalid('fields', 'Use at most 128 field lines.');
  return lines.map((s, i) => {
    const name = s.startsWith('«') && s.endsWith('»') ? s.slice(1,-1) : s;
    if (!name.trim()) invalid('fields', `Line ${i+1} is blank. Remove the empty line or enter the field name.`);
    if (name.includes('\t')) invalid('fields', `Line ${i+1} contains a tab. Use one name per line.`);
    checkLabel(name, 'fields', `Line ${i+1}`);
    if (unsupportedField(name)) {
      invalid('fields', `Line ${i+1}: enter an individual field name, not a field code, switch or composite field. Use plain text or one complete «Name».`);
    }
    return name;
  });
}

export function compare(fieldText, headerText) {
  const names = parseFields(fieldText);
  const headings = parseHeaders(headerText);
  const indexed = indexNames(headings);
  const spellingKey = s => s.toLowerCase().replace(/[ _]/g, '');
  const spellings = indexNames(headings.map(spellingKey));
  const wordNames = indexNames(names);
  const fields = Array.from(wordNames, ([name, lines]) => {
    const columns = indexed.get(name) ?? [];
    const key = spellingKey(name);
    const neighbors = key ? spellings.get(key) : undefined;
    const suggestions = (neighbors ?? []).filter(col => headings[col-1] !== name);
    let status = 'missing';
    if (columns.length) status = columns.length === 1 ? 'exact' : 'ambiguous-exact';
    else if (suggestions.length) status = suggestions.length === 1 ? 'similar' : 'ambiguous-similar';
    const row = {name, lines, status, columns};
    if (suggestions.length) row.suggestions = suggestions;
    return row;
  });
  const duplicates = Array.from(indexed, ([name, columns]) => ({name, columns})).filter(group => group.columns.length > 1);
  const unused = headings.flatMap((name, i) => wordNames.has(name) ? [] : [i+1]);
  return {fields, headings, duplicates, unused};
}

export const VERSION = '1.0.0';
const quote = s => JSON.stringify(s);
const positions = (noun, numbers) => `${noun}${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')}`;
const columnLabel = (r, c) => `column ${c} ${quote(r.headings[c-1])}`;

const verdict = {
  exact:'Exact spelling', missing:'Missing heading', similar:'No exact heading · similar spelling',
  'ambiguous-similar':'No exact heading · several candidates', 'ambiguous-exact':'Ambiguous · duplicate heading'
};
export function fieldFinding(r, f) {
  const location = `Word ${positions('line', f.lines)}`;
  const finding = verdict[f.status];
  const notes = [];
  if (f.columns.length) notes.push(`Excel ${positions('column', f.columns)}.`);
  if (f.suggestions) notes.push(`${f.columns.length ? 'Other similar headings' : 'Suggestions only'}: ${f.suggestions.map(c => columnLabel(r, c)).join('; ')}.`);
  if (!f.columns.length && !f.suggestions) notes.push('No similar spelling found.');
  return {location, name:quote(f.name), finding, detail:notes.join(' ')};
}

export const scope = 'Names only. An exact spelling does not confirm which column Word will use or what it will print.';
export const positionHelp = 'Line and column numbers start at 1 in the pasted inputs, not in your files.';
export const quotingHelp = String.raw`Names are in double quotes; \" is a literal quote and \\ is a literal backslash.`;
export const hasEscapes = r => [...r.headings, ...r.fields.map(f => f.name)].some(s => /["\\]/u.test(s));
export const fieldHelp = 'For a missing heading, check for a renamed or omitted column. Suggestions ignore case, ordinary spaces and underscores; they are not bindings. Confirm the intended column, then use Insert Merge Field in Word to replace the field if needed.';
export const duplicateHelp = 'Check what each duplicate column contains in Excel. Give the columns distinct headings in a copy, reconnect it in Word and check the names again.';
export const unusedHelp = 'Unused here means no listed Word field has that exact spelling. Keep extra headings if they are not needed, or insert the intended field in Word. Do not delete columns based on this list.';
export const previewSteps = [
  'In a copy of the template, use Mailings → Select Recipients → Use an Existing List. Select the intended workbook and the correct worksheet or table.',
  'If the template uses Address Block or Greeting Line, use Match Fields in Word to check each component separately.',
  'Turn on Mailings → Preview Results. Use Next and Previous to inspect several records, including one with a blank optional value. Compare each field with the expected value in that recipient’s Excel row.',
  'Look for the wrong recipient or column, unexpected blanks, field names still showing, stray punctuation and incorrect date or number formatting. Stop before Finish & Merge if anything is wrong; correct the source or template and preview again.'
];
export const duplicateLines = r => r.duplicates.map(d => `${quote(d.name)} — Excel ${positions('column',d.columns)}.`);
export const unusedLines = r => r.unused.map(c => `Excel ${columnLabel(r,c)}`);

export function checklist(r, date = new Date()) {
  const rows = r.fields.map(f => {
    const a = fieldFinding(r, f);
    return `[ ] ${a.location}: ${a.name} — ${a.finding}. ${a.detail}`;
  });
  const items = a => a.length ? a.map(s => '[ ] '+s) : ['None.'];
  return [`Word Merge Field Check · ${VERSION}`, `Checked: ${date.toISOString()} (UTC)`, scope, positionHelp, ...(hasEscapes(r) ? [quotingHelp] : []),
    '', 'Word fields', fieldHelp, ...rows,
    '', 'Duplicate headings', ...(r.duplicates.length ? [duplicateHelp] : []), ...items(duplicateLines(r)),
    '', 'Unused headings', ...(r.unused.length ? [unusedHelp] : []), ...items(unusedLines(r)),
    '', 'Check in Word', ...items(previewSteps), ''].join('\n');
}
