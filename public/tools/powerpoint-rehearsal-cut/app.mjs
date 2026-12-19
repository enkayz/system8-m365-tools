import { buildPlan, clock, cueName, cueSheet, seconds, checkLabel, hasHidden, MAX_CUES } from './core.mjs';

const $ = id => document.getElementById(id);
const rows = () => [...$('slides').children];
function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function numberRows() {
  const all = rows();
  all.forEach((row, i) => {
    const n = i + 1;
    row.querySelector('legend').textContent = `Cue ${n}`;
    for (const [key, cls, description] of [['label','name','name (optional)'], ['time','time','rehearsed time (M:SS)']]) {
      const input = row.querySelector(`.${cls}`), id = `${key}-${n}`;
      input.id = id;
      input.previousElementSibling.htmlFor = id;
      input.setAttribute('aria-label', `Cue ${n} ${description}`);
      input.setAttribute('aria-describedby', `err-${id}`);
      row.querySelector(`.${cls}-error`).id = `err-${id}`;
    }
    row.querySelector('.fixed').setAttribute('aria-label', `Keep fixed (cue ${n})`);
    const remove = row.querySelector('.remove');
    remove.setAttribute('aria-label', `Remove cue ${n}`);
    remove.hidden = all.length === 1;
  });
  $('add').disabled = all.length >= MAX_CUES;
  $('limit').textContent = $('add').disabled ? `${MAX_CUES}-slide limit reached.` : '';
}

function addRow() {
  if (rows().length >= MAX_CUES) return;
  $('slides').append($('row-template').content.cloneNode(true));
  numberRows();
}
function inputs() {
  return { slot: $('slot').value, reserve: $('reserve').value,
    slides: rows().map(row => ({ label: row.querySelector('.name').value, time: row.querySelector('.time').value, fixed: row.querySelector('.fixed').checked })) };
}

function render(p) {
  $('summary').textContent = `Rehearsed ${clock(p.rehearsed)} · Target ${clock(p.target)} · Cut ${clock(p.cut)}.`;
  const items = p.cues.map(c => {
    const li = document.createElement('li'), dl = document.createElement('dl');
    for (const [label, value] of [['Rehearsed',c.rehearsed],['Target',c.target],['Cut',c.cut],['Finish at',c.finish]]) {
      const pair = document.createElement('div');
      pair.append(element('dt', label), element('dd', clock(value)));
      dl.append(pair);
    }
    li.append(element('h3', cueName(c)), dl);
    return li;
  });
  $('cut-list').replaceChildren(...items);
  const lines = [`Finish slides at ${clock(p.target)}`, `${p.reserve ? 'Slack before Q&A' : 'Unused slot time'}: ${clock(p.slack)}`];
  if (p.reserve) lines.push(`Start reserved Q&A at ${clock(p.qaAt)} (${clock(p.reserve)} reserved)`);
  lines.push(`End slot at ${clock(p.slot)}`);
  $('finish').replaceChildren(...lines.map(line => element('span', line)));
  $('results').hidden = false;
  $('download').disabled = false;
  $('status').textContent = '';
  $('result-title').focus();
}

let reviewed = null;
function invalidate() {
  $('budget-error').textContent = '';
  if (reviewed !== null) $('status').textContent = 'Inputs changed. Build the cue sheet again.';
  reviewed = null;
  $('results').hidden = true;
  $('download').disabled = true;
  for (const id of ['cut-list', 'summary', 'finish', 'export-status']) $(id).replaceChildren();
}
function fieldError(input, message) {
  const hint = $(`err-${input.id}`);
  if (!hint) return;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  if (hint.textContent !== message) hint.textContent = message;
}
function validateField(input) {
  if (!input.matches('input[type=text]')) return;
  try {
    if (input.classList.contains('name')) checkLabel(input.value, input.id);
    else seconds(input.value, input.id);
    fieldError(input, '');
  } catch (error) { fieldError(input, error.message); }
}
const refused = new WeakMap();
function showBudget() {
  let text = '';
  if (!refused.has($('slot')) && !refused.has($('reserve'))) {
    try {
      const budget = seconds($('slot').value, 'slot') - seconds($('reserve').value, 'reserve');
      text = budget < 0 ? `Q&A reserve exceeds the slot by ${clock(-budget)}.` : `${clock(budget)} for slides`;
    } catch { /* Incomplete fields have no usable budget. */ }
  }
  if ($('available').textContent !== text) $('available').textContent = text;
}
function refuseInsertion(event, field, message) {
  event.preventDefault();
  invalidate();
  refused.set(field, { message, value: field.value });
  showBudget();
  fieldError(field, message);
}
function checkInsertion(event, text) {
  const field = event.target;
  if (!field.matches('input[type=text]') || typeof text !== 'string') return;
  const nextLength = field.value.length - (field.selectionEnd - field.selectionStart) + text.length;
  // Check raw input before a single-line control strips newlines or maxlength clips the paste.
  if (nextLength > field.maxLength || hasHidden(text)) {
    const rule = field.classList.contains('name') ? 'one line of up to 80 visible characters' : 'a time in M:SS, up to 999:59';
    refuseInsertion(event, field, `Entry not accepted. Type or paste ${rule}.`);
  }
}
$('editor').addEventListener('dragover', e => e.preventDefault());
$('editor').addEventListener('drop', e => {
  e.preventDefault();
  if (e.target.matches('input[type=text]')) refuseInsertion(e, e.target, 'Drop not accepted. Type or paste a single entry.');
});
$('editor').addEventListener('paste', e => checkInsertion(e, e.clipboardData?.getData('text/plain')));
$('editor').addEventListener('beforeinput', e => { if (e.cancelable) checkInsertion(e, e.data); });
function onEdit(e) {
  const field = e.target, blocked = refused.get(field);
  if (e.type === 'input' || blocked?.value !== field.value) refused.delete(field);
  invalidate();
  if (!refused.has(field)) validateField(field);
  if (field.id === 'slot' || field.id === 'reserve') showBudget();
}
$('editor').addEventListener('input', onEdit);
$('editor').addEventListener('change', onEdit);
$('download').addEventListener('click', () => {
  const input = inputs();
  if (!reviewed || JSON.stringify(input) !== reviewed) { invalidate(); return; }
  let url;
  try {
    const file = new Blob([cueSheet(input)], { type: 'text/plain;charset=utf-8' });
    url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'powerpoint-rehearsal-cut.txt';
    a.click();
    $('export-status').textContent = 'Download requested.';
  } catch {
    $('export-status').textContent = 'Couldn’t prepare the download. Try again or copy the cue sheet from this page.';
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});

$('slides').addEventListener('click', e => {
  if (!e.target.matches('.remove')) return;
  const all = rows(), row = e.target.closest('.cue-row');
  if (all.length <= 1) return;
  const next = all[all.indexOf(row) + 1] || all[all.indexOf(row) - 1];
  invalidate();
  row.remove();
  numberRows();
  next.querySelector('.name').focus();
});
$('add').addEventListener('click', () => {
  invalidate();
  addRow();
  rows().at(-1).querySelector('.name').focus();
});
$('editor').addEventListener('submit', e => {
  e.preventDefault();
  const blocked = [...$('editor').querySelectorAll('input')].find(field => refused.has(field));
  if (blocked) { fieldError(blocked, refused.get(blocked).message); blocked.focus(); return; }
  const input = inputs();
  try {
    render(buildPlan(input));
    reviewed = JSON.stringify(input);
  } catch (error) {
    invalidate();
    $('status').textContent = '';
    const field = $(error.field);
    if (field && field.matches('input')) {
      fieldError(field, error.message);
      field.focus();
    } else {
      $('budget-error').textContent = error.message;
      $('budget-error').focus();
    }
  }
});
$('clear').addEventListener('click', () => {
  if (!window.confirm('Clear the timings and cue sheet in this tab? Downloaded files will not change.')) return;
  invalidate();
  $('editor').reset();
  for (const field of [$('slot'), $('reserve')]) {
    refused.delete(field);
    fieldError(field, '');
  }
  $('slides').replaceChildren();
  addRow();
  showBudget();
  $('status').textContent = 'Inputs cleared. Previous downloads are unchanged.';
  $('slot').focus();
});
addRow();
$('editor').hidden = false;
