import test from 'node:test';
import assert from 'node:assert/strict';
import { scan, FINDING_TYPES, exportJSON, exportCSV } from '../public/tools/site-estate-scanner/core.mjs';

const HEADER = 'SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount';
const cleanRow = 'S1,https://contoso.sharepoint.com/sites/team,Team Hub,owner@example.com,active,3,2026-11-01,private,blocked,Confidential,42';
const options = { reviewDate: '2026-12-07', staleDays: 365, largeMemberThreshold: 500, ownerSiteThreshold: 20 };

test('clean site scans with no findings and a queued row', () => {
  const result = scan(`${HEADER}\n${cleanRow}\n`, options);
  assert.equal(result.counts.sites, 1);
  assert.equal(result.counts.findings, 0);
  assert.equal(result.queue.length, 1);
  assert.equal(result.queue[0].queue, 1);
  assert.equal(result.queue[0].topFinding, null);
  assert.equal(result.queue[0].daysInactive, 36);
  assert.ok(FINDING_TYPES.includes('OwnerlessSite'));
});

const riskyCsv = `${HEADER}
S-clean2,https://contoso.sharepoint.com/sites/zclean,Other Clean,other@example.com,active,2,2026-11-20,private,blocked,Confidential,5
S-departed,https://contoso.sharepoint.com/sites/old,Old Project,left@example.com,left,1,2024-01-01,private,blocked,Confidential,10
S-risk,https://contoso.sharepoint.com/sites/risk,Risky Hub,,unknown,0,Unknown,public,allowed,none,900
S-many,https://contoso.sharepoint.com/sites/many,Prolific Site,prolific@example.com,active,3,2026-11-01,private,blocked,Internal,42
S-many2,https://contoso.sharepoint.com/sites/many2,Prolific Site 2,prolific@example.com,active,2,2026-11-02,private,blocked,Internal,12
S-unknown,https://contoso.sharepoint.com/sites/unknown,Unknown Site,unk@example.com,active,2,Unknown,unknown,unknown,unknown,5
`;

test('risky sites produce ranked findings and a remediation queue order', () => {
  const result = scan(riskyCsv, { reviewDate: '2026-12-07', staleDays: 365, largeMemberThreshold: 500, ownerSiteThreshold: 2 });
  assert.deepEqual(result.queue.map((q) => q.siteId), ['S-risk', 'S-departed', 'S-unknown', 'S-many', 'S-many2', 'S-clean2']);
  assert.deepEqual(result.queue.map((q) => q.queue), [1, 2, 3, 4, 5, 6]);
  assert.equal(result.queue[0].topFinding, 'PublicExternalSite');
  assert.deepEqual(result.queue[0].findings, ['PublicExternalSite', 'OwnerlessSite', 'ExternalSharingAllowed', 'PublicSite', 'UnlabelledSite', 'LargeMembershipSite', 'ActivityUnknown']);
  assert.deepEqual(result.queue[1].findings, ['DepartedOwnerSite', 'StaleSite', 'SingleOwnerSite']);
  const expectedInactive = Math.round((Date.UTC(2026, 11, 7) - Date.UTC(2024, 0, 1)) / 86400000);
  assert.equal(result.queue[1].daysInactive, expectedInactive);
  assert.deepEqual(result.queue[2].findings, ['ActivityUnknown', 'LabelUnknown', 'PrivacyUnknown', 'ExternalSharingUnknown']);
  assert.equal(result.counts.byType.PublicExternalSite, 1);
  assert.equal(result.counts.byType.OwnerlessSite, 1);
  assert.equal(result.counts.byType.DepartedOwnerSite, 1);
  assert.equal(result.counts.byType.StaleSite, 1);
  assert.equal(result.counts.byType.ActivityUnknown, 2);
  assert.equal(result.counts.byType.OwnerWithManySites, 1);
  assert.equal(result.counts.findings, 15);
  assert.equal(result.counts.sitesWithFindings, 3);
  const many = result.findings.find((f) => f.type === 'OwnerWithManySites');
  assert.equal(many.owner, 'prolific@example.com');
  assert.equal(many.count, 2);
  assert.equal(result.ownerSummary.find((o) => o.owner === 'prolific@example.com').sites, 2);
});

function csvWith(row) { return `${HEADER}\n${row}\n`; }
const baseRow = (overrides = {}) => {
  const base = ['S1', 'https://contoso.sharepoint.com/sites/team', 'Team Hub', 'owner@example.com', 'active', '3', '2026-11-01', 'private', 'blocked', 'Confidential', '42'];
  const idx = { SiteId: 0, SiteUrl: 1, Title: 2, Owner: 3, OwnerStatus: 4, OwnerCount: 5, LastActivity: 6, Privacy: 7, ExternalSharing: 8, SensitivityLabel: 9, MemberCount: 10 };
  for (const [k, v] of Object.entries(overrides)) base[idx[k]] = v;
  return base.join(',');
};

test('validation rejects malformed or inconsistent supplied rows', () => {
  const bad = [
    [`SiteId,SiteUrl\nS1,x\n`, /exact CSV header/],
    [csvWith(baseRow({ Privacy: 'semi' })), /Privacy/],
    [csvWith(baseRow({ ExternalSharing: 'maybe' })), /ExternalSharing/],
    [csvWith(baseRow({ OwnerStatus: 'gone' })), /OwnerStatus/],
    [csvWith(baseRow({ Owner: 'Owner <owner@example.com>' })), /Owner must be/],
    [csvWith(baseRow({ Owner: '', OwnerStatus: 'unknown', OwnerCount: '2' })), /Owner/],
    [csvWith(baseRow({ OwnerCount: '0' })), /Owner/],
    [csvWith(baseRow({ Owner: '', OwnerStatus: 'left', OwnerCount: '0' })), /OwnerStatus/],
    [csvWith(baseRow({ SiteUrl: 'http://contoso.sharepoint.com/sites/team' })), /SiteUrl/],
    [csvWith(baseRow({ MemberCount: '12.5' })), /MemberCount/],
    [csvWith(baseRow({ MemberCount: '-3' })), /MemberCount/],
    [csvWith(baseRow({ OwnerCount: 'many' })), /OwnerCount/],
    [csvWith(baseRow({ LastActivity: '2026-02-30' })), /LastActivity/],
    [csvWith(baseRow({ SensitivityLabel: 'NONE' })), /SensitivityLabel/],
    [csvWith(baseRow({ SiteId: '' })), /SiteId/],
    [csvWith(baseRow({ Title: '' })), /Title/],
    [`${HEADER}\n${baseRow()}\n${baseRow()}\n`, /duplicate SiteId/],
    [`${HEADER}\n${baseRow()}\n${baseRow({ SiteId: 'S2' })}\n`, /duplicate SiteUrl/],
  ];
  for (const [csv, pattern] of bad) assert.throws(() => scan(csv, options), pattern);
  assert.throws(() => scan(csvWith(baseRow({ LastActivity: '2026-12-08' })), options), /after the review date/);
  assert.throws(() => scan(csvWith(baseRow()), { ...options, staleDays: 0 }), /Stale threshold/);
  assert.throws(() => scan(csvWith(baseRow()), { reviewDate: '2026-12-07', ownerSiteThreshold: 1 }), /Owner sites threshold/);
  assert.throws(() => scan(csvWith(baseRow()), {}), /review date is required/);
});

test('quoted CSV fields containing commas scan correctly', () => {
  const row = 'S1,https://contoso.sharepoint.com/sites/team,"Team, Hub ""Main""",owner@example.com,active,3,2026-11-01,private,blocked,Confidential,42';
  const result = scan(csvWith(row), options);
  assert.equal(result.queue[0].title, 'Team, Hub "Main"');
});

test('owner with unknown status is a finding, not clean', () => {
  const result = scan(csvWith(baseRow({ OwnerStatus: 'unknown' })), options);
  assert.ok(result.queue[0].findings.includes('OwnerStatusUnknown'));
  assert.equal(result.counts.byType.OwnerStatusUnknown, 1);
});

test('exports are complete, ordered and formula-safe', () => {
  const result = scan(riskyCsv, { reviewDate: '2026-12-07', staleDays: 365, largeMemberThreshold: 500, ownerSiteThreshold: 2 });
  const json = JSON.parse(exportJSON(result));
  assert.equal(json.version, '1.0.0');
  assert.match(json.limitation, /did not sign in/);
  assert.deepEqual(json.queue.map((q) => q.siteId), ['S-risk', 'S-departed', 'S-unknown', 'S-many', 'S-many2', 'S-clean2']);
  assert.equal(json.findings.length, 15);
  const csv = exportCSV(result);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 7);
  assert.match(lines[0], /^"Queue","SiteId","SiteUrl"/);
  assert.match(lines[1], /^"1","S-risk"/);
  assert.match(lines[1], /"PublicExternalSite; OwnerlessSite/);
  assert.match(lines[1], /"2026-12-07","365","500","2"/);
  assert.match(csv, /Supplied inventory only/);
  const formula = scan(csvWith(baseRow({ Title: '=SUM(1+1)' })), options);
  assert.match(exportCSV(formula), /"'=SUM\(1\+1\)"/);
});
