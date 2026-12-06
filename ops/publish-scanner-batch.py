"""Bounded on-demand Site Estate Scanner (JS + Python WASM) source/publication gates; no tenant actions."""
import base64,hashlib,json,os,pathlib,re,shutil,subprocess,sys,time,urllib.request,urllib.error
R=pathlib.Path(__file__).resolve().parents[1]
if R.name.startswith('source-'):R=R.parent
E=R/'receipts/scanner-on-demand-20261207';G=R/'source-scanner-batch-20261207'
BRANCH='scanner-batch-20261207-r2';PARENT='0e2a515c5e4bf5a43159adc169feac49a94368ea';MAIN='c84ef16ba9da3b08cf386e2784d0ecb0a437d405'
SLUGS=['site-estate-scanner','site-estate-scanner-wasm']
H=lambda b:hashlib.sha256(b).hexdigest();mode=sys.argv[1];commands=[]
def run(args,cwd=R,data=None):
 p=subprocess.run(args,cwd=cwd,input=data,capture_output=True,text=True);commands.append({'command':list(map(str,args)),'exit':p.returncode,'stdout':p.stdout,'stderr':p.stderr});(E/(mode+'-commands.json')).write_text(json.dumps(commands,indent=2));assert p.returncode==0,(args,p.stderr);return p.stdout.strip()
def api(path,method='GET',payload=None):
 args=['gh','api','repos/enkayz/system8-m365-tools/'+path,'--method',method]
 if payload is not None:args+=['--input','-']
 return json.loads(run(args,data=json.dumps(payload) if payload is not None else None))
def refs():
 assert api('git/ref/heads/main')['object']['sha']==MAIN
 assert api('git/ref/heads/daily-2026-12-07')['object']['sha']==PARENT
 assert run(['git','remote','get-url','origin'],G)=='https://github.com/enkayz/system8-m365-tools.git'
 assert run(['git','branch','--show-current'],G)==BRANCH

def paths():
 assert all(not p.is_symlink() for d in ['public/tools','tests','docs','ops','python'] for p in (G/d).rglob('*')),'No symlinks in release'
 return sorted([p for d in ['public/tools','tests','docs','ops','python'] for p in (G/d).rglob('*') if p.is_file() and '__pycache__' not in p.parts]+[G/'README.md'])
def verify_manifest():
 m=json.loads((E/'release-manifest.json').read_text());digest=H((E/'release-manifest.json').read_bytes())
 assert {str(p.relative_to(G)) for p in paths()}==set(m),'Frozen allowlist path set changed'
 for p,h in m.items():assert H((G/p).read_bytes())==h,p
 return m,digest

def suite(label,origin):
 run(['python',str(G/'ops/verify-scanner-batch.py'),label,origin]);q=json.loads((E/(label+'-results.json')).read_text());c=q['counts'];assert q['exit']==0 and c['tests']==c['pass'] and c['fail']==c['skipped']==0;return q

if mode=='preflight':
 refs();assert run(['git','rev-parse','HEAD'],G)==PARENT
 allowed={str(p.relative_to(G)) for p in paths()}
 changed=set(run(['git','diff','--name-only'],G).splitlines()+run(['git','diff','--cached','--name-only'],G).splitlines()+run(['git','ls-files','--others','--exclude-standard'],G).splitlines())
 assert changed.issubset(allowed),'Unrelated files in publication checkout'
 run(['git','add','--',*[str(p.relative_to(G)) for p in paths()]],G)
 run(['git','diff','--cached','--check'],G)
 (E/'source-preflight.json').write_text(json.dumps({'status':'verified','parent':PARENT,'main':MAIN,'branch':BRANCH,'stagedPaths':run(['git','diff','--cached','--name-only'],G).splitlines()},indent=2))
 print('PREFLIGHT_VERIFIED')
elif mode=='freeze':
 assert json.loads((E/'source-preflight.json').read_text())['status']=='verified'
 refs();m={str(p.relative_to(G)):H(p.read_bytes()) for p in paths()}
 for p,h in m.items():assert H(subprocess.check_output(['git','show',':'+p],cwd=G))==h,p
 assert not (E/'release-manifest.json').exists(),'Use explicit reviewed repair receipts rather than overwrite a freeze'
 (E/'release-manifest.json').write_text(json.dumps(m,indent=2)+'\n');print('FROZEN',len(m),H((E/'release-manifest.json').read_bytes()))
elif mode in ['source','deploy']:
 m,digest=verify_manifest();verdict=json.loads((E/'independent-verdict.json').read_text());assert verdict['verdict']=='ship' and verdict['manifestSha256']==digest
 local=json.loads((E/'coordinator-final-results.json').read_text());assert local['exit']==0 and local['counts']['tests']==local['counts']['pass'] and local['counts']['fail']==local['counts']['skipped']==0
 refs()
 if mode=='source':
  assert run(['gh','api','user','--jq','.login'])=='enkayz'
  repo=json.loads(run(['gh','repo','view','enkayz/system8-m365-tools','--json','nameWithOwner,isPrivate,viewerPermission']))
  assert repo['nameWithOwner']=='enkayz/system8-m365-tools' and repo['isPrivate'] is False and repo['viewerPermission']=='ADMIN'
  assert run(['git','rev-parse','HEAD'],G)==PARENT
  assert all(p in m for p in run(['git','diff','--cached','--name-only'],G).splitlines())
  assert not run(['git','diff','--name-only'],G),'No unstaged writes allowed'
  for p,h in m.items():assert H(subprocess.check_output(['git','show',':'+p],cwd=G))==h,p
  run(['git','diff','--cached','--check'],G)
  live_refs=run(['git','ls-remote','origin','refs/heads/'+BRANCH],G);assert not live_refs,'Batch branch must not already exist'
  refs();base=api('git/commits/'+PARENT)
  entries=[]
  for p in m:
   data=(G/p).read_bytes()
   try:text=data.decode('utf-8');use_blob=len(data)>100000
   except UnicodeDecodeError:text=None;use_blob=True
   if use_blob:
    blob=api('git/blobs','POST',{'content':base64.b64encode(data).decode('ascii'),'encoding':'base64'})
    entries.append({'path':p,'mode':'100644','type':'blob','sha':blob['sha']})
   else:entries.append({'path':p,'mode':'100644','type':'blob','content':text})
  tree=api('git/trees','POST',{'base_tree':base['tree']['sha'],'tree':entries})
  assert tree['sha']==run(['git','write-tree'],G)
  commit=api('git/commits','POST',{'message':'feat: add Site Estate Scanner on-demand tools','tree':tree['sha'],'parents':[PARENT]})
  assert [p['sha'] for p in commit['parents']]==[PARENT] and commit['tree']['sha']==tree['sha']
  refs();assert not run(['git','ls-remote','origin','refs/heads/'+BRANCH],G)
  api('git/refs','POST',{'ref':'refs/heads/'+BRANCH,'sha':commit['sha']})
  assert api('git/ref/heads/'+BRANCH)['object']['sha']==commit['sha'];refs();run(['git','fetch','origin'],G)
  assert run(['git','rev-parse','origin/'+BRANCH],G)==commit['sha']==api('branches/'+BRANCH)['commit']['sha']
  for p,h in m.items():assert H(subprocess.check_output(['git','show','origin/'+BRANCH+':'+p],cwd=G))==h,p
  assert run(['git','rev-parse','origin/'+BRANCH+'^{tree}'],G)==run(['git','write-tree'],G)
  run(['git','reset','--soft','origin/'+BRANCH],G);assert not run(['git','status','--porcelain'],G)
  (E/'github-publication.json').write_text(json.dumps({'status':'verified','commit':commit['sha'],'branch':BRANCH,'parent':PARENT,'mainPreserved':MAIN,'manifestSha256':digest,'pathsVerified':len(m)},indent=2));print('SOURCE_VERIFIED',commit['sha'])
 else:
  source=json.loads((E/'github-publication.json').read_text());assert source['status']=='verified' and source['manifestSha256']==digest
  assert api('git/ref/heads/'+BRANCH)['object']['sha']==source['commit'];assert not run(['git','status','--porcelain'],G)
  for p,h in m.items():assert H(subprocess.check_output(['git','show','origin/'+BRANCH+':'+p],cwd=G))==h,p
  before=json.loads((E/'baseline.json').read_text());base=pathlib.Path('/var/www/365.system8.com.au');active=pathlib.Path('/etc/nginx/sites-available/365.system8.com.au');link=base/'tools-current';temp=base/'tools-current.new-scanner20261207';release=base/f'tool-releases/scanner20261207-{digest[:12]}/public'
  assert active.read_bytes()==(E/'nginx-before.conf').read_bytes();assert str(link.resolve())==before['toolsTarget'] and str((base/'current').resolve())==before['dashboardTarget']
  assert not release.exists() and not temp.exists() and not temp.is_symlink()
  for p,h in before['oldPublic'].items():
   if p!='tools/index.html':assert H((G/'public'/p).read_bytes())==h,p
  run(['sudo','-n','nginx','-t','-c',str(E/'nginx-validation.conf')])
  run(['sudo','-n','install','-d','-m','0755','-o','www-data','-g','www-data',str(release)])
  for p,h in m.items():
   if not p.startswith('public/'):continue
   target=release/pathlib.Path(p).relative_to('public');run(['sudo','-n','install','-d','-m','0755','-o','www-data','-g','www-data',str(target.parent)]);run(['sudo','-n','install','-m','0644','-o','www-data','-g','www-data',str(G/p),str(target)]);assert H(target.read_bytes())==h,p
  rollback={'previousToolsTarget':before['toolsTarget'],'dashboardTarget':before['dashboardTarget'],'nginxBackup':str(E/'nginx-before.conf'),'activeNginx':str(active),'candidateRelease':str(release),'instructions':'Atomically restore tools-current to previousToolsTarget; restore nginxBackup to activeNginx; nginx -t then reload. Do not change dashboard current.'};(E/'rollback.json').write_text(json.dumps(rollback,indent=2));changed=False
  try:
   run(['sudo','-n','ln','-s',str(release),str(temp)]);run(['sudo','-n','mv','-T',str(temp),str(link)]);changed=True
   run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(G/'ops/365-tools.nginx.conf'),str(active)]);run(['sudo','-n','nginx','-t']);run(['sudo','-n','systemctl','reload','nginx'])
   time.sleep(1);checks=[]
   def fetch(path,expected=200,digest=None,method='GET'):
    try:res=urllib.request.urlopen(urllib.request.Request('https://365.system8.com.au'+path,method=method),timeout=30);body=res.read()
    except urllib.error.HTTPError as ex:res=ex;body=ex.read()
    assert res.status==expected,(path,res.status,expected)
    if digest:assert H(body)==digest,path
    for header in ['Content-Security-Policy','Strict-Transport-Security','X-Content-Type-Options','Referrer-Policy','Permissions-Policy']:assert res.headers.get(header),(path,header)
    assert not res.headers.get('Cross-Origin-Opener-Policy')
    checks.append({'path':path,'method':method,'status':res.status,'sha256':H(body),'headers':dict(res.headers)});return res
   for p,h in m.items():
    if p.startswith('public/'):
     res=fetch('/'+str(pathlib.Path(p).relative_to('public')),digest=h);assert res.headers.get_content_type()=={'.html':'text/html','.css':'text/css','.mjs':'application/javascript','.js':'application/javascript','.txt':'text/plain','.kql':'text/plain','.py':'text/plain','.wasm':'application/wasm','.zip':'application/zip','.json':'application/json'}[pathlib.Path(p).suffix],p
   all_slugs=sorted(p.parent.name for p in (G/'public/tools').glob('*/index.html'))
   assert len(SLUGS)==len(set(SLUGS))==2 and set(SLUGS).issubset(all_slugs)
   for slug in all_slugs:fetch('/tools/'+slug+'/')
   fetch('/tools/')
   for p,h in before['dashboardHttp'].items():fetch(p,digest=h)
   for p,h in before['dashboardFiles'].items():fetch('/'+p,digest=h)
   for p in ['/tools/site-estate-scanner-wasm/unknown.mjs','/tools/site-estate-scanner-wasm/.env','/tools/site-estate-scanner-wasm/vendor/unknown.wasm','/tools/site-estate-scanner-wasm/vendor/','/tools/site-estate-scanner/unknown.mjs','/.env','/api/health','/auth/login','/tools/.env','/tools/README.md','/tools/unknown/','/tools/copilot-config-shared/','/tools/copilot-agent-operations/unknown.mjs','/tools/copilot-auth-channel/source.py']:fetch(p,404)
   for slug in SLUGS:fetch('/tools/'+slug+'/?blocked=1',400);fetch('/tools/'+slug+'/',405,method='POST');fetch('/tools/'+slug+'/',method='HEAD')
   for p,h in before['dashboardFiles'].items():assert H((pathlib.Path(before['dashboardTarget'])/p).read_bytes())==h,p
   assert str((base/'current').resolve())==before['dashboardTarget'] and str(link.resolve())==str(release);assert H(active.read_bytes())==m['ops/365-tools.nginx.conf']
   for slug in SLUGS:
    direct=subprocess.check_output(['curl','--fail','--silent','--show-error','--noproxy','*','--resolve','365.system8.com.au:443:127.0.0.1','https://365.system8.com.au/tools/'+slug+'/']);assert H(direct)==m['public/tools/'+slug+'/index.html']
   live=suite('live','https://365.system8.com.au');assert live['counts']==local['counts']
   c={**live['counts'],'note':'live full suite (core/archive/browser for every tool incl. site-estate-scanner JS + Python WASM engines) run against HTTPS'}
   verify_manifest();(E/'production-after.json').write_text(json.dumps(checks,indent=2));(E/'deployment-result.json').write_text(json.dumps({'status':'verified','release':str(release),'manifestSha256':digest,'sourceCommit':source['commit'],'httpChecks':len(checks),'liveSuite':live['counts'],'liveChallenges':c,'dashboardUnchanged':True,'originAttributed':True,'slugs':SLUGS,'allToolPages':len(all_slugs),'tenantOperations':'none'},indent=2));print('PUBLISHED_VERIFIED',release,len(checks))
  except BaseException:
   if changed:
    if temp.is_symlink():run(['sudo','-n','unlink',str(temp)])
    run(['sudo','-n','ln','-s',before['toolsTarget'],str(temp)]);run(['sudo','-n','mv','-T',str(temp),str(link)]);run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(E/'nginx-before.conf'),str(active)]);run(['sudo','-n','nginx','-t']);run(['sudo','-n','systemctl','reload','nginx'])
   assert str(link.resolve())==before['toolsTarget'] and active.read_bytes()==(E/'nginx-before.conf').read_bytes();(E/'deployment-result.json').write_text(json.dumps({'status':'failed-rolled-back','releaseRetained':str(release)},indent=2));raise
else:raise ValueError('preflight, freeze, source or deploy required')