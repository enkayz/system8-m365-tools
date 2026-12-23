import {buildPlan, LIMITS} from './core.mjs';

const $ = selector => document.querySelector(selector);
const sections = $('#sections');
const rowTemplate = sections.firstElementChild.cloneNode(true);
let currentPlan = null, builtFrom = null;
const rows = () => Array.from(sections.children);
const span = (a, b) => a === b ? String(a) : `${a}-${b}`;
const inputs = () => rows().map(r => ({count:r.querySelector('.count').value, first:r.querySelector('.first').value}));

function numberRows() {
  rows().forEach((r, i) => {
    const n = i + 1;
    r.querySelector('legend').textContent = `Section ${n}`;
    const remove = r.querySelector('.remove');
    remove.hidden = sections.childElementCount === 1;
    remove.setAttribute('aria-label', `Remove section ${n}`);
    r.querySelector('.count').setAttribute('aria-label', `Physical page count, section ${n}`);
    r.querySelector('.first').setAttribute('aria-label', `First logical page, section ${n}`);
  });
  $('#add').disabled = rows().length >= LIMITS.sections;
}

const errorLine = $('#error');
function clearError() {
  const invalid = $('#editor [aria-invalid="true"]');
  if (invalid) {
    invalid.removeAttribute('aria-invalid');
    invalid.setAttribute('aria-describedby', invalid.id === 'positions' ? 'positions-help' : 'map-help');
  }
  errorLine.textContent = '';
}
function invalidate() {
  currentPlan = builtFrom = null;
  $('#download').disabled = $('#select').disabled = true;
  $('#export-status').textContent = '';
  clearError();
  $('#status').textContent = $('#result').hidden ? '' : 'Inputs changed. Build the Pages text again.';
  $('#result').hidden = true;
  $('#range').value = '';
  for (const id of ['#summary', '#normalized', '#pieces', '#section-map']) $(id).replaceChildren();
}
const rejected = new WeakMap();
$('#editor').addEventListener('change', invalidate);
$('#editor').addEventListener('input', event => {
  rejected.delete(event.target);
  invalidate();
});

function rejectedInput() {
  for (const el of $('#editor').querySelectorAll('input, textarea')) {
    if (!rejected.has(el)) continue;
    const section = rows().indexOf(el.closest('fieldset')) + 1;
    return {field: el.id === 'positions' ? 'positions' : el.className, section, message: rejected.get(el)};
  }
  return null;
}
$('#editor').addEventListener('paste', event => {
  const el = event.target;
  if (!el.matches('input, textarea')) return;
  const text = event.clipboardData?.getData('text/plain');
  let message = '';
  if (el.id !== 'positions' && (!text || text.length > 4 || /[^0-9]/.test(text))) {
    message = 'Paste one decimal number (1–9999) into this field, or type a replacement.';
  } else if (el.id === 'positions' && (!text || text.length > LIMITS.input)) {
    message = `Paste at most ${LIMITS.input} characters of physical positions, or type a replacement.`;
  }
  if (!message) return;
  event.preventDefault();
  invalidate(); rejected.set(el, message);
  report(rejectedInput());
});

function report(error, focus = true) {
  const field = error.field === 'positions' ? $('#positions') : rows()[error.section - 1]?.querySelector('.' + error.field);
  if (!field) throw error;
  clearError();
  if (field.closest('fieldset')) field.closest('fieldset').append(errorLine);
  else field.after(errorLine);
  errorLine.textContent = error.message;
  field.setAttribute('aria-invalid', 'true');
  field.setAttribute('aria-describedby', field.getAttribute('aria-describedby') + ' error');
  if (focus) field.focus();
}

$('#editor').addEventListener('focusout', event => {
  const el = event.target;
  // Do not move a pressed button between pointerdown and click by inserting a validation message.
  if (event.relatedTarget?.matches('button:active')) return;
  if (!el.matches('input, textarea') || !el.value || rejected.has(el)) return;
  try { buildPlan(inputs(), $('#positions').value); }
  catch (error) {
    const own = el.id === 'positions' ? error.field === 'positions'
      : error.field === el.className && error.section === rows().indexOf(el.closest('fieldset')) + 1;
    if (own) report(error, false);
  }
});

$('#add').addEventListener('click', () => {
  if (rows().length >= LIMITS.sections) return;
  invalidate();
  const r = rowTemplate.cloneNode(true);
  sections.append(r);
  numberRows();
  r.querySelector('.count').focus();
});

sections.addEventListener('click', event => {
  if (!event.target.matches('.remove') || rows().length === 1) return;
  const r = event.target.closest('fieldset');
  const next = r.nextElementSibling || r.previousElementSibling;
  invalidate();
  r.remove();
  numberRows();
  next.querySelector('.count').focus();
});

$('#clear').addEventListener('click', () => {
  invalidate();
  sections.replaceChildren(rowTemplate.cloneNode(true));
  $('#positions').value = '';
  rejected.delete($('#positions'));
  numberRows();
  $('#status').textContent = 'Inputs cleared.';
  sections.querySelector('.count').focus();
});

function fillTable(selector, records) {
  const body = $(selector);
  body.replaceChildren();
  for (const values of records) {
    const r = body.insertRow();
    values.forEach(value => { r.insertCell().textContent = value; });
  }
}

function render(plan) {
  currentPlan = plan;
  builtFrom = {rows: inputs(), selection: $('#positions').value};
  $('#download').disabled = $('#select').disabled = false;
  $('#summary').textContent = `${plan.selected} of ${plan.total} physical ${plan.total === 1 ? 'page' : 'pages'} selected.`;
  $('#normalized').textContent = `Physical positions: ${plan.physical}. In document order; overlapping or repeated pages are included once.`;
  $('#range').value = plan.range;
  fillTable('#pieces', plan.pieces.map(p => [span(p.from,p.to), p.section, p.token]));
  fillTable('#section-map', plan.sections.map(s => [s.section, span(s.from,s.to), span(s.first,s.last)]));
  $('#result').hidden = false;
  $('#result-title').focus();
}

$('#build').addEventListener('click', () => {
  invalidate();
  $('#status').textContent = '';
  const blocked = rejectedInput();
  if (blocked) { report(blocked); return; }
  try { render(buildPlan(inputs(), $('#positions').value)); }
  catch (error) { report(error); }
});
function reviewText(p) {
  return [
    'Word Section Print Range', 'System8 · Version 1.0.0 · Format 1', '',
    `Physical positions: ${p.physical}`, `Selected: ${p.selected} of ${p.total} physical pages.`, '',
    'Pages text for Word:', p.range, '',
    'Physical positions | Section | Word range',
    ...p.pieces.map(x => `${span(x.from,x.to)} | ${x.section} | ${x.token}`), '',
    'Section | Physical positions | Logical pages',
    ...p.sections.map(s => `${s.section} | ${span(s.from,s.to)} | ${span(s.first,s.last)}`), '',
    $('#word-check').textContent, ''
  ].join('\n');
}
function handoffReady() {
  if (!currentPlan) return false;
  const ed = inputs();
  if (builtFrom.selection === $('#positions').value && ed.length === builtFrom.rows.length &&
    ed.every((row, i) => row.count === builtFrom.rows[i].count && row.first === builtFrom.rows[i].first)) return true;
  invalidate(); $('#build').focus();
  return false;
}
$('#select').addEventListener('click', () => {
  if (!handoffReady()) return;
  $('#range').focus(); $('#range').select();
  $('#export-status').textContent = 'Pages text selected. Press Ctrl+C to copy it.';
});
$('#download').addEventListener('click', () => {
  if (!handoffReady()) return;
  let url;
  try {
    url = URL.createObjectURL(new Blob([reviewText(currentPlan)], {type:'text/plain;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url; a.download = 'word-section-print-range.txt';
    document.body.append(a); a.click(); a.remove();
    $('#export-status').textContent = 'Review download requested.';
  } catch {
    $('#export-status').textContent = 'The download could not start. Select the Pages text and copy it manually.';
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});
$('#editor').hidden = false;
