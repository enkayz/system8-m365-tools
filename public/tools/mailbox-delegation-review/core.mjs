export const MAX_BYTES=1048576;
export const PERMISSIONS=['FullAccess','SendAs','SendOnBehalfOf'];
export const FINDING_TYPES=['SelfDelegation','FullAccessAndSendAs','WideFullAccessDelegate','WidelyDelegatedMailbox','DelegateNotSuppliedMailbox'];
const DOT_ATOM=/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;
function normalizedAddress(value,rowNumber){
 const parts=value.split('@'),local=parts[0],domain=parts[1];
 const validLabel=label=>label.length<=63&&/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label);
 if(value.length>254||parts.length!==2||!DOT_ATOM.test(local)||local.length>64||!domain||domain.length>253||!domain.split('.').every(validLabel))throw Error(`Row ${rowNumber}: use bare ASCII dot-atom email addresses without spaces or prefixes.`);
 return value.toLowerCase();
}
function parseCSV(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_BYTES)throw Error('Use UTF-8 CSV of at most 1 MiB.');
 if(text.startsWith('\uFEFF'))text=text.slice(1);
 const records=[];let row=[],field='',state='start';
 const finishField=()=>{row.push(field);field='';state='start';};
 const finishRow=()=>{finishField();records.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(state==='quoted'){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else state='closed';}else field+=c;continue;}
  if(c===','){finishField();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'){if(text[i+1]!=='\n')throw Error('CSV requires LF or CRLF line endings.');i++;}finishRow();continue;}
  if(state==='closed')throw Error('Invalid CSV: characters after a closing quote.');
  if(c==='"'){if(state!=='start')throw Error('Invalid CSV quote.');state='quoted';}else{field+=c;state='bare';}
 }
 if(state==='quoted')throw Error('Invalid CSV: unclosed quote.');
 if(field||row.length||state!=='start')finishRow();
 if(records[0]?.length!==3||records[0][0]!=='Mailbox'||records[0][1]!=='Delegate'||records[0][2]!=='Permission')throw Error('Use the exact CSV header Mailbox,Delegate,Permission.');
 if(records.length<2||records.length>1001)throw Error('Supply 1-1,000 delegation rows.');
 const seen=new Set();
 return records.slice(1).map((r,i)=>{
  if(r.length!==3)throw Error(`Row ${i+2}: exactly three columns required; blank rows are not allowed.`);
  const mailbox=normalizedAddress(r[0],i+2),delegate=normalizedAddress(r[1],i+2);
  if(!PERMISSIONS.includes(r[2]))throw Error(`Row ${i+2}: Permission must be exactly FullAccess, SendAs or SendOnBehalfOf.`);
  const key=`${mailbox}\n${delegate}\n${r[2]}`;
  if(seen.has(key))throw Error(`Row ${i+2}: duplicate Mailbox, Delegate and Permission.`);
  seen.add(key);return {mailbox,delegate,permission:r[2]};
 }).sort((a,b)=>a.mailbox<b.mailbox?-1:a.mailbox>b.mailbox?1:a.delegate<b.delegate?-1:a.delegate>b.delegate?1:PERMISSIONS.indexOf(a.permission)-PERMISSIONS.indexOf(b.permission));
}
function threshold(value,name){
 if(!Number.isInteger(value)||value<1||value>1000)throw Error(`${name} must be a whole number from 1 to 1,000.`);
 return value;
}
export function review(text,options={}){
 if(options===null||typeof options!=='object'||Array.isArray(options))throw Error('Review options must be an object.');
 const thresholds={
  delegateFullAccessThreshold:threshold('delegateFullAccessThreshold' in options?options.delegateFullAccessThreshold:5,'Delegate Full Access threshold'),
  mailboxDelegateThreshold:threshold('mailboxDelegateThreshold' in options?options.mailboxDelegateThreshold:5,'Mailbox delegate threshold'),
 };
 const input=parseCSV(text);
 const mailboxMap=new Map(),delegateMap=new Map(),pairMap=new Map();
 for(const grant of input){
  if(!mailboxMap.has(grant.mailbox))mailboxMap.set(grant.mailbox,{mailbox:grant.mailbox,delegates:new Set(),grants:0,fullAccess:0,sendAs:0,sendOnBehalfOf:0});
  const m=mailboxMap.get(grant.mailbox);m.delegates.add(grant.delegate);m.grants++;
  if(grant.permission==='FullAccess')m.fullAccess++;else if(grant.permission==='SendAs')m.sendAs++;else m.sendOnBehalfOf++;
  if(!delegateMap.has(grant.delegate))delegateMap.set(grant.delegate,{delegate:grant.delegate,mailboxes:new Set(),grants:0,full:new Set(),sendAs:new Set(),onBehalf:new Set()});
  const d=delegateMap.get(grant.delegate);d.mailboxes.add(grant.mailbox);d.grants++;
  if(grant.permission==='FullAccess')d.full.add(grant.mailbox);else if(grant.permission==='SendAs')d.sendAs.add(grant.mailbox);else d.onBehalf.add(grant.mailbox);
  const pairKey=`${grant.mailbox}\n${grant.delegate}`;
  if(!pairMap.has(pairKey))pairMap.set(pairKey,{mailbox:grant.mailbox,delegate:grant.delegate,permissions:new Set()});
  pairMap.get(pairKey).permissions.add(grant.permission);
 }
 const suppliedMailboxes=new Set(mailboxMap.keys());
 const mailboxSummary=[...mailboxMap.values()].map(m=>({mailbox:m.mailbox,delegates:[...m.delegates].sort(),distinctDelegates:m.delegates.size,grants:m.grants,fullAccess:m.fullAccess,sendAs:m.sendAs,sendOnBehalfOf:m.sendOnBehalfOf})).sort((a,b)=>a.mailbox<b.mailbox?-1:1);
 const delegateSummary=[...delegateMap.values()].map(d=>({delegate:d.delegate,mailboxes:[...d.mailboxes].sort(),distinctMailboxes:d.mailboxes.size,grants:d.grants,fullAccessMailboxes:[...d.full].sort(),sendAsMailboxes:[...d.sendAs].sort(),sendOnBehalfOfMailboxes:[...d.onBehalf].sort(),suppliedAsMailbox:suppliedMailboxes.has(d.delegate)})).sort((a,b)=>a.delegate<b.delegate?-1:1);
 const findings=[];
 for(const pair of pairMap.values()){
  if(pair.mailbox===pair.delegate)findings.push({type:'SelfDelegation',mailbox:pair.mailbox,delegate:pair.delegate,count:null,detail:'The delegate is the mailbox itself in the supplied data.'});
  if(pair.permissions.has('FullAccess')&&pair.permissions.has('SendAs'))findings.push({type:'FullAccessAndSendAs',mailbox:pair.mailbox,delegate:pair.delegate,count:null,detail:'This pair can both open the mailbox and send as it. Full Access alone does not grant sending.'});
 }
 for(const d of delegateSummary){
  if(d.fullAccessMailboxes.length>=thresholds.delegateFullAccessThreshold)findings.push({type:'WideFullAccessDelegate',mailbox:null,delegate:d.delegate,count:d.fullAccessMailboxes.length,detail:`Full Access to ${d.fullAccessMailboxes.length} supplied mailboxes (threshold ${thresholds.delegateFullAccessThreshold}).`});
  if(!d.suppliedAsMailbox)findings.push({type:'DelegateNotSuppliedMailbox',mailbox:null,delegate:d.delegate,count:d.distinctMailboxes,detail:'This delegate has no supplied mailbox row; the supplied data cannot show their own mailbox or accounts.'});
 }
 for(const m of mailboxSummary){
  if(m.distinctDelegates>=thresholds.mailboxDelegateThreshold)findings.push({type:'WidelyDelegatedMailbox',mailbox:m.mailbox,delegate:null,count:m.distinctDelegates,detail:`${m.distinctDelegates} distinct delegates in the supplied data (threshold ${thresholds.mailboxDelegateThreshold}).`});
 }
 const order=new Map(FINDING_TYPES.map((t,i)=>[t,i]));
 findings.sort((a,b)=>order.get(a.type)-order.get(b.type)||String(a.mailbox??'').localeCompare(String(b.mailbox??''))||String(a.delegate??'').localeCompare(String(b.delegate??'')));
 const byType={};for(const t of FINDING_TYPES)byType[t]=findings.filter(f=>f.type===t).length;
 return {version:'1.0.0',thresholds,input,mailboxSummary,delegateSummary,findings,counts:{grants:input.length,mailboxes:mailboxSummary.length,delegates:delegateSummary.length,findings:findings.length,byType}};
}
export const LIMITATION='Supplied metadata only. Full Access lets a delegate open a mailbox but does not by itself allow sending as it; SendAs and SendOnBehalfOf are separate grants. Findings describe the supplied rows and entered thresholds only: no live tenant, account status, group or nested delegation, folder permissions, deny entries, inheritance, automapping, approvals or actual use were checked.';
export function exportJSON(data){return JSON.stringify({...data,limitation:LIMITATION},null,2);}
export function exportCSV(data){
 const cell=value=>{let s=String(value??'');if(/^[=+@\-\t\r\n]/.test(s))s="'" + s;return '"'+s.replaceAll('"','""')+'"';};
 const pairPerms=new Map(),pairFindings=new Map(),delegateFindings=new Map(),mailboxFindings=new Map();
 for(const g of data.input){const k=`${g.mailbox}\n${g.delegate}`;if(!pairPerms.has(k))pairPerms.set(k,[]);pairPerms.get(k).push(g.permission);}
 const push=(map,key,type)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(type);};
 for(const f of data.findings){
  if(f.type==='SelfDelegation'||f.type==='FullAccessAndSendAs')push(pairFindings,`${f.mailbox}\n${f.delegate}`,f.type);
  if(f.type==='WideFullAccessDelegate'||f.type==='DelegateNotSuppliedMailbox')push(delegateFindings,f.delegate,f.type);
  if(f.type==='WidelyDelegatedMailbox')push(mailboxFindings,f.mailbox,f.type);
 }
 const header=['Mailbox','Delegate','Permission','PairPermissions','MailboxDistinctDelegates','DelegateFullAccessMailboxCount','PairFindings','DelegateFindings','MailboxFindings','DelegateFullAccessThreshold','MailboxDelegateThreshold','Limitation'];
 const mailboxCount=new Map(data.mailboxSummary.map(m=>[m.mailbox,m.distinctDelegates]));
 const delegateFull=new Map(data.delegateSummary.map(d=>[d.delegate,d.fullAccessMailboxes.length]));
 return [header,...data.input.map(g=>{const k=`${g.mailbox}\n${g.delegate}`;return [g.mailbox,g.delegate,g.permission,pairPerms.get(k).join('; '),mailboxCount.get(g.mailbox),delegateFull.get(g.delegate),(pairFindings.get(k)??[]).join('; '),(delegateFindings.get(g.delegate)??[]).join('; '),(mailboxFindings.get(g.mailbox)??[]).join('; '),data.thresholds.delegateFullAccessThreshold,data.thresholds.mailboxDelegateThreshold,LIMITATION];})].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
