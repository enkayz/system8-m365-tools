import {
  MAX_INPUT_UNITS, compare, checklist, parseFields, parseHeaders, fieldFinding,
  scope, positionHelp, hasEscapes, quotingHelp, fieldHelp, duplicateHelp, unusedHelp,
  duplicateLines, unusedLines, previewSteps
} from './core.mjs';

const el = id => document.getElementById(id);
const node = (tag, text, className) => {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
};
const list = (id, lines) => el(id).replaceChildren(...(lines.length ? lines : ['None.']).map(s => node('li', s)));

function render(r) {
  const exact = r.fields.filter(f => f.status === 'exact').length;
  el('summary').textContent = `Fields with one exact heading: ${exact} of ${r.fields.length}. Duplicate heading names: ${r.duplicates.length}. Unused columns: ${r.unused.length}.`;
  el('scope').textContent = [scope, positionHelp, ...(hasEscapes(r) ? [quotingHelp] : [])].join(' ');
  el('field-help').textContent = fieldHelp;
  el('duplicate-help').textContent = duplicateHelp;
  el('unused-help').textContent = unusedHelp;
  el('duplicate-help').hidden = !r.duplicates.length;
  el('unused-help').hidden = !r.unused.length;
  el('field-list').replaceChildren(...r.fields.map(f => {
    const a = fieldFinding(r, f), row = node('li'), source = node('div'), finding = node('div');
    source.append(node('span', a.location, 'position'), node('bdi', a.name, 'literal'));
    finding.append(node('strong', a.finding, f.status === 'exact' ? 'exact' : 'check'), node('div', a.detail, 'literal detail'));
    row.append(source, finding);
    return row;
  }));
  list('duplicates', duplicateLines(r)); list('unused', unusedLines(r)); list('preview', previewSteps);
  el('result').hidden = false;
  el('download').disabled = false;
  el('result-title').focus();
}

const parsers = {fields:parseFields, headers:parseHeaders};
let snapshot = null;
const rejectedPaste = new Map();

function discard(message = '') {
  snapshot = null;
  el('result').hidden = true;
  el('download').disabled = true;
  for (const id of ['field-list', 'duplicates', 'unused', 'preview', 'summary', 'export-status']) el(id).replaceChildren();
  el('status').textContent = message;
}

function showError(id, message) {
  if (message) el(id).setAttribute('aria-invalid', 'true');
  else el(id).removeAttribute('aria-invalid');
  el(id+'-error').textContent = message;
}

function validate(id) {
  if (rejectedPaste.has(id)) { showError(id, rejectedPaste.get(id)); return false; }
  try { parsers[id](el(id).value); }
  catch (err) { showError(id, err.message); return false; }
  showError(id, '');
  return true;
}

function rejectPaste(id, reason) {
  discard();
  const message = `Paste not added. ${reason} Edit this input or paste a replacement.`;
  rejectedPaste.set(id, message);
  showError(id, message);
}

for (const id of Object.keys(parsers)) {
  const input = el(id);
  input.addEventListener('input', () => {
    rejectedPaste.delete(id);
    if (snapshot) discard('Inputs changed. Compare names to get a new checklist.');
    else el('status').textContent = '';
    validate(id);
  });
  input.addEventListener('paste', event => {
    try {
      if (event.clipboardData?.files.length || !event.clipboardData?.types.includes('text/plain')) throw new Error('Use plain text only.');
      const text = event.clipboardData.getData('text/plain');
      const size = input.textLength - (input.selectionEnd - input.selectionStart) + text.length;
      if (size > MAX_INPUT_UNITS) throw new Error('Limit each input to 20,000 UTF-16 code units.');
      const candidate = input.value.slice(0,input.selectionStart) + text + input.value.slice(input.selectionEnd);
      parsers[id](candidate);
      // The browser inserts accepted text and dispatches input. Reject before newline normalization.
    } catch (err) { event.preventDefault(); rejectPaste(id, err.message); }
  });
}

el('compare').addEventListener('click', () => {
  discard();
  const invalid = Object.keys(parsers).filter(id => !validate(id));
  if (invalid.length) { el(invalid[0]).focus(); return; }
  const fields = el('fields').value, headers = el('headers').value;
  const result = compare(fields, headers);
  snapshot = {fields, headers, result, date:new Date()};
  render(result);
});

function clearInputs() {
  discard(); rejectedPaste.clear();
  for (const id of Object.keys(parsers)) { el(id).value = ''; showError(id, ''); }
}
el('clear').addEventListener('click', () => { clearInputs(); el('status').textContent = 'Inputs cleared.'; el('fields').focus(); });
el('download').addEventListener('click', () => {
  if (!snapshot || snapshot.fields !== el('fields').value || snapshot.headers !== el('headers').value) {
    discard('Inputs changed. Compare names again before downloading.');
    el('compare').focus();
    return;
  }
  let url;
  try {
    const text = checklist(snapshot.result, snapshot.date);
    url = URL.createObjectURL(new Blob([text], {type:'text/plain;charset=utf-8'}));
    const link = node('a'); link.href = url; link.download = 'word-merge-field-check.txt';
    link.click();
    el('export-status').textContent = 'Download requested. The text file contains the names and headings.';
  } catch {
    el('export-status').textContent = 'Could not start the download. Try again or use the checklist on this page.';
  } finally { if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); }
});
document.addEventListener('dragover', e => e.preventDefault());
// No drop imports: even dropping a local file outside a textarea must not navigate away.
document.addEventListener('drop', e => {
  e.preventDefault();
  discard('Nothing was added. Paste field names and the header row as plain text.');
});
window.addEventListener('pagehide', clearInputs);
clearInputs();
el('editor').hidden = false;
