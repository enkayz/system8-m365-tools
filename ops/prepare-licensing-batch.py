"""Prepare isolated nginx validation and verify bounded baseline; no deployment."""
import hashlib,json,pathlib,subprocess,urllib.parse
R=pathlib.Path(__file__).resolve().parents[1]
if R.name.startswith('source-'):R=R.parent
E=R/'receipts/licensing-cost-batch-20261204';G=R/'source-licensing-cost-batch-20261204'
H=lambda b:hashlib.sha256(b).hexdigest()
b=json.loads((E/'baseline.json').read_text())
assert str(pathlib.Path('/var/www/365.system8.com.au/tools-current').resolve())==b['toolsTarget']
for p,h in b['oldPublic'].items():
 if p!='tools/index.html':assert H((G/'public'/p).read_bytes())==h,p
for p,h in b['dashboardFiles'].items():assert H((pathlib.Path(b['dashboardTarget'])/p).read_bytes())==h,p
active=pathlib.Path('/etc/nginx/sites-available/365.system8.com.au')
assert active.read_bytes()==(E/'nginx-before.conf').read_bytes()
for item in json.loads((R/'receipts/2026-11-19/import.json').read_text()):
 body=subprocess.check_output(['gh','api',f"repos/enkayz/Sentinel-Queries/contents/{urllib.parse.quote(item['source'])}?ref={item['commit']}",'-H','Accept: application/vnd.github.raw+json'])
 assert H(body)==item['sha256']==H((G/item['local']).read_bytes())
main=pathlib.Path('/etc/nginx/nginx.conf').read_text()
# Validate the candidate in the actual main context with unchanged other sites.
sites=pathlib.Path('/etc/nginx/sites-enabled')
includes=[]
for p in sorted(sites.iterdir()):
 includes.append('include '+str(G/'ops/365-tools.nginx.conf' if p.resolve()==active.resolve() else p)+';')
assert any(str(G/'ops/365-tools.nginx.conf') in x for x in includes)
assert 'include /etc/nginx/sites-enabled/*;' in main
candidate=main.replace('include /etc/nginx/sites-enabled/*;','\n'.join(includes))
(E/'nginx-validation.conf').write_text(candidate)
p=subprocess.run(['sudo','-n','nginx','-t','-c',str(E/'nginx-validation.conf')],capture_output=True,text=True)
(E/'nginx-validation.log').write_text(p.stdout+p.stderr)
assert p.returncode==0,p.stderr
(E/'provenance.json').write_text(json.dumps({'status':'verified','upstreamQueryAndMIT':'exact pinned receipt 2026-11-19 re-fetched and hashed','oldPublicPreserved':len(b['oldPublic'])-1,'dashboardFilesPreserved':len(b['dashboardFiles']),'nginxValidation':'passed'},indent=2))
print('BASELINE_CANDIDATE_VERIFIED')