import { scan, exportJSON, exportCSV, FINDING_TYPES } from './core.mjs';
const $ = (id) => document.getElementById(id);
let result = null, revision = 0;
function invalidate() {
  revision++; $('scan').disabled = false; $('file-status').textContent = ''; result = null;
  $('results').hidden = true; $('rows').replaceChildren(); $('queue-rows').replaceChildren();
  $('filter').replaceChildren(new Option('All findings', ''));
  $('json').disabled = $('csv').disabled = true; $('error').hidden = true;
  $('status').textContent = 'Input changed. Scan again to produce current results.';
}
function error(message) { $('error').textContent = message; $('error').hidden = false; $('error').focus(); }
function text(tag, value, className) { const e = document.createElement(tag); e.textContent = value; if (className) e.className = className; return e; }
function subject(f) { return f.type === 'OwnerWithManySites' ? f.owner : `${f.siteId} · ${f.title}`; }
function render() {
  if (!result) return;
  const selected = $('filter').value;
  const rows = selected ? result.findings.filter((f) => f.type === selected) : result.findings;
  $('view-count').textContent = `Showing ${Math.min(rows.length, 100)} of ${rows.length} matching findings. ${result.counts.sites} sites in each download.`;
  $('rows').replaceChildren(...rows.slice(0, 100).map((f) => {
    const article = document.createElement('article'); article.className = 'result-row';
    article.append(text('h3', `${f.type} · ${subject(f)}`, 'result-heading'), text('p', f.detail));
    return article;
  }));
  $('queue-rows').replaceChildren(...result.queue.slice(0, 100).map((q) => {
    const article = document.createElement('article'); article.className = 'result-row';
    const heading = `#${q.queue} ${q.title} — ${q.topFinding ?? 'No findings'}`;
    const detail = `${q.siteUrl} · ${q.findings.length ? q.findings.join('; ') : 'No findings in the supplied data.'}`;
    article.append(text('h3', heading, 'result-heading'), text('p', detail));
    return article;
  }));
}
function optionsFromInputs() {
  const parse = (id) => { const raw = $(id).value.trim(); return raw === '' ? '' : Number(raw); };
  return { reviewDate: $('review-date').value, staleDays: parse('stale-days'), largeMemberThreshold: parse('large-members'), ownerSiteThreshold: parse('owner-sites') };
}
$('input').addEventListener('input', invalidate);
$('confirm').addEventListener('change', invalidate);
for (const id of ['review-date', 'stale-days', 'large-members', 'owner-sites']) { $(id).addEventListener('input', invalidate); $(id).addEventListener('change', invalidate); }
$('scan').addEventListener('click', () => {
  invalidate();
  if (!$('confirm').checked) { error('Confirm the supplied-data scope before scanning.'); return; }
  try {
    result = scan($('input').value, optionsFromInputs());
    const first = result.queue[0];
    $('summary').textContent = `${result.counts.sites} sites · ${result.counts.owners} primary owners · ${result.counts.findings} findings · ${result.counts.sitesWithFindings} sites with findings, as at ${result.reviewDate}. Queue #1: ${first.title} (${first.topFinding ?? 'no findings'}).`;
    for (const type of FINDING_TYPES) if (result.counts.byType[type] > 0) $('filter').append(new Option(`${type} (${result.counts.byType[type]})`, type));
    render(); $('results').hidden = false; $('json').disabled = $('csv').disabled = false;
    $('status').textContent = 'Scan complete for the supplied data.';
    $('results').focus();
  } catch (e) { error(e.message); }
});
$('file').addEventListener('change', async () => {
  invalidate(); const ticket = revision, file = $('file').files[0]; if (!file) return;
  if (file.size > 1048576) { error('Use a UTF-8 file of at most 1 MiB.'); return; }
  $('scan').disabled = true; $('file-status').textContent = 'Reading local file…';
  try {
    const buffer = await file.arrayBuffer(); if (ticket !== revision) return;
    let value; try { value = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { throw Error('File is not valid UTF-8. Save it as UTF-8 CSV and try again.'); }
    $('input').value = value; $('file-status').textContent = 'Local file loaded. Confirm the scope and choose Scan sites.';
  } catch (e) { if (ticket === revision) { error(e.message.includes('UTF-8') ? e.message : 'Could not read this file. Choose it again or paste the CSV.'); $('file-status').textContent = 'File not loaded; previous input retained.'; } }
  finally { if (ticket === revision) $('scan').disabled = false; }
});
$('filter').addEventListener('change', render);
$('clear').addEventListener('click', () => {
  invalidate(); $('input').value = ''; $('file').value = ''; $('file-status').textContent = ''; $('confirm').checked = false;
  $('stale-days').value = '365'; $('large-members').value = '500'; $('owner-sites').value = '20'; setToday();
  $('status').textContent = 'Cleared. Supply your CSV, confirm its scope, then scan.'; $('input').focus();
});
function setToday() { const d = new Date(); $('review-date').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
setToday();
for (const ext of ['json', 'csv']) $(ext).addEventListener('click', () => {
  if (!result) return;
  const blob = new Blob([ext === 'json' ? exportJSON(result) : exportCSV(result)], { type: ext === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'site-estate-scanner.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
