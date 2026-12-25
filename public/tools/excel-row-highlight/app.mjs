import { build, validateField } from './core.mjs';

const el = id => document.getElementById(id);
const fields = ['range', 'column', 'status', 'current'];
const values = () => Object.fromEntries(fields.map(id => [id, el(id).value]));

function compare(rule) {
  if (!rule.current) return '';
  const intro = `Your reference ${rule.current}`;
  if (rule.corners.some(c => !c.actual)) {
    return `${intro} moves outside the grid in this model. Check those cells in Excel.`;
  }
  if (rule.matches) return `${intro} checks the same cells in this range. This compares addresses only.`;
  return `${intro} checks different cells. Compare the two references before changing the rule.`;
}

let snapshot = null;
let revision = 0;
function render(rule) {
  snapshot = JSON.stringify(values());
  el('formula').textContent = rule.formula;
  el('applies').textContent = rule.appliesTo;
  el('select').textContent = `Select ${rule.selection}, starting at ${rule.first}. Keep ${rule.first} active.`;
  el('explain').textContent = `The $ locks column ${el('column').value.toUpperCase()}. The row number changes for each row.`;
  el('old').hidden = el('verdict').hidden = !rule.current;
  el('verdict').textContent = compare(rule);
  const body = document.querySelector('tbody');
  body.replaceChildren();
  for (const {cell, expected, actual} of rule.corners) {
    const row = body.insertRow();
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = cell;
    row.append(label);
    row.insertCell().textContent = expected;
    if (rule.current) {
      const value = row.insertCell();
      value.textContent = actual ?? 'Outside grid';
      if (actual !== expected) value.className = 'mismatch';
    }
  }
  el('empty').hidden = true;
  el('result').hidden = false;
  el('output').focus();
}

function invalidate() {
  snapshot = null;
  revision++;
  el('notice').textContent = '';
  el('result').hidden = true;
  el('empty').hidden = false;
  for (const id of ['formula','applies','verdict','select','explain']) el(id).textContent = '';
  document.querySelector('tbody').replaceChildren();
}

const rejectedPaste = new Set();
function error(id, message) {
  el(id).setAttribute('aria-invalid', String(Boolean(message)));
  el(id + '-error').textContent = message;
}

for (const id of fields) {
  const input = el(id);
  input.addEventListener('paste', event => {
    const pasted = event.clipboardData?.getData('text/plain');
    if (!pasted || /[\r\n\t]/.test(pasted)) {
      event.preventDefault();
      invalidate();
      rejectedPaste.add(id);
      error(id, 'Paste one value without tabs or line breaks, or edit this field.');
    }
  });
  input.addEventListener('input', () => {
    invalidate();
    rejectedPaste.delete(id);
    error(id, '');
    try { validateField(id, input.value); } catch (e) { error(id, e.message); }
  });
}

el('clear').addEventListener('click', () => {
  invalidate();
  rejectedPaste.clear();
  for (const id of fields) { el(id).value = ''; error(id, ''); }
  el('range').focus();
});

el('form').addEventListener('submit', event => {
  event.preventDefault();
  invalidate();
  if (rejectedPaste.size) return el([...rejectedPaste][0]).focus();
  let rule;
  try { rule = build(values()); }
  catch (e) { error(e.field, e.message); el(e.field).focus(); return; }
  for (const id of fields) error(id, '');
  render(rule);
});
function reviewedRule() {
  const input = values();
  if (snapshot !== null && snapshot === JSON.stringify(input) && !rejectedPaste.size) return build(input);
  invalidate();
  el('range').focus();
  return null;
}

el('copy').addEventListener('click', async () => {
  const rule = reviewedRule();
  if (!rule) return;
  const ticket = ++revision;
  el('notice').textContent = 'Copying…';
  let message;
  try {
    await navigator.clipboard.writeText(rule.formula);
    message = 'Formula copied.';
  } catch {
    message = 'Clipboard unavailable. Select the formula above and copy it manually.';
  }
  if (ticket === revision) el('notice').textContent = message;
});

function note(rule) {
  const lines = ['System8 | Excel Row Highlight 1.0.0 | Text note v1', '',
    `Formula: ${rule.formula}`, `Applies to: ${rule.appliesTo}`, '',
    'In Excel for Windows (A1 references, same sheet, text statuses):',
    ...Array.from(el('setup').children, (li, i) => `${i + 1}. ${li.textContent}`),
    '', 'Cell to format | New rule checks' + (rule.current ? ' | Existing reference checks' : '')];
  for (const {cell, expected, actual} of rule.corners) {
    lines.push(`${cell} | ${expected}` + (rule.current ? ` | ${actual || 'Outside grid'}` : ''));
  }
  if (rule.current) lines.push(compare(rule));
  lines.push('', 'Addresses only. Check other rules and values in Excel.',
    'Save previous settings before editing. To undo a new rule, remove only that rule in Manage Rules.', '');
  return lines.join('\r\n');
}

el('download').addEventListener('click', () => {
  const rule = reviewedRule();
  if (!rule) return;
  const file = URL.createObjectURL(new Blob([note(rule)], {type:'text/plain;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = file;
  a.download = 'excel-row-highlight.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(file), 1000);
});
el('worksheet').hidden = false;
