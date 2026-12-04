export const TOOL_VERSION = '1.0.0';
export const SCHEMA = 'system8.sharepoint-filter-link-pack';
export const VERSION = 1;
export const MAX_BYTES = 1048576;
const fail = message => { throw new Error(message); };
const unsafe = value => /[\p{Cc}\p{Cs}]/u.test(value);
const guid = /^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|\{[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\})$/i;
export function validateBaseURL(value) {
 const recovery = 'Use a clean HTTPS SharePoint list-view .aspx URL; remove filters and other query keys (only viewid GUID is supported).';
 if (typeof value !== 'string' || value.length > 2000 || value !== value.trim() || unsafe(value) || /[\\#]/.test(value) || !value.startsWith('https://')) fail(recovery);
 let url; try { url = new URL(value); } catch { fail(recovery); }
 if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.sharepoint\.com$/.test(url.hostname) || url.username || url.password || url.port) fail(recovery);
 const rawPath = value.slice(value.indexOf('/', 8)).split('?')[0];
 if (!rawPath.startsWith('/') || /%(?:2f|5c|3f|23)/i.test(rawPath)) fail(recovery);
 let path; try { path = decodeURIComponent(rawPath); } catch { fail(recovery); }
 if (unsafe(path) || /[%\\?#]/.test(path) || path.split('/').some(p => p === '.' || p === '..') || /\/_layouts(?:\/|$)/i.test(path)) fail(recovery);
 if (!/^\/(?:Lists\/|(?:sites|teams)\/[^/]+\/(?:[^/]+\/)*Lists\/)[^/]+\/[^/]+\.aspx$/i.test(path) || /\/(?:redirect|accessdenied|authenticate|login)\.aspx$/i.test(path)) fail(recovery);
 const entries = [...url.searchParams];
 if (entries.length > 1 || entries.some(([key,val]) => key !== 'viewid' || !guid.test(val)) || (value.includes('?') && !entries.length)) fail(recovery);
 return url.href;
}

function exact(object, keys, label) {
 if (!object || typeof object !== 'object' || Array.isArray(object) || Object.keys(object).length !== keys.length || keys.some(k => !Object.hasOwn(object,k))) fail(`${label}: unexpected or missing fields. Use this tool's JSON resume format.`);
}
function literal(value, label, max) {
 if (typeof value !== 'string' || !value.trim() || value.length > max || unsafe(value)) fail(`${label}: enter nonblank text, at most ${max} characters, without controls or invalid Unicode.`);
 return value;
}
export function validatePack(input) {
 exact(input,['schema','version','toolVersion','baseURL','presets'],'Pack');
 if (input.schema !== SCHEMA || input.version !== VERSION || input.toolVersion !== TOOL_VERSION) fail('Unsupported schema or version. Use a 1.0.0 JSON resume pack.');
 const baseURL = validateBaseURL(input.baseURL);
 if (!Array.isArray(input.presets) || input.presets.length < 1 || input.presets.length > 20) fail('Use 1–20 named presets.');
 const names = new Set();
 const presets = input.presets.map((p,index) => {
  const label = `Preset ${index+1}`;
  exact(p,['name','conditions'],label);
  const name = literal(p.name,`${label} name`,80);
  if (name !== name.trim() || names.has(name.toLowerCase())) fail(`${label}: use a unique name without edge spaces (case-insensitive).`);
  names.add(name.toLowerCase());
  if (!Array.isArray(p.conditions) || p.conditions.length < 1 || p.conditions.length > 10) fail(`${label}: use 1–10 equality conditions.`);
  const fields = new Set();
  const conditions = p.conditions.map((c,i) => {
   exact(c,['field','type','value'],`${label} condition ${i+1}`);
   if (typeof c.field !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(c.field) || fields.has(c.field.toLowerCase())) fail(`${label} condition ${i+1}: enter an exact, unique internal field name (ASCII letters, digits, underscore; start with a letter or underscore). Names are not repaired.`);
   fields.add(c.field.toLowerCase());
   if (!['text','boolean'].includes(c.type)) fail(`${label}: only Text/single choice and Yes/No equality are supported.`);
   const value = literal(c.value,`${label} condition ${i+1} value`,1000);
   if (c.type === 'boolean' && !['0','1'].includes(value)) fail(`${label}: Yes/No must be 1 (Yes) or 0 (No).`);
   if (c.type === 'text' && value.includes(';#')) fail(`${label}: text cannot contain ;# (SharePoint multivalue delimiter).`);
   return {field:c.field,type:c.type,value};
  });
  return {name,conditions};
 });
 const pack = {schema:SCHEMA,version:VERSION,toolVersion:TOOL_VERSION,baseURL,presets};
 if (new TextEncoder().encode(JSON.stringify(pack)).length > MAX_BYTES) fail('Pack exceeds the 1 MiB UTF-8 limit.');
 return pack;
}
export function reviewPack(input) {
 const pack = validatePack(input);
 const results = pack.presets.map(p => {
  const url = new URL(pack.baseURL);
  url.searchParams.set('useFiltersInViewXml','1');
  p.conditions.forEach((c,i) => { url.searchParams.set(`FilterField${i+1}`,c.field); url.searchParams.set(`FilterValue${i+1}`,c.value); });
  const link = url.href;
  return {name:p.name,conditions:p.conditions,url:link.length <= 2000 ? link : null,error:link.length <= 2000 ? null : 'Link exceeds the tool’s 2000-character cap. Shorten values or remove conditions; no link was produced. This is not a SharePoint platform limit guarantee.'};
 });
 return {pack,results};
}

export const HANDOFF_NOTE = 'Literal equality only; conditions are AND and can combine with saved-view filters. Not access control or a permission grant. SharePoint access is required on opening. No list, schema, field existence or results are verified. Test each link in its target view before distributing. Links disclose filter data to recipients, browser history and SharePoint. The 2000-character tool cap is not a platform limit guarantee.';
export function importJSON(text) {
 if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) fail('JSON must be at most 1 MiB UTF-8.');
 let input; try { input = JSON.parse(text); } catch { fail('Invalid JSON. Choose an unmodified JSON resume pack from this tool.'); }
 return validatePack(input);
}
export function exportJSON(input) { return JSON.stringify(validatePack(input),null,2) + '\n'; }
export function exportTXT(input) {
 const {pack,results} = reviewPack(input);
 return [`SharePoint Filter Link Pack`, `schema: ${SCHEMA}`, `version: ${VERSION}`, `toolVersion: ${TOOL_VERSION}`, `Base view: ${pack.baseURL}`, HANDOFF_NOTE, ...results.flatMap(r => ['',r.name,...r.conditions.map(c=>`${c.field} [${c.type}] equals ${c.value}`),r.url || `BLOCKED: ${r.error}`])].join('\n') + '\n';
}
function csvCell(value) {
 let text = String(value);
 if (/^[\s]*[=+@\-]/u.test(text)) text = "'" + text;
 return '"' + text.replaceAll('"','""') + '"';
}
export function exportCSV(input) {
 const {pack,results} = reviewPack(input);
 const rows = [['recordType','preset','field','type','value','url','note'],['metadata','','','schema',SCHEMA,'',''],['metadata','','','version',VERSION,'',''],['metadata','','','toolVersion',TOOL_VERSION,'',''],['metadata','','','baseURL',pack.baseURL,'',''],['notice','','','','','',HANDOFF_NOTE]];
 for (const r of results) {
  rows.push(['preset',r.name,'','','',r.url || '',r.error || 'AND equality; verify in target view']);
  for (const c of r.conditions) rows.push(['condition',r.name,c.field,c.type,c.value,'','']);
 }
 return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
