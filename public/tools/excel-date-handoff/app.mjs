import { handoff } from './core.mjs';

const el = id => document.getElementById(id);
const radios = [...document.querySelectorAll('input[name="target"]')];
const fields = () => ({ column: el('column').value, row: el('row').value,
  date: el('date').value, target: radios.find(r => r.checked)?.value ?? '' });
let result = null;
let reviewedInputs = null;
let submitted = false;
let startRow = 0;
const pageSize = 25;
const touched = new Set();
const names = ['column', 'row', 'date', 'target'];

function discard() {
  result = reviewedInputs = null;
  startRow = 0;
  el('paging').hidden = true;
  el('results').hidden = true;
  el('download').disabled = el('select').disabled = true;
  el('output').value = '';
  el('date-rows').replaceChildren();
  for (const id of ['summary', 'range', 'export-status']) el(id).textContent = '';
}

function feedback(candidate, focus = false) {
  for (const name of names) {
    const box = el(name + '-error');
    const issues = !candidate?.ok && (submitted || touched.has(name))
      ? (candidate?.issues ?? []).filter(i => i.field === name) : [];
    const controls = name === 'target' ? radios : [el(name)];
    for (const control of controls) {
      if (issues.length) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }
    const messages = issues.slice(0, 8).map(i => (i.row ? `Row ${i.row}: ` : '') + i.message);
    if (issues.length > messages.length) messages.push(`${issues.length - messages.length} more. Fix these rows and check again.`);
    const text = messages.join('\n');
    if (box.textContent !== text) box.textContent = text;
  }
  if (focus && !candidate.ok) el(candidate.issues[0].field).focus();
}

function onEdit(event) {
  if (!event.target.matches('textarea,input')) return;
  if (result) el('status').textContent = 'Inputs changed. Review dates again before copying or downloading.';
  discard();
  touched.add(event.target.name || event.target.id);
  feedback(handoff(fields()));
}
el('inputs').addEventListener('input', onEdit);
el('inputs').addEventListener('change', onEdit);

function clear() {
  discard();
  for (const id of ['column', 'date', 'row']) el(id).value = '';
  for (const radio of radios) radio.checked = false;
  submitted = false;
  touched.clear();
  el('status').textContent = '';
  feedback(null);
}
el('clear').addEventListener('click', () => {
  clear();
  el('column').focus();
  el('status').textContent = 'Inputs and review cleared.';
});
window.addEventListener('pagehide', clear);
window.addEventListener('pageshow', event => { if (event.persisted) clear(); });
clear();

function stillCurrent() {
  if (!result) return false;
  const current = fields();
  if (names.every(key => current[key] === reviewedInputs[key])) return true;
  discard();
  el('status').textContent = 'Inputs changed. Review dates again before copying or downloading.';
  feedback(handoff(current));
  return false;
}

function renderRows() {
  const fragment = document.createDocumentFragment();
  const end = Math.min(startRow + pageSize, result.rows.length);
  for (let index = startRow; index < end; index++) {
    const item = result.rows[index];
    const tr = document.createElement('tr');
    for (const [i, value] of [index + 1, item?.before ?? '—', item?.date ?? 'Blank', item?.after ?? '—'].entries()) {
      const cell = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) cell.scope = 'row';
      cell.textContent = value;
      tr.append(cell);
    }
    fragment.append(tr);
  }
  el('date-rows').replaceChildren(fragment);
  el('paging').hidden = result.rows.length <= pageSize;
  el('prev').disabled = startRow === 0;
  el('next').disabled = end === result.rows.length;
  el('range').textContent = `Rows ${startRow + 1}–${end} of ${result.rows.length}`;
}

for (const [id, delta, opposite] of [['prev', -pageSize, 'next'], ['next', pageSize, 'prev']]) {
  el(id).addEventListener('click', () => {
    if (!stillCurrent()) return;
    startRow += delta;
    renderRows();
    if (el(id).disabled) el(opposite).focus();
  });
}

el('review').disabled = false;
el('review').addEventListener('click', () => {
  discard();
  el('status').textContent = '';
  submitted = true;
  const input = fields();
  const candidate = handoff(input);
  feedback(candidate, true);
  if (!candidate.ok) return;
  reviewedInputs = input;
  result = candidate;
  el('download').disabled = el('select').disabled = false;
  const n = result.rows.length;
  const blanks = result.rows.filter(r => r === null).length;
  el('summary').textContent = `Source: ${result.source} → Destination: ${result.target}. ${n} ${n === 1 ? 'row' : 'rows'}, ${blanks} blank. ` +
    (result.source === result.target ? 'Same system: the numeric values are unchanged.' : 'The serials change; the calendar dates stay the same.');
  renderRows();
  el('output').value = result.text;
  el('results').hidden = false;
  el('review-heading').focus();
});

el('select').addEventListener('click', () => {
  if (!stillCurrent()) return;
  el('output').focus();
  el('output').select();
  el('export-status').textContent = 'Column selected. Use your device’s Copy command.';
});
el('output').addEventListener('focus', stillCurrent);
el('output').addEventListener('copy', event => { if (!stillCurrent()) event.preventDefault(); });

el('download').addEventListener('click', () => {
  if (!stillCurrent()) return;
  const link = document.createElement('a');
  let url;
  try {
    url = URL.createObjectURL(new Blob([result.text], { type: 'text/plain;charset=utf-8' }));
    link.href = url;
    link.download = `excel-date-handoff-${result.target}.txt`;
    link.hidden = true;
    document.body.append(link);
    link.click();
    el('export-status').textContent = 'Download requested. If no file appears, use Select column and copy the numbers.';
  } catch {
    el('export-status').textContent = 'Could not start the download. Use Select column and copy the numbers.';
  } finally {
    link.remove();
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});
