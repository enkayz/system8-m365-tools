import { planClip, exportVtt, formatTime, parseTime } from './core.mjs';

const $ = id => document.getElementById(id);
const form = document.querySelector('form');
const review = form.querySelector('[type=submit]');
const fields = [$('srt'), $('start'), $('end')];
let generation = 0;
let reviewed = null;

function invalidate() {
  generation++;
  reviewed = null;
  $('result').hidden = $('output').hidden = true;
  $('cuts').replaceChildren();
  $('save').onclick = null;
  $('preview').value = '';
  for (const id of ['counts','notice','error','progress']) $(id).textContent = '';
  for (const field of fields) field.removeAttribute('aria-invalid');
  review.disabled = false;
}

function clear() {
  invalidate();
  form.reset();
}
$('clear').addEventListener('click', () => { clear(); $('srt').focus(); });
window.addEventListener('pagehide', clear);
window.addEventListener('pageshow', e => { if (e.persisted) clear(); });

function warn(field, message, focus) {
  $(field).setAttribute('aria-invalid','true');
  $('error').textContent = message;
  if (focus) $(field).focus();
  return false;
}
function validate(focus) {
  const file = $('srt').files[0];
  if (!file && focus) return warn('srt','Choose the SRT file for the full recording.',focus);
  if (file && (!file.size || file.size > 524288 || !/\.srt$/i.test(file.name))) {
    return warn('srt','Choose a non-empty .srt file of 512 KiB or less.',focus);
  }
  for (const id of ['start','end']) {
    if (!$(id).value && !focus) continue;
    try { parseTime($(id).value); } catch (e) { return warn(id, `Clip ${id}: ${e.message}`,focus); }
  }
  if ($('start').value && $('end').value && parseTime($('end').value) <= parseTime($('start').value)) {
    return warn('end','Set the clip end after its start.',focus);
  }
  return true;
}
for (const field of fields) {
  field.addEventListener('input', invalidate);
  field.addEventListener('change', () => { invalidate(); validate(false); });
}
function selection() {
  return [$('srt').files[0], $('start').value, $('end').value];
}
function matches(values) {
  return selection().every((v,i) => v === values[i]);
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (reviewed && matches(reviewed)) {
    $('heading').focus();
    return;
  }
  invalidate();
  if (!validate(true)) return;
  const version = generation;
  const values = selection();
  const [file, from, to] = values;
  review.disabled = true;
  $('progress').textContent = 'Reading captions…';
  try {
    let text;
    try {
      const bytes = await file.arrayBuffer();
      text = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes);
    } catch {
      if (version === generation) warn('srt','Could not read the file. Choose a local SRT saved as UTF-8.',true);
      return;
    }
    if (version !== generation || !matches(values)) return;
    const plan = planClip(text, from, to);
    present(plan, values);
    reviewed = values;
    $('result').hidden = false;
    $('heading').focus();
  } catch (error) {
    warn(error.message.startsWith('No captions') ? 'start' : 'srt', error.message,true);
  } finally {
    if (version === generation) {
      review.disabled = false;
      $('progress').textContent = '';
    }
  }
});

function node(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function present(plan, original) {
  const edges = plan.rows.filter(r => r.left || r.right);
  const decisions = new Map();
  const count = plan.rows.length;
  $('counts').textContent = `${formatTime(plan.end - plan.start)} long. ${count} ${count === 1 ? 'caption overlaps' : 'captions overlap'} the clip. Excluded: ${plan.before} before, ${plan.after} after.`;
  $('edges').hidden = !edges.length;
  $('cuts').replaceChildren();
  function refresh() {
    $('output').hidden = true;
    $('preview').value = '';
    if (decisions.size !== edges.length) {
      $('notice').textContent = `Still to check: ${edges.length - decisions.size}.`;
      return;
    }
    try {
      $('preview').value = exportVtt(plan, decisions);
      $('output').hidden = false;
      const kept = count - [...decisions.values()].filter(x => x === null).length;
      $('notice').textContent = `Ready to save: ${kept} of ${count}.`;
    } catch (e) { $('notice').textContent = e.message; }
  }
  for (const row of edges) {
    const {id} = row;
    const edge = row.left && row.right ? 'both ends' : row.left ? 'the start' : 'the end';
    const group = node('div');
    const title = node('label', `Caption ${id} crosses ${edge}`);
    const times = node('p', `${formatTime(row.start)} to ${formatTime(row.end)}`);
    const input = node('textarea');
    input.id = title.htmlFor = `edge-${id}`;
    input.rows = 3;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = row.text;
    const buttons = node('div');
    buttons.className = 'actions';
    const status = node('p','Needs review');
    status.id = `status-${id}`;
    input.setAttribute('aria-describedby', `listen ${status.id}`);
    status.setAttribute('role','status');
    function choose(omit) {
      const action = node('button', omit ? 'Omit caption' : 'Confirm words');
      action.type = 'button';
      action.id = `${omit ? 'omit' : 'keep'}-${id}`;
      action.setAttribute('aria-label', omit ? `Omit caption ${id}` : `Confirm words for caption ${id}`);
      if (omit) action.className = 'secondary';
      action.addEventListener('click', () => {
        if (!omit) {
          try {
            exportVtt({rows:[row]}, new Map([[id, input.value]]));
          } catch (e) {
            decisions.delete(id);
            refresh();
            input.setAttribute('aria-invalid','true');
            $('notice').textContent = status.textContent = e.message;
            input.focus();
            return;
          }
        }
        input.removeAttribute('aria-invalid');
        decisions.set(id, omit ? null : input.value);
        status.textContent = omit ? 'Omitted' : 'Confirmed';
        refresh();
      });
      return action;
    }
    input.addEventListener('input', () => {
      decisions.delete(id);
      status.textContent = 'Needs review';
      input.removeAttribute('aria-invalid');
      refresh();
    });
    buttons.append(choose(false), choose(true));
    group.append(title, times, input, buttons, status);
    $('cuts').append(group);
  }
  $('save').onclick = () => {
    if ($('output').hidden) return;
    if (!matches(original)) {
      invalidate();
      $('error').textContent = 'The file or times changed. Review the clip again.';
      review.focus();
      return;
    }
    for (const {id} of edges) {
      const field = $(`edge-${id}`);
      if (decisions.get(id) !== null && decisions.get(id) !== field.value) {
        field.dispatchEvent(new Event('input'));
        field.focus();
        return;
      }
    }
    const text = exportVtt(plan, decisions);
    if (text !== $('preview').value) {
      refresh();
      $('notice').textContent = 'Check the refreshed preview before downloading.';
      return;
    }
    const link = node('a');
    link.download = 'clip.vtt';
    link.href = URL.createObjectURL(new Blob([text], {type:'text/vtt;charset=utf-8'}));
    try { link.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(link.href), 1500); }
  };
  refresh();
}
