import { inputIssue, planPoster } from './core.mjs';

const el = id => document.getElementById(id);
const form = el('form');
let reviewed = null;
const scaleNames = {1:'Full size', 2:'Half size', 4:'Quarter size'};
const changed = 'Inputs changed. Calculate again for a new note.';
const fieldNames = ['width','height','body'];
function inputs() {
  const unit = el('unit').value;
  return { unit, width:el('width-' + unit)?.value, height:el('height-' + unit)?.value, body:el('body').value };
}

function showUnit() {
  for (const pair of form.querySelectorAll('[data-unit]')) pair.hidden = pair.dataset.unit !== el('unit').value;
}
function hideResult() {
  reviewed = null;
  el('download').disabled = true;
  el('export-status').textContent = '';
  el('result').hidden = true;
  el('method').hidden = false;
  for (const id of ['result-title','slide-width','slide-height','slide-body','instruction']) el(id).textContent = '';
}
function fieldFor(name) {
  return name === 'width' || name === 'height' ? el(`${name}-${el('unit').value}`) : el(name);
}
const touched = new Set();
const rejectedTransfer = new Set();
function currentPlan(snapshot) {
  for (const name of fieldNames) {
    if (rejectedTransfer.has(fieldFor(name))) return {kind:'invalid', field:name,
      message:'That entry was not inserted. Replace this field with one number on a single line.'};
  }
  return planPoster(snapshot);
}
function mark(field, message) {
  const err = el('error-' + field.id);
  if (err) err.textContent = message;
  if (message) field.setAttribute('aria-invalid','true');
  else field.removeAttribute('aria-invalid');
}
function updateErrors(current) {
  for (const name of fieldNames) {
    const field = fieldFor(name);
    if (!field) continue;
    const issue = current.kind === 'invalid' && current.field === name ? current.message : inputIssue(name, field.value);
    mark(field, touched.has(field) ? issue : '');
  }
}
function edited(event) {
  const wasVisible = !el('result').hidden;
  if (event.target === el('unit')) showUnit();
  else {
    touched.add(event.target);
    if (event.type === 'input') rejectedTransfer.delete(event.target);
  }
  hideResult();
  if (wasVisible) el('status').textContent = changed;
  else if (el('status').textContent !== changed) el('status').textContent = '';
  updateErrors(currentPlan(inputs()));
}
for (const name of ['paste', 'drop']) form.addEventListener(name, event => {
  const field = event.target.closest('input[data-field]');
  if (!field) return;
  const data = event.clipboardData ?? event.dataTransfer;
  const raw = data?.getData('text/plain');
  if (!raw || raw.length > (field.id === 'body' ? 3 : 7) || /[\r\n]/.test(raw)) {
    event.preventDefault();
    rejectedTransfer.add(field);
    touched.add(field);
    hideResult();
    updateErrors(currentPlan(inputs()));
    el('status').textContent = 'Replace the rejected entry before calculating.';
    field.focus();
    field.select();
  }
});
form.addEventListener('input', edited);
form.addEventListener('change', edited);

form.addEventListener('submit', event => {
  event.preventDefault();
  showUnit();
  hideResult();
  const snapshot = inputs();
  const p = currentPlan(snapshot);
  el('status').textContent = '';
  if (p.kind === 'invalid') {
    const field = fieldFor(p.field);
    touched.add(field);
    updateErrors(p);
    el('status').textContent = 'Check the highlighted field.';
    field.focus();
    return;
  }
  updateErrors(p);
  if (p.kind === 'no-fit') {
    el('status').textContent = 'None of the three scales (full, half or quarter size) fits both slide edges. Check the finished dimensions and units, or ask the print shop about another scale.';
    el('status').focus();
    return;
  }
  renderPlan(p, snapshot);
});

function renderPlan(p, snapshot) {
  el('result-title').textContent = `${scaleNames[p.divisor]} in PowerPoint`;
  el('slide-width').textContent = `${p.slideWidth} ${p.unit}`;
  el('slide-height').textContent = `${p.slideHeight} ${p.unit}`;
  el('slide-body').textContent = `${p.slideBody} pt`;
  el('instruction').textContent = `Print the slide-sized PDF at ${100*p.divisor}% in both directions: ${p.finishedWidth} ${p.unit} wide by ${p.finishedHeight} ${p.unit} high. Do not use fit-to-page. Target printed body text: ${p.printedBody} pt.`;
  reviewed = { snapshot, note: [
    'PowerPoint Poster Scale · System8 · 1.0.0', '', el('result-title').textContent, el('setup').textContent,
    `PowerPoint width: ${el('slide-width').textContent}`, `PowerPoint height: ${el('slide-height').textContent}`,
    `PowerPoint body text: ${el('slide-body').textContent}`, '', 'Print shop note', el('instruction').textContent,
    el('checks').textContent, ''
  ].join('\r\n') };
  el('download').disabled = false;
  el('method').hidden = true;
  el('result').hidden = false;
  el('result-title').focus();
}

el('download').addEventListener('click', () => {
  if (!reviewed) return;
  const now = inputs();
  if (Object.keys(reviewed.snapshot).some(key => reviewed.snapshot[key] !== now[key])) {
    showUnit();
    hideResult();
    updateErrors(planPoster(now));
    el('status').textContent = changed;
    el('status').focus();
    return;
  }
  let url, link;
  try {
    url = URL.createObjectURL(new Blob([reviewed.note], {type:'text/plain;charset=utf-8'}));
    link = document.createElement('a');
    link.href = url;
    link.download = 'powerpoint-poster-scale.txt';
    document.body.append(link);
    link.click();
    el('export-status').textContent = 'Download requested. If it is blocked, copy the settings and note above.';
  } catch {
    el('export-status').textContent = 'Could not prepare the file. Copy the settings and note above.';
  } finally {
    link?.remove();
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});

el('worksheet').hidden = false;
