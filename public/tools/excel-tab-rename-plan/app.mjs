import { MAX_ROWS, nameIssue, parseList, plan } from './core.mjs';

const $ = id => document.getElementById(id);
const groups = () => Array.from($('rows').children);
const fields = group => Array.from(group.querySelectorAll('textarea'));
const values = () => groups().map(group => fields(group).map(field => field.value));

function addPair(pair = ['', '']) {
  const group = $('sheet-template').content.firstElementChild.cloneNode(true);
  fields(group).forEach((field, col) => { field.value = pair[col]; });
  $('rows').append(group);
  return group;
}

function numberRows() {
  const all = groups();
  all.forEach((group, i) => {
    const n = i + 1, err = `row-error-${n}`;
    group.querySelector('legend').textContent = `Sheet ${n}`;
    group.querySelector('.remove').setAttribute('aria-label', `Remove sheet ${n}`);
    group.querySelector('.error').id = err;
    fields(group).forEach(field => field.setAttribute('aria-describedby', err));
  });
  $('add').disabled = all.length >= MAX_ROWS;
  $('count').textContent = `${all.length} of ${MAX_ROWS} rows`;
}

let reviewed = null, badField = null, badMessage = null;
function clearError() {
  if (badField) badField.removeAttribute('aria-invalid');
  if (badMessage) badMessage.textContent = '';
  badField = null; badMessage = null;
}
function mark(field, message, text, focus = false) {
  clearError();
  field.setAttribute('aria-invalid', 'true'); message.textContent = text;
  badField = field; badMessage = message;
  if (focus) field.focus();
}
function invalidate() {
  clearError();
  if (!reviewed) return;
  reviewed = null;
  $('result').hidden = true; $('download').disabled = true; $('undo-panel').open = false;
  $('forward').replaceChildren(); $('undo').replaceChildren();
  $('summary').textContent = ''; $('export-status').textContent = '';
  $('status').textContent = 'Entries changed. Build a new plan when ready.';
}

$('rows').addEventListener('input', event => {
  invalidate();
  const field = event.target, group = field.closest('fieldset');
  const issue = nameIssue(field.value, fields(group).indexOf(field));
  if (issue) mark(field, group.querySelector('.error'), issue);
});
$('add').addEventListener('click', () => {
  if (groups().length >= MAX_ROWS) return;
  invalidate(); const group = addPair(); numberRows(); fields(group)[0].focus();
});
$('rows').addEventListener('click', event => {
  if (!event.target.matches('.remove')) return;
  invalidate();
  const group = event.target.closest('fieldset'), next = group.nextElementSibling || group.previousElementSibling;
  group.remove(); const destination = next || addPair(); numberRows(); fields(destination)[0].focus();
});
$('clear').addEventListener('click', () => {
  invalidate(); $('rows').replaceChildren(); const first = addPair(); numberRows();
  $('bulk').value = ''; $('paste-panel').open = false;
  $('status').textContent = 'Inputs cleared.'; fields(first)[0].focus();
});

function bulkError(message) {
  $('paste-panel').open = true;
  mark($('bulk'), $('bulk-error'), message, true);
}
$('bulk').addEventListener('paste', event => {
  // A textarea would silently turn a lone CR into a new sheet record.
  if (/\r(?!\n)/.test(event.clipboardData?.getData('text/plain') || '')) {
    event.preventDefault(); invalidate();
    bulkError('Paste not added: use LF or CRLF line endings between sheets. The existing list is unchanged.');
  }
});
$('bulk').addEventListener('input', () => {
  invalidate();
  if (!$('bulk').value) return;
  try { parseList($('bulk').value); }
  catch (error) { mark($('bulk'), $('bulk-error'), error.message); }
});
$('import').addEventListener('click', () => {
  invalidate();
  const rows = values(), initialBlank = rows.length === 1 && rows[0].every(n => n === '');
  let incoming;
  try { incoming = parseList($('bulk').value); }
  catch (error) { bulkError(error.message); return; }
  if ((initialBlank ? 0 : rows.length) + incoming.length > MAX_ROWS) {
    bulkError(`Adding this list would exceed ${MAX_ROWS} sheets. Check the list before adding it.`);
    return;
  }
  if (initialBlank) $('rows').replaceChildren();
  const added = incoming.map(addPair); numberRows();
  $('bulk').value = ''; $('paste-panel').open = false;
  $('status').textContent = `${added.length} ${added.length === 1 ? 'sheet added' : 'sheets added'}. Review the paired names.`;
  fields(added[0])[0].focus();
});

function showSteps(id, steps) {
  $(id).replaceChildren(...steps.map(([from, to]) => {
    const li = document.createElement('li');
    const name = value => { const b = document.createElement('strong'); b.textContent = `“${value}”`; return b; };
    li.append('Rename ', name(from), ' to ', name(to));
    return li;
  }));
}

$('build').addEventListener('click', () => {
  if ($('bulk').value !== '') {
    invalidate(); bulkError('Add the pasted sheets or clear the sheet list before building a plan.'); return;
  }
  const rows = values();
  clearError();
  let result;
  try { result = plan(rows); }
  catch (error) {
    invalidate();
    const group = groups()[error.row];
    mark(fields(group)[error.col], group.querySelector('.error'), error.message, true);
    return;
  }
  reviewed = {rows, result};
  $('status').textContent = '';
  showSteps('forward', result.steps); showSteps('undo', result.undo);
  const changed = rows.filter(([a,b]) => b !== '' && a !== b).length;
  $('summary').textContent = changed ? `${changed} ${changed === 1 ? 'sheet' : 'sheets'} to rename in ${result.steps.length} ${result.steps.length === 1 ? 'step' : 'steps'}.` : 'No renames needed. Every listed sheet keeps its current name.';
  $('instructions').hidden = !changed;
  $('temp-note').hidden = result.steps.length === changed;
  $('download').disabled = false; $('export-status').textContent = '';
  $('result').hidden = false;
  $('result-title').focus();
});

function checklist({rows, result}) {
  const lines = [`Excel Tab Rename Plan · Version ${$('version').textContent}`, $('summary').textContent, '',
    'Listed sheets (current name to final name)', ...rows.map(([a,b]) => `- "${a}" to "${b || a}"`), ''];
  if (result.steps.length) {
    const numbered = steps => steps.map(([a,b],i) => `${i + 1}. Rename "${a}" to "${b}"`);
    lines.push($('safety').textContent, '', 'Rename in this order', ...numbered(result.steps), '',
      $('undo-help').textContent, '', 'Undo in this order', ...numbered(result.undo), '');
  }
  return lines.join('\n') + '\n';
}

$('download').addEventListener('click', () => {
  if (!reviewed) return;
  const live = values();
  if ($('bulk').value !== '' || live.length !== reviewed.rows.length ||
      live.some((pair, i) => pair.some((name, col) => name !== reviewed.rows[i][col]))) {
    invalidate(); $('build').focus(); return;
  }
  let href;
  try {
    href = URL.createObjectURL(new Blob([checklist(reviewed)], {type: 'text/plain;charset=utf-8'}));
    const a = document.createElement('a'); a.href = href; a.download = 'excel-tab-rename-plan.txt';
    a.click(); $('export-status').textContent = 'Checklist download requested.';
  } catch {
    $('export-status').textContent = 'The download could not start. Use the checklist on this page or try again.';
  } finally {
    if (href) setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
});

addPair(); numberRows();
$('editor').hidden = false;
