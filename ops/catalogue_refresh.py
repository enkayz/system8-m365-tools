#!/usr/bin/env python3
"""Deterministic catalogue reconciliation and catalogue-only atomic publication.

The installed engine is pinned source. It never executes discovered code, changes
tenant settings, edits nginx, or promotes dashboard/tools releases. A checked
public-data projection is the only input to the renderer and generated branch.
"""
from __future__ import annotations
import argparse
import copy
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import urllib.request
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from catalogue_discovery import discover_catalogue
from render_catalogue import validate_catalogue, write_catalogue

BASE = Path('/var/www/365.system8.com.au')
ORIGIN = 'https://365.system8.com.au'
REPO = 'enkayz/system8-m365-tools'
BRANCH = 'catalogue-auto-updates'
FILES = {'index.html':'text/html','catalogue.css':'text/css','catalogue.js':'application/javascript','catalogue.json':'application/json','catalogue.csv':'text/csv'}
H = lambda b: hashlib.sha256(b).hexdigest()

def timestamp(): return datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')

def read_json(path, default=None):
    if not path.exists(): return copy.deepcopy(default)
    if path.is_symlink() or path.stat().st_size > 16*1024*1024: raise ValueError('Unsafe metadata file')
    return json.loads(path.read_text(encoding='utf-8-sig'))

def atomic_json(path, value, mode=0o600):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    temp=path.with_name(path.name+'.next-'+str(os.getpid()))
    fd=os.open(temp,os.O_CREAT|os.O_EXCL|os.O_WRONLY,mode)
    try:
        os.fchmod(fd,mode)
        with os.fdopen(fd,'w') as stream:
            json.dump(value,stream,indent=2,ensure_ascii=False);stream.write('\n');stream.flush();os.fsync(stream.fileno())
        os.replace(temp,path)
        directory=os.open(path.parent,os.O_RDONLY)
        try:os.fsync(directory)
        finally:os.close(directory)
    finally:
        if temp.exists():temp.unlink()

def semantic_hash(data):
    data=validate_catalogue(data)
    for key in ('as_of','last_refreshed','last_changed','refresh_health'):data['metadata'].pop(key,None)
    for row in data['records']:
        row.pop('checked_at',None)
        if row.get('link_health'):row['link_health'].pop('checked_at',None)
    return H(json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())

def command(argv, payload=None):
    process=subprocess.run(argv,input=payload,capture_output=True)
    if process.returncode:raise RuntimeError('A publication command failed; retained last good release')
    return process.stdout

class GitHubPublisher:
    def __init__(self, bootstrap_commit):
        if not re.fullmatch('[a-f0-9]{40}',bootstrap_commit):raise ValueError('Pinned bootstrap commit required')
        self.bootstrap=bootstrap_commit
    def api(self, endpoint, method='GET', payload=None):
        args=['gh','api','repos/'+REPO+'/'+endpoint,'--method',method]
        body=None
        if payload is not None:args+=['--input','-'];body=json.dumps(payload).encode()
        return json.loads(command(args,body))
    def publish(self, assets, stamp):
        try:head=self.api('git/ref/heads/'+BRANCH)['object']['sha']
        except RuntimeError:
            # Branch creation is bounded to this updater's one generated branch.
            self.api('git/refs','POST',{'ref':'refs/heads/'+BRANCH,'sha':self.bootstrap})
            head=self.api('git/ref/heads/'+BRANCH)['object']['sha']
        base=self.api('git/commits/'+head)
        entries=[{'path':'public/catalogue/'+name,'mode':'100644','type':'blob','content':assets[name].decode('utf-8')} for name in sorted(FILES)]
        tree=self.api('git/trees','POST',{'base_tree':base['tree']['sha'],'tree':entries})
        sha=head
        if tree['sha']!=base['tree']['sha']:
            commit=self.api('git/commits','POST',{'message':'chore(catalogue): refresh public metadata '+stamp,'tree':tree['sha'],'parents':[head]})
            if self.api('git/ref/heads/'+BRANCH)['object']['sha']!=head:raise RuntimeError('Generated source branch changed concurrently')
            self.api('git/refs/heads/'+BRANCH,'PATCH',{'sha':commit['sha'],'force':False})
            if self.api('git/ref/heads/'+BRANCH)['object']['sha']!=commit['sha']:raise RuntimeError('Source publication not confirmed')
            sha=commit['sha']
        # Verify immutable source bytes, rather than trusting the API write.
        for name in FILES:
            request=urllib.request.Request('https://raw.githubusercontent.com/'+REPO+'/'+sha+'/public/catalogue/'+name,headers={'User-Agent':'System8-Catalogue-Refresh/1.0'})
            with urllib.request.urlopen(request,timeout=30) as response:
                if response.status!=200 or H(response.read(16*1024*1024))!=H(assets[name]):raise RuntimeError('Immutable generated source differs')
        return sha

class OriginPublisher:
    def __init__(self,journal=None):self.journal=Path(journal) if journal else None
    def current(self):
        link=BASE/'catalogue-current'
        if not link.is_symlink():raise RuntimeError('Existing catalogue release link required')
        target=link.resolve(strict=True)
        if not target.is_relative_to(BASE/'catalogue-releases'):raise RuntimeError('Unexpected catalogue target')
        return target
    def recover(self):
        if not self.journal or not self.journal.exists():return
        pending=read_json(self.journal)
        previous,target=Path(pending['previous']),Path(pending['target'])
        if not previous.is_relative_to(BASE/'catalogue-releases') or not target.is_relative_to(BASE/'catalogue-releases'):raise RuntimeError('Invalid recovery target')
        # An interrupted promotion was never accepted as verified. Restore its
        # retained baseline, then reconcile normally from that last-good state.
        if self.current()==target:
            temp=BASE/('catalogue-current.recover-'+str(os.getpid()))
            command(['sudo','-n','ln','-s',str(previous),str(temp)])
            command(['sudo','-n','mv','-T',str(temp),str(BASE/'catalogue-current')])
        elif self.current()!=previous:raise RuntimeError('A different publisher superseded the interrupted refresh')
        os.replace(self.journal,self.journal.with_name('promotion-recovered-'+str(time.time_ns())+'.json'))
    def promote(self, assets, previous, source_commit):
        digest=H(''.join(k+H(assets[k]) for k in sorted(FILES)).encode())
        target=BASE/'catalogue-releases'/('auto-'+digest[:20])/'public'
        for name in FILES:
            dest=target/'catalogue'/name
            if dest.exists():
                if dest.is_symlink() or H(dest.read_bytes())!=H(assets[name]):raise RuntimeError('Staged release differs')
            else:
                command(['sudo','-n','install','-d','-m','0755',str(dest.parent)])
                command(['sudo','-n','tee',str(dest)],assets[name])
                command(['sudo','-n','chmod','0644',str(dest)])
        if {p.name for p in (target/'catalogue').iterdir()}!=set(FILES):raise RuntimeError('Unexpected staged public file')
        if self.current()!=previous:raise RuntimeError('Catalogue changed during discovery')
        temp=BASE/('catalogue-current.auto-next-'+str(os.getpid()))
        if temp.exists() or temp.is_symlink():raise RuntimeError('Unreconciled promotion exists')
        command(['sudo','-n','ln','-s',str(target),str(temp)])
        if self.journal:atomic_json(self.journal,{'previous':str(previous),'target':str(target),'source_commit':source_commit})
        try:
            command(['sudo','-n','mv','-T',str(temp),str(BASE/'catalogue-current')])
            for name,mime in FILES.items():
                with urllib.request.urlopen(ORIGIN+'/catalogue/'+name,timeout=20) as response:
                    if response.status!=200 or response.headers.get_content_type()!=mime or H(response.read(16*1024*1024))!=H(assets[name]):raise RuntimeError('Live catalogue differs')
                    if response.headers.get('X-Content-Type-Options')!='nosniff' or not response.headers.get('Content-Security-Policy'):raise RuntimeError('Live security headers missing')
            if self.current()!=target:raise RuntimeError('Concurrent catalogue promotion')
        except BaseException:
            if self.current()==target:
                command(['sudo','-n','ln','-s',str(previous),str(temp)])
                command(['sudo','-n','mv','-T',str(temp),str(BASE/'catalogue-current')])
            raise
        if self.journal and self.journal.exists():os.replace(self.journal,self.journal.with_name('promotion-verified-'+source_commit+'.json'))
        return {'source_commit':source_commit,'public_tree':digest,'release':str(target)}

def public_health(state, stamp, outcome, detail, result=None):
    value={'schema':1,'state':outcome,'detail':detail,'last_checked_at':stamp,
           'last_success_at':state.get('last_success_at'),'last_changed_at':state.get('last_changed_at'),
           'record_count':state.get('record_count',0),'interval_minutes':15,
           'sources':state.get('source_coverage',[])}
    if result:
        value['record_count']=result['summary']['record_count']
        value['link_health_counts']=result['summary'].get('link_health_counts',{})
    return value

def complete_pending(state_dir, pending, source_publisher, origin, state, health_file=None):
    candidate=(state_dir/pending['candidate']).resolve(strict=True)
    if not candidate.is_relative_to((state_dir/'candidates').resolve()):raise ValueError('Pending candidate escaped state')
    assets={name:(candidate/name).read_bytes() for name in FILES}
    if any((candidate/name).is_symlink() or H(body)!=pending['hashes'][name] for name,body in assets.items()):raise ValueError('Pending candidate differs')
    validate_catalogue(json.loads(assets['catalogue.json']))
    current=origin.current()
    if str(current)!=pending['previous'] and any(H((current/'catalogue'/name).read_bytes())!=pending['hashes'][name] for name in FILES):raise RuntimeError('Catalogue changed outside pending publication')
    commit=source_publisher.publish(assets,pending['stamp'])
    receipt=copy.deepcopy(pending['receipt']);receipt.update(origin.promote(assets,current,commit));receipt['published']=True
    state.update(last_changed_at=pending['stamp'],last_success_at=timestamp(),record_count=receipt['record_count'],last_outcome=pending['outcome'],source_coverage=pending['coverage'])
    request_id='m365-catalogue-auto-'+commit[:24]
    report={'source':'rackmill-80f784608266','task_id':'m365-catalogue-auto-refresh','request_id':request_id,'phase':'checkpoint','agent':'catalogue-refresh',
            'summary':f'Automatic public catalogue refresh published {receipt["record_count"]} records; {len(receipt["added"])} added, {len(receipt["changed_ids"])} updated. Validated public schema, renderer and immutable source/live asset hashes; no tenant or application acceptance tests. Source coverage: {pending["outcome"]}.',
            'evidence':[ORIGIN+'/catalogue/','https://github.com/'+REPO+'/commit/'+commit]}
    atomic_json(state_dir/'soe-pending'/(request_id+'.json'),report)
    atomic_json(state_dir/'runs'/(commit+'.json'),receipt)
    atomic_json(state_dir/'state.json',state)
    if health_file:atomic_json(Path(health_file),public_health(state,pending['stamp'],pending['outcome'],pending['detail']),0o644)
    journal=state_dir/'pending-publication.json'
    if journal.exists():os.replace(journal,state_dir/('publication-completed-'+commit+'.json'))
    return receipt

def refresh(state_dir, inventory_path=None, *, publish=False, collector=discover_catalogue,
            source_publisher=None, origin=None, now=None, assets_dir=None, health_file=None):
    stamp=now or timestamp();state_dir=Path(state_dir);state_dir.mkdir(parents=True,exist_ok=True,mode=0o700)
    state=read_json(state_dir/'state.json',{})
    origin=origin or OriginPublisher(state_dir/'promotion.json')
    if hasattr(origin,'recover'):origin.recover()
    pending=read_json(state_dir/'pending-publication.json')
    if publish and pending:
        if source_publisher is None:raise RuntimeError('Verified source publisher is required')
        return complete_pending(state_dir,pending,source_publisher,origin,state,health_file)
    previous=origin.current()
    for name in ('catalogue.css','catalogue.js'):
        if H((previous/'catalogue'/name).read_bytes())!=H((Path(assets_dir or ROOT/'public/catalogue')/name).read_bytes()):raise RuntimeError('Catalogue interface changed; install the reviewed matching engine')
    baseline=validate_catalogue(read_json(previous/'catalogue/catalogue.json'))
    inventory=read_json(Path(inventory_path)) if inventory_path else None
    registry_path=state_dir.parent/'registry.json'
    registry=read_json(registry_path,{'records':[]})
    result=collector(baseline,inventory=inventory,registry=registry,now=stamp)
    data=copy.deepcopy(baseline);data['records']=result['records']
    data['metadata']['as_of']=datetime.fromisoformat(stamp.replace('Z','+00:00')).astimezone(ZoneInfo('Australia/Perth')).date().isoformat()
    data['metadata']['version_note']='Individual package versions, shared module versions and distribution bundle versions are recorded separately.'
    data=validate_catalogue(data)
    if not set(r['id'] for r in baseline['records']) <= set(r['id'] for r in data['records']):raise ValueError('Automatic refresh cannot remove existing entries')
    if len(data['records'])-len(baseline['records'])>100:raise ValueError('Unexpected discovery batch size')
    changed=semantic_hash(data)!=semantic_hash(baseline)
    failures=len(result['warnings'])+result['summary'].get('link_health_counts',{}).get('unverified',0)
    connected=read_json(state_dir/'connected-check.json',{})
    connected_ok=False;connected_checked=None
    try:
        if not isinstance(connected.get('checked_at'),str):raise ValueError('Invalid connected source time')
        parsed=datetime.fromisoformat(connected['checked_at'].replace('Z','+00:00'))
        if parsed.tzinfo is None:raise ValueError('Unzoned connected source time')
        connected_checked=parsed.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
        age=(datetime.fromisoformat(stamp.replace('Z','+00:00'))-parsed).total_seconds()
        connected_ok=connected.get('state')=='healthy' and 0<=age<=2*60*60
    except (KeyError,ValueError,TypeError):pass
    coverage=[{'source':x['source'],'state':'healthy' if x['ok'] else 'partial','checked_at':stamp} for x in result['summary']['sources']]
    coverage += [{'source':'Programme inventory','state':'healthy' if inventory is not None else 'missing','checked_at':stamp},
                 {'source':'Approved public metadata registry','state':'healthy' if registry_path.exists() else 'missing','checked_at':stamp},
                 {'source':'Connected Sites and local developments','state':'healthy' if connected_ok else 'stale','checked_at':connected_checked}]
    failures+=int(inventory is None)+int(not registry_path.exists())+int(not connected_ok)
    state['source_coverage']=coverage
    outcome='partial' if failures else 'healthy'
    detail='Some sources could not be verified; existing entries are retained.' if failures else 'Automatic discovery and link checks completed.'
    receipt={'checked_at':stamp,'changed':changed,'published':False,'record_count':len(data['records']),
             'added':result['discovered_ids'],'changed_ids':result['changed_ids'],'warnings':result['warnings']}
    if changed:
        health={'state':outcome,'detail':detail,'checked_sources':len(result['summary']['sources']),'failed_sources':sum(not x['ok'] for x in result['summary']['sources'])}
        candidate=state_dir/'candidates'/stamp.replace(':','').replace('-','')
        assets=write_catalogue(data,candidate,asset_dir=assets_dir or ROOT/'public/catalogue',refreshed_at=stamp,changed_at=stamp,refresh_health=health)
        if publish:
            if source_publisher is None:raise RuntimeError('Verified source publisher is required')
            pending={'stamp':stamp,'candidate':str(candidate.relative_to(state_dir)), 'previous':str(previous),
                     'hashes':{name:H(body) for name,body in assets.items()},'receipt':receipt,'outcome':outcome,'detail':detail,'coverage':coverage}
            atomic_json(state_dir/'pending-publication.json',pending)
            return complete_pending(state_dir,pending,source_publisher,origin,state,health_file)
    if publish:
        state.update(last_success_at=stamp,record_count=len(data['records']),last_outcome=outcome)
        atomic_json(state_dir/'state.json',state)
        if health_file:atomic_json(Path(health_file),public_health(state,stamp,outcome,detail,result),0o644)
    return receipt

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir',type=Path,required=True)
    parser.add_argument('--inventory',type=Path)
    parser.add_argument('--publish',action='store_true')
    parser.add_argument('--bootstrap-commit',default=None)
    parser.add_argument('--pending-reports',action='store_true')
    parser.add_argument('--ack-report')
    parser.add_argument('--record-connected-check',type=Path)
    args=parser.parse_args();state_dir=args.state_dir
    if args.record_connected_check:
        check=read_json(args.record_connected_check)
        if not isinstance(check,dict) or set(check)!={'checked_at','state'} or check['state'] not in ('healthy','partial'):raise ValueError('Bounded connected-source result required')
        parsed=datetime.fromisoformat(check['checked_at'].replace('Z','+00:00'))
        if parsed.tzinfo is None:raise ValueError('Aware check time required')
        atomic_json(state_dir/'connected-check.json',{'checked_at':parsed.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z'),'state':check['state']})
        print('CONNECTED_SOURCE_CHECK_RECORDED');return
    if args.pending_reports:
        print(json.dumps([read_json(p) for p in sorted((state_dir/'soe-pending').glob('*.json'))][:100]));return
    if args.ack_report:
        if not re.fullmatch(r'm365-catalogue-auto-[a-f0-9]{24}',args.ack_report):raise ValueError('Invalid report identity')
        p=state_dir/'soe-pending'/(args.ack_report+'.json')
        if p.exists():
            dest=state_dir/'soe-sent'/p.name;dest.parent.mkdir(parents=True,exist_ok=True,mode=0o700);os.replace(p,dest)
        print('REPORT_ACKNOWLEDGED');return
    config=read_json(state_dir.parent/'config.json',{})
    bootstrap=args.bootstrap_commit or config.get('bootstrap_commit')
    lock=state_dir.parent.parent/'.programme.lock'
    state_dir.mkdir(parents=True,exist_ok=True,mode=0o700)
    stamp=timestamp()
    def interrupted(signum,frame):raise RuntimeError('Refresh interrupted; retained recovery journal')
    signal.signal(signal.SIGTERM,interrupted)
    signal.signal(signal.SIGINT,interrupted)
    with lock.open('a') as stream:
        try:fcntl.flock(stream,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({'deferred':True,'reason':'A publisher is active; periodic reconciliation will retry.'}));return
        try:
            receipt=refresh(state_dir,args.inventory,publish=args.publish,source_publisher=GitHubPublisher(bootstrap) if args.publish else None,
                            health_file=BASE/'catalogue-refresh/refresh.json',now=stamp)
            print(json.dumps({k:v for k,v in receipt.items() if k not in ('release','warnings')}))
        except Exception as ex:
            state=read_json(state_dir/'state.json',{})
            if args.publish:atomic_json(BASE/'catalogue-refresh/refresh.json',public_health(state,stamp,'failed','Automatic refresh failed; the last good catalogue is retained.'),0o644)
            atomic_json(state_dir/'last-failure.json',{'checked_at':stamp,'error_type':type(ex).__name__,'last_good_retained':True})
            raise SystemExit('Catalogue refresh failed; last good catalogue retained ('+type(ex).__name__+').')

if __name__=='__main__':main()
