const $ = (id) => document.getElementById(id);
let pyodide = null, scanner = null, result = null, exportText = null, revision = 0;
window.__scannerReady = false;

function invalidate() {
  revision++; result = null; exportText = null;
  if (scanner) $('scan').disabled = false;
  $('file-status').textContent = '';
  $('results').hidden = true; $('rows').replaceChildren(); $('queue-rows').replaceChildren();
  $('filter').replaceChildren(new Option('All findings', ''));
  $('json').disabled = $('csv').disabled = true; $('error').hidden = true;
  $('status').textContent = 'Input changed. Scan again to produce current results.';
}
function error(message) { $('error').textContent = message; $('error').hidden = false; $('error').focus(); }
function pythonErrorMessage(e) {
  const lines = String((e && e.message) || e).split('\n').map((s) => s.trim()).filter(Boolean);
  const tagged = [...lines].reverse().find((s) => /^[A-Za-z_.]*(Error|Exception):/.test(s));
  return tagged || lines[lines.length - 1] || 'The local Python scan failed.';
}
function text(tag, value, className) { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; }
function subject(f) { return f.type === 'OwnerWithManySites' ? f.owner : `${f.siteId} · ${f.title}`; }
const FINDING_TYPES = [
  'PublicExternalSite', 'OwnerlessSite', 'DepartedOwnerSite', 'ExternalSharingAllowed',
  'PublicSite', 'StaleSite', 'UnlabelledSite', 'LargeMembershipSite', 'SingleOwnerSite',
  'OwnerStatusUnknown', 'ActivityUnknown', 'LabelUnknown', 'PrivacyUnknown', 'ExternalSharingUnknown', 'OwnerWithManySites',
];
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
    article.append(
      text('h3', `#${q.queue} ${q.title} — ${q.topFinding ?? 'No findings'}`, 'result-heading'),
      text('p', `${q.siteUrl} · ${q.findings.length ? q.findings.join('; ') : 'No findings in the supplied data.'}`),
    );
    return article;
  }));
}
function parseNum(id) { const raw = $(id).value.trim(); return raw === '' ? null : Number(raw); }

async function initRuntime() {
  try {
    const { loadPyodide } = await import('./vendor/pyodide.mjs');
    pyodide = await loadPyodide({ indexURL: new URL('./vendor/', import.meta.url).href });
    const sourceResponse = await fetch(new URL('./scanner.py', import.meta.url));
    if (!sourceResponse.ok) throw Error('Could not load the local scanner.py from this site.');
    const cwd = pyodide.FS.cwd();
    pyodide.FS.writeFile(`${cwd.replace(/\/$/, '')}/scanner.py`, await sourceResponse.text());
    pyodide.runPython(`import sys; sys.path.insert(0, ${JSON.stringify(cwd)})`);
    scanner = pyodide.pyimport('scanner');
    const version = pyodide.runPython("import sys; sys.version.split()[0]");
    $('python-version').textContent = `Python ${version} (WebAssembly) — running locally on this device.`;
    $('runtime-status').textContent = 'Local Python runtime ready. Your CSV stays on this device.';
    $('scan').disabled = false;
    $('status').textContent = 'Supply your CSV, confirm its scope, then scan.';
    window.__scannerReady = true;
  } catch (e) {
    $('runtime-status').textContent = 'Local Python runtime failed to load.';
    $('status').textContent = 'The Python WASM runtime did not load. Reload the page or check the browser console.';
    error(pythonErrorMessage(e));
  }
}
$('input').addEventListener('input', invalidate);
$('confirm').addEventListener('change', invalidate);
for (const id of ['review-date', 'stale-days', 'large-members', 'owner-sites']) { $(id).addEventListener('input', invalidate); $(id).addEventListener('change', invalidate); }
$('scan').addEventListener('click', () => {
  if (!scanner) { error('The local Python runtime is not ready yet.'); return; }
  if (!$('confirm').checked) { error('Confirm the supplied-data scope before scanning.'); return; }
  try {
    const pyResult = scanner.scan($('input').value, $('review-date').value, parseNum('stale-days'), parseNum('large-members'), parseNum('owner-sites'));
    const jsonText = scanner.export_json(pyResult);
    const csvText = scanner.export_csv(pyResult);
    result = JSON.parse(jsonText);
    exportText = { json: jsonText, csv: csvText };
    const first = result.queue[0];
    $('summary').textContent = `${result.counts.sites} sites · ${result.counts.owners} primary owners · ${result.counts.findings} findings · ${result.counts.sitesWithFindings} sites with findings, as at ${result.reviewDate}. Queue #1: ${first.title} (${first.topFinding ?? 'no findings'}).`;
    for (const type of FINDING_TYPES) if (result.counts.byType[type] > 0) $('filter').append(new Option(`${type} (${result.counts.byType[type]})`, type));
    render(); $('results').hidden = false; $('json').disabled = $('csv').disabled = false;
    $('status').textContent = 'Scan complete on this device (Python WASM).';
    $('results').focus();
  } catch (e) { error(pythonErrorMessage(e)); }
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
  finally { if (ticket === revision && scanner) $('scan').disabled = false; }
});
$('filter').addEventListener('change', render);
$('clear').addEventListener('click', () => {
  invalidate(); $('input').value = ''; $('file').value = ''; $('file-status').textContent = ''; $('confirm').checked = false;
  $('stale-days').value = '365'; $('large-members').value = '500'; $('owner-sites').value = '20'; setToday();
  $('status').textContent = scanner ? 'Cleared. Supply your CSV, confirm its scope, then scan.' : 'Waiting for the local Python runtime, then supply your CSV and scan.';
  $('input').focus();
});
function setToday() { const d = new Date(); $('review-date').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
setToday();
for (const ext of ['json', 'csv']) $(ext).addEventListener('click', () => {
  if (!exportText) return;
  const blob = new Blob([exportText[ext]], { type: ext === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'site-estate-scanner.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
initRuntime();
