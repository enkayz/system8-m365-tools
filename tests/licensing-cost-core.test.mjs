import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as c from '../public/tools/licensing-cost/core.mjs';

const line = (extra = {}) => ({id:'l1', invoiceRef:'INV-1', lineRef:'1', product:'Microsoft 365 E3', sku:'SPE_E3', currency:'AUD', invoiceDate:'2026-01-31', net:'10.01', tax:'1.00', gross:'11.01', ...extra});

test('civil dates and invoice validation preserve unknowns, reject contradictions and duplicates', () => {
  assert.equal(c.civilDate('2024-02-29'),'2024-02-29');
  for (const d of ['2023-02-29','2024-04-31','2026-1-01','2026-01-01T00:00Z','0000-01-01']) assert.throws(() => c.civilDate(d));
  assert.equal(c.addMonths('2024-01-31',1),'2024-02-29');
  assert.equal(c.addMonths('2024-02-29',12),'2025-02-28');
  assert.equal(c.addMonths('2026-01-31',-1),'2025-12-31');
  const n = c.normalizeLine(line());
  assert.equal(n.net,'10.01');
  assert.equal(n.serviceStart,null);
  assert.equal(c.normalizeLine(line({net:'',tax:null,gross:'0'})).net,null);
  assert.equal(c.normalizeLine(line({net:'-10.01',tax:'-1.00',gross:'-11.01'})).gross,'-11.01');
  for (const x of [{gross:'1'},{invoiceDate:''},{serviceStart:'2026-02-02',serviceEnd:'2026-02-01'}, {id:''}]) assert.throws(() => c.normalizeLine(line(x)));
  assert.equal(c.validateLines([line(),line({id:'l2',invoiceRef:'INV-2'})]).ok,true);
  assert.equal(c.validateLines([line(),line({id:'l2'})]).ok,false);
  assert.equal(c.validateLines([line(),line({invoiceRef:'INV-2'})]).ok,false);
  assert.equal(c.validateLines([line({gross:'bad'})]).errors[0].row,1);
  assert.throws(() => c.normalizeLine(JSON.parse('{"__proto__":{},"id":"x"}')), /Unsafe/);
});

test('spend filters real rows, groups invoice months and never mixes currencies or unknown with zero', () => {
  const lines = [line(),line({id:'2',invoiceRef:'2',net:'-2',tax:'0',gross:'-2',department:'Sales',invoiceDate:'2026-02-01'}),line({id:'3',invoiceRef:'3',net:null,tax:null,gross:null}),line({id:'4',invoiceRef:'4',currency:'JPY',net:'100',tax:'0',gross:'100'})];
  const s = c.summarizeSpend(lines,{currency:'AUD',basis:'net'});
  assert.equal(s.net.amount,'8.01'); assert.equal(s.net.unknown,1); assert.equal(s.net.complete,false);
  assert.equal(s.pricedRows,2); assert.equal(s.rowCount,3); assert.equal(s.empty,false);
  assert.equal(c.summarizeSpend([],{currency:'AUD'}).gross.amount,null);
  assert.equal(c.summarizeSpend([line({net:'0',tax:'0',gross:'0'})],{currency:'AUD'}).gross.amount,'0.00');
  assert.throws(() => c.summarizeSpend(lines,{}),/currency/);
  assert.equal(c.filterLines(lines,{currency:'AUD',from:'2026-02-01',to:'2026-02-01',department:'Sales',query:'microsoft'}).length,1);
  assert.equal(c.filterLines(lines,{department:''}).length,3);
  assert.deepEqual(c.groupSpend(lines,'month',{currency:'AUD',basis:'net'}).map(g=>g.key),['2026-01','2026-02']);
  assert.equal(c.groupSpend(lines,'department',{currency:'AUD',basis:'net'})[0].label,'Unallocated');
  assert.throws(() => c.filterLines(lines,{from:'2026-03-01',to:'2026-01-01'}));
  let seed=72, total=0n; const random=[];
  for(let i=0;i<300;i++){seed=(seed*1664525+1013904223)>>>0;const n=BigInt(seed%200001-100000);total+=n;random.push(line({id:String(i),invoiceRef:String(i),net:c.formatMoney(String(n),'AUD'),tax:null,gross:null}));}
  assert.equal(c.summarizeSpend(random,{currency:'AUD'}).net.minor,String(total));
});

test('CSV parsing, explicit custom mapping, atomic import and formula-safe output', () => {
  const raw='\ufeffID;Plan;CCY;Date;Amount\r\nx;"Line, one\nsecond ""quoted""";AUD;2026-01-01;1.23\r\n';
  const parsed=c.parseCSV(raw,';'); assert.equal(parsed.rows[0][1],'Line, one\nsecond "quoted"');
  const mapping={id:'ID',product:'Plan',currency:'CCY',invoiceDate:'Date',net:'Amount'};
  const imported=c.importInvoiceCSV(raw,{delimiter:';',mapping});
  assert.equal(imported.ok,true); assert.equal(imported.lines[0].net,'1.23');assert.equal(imported.raw,raw);
  const bad=raw.replace('1.23','1,23'); const result=c.importInvoiceCSV(bad,{delimiter:';',mapping});
  assert.equal(result.ok,false);assert.equal(result.lines.length,0);assert.equal(result.errors[0].row,2);assert.equal(result.raw,bad);
  assert.equal(c.importInvoiceCSV(raw,{delimiter:';',mapping,existing:imported.lines}).ok,false);
  assert.equal(c.importInvoiceCSV(c.invoiceTemplate(),{}).ok,true);
  for(const invalid of ['a,a\n1,2','__proto__,a\nx,y','a,b\n"unterminated,x','a,b\n1,2,3','a,b\n"x"z,1']) assert.throws(()=>c.parseCSV(invalid,','));
  assert.throws(()=>c.parseCSV('x'.repeat(c.LIMITS.bytes+1),','),/limit/);
  assert.throws(()=>c.parseCSV('a\n'+'x\n'.repeat(c.LIMITS.rows+1),','),/limit/);
  assert.equal(c.importInvoiceCSV('ID,Plan\nx,y',{mapping:{id:'missing'}}).ok,false);
  const output=c.toCSV(['value'],[{value:'=SUM(A1)'},{value:' +cmd'},{value:'@test'},{value:'-1'},{value:'\t=foo'}]);
  const vals=c.parseCSV(output).rows.flat(); assert.ok(vals.every(v=>v.startsWith("'")));
  const xss=c.exportSpendCSV([line({product:'<img src=x onerror=alert(1)>'})],{currency:'AUD'});
  assert.ok(xss.includes('<img src=x onerror=alert(1)>'));
  assert.equal(c.importInvoiceCSV(c.exportSpendCSV([line()],{currency:'AUD'})).lines[0].gross,'11.01');
});

test('allocations conserve exact signed source with residual and deterministic remainders', () => {
  const request={basis:'net',mode:'weight',shares:[{id:'a',label:'A',value:'1'},{id:'b',label:'B',value:'1'},{id:'c',label:'C',value:'1'}]};
  const r=c.allocateLine(line(),request);assert.deepEqual(r.shares.map(s=>s.amount),['3.34','3.34','3.33']);assert.equal(r.residual,'0.00');
  const partial=c.allocateLine(line(),{basis:'net',mode:'percentage',shares:[{id:'a',value:'25'}]});assert.equal(partial.shares[0].amount,'2.50');assert.equal(partial.residual,'7.51');
  const credit=line({net:'-10.01',tax:null,gross:null});
  assert.equal(c.allocateLine(credit,{basis:'net',mode:'amount',shares:[{id:'a',value:'-2'}]}).residual,'-8.01');
  for(const req of [
    {basis:'net',mode:'amount',shares:[{id:'a',value:'-1'}]},
    {basis:'net',mode:'amount',shares:[{id:'a',value:'11'}]},
    {basis:'net',mode:'percentage',shares:[{id:'a',value:'100.01'}]},
    {basis:'net',mode:'weight',shares:[{id:'a',value:'0'}]},
    {basis:'net',mode:'weight',shares:[{id:'a',value:'-1'}]},
    {...request,shares:[{id:'a',value:'1'},{id:'a',value:'1'}]},
    {...request,currency:'USD'}, {...request,lineId:'wrong'}
  ]) assert.throws(()=>c.allocateLine(line(),req));
  assert.throws(()=>c.allocateLine(line({net:null,tax:null,gross:null}),request),/Unknown/);
  let seed=93;
  for(let i=0;i<250;i++) {
    seed=(seed*1664525+1013904223)>>>0; const n=BigInt(seed%2000001-1000000);
    const shares=Array.from({length:1+seed%9},(_,j)=>({id:String(j),value:String(1+(seed+j*31)%137)}));
    const result=c.allocateLine(line({net:c.formatMoney(String(n),'AUD'),tax:null,gross:null}),{basis:'net',mode:'weight',shares});
    assert.equal(result.shares.reduce((a,s)=>a+BigInt(s.minor),0n)+BigInt(result.residualMinor),n);
    assert.ok(result.shares.every(s=>n>=0n?BigInt(s.minor)>=0n:BigInt(s.minor)<=0n));
  }
  assert.ok(c.exportAllocationCSV([line()],[{lineId:'l1',...request}],{currency:'AUD',basis:'net'}).includes('Unallocated'));
});

const contract=(extra={})=>({id:'c1',product:'Microsoft 365 E3',sku:'SPE_E3',quantity:'3',unitPrice:'10.123456',currency:'AUD',taxBasis:'net',pricePeriod:'month',billingFrequency:'monthly',commitment:'annual',renewalDate:'2027-01-31',deadline:'2027-01-01',...extra});
const scenario=(extra={})=>({id:'s1',name:'Supplied quote comparison',currency:'AUD',taxBasis:'net',current:contract({unitPrice:'120',pricePeriod:'year',billingFrequency:'annual',quantity:'1'}),proposed:contract({unitPrice:'9',quantity:'1'}),...extra});

test('renewals keep supplied dates, horizon inclusivity, unknowns and estimates separate',()=>{
  const n=c.normalizeContract(contract());assert.equal(n.commitment,'annual');assert.equal(n.billingFrequency,'monthly');
  assert.equal(c.estimateContract(n).monthly,'30.37');assert.equal(c.estimateContract(n).annual,'364.44');
  assert.equal(c.estimateContract(contract({quantity:'0.5',unitPrice:'0.01'})).monthly,'0.01');
  assert.equal(c.estimateContract(contract({unitPrice:null})).annual,null);
  assert.equal(c.estimateContract(contract({pricePeriod:'year',unitPrice:'1',quantity:'1'})).monthly,'0.08');
  assert.equal(c.estimateContract(contract({pricePeriod:'year',unitPrice:'1',quantity:'1'})).annual,'1.00');
  const contracts=[contract(),contract({id:'c2',renewalDate:null,deadline:null}),contract({id:'c3',renewalDate:'2027-02-01',deadline:'2027-02-01'})];
  const r=c.filterRenewals(contracts,{currency:'AUD',from:'2027-01-01',to:'2027-01-31'});
  assert.deepEqual(r.upcoming.map(c=>c.id),['c1']);assert.equal(r.unknown.length,1);
  assert.equal(c.filterRenewals(contracts,{currency:'USD'}).upcoming.length,0);
  assert.equal(c.filterRenewals(contracts,{dateField:'deadline',from:'2027-01-01',to:'2027-01-01'}).upcoming.length,1);
  assert.ok(c.exportRenewalsCSV(contracts,{currency:'AUD'}).includes('364.44'));
  assert.equal(JSON.parse(c.exportRenewalsJSON(contracts,{})).unknown[0].id,'c2');
  for(const extra of [{quantity:'-1'},{quantity:'1.00001'},{unitPrice:'-1'},{unitPrice:'1e2'},{pricePeriod:'quarter'},{renewalDate:'2027-02-29'},{taxBasis:'unknown'}])assert.throws(()=>c.normalizeContract(contract(extra)));
});

test('scenarios normalize annual prices once and compare only supplied compatible bases',()=>{
  const s=c.compareScenario(scenario());
  assert.equal(s.current.monthly,'10.00');assert.equal(s.current.annual,'120.00');
  assert.equal(s.proposed.monthly,'9.00');assert.equal(s.monthlyDelta,'-1.00');assert.equal(s.annualDelta,'-12.00');
  assert.equal(s.scenario.proposed.commitment,'annual');
  assert.equal(c.compareScenario(scenario({proposed:contract({unitPrice:null})})).annualDelta,null);
  assert.equal(c.compareScenario(scenario({current:contract({quantity:'0',unitPrice:null})})).current.annual,null);
  assert.equal(c.compareScenario(scenario({current:contract({quantity:'0',unitPrice:'3'})})).current.annual,'0.00');
  assert.throws(()=>c.compareScenario(scenario({proposed:contract({currency:'USD'})})),/currency/);
  assert.throws(()=>c.compareScenario(scenario({proposed:contract({taxBasis:'gross'})})),/basis/);
  assert.equal(c.compareScenario(scenario({current:contract({quantity:'1',unitPrice:'1',pricePeriod:'year'}),proposed:contract({quantity:'1',unitPrice:'1',pricePeriod:'year'})})).monthlyDelta,'0.00');
  assert.ok(c.exportScenariosCSV([scenario()]).includes('Estimated'));
  assert.equal(JSON.parse(c.exportScenariosJSON([scenario()]))[0].annualDelta,'-12.00');
});

test('licence matching uses only exact supported aliases, refuses variants and conflicting IDs',()=>{
  for(const alias of ['Microsoft 365 E3','SPE_E3','05e9a617-0261-4cee-bb44-138d3ef5d965'])assert.equal(c.matchLicence(alias).id,'m365-e3');
  assert.equal(c.matchLicence('SPE_E5').id,'m365-e5');assert.equal(c.matchLicence('SPB').id,'business-premium');
  assert.equal(c.matchLicence({product:'Microsoft 365 E3',sku:'SPE_E3'}).matched,true);
  for(const alias of ['Office 365 E3','Microsoft 365 E3 EEA','SPE_E3_no_Teams','Microsoft 365 E3 Education','Microsoft 365 F3',' SPE_E3','spe_e3','', 'https://evil.example']) {
    const r=c.matchLicence(alias);assert.equal(r.matched,false);assert.equal(r.url,'https://m365maps.com/downloads.htm');
  }
  assert.equal(c.matchLicence({product:'Microsoft 365 E3',sku:'SPE_E5'}).matched,false);
  assert.equal(c.matchLicence('Office 365 E3','m365-e3').manual,true);
  assert.throws(()=>c.matchLicence('x','unsafe'));
});

test('workspace resumes only validated source records, recomputes tampered totals and retains example label',()=>{
  const empty=c.createWorkspace();assert.equal(empty.example,false);assert.equal(empty.lines.length,0);assert.equal(empty.filters.currency,null);
  const raw=readFileSync(new URL('./licensing-cost-fixtures.json',import.meta.url),'utf8');
  const w=c.importWorkspace(raw);assert.equal(w.example,true);assert.equal(w.lines.length,3);
  const computed=c.recomputeWorkspace(w);assert.equal(computed.spend[0].gross.amount,'99.00');assert.equal(computed.allocations[0].residual,'0.00');assert.equal(computed.scenarios[0].annualDelta,'-240.00');
  const tampered=JSON.parse(c.exportWorkspace(w));tampered.totals={gross:'999999'};tampered.lines[0].minor='999999';tampered.scenarios[0].annualDelta='999999';
  const resumed=c.importWorkspace(JSON.stringify(tampered));
  assert.equal(c.recomputeWorkspace(resumed).spend[0].gross.amount,'99.00');assert.equal(c.recomputeWorkspace(resumed).scenarios[0].annualDelta,'-240.00');
  assert.equal(Object.hasOwn(resumed,'totals'),false);assert.equal(Object.hasOwn(resumed.lines[0],'minor'),false);
  assert.deepEqual(c.importWorkspace(c.exportWorkspace(resumed)),resumed);
  assert.equal(c.exampleWorkspace().example,true);assert.ok(c.exampleWorkspace().lines.length>0);
  const invalid=[{schemaVersion:999},{toolVersion:'99.0.0'},{example:'true'},{lines:[line({gross:'0'})]},{contracts:[contract(),contract()]},{allocations:[{lineId:'absent',basis:'gross',mode:'amount',shares:[]}]},{filters:{currency:'XXX'}},{filters:{from:'2027-02-01',to:'2027-01-01'}}];
  for(const delta of invalid)assert.throws(()=>c.normalizeWorkspace({...w,...delta}));
  const duplicateAlloc={...w,allocations:[w.allocations[0],w.allocations[0]]};assert.throws(()=>c.normalizeWorkspace(duplicateAlloc));
  assert.throws(()=>c.importWorkspace('{"__proto__":{}}'),/Unsafe/);
  assert.throws(()=>c.importWorkspace(' '.repeat(c.LIMITS.bytes+1)),/limit/);
  assert.throws(()=>c.normalizeWorkspace({...w,lines:undefined}));
});

test('derived estimates remain exact beyond single-input magnitude and malformed filter schemas fail',()=>{
  const huge=scenario({current:contract({quantity:'999999999999999',unitPrice:'999999999999999'}),proposed:contract({quantity:'999999999999999',unitPrice:'999999999999999'})});
  assert.equal(c.compareScenario(huge).annualDelta,'0.00');
  assert.equal(c.estimateContract(contract({currency:'JPY',unitPrice:'0.5',quantity:'1'})).monthly,'1');
  assert.equal(c.estimateContract(contract({currency:'KWD',unitPrice:'0.0005',quantity:'1'})).monthly,'0.001');
  assert.throws(()=>c.civilDate('1900-02-29'));assert.equal(c.civilDate('2000-02-29'),'2000-02-29');
  assert.throws(()=>c.addMonths('9999-12-31',1));assert.throws(()=>c.addMonths('0001-01-01',-1));
  assert.throws(()=>c.normalizeWorkspace({...c.createWorkspace(),filters:[]}));
  assert.throws(()=>c.normalizeWorkspace({...c.createWorkspace(),filters:'AUD'}));
  assert.throws(()=>c.filterLines([line()],{month:'2026-99'}));
  assert.throws(()=>c.filterLines([line()],{descending:'yes'}));
  assert.deepEqual(c.exampleWorkspace(),c.importWorkspace(readFileSync(new URL('./licensing-cost-fixtures.json',import.meta.url),'utf8')));
});

test('money is exact, signed and bounded at supported currency precision', () => {
  assert.equal(c.moneyToMinor('123.45', 'AUD'), '12345');
  assert.equal(c.moneyToMinor('-0.01', 'USD'), '-1');
  assert.equal(c.moneyToMinor('5', 'JPY'), '5');
  assert.equal(c.moneyToMinor('0.123', 'KWD'), '123');
  assert.equal(c.moneyToMinor('', 'EUR'), null);
  assert.equal(c.moneyToMinor(null, 'EUR'), null);
  assert.equal(c.moneyToMinor('999999999999999.99','EUR'),'99999999999999999');
  assert.equal(c.formatMoney('-123', 'KWD'), '-0.123');
  assert.equal(c.formatMoney('0','USD'), '0.00');
  for (const value of ['1e2','NaN','Infinity','1,000','1,20',' 2','+2','1.001','1000000000000000','-','0x10', 1]) {
    assert.throws(() => c.moneyToMinor(value,'USD'), /decimal|limit|precision/);
  }
  assert.throws(() => c.moneyToMinor('1','XYZ'), /currency/);
  assert.throws(() => c.moneyToMinor('1.0','JPY'), /precision/);
  assert.equal(c.roundDivide('5','2'),'3');
  assert.equal(c.roundDivide('-5','2'),'-3');
  assert.throws(() => c.roundDivide('1','0'));
});
