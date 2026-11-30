#!/usr/bin/env python3
"""Guarded source publication and reversible tools-only batch promotion."""
import hashlib,json,os,pathlib,shutil,subprocess,sys,time,urllib.request,urllib.error
R=pathlib.Path(__file__).resolve().parents[1]; E=R/'receipts/purview-batch-20261130'; G=R/'source-publication'
H=lambda b:hashlib.sha256(b).hexdigest()
mode=sys.argv[1]; M=json.loads((E/'release-manifest.json').read_text()); digest=H((E/'release-manifest.json').read_bytes())
v=json.loads((E/'independent-verdict.json').read_text())
assert v['verdict']=='ship' and v['manifestSha256']==digest
for p,h in M.items():assert H((R/p).read_bytes())==h,p
local=json.loads((E/'coordinator-final-results.json').read_text())
assert local['exit']==0 and local['counts']['tests']==local['counts']['pass'] and local['counts']['fail']==local['counts']['skipped']==0
commands=[]
def run(args,cwd=R,data=None):
 p=subprocess.run(args,cwd=cwd,input=data,capture_output=True,text=True)
 commands.append({'command':args,'exit':p.returncode,'stdout':p.stdout,'stderr':p.stderr})
 (E/('publish-'+mode+'-commands.json')).write_text(json.dumps(commands,indent=2))
 assert p.returncode==0,(args,p.stderr)
 return p.stdout.strip()
def api(path,method='GET',payload=None):
 args=['gh','api','repos/enkayz/system8-m365-tools/'+path,'--method',method]
 if payload is not None:args+=['--input','-']
 return json.loads(run(args,data=json.dumps(payload) if payload is not None else None))
if mode=='source':
 assert run(['gh','api','user','--jq','.login'])=='enkayz'
 repo=json.loads(run(['gh','repo','view','enkayz/system8-m365-tools','--json','nameWithOwner,visibility,defaultBranchRef']))
 assert repo['visibility']=='PUBLIC' and repo['nameWithOwner']=='enkayz/system8-m365-tools' and repo['defaultBranchRef']['name']=='main'
 assert run(['git','remote','get-url','origin'],G)=='https://github.com/enkayz/system8-m365-tools.git'
 assert not run(['git','status','--porcelain'],G),'Source checkout must start clean'
 run(['git','fetch','origin'],G);assert run(['git','rev-list','--left-right','--count','HEAD...origin/main'],G)=='0\t0'
 parent=run(['git','rev-parse','HEAD'],G)
 for p,h in M.items():
  target=G/p;assert not target.is_symlink();target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(R/p,target)
  assert H(target.read_bytes())==h,p
 run(['git','add','--',*M],G)
 assert all(p in M for p in run(['git','diff','--cached','--name-only'],G).splitlines())
 run(['git','diff','--cached','--check','--','.',':!docs/mail-dns-cutover.md',':!public/tools/credential-coverage/style.css'],G)
 run(['git','-c','core.whitespace=-blank-at-eof','diff','--cached','--check','--','docs/mail-dns-cutover.md','public/tools/credential-coverage/style.css'],G)
 for p,h in M.items():assert H(subprocess.check_output(['git','show',':'+p],cwd=G))==h,p
 assert api('git/ref/heads/main')['object']['sha']==parent
 base=api('git/commits/'+parent)
 tree=api('git/trees','POST',{'base_tree':base['tree']['sha'],'tree':[{'path':p,'mode':'100644','type':'blob','content':(R/p).read_text()} for p in M]})
 assert tree['sha']==run(['git','write-tree'],G)
 commit=api('git/commits','POST',{'message':'feat: add ten Purview and DLP local review tools','tree':tree['sha'],'parents':[parent]})
 assert [p['sha'] for p in commit['parents']]==[parent] and commit['tree']['sha']==tree['sha']
 assert api('git/ref/heads/main')['object']['sha']==parent
 api('git/refs/heads/main','PATCH',{'sha':commit['sha'],'force':False})
 assert api('git/ref/heads/main')['object']['sha']==commit['sha']
 run(['git','fetch','origin'],G)
 assert run(['git','rev-parse','origin/main'],G)==commit['sha']==api('branches/main')['commit']['sha']
 for p,h in M.items():assert H(subprocess.check_output(['git','show','origin/main:'+p],cwd=G))==h,p
 assert run(['git','rev-parse','origin/main^{tree}'],G)==run(['git','write-tree'],G)
 run(['git','reset','--soft','origin/main'],G);assert not run(['git','status','--porcelain'],G)
 (E/'github-publication.json').write_text(json.dumps({'status':'verified','commit':commit['sha'],'manifestSha256':digest,'pathsVerified':len(M),'repository':repo},indent=2))
 print('SOURCE_VERIFIED',commit['sha'],len(M))
elif mode=='deploy':
 source=json.loads((E/'github-publication.json').read_text());assert source['status']=='verified' and source['manifestSha256']==digest
 assert source['commit']==api('branches/main')['commit']['sha']==run(['git','rev-parse','origin/main'],G)
 assert not run(['git','status','--porcelain'],G)
 for p,h in M.items():assert H(subprocess.check_output(['git','show','origin/main:'+p],cwd=G))==h,p
 before=json.loads((E/'baseline.json').read_text());base=pathlib.Path('/var/www/365.system8.com.au');active=pathlib.Path('/etc/nginx/sites-available/365.system8.com.au')
 link=base/'tools-current';temp=base/'tools-current.new-purview';release=base/f'tool-releases/purview-20261130-{digest[:12]}/public'
 assert active.read_bytes()==(E/'nginx-before.conf').read_bytes()
 assert str(link.resolve())==before['toolsTarget'] and str((base/'current').resolve())==before['dashboardTarget']
 assert not release.exists() and not temp.exists() and not temp.is_symlink()
 for p,h in before['oldPublic'].items():
  if p!='tools/index.html':assert H((R/'public'/p).read_bytes())==h,p
 run(['sudo','-n','nginx','-t','-c',str(E/'nginx-validation.conf')])
 run(['sudo','-n','install','-d','-m','0755','-o','www-data','-g','www-data',str(release)])
 for p,h in M.items():
  if not p.startswith('public/'):continue
  target=release/pathlib.Path(p).relative_to('public')
  run(['sudo','-n','install','-d','-m','0755','-o','www-data','-g','www-data',str(target.parent)])
  run(['sudo','-n','install','-m','0644','-o','www-data','-g','www-data',str(R/p),str(target)])
  assert H(target.read_bytes())==h,p
 (E/'rollback.json').write_text(json.dumps({'previousToolsTarget':before['toolsTarget'],'dashboardTarget':before['dashboardTarget'],'nginxBackup':str(E/'nginx-before.conf'),'activeNginx':str(active),'candidateRelease':str(release),'instructions':'Atomically restore tools-current to previousToolsTarget, restore nginxBackup at activeNginx, nginx -t then reload nginx. Dashboard current must remain unchanged.'},indent=2))
 changed=False
 try:
  run(['sudo','-n','ln','-s',str(release),str(temp)]);run(['sudo','-n','mv','-T',str(temp),str(link)]);changed=True
  run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(R/'ops/365-tools.nginx.conf'),str(active)])
  run(['sudo','-n','nginx','-t']);run(['sudo','-n','systemctl','reload','nginx'])
  ready=False
  for attempt in range(40):
   try:
    with urllib.request.urlopen('https://365.system8.com.au/tools/dlp-scope-matrix/',timeout=8) as response:ready=H(response.read())==M['public/tools/dlp-scope-matrix/index.html']
   except urllib.error.HTTPError:ready=False
   if ready:break
   time.sleep(.25)
  assert ready,'Reload readiness timeout'
  checks=[]
  def fetch(path,expected=200,digest=None,method='GET'):
   try:res=urllib.request.urlopen(urllib.request.Request('https://365.system8.com.au'+path,method=method),timeout=20);body=res.read()
   except urllib.error.HTTPError as ex:res=ex;body=ex.read()
   assert res.status==expected,(path,res.status,expected)
   if digest:assert H(body)==digest,path
   for header in ['Content-Security-Policy','Strict-Transport-Security','X-Content-Type-Options','Referrer-Policy','Permissions-Policy']:assert res.headers.get(header),(path,header)
   assert not res.headers.get('Cross-Origin-Opener-Policy'),path
   checks.append({'path':path,'method':method,'status':res.status,'sha256':H(body),'headers':dict(res.headers)})
   return res
  for p,h in M.items():
   if not p.startswith('public/'):continue
   res=fetch('/'+str(pathlib.Path(p).relative_to('public')),digest=h)
   assert res.headers.get_content_type()=={'.html':'text/html','.css':'text/css','.mjs':'application/javascript','.txt':'text/plain','.kql':'text/plain'}[pathlib.Path(p).suffix],p
  slugs=[t['slug'] for t in json.loads((E/'spec.json').read_text())['tools']]
  assert len(slugs)==len(set(slugs))==10
  for slug in slugs:fetch('/tools/'+slug+'/')
  fetch('/tools/')
  for p,h in before['dashboardHttp'].items():fetch(p,digest=h)
  for p in ['/.env','/api/health','/tools/.env','/tools/README.md','/tools/unknown/','/tools/purview-shared/','/tools/dlp-scope-matrix/unknown.mjs']:fetch(p,404)
  fetch('/tools/?blocked=1',400);fetch('/tools/dlp-scope-matrix/',405,method='POST');fetch('/tools/dlp-scope-matrix/',method='HEAD')
  for p,h in before['dashboardFiles'].items():assert H((pathlib.Path(before['dashboardTarget'])/p).read_bytes())==h,p
  assert str((base/'current').resolve())==before['dashboardTarget'] and str(link.resolve())==str(release)
  assert H(active.read_bytes())==M['ops/365-tools.nginx.conf']
  direct=subprocess.check_output(['curl','--fail','--silent','--show-error','--noproxy','*','--resolve','365.system8.com.au:443:127.0.0.1','https://365.system8.com.au/tools/dlp-scope-matrix/'])
  assert H(direct)==M['public/tools/dlp-scope-matrix/index.html']
  run(['python',str(R/'ops/verify-purview-batch.py'),'live','https://365.system8.com.au'])
  live=json.loads((E/'live-results.json').read_text());assert live['counts']==local['counts']
  (E/'production-after.json').write_text(json.dumps(checks,indent=2))
  (E/'deployment-result.json').write_text(json.dumps({'status':'verified','release':str(release),'manifestSha256':digest,'sourceCommit':source['commit'],'httpChecks':len(checks),'liveSuite':live['counts'],'dashboardUnchanged':True,'originAttributed':True,'newToolCount':10,'tenantOperations':'none'},indent=2))
  print('PUBLISHED_VERIFIED',release,len(checks))
 except BaseException:
  if changed:
   if temp.is_symlink():run(['sudo','-n','unlink',str(temp)])
   run(['sudo','-n','ln','-s',before['toolsTarget'],str(temp)]);run(['sudo','-n','mv','-T',str(temp),str(link)])
   run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(E/'nginx-before.conf'),str(active)])
   run(['sudo','-n','nginx','-t']);run(['sudo','-n','systemctl','reload','nginx'])
  assert str(link.resolve())==before['toolsTarget'] and active.read_bytes()==(E/'nginx-before.conf').read_bytes()
  (E/'deployment-result.json').write_text(json.dumps({'status':'failed-rolled-back','releaseRetained':str(release)},indent=2));raise
else:raise ValueError('Expected source or deploy')
