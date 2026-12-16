#!/usr/bin/env python3
"""Prepare/review/apply one reversible static catalogue release on Rackmill.

Run on the existing origin as hermes. This helper does not alter DNS, TLS,
identity, application code, credentials or existing non-index asset bytes.
Prepare writes only its private receipt directory. Apply requires the exact
prepared plan digest, independent ship receipt and immutable public source.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

BASE = Path('/var/www/365.system8.com.au')
ACTIVE = Path('/etc/nginx/sites-available/365.system8.com.au')
ORIGIN = 'https://365.system8.com.au'
FILES = {'index.html':'text/html','catalogue.css':'text/css','catalogue.js':'application/javascript','catalogue.json':'application/json','catalogue.csv':'text/csv'}
BEGIN = '    # SYSTEM8-CATALOGUE-BEGIN\n'
END = '    # SYSTEM8-CATALOGUE-END\n'
H = lambda b: hashlib.sha256(b).hexdigest()

def run(argv, data=None):
    p = subprocess.run(argv, input=data, capture_output=True)
    if p.returncode:
        raise RuntimeError('Command failed: '+repr(argv)+'\n'+p.stderr.decode(errors='replace')[:2500])
    return p.stdout

def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, sort_keys=True)+'\n')

def resolved_link(path):
    if not path.is_symlink():
        assert not path.exists(), 'Expected absent path or managed symlink: '+str(path)
        return None
    result = path.resolve(strict=True)
    assert result.is_relative_to(BASE), 'Link escapes site root'
    return str(result)

def file_map(root):
    root = Path(root)
    result = {}
    for p in sorted(root.rglob('*')):
        assert not p.is_symlink(), 'Nested symlink requires explicit review: '+str(p)
        if p.is_file(): result[str(p.relative_to(root))] = H(p.read_bytes())
    return result

def nav_patch(body, label):
    marker = '<a href="/catalogue/" data-system8-catalogue="1">'+label+'</a>'
    text = body.decode('utf-8')
    if marker in text:
        assert text.count(marker) == 1
        return body
    assert '/catalogue/' not in text, 'An existing catalogue link needs reconciliation'
    assert text.count('</header>') == 1, 'Expected one existing header'
    return text.replace('</header>', marker+'</header>', 1).encode('utf-8')

def catalogue_block():
    root = str(BASE/'catalogue-current')
    lines = [BEGIN.rstrip('\n'), '    location = /catalogue { return 301 /catalogue/; }',
             '    location = /catalogue/ { root '+root+'; try_files /catalogue/index.html =404; }']
    for name, mime in FILES.items():
        ext = name.rsplit('.',1)[1]
        lines.append('    location = /catalogue/'+name+' { root '+root+'; types { '+mime+' '+ext+'; } try_files $uri =404; }')
    lines.append('    location = /catalogue/refresh.json { root '+str(BASE/'catalogue-refresh')+'; types { application/json json; } try_files /refresh.json =404; }')
    lines.append(END.rstrip('\n'))
    return '\n'.join(lines)+'\n'

def merge_config(old):
    text = old.decode('utf-8')
    block = catalogue_block()
    if BEGIN in text or END in text:
        assert text.count(BEGIN) == text.count(END) == 1
        start, stop = text.index(BEGIN), text.index(END)+len(END)
        existing = text[start:stop]
        legacy = ''.join(line for line in block.splitlines(keepends=True) if 'location = /catalogue/refresh.json' not in line)
        assert existing in (block, legacy), 'Existing catalogue route block differs'
        return (text[:start]+block+text[stop:]).encode('utf-8')
    assert not re.search(r'location\s+[^\n{]*\/catalogue', text), 'Existing unrecognized catalogue route'
    anchor = '    location / { return 404; }\n'
    assert text.count(anchor) == 1, 'Expected one HTTPS deny catchall'
    updated = text.replace(anchor, block+anchor, 1)
    assert updated.replace(block, '', 1) == text
    return updated.encode('utf-8')

def request(path, method='GET', direct=False):
    # curl validates the existing TLS certificate even for the origin-only probe.
    args = ['curl','--silent','--show-error','--noproxy','*','--max-time','20','--path-as-is','-D','-']
    args += ['--head'] if method == 'HEAD' else ['-X',method]
    if direct: args += ['--resolve','365.system8.com.au:443:127.0.0.1']
    raw = run(args+[ORIGIN+path])
    headers, body = raw.split(b'\r\n\r\n',1)
    if method == 'HEAD': body = b''
    lines = headers.decode('iso-8859-1').split('\r\n')
    status = int(lines[0].split()[1])
    parsed = dict((k.lower(),v.strip()) for k,v in (line.split(':',1) for line in lines[1:] if ':' in line))
    return status, parsed, body

def prepare(args):
    assets = Path(args.assets).resolve(strict=True)
    receipt = Path(args.receipt).resolve()
    assert receipt.is_relative_to(Path('/home/hermes/projects/system8-m365-daily-tools/receipts'))
    assert re.fullmatch(r'[a-f0-9]{40}', args.source_commit)
    hashes = {}
    for name in FILES:
        p = assets/name
        assert p.is_file() and not p.is_symlink()
        hashes[name] = H(p.read_bytes())
    if (receipt/'plan.json').exists():
        plan = json.loads((receipt/'plan.json').read_text())
        assert plan['assets'] == hashes and plan['sourceCommit'] == args.source_commit and plan['navigation'] == args.navigation
        print('PLAN_EXISTS', H((receipt/'plan.json').read_bytes()))
        return
    receipt.mkdir(mode=0o700, parents=True, exist_ok=False)
    os.chmod(receipt,0o700)
    current, tools = resolved_link(BASE/'current'), resolved_link(BASE/'tools-current')
    assert current and tools
    assert Path(current).is_relative_to(BASE/'releases')
    assert Path(tools).is_relative_to(BASE/'tool-releases')
    old_catalogue = resolved_link(BASE/'catalogue-current')
    old_config = ACTIVE.read_bytes()
    new_config = merge_config(old_config)
    (receipt/'nginx-before.conf').write_bytes(old_config)
    (receipt/'nginx-candidate.conf').write_bytes(new_config)
    (receipt/'assets').mkdir(mode=0o700)
    for name in FILES: (receipt/'assets'/name).write_bytes((assets/name).read_bytes())
    dashboard_files, tools_files = file_map(current), file_map(tools)
    assert 'index.html' in dashboard_files and 'tools/index.html' in tools_files
    original_home = (Path(current)/'index.html').read_bytes()
    original_tools = (Path(tools)/'tools/index.html').read_bytes()
    home = nav_patch(original_home, 'Catalogue') if args.navigation else original_home
    tool_index = nav_patch(original_tools, 'Full catalogue and status') if args.navigation else original_tools
    (receipt/'home-before.html').write_bytes(original_home)
    (receipt/'tools-before.html').write_bytes(original_tools)
    (receipt/'home-candidate.html').write_bytes(home)
    (receipt/'tools-candidate.html').write_bytes(tool_index)
    digest = H(json.dumps({'assets':hashes,'home':H(home),'tools':H(tool_index),'nginx':H(new_config)}, sort_keys=True).encode())
    tag = '20261216-catalogue-'+digest[:12]
    after_home = str(BASE/'releases'/tag) if home != original_home else current
    after_tools = str(BASE/'tool-releases'/tag/'public') if tool_index != original_tools else tools
    after_catalogue = str(BASE/'catalogue-releases'/tag/'public')
    status, headers, body = request('/',direct=True)
    assert status == 200 and H(body) == dashboard_files['index.html']
    status2, _, body2 = request('/tools/',direct=True)
    assert status2 == 200 and H(body2) == tools_files['tools/index.html']
    redirect_status, redirect_headers, redirect_body = request('/redirect.html',direct=True)
    assert redirect_status == 200 and H(redirect_body) == dashboard_files['redirect.html']
    # Preserve every currently configured exact tools URL, including directory
    # aliases. Do not infer that unallowlisted files are publicly reachable.
    preserve_tools_http = {}
    for route in re.findall(r'location\s+=\s+(/tools/[^\s{]*)\s*\{',old_config.decode()):
        rel = route.lstrip('/') + ('index.html' if route.endswith('/') else '')
        if rel in tools_files and rel != 'tools/index.html': preserve_tools_http[route] = tools_files[rel]
    plan = {'schema':1,'sourceCommit':args.source_commit,'assets':hashes,'navigation':args.navigation,
            'releaseTag':tag,'before':{'current':current,'tools-current':tools,'catalogue-current':old_catalogue,
            'nginx':H(old_config)},'after':{'current':after_home,'tools-current':after_tools,
            'catalogue-current':after_catalogue,'nginx':H(new_config)},'dashboardFiles':dashboard_files,
            'toolsFiles':tools_files,'preserveToolsHttp':preserve_tools_http,'homeHash':H(home),'toolsIndexHash':H(tool_index),
            'redirectSecurityHeaders':{k:redirect_headers[k] for k in ['content-security-policy','referrer-policy','x-content-type-options','permissions-policy','strict-transport-security','cache-control','allow']},
            'securityHeaders':{k:headers[k] for k in ['content-security-policy','referrer-policy','x-content-type-options','permissions-policy','strict-transport-security','cache-control','allow']}}
    write_json(receipt/'plan.json',plan)
    print('PLAN_READY',H((receipt/'plan.json').read_bytes()))
    print('CHANGED_EXISTING_BYTES: homepage index and tools/index only' if args.navigation else 'CHANGED_EXISTING_BYTES: nginx exact catalogue routes only')

def replace_link(name, target):
    path = BASE/name
    temporary = BASE/(name+'.catalogue-next')
    assert not temporary.exists() and not temporary.is_symlink()
    run(['sudo','-n','ln','-s',target,str(temporary)])
    run(['sudo','-n','mv','-T',str(temporary),str(path)])

def install_file(source, target):
    run(['sudo','-n','install','-d','-m','0755',str(target.parent)])
    run(['sudo','-n','install','-m','0644','-o','www-data','-g','www-data',str(source),str(target)])

def verify_trees(receipt, plan, after):
    expected_home = dict(plan['dashboardFiles'])
    expected_tools = dict(plan['toolsFiles'])
    if after:
        expected_home['index.html'] = plan['homeHash']
        expected_tools['tools/index.html'] = plan['toolsIndexHash']
    state = plan['after'] if after else plan['before']
    assert file_map(state['current']) == expected_home, 'Dashboard tree differs'
    assert file_map(state['tools-current']) == expected_tools, 'Tools tree differs'

def verify_http(plan):
    checks = []
    def check(path, expected=200, digest=None, method='GET', mime=None, direct=False):
        status, headers, body = request(path,method,direct)
        assert status == expected, (path,method,status,expected)
        required_headers = plan['redirectSecurityHeaders'] if path == '/redirect.html' else plan['securityHeaders']
        for k,v in required_headers.items(): assert headers.get(k) == v, (path,k)
        assert 'cross-origin-opener-policy' not in headers
        if digest and method != 'HEAD': assert H(body) == digest, (path,'digest')
        if mime: assert headers.get('content-type','').split(';')[0] == mime, (path,'mime')
        checks.append({'path':path,'method':method,'status':status,'sha256':H(body),'originDirect':direct})
        return headers
    for name,mime in FILES.items():
        path = '/catalogue/'+name
        check(path,digest=plan['assets'][name],mime=mime)
        check(path,digest=plan['assets'][name],mime=mime,method='HEAD')
    check('/catalogue/',digest=plan['assets']['index.html'],mime='text/html')
    check('/catalogue/',digest=plan['assets']['index.html'],mime='text/html',direct=True)
    check('/catalogue/refresh.json',mime='application/json')
    redirect = check('/catalogue',expected=301)
    assert redirect.get('location') in ['/catalogue/',ORIGIN+'/catalogue/']
    check('/',digest=plan['homeHash'])
    check('/index.html',digest=plan['homeHash'])
    check('/tools/',digest=plan['toolsIndexHash'])
    check('/tools/index.html',digest=plan['toolsIndexHash'])
    # Root/auth/setup and every public existing tool asset remain exact bytes.
    for rel,digest in plan['dashboardFiles'].items():
        if rel in ['index.html']: continue
        if rel == 'redirect.html' or rel.startswith(('assets/','setup/')): check('/'+rel,digest=digest)
    for path,digest in plan['preserveToolsHttp'].items(): check(path,digest=digest)
    for path in ['/.env','/api/health','/catalogue/.env','/catalogue/README.md','/catalogue/unknown/','/catalogue/unknown.js','/catalogue/navigation/root/index.html']:
        check(path,expected=404)
    check('/catalogue/?blocked=1',expected=400)
    check('/catalogue/',expected=405,method='POST')
    return checks

def validate_source(plan, proof):
    assert proof['repository'] == 'enkayz/system8-m365-tools'
    assert proof['commit'] == plan['sourceCommit']
    assert set(proof['paths']) == set(FILES)
    for name,path in proof['paths'].items():
        assert path == 'public/catalogue/'+name
        url = 'https://raw.githubusercontent.com/'+proof['repository']+'/'+proof['commit']+'/'+path
        with urllib.request.urlopen(url,timeout=30) as response:
            assert response.status == 200 and H(response.read()) == plan['assets'][name], name

def apply(args):
    receipt = Path(args.receipt).resolve(strict=True)
    assert receipt.is_relative_to(Path('/home/hermes/projects/system8-m365-daily-tools/receipts'))
    assert H((receipt/'plan.json').read_bytes()) == args.plan_sha
    plan = json.loads((receipt/'plan.json').read_text())
    review = json.loads(Path(args.review).read_text())
    assert review['verdict'] == 'ship' and review['planSha256'] == args.plan_sha
    assert review['sourceCommit'] == plan['sourceCommit']
    validate_source(plan,json.loads(Path(args.source_proof).read_text()))
    for name,digest in plan['assets'].items(): assert H((receipt/'assets'/name).read_bytes()) == digest
    assert H((receipt/'nginx-before.conf').read_bytes()) == plan['before']['nginx']
    assert H((receipt/'nginx-candidate.conf').read_bytes()) == plan['after']['nginx']
    assert H((receipt/'home-candidate.html').read_bytes()) == plan['homeHash']
    assert H((receipt/'tools-candidate.html').read_bytes()) == plan['toolsIndexHash']
    for name in ['current','tools-current','catalogue-current']:
        assert resolved_link(BASE/name) in [plan['before'][name],plan['after'][name]], 'Concurrent link change: '+name
    assert H(ACTIVE.read_bytes()) in [plan['before']['nginx'],plan['after']['nginx']], 'Concurrent config change'
    entry_state = {name:resolved_link(BASE/name) for name in ['current','tools-current','catalogue-current']}
    entry_state['nginx'] = H(ACTIVE.read_bytes())
    if (receipt/'success.json').exists():
        assert all(resolved_link(BASE/k) == plan['after'][k] for k in ['current','tools-current','catalogue-current'])
        assert H(ACTIVE.read_bytes()) == plan['after']['nginx']
        verify_trees(receipt,plan,True)
        checks = verify_http(plan)
        print('ALREADY_PUBLISHED_VERIFIED',len(checks),args.plan_sha)
        return
    verify_trees(receipt,plan,False)
    release = Path(plan['after']['catalogue-current'])
    expected_release = {'catalogue/'+k:v for k,v in plan['assets'].items()}
    if release.exists(): assert file_map(release) == expected_release
    else:
        for name in FILES: install_file(receipt/'assets'/name,release/'catalogue'/name)
        assert file_map(release) == expected_release
    if plan['after']['current'] != plan['before']['current']:
        target = Path(plan['after']['current'])
        if not target.exists():
            run(['sudo','-n','cp','-a',plan['before']['current'],str(target)])
            install_file(receipt/'home-candidate.html',target/'index.html')
    if plan['after']['tools-current'] != plan['before']['tools-current']:
        target = Path(plan['after']['tools-current'])
        if not target.exists():
            run(['sudo','-n','install','-d','-m','0755',str(target.parent)])
            run(['sudo','-n','cp','-a',plan['before']['tools-current'],str(target)])
            install_file(receipt/'tools-candidate.html',target/'tools/index.html')
    verify_trees(receipt,plan,True)
    # Validate the candidate against all current sibling vhosts without replacing
    # the active site's configuration or widening its public allowlist.
    validate_dir = receipt/'nginx-validation-sites'
    validate_dir.mkdir(exist_ok=True)
    for p in Path('/etc/nginx/sites-enabled').iterdir():
        link = validate_dir/p.name
        destination = receipt/'nginx-candidate.conf' if p.resolve() == ACTIVE else p.resolve()
        if link.is_symlink(): assert link.resolve() == destination
        else: link.symlink_to(destination)
    main = Path('/etc/nginx/nginx.conf').read_text()
    needle = 'include /etc/nginx/sites-enabled/*;'
    assert main.count(needle) == 1
    validation_conf = receipt/'nginx-validation.conf'
    validation_conf.write_text(main.replace(needle,'include '+str(validate_dir)+'/*;'))
    run(['sudo','-n','nginx','-t','-c',str(validation_conf)])
    # Staging/source/network checks can take time. The programme lock excludes
    # normal publishers, but an external operator may not use it. Refuse drift
    # immediately before the first production promotion.
    assert H(ACTIVE.read_bytes()) == entry_state['nginx'], 'Config changed during staging'
    for name in ['current','tools-current','catalogue-current']:
        assert resolved_link(BASE/name) == entry_state[name], 'Link changed during staging: '+name
    verify_trees(receipt,plan,False)
    verify_trees(receipt,plan,True)
    try:
        for name in ['catalogue-current','current','tools-current']:
            if resolved_link(BASE/name) != plan['after'][name]: replace_link(name,plan['after'][name])
        # Atomic file promotion preserves ownership and allows exact backup restore.
        candidate = ACTIVE.with_name(ACTIVE.name+'.catalogue-next')
        assert not candidate.exists()
        run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(receipt/'nginx-candidate.conf'),str(candidate)])
        run(['sudo','-n','mv','-T',str(candidate),str(ACTIVE)])
        run(['sudo','-n','nginx','-t'])
        assert H(ACTIVE.read_bytes()) == plan['after']['nginx'], 'Config changed before reload'
        for name in ['current','tools-current','catalogue-current']:
            assert resolved_link(BASE/name) == plan['after'][name], 'Link changed before reload: '+name
        run(['sudo','-n','systemctl','reload','nginx'])
        # A graceful reload can briefly leave old workers serving the old page.
        for attempt in range(30):
            if request('/catalogue/')[0] == 200: break
            time.sleep(.2)
        checks = verify_http(plan)
        verify_trees(receipt,plan,True)
        assert all(resolved_link(BASE/k) == plan['after'][k] for k in ['current','tools-current','catalogue-current'])
        assert H(ACTIVE.read_bytes()) == plan['after']['nginx']
        write_json(receipt/'success.json',{'status':'published-and-byte-verified','planSha256':args.plan_sha,
                   'sourceCommit':plan['sourceCommit'],'checks':checks,'realTenantTests':'not run'})
        print('PUBLISHED_VERIFIED',len(checks),args.plan_sha)
    except BaseException:
        # Refuse to clobber an unrelated concurrent deployment during rollback.
        assert H(ACTIVE.read_bytes()) in [plan['before']['nginx'],plan['after']['nginx']]
        for name in ['current','tools-current','catalogue-current']:
            assert resolved_link(BASE/name) in [plan['before'][name],plan['after'][name]]
        run(['sudo','-n','install','-m','0644','-o','root','-g','root',str(receipt/'nginx-before.conf'),str(ACTIVE)])
        for name in ['current','tools-current','catalogue-current']:
            previous = plan['before'][name]
            if resolved_link(BASE/name) == previous: continue
            if previous is None: run(['sudo','-n','unlink',str(BASE/name)])
            else: replace_link(name,previous)
        run(['sudo','-n','nginx','-t'])
        run(['sudo','-n','systemctl','reload','nginx'])
        verify_trees(receipt,plan,False)
        write_json(receipt/'failed-rolled-back.json',{'status':'failed-rolled-back','planSha256':args.plan_sha})
        raise

def main():
    assert socket.gethostname() == 'rackmill', 'Run only on the established live origin'
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='mode',required=True)
    p = sub.add_parser('prepare')
    p.add_argument('--assets',required=True)
    p.add_argument('--receipt',required=True)
    p.add_argument('--source-commit',required=True)
    p.add_argument('--navigation',action='store_true')
    p = sub.add_parser('apply')
    p.add_argument('--receipt',required=True)
    p.add_argument('--plan-sha',required=True)
    p.add_argument('--review',required=True)
    p.add_argument('--source-proof',required=True)
    args = parser.parse_args()
    # Same lock used by the existing daily publisher; source and site mutations
    # cannot race a normal daily cycle while this process is active.
    with open('/home/hermes/projects/system8-m365-daily-tools/.programme.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        prepare(args) if args.mode == 'prepare' else apply(args)

if __name__ == '__main__': main()
