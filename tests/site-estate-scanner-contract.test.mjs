import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dir = new URL('../public/tools/site-estate-scanner/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');

test('scanner page contract: workflow ids, custody copy and exports', () => {
  const html = read('index.html');
  for (const id of ['input', 'file', 'file-status', 'review-date', 'stale-days', 'large-members', 'owner-sites', 'confirm', 'scan', 'clear', 'status', 'error', 'results', 'summary', 'filter', 'view-count', 'rows', 'queue-rows', 'json', 'csv']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount/);
  assert.match(html, /No sign-in/);
  assert.match(html, /did not sign in/);
  assert.match(html, /Illustrative example/);
  assert.doesNotMatch(html, /(?:href|src)="https?:\/\//);
});

test('scanner app contract: local core only, no network calls', () => {
  const app = read('app.mjs');
  assert.match(app, /from '\.\/core\.mjs'/);
  for (const name of ['scan', 'exportJSON', 'exportCSV', 'FINDING_TYPES']) assert.match(app, new RegExp(name));
  assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|WebSocket/);
});

test('scanner style contract: visible focus incl. header override, narrow layout', () => {
  const css = read('style.css');
  assert.match(css, /:focus-visible/);
  assert.match(css, /header a:focus-visible\{color:#fff/);
  assert.match(css, /@media\(max-width:600px\)/);
});
