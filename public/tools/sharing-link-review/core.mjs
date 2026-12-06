export const MAX_BYTES=1048576;
export const SCOPES=['anonymous','organization','existingAccess','users'];
export const FINDING_TYPES=['ExpiredLink','ExpiringSoonLink','LongLivedLink','NoExpiryLink','AnonymousLink','OwnerWithManyLinks'];
const DOT_ATOM=/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;
function normalizedAddress(value,rowNumber){
 const parts=value.split('@'),local=parts[0],domain=parts[1];
 const validLabel=label=>label.length<=63&&/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label);
 if(value.length>254||parts.length!==2||!DOT_ATOM.test(local)||local.length>64||!domain||domain.length>253||!domain.split('.').every(validLabel))throw Error(`Row ${rowNumber}: Owner must be a bare ASCII email address without spaces or prefixes.`);
 return value.toLowerCase();
}
function isLeap(y){return y%4===0&&(y%100!==0||y%400===0);}
function parseDate(value,name){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error(`${name} must be a YYYY-MM-DD date.`);
 const [y,m,d]=value.split('-').map(Number);
 const days=[31,isLeap(y)?29:28,31,30,31,30,31,31,30,31,30,31];
 if(y<2000||y>2099||m<1||m>12||d<1||d>days[m-1])throw Error(`${name} must be a real date from 2000-01-01 to 2099-12-31.`);
 return {text:value,days:daysSinceEpoch(y,m,d)};
}
function daysSinceEpoch(y,m,d){
 // Days from 1970-01-01 using a civil-date algorithm; no timezone or Date parsing involved.
 const yy=m<=2?y-1:y,era=Math.floor(yy/400),yoe=yy-era*400,mp=(m+9)%12,doy=Math.floor((153*mp+2)/5)+d-1,doe=yoe*365+Math.floor(yoe/4)-Math.floor(yoe/100)+doy;
 return era*146097+doe-719468;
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
 if(records[0]?.length!==5||records[0][0]!=='LinkId'||records[0][1]!=='Resource'||records[0][2]!=='Scope'||records[0][3]!=='Expiry'||records[0][4]!=='Owner')throw Error('Use the exact CSV header LinkId,Resource,Scope,Expiry,Owner.');
 if(records.length<2||records.length>1001)throw Error('Supply 1-1,000 sharing-link rows.');
 const seen=new Set();
 return records.slice(1).map((r,i)=>{
  const n=i+2;
  if(r.length!==5)throw Error(`Row ${n}: exactly five columns required; blank rows are not allowed.`);
  const [linkId,resource,scope,expiry,ownerRaw]=r;
  if(!linkId||linkId.length>100||/[\r\n]/.test(linkId))throw Error(`Row ${n}: LinkId is required (at most 100 characters).`);
  if(!resource||resource.length>500||/[\r\n]/.test(resource))throw Error(`Row ${n}: Resource is required (at most 500 characters).`);
  if(!SCOPES.includes(scope))throw Error(`Row ${n}: Scope must be exactly anonymous, organization, existingAccess or users.`);
  let expiryValue=null;
  if(expiry!=='NoExpiry')expiryValue=parseDate(expiry,`Row ${n} Expiry`).text;
  const owner=normalizedAddress(ownerRaw,n);
  if(seen.has(linkId))throw Error(`Row ${n}: duplicate LinkId.`);
  seen.add(linkId);
  return {linkId,resource,scope,expiry:expiryValue,owner};
 }).sort((a,b)=>a.linkId<b.linkId?-1:a.linkId>b.linkId?1:0);
}
function whole(value,name,min,max){
 if(!Number.isInteger(value)||value<min||value>max)throw Error(`${name} must be a whole number from ${min} to ${max}.`);
 return value;
}
export function review(text,options={}){
 if(options===null||typeof options!=='object'||Array.isArray(options))throw Error('Review options must be an object.');
 if(!('reviewDate' in options)||options.reviewDate===undefined||options.reviewDate===null||options.reviewDate==='')throw Error('A review date is required: choose the date to assess expiry against.');
 const reviewDay=parseDate(options.reviewDate,'Review date');
 const opts={
  reviewDate:reviewDay.text,
  expiringSoonDays:whole('expiringSoonDays' in options?options.expiringSoonDays:30,'Expiring-soon window (days)',0,365),
  longLivedDays:whole('longLivedDays' in options?options.longLivedDays:90,'Long-lived threshold (days)',1,3650),
  ownerLinkThreshold:whole('ownerLinkThreshold' in options?options.ownerLinkThreshold:10,'Owner link threshold',1,1000),
 };
 if(opts.longLivedDays<=opts.expiringSoonDays)throw Error('Long-lived threshold must be greater than the expiring-soon window, so a link cannot be both.');
 const input=parseCSV(text);
 const ownerMap=new Map();
 for(const link of input){
  if(!ownerMap.has(link.owner))ownerMap.set(link.owner,{owner:link.owner,links:0,anonymous:0,noExpiry:0,expired:0,scopes:new Set()});
  const o=ownerMap.get(link.owner);o.links++;o.scopes.add(link.scope);
  if(link.scope==='anonymous')o.anonymous++;
  if(link.expiry===null)o.noExpiry++;
  else if(daysSinceEpoch(...link.expiry.split('-').map(Number))<reviewDay.days)o.expired++;
 }
 const ownerSummary=[...ownerMap.values()].map(o=>({owner:o.owner,links:o.links,anonymous:o.anonymous,noExpiry:o.noExpiry,expired:o.expired,scopes:[...o.scopes].sort()})).sort((a,b)=>a.owner<b.owner?-1:1);
 const findings=[];
 for(const link of input){
  const days=link.expiry===null?null:daysSinceEpoch(...link.expiry.split('-').map(Number))-reviewDay.days;
  const base={linkId:link.linkId,resource:link.resource,scope:link.scope,expiry:link.expiry,owner:link.owner,daysUntilExpiry:days};
  if(link.expiry===null)findings.push({...base,type:'NoExpiryLink',count:null,detail:'This link has no expiry in the supplied data.'});
  else if(days<0)findings.push({...base,type:'ExpiredLink',count:days,detail:`Expired ${-days} day(s) before the review date in the supplied data.`});
  else if(days<=opts.expiringSoonDays)findings.push({...base,type:'ExpiringSoonLink',count:days,detail:`Expires in ${days} day(s) from the review date (entered window ${opts.expiringSoonDays} days).`});
  else if(days>opts.longLivedDays)findings.push({...base,type:'LongLivedLink',count:days,detail:`Expires in ${days} day(s) from the review date (entered long-lived threshold ${opts.longLivedDays} days).`});
  if(link.scope==='anonymous')findings.push({...base,type:'AnonymousLink',count:null,detail:'Anonymous scope is usable by anyone with the link, without sign-in, in the supplied data.'});
 }
 for(const o of ownerSummary){
  if(o.links>=opts.ownerLinkThreshold)findings.push({type:'OwnerWithManyLinks',linkId:null,resource:null,scope:null,expiry:null,owner:o.owner,daysUntilExpiry:null,count:o.links,detail:`${o.links} supplied links for this owner (entered threshold ${opts.ownerLinkThreshold}).`});
 }
 const order=new Map(FINDING_TYPES.map((t,i)=>[t,i]));
 findings.sort((a,b)=>order.get(a.type)-order.get(b.type)||String(a.linkId??a.owner??'').localeCompare(String(b.linkId??b.owner??'')));
 const byType={};for(const t of FINDING_TYPES)byType[t]=findings.filter(f=>f.type===t).length;
 return {version:'1.0.0',options:opts,reviewDate:opts.reviewDate,input,ownerSummary,findings,counts:{links:input.length,owners:ownerSummary.length,findings:findings.length,byType}};
}
export const LIMITATION='Supplied metadata only, assessed against the entered review date. Scope values follow Microsoft Graph sharing-link scopes (anonymous, organization, existingAccess, users); expiry is a reshaped date or NoExpiry, with any time of day removed by whoever prepared the CSV. No live tenant, link validity, password, download blocking, actual recipients, item permissions, usage or revocation was checked, and no link was opened or changed.';
export function exportJSON(data){return JSON.stringify({...data,limitation:LIMITATION},null,2);}
export function exportCSV(data){
 const cell=value=>{let s=String(value??'');if(/^\s*[=+@\-]/.test(s)||/[\t\r\n]/.test(s[0]??''))s="'" + s;return '"'+s.replaceAll('"','""')+'"';};
 const rowFindings=new Map(),ownerFindings=new Map();
 for(const f of data.findings){
  if(f.type==='OwnerWithManyLinks'){if(!ownerFindings.has(f.owner))ownerFindings.set(f.owner,[]);ownerFindings.get(f.owner).push(f.type);}
  else{if(!rowFindings.has(f.linkId))rowFindings.set(f.linkId,[]);rowFindings.get(f.linkId).push(f.type);}
 }
 const ownerLinks=new Map(data.ownerSummary.map(o=>[o.owner,o.links]));
 const header=['LinkId','Resource','Scope','Expiry','Owner','DaysUntilExpiry','OwnerLinkCount','Findings','ReviewDate','ExpiringSoonDays','LongLivedDays','OwnerLinkThreshold','Limitation'];
 const rows=data.input.map(link=>{
  const types=[...(rowFindings.get(link.linkId)??[]),...(ownerFindings.get(link.owner)??[])];
  const days=link.expiry===null?'':daysSinceEpoch(...link.expiry.split('-').map(Number))-daysSinceEpoch(...data.reviewDate.split('-').map(Number));
  return [link.linkId,link.resource,link.scope,link.expiry??'NoExpiry',link.owner,days,ownerLinks.get(link.owner),types.join('; '),data.reviewDate,data.options.expiringSoonDays,data.options.longLivedDays,data.options.ownerLinkThreshold,LIMITATION];
 });
 return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
