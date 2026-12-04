// Dependency-free browser/Node financial core. Public values are JSON-safe.
const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const monthDays = (y,m) => [31,leap(y)?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
export function civilDate(value, optional = false) {
  if (optional && (value === '' || value == null)) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Civil date YYYY-MM-DD required');
  const [y,m,d] = value.split('-').map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > monthDays(y,m)) fail('Invalid civil date');
  return value;
}
export function addMonths(date, months) {
  civilDate(date);
  if (!Number.isInteger(months) || Math.abs(months)>120000) fail('Invalid month offset');
  const [y,m,d] = date.split('-').map(Number), idx = y*12+m-1+months;
  const yy = Math.floor(idx/12), mm = ((idx%12)+12)%12+1;
  return civilDate(`${String(yy).padStart(4,'0')}-${String(mm).padStart(2,'0')}-${String(Math.min(d,monthDays(yy,mm))).padStart(2,'0')}`);
}
function safe(value, depth = 0) {
  if (depth > 16) fail('Object nesting limit');
  if (value && typeof value === 'object') {
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) fail('Unsafe object prototype');
    for (const key of Object.keys(value)) {
      if (['__proto__','prototype','constructor'].includes(key)) fail('Unsafe key');
      safe(value[key],depth+1);
    }
  }
}
function text(value, required = false) {
  if (value == null || value === '') return required ? fail('Required text') : '';
  if (typeof value !== 'string' || value.length > LIMITS.text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail('Invalid text or text limit');
  if (required && !value.trim()) fail('Required text');
  return value;
}
export const LINE_FIELDS = Object.freeze(['id','invoiceRef','lineRef','product','sku','currency','net','tax','gross','invoiceDate','serviceStart','serviceEnd','supplier','department','costCentre']);
export function normalizeLine(input) {
  safe(input);
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invoice object required');
  const result = {};
  for (const key of ['id','product','currency']) result[key] = text(input[key],true);
  precision(result.currency);
  for (const key of ['invoiceRef','lineRef','sku','supplier','department','costCentre']) result[key] = text(input[key]);
  for (const key of ['net','tax','gross']) result[key] = formatMoney(moneyToMinor(input[key],result.currency),result.currency);
  if (['net','tax','gross'].every(key => result[key] !== null) && BigInt(moneyToMinor(result.net,result.currency))+BigInt(moneyToMinor(result.tax,result.currency)) !== BigInt(moneyToMinor(result.gross,result.currency))) fail('Contradictory net + tax != gross');
  result.invoiceDate = civilDate(input.invoiceDate);
  result.serviceStart = civilDate(input.serviceStart,true);
  result.serviceEnd = civilDate(input.serviceEnd,true);
  if (result.serviceStart && result.serviceEnd && result.serviceStart > result.serviceEnd) fail('Service dates reversed');
  return result;
}
export function validateLines(inputs, existing = []) {
  if (!Array.isArray(inputs) || inputs.length + existing.length > LIMITS.rows) fail('Invoice row limit');
  const ids = new Set(), keys = new Set(), lines = [], errors = [];
  const check = (value, row) => {
    try {
      const n = normalizeLine(value);
      const key = n.invoiceRef && n.lineRef ? JSON.stringify([n.supplier,n.invoiceRef,n.lineRef]) : null;
      if (ids.has(n.id) || (key && keys.has(key))) fail('Duplicate ID or supplier/invoice/line key; edit before import');
      ids.add(n.id); if(key) keys.add(key);
      return n;
    } catch(e) { errors.push({row,message:e.message}); return null; }
  };
  existing.forEach((v,i) => check(v,-i-1));
  inputs.forEach((v,i) => { const n = check(v,i+1); if(n) lines.push(n); });
  return {ok:errors.length===0, lines:errors.length ? [] : lines, errors};
}
function normalizedLines(lines) {
  const result = validateLines(lines);
  if (!result.ok) fail(result.errors.map(e=>`Row ${e.row}: ${e.message}`).join('; '));
  return result.lines;
}
function basisField(basis = 'gross') {
  return ['net','tax','gross'].includes(basis) ? basis : fail('Invalid money basis');
}
export function filterLines(lines, filters = {}) {
  safe(filters);
  if(!filters || typeof filters!=='object' || Array.isArray(filters))fail('Filter object required');
  if(filters.month!==undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month))fail('Invalid month');
  if(filters.descending!==undefined && typeof filters.descending!=='boolean')fail('Boolean sort direction required');
  if(filters.currency) precision(filters.currency);
  const from = civilDate(filters.from,true), to = civilDate(filters.to,true);
  if(from && to && from>to) fail('Date range reversed');
  const q = text(filters.query).toLowerCase();
  let rows = normalizedLines(lines).filter(n => (!filters.currency || n.currency===filters.currency) && (!from || n.invoiceDate>=from) && (!to || n.invoiceDate<=to) && (!filters.month || n.invoiceDate.slice(0,7)===filters.month) && ['product','supplier','department','costCentre'].every(k=>filters[k]===undefined || n[k]===filters[k]) && (!q || LINE_FIELDS.some(k=>String(n[k]??'').toLowerCase().includes(q))));
  if(filters.sort) {
    if(!LINE_FIELDS.includes(filters.sort)) fail('Invalid sort field');
    const key=filters.sort, dir=filters.descending ? -1:1;
    if(['net','tax','gross'].includes(key) && !filters.currency) fail('Select currency before money sort');
    rows.sort((a,b)=> {
      if(a[key]===null || b[key]===null) return a[key]===b[key]?0:a[key]===null?1:-1;
      if(['net','tax','gross'].includes(key)) {const x=BigInt(moneyToMinor(a[key],a.currency)),y=BigInt(moneyToMinor(b[key],b.currency));return (x<y?-1:x>y?1:0)*dir;}
      return a[key].localeCompare(b[key])*dir;
    });
  }
  return rows;
}
function summary(rows,currency,basis) {
  const output={currency,basis,rowCount:rows.length,empty:rows.length===0};
  for(const key of ['net','tax','gross']) {
    let total=0n,known=0;
    for(const row of rows) if(row[key]!==null){total+=BigInt(moneyToMinor(row[key],currency));known++;}
    output[key]={minor:known?String(total):null,amount:known?formatMoney(String(total),currency):null,known,unknown:rows.length-known,complete:rows.length>0 && known===rows.length};
  }
  output.pricedRows=output[basis].known;
  output.coverage=rows.length?`${output.pricedRows}/${rows.length}`:null;
  output.partialSource=true;
  return output;
}
export function summarizeSpend(lines, options = {}) {
  precision(options.currency); const basis=basisField(options.basis);
  return summary(filterLines(lines,options),options.currency,basis);
}
export function groupSpend(lines, dimension, options = {}) {
  if(!['month','product','department','costCentre','supplier'].includes(dimension)) fail('Invalid grouping');
  precision(options.currency); const basis=basisField(options.basis), groups=new Map();
  for(const line of filterLines(lines,options)) {
    const key=dimension==='month'?line.invoiceDate.slice(0,7):line[dimension];
    if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(line);
  }
  const result=[...groups].map(([key,rows])=>({key,label:key || 'Unallocated',lineIds:rows.map(r=>r.id),...summary(rows,options.currency,basis)}));
  return result.sort((a,b)=>{
    if(dimension==='month')return a.key.localeCompare(b.key);
    const x=a[basis].minor,y=b[basis].minor;
    return x===null?(y===null?a.key.localeCompare(b.key):1):y===null?-1:BigInt(x)>BigInt(y)?-1:BigInt(x)<BigInt(y)?1:a.key.localeCompare(b.key);
  });
}
function byteLimit(raw) {
  if(typeof raw!=='string' || new TextEncoder().encode(raw).length>LIMITS.bytes) fail('Input byte limit exceeded');
}
export function parseCSV(raw, delimiter = ',') {
  byteLimit(raw);
  if(![',',';'].includes(delimiter)) fail('Choose comma or semicolon delimiter');
  const source=raw.replace(/^\ufeff/,''), records=[];
  let row=[], field='', quoted=false, closed=false;
  const cell=()=>{row.push(field);field='';closed=false;};
  const record=()=>{cell();if(row.some(v=>v!==''))records.push(row);row=[];if(records.length>LIMITS.rows+1)fail('CSV row limit');};
  for(let i=0;i<source.length;i++) {
    const ch=source[i];
    if(quoted) {
      if(ch==='"') {if(source[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
      else field+=ch;
    } else if(ch===delimiter) cell();
    else if(ch==='\r' || ch==='\n') {record();if(ch==='\r' && source[i+1]==='\n')i++;}
    else if(ch==='"') {if(field!=='' || closed)fail('Unexpected CSV quote');quoted=true;}
    else {if(closed)fail('Unexpected character after CSV quote');field+=ch;}
    if(field.length>LIMITS.text)fail('CSV cell text limit');
  }
  if(quoted)fail('Unterminated CSV quote');
  if(field!=='' || row.length || closed) record();
  if(!records.length)fail('CSV header required');
  const headers=records.shift();
  if(new Set(headers).size!==headers.length || headers.some(h=>!h || ['__proto__','prototype','constructor'].includes(h)))fail('Unsafe, empty or duplicate CSV header');
  const rows=records;
  rows.forEach((r,i)=>{if(r.length!==headers.length)fail(`Row ${i+2}: CSV column count mismatch`);});
  return {headers,rows,delimiter};
}
export function importInvoiceCSV(raw, {delimiter=',',mapping,existing=[]} = {}) {
  try {
    const parsed=parseCSV(raw,delimiter);
    if(mapping!==undefined)safe(mapping);
    const map=mapping===undefined?Object.fromEntries(LINE_FIELDS.filter(k=>parsed.headers.includes(k)).map(k=>[k,k])):mapping;
    const used=new Set();
    for(const [key,header] of Object.entries(map)) {
      if(!LINE_FIELDS.includes(key))fail('Unsupported mapped field');
      if(header===null || header==='')continue;
      if(typeof header!=='string' || !parsed.headers.includes(header) || used.has(header))fail('Missing or multiply mapped column');
      used.add(header);
    }
    const records=parsed.rows.map(row=>Object.fromEntries(Object.entries(map).filter(([,h])=>h!=='' && h!==null).map(([k,h])=>[k,row[parsed.headers.indexOf(h)]])));
    const checked=validateLines(records,existing);
    return {...parsed,...checked,errors:checked.errors.map(e=>({...e,row:e.row>0?e.row+1:e.row})),raw};
  } catch(e) {return {ok:false,lines:[],errors:[{row:null,message:e.message}],raw,headers:[],rows:[],delimiter};}
}
export function toCSV(headers, rows) {
  safe(rows);
  const escape=value=>{
    let s=value===null || value===undefined?'':String(value);
    if(/^[\s\uFEFF]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  return [headers.map(escape).join(','),...rows.map(r=>headers.map(h=>escape(r[h])).join(','))].join('\r\n')+'\r\n';
}
export function invoiceTemplate() { return toCSV(LINE_FIELDS,[]); }
export function exportSpendCSV(lines, filters = {}) { return toCSV(LINE_FIELDS,filterLines(lines,filters)); }
export function allocateLine(input, request) {
  const line=normalizeLine(input); safe(request);
  const basis=basisField(request.basis), mode=request.mode;
  if(request.lineId!==undefined && request.lineId!==line.id)fail('Allocation line ID mismatch');
  if(request.currency!==undefined && request.currency!==line.currency)fail('Allocation currency mismatch');
  if(!['amount','percentage','weight'].includes(mode))fail('Invalid allocation mode');
  if(!Array.isArray(request.shares) || request.shares.length>1000)fail('Allocation shares limit');
  const source=moneyToMinor(line[basis],line.currency);
  if(source===null)fail('Unknown allocation source amount');
  const n=BigInt(source),sign=n<0n?-1n:1n,absolute=n*sign,ids=new Set();
  const shares=request.shares.map(s=>{
    const id=text(s.id,true);if(ids.has(id))fail('Duplicate allocation share ID');ids.add(id);
    const value=mode==='amount'?scaled(s.value,precision(line.currency),false):scaled(s.value,4,false);
    if(mode==='amount' ? value*sign<0n : value<0n)fail('Opposite sign or negative allocation weight');
    return {id,label:text(s.label),value:s.value,units:value};
  });
  const total=shares.reduce((a,s)=>a+s.units,0n);
  let amounts;
  if(mode==='amount') {
    if(total*sign>absolute)fail('Over-allocation');
    amounts=shares.map(s=>s.units);
  } else {
    const divisor=mode==='percentage'?1000000n:total;
    if(mode==='weight' && total===0n)fail('Positive total weight required');
    if(mode==='percentage' && total>divisor)fail('Percentage over-allocation');
    const numerators=shares.map(s=>absolute*s.units), result=numerators.map(x=>x/divisor);
    const target=absolute*total/divisor;
    let remainder=target-result.reduce((a,v)=>a+v,0n);
    const order=numerators.map((v,i)=>({i,remainder:v%divisor})).sort((a,b)=>a.remainder>b.remainder?-1:a.remainder<b.remainder?1:a.i-b.i);
    for(const entry of order) {if(remainder===0n)break;result[entry.i]++;remainder--;}
    amounts=result.map(a=>a*sign);
  }
  const residual=n-amounts.reduce((a,v)=>a+v,0n);
  return {lineId:line.id,currency:line.currency,basis,mode,source:line[basis],sourceMinor:source,shares:shares.map((s,i)=>({id:s.id,label:s.label,value:s.value,minor:String(amounts[i]),amount:formatMoney(String(amounts[i]),line.currency)})),residualMinor:String(residual),residual:formatMoney(String(residual),line.currency)};
}
export function exportAllocationCSV(lines, allocations, filters = {}) {
  const rows=[],basis=basisField(filters.basis);
  for(const line of filterLines(lines,filters)) {
    const requests=allocations.filter(a=>a.lineId===line.id && (a.basis||'gross')===basis);
    if(requests.length>1)fail('Duplicate allocation request');
    if(line[basis]===null){rows.push({lineId:line.id,currency:line.currency,basis,label:'Unallocated',amount:null,status:'Unknown source'});continue;}
    const r=allocateLine(line,requests[0] || {basis,mode:'amount',shares:[]});
    for(const share of r.shares)rows.push({lineId:line.id,currency:line.currency,basis,id:share.id,label:share.label,amount:share.amount,status:'Allocated'});
    rows.push({lineId:line.id,currency:line.currency,basis,label:'Unallocated',amount:r.residual,status:'Residual'});
  }
  return toCSV(['lineId','currency','basis','id','label','amount','status'],rows);
}
function choice(value, values, fallback) { const v=value===undefined?fallback:value;return values.includes(v)?v:fail(`Expected ${values.join(' / ')}`); }
function normalizePlan(input, currency, taxBasis) {
  safe(input); if(!input || typeof input!=='object')fail('Plan required');
  if(input.currency!==undefined && input.currency!==currency)fail('Plan currency mismatch');
  if(input.taxBasis!==undefined && input.taxBasis!==taxBasis)fail('Plan tax basis mismatch');
  const quantity=scaled(input.quantity,4,false),rate=scaled(input.unitPrice,6);
  if(quantity<0n || (rate!==null && rate<0n))fail('Negative quantity or rate');
  return {product:text(input.product,true),sku:text(input.sku),quantity:input.quantity,unitPrice:rate===null?null:input.unitPrice,currency,taxBasis,pricePeriod:choice(input.pricePeriod,['month','year']),billingFrequency:choice(input.billingFrequency,['monthly','annual','unknown'],'unknown'),commitment:choice(input.commitment,['monthly','annual','other','unknown'],'unknown')};
}
export function normalizeContract(input) {
  safe(input);precision(input.currency);
  const taxBasis=choice(input.taxBasis,['net','gross']);
  const plan=normalizePlan(input,input.currency,taxBasis);
  return {id:text(input.id,true),...plan,renewalDate:civilDate(input.renewalDate,true),deadline:civilDate(input.deadline,true),supplier:text(input.supplier),department:text(input.department),costCentre:text(input.costCentre)};
}
function estimatePlan(plan) {
  if(plan.unitPrice===null)return {currency:plan.currency,taxBasis:plan.taxBasis,monthly:null,annual:null,periodAmount:null,available:false,estimated:true};
  const product=scaled(plan.quantity,4,false)*scaled(plan.unitPrice,6,false)*10n**BigInt(precision(plan.currency));
  const scale=10000000000n;
  const monthly=roundDivide(String(product),String(scale*(plan.pricePeriod==='year'?12n:1n)));
  const annual=roundDivide(String(product*(plan.pricePeriod==='month'?12n:1n)),String(scale));
  return {currency:plan.currency,taxBasis:plan.taxBasis,monthly:formatMoney(monthly,plan.currency),annual:formatMoney(annual,plan.currency),periodAmount:formatMoney(roundDivide(String(product),String(scale)),plan.currency),available:true,estimated:true};
}
export function estimateContract(input) { return estimatePlan(normalizeContract(input)); }
function uniqueRecords(records, normalize) {
  if(!Array.isArray(records) || records.length>LIMITS.rows)fail('Record row limit');
  const ids=new Set();return records.map(record=>{const n=normalize(record);if(ids.has(n.id))fail('Duplicate record ID');ids.add(n.id);return n;});
}
export function filterRenewals(contracts, filters = {}) {
  safe(filters);if(filters.currency)precision(filters.currency);
  const from=civilDate(filters.from,true),to=civilDate(filters.to,true);
  if(from && to && from>to)fail('Date range reversed');
  const field=choice(filters.dateField,['renewalDate','deadline'],'renewalDate'),q=text(filters.query).toLowerCase();
  const all=uniqueRecords(contracts,normalizeContract).filter(c=>(!filters.currency || c.currency===filters.currency) && ['product','supplier','department','costCentre'].every(k=>filters[k]===undefined || c[k]===filters[k]) && (!q || [c.product,c.sku,c.supplier,c.id].some(v=>v.toLowerCase().includes(q))));
  return {dateField:field,from,to,upcoming:all.filter(c=>c[field] && (!from || c[field]>=from) && (!to || c[field]<=to)).sort((a,b)=>a[field].localeCompare(b[field]) || a.id.localeCompare(b.id)),unknown:all.filter(c=>!c[field])};
}
function renewalExport(contracts,filters) {
  const r=filterRenewals(contracts,filters),decorate=c=>({...c,...estimatePlan(c)});
  return {...r,upcoming:r.upcoming.map(decorate),unknown:r.unknown.map(decorate)};
}
export function exportRenewalsCSV(contracts, filters = {}) {
  const r=renewalExport(contracts,filters);
  return toCSV(['id','product','sku','currency','taxBasis','quantity','unitPrice','pricePeriod','billingFrequency','commitment','renewalDate','deadline','monthly','annual','estimated'],[...r.upcoming,...r.unknown]);
}
export function exportRenewalsJSON(contracts, filters = {}) { return JSON.stringify(renewalExport(contracts,filters),null,2); }
function normalizeScenario(input) {
  safe(input); precision(input.currency);const taxBasis=choice(input.taxBasis,['net','gross']);
  return {id:text(input.id,true),name:text(input.name,true),currency:input.currency,taxBasis,current:normalizePlan(input.current,input.currency,taxBasis),proposed:normalizePlan(input.proposed,input.currency,taxBasis)};
}
export function compareScenario(input) {
  const scenario=normalizeScenario(input),current=estimatePlan(scenario.current),proposed=estimatePlan(scenario.proposed);
  const delta=field=>current[field]===null || proposed[field]===null?null:formatMoney(String(BigInt(proposed[field].replace('.',''))-BigInt(current[field].replace('.',''))),scenario.currency);
  return {scenario,current,proposed,currency:scenario.currency,taxBasis:scenario.taxBasis,monthlyDelta:delta('monthly'),annualDelta:delta('annual'),estimated:true};
}
export function exportScenariosCSV(scenarios) {
  const rows=uniqueRecords(scenarios,normalizeScenario).map(s=>{const r=compareScenario(s);return {id:s.id,name:s.name,currency:s.currency,taxBasis:s.taxBasis,currentMonthly:r.current.monthly,proposedMonthly:r.proposed.monthly,currentAnnual:r.current.annual,proposedAnnual:r.proposed.annual,monthlyDelta:r.monthlyDelta,annualDelta:r.annualDelta,status:'Estimated; supplied prices only'};});
  return toCSV(['id','name','currency','taxBasis','currentMonthly','proposedMonthly','currentAnnual','proposedAnnual','monthlyDelta','annualDelta','status'],rows);
}
export function exportScenariosJSON(scenarios) { return JSON.stringify(uniqueRecords(scenarios,normalizeScenario).map(compareScenario),null,2); }
export const MAP_SOURCE = Object.freeze({verifiedDate:'2026-12-04',skuReference:'https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference',catalogue:'https://m365maps.com/downloads.htm',notice:'Feature review only; not purchased rights, prices or endorsement.'});
export const MAP_CATALOGUE = Object.freeze([
  {id:'m365-e3',label:'Microsoft 365 E3',sku:'SPE_E3',guid:'05e9a617-0261-4cee-bb44-138d3ef5d965',url:'https://m365maps.com/files/Microsoft-365-E3.htm'},
  {id:'m365-e5',label:'Microsoft 365 E5',sku:'SPE_E5',guid:'06ebc4ee-1bb5-47dd-8120-11324bc54e06',url:'https://m365maps.com/files/Microsoft-365-E5.htm'},
  {id:'business-premium',label:'Microsoft 365 Business Premium',sku:'SPB',guid:'cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46',url:'https://m365maps.com/files/Microsoft-365-Business-Premium.htm'}
].map(Object.freeze));
export function matchLicence(input, manualMapId) {
  safe(input);
  if(manualMapId!==undefined) {
    const selected=MAP_CATALOGUE.find(m=>m.id===manualMapId);
    if(!selected)fail('Unsupported manual map selection');
    return {...selected,matched:true,manual:true,reason:'Human-selected feature map; not an inferred entitlement',source:MAP_SOURCE};
  }
  const tokens=typeof input==='string'?[input]:input && typeof input==='object'?[input.product,input.sku].filter(v=>v!==undefined && v!==null && v!==''):[];
  const candidates=tokens.map(token=>MAP_CATALOGUE.find(m=>[m.label,m.sku,m.guid].includes(token)));
  if(tokens.length && candidates.every(Boolean) && candidates.every(m=>m.id===candidates[0].id))return {...candidates[0],matched:true,manual:false,reason:'Exact allowlisted alias',source:MAP_SOURCE};
  return {id:null,label:'Look up exact licence variant in map index',url:MAP_SOURCE.catalogue,matched:false,manual:false,reason:'Unknown, variant or conflicting aliases; no equivalence inferred',source:MAP_SOURCE};
}
export function createWorkspace({example=false} = {}) {
  return normalizeWorkspace({schemaVersion:SCHEMA_VERSION,toolVersion:TOOL_VERSION,example,lines:[],contracts:[],allocations:[],scenarios:[],filters:{currency:null,basis:'gross',from:null,to:null,query:''}});
}
export function normalizeWorkspace(input) {
  safe(input);
  if(!input || input.schemaVersion!==SCHEMA_VERSION || input.toolVersion!==TOOL_VERSION)fail('Unsupported schema/tool version');
  if(typeof input.example!=='boolean')fail('Explicit example boolean required');
  const lines=normalizedLines(input.lines),contracts=uniqueRecords(input.contracts,normalizeContract),scenarios=uniqueRecords(input.scenarios,normalizeScenario);
  if(!Array.isArray(input.allocations) || input.allocations.length>LIMITS.rows)fail('Allocation row limit');
  const lineById=new Map(lines.map(l=>[l.id,l])),seen=new Set();
  const allocations=input.allocations.map(request=>{
    const line=lineById.get(request.lineId);if(!line)fail('Allocation references missing line');
    const r=allocateLine(line,request),key=JSON.stringify([r.lineId,r.basis]);
    if(seen.has(key))fail('Duplicate line/basis allocation');seen.add(key);
    return {lineId:r.lineId,currency:r.currency,basis:r.basis,mode:r.mode,shares:r.shares.map(s=>({id:s.id,label:s.label,value:s.value}))};
  });
  const f=input.filters === undefined ? {} : input.filters;
  if(!f || typeof f!=='object' || Array.isArray(f))fail('Filter object required');
  if(f.currency!==null && f.currency!==undefined)precision(f.currency);
  const filters={currency:f.currency??null,basis:basisField(f.basis),from:civilDate(f.from,true),to:civilDate(f.to,true),query:text(f.query)};
  if(filters.from && filters.to && filters.from>filters.to)fail('Date range reversed');
  for(const k of ['product','supplier','department','costCentre','month','sort'])if(f[k]!==undefined)filters[k]=text(f[k]);
  if(filters.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month))fail('Invalid month');
  if(filters.sort && !LINE_FIELDS.includes(filters.sort))fail('Invalid sort field');
  if(f.descending!==undefined){if(typeof f.descending!=='boolean')fail('Boolean sort direction required');filters.descending=f.descending;}
  return {schemaVersion:SCHEMA_VERSION,toolVersion:TOOL_VERSION,example:input.example,lines,contracts,allocations,scenarios,filters};
}
export function exportWorkspace(workspace) {
  const raw=JSON.stringify(normalizeWorkspace(workspace),null,2);byteLimit(raw);return raw;
}
export function importWorkspace(raw) { byteLimit(raw);return normalizeWorkspace(JSON.parse(raw)); }
export function recomputeWorkspace(input) {
  const workspace=normalizeWorkspace(input),byId=new Map(workspace.lines.map(l=>[l.id,l]));
  const currencies=[...new Set(workspace.lines.map(l=>l.currency))].sort();
  return {workspace,spend:currencies.map(currency=>summarizeSpend(workspace.lines,{currency,basis:workspace.filters.basis})),contracts:workspace.contracts.map(contract=>({contract,estimate:estimatePlan(contract)})),allocations:workspace.allocations.map(a=>allocateLine(byId.get(a.lineId),a)),scenarios:workspace.scenarios.map(compareScenario)};
}
export function exampleWorkspace() {
  const w=createWorkspace({example:true});
  w.filters.currency='AUD';
  w.lines=[{id:'example-line-1',invoiceRef:'EXAMPLE-001',lineRef:'1',product:'Microsoft 365 E3',sku:'SPE_E3',currency:'AUD',net:'100.01',tax:'10.00',gross:'110.01',invoiceDate:'2026-11-30',supplier:'Example supplier',department:'Operations'},{id:'example-credit-1',invoiceRef:'EXAMPLE-CREDIT-001',lineRef:'1',product:'Microsoft 365 E3',sku:'SPE_E3',currency:'AUD',net:'-10.01',tax:'-1.00',gross:'-11.01',invoiceDate:'2026-12-01',supplier:'Example supplier',department:'Operations'},{id:'example-unpriced-1',invoiceRef:'EXAMPLE-002',lineRef:'1',product:'Unspecified add-on',currency:'AUD',net:null,tax:null,gross:null,invoiceDate:'2026-12-01'}];
  w.contracts=[{id:'example-contract-1',product:'Microsoft 365 E3',sku:'SPE_E3',currency:'AUD',quantity:'5',unitPrice:'20',taxBasis:'net',pricePeriod:'month',billingFrequency:'monthly',commitment:'annual',renewalDate:'2027-01-31',deadline:'2027-01-01'}];
  w.allocations=[{lineId:'example-line-1',basis:'gross',mode:'weight',shares:[{id:'operations',label:'Operations',value:'2'},{id:'finance',label:'Finance',value:'1'}]}];
  const plan={product:'Microsoft 365 E3',sku:'SPE_E3',quantity:'5',unitPrice:'20',pricePeriod:'month',billingFrequency:'monthly',commitment:'annual'};
  w.scenarios=[{id:'example-scenario-1',name:'Example supplied rates',currency:'AUD',taxBasis:'net',current:{...plan},proposed:{...plan,quantity:'4'}}];
  return normalizeWorkspace(w);
}
export const TOOL_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;
export const CURRENCIES = Object.freeze({AUD:2, USD:2, EUR:2, GBP:2, CAD:2, NZD:2, JPY:0, KWD:3});
export const LIMITS = Object.freeze({bytes:2000000, rows:10000, text:2000, wholeDigits:15, rateDecimals:6, quantityDecimals:4});
const fail = message => { throw new Error(message); };
const precision = currency => Object.hasOwn(CURRENCIES,currency) ? CURRENCIES[currency] : fail('Unsupported currency');
function scaled(value, digits, optional = true) {
  if (value === null || value === undefined || value === '') return optional ? null : fail('Required decimal');
  if (typeof value !== 'string' || value.length > 24 || !/^-?\d+(?:\.\d+)?$/.test(value)) fail('Strict decimal required');
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  if (whole.length > LIMITS.wholeDigits) fail('Decimal limit exceeded');
  if (fraction.length > digits) fail('Decimal precision exceeded');
  return (BigInt(whole) * 10n ** BigInt(digits) + BigInt((fraction + '0'.repeat(digits)).slice(0,digits) || '0')) * (value.startsWith('-') ? -1n : 1n);
}
export function moneyToMinor(value, currency) {
  const n = scaled(value,precision(currency));
  return n === null ? null : n.toString();
}
export function formatMoney(minor, currency) {
  const d = precision(currency);
  if (minor === null || minor === undefined) return null;
  if (typeof minor !== 'string' || !/^-?\d+$/.test(minor)) fail('Integer minor units required');
  const n = BigInt(minor), s = (n < 0n ? -n : n).toString().padStart(d+1,'0');
  return (n < 0n ? '-' : '') + (d ? s.slice(0,-d)+'.'+s.slice(-d) : s);
}
export function roundDivide(numerator, denominator) {
  const n = BigInt(numerator), d = BigInt(denominator);
  if (d <= 0n) fail('Positive divisor required');
  const a = n < 0n ? -n : n;
  return ((a / d + (a % d * 2n >= d ? 1n : 0n)) * (n < 0n ? -1n : 1n)).toString();
}
