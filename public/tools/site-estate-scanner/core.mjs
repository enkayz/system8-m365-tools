export const MAX_BYTES = 1048576;
export const FINDING_TYPES = [
  'PublicExternalSite', 'OwnerlessSite', 'DepartedOwnerSite', 'ExternalSharingAllowed',
  'PublicSite', 'StaleSite', 'UnlabelledSite', 'LargeMembershipSite', 'SingleOwnerSite',
  'OwnerStatusUnknown', 'ActivityUnknown', 'LabelUnknown', 'PrivacyUnknown', 'ExternalSharingUnknown', 'OwnerWithManySites',
];
export const FINDING_RANK = new Map(FINDING_TYPES.slice(0, -1).map((t, i) => [t, i + 1]));
const COLUMNS = ['SiteId', 'SiteUrl', 'Title', 'Owner', 'OwnerStatus', 'OwnerCount', 'LastActivity', 'Privacy', 'ExternalSharing', 'SensitivityLabel', 'MemberCount'];

function isLeap(y) { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }
function daysSinceEpoch(y, m, d) {
  const yy = m <= 2 ? y - 1 : y, era = Math.floor(yy / 400), yoe = yy - era * 400, mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function dateDays(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error(`${name} must be a YYYY-MM-DD date.`);
  const [y, m, d] = value.split('-').map(Number);
  const daysInMonth = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > daysInMonth[m - 1]) throw Error(`${name} must be a real date from 2000-01-01 to 2099-12-31.`);
  return { text: value, days: daysSinceEpoch(y, m, d) };
}
const DOT_ATOM = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;
function normalizedAddress(value, rowNumber) {
  const parts = value.split('@'), local = parts[0], domain = parts[1];
  const validLabel = (label) => label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label);
  if (value.length > 254 || parts.length !== 2 || !DOT_ATOM.test(local) || local.length > 64 || !domain || domain.length > 253 || !domain.split('.').every(validLabel))
    throw Error(`Row ${rowNumber}: Owner must be a bare ASCII email address without spaces or prefixes.`);
  return value.toLowerCase();
}
function wholeText(value, name, min, max, rowNumber) {
  if (!/^[0-9]+$/.test(value)) throw Error(`Row ${rowNumber}: ${name} must be a whole number from ${min} to ${max}.`);
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw Error(`Row ${rowNumber}: ${name} must be a whole number from ${min} to ${max}.`);
  return n;
}
function parseCSV(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) throw Error('Use UTF-8 CSV of at most 1 MiB.');
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  const records = []; let row = [], field = '', state = 'start';
  const finishField = () => { row.push(field); field = ''; state = 'start'; };
  const finishRow = () => { finishField(); records.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (state === 'quoted') {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else state = 'closed'; } else field += c;
      continue;
    }
    if (c === ',') { finishField(); continue; }
    if (c === '\r' || c === '\n') {
      if (c === '\r') { if (text[i + 1] !== '\n') throw Error('CSV requires LF or CRLF line endings.'); i++; }
      finishRow(); continue;
    }
    if (state === 'closed') throw Error('Invalid CSV: characters after a closing quote.');
    if (c === '"') { if (state !== 'start') throw Error('Invalid CSV quote.'); state = 'quoted'; } else { field += c; state = 'bare'; }
  }
  if (state === 'quoted') throw Error('Invalid CSV: unclosed quote.');
  if (field || row.length || state !== 'start') finishRow();
  if (!records[0] || records[0].length !== COLUMNS.length || COLUMNS.some((c, i) => records[0][i] !== c)) {
    throw Error(`Use the exact CSV header ${COLUMNS.join(',')}.`);
  }
  if (records.length < 2 || records.length > 1001) throw Error('Supply 1-1,000 site rows.');
  const seenIds = new Set(), seenUrls = new Set();
  return records.slice(1).map((r, i) => {
    const n = i + 2;
    if (r.length !== COLUMNS.length) throw Error(`Row ${n}: exactly ${COLUMNS.length} columns required; blank rows are not allowed.`);
    const [siteId, siteUrl, title, ownerRaw, ownerStatus, ownerCountRaw, lastActivity, privacy, externalSharing, sensitivityLabel, memberCountRaw] = r;
    if (!siteId || siteId.length > 100 || siteId.trim() !== siteId) throw Error(`Row ${n}: SiteId is required (at most 100 characters, no surrounding spaces).`);
    if (!title || title.length > 200) throw Error(`Row ${n}: Title is required (at most 200 characters).`);
    if (!/^https:\/\/[^\s"<>]+$/.test(siteUrl) || siteUrl.length > 500) throw Error(`Row ${n}: SiteUrl must be an https:// URL without spaces (at most 500 characters).`);
    if (!['active', 'disabled', 'left', 'unknown'].includes(ownerStatus)) throw Error(`Row ${n}: OwnerStatus must be exactly active, disabled, left or unknown.`);
    const ownerCount = wholeText(ownerCountRaw, 'OwnerCount', 0, 10000, n);
    const owner = ownerRaw === '' ? '' : normalizedAddress(ownerRaw, n);
    if (owner === '' && ownerCount !== 0) throw Error(`Row ${n}: Owner is blank but OwnerCount is ${ownerCount}; blank Owner means ownerless, so OwnerCount must be 0.`);
    if (owner !== '' && ownerCount === 0) throw Error(`Row ${n}: Owner is supplied but OwnerCount is 0; OwnerCount must be at least 1 when Owner is present.`);
    if (owner === '' && ownerStatus !== 'unknown') throw Error(`Row ${n}: OwnerStatus must be unknown when Owner is blank.`);
    if (lastActivity !== 'Unknown') dateDays(lastActivity, `Row ${n} LastActivity`);
    if (!['private', 'public', 'unknown'].includes(privacy)) throw Error(`Row ${n}: Privacy must be exactly private, public or unknown.`);
    if (!['allowed', 'blocked', 'unknown'].includes(externalSharing)) throw Error(`Row ${n}: ExternalSharing must be exactly allowed, blocked or unknown.`);
    if (!sensitivityLabel || sensitivityLabel.length > 100 || sensitivityLabel.trim() !== sensitivityLabel) throw Error(`Row ${n}: SensitivityLabel is required (at most 100 characters, no surrounding spaces).`);
    if (sensitivityLabel !== 'none' && sensitivityLabel !== 'unknown' && ['none', 'unknown'].includes(sensitivityLabel.toLowerCase()))
      throw Error(`Row ${n}: SensitivityLabel none and unknown are reserved tokens and must be written in lower case.`);
    const memberCount = wholeText(memberCountRaw, 'MemberCount', 0, 1000000, n);
    if (seenIds.has(siteId)) throw Error(`Row ${n}: duplicate SiteId.`);
    if (seenUrls.has(siteUrl)) throw Error(`Row ${n}: duplicate SiteUrl.`);
    seenIds.add(siteId); seenUrls.add(siteUrl);
    return {
      siteId, siteUrl, title, owner, ownerStatus, ownerCount, lastActivity, privacy, externalSharing, sensitivityLabel, memberCount,
    };
  });
}
function whole(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw Error(`${name} must be a whole number from ${min} to ${max}.`);
  return value;
}
export function scan(text, options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) throw Error('Scan options must be an object.');
  if (!options.reviewDate) throw Error('A review date is required: choose the date to assess activity against.');
  const review = dateDays(options.reviewDate, 'Review date');
  const opts = {
    reviewDate: review.text,
    staleDays: whole(options.staleDays ?? 365, 'Stale threshold (days)', 1, 3650),
    largeMemberThreshold: whole(options.largeMemberThreshold ?? 500, 'Large membership threshold', 1, 100000),
    ownerSiteThreshold: whole(options.ownerSiteThreshold ?? 20, 'Owner sites threshold', 2, 1000),
  };
  const input = parseCSV(text);
  const ownerMap = new Map();
  for (const site of input) {
    if (!site.owner) continue;
    if (!ownerMap.has(site.owner)) ownerMap.set(site.owner, { owner: site.owner, sites: 0, publicSites: 0, externalAllowedSites: 0, staleSites: 0, unlabelledSites: 0, statuses: new Set() });
    const o = ownerMap.get(site.owner);
    o.sites++; o.statuses.add(site.ownerStatus);
    if (site.privacy === 'public') o.publicSites++;
    if (site.externalSharing === 'allowed') o.externalAllowedSites++;
    if (site.sensitivityLabel === 'none') o.unlabelledSites++;
    if (site.lastActivity !== 'Unknown' && review.days - dateDays(site.lastActivity, 'LastActivity').days > opts.staleDays) o.staleSites++;
  }
  const ownerSummary = [...ownerMap.values()]
    .map((o) => ({ owner: o.owner, sites: o.sites, publicSites: o.publicSites, externalAllowedSites: o.externalAllowedSites, staleSites: o.staleSites, unlabelledSites: o.unlabelledSites, statuses: [...o.statuses].sort() }))
    .sort((a, b) => (a.owner < b.owner ? -1 : 1));
  const findings = [];
  const queue = input.map((site, idx) => {
    const daysInactive = site.lastActivity === 'Unknown' ? null : review.days - dateDays(site.lastActivity, 'LastActivity').days;
    if (daysInactive !== null && daysInactive < 0) throw Error(`Row ${idx + 2}: LastActivity is after the review date.`);
    const base = { siteId: site.siteId, siteUrl: site.siteUrl, title: site.title, owner: site.owner || null };
    const add = (type, count, detail) => findings.push({ ...base, type, count, detail });
    if (site.privacy === 'public' && site.externalSharing === 'allowed')
      add('PublicExternalSite', null, 'Privacy is public and external sharing is allowed in the supplied data.');
    if (!site.owner || site.ownerCount === 0)
      add('OwnerlessSite', null, 'No owner is supplied for this site.');
    if (site.owner && (site.ownerStatus === 'left' || site.ownerStatus === 'disabled'))
      add('DepartedOwnerSite', null, `The supplied primary owner is marked ${site.ownerStatus}.`);
    if (site.externalSharing === 'allowed')
      add('ExternalSharingAllowed', null, 'External sharing is allowed in the supplied data.');
    if (site.privacy === 'public')
      add('PublicSite', null, 'Privacy is public in the supplied data.');
    if (daysInactive !== null && daysInactive > opts.staleDays)
      add('StaleSite', daysInactive, `Last activity ${site.lastActivity} is ${daysInactive} day(s) before the review date (entered stale threshold ${opts.staleDays} days).`);
    if (site.sensitivityLabel === 'none')
      add('UnlabelledSite', null, 'SensitivityLabel is none in the supplied data.');
    if (site.memberCount >= opts.largeMemberThreshold)
      add('LargeMembershipSite', site.memberCount, `${site.memberCount} members in the supplied data (entered large-membership threshold ${opts.largeMemberThreshold}).`);
    if (site.ownerCount === 1)
      add('SingleOwnerSite', null, 'Exactly one owner is supplied for this site.');
    if (site.owner && site.ownerStatus === 'unknown')
      add('OwnerStatusUnknown', null, 'OwnerStatus is unknown in the supplied data; departed-owner status cannot be assessed.');
    if (site.lastActivity === 'Unknown')
      add('ActivityUnknown', null, 'LastActivity is Unknown in the supplied data; staleness cannot be assessed.');
    if (site.sensitivityLabel === 'unknown')
      add('LabelUnknown', null, 'SensitivityLabel is unknown in the supplied data.');
    if (site.privacy === 'unknown')
      add('PrivacyUnknown', null, 'Privacy is unknown in the supplied data.');
    if (site.externalSharing === 'unknown')
      add('ExternalSharingUnknown', null, 'ExternalSharing is unknown in the supplied data.');
    return { queue: 0, ...site, daysInactive, findings: [], topFinding: null };
  });
  for (const o of ownerSummary) {
    if (o.sites >= opts.ownerSiteThreshold) findings.push({
      type: 'OwnerWithManySites', siteId: null, siteUrl: null, title: null, owner: o.owner, count: o.sites,
      detail: `${o.sites} supplied sites list this primary owner (entered threshold ${opts.ownerSiteThreshold}).`,
    });
  }
  const rankOf = (type) => FINDING_RANK.get(type) ?? 15;
  for (const f of findings) {
    if (!f.siteId) continue;
    const q = queue.find((x) => x.siteId === f.siteId);
    if (q) q.findings.push(f.type);
  }
  for (const q of queue) {
    q.findings.sort((a, b) => rankOf(a) - rankOf(b));
    q.topFinding = q.findings[0] ?? null;
  }
  const queueRank = (q) => (q.findings.length ? Math.min(...q.findings.map(rankOf)) : 99);
  queue.sort((a, b) => {
    const r = queueRank(a) - queueRank(b); if (r) return r;
    if (a.daysInactive === null && b.daysInactive !== null) return 1;
    if (a.daysInactive !== null && b.daysInactive === null) return -1;
    if (a.daysInactive !== null && b.daysInactive !== null && a.daysInactive !== b.daysInactive) return b.daysInactive - a.daysInactive;
    if (a.memberCount !== b.memberCount) return b.memberCount - a.memberCount;
    if (a.siteUrl !== b.siteUrl) return a.siteUrl < b.siteUrl ? -1 : 1;
    return a.siteId < b.siteId ? -1 : a.siteId > b.siteId ? 1 : 0;
  });
  queue.forEach((q, i) => { q.queue = i + 1; });
  findings.sort((a, b) => rankOf(a.type) - rankOf(b.type) || String(a.siteId ?? a.owner ?? '').localeCompare(String(b.siteId ?? b.owner ?? '')));
  const byType = {}; for (const t of FINDING_TYPES) byType[t] = findings.filter((f) => f.type === t).length;
  return {
    version: '1.0.0', options: opts, reviewDate: opts.reviewDate, input, queue,
    findings, ownerSummary,
    counts: { sites: input.length, owners: ownerSummary.length, findings: findings.length, sitesWithFindings: queue.filter((q) => q.findings.length).length, byType },
  };
}
export const LIMITATION = 'Supplied inventory only, assessed against the entered review date and thresholds. This scanner did not sign in, connect to a tenant, or check live site permissions, activity, labels or membership; values are exactly as supplied in the reshaped CSV. Unknown means the supplied data did not say, not that the site is clean.';
export function exportJSON(data) { return JSON.stringify({ ...data, limitation: LIMITATION }, null, 2); }
export function exportCSV(data) {
  const cell = (value) => {
    let s = String(value ?? '');
    if (/^\s*[=+@\-]/.test(s) || /[\t\r\n]/.test(s[0] ?? '')) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const ownerFindingTypes = new Map();
  for (const f of data.findings) {
    if (f.type === 'OwnerWithManySites') {
      if (!ownerFindingTypes.has(f.owner)) ownerFindingTypes.set(f.owner, []);
      ownerFindingTypes.get(f.owner).push(f.type);
    }
  }
  const header = ['Queue', 'SiteId', 'SiteUrl', 'Title', 'Owner', 'OwnerStatus', 'OwnerCount', 'LastActivity', 'Privacy', 'ExternalSharing', 'SensitivityLabel', 'MemberCount', 'DaysInactive', 'TopFinding', 'Findings', 'ReviewDate', 'StaleDays', 'LargeMemberThreshold', 'OwnerSiteThreshold', 'Limitation'];
  const rows = data.queue.map((q) => {
    const types = [...q.findings, ...(q.owner ? (ownerFindingTypes.get(q.owner) ?? []) : [])];
    return [
      q.queue, q.siteId, q.siteUrl, q.title, q.owner || '', q.ownerStatus, q.ownerCount, q.lastActivity,
      q.privacy, q.externalSharing, q.sensitivityLabel, q.memberCount,
      q.daysInactive === null ? 'Unknown' : q.daysInactive, q.topFinding ?? '', types.join('; '),
      data.reviewDate, data.options.staleDays, data.options.largeMemberThreshold, data.options.ownerSiteThreshold, LIMITATION,
    ];
  });
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
