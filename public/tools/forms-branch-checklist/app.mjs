import { MAX_ANSWERS, MAX_LABEL, MAX_TITLE_INPUT, label, parseTitles, buildPlan, checklistText, previewInstruction, scopeNote, questionName, answerName, destinationName, missingChoices } from './core.mjs';

const $ = id => document.getElementById(id);
const el = (tag,text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
const option = (value, text) => new Option(text,value);
const qName = (titles,i) => `Q${i+1} · ${titles[i]}`;
function routeName(list,i,value) {
  if (value === 'end') return 'End of form';
  if (value === 'next') return `Next (${i+1 < list.length ? qName(list,i+1) : 'End of form'})`;
  return qName(list,Number(value.slice(1))-1);
}
let titles = [];
const refused = new WeakMap(), previous = new WeakMap();
const capacity = control => control.id === 'titles' ? MAX_TITLE_INPUT : MAX_LABEL;

function field(control, id, text, help) {
  const wrap = el('div'), caption = el('label', text), error = el('p');
  control.id = id; caption.htmlFor = id; error.id = `${id}-error`; error.className = 'error';
  control.setAttribute('aria-describedby', error.id);
  control.setAttribute('aria-label', `${text} (${help})`);
  wrap.append(caption,control,error); return wrap;
}

function addRow(i) {
  const group = $(`group-${i+1}`), j = group.children.length;
  if (j >= MAX_ANSWERS) return;
  const row = el('div'), text = el('textarea'), select = el('select');
  row.className = 'answer-row'; text.rows = 1; text.spellcheck = false; text.autocomplete = 'off';
  const routes = ['next','end', ...titles.slice(i+1).map((_,k) => `q${i+k+2}`)];
  for (const value of routes) select.append(option(value,routeName(titles,i,value)));
  row.append(field(text,`answer-${i+1}-${j+1}`,`Answer ${j+1}`,`Q${i+1}`),
    field(select,`to-${i+1}-${j+1}`,'Goes to',`Q${i+1}, answer ${j+1}`));
  group.append(row); return text;
}
function updateProgress() {
  const complete = Array.from($('groups').children).filter(group => Array.from(group.querySelectorAll('textarea'))
    .every(control => control.value.length && !refused.has(control) && control.getAttribute('aria-invalid') !== 'true')).length;
  $('progress').textContent = `Answers entered for ${complete} of ${titles.length} questions.`;
}
function showQuestion(i) {
  $('question').value = String(i+1);
  Array.from($('groups').children).forEach((group,k) => { group.hidden = i !== k; });
  const count = $(`group-${i+1}`).children.length;
  $('add').disabled = count >= MAX_ANSWERS; $('remove').disabled = count <= 1;
  $('row-count').textContent = `${count} of ${MAX_ANSWERS} answers`;
  $('next-question').hidden = i+1 === titles.length; updateProgress();
}
function closeList() {
  $('titles').value = titles.join('\n'); refused.delete($('titles')); previous.set($('titles'),$('titles').value); fieldError($('titles'));
  $('entry').hidden = true; $('list-summary').hidden = false; $('route-panel').hidden = false;
  $('edit-actions').hidden = true; $('setup').hidden = false;
}
function openEditor(list) {
  titles = list; $('question').replaceChildren(); $('groups').replaceChildren();
  titles.forEach((_,i) => {
    $('question').append(option(String(i+1),qName(titles,i)));
    const group = el('div'); group.id = `group-${i+1}`; $('groups').append(group); addRow(i);
  });
  closeList(); $('clear').hidden = false;
  $('question-count').textContent = `${titles.length} question${titles.length === 1 ? '' : 's'} in form order`;
  showQuestion(0); $('answer-1-1').focus();
}
$('setup').addEventListener('click', () => {
  if (!validateText($('titles'))) { $('titles').focus(); return; }
  openEditor(parseTitles($('titles').value));
});
$('question').addEventListener('change', () => showQuestion(Number($('question').value)-1));
$('next-question').addEventListener('click', () => {
  const next = Number($('question').value);
  if (next < titles.length) { showQuestion(next); $(`answer-${next+1}-1`).focus(); }
});
$('add').addEventListener('click', () => {
  invalidate(); const i = Number($('question').value)-1, text = addRow(i); showQuestion(i); text?.focus();
});

let result = null;
function model() {
  return titles.map((title,i) => ({ title, answers:Array.from($(`group-${i+1}`).children, (_,j) => ({
    label:$(`answer-${i+1}-${j+1}`).value, to:$(`to-${i+1}-${j+1}`).value
  })) }));
}
function showWalk() {
  if (!result) return;
  const {questions,walks} = result;
  const rows = walks[Number($('walk').value)-1].map(([i,j,to]) => {
    const row = el('li');
    row.append(el('strong',questionName(questions,i)), el('span',`Choose ${answerName(questions,i,j)}`),
      el('span',`Expect ${destinationName(questions,to)}`)); return row;
  });
  $('steps').replaceChildren(...rows);
}
function renderResult(plan) {
  result = plan;
  const {questions, walks, unreachable, reachableAnswers, totalAnswers} = plan;
  $('walk').replaceChildren(...walks.map((w,i) => option(String(i+1),`Walk ${i+1} of ${walks.length} · ${w.length} ${w.length === 1 ? 'step' : 'steps'}`)));
  $('summary').textContent = `${walks.length} ${walks.length === 1 ? 'walk' : 'walks'} · ${reachableAnswers} of ${totalAnswers} supplied answers reachable`;
  $('instruction').textContent = previewInstruction; $('scope').textContent = scopeNote;
  $('missing').replaceChildren();
  if (!unreachable.length) $('missing').textContent = 'None in the supplied routes.';
  for (const i of unreachable) {
    const title = el('h4',questionName(questions,i)), list = el('ul');
    for (const a of missingChoices(plan,i)) list.append(el('li',a));
    $('missing').append(title,list);
  }
  showWalk(); $('export-status').textContent = ''; $('download').disabled = false;
  $('results').hidden = false; $('result-title').focus();
}
function invalidate() {
  if (result) $('status').textContent = 'Routes changed. Build the checklist again.';
  result = null; $('results').hidden = true; $('download').disabled = true;
  for (const id of ['steps','walk','missing','summary','export-status']) $(id).replaceChildren();
}
function fieldError(control, message = '') {
  $(`${control.id}-error`).textContent = message;
  if (message) control.setAttribute('aria-invalid','true'); else control.removeAttribute('aria-invalid');
}
function validateText(control) {
  if (refused.has(control)) { fieldError(control,refused.get(control)); return false; }
  try {
    if (control.id === 'titles') parseTitles(control.value); else label(control.value,control.id);
    fieldError(control);
    if ($('status').dataset.field === control.id) { $('status').textContent = ''; delete $('status').dataset.field; }
    return true;
  } catch (e) { fieldError(control,e.message); return false; }
}
function canRename(list) {
  return list.length === titles.length && list.every((name,i) => name === titles[i] || !titles.includes(name));
}
function listActions() {
  let list;
  try { if (!refused.has($('titles'))) list = parseTitles($('titles').value); } catch { /* error shown by validateText */ }
  $('rename').disabled = !list || !canRename(list); $('replace').disabled = !list;
}
$('titles').addEventListener('input', e => { validateText(e.target); listActions(); });
$('edit').addEventListener('click', () => {
  invalidate(); $('titles').value = titles.join('\n'); $('setup').hidden = true; $('edit-actions').hidden = false;
  $('entry').hidden = false; $('list-summary').hidden = true; $('route-panel').hidden = true;
  listActions(); $('titles').focus();
});
$('cancel').addEventListener('click', () => { closeList(); $('edit').focus(); });
$('rename').addEventListener('click', () => {
  if (!validateText($('titles'))) return;
  const list = parseTitles($('titles').value); if (!canRename(list)) return;
  titles = list;
  titles.forEach((_,i) => {
    $('question').options[i].textContent = qName(titles,i);
    for (const select of $(`group-${i+1}`).querySelectorAll('select')) {
      for (const o of select.options) o.textContent = routeName(titles,i,o.value);
    }
  });
  closeList(); $('question').focus(); $('status').textContent = 'Titles applied. Answers and routes remain at their existing question numbers.';
});
$('replace').addEventListener('click', () => {
  if (!validateText($('titles'))) return;
  if (window.confirm('Replace the question list and erase all entered answers and destinations? This cannot be undone.')) {
    openEditor(parseTitles($('titles').value)); $('status').textContent = 'List replaced. Enter the answers and check each destination.';
  }
});
$('groups').addEventListener('input', e => {
  invalidate(); if (e.target.tagName === 'TEXTAREA') { validateText(e.target); updateProgress(); }
});
$('groups').addEventListener('change',invalidate);
$('build').addEventListener('click', () => {
  invalidate(); $('status').textContent = '';
  try {
    for (const field of $('groups').querySelectorAll('textarea')) {
      if (refused.has(field)) throw Object.assign(new Error(refused.get(field)),{field:field.id});
    }
    renderResult(buildPlan(model()));
  }
  catch (e) {
    const control = $(e.field);
    if (control && /^(answer|to)-/.test(e.field)) {
      showQuestion(Number(e.field.split('-')[1])-1); fieldError(control,e.message); control.focus();
    }
    $('status').dataset.field = e.field; $('status').textContent = `Check the answer routes. ${e.message}`;
  }
});
$('walk').addEventListener('change',showWalk);
$('download').addEventListener('click', () => {
  if (!result) return;
  const current = model();
  if (!current.every((q,i) => q.title === result.questions[i]?.title && q.answers.length === result.questions[i].answers.length &&
    q.answers.every((a,j) => a.label === result.questions[i].answers[j].label && a.to === result.questions[i].answers[j].to))) { invalidate(); return; }
  let href, link;
  try {
    const blob = new Blob([checklistText(result)],{type:'text/plain;charset=utf-8'});
    href = URL.createObjectURL(blob); link = el('a'); link.href = href; link.download = 'forms-branch-checklist.txt';
    document.body.append(link); link.click(); $('export-status').textContent = 'Download requested. Keep the file with your form review notes.';
  } catch { $('export-status').textContent = 'Could not prepare the download. Follow or copy the walks shown here instead.'; }
  finally { link?.remove(); if (href) setTimeout(() => URL.revokeObjectURL(href),1000); }
});

function rejectInsertion(control, reason) {
  invalidate(); const message = `${reason} Nothing was inserted. Edit this field to continue.`;
  refused.set(control,message); fieldError(control,message);
  if (control.id === 'titles') listActions(); else updateProgress();
  $('status').dataset.field = control.id; $('status').textContent = message;
}
const editingText = e => e.target instanceof HTMLTextAreaElement;
const fits = (c,s) => s.length <= capacity(c) && c.value.length - (c.selectionEnd-c.selectionStart) + s.length <= capacity(c);
// Reject a paste atomically, before native textarea line-ending normalization or truncation.
// Typed draft errors stay visible. The input fallback bounds IME and non-paste insertions too.
for (const type of ['paste','drop','beforeinput','input']) document.addEventListener(type,e => {
  if (!editingText(e)) return;
  const c = e.target, max = capacity(c);
  if (type === 'input') {
    if (c.value.length <= max) { previous.set(c,c.value); refused.delete(c); return; }
    c.value = previous.get(c) ?? ''; rejectInsertion(c,`Entry exceeds the ${max}-unit limit.`); return;
  }
  let reason = '';
  if (type === 'drop') reason = 'Use paste or type instead of dropping text.';
  else if (type === 'paste') {
    const s = e.clipboardData?.getData('text/plain');
    if (typeof s !== 'string' || !fits(c,s)) reason = `Paste exceeds the ${max}-unit limit or is unavailable.`;
    else {
      const value = c.value.slice(0,c.selectionStart) + s + c.value.slice(c.selectionEnd);
      try { if (c.id === 'titles') parseTitles(value); else label(value,c.id); } catch (error) { reason = error.message; }
    }
  } else if (typeof e.data === 'string' && !fits(c,e.data)) reason = `Entry exceeds the ${max}-unit limit.`;
  if (reason) { e.preventDefault(); rejectInsertion(c,reason); }
},true);

$('remove').addEventListener('click', () => {
  const i = Number($('question').value)-1, group = $(`group-${i+1}`), n = group.children.length;
  if (n < 2) return;
  const row = group.lastElementChild;
  if ((row.querySelector('textarea').value || row.querySelector('select').value !== 'next') &&
      !window.confirm(`Remove answer ${n} and its destination from Q${i+1}?`)) return;
  invalidate(); row.remove(); showQuestion(i); $(`answer-${i+1}-${n-1}`).focus();
});
$('clear').addEventListener('click', () => {
  if (!window.confirm('Clear this tab’s question list, answer routes and checklist? Previous downloads are not affected.')) return;
  invalidate(); titles = []; $('groups').replaceChildren(); $('question').replaceChildren(); closeList();
  $('clear').hidden = true; $('question-count').textContent = ''; $('list-summary').hidden = true;
  $('route-panel').hidden = true; $('entry').hidden = false; $('titles').focus(); $('status').textContent = 'Entries cleared. Previous downloads are unchanged.';
});
