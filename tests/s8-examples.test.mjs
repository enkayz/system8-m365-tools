import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseAssignments} from '../public/tools/license-assignment-reconcile/core.mjs';
import {parseManifest} from '../public/tools/permission-change-review/core.mjs';
const root=resolve(import.meta.dirname,'..');
const pwsh=process.env.S8_TEST_PWSH;
assert.ok(pwsh,'S8_TEST_PWSH must select an installed test runtime');
const scripts=join(root,'public/tools/s8-examples');
const tenant='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',client='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
function runScript(name,args=[],fixture={},expectFailure=false,tenantOnly=false) {
 const dir=mkdtempSync(join(tmpdir(),'s8-example-'));
 try {
  const module=join(dir,'S8.M365','1.1.1');mkdirSync(module,{recursive:true});
  writeFileSync(join(module,'S8.M365.psd1'),`@{RootModule='S8.M365.psm1';ModuleVersion='1.1.1';GUID='cccccccc-cccc-cccc-cccc-cccccccccccc';FunctionsToExport=@('Connect-S8Graph','Get-S8GraphCollection')}`);
  writeFileSync(join(module,'S8.M365.psm1'),`Set-StrictMode -Version Latest
function Connect-S8Graph {param([string[]]$Scopes,[string]$TenantId,[string]$ClientId,[switch]$DeviceCode) if($env:S8_EXAMPLE_TENANT_ONLY -eq '1'){if($PSBoundParameters.ContainsKey('ClientId')){throw 'tenant-only example passed ClientId'};if($TenantId -ne $env:S8_EXAMPLE_TENANT){throw 'tenant-only example lost tenant'}};[pscustomobject]@{TenantId=$TenantId;ClientId=$ClientId}}
function Get-S8GraphCollection {param([string]$Uri) $data=Get-Content -LiteralPath $env:S8_EXAMPLE_FIXTURE -Raw|ConvertFrom-Json; if($data.PSObject.Properties['race'] -and $data.race){[IO.File]::WriteAllText($env:S8_EXAMPLE_OUTPUT,'SENTINEL')}; if($Uri -match '/subscribedSkus'){ $data.skus }elseif($Uri -match '/users'){ $data.users }elseif($Uri -match '/applications'){ $data.apps }else{throw 'unexpected URI'}}
Export-ModuleMember -Function Connect-S8Graph,Get-S8GraphCollection`);
  const fixturePath=join(dir,'fixture.json'),out=join(dir,'out');writeFileSync(fixturePath,JSON.stringify({skus:[],users:[],apps:[],...fixture}));
  const result=spawnSync(pwsh,['-NoProfile','-File',join(scripts,name),'-TenantId',tenant,...(tenantOnly?[]:['-ClientId',client]),...args,'-OutputPath',out],{env:{...process.env,PSModulePath:dir,S8_EXAMPLE_FIXTURE:fixturePath,S8_EXAMPLE_OUTPUT:out,S8_EXAMPLE_TENANT_ONLY:tenantOnly?'1':'0',S8_EXAMPLE_TENANT:tenant},encoding:'utf8',timeout:20000});
  if(expectFailure){assert.notEqual(result.status,0,'expected rejection');if(expectFailure==='preserve')assert.equal(readFileSync(out,'utf8'),'SENTINEL');else assert.equal(existsSync(out),false,'failed export must not leave output');return {text:result.stderr};}
  assert.equal(result.status,0,result.stderr||result.stdout);
  const text=readFileSync(out,'utf8');return {json:name==='Export-S8LicenseAssignments.ps1'?null:JSON.parse(text),text};
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('capacity script produces real SKU evidence without write operations',()=>{
 const result=runScript('Get-S8LicenseCapacity.ps1',[],{skus:[{skuId:tenant,skuPartNumber:'M365_COPILOT',capabilityStatus:'Enabled',consumedUnits:2,prepaidUnits:{enabled:3,warning:0,suspended:0},passwordCredentials:['SECRET_SENTINEL']}]});
 assert.equal(result.json.length,1);assert.equal(result.json[0].Available,1);assert.equal(result.json[0].Consumed,2);assert.equal(result.json[0].CapabilityStatus,'Enabled');assert.doesNotMatch(result.text,/SECRET_SENTINEL|passwordCredentials/);
});
test('capacity empty tenant evidence remains an explicit JSON array',()=>{assert.deepEqual(runScript('Get-S8LicenseCapacity.ps1').json,[])});
test('assignment script output is accepted by existing reconcile parser',()=>{
 const result=runScript('Export-S8LicenseAssignments.ps1',[],{users:[{userPrincipalName:'alice@example.com',assignedLicenses:[{skuId:tenant}]},{userPrincipalName:'bob@example.com',assignedLicenses:[]}]});
 assert.deepEqual(parseAssignments(result.text).assignments,[{userPrincipalName:'alice@example.com',skuId:tenant}]);
 assert.deepEqual(result.text.trim().split('\n')[0].replaceAll('"','').replace('\r',''),'UserPrincipalName,SkuId');
});
test('permission export strips credentials and matches existing review input',()=>{
 const a={appId:client,requiredResourceAccess:[{resourceAppId:'00000003-0000-0000-c000-000000000000',resourceAccess:[{id:tenant,type:'Scope',secret:'SECRET_SENTINEL'}]}],passwordCredentials:[{secretText:'SECRET_SENTINEL'}],keyCredentials:['SECRET_SENTINEL']};
 const result=runScript('Export-S8PermissionManifest.ps1',['-AppId',client],{apps:[a]});
 assert.equal(parseManifest(result.text).snapshot.appId,client);assert.deepEqual(Object.keys(result.json).sort(),['appId','requiredResourceAccess']);assert.doesNotMatch(result.text,/SECRET_SENTINEL|passwordCredentials|keyCredentials|secret/);
});
test('permission export represents explicit empty configuration',()=>{
 const result=runScript('Export-S8PermissionManifest.ps1',['-AppId',client],{apps:[{appId:client,requiredResourceAccess:[]}]});assert.deepEqual(parseManifest(result.text).snapshot.requiredResourceAccess,[]);
});
test('catalogue links imports, permissions, live-test limits and community attribution',()=>{
 const html=readFileSync(join(scripts,'index.html'),'utf8');
 for(const text of ['Get-S8LicenseCapacity.ps1','Export-S8LicenseAssignments.ps1','Export-S8PermissionManifest.ps1','LicenseAssignment.Read.All','User.Read.All','Application.Read.All','Eilaf Barmare','LICENSE-PNP.txt','s8 run','S8.M365'])assert.ok(html.includes(text),text);
 assert.match(readFileSync(join(scripts,'LICENSE-PNP.txt'),'utf8'),/MIT License/);
 const nginx=readFileSync(join(root,'ops/365-tools.nginx.conf'),'utf8');
 for(const asset of ['index.html','style.css','Get-S8LicenseCapacity.ps1','Export-S8LicenseAssignments.ps1','Export-S8PermissionManifest.ps1','LICENSE-PNP.txt'])assert.ok(nginx.includes('/tools/s8-examples/'+asset),asset);
});

test('assignment exporter rejects formula-leading identities without leaving output',()=>{
 runScript('Export-S8LicenseAssignments.ps1',[],{users:[{userPrincipalName:'=FORMULA@example.com',assignedLicenses:[{skuId:tenant}]}]},true);
});
test('missing assignment evidence fails without turning unknown into zero',()=>{
 runScript('Export-S8LicenseAssignments.ps1',[],{users:[{userPrincipalName:'alice@example.com'}]},true);
});
test('zero-row CSV is explicit and current reconcile rejects an empty inventory',()=>{
 const result=runScript('Export-S8LicenseAssignments.ps1');assert.equal(result.text,'"UserPrincipalName","SkuId"');assert.throws(()=>parseAssignments(result.text));
});
test('permission exporter rejects absent configuration and ambiguous app results',()=>{
 for(const apps of [[],[{appId:client}],[{appId:client,requiredResourceAccess:[]},{appId:client,requiredResourceAccess:[]}]])runScript('Export-S8PermissionManifest.ps1',['-AppId',client],{apps},true);
});

test('unavailable capacity values stay null instead of becoming zero availability',()=>{
 const result=runScript('Get-S8LicenseCapacity.ps1',[],{skus:[{skuId:tenant,skuPartNumber:'UNKNOWN',capabilityStatus:'Suspended',consumedUnits:null,prepaidUnits:{enabled:null,warning:0,suspended:1}}]});assert.equal(result.json[0].Available,null);
});

test('all scripts preserve evidence created while Graph collection is in flight',()=>{
 const sku={skuId:tenant,skuPartNumber:'SKU',capabilityStatus:'Enabled',consumedUnits:1,prepaidUnits:{enabled:2,warning:0,suspended:0}};
 for(const [name,args,fixture] of [['Get-S8LicenseCapacity.ps1',[],{skus:[sku]}],['Export-S8LicenseAssignments.ps1',[],{users:[{userPrincipalName:'alice@example.com',assignedLicenses:[{skuId:tenant}]}]}],['Export-S8PermissionManifest.ps1',['-AppId',client],{apps:[{appId:client,requiredResourceAccess:[]}]}]])runScript(name,args,{...fixture,race:true},'preserve');
});
test('assignment exporter rejects identities outside destination parser contract',()=>{
 for(const upn of ['a..b@example.com','a.@example.com','a@-example.com','a@invalid','x'.repeat(65)+'@example.com'])runScript('Export-S8LicenseAssignments.ps1',[],{users:[{userPrincipalName:upn,assignedLicenses:[{skuId:tenant}]}]},true);
});
test('permission exporter rejects IDs and types the destination parser rejects',()=>{
 for(const resource of [{resourceAppId:'bad',resourceAccess:[]},{resourceAppId:tenant,resourceAccess:[{id:null,type:'Scope'}]},{resourceAppId:tenant,resourceAccess:[{id:tenant,type:'Unknown'}]}])runScript('Export-S8PermissionManifest.ps1',['-AppId',client],{apps:[{appId:client,requiredResourceAccess:[resource]}]},true);
});

test('setup command is pinned and catalogue publishes its exact release identifiers',()=>{
 const metadata=JSON.parse(readFileSync(join(scripts,'release.json'),'utf8'));
 assert.match(metadata.sourceCommit,/^[a-f0-9]{40}$/);assert.match(metadata.archiveSha256,/^[a-f0-9]{64}$/);
 const command=readFileSync(join(scripts,'Install-S8.ps1'),'utf8');assert.ok(command.includes(metadata.sourceCommit));assert.ok(command.includes(metadata.archiveSha256));assert.doesNotMatch(command,/\|\s*iex|\/main\//i);assert.ok(command.includes('Get-FileHash'));
 assert.equal(metadata.windowsAcceptance,'pending');assert.equal(metadata.liveTenantAcceptance,'pending');
 const html=readFileSync(join(scripts,'index.html'),'utf8');assert.ok(html.includes('id="install-command"'));assert.ok(html.includes(metadata.sourceCommit));
});

test('all examples support tenant-only login without passing a custom client ID',()=>{
 for(const [name,args,fixture] of [['Get-S8LicenseCapacity.ps1',[],{}],['Export-S8LicenseAssignments.ps1',[],{}],['Export-S8PermissionManifest.ps1',['-AppId',client],{apps:[{appId:client,requiredResourceAccess:[]}]}]])runScript(name,args,fixture,false,true);
});
