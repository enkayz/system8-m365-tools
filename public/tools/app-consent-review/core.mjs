export const MAX_BYTES=1048576;
export const FINDING_TYPES=['BroadAllPermission','UnverifiedPublisherBroad','UserConsentedBroad','MixedConsentApp','ManyPermissionsApp'];
const GUID=/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const PERMISSION=/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/;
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
 if(records[0]?.length!==6||records[0][0]!=='AppId'||records[0][1]!=='AppName'||records[0][2]!=='Publisher'||records[0][3]!=='PublisherVerified'||records[0][4]!=='Permission'||records[0][5]!=='Consent')throw Error('Use the exact CSV header AppId,AppName,Publisher,PublisherVerified,Permission,Consent.');
 if(records.length<2||records.length>1001)throw Error('Supply 1-1,000 app-consent rows.');
 const seen=new Set(),apps=new Map();
 return records.slice(1).map((r,i)=>{
  const n=i+2;
  if(r.length!==6)throw Error(`Row ${n}: exactly six columns required; blank rows are not allowed.`);
  const [appIdRaw,appName,publisher,verifiedRaw,permission,consent]=r;
  if(!GUID.test(appIdRaw))throw Error(`Row ${n}: AppId must be a GUID (8-4-4-4-12 hex characters).`);
  const appId=appIdRaw.toLowerCase();
  if(!appName||appName.length>200||/[\r\n]/.test(appName))throw Error(`Row ${n}: AppName is required (at most 200 characters).`);
  if(!publisher||publisher.length>200||/[\r\n]/.test(publisher))throw Error(`Row ${n}: Publisher is required (at most 200 characters).`);
  if(verifiedRaw!=='yes'&&verifiedRaw!=='no')throw Error(`Row ${n}: PublisherVerified must be exactly yes or no.`);
  const publisherVerified=verifiedRaw==='yes';
  if(!permission||permission.length>100||!PERMISSION.test(permission))throw Error(`Row ${n}: Permission must be a dotted permission name such as Mail.Read.All, without spaces.`);
  if(consent!=='admin'&&consent!=='user')throw Error(`Row ${n}: Consent must be exactly admin or user in this reshaped list.`);
  const key=`${appId}|${permission}|${consent}`;
  if(seen.has(key))throw Error(`Row ${n}: duplicate AppId, Permission and Consent combination.`);
  seen.add(key);
  const known=apps.get(appId);
  if(known&&(known.appName!==appName||known.publisher!==publisher||known.publisherVerified!==publisherVerified))throw Error(`Row ${n}: AppId metadata conflicts with an earlier row for the same app; AppName, Publisher and PublisherVerified must be consistent per AppId.`);
  if(!known)apps.set(appId,{appName,publisher,publisherVerified});
  return {appId,appName,publisher,publisherVerified,permission,consent};
 }).sort((a,b)=>a.appId<b.appId?-1:a.appId>b.appId?1:a.permission<b.permission?-1:a.permission>b.permission?1:a.consent<b.consent?-1:a.consent>b.consent?1:0);
}
function whole(value,name,min,max){
 if(!Number.isInteger(value)||value<min||value>max)throw Error(`${name} must be a whole number from ${min} to ${max}.`);
 return value;
}
const isBroad=permission=>permission.toLowerCase().endsWith('.all');
export function review(text,options={}){
 if(options===null||typeof options!=='object'||Array.isArray(options))throw Error('Review options must be an object.');
 const opts={permissionThreshold:whole('permissionThreshold' in options?options.permissionThreshold:10,'Permission threshold',1,100)};
 const input=parseCSV(text);
 const appMap=new Map();
 for(const row of input){
  if(!appMap.has(row.appId))appMap.set(row.appId,{appId:row.appId,appName:row.appName,publisher:row.publisher,publisherVerified:row.publisherVerified,permissionSet:new Set(),broadAll:0,userConsented:0,adminConsented:0,consents:new Set()});
  const a=appMap.get(row.appId);
  a.permissionSet.add(row.permission);a.consents.add(row.consent);
  if(isBroad(row.permission))a.broadAll++;
  if(row.consent==='user')a.userConsented++;else a.adminConsented++;
 }
 const appSummary=[...appMap.values()].map(a=>({appId:a.appId,appName:a.appName,publisher:a.publisher,publisherVerified:a.publisherVerified,permissions:a.permissionSet.size,broadAll:a.broadAll,userConsented:a.userConsented,adminConsented:a.adminConsented,consents:[...a.consents].sort()})).sort((x,y)=>x.appId<y.appId?-1:1);
 const findings=[];
 for(const row of input){
  const base={appId:row.appId,appName:row.appName,publisher:row.publisher,publisherVerified:row.publisherVerified,permission:row.permission,consent:row.consent};
  if(isBroad(row.permission)){
   findings.push({...base,type:'BroadAllPermission',count:null,detail:`${row.permission} uses the broad .All permission form in the supplied data.`});
   if(!row.publisherVerified)findings.push({...base,type:'UnverifiedPublisherBroad',count:null,detail:`${row.permission} is broad (.All) and the publisher is marked unverified in the supplied data.`});
   if(row.consent==='user')findings.push({...base,type:'UserConsentedBroad',count:null,detail:`${row.permission} is broad (.All) and recorded as user-consented rather than admin-consented in the supplied data.`});
  }
 }
 for(const a of appSummary){
  const base={appId:a.appId,appName:a.appName,publisher:a.publisher,publisherVerified:a.publisherVerified,permission:null,consent:null};
  if(a.consents.includes('admin')&&a.consents.includes('user'))findings.push({...base,type:'MixedConsentApp',count:null,detail:'This app has both admin-consented and user-consented permissions in the supplied data.'});
  if(a.permissions>=opts.permissionThreshold)findings.push({...base,type:'ManyPermissionsApp',count:a.permissions,detail:`${a.permissions} distinct supplied permissions for this app (entered threshold ${opts.permissionThreshold}).`});
 }
 const order=new Map(FINDING_TYPES.map((t,i)=>[t,i]));
 findings.sort((x,y)=>order.get(x.type)-order.get(y.type)||String(x.appId??'').localeCompare(String(y.appId??''))||String(x.permission??'').localeCompare(String(y.permission??'')));
 const byType={};for(const t of FINDING_TYPES)byType[t]=findings.filter(f=>f.type===t).length;
 return {version:'1.0.0',options:opts,input,appSummary,findings,counts:{rows:input.length,apps:appSummary.length,findings:findings.length,byType}};
}
export const LIMITATION='Supplied metadata only, in a reshaped one-row-per-permission list (Consent recorded as admin or user; Microsoft Graph oauth2PermissionGrants use consentType values such as AllPrincipals and Principal). A permission ending in .All is treated as the broad form, following Microsoft Graph permission naming. No live tenant, consent-grant, publisher-verification, app-ownership, usage or entitlement check was performed, and no consent was changed. PublisherVerified is only what the supplied list states.';
export function exportJSON(data){return JSON.stringify({...data,limitation:LIMITATION},null,2);}
export function exportCSV(data){
 const cell=value=>{let s=String(value??'');if(/^\s*[=+@\-]/.test(s)||/[\t\r\n]/.test(s[0]??''))s="'" + s;return '"'+s.replaceAll('"','""')+'"';};
 const rowFindings=new Map(),appFindings=new Map();
 for(const f of data.findings){
  if(f.permission===null){if(!appFindings.has(f.appId))appFindings.set(f.appId,[]);appFindings.get(f.appId).push(f.type);}
  else{const key=`${f.appId}|${f.permission}|${f.consents??f.consent}`;if(!rowFindings.has(key))rowFindings.set(key,[]);rowFindings.get(key).push(f.type);}
 }
 const appPermissions=new Map(data.appSummary.map(a=>[a.appId,a.permissions]));
 const header=['AppId','AppName','Publisher','PublisherVerified','Permission','Consent','AppPermissionCount','Findings','PermissionThreshold','Limitation'];
 const rows=data.input.map(row=>{
  const types=[...(rowFindings.get(`${row.appId}|${row.permission}|${row.consent}`)??[]),...(appFindings.get(row.appId)??[])];
  return [row.appId,row.appName,row.publisher,row.publisherVerified?'yes':'no',row.permission,row.consent,appPermissions.get(row.appId),types.join('; '),data.options.permissionThreshold,LIMITATION];
 });
 return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
