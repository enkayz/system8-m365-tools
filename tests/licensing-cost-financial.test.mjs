import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../public/tools/licensing-cost/core.mjs';
const line=(id,gross,currency='AUD')=>({id,product:'Microsoft 365 E3',currency,gross,invoiceDate:'2024-02-29'});
test('coordinator financial challenge: signed currency-specific conservation through normalization and resume',()=>{
 for(const [currency,dp] of Object.entries(c.CURRENCIES)){
  const base=10n**BigInt(dp),rows=[];
  let exact=0n;
  for(let i=1;i<=120;i++){
   const minor=BigInt(i*79)*(i%3===0?-1n:1n);exact+=minor;
   const l=c.normalizeLine(line(currency+i,c.formatMoney(String(minor),currency),currency));rows.push(l);
   const a=c.allocateLine(l,{mode:'percentage',basis:'gross',shares:[{id:'a',label:'A',value:'33.3333'},{id:'b',label:'B',value:'66.6667'}]});
   assert.equal(a.shares.reduce((s,x)=>s+BigInt(x.minor),BigInt(a.residualMinor)),minor);
   assert.equal(a.residualMinor,'0');
  }
  assert.equal(c.summarizeSpend(rows,{currency,basis:'gross'}).gross.minor,String(exact));
  const w=c.createWorkspace();w.lines=rows;w.filters.currency=currency;
  const again=c.importWorkspace(c.exportWorkspace(w));
  assert.equal(c.recomputeWorkspace(again).spend[0].gross.minor,String(exact));
  assert.throws(()=>c.normalizeLine(line('precision',(base===1n?'1.1':'1.'+'1'.repeat(dp+1)),currency)));
 }
});
test('coordinator financial challenge: invoice amounts are counted once while scenario terms are estimates',()=>{
 const annualInvoice=c.normalizeLine({...line('annual','1200.00'),serviceStart:'2024-01-01',serviceEnd:'2024-12-31'});
 assert.equal(c.groupSpend([annualInvoice],'month',{currency:'AUD',basis:'gross'})[0].gross.amount,'1200.00');
 const plan={product:'Microsoft 365 E3',quantity:'1',unitPrice:'1200',pricePeriod:'year',billingFrequency:'monthly',commitment:'annual'};
 const s=c.compareScenario({id:'s',name:'User rates',currency:'AUD',taxBasis:'net',current:plan,proposed:{...plan,unitPrice:'0'}});
 assert.equal(s.current.annual,'1200.00');assert.equal(s.current.monthly,'100.00');assert.equal(s.annualDelta,'-1200.00');
 const unpriced=c.compareScenario({...s.scenario,proposed:{...plan,unitPrice:null}});
 assert.equal(unpriced.annualDelta,null);
 const mixed=[annualInvoice,c.normalizeLine(line('usd','900.00','USD')),c.normalizeLine(line('missing',null))];
 const summary=c.summarizeSpend(mixed,{currency:'AUD',basis:'gross'});
 assert.equal(summary.gross.amount,'1200.00');assert.equal(summary.gross.complete,false);assert.equal(summary.coverage,'1/2');
 assert.throws(()=>c.summarizeSpend(mixed,{}));
});
test('coordinator financial challenge: identity and duplicate decisions do not equate equal-value lines or licence variants',()=>{
 const equal=[line('a','10'),line('b','10')];assert.equal(c.validateLines(equal).ok,true);
 assert.equal(c.validateLines([equal[0],equal[0]]).ok,false);
 for(const name of ['Office 365 E3','Microsoft 365 E3 (no Teams)','Microsoft 365 E3 EEA','Microsoft 365 A3','SPB_EEA','SPE_E3_UNATTENDED'])assert.equal(c.matchLicence(name).matched,false,name);
 assert.equal(c.matchLicence({product:'Microsoft 365 E3',sku:'SPE_E5'}).matched,false);
 assert.equal(c.matchLicence('05e9a617-0261-4cee-bb44-138d3ef5d965').id,'m365-e3');
 for(const value of ['1e2','Infinity','NaN','1,000.00','1.000,00',' 1.00 ','1000000000000000'])assert.throws(()=>c.moneyToMinor(value,'AUD'));
 assert.throws(()=>c.civilDate('2023-02-29'));assert.equal(c.addMonths('2024-01-31',1),'2024-02-29');
});
