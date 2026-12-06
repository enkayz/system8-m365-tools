import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const base = new URL('../public/tools/site-estate-scanner-wasm/', import.meta.url);
const read = (name) => readFileSync(new URL(name, base), 'utf8');

test('wasm page contract: runtime status, workflow ids, client-side copy', () => {
  const html = read('index.html');
  for (const id of ['runtime-status', 'python-version', 'input', 'file', 'file-status', 'review-date', 'stale-days', 'large-members', 'owner-sites', 'confirm', 'scan', 'clear', 'status', 'error', 'results', 'summary', 'filter', 'view-count', 'rows', 'queue-rows', 'json', 'csv']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /Python/);
  assert.match(html, /WebAssembly/);
  assert.match(html, /never leaves this device/);
  assert.match(html, /id="scan" disabled|disabled id="scan"|id="scan"[^>]*disabled/);
  assert.doesNotMatch(html, /(?:href|src)="https?:\/\//);
});

test('wasm app contract: vendored Pyodide + local scanner.py, no remote fetch', () => {
  const app = read('app.mjs');
  assert.match(app, /loadPyodide/);
  assert.match(app, /vendor\/pyodide\.mjs/);
  assert.match(app, /scanner\.py/);
  assert.match(app, /__scannerReady/);
  assert.match(app, /sys\.path\.insert/);
  assert.match(app, /import\.meta\.url/);
  assert.doesNotMatch(app, /document\.baseURI/);
  assert.doesNotMatch(app, /fetch\(\s*['"]https?:/);
});

test('vendored scanner.py is byte-identical to tested python/scanner.py', () => {
  const shipped = read('scanner.py');
  const tested = readFileSync(new URL('../python/scanner.py', import.meta.url), 'utf8');
  assert.equal(shipped, tested);
});

test('vendored Pyodide runtime files present', () => {
  for (const name of ['pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip']) {
    assert.ok(statSync(new URL(`vendor/${name}`, base)).size > 0, name);
  }
  assert.ok(statSync(new URL('vendor/pyodide.asm.wasm', base)).size > 1000000);
});
