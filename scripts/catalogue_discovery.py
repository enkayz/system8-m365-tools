#!/usr/bin/env python3
"""Bounded, read-only discovery of public Microsoft 365 catalogue metadata.

A reachable readme is evidence of source availability, never of tenant acceptance.
Network failures retain prior records. Private/local development descriptions enter
only through an explicitly public registry; no private source text is scraped.
"""
from __future__ import annotations
import argparse
import copy
from datetime import datetime, timezone
from html.parser import HTMLParser
import ipaddress
import json
import re
import socket
import time
import urllib.error
import urllib.parse
import urllib.request

ORIGIN = 'https://365.system8.com.au'
TOOL_INDEX = ORIGIN + '/tools/'
COMMIT_URL = 'https://api.github.com/repos/enkayz/system8/commits/main'
REPO_RAW = 'https://raw.githubusercontent.com/enkayz/system8/'
MAX_BODY = 2 * 1024 * 1024
MAX_PAGES = 200
MAX_LINKS = 300
MAX_RECORDS = 2000
PUBLIC_FIELDS = {'id','name','category','group','purpose','version','checked_at','command','access','links','status','status_detail','notes','availability','attribution','link_health'}
PRIVATE_MARKERS = re.compile(r'[A-Za-z]:\\(?:Users|Windows|ProgramData|temp)\\|/Users/|/home/|/var/(?:www|log)/|127\.0\.0\.1|localhost|libfile_|file_000|page_[a-f0-9]{20}|appgdep_|appgprj_|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|(?:access_token|client_secret|password)\s*[:=]\s*[^\s]',re.I)
STATES = {'published':'Published','tested':'Preview','candidate':'Preview','planned':'Prepared','prepared':'Prepared','blocked':'Blocked','withdrawn':'Withdrawn','retired':'Withdrawn','source-available':'Source available'}


def _now(value=None):
    if value is None: value = datetime.now(timezone.utc)
    if isinstance(value,str): value = datetime.fromisoformat(value.replace('Z','+00:00'))
    if value.tzinfo is None: raise ValueError('now must have an explicit timezone')
    return value.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')


def _text(value, limit=2000):
    if not isinstance(value,str): raise ValueError('Text field is not a string')
    value = re.sub(r'\s+',' ',value).strip()
    if not value or len(value)>limit or PRIVATE_MARKERS.search(value) or any(ord(c)<32 for c in value): raise ValueError('Unsafe or oversized public text')
    return value


def public_url(value):
    """Check public URL syntax without resolving or contacting it."""
    if not isinstance(value,str) or len(value)>2048 or PRIVATE_MARKERS.search(value) or PRIVATE_MARKERS.search(urllib.parse.unquote(value)): raise ValueError('Unsafe public URL')
    u=urllib.parse.urlsplit(value)
    if u.scheme!='https' or not u.hostname or u.username or u.password or u.query or u.port not in (None,443): raise ValueError('Only ordinary HTTPS public URLs are supported')
    host=u.hostname.lower()
    if host.endswith(('.local','.internal','.localhost')) or '.' not in host: raise ValueError('Private/local hostname')
    try: ipaddress.ip_address(host)
    except ValueError: pass
    else: raise ValueError('IP-literal destinations are not allowed')
    if not re.fullmatch(r'[a-z0-9.-]+',host) or any(x in ('..','.') for x in urllib.parse.unquote(u.path).split('/')): raise ValueError('Malformed destination')
    if host in ('chatgpt.com','chat.openai.com') or host.endswith('.openai.com'): raise ValueError('Private document destinations are not public catalogue links')
    return urllib.parse.urlunsplit(('https',host,u.path or '/', '',u.fragment))


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        old=urllib.parse.urlsplit(request.full_url)
        new=urllib.parse.urlsplit(public_url(newurl))
        if old.hostname != new.hostname: raise ValueError('Cross-origin redirect requires explicit registration')
        _check_dns(new.hostname)
        return super().redirect_request(request,fp,code,msg,headers,newurl)


def probe_host_allowed(host):
    """Only established owner/provider DNS is contacted automatically.

    Other syntactically public URLs can be displayed after registration, but a
    registry entry cannot turn the refresher into an arbitrary URL probe.
    """
    host=host.lower().rstrip('.')
    exact={'365.system8.com.au','system8.com.au','github.com','raw.githubusercontent.com','api.github.com','learn.microsoft.com'}
    return host in exact or any(host.endswith(suffix) for suffix in ('.system8.com.au','.enkayz.chatgpt.site','.netlify.app'))


def _check_dns(host):
    infos=socket.getaddrinfo(host,443,type=socket.SOCK_STREAM)
    if not infos or any(not ipaddress.ip_address(x[4][0]).is_global for x in infos): raise ValueError('Destination resolves outside the public Internet')


def fetch_public(url, method='GET'):
    """Unauthenticated HTTPS fetch, no proxies, bounded response and strict redirects."""
    url=public_url(url)
    host=urllib.parse.urlsplit(url).hostname
    if not probe_host_allowed(host):raise ValueError('Unapproved automatic probe origin')
    _check_dns(host)
    request=urllib.request.Request(url,method=method,headers={'User-Agent':'System8-Catalogue-Refresh/1.0','Accept':'text/html,application/json,text/plain;q=0.9'})
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),_SafeRedirect())
    try: response=opener.open(request,timeout=15)
    except urllib.error.HTTPError as ex: response=ex
    with response:
        body=response.read(MAX_BODY+1) if method!='HEAD' else b''
        if len(body)>MAX_BODY: raise ValueError('Response exceeds catalogue metadata limit')
        return {'status':response.status,'url':response.url,'headers':dict(response.headers),'body':body}


def _response(fetch, url, method='GET'):
    url=public_url(url)
    if not probe_host_allowed(urllib.parse.urlsplit(url).hostname):raise ValueError('Unapproved automatic probe origin')
    response=fetch(url,method=method)
    if not isinstance(response,dict) or not isinstance(response.get('status'),int): raise ValueError('Malformed fetch response')
    final=public_url(response.get('url') or url)
    if urllib.parse.urlsplit(final).hostname != urllib.parse.urlsplit(url).hostname: raise ValueError('Cross-origin redirect requires explicit registration')
    body=response.get('body',b'')
    if isinstance(body,bytes):
        if len(body)>MAX_BODY: raise ValueError('Response exceeds catalogue metadata limit')
        body=body.decode('utf-8')
    if not isinstance(body,str) or len(body.encode())>MAX_BODY: raise ValueError('Malformed or oversized response')
    return dict(response,url=final,body=body)


class PublicPage(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.title='';self.heading='';self.description='';self.footer='';self.declared_version=None;self._footer=0;self.paragraphs=[];self.links=[];self._tag=None;self._link=None;self._paragraph=None;self._ignore=0;self._seen_heading=False
        self.feed(html)
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag in ('script','style'):self._ignore+=1
        if tag=='meta' and a.get('name','').lower()=='description':self.description=a.get('content','')
        if tag=='meta' and a.get('name','').lower() in ('version','application-version','software-version'):self.declared_version=a.get('content','')
        if tag=='footer':self._footer+=1
        if tag in ('title','h1'):self._tag=tag
        if tag=='h1':self._seen_heading=True
        if tag=='p' and self._seen_heading:self._paragraph=''
        if tag=='a':self._link={'href':a.get('href',''),'text':''}
    def handle_endtag(self,tag):
        if tag in ('script','style'):self._ignore=max(0,self._ignore-1)
        if tag=='footer':self._footer=max(0,self._footer-1)
        if tag==self._tag:self._tag=None
        if tag=='p' and self._paragraph is not None:
            self.paragraphs.append(self._paragraph);self._paragraph=None
        if tag=='a' and self._link is not None:
            self.links.append(self._link);self._link=None
    def handle_data(self,data):
        if self._ignore:return
        if self._footer:self.footer+=data
        if self._tag=='title':self.title+=data
        if self._tag=='h1':self.heading+=data
        if self._paragraph is not None:self._paragraph+=data
        if self._link is not None:self._link['text']+=data
    def name(self):return _text(re.sub(r'\s*[|·—–]\s*System\s*8.*$','',self.heading or self.title,flags=re.I),180)
    def version(self):
        if self.declared_version and re.fullmatch(r'v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?',self.declared_version):return self.declared_version.lstrip('v')
        pattern=r'(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)'
        match=re.search(r'\b(?:version\s*|v)'+pattern,self.footer,re.I)
        if match:return match.group(1)
        name=re.sub(r'\s+',' ',self.heading).strip()
        match=re.search(re.escape(name)+r'\s*(?:[·—–|]\s*)?'+pattern,self.footer,re.I) if name else None
        return match.group(1) if match else None
    def purpose(self):
        choices=[self.description]+self.paragraphs
        for p in choices:
            try: value=_text(p,1500)
            except ValueError:continue
            if len(value)>25:return value
        raise ValueError('No safe public purpose description')


def _tool_url(url):
    u=urllib.parse.urlsplit(public_url(url))
    m=re.fullmatch(r'/tools/([a-z0-9]+(?:-[a-z0-9]+)*)/(?:index\.html)?',u.path)
    return m.group(1) if u.hostname=='365.system8.com.au' and m else None


def _record(record):
    if not isinstance(record,dict) or set(record)-PUBLIC_FIELDS: raise ValueError('Record contains non-public fields')
    r=copy.deepcopy(record)
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,179}',r.get('id','')):raise ValueError('Invalid stable record ID')
    for k in ['name','category','group','purpose','version','status','status_detail','availability']:
        r[k]=_text(r[k],2000 if k in ('purpose','status_detail','availability') else 250)
    if r.get('command') is not None:r['command']=_text(r['command'],200)
    if r['access'] not in ('Public','Private / restricted'):raise ValueError('Unknown public access declaration')
    if not isinstance(r['links'],list) or len(r['links'])>12:raise ValueError('Invalid link list')
    for link in r['links']:
        if set(link)!={'label','url','access'}:raise ValueError('Unexpected link fields')
        link['label']=_text(link['label'],160);link['url']=public_url(link['url'])
        if link['access'] not in ('Public','Private / restricted') or (r['access']=='Private / restricted' and link['access']!='Private / restricted'):raise ValueError('Private link access is not labelled')
    if not r['links'] and 'unavailable publicly' not in r['availability']:raise ValueError('Missing explicit public unavailability')
    if not isinstance(r['notes'],list) or len(r['notes'])>20:raise ValueError('Invalid notes')
    r['notes']=[_text(x,2000) for x in r['notes']]
    if r.get('attribution'):r['attribution']=_text(r['attribution'],1000)
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',r.get('checked_at','')):raise ValueError('Invalid checked date')
    datetime.strptime(r['checked_at'],'%Y-%m-%d')
    if r.get('link_health'):
        h=r['link_health']
        if set(h)!={'state','checked_at','summary'} or h['state'] not in ('reachable','restricted','unavailable','unverified'):raise ValueError('Invalid link health')
        h['summary']=_text(h['summary'],400);h['checked_at']=_now(h['checked_at'])
    return r


def _semantic(record):
    r=copy.deepcopy(record);r.pop('checked_at',None)
    if r.get('link_health'):r['link_health'].pop('checked_at',None)
    return r


def _base_record(id,name,purpose,version,category,group,status,url,date):
    return {'id':id,'name':name,'category':category,'group':group,'purpose':purpose,'version':version,'checked_at':date,'command':None,'access':'Public','links':[{'label':'Open tool' if category=='Browser tool' else 'View source','url':url,'access':'Public'}],'status':status,'status_detail':'Public tool page available. Page presence does not establish functional or live tenant acceptance.' if status=='Published' else 'Public source is available; execution and live tenant acceptance are separate checks.','notes':['Discovered from declared public source metadata; no tenant assessment was performed by catalogue refresh.'],'availability':'Links point to the published tool, documentation, source or package indicated.'}


def _github_source(slug,entry):
    sha=entry.get('sourceCommit');branch=entry.get('sourceBranch');path=entry.get('sourcePath')
    ref=sha if isinstance(sha,str) and re.fullmatch(r'[a-f0-9]{40}',sha) else branch
    if not isinstance(ref,str) or not re.fullmatch(r'[A-Za-z0-9._/-]{1,150}',ref) or '..' in ref:return None
    if path!='public/tools/'+slug:return None
    return 'https://github.com/enkayz/system8-m365-tools/tree/'+ref+'/'+path


def discover_catalogue(existing, *, fetch=None, inventory=None, registry=None, now=None, check_links=True):
    """Return refreshed records and non-secret diagnostics; never publish or delete.

    ``existing`` is a public document or record list. ``inventory`` may be the
    private programme inventory, but only explicit name/version/state/source
    pointers are considered. ``registry`` accepts public-schema records only.
    Tests inject ``fetch(url, method='GET')`` to avoid all network operations.
    Link timestamps alone do not add an ID to ``changed_ids``.
    """
    fetch=fetch or fetch_public;stamp=_now(now);date=stamp[:10]
    source_rows=existing.get('records',[]) if isinstance(existing,dict) else existing
    if not isinstance(source_rows,list) or len(source_rows)>MAX_RECORDS:raise ValueError('Invalid existing catalogue')
    records={r['id']:_record(r) for r in source_rows}
    if len(records)!=len(source_rows):raise ValueError('Duplicate record IDs')
    baseline=copy.deepcopy(records);warnings=[];sources=[];cache={};deadline=time.monotonic()+120
    def obtain(url,method='GET',label='public source'):
        key=(url,method)
        if key not in cache:
            if len(cache)>=512 or time.monotonic()>deadline:
                cache[key]={'status':0,'url':url,'body':'','error':'DiscoveryBudget'}
                return cache[key]
            try:cache[key]=_response(fetch,url,method)
            except Exception as ex:cache[key]={'status':0,'url':url,'body':'','error':type(ex).__name__}
        r=cache[key]
        return r
    def warn(label,detail):warnings.append(label+': '+detail)
    registry_rows=registry.get('records',[]) if isinstance(registry,dict) else registry or []
    registry_ids=set()
    if not isinstance(registry_rows,list) or len(registry_rows)>MAX_RECORDS:raise ValueError('Invalid public registry')
    for item in registry_rows:
        try:r=_record(item)
        except (ValueError,KeyError,TypeError):warn('Public registry','An unsafe or incomplete entry was retained for operator review.');continue
        records[r['id']]=r
        registry_ids.add(r['id'])
    inv={}
    if inventory is not None:
        items=inventory.get('tools',[]) if isinstance(inventory,dict) else inventory
        if not isinstance(items,list):warn('Programme inventory','Invalid inventory ignored.')
        else:
            for item in items[:MAX_PAGES]:
                if isinstance(item,dict) and re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*',item.get('slug','')):inv[item['slug']]=item
    canonical_ids={}
    if check_links:
        for key,r in records.items():
            if r['category'] in ('Browser tool','Collection','Attributed source download') and r['links'] and _tool_url(r['links'][0]['url']):
                response=obtain(r['links'][0]['url'],method='HEAD')
                if response['status']==200:canonical_ids[response['url'].rstrip('/')]=key
    pending={TOOL_INDEX};visited=set();tools={}
    while pending and len(visited)<MAX_PAGES:
        url=sorted(pending)[0];pending.remove(url);visited.add(url)
        response=obtain(url,label='Tools archive')
        if response['status']!=200:
            warn('Tools archive' if url==TOOL_INDEX else 'Tool page', 'A public page could not be read; previous records remain unchanged.');continue
        try:page=PublicPage(response['body'])
        except Exception:warn('Tools archive','Invalid page ignored.');continue
        for link in page.links[:MAX_LINKS]:
            try:target=public_url(urllib.parse.urljoin(response['url'],link['href']));slug=_tool_url(target)
            except (ValueError,TypeError):continue
            if slug and target not in visited:pending.add(target)
        if url!=TOOL_INDEX:
            slug=_tool_url(response['url'])
            if slug:tools[slug]=(response,page)
    if pending:warn('Tools archive','Page discovery limit reached; remaining pages require the next review.')
    sources.append({'source':'tools_archive','ok':TOOL_INDEX in visited and cache.get((TOOL_INDEX,'GET'),{}).get('status')==200})
    # Include already recorded programme items not linked by the dated archive.
    for slug,entry in inv.items():
        try:url=public_url(entry.get('url',''));assert _tool_url(url)==slug
        except (ValueError,TypeError,AssertionError):continue
        if slug not in tools:
            response=obtain(url)
            if response['status']==200:
                tools[slug]=(response,PublicPage(response['body']))
    for slug,(response,page) in tools.items():
        entry=inv.get(slug,{})
        key=canonical_ids.get(response['url'].rstrip('/'),slug)
        # Canonical redirects keep the stable existing record identity.
        aliases=[k for k,r in records.items() if any(l['url'].rstrip('/')==response['url'].rstrip('/') for l in r['links'])]
        if key not in records and aliases:key=aliases[0]
        is_new=key not in records
        try:
            if is_new:
                name=page.name();purpose=page.purpose()
                imported=entry.get('kind') in ('imported','source-only')
                collection=bool(re.search(r'collection|tools\s*[·|]',page.title,re.I))
                category='Attributed source download' if imported else 'Collection' if collection else 'Browser tool'
                group='Earlier versions and attributed downloads' if imported else 'Sites and collections' if collection else 'Browser tools'
                version=page.version() or entry.get('version') or 'Not independently versioned'
                r=_base_record(key,name,purpose,_text(version,150),category,group,'Published',response['url'],date)
                if imported:r['notes']=['Redistributed source. Read the linked public page for original authorship, licence and prerequisites; no query execution was performed.']
            else:r=copy.deepcopy(records[key])
            if r['category'] in ('Browser tool','Collection','Attributed source download'):
                if page.version() or entry.get('version'):r['version']=_text(page.version() or entry['version'],150)
                # HTTP availability never changes an existing lifecycle. Only
                # explicit programme states can do that, and an explicitly
                # registered lifecycle outranks a possibly stale inventory row.
                declared=STATES.get(str(entry.get('state','')).lower())
                if key not in registry_ids and declared and declared!=r['status']:
                    r['status']=declared
                    r['status_detail']='The development programme records this item as '+declared.lower()+'. Page availability is not functional or live tenant acceptance.'
            source=_github_source(slug,entry)
            if not source:
                source=next((urllib.parse.urljoin(response['url'],l['href']) for l in page.links if re.match(r'^https://github\.com/enkayz/system8-m365-tools/(?:tree|blob)/',l['href'])),None)
            if source:
                source=public_url(source)
                previous_source=next((l['url'] for l in r['links'] if l['label']=='View source'),None)
                # Keep an already reviewed immutable pointer when a page merely
                # advertises its mutable branch and the release version did not
                # change. Explicit programme commit metadata still takes priority.
                if previous_source and re.search(r'/(?:tree|blob)/[a-f0-9]{40}/',previous_source) and not re.search(r'/(?:tree|blob)/[a-f0-9]{40}/',source) and not _github_source(slug,entry) and not is_new and r['version']==records[key]['version']:
                    if not check_links or obtain(previous_source,method='HEAD')['status'] in (200,204):source=previous_source
                r['links']=[l for l in r['links'] if l['label']!='View source']+[{'label':'View source','url':source,'access':'Public'}]
            if is_new:records[key]=_record(r)
            else:records[key]=_record(r)
        except (ValueError,KeyError,TypeError):warn('Tool metadata','Unsafe or incomplete metadata was ignored; prior entry retained.');continue
    # Pin all manifest/module source links to the observed public default-branch commit.
    commit=obtain(COMMIT_URL)
    sha=None
    if commit['status']==200:
        try:
            candidate=json.loads(commit['body'])['sha']
            if re.fullmatch(r'[a-f0-9]{40}',candidate):sha=candidate
        except (ValueError,KeyError,TypeError):pass
    ref=sha or 'main'
    manifest=obtain(REPO_RAW+ref+'/tools/s8/manifests/stable.json') if sha else {'status':0,'body':''}
    manifest_ok=False
    if manifest['status']==200:
        try:
            packages=json.loads(manifest['body'])['packages']
            if not isinstance(packages,list) or len(packages)>200:raise ValueError('Invalid package list')
            manifest_ok=True
            for package in packages:
                if not isinstance(package,dict):continue
                name=package.get('name','')
                if not re.fullmatch(r'm365(?:-[a-z0-9]+)*',name):continue
                try:
                    version=_text(package['version'],100)
                    if not re.fullmatch(r'\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?',version):raise ValueError('Invalid package version')
                    desc=_text(package['description'],1500);bundle=public_url(package['url'])
                    if not bundle.startswith(REPO_RAW):raise ValueError('Unrecognized distribution owner')
                    source='https://github.com/enkayz/system8/blob/'+ref+'/tools/s8/packages/'+name+'/README.md'
                    if name in records:r=copy.deepcopy(records[name]);r['version']=version
                    else:
                        readme=obtain(REPO_RAW+ref+'/tools/s8/packages/'+name+'/README.md')
                        heading=re.search(r'^#\s+(.+)$',readme['body'],re.M) if readme['status']==200 else None
                        title=_text(heading.group(1),180) if heading else name
                        r=_base_record(name,title,desc,version,'Microsoft 365 operator package','M365 operator packages','Source available',source,date)
                        r['notes']=['Individual package, shared module and distribution bundle versions are separate. Source or manifest presence does not establish native Windows or live tenant acceptance.']
                    # An existing withdrawal/preview must be changed explicitly, not by a URL check.
                    r['links']=[l for l in r['links'] if l['label']!='View source' and 'bundle' not in l['label'].lower()]
                    bundle_version=re.search(r'System8Packages-([^/]+)\.zip$',bundle)
                    label='Shared package bundle '+bundle_version.group(1) if bundle_version else 'Shared package bundle'
                    r['links'] += [{'label':'View source','url':source,'access':'Public'},{'label':label,'url':bundle,'access':'Public'}]
                    records[name]=_record(r)
                except (ValueError,KeyError,TypeError):warn('Package manifest','Unsafe or incomplete package metadata ignored.');continue
        except (ValueError,KeyError,TypeError):pass
    if not manifest_ok:warn('Package manifest','Manifest unavailable or invalid; previous packages retained.')
    sources.append({'source':'s8_package_manifest','ok':manifest_ok})
    module=obtain(REPO_RAW+ref+'/tools/s8/packages/_shared/S8.M365.psd1') if sha else {'status':0,'body':''}
    module_ok=False
    if module['status']==200 and 's8-m365-module' in records:
        match=re.search(r"ModuleVersion\s*=\s*['\"]([0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?)['\"]",module['body'])
        if match:
            module_ok=True
            r=records['s8-m365-module'];r['version']=match.group(1)
            r['links']=[dict(l,url='https://github.com/enkayz/system8/blob/'+ref+'/tools/s8/packages/_shared/S8.M365.psd1') if l['label']=='View source' else l for l in r['links']]
    if 's8-m365-module' in records:
        sources.append({'source':'s8_shared_module','ok':module_ok})
        if not module_ok:warn('Shared S8 module','Module version could not be verified; prior record retained.')
    # These original examples have known static website routes. Recover a
    # download only when its plaintext bytes equal the already linked immutable
    # public source; HTTP 200/SPA fallback alone never establishes a script.
    example_ids=('Install-S8.ps1','Get-S8LicenseCapacity.ps1','Export-S8LicenseAssignments.ps1','Export-S8PermissionManifest.ps1')
    for key in example_ids:
        if key not in records or key in registry_ids:continue
        r=records[key];url=ORIGIN+'/tools/s8-examples/'+key
        source=next((l['url'] for l in r['links'] if l['label']=='View source'),None)
        match=re.fullmatch(r'https://github\.com/(enkayz/system8-m365-tools)/blob/([a-f0-9]{40})/(.+\.ps1)',source or '')
        response=obtain(url)
        if not match:continue
        raw='https://raw.githubusercontent.com/'+match.group(1)+'/'+match.group(2)+'/'+match.group(3)
        source_response=obtain(raw) if response['status']==200 else None
        mime=next((v for k,v in response.get('headers',{}).items() if k.lower()=='content-type'),'')
        verified=response['status']==200 and source_response and source_response['status']==200 and response['body']==source_response['body'] and bool(response['body'].strip()) and 'text/html' not in mime.lower() and not response['body'].lstrip().lower().startswith(('<!doctype html','<html'))
        if verified:
            if r['status'] in ('Web download unavailable','Source available'):
                r['links']=[l for l in r['links'] if l['url']!=url]
                r['links'].insert(0,{'label':'Download PowerShell script','url':url,'access':'Public'})
                r['status']='Source available'
                r['status_detail']='Public script download matches its linked source. Native Windows and live tenant acceptance remain separate checks.'
        elif response['status'] in (404,410) or (response['status']==200 and source_response and source_response['status']==200):
            r['links']=[l for l in r['links'] if l['url']!=url]
            if key not in registry_ids and r['status'] in ('Web download unavailable','Source available'):
                was_unavailable=r['status']=='Web download unavailable'
                r['status']='Web download unavailable'
                if not (was_unavailable and response['status'] in (404,410)):
                    r['status_detail']='Source is published. The website download is unavailable or does not match the linked source; use the GitHub source.'
            if response['status']==200:warn('S8 example downloads','A website response did not match its linked script source.')
    if check_links:
        for r in records.values():
            if not r['links']:continue
            states=[]
            for link in r['links']:
                url=link['url'];response=obtain(url,method='HEAD')
                status=response['status']
                if status in (405,501):
                    response=obtain(url,method='GET');status=response['status']
                if status in (200,204):
                    state='reachable'
                    if response['url']!=url:link['url']=response['url']
                elif status in (401,403) and link['access']=='Private / restricted':state='restricted'
                elif status in (404,410):state='unavailable'
                else:state='unverified'
                states.append(state)
            if 'unavailable' in states:
                state='unavailable';summary=str(states.count(state))+' of '+str(len(states))+' catalogue links currently unavailable; lifecycle status is retained.'
            elif 'unverified' in states:
                state='unverified';summary='One or more links could not be verified in this refresh; prior lifecycle status is retained.'
            elif 'restricted' in states:
                state='restricted';summary='Restricted link access is expected; existing access is required.'
            else:state='reachable';summary='Catalogue links available.'
            r['link_health']={'state':state,'checked_at':stamp,'summary':summary}
    discovered_ids=sorted(set(records)-set(baseline))
    changed_ids=sorted(k for k in records if k in baseline and _semantic(records[k])!=_semantic(baseline[k]))
    for key in discovered_ids+changed_ids:records[key]['checked_at']=date
    link_counts={}
    for r in records.values():
        if r.get('link_health'):
            state=r['link_health']['state'];link_counts[state]=link_counts.get(state,0)+1
    if len(records)>MAX_RECORDS:raise ValueError('Catalogue record limit exceeded')
    result=[_record(r) for r in records.values()]
    return {'records':result,'summary':{'record_count':len(result),'discovered':len(discovered_ids),'changed':len(changed_ids),'sources':sources,'link_health_counts':link_counts,'checked_at':stamp},'warnings':list(dict.fromkeys(warnings)),'discovered_ids':discovered_ids,'changed_ids':changed_ids}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',required=True);parser.add_argument('--output',required=True)
    parser.add_argument('--inventory');parser.add_argument('--registry');parser.add_argument('--no-link-checks',action='store_true')
    args=parser.parse_args()
    from pathlib import Path
    load=lambda p:json.loads(Path(p).read_text()) if p else None
    result=discover_catalogue(load(args.input),inventory=load(args.inventory),registry=load(args.registry),check_links=not args.no_link_checks)
    Path(args.output).write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps(result['summary'],sort_keys=True))

if __name__=='__main__':main()
