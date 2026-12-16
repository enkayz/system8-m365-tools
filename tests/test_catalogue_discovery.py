import copy
import importlib.util
import json
import io
from unittest.mock import patch
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('catalogue_discovery',Path(__file__).resolve().parents[1]/'scripts/catalogue_discovery.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
NOW='2026-12-17T01:23:00Z'
SHA='a'*40
BASE=m.REPO_RAW+SHA
BUNDLE=m.REPO_RAW+('b'*40)+'/tools/s8/releases/System8Packages-2.0.0.zip'


def record(id='existing', *, category='Browser tool',status='Published',access='Public',url=None):
    return {'id':id,'name':'Existing tool','category':category,'group':'Browser tools','purpose':'Reviews supplied Microsoft 365 metadata in the browser.','version':'1.0.0','checked_at':'2026-12-16','command':None,'access':access,'links':[{'label':'Open tool','url':url or m.ORIGIN+'/tools/'+id+'/','access':access}],'status':status,'status_detail':'Prior evidence and acceptance limits remain recorded.','notes':['No live tenant acceptance was established.'],'availability':'Private or restricted access required; this catalogue does not grant access.' if access!='Public' else 'Links point to the declared published tool or source.'}


class Fake:
    def __init__(self, routes=None, packages=None):
        self.calls=[]
        self.routes={m.TOOL_INDEX:{'status':200,'body':'<title>Tools</title>'},m.COMMIT_URL:{'status':200,'body':json.dumps({'sha':SHA})},BASE+'/tools/s8/manifests/stable.json':{'status':200,'body':json.dumps({'packages':packages or []})}}
        self.routes.update(routes or {})
    def __call__(self,url,method='GET'):
        self.calls.append((url,method))
        value=self.routes.get((url,method),self.routes.get(url,{'status':404,'body':''}))
        if isinstance(value,Exception):raise value
        if isinstance(value,str):value={'status':200,'body':value}
        return dict(value,url=value.get('url',url))


class Discovery(unittest.TestCase):
    def test_new_public_tool_is_added_from_index_and_page(self):
        url=m.ORIGIN+'/tools/new-review/'
        fake=Fake({m.TOOL_INDEX:'<a href="./new-review/">New Review</a>',url:'<title>New Review | System8</title><h1>New Review</h1><p>Compare supplied licence inventories and download a review packet.</p><footer>Version 2.1.0</footer>'})
        result=m.discover_catalogue([],fetch=fake,now=NOW,check_links=False)
        self.assertEqual(result['discovered_ids'],['new-review'])
        r=result['records'][0]
        self.assertEqual(r['category'],'Browser tool');self.assertEqual(r['version'],'2.1.0');self.assertEqual(r['status'],'Published')
        self.assertEqual(r['links'][0]['url'],url);self.assertIn('supplied licence',r['purpose'])
    def test_existing_tool_version_refreshes_from_its_footer_without_inventory(self):
        old=record();url=old['links'][0]['url']
        fake=Fake({m.TOOL_INDEX:'<a href="./existing/">Existing tool</a>',url:'<h1>Existing tool</h1><p>Review supplied Microsoft 365 metadata in this browser.</p><footer>Pyodide 0.27.7 · Existing tool · Version 2.4.0 · System8</footer>'})
        result=m.discover_catalogue([old],fetch=fake,now=NOW,check_links=False)
        self.assertEqual(result['records'][0]['version'],'2.4.0')
        self.assertEqual(result['changed_ids'],['existing'])
    def test_recursive_collection_is_distinguished_from_functional_tool(self):
        collection=m.ORIGIN+'/tools/agent-suite/';tool=m.ORIGIN+'/tools/agent-review/'
        fake=Fake({m.TOOL_INDEX:'<a href="./agent-suite/">Suite</a>',collection:'<title>Agent collection</title><h1>Agent collection</h1><p>Collection of public tools for agent configuration review.</p><a href="../agent-review/">Agent Review</a>',tool:'<h1>Agent review</h1><p>Review declared agent configuration without connecting to a tenant.</p>'})
        result=m.discover_catalogue([],fetch=fake,now=NOW,check_links=False)
        rows={r['id']:r for r in result['records']}
        self.assertEqual(rows['agent-suite']['category'],'Collection');self.assertEqual(rows['agent-review']['category'],'Browser tool')
    def test_new_and_updated_manifest_packages_use_versions_and_current_source(self):
        p=lambda name,ver:{'name':name,'version':ver,'description':'Read-only Microsoft 365 configuration review from supplied evidence.','url':BUNDLE}
        old=record('m365-existing',category='Microsoft 365 operator package',status='Source available',url='https://github.com/enkayz/system8/blob/'+('c'*40)+'/tools/s8/packages/m365-existing/README.md')
        old['version']='1.0.0';old['links'][0]['label']='View source'
        fake=Fake({BASE+'/tools/s8/packages/m365-new/README.md':'# New M365 Assessment\n\nA review package.'},packages=[p('m365-existing','1.2.0'),p('m365-new','1.0.0')])
        result=m.discover_catalogue([old],fetch=fake,now=NOW,check_links=False);rows={r['id']:r for r in result['records']}
        self.assertEqual(result['discovered_ids'],['m365-new']);self.assertEqual(rows['m365-existing']['version'],'1.2.0')
        self.assertEqual(rows['m365-new']['name'],'New M365 Assessment');self.assertEqual(rows['m365-new']['status'],'Source available')
        self.assertTrue(any(SHA in x['url'] for x in rows['m365-existing']['links']));self.assertTrue(any(x['url']==BUNDLE for x in rows['m365-new']['links']))
    def test_source_failure_retains_records_and_versions(self):
        old=record('m365-existing',category='Microsoft 365 operator package',status='Source available')
        fake=Fake({m.TOOL_INDEX:TimeoutError(),m.COMMIT_URL:{'status':429,'body':''}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW,check_links=False)
        self.assertEqual(result['records'],[old]);self.assertTrue(result['warnings']);self.assertFalse(result['summary']['sources'][1]['ok'])
    def test_mutable_page_source_does_not_replace_unchanged_immutable_source(self):
        r=record();url=r['links'][0]['url'];source='https://github.com/enkayz/system8-m365-tools/tree/'+SHA+'/public/tools/existing'
        r['links'].append({'label':'View source','url':source,'access':'Public'})
        fake=Fake({m.TOOL_INDEX:'<a href="./existing/">Existing</a>',url:'<h1>Existing tool</h1><p>Review supplied Microsoft 365 metadata in this browser.</p><a href="https://github.com/enkayz/system8-m365-tools/tree/main/public/tools/existing">Source</a><footer>Version 1.0.0</footer>',source:{'status':200,'body':''}})
        result=m.discover_catalogue([r],fetch=fake,now=NOW,check_links=False)
        self.assertEqual(result['records'][0]['links'][1]['url'],source)
        self.assertEqual(result['changed_ids'],[])
    def test_private_401_is_restricted_without_changing_publication_status(self):
        url='https://private-demo.enkayz.chatgpt.site/'
        old=record('private',category='Private Site/source',access='Private / restricted',url=url)
        fake=Fake({url:{'status':401,'body':'secret/private response must not be scraped'}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        r=result['records'][0];self.assertEqual(r['status'],'Published');self.assertEqual(r['link_health']['state'],'restricted')
        self.assertNotIn('secret/private',json.dumps(result));self.assertIn((url,'HEAD'),fake.calls);self.assertNotIn((url,'GET'),fake.calls)
    def test_http200_never_changes_existing_tool_lifecycle_or_detail(self):
        url=m.ORIGIN+'/tools/existing/'
        page='<h1>Existing tool</h1><p>Review supplied metadata in the browser without a tenant connection.</p><footer>Version 1.0.0</footer>'
        fake=Fake({m.TOOL_INDEX:'<a href="./existing/">Existing tool</a>',url:page})
        for state in ['Maintenance','Source available','Earlier version','Web download unavailable','Withdrawn']:
            with self.subTest(state=state):
                old=record(status=state)
                result=m.discover_catalogue([old],fetch=fake,now=NOW)
                self.assertEqual(result['records'][0]['status'],state)
                self.assertEqual(result['records'][0]['status_detail'],old['status_detail'])
                self.assertEqual(result['records'][0]['link_health']['state'],'reachable')
    def test_registry_blocked_lifecycle_wins_over_stale_published_inventory(self):
        old=record();url=old['links'][0]['url'];registered=copy.deepcopy(old)
        registered['status']='Blocked';registered['status_detail']='Explicitly blocked pending owner acceptance.'
        inventory={'tools':[{'slug':'existing','name':'Existing tool','state':'published','version':'1.0.0','url':url,'publishedDate':'2026-12-15'}]}
        fake=Fake({url:'<h1>Existing tool</h1><p>Review supplied metadata without live tenant access.</p>'})
        result=m.discover_catalogue([old],fetch=fake,registry=[registered],inventory=inventory,now=NOW)
        self.assertEqual(result['records'][0]['status'],'Blocked')
        self.assertEqual(result['records'][0]['status_detail'],registered['status_detail'])
    def test_all_declared_inventory_states_can_update_lifecycle(self):
        for declared,expected in m.STATES.items():
            with self.subTest(declared=declared):
                old=record(status='Maintenance');url=old['links'][0]['url']
                inventory={'tools':[{'slug':'existing','version':'1.0.0','state':declared,'url':url}]}
                fake=Fake({url:'<h1>Existing tool</h1><p>Review supplied metadata without live tenant access.</p>'})
                result=m.discover_catalogue([old],fetch=fake,inventory=inventory,now=NOW,check_links=False)
                self.assertEqual(result['records'][0]['status'],expected)
    def test_unchanged_inventory_state_preserves_curated_status_detail(self):
        old=record();url=old['links'][0]['url']
        inventory={'tools':[{'slug':'existing','version':'1.0.0','state':'published','url':url}]}
        fake=Fake({url:'<h1>Existing tool</h1><p>Review supplied metadata without live tenant access.</p>'})
        result=m.discover_catalogue([old],fetch=fake,inventory=inventory,now=NOW,check_links=False)
        self.assertEqual(result['records'][0],old)
        self.assertEqual(result['changed_ids'],[])
    def test_source_readme_http_200_never_promotes_withdrawn_or_source_available(self):
        url='https://github.com/enkayz/system8/blob/main/README.md'
        old=record('desktop',category='Windows desktop front end',status='Withdrawn',url=url)
        available=record('module',category='Shared PowerShell module',status='Source available',url=url)
        fake=Fake({url:{'status':200,'body':'README'}})
        result=m.discover_catalogue([old,available],fetch=fake,now=NOW)
        self.assertEqual([r['status'] for r in result['records']],['Withdrawn','Source available'])
        self.assertTrue(all(r['link_health']['state']=='reachable' for r in result['records']))
    def test_rate_limit_retains_lifecycle_and_reports_unverified_link(self):
        old=record();fake=Fake({old['links'][0]['url']:{'status':429,'body':''}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        r=result['records'][0];self.assertEqual(r['status'],'Published');self.assertEqual(r['link_health']['state'],'unverified')
        self.assertEqual(r['status_detail'],old['status_detail'])
    def test_same_origin_redirect_updates_link_without_duplicate_record(self):
        old=record('old-name');oldurl=old['links'][0]['url'];newurl=m.ORIGIN+'/tools/new-name/'
        fake=Fake({m.TOOL_INDEX:'<a href="./new-name/">New name</a>',oldurl:{'status':200,'url':newurl,'body':'<h1>New name</h1><p>Review declared Microsoft 365 metadata using supplied inputs.</p>'},newurl:'<h1>New name</h1><p>Review declared Microsoft 365 metadata using supplied inputs.</p>'})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        self.assertEqual(result['discovered_ids'],[]);self.assertEqual(len(result['records']),1)
        self.assertEqual(result['records'][0]['id'],'old-name');self.assertEqual(result['records'][0]['links'][0]['url'],newurl)
    def test_cross_origin_redirect_is_rejected(self):
        old=record();fake=Fake({old['links'][0]['url']:{'status':200,'url':'https://unexpected.example/path','body':''}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        self.assertEqual(result['records'][0]['links'][0]['url'],old['links'][0]['url']);self.assertEqual(result['records'][0]['link_health']['state'],'unverified')
    def test_404_is_link_unavailable_not_withdrawal(self):
        old=record();result=m.discover_catalogue([old],fetch=Fake(),now=NOW)
        self.assertEqual(result['records'][0]['status'],'Published');self.assertEqual(result['records'][0]['link_health']['state'],'unavailable')
    def test_secondary_download_link_failure_is_not_hidden_by_readme_success(self):
        url='https://github.com/enkayz/system8/blob/main/README.md'
        r=record('custom-package',category='Shared module',status='Source available',url=url)
        r['links'].append({'label':'Download bundle','url':BUNDLE,'access':'Public'})
        fake=Fake({url:{'status':200,'body':'Readme'},BUNDLE:{'status':404,'body':''}})
        result=m.discover_catalogue([r],fetch=fake,now=NOW)
        self.assertEqual(result['records'][0]['status'],'Source available')
        self.assertEqual(result['records'][0]['link_health']['state'],'unavailable')
        self.assertIn('1 of 2',result['records'][0]['link_health']['summary'])
    def test_timestamp_only_refresh_is_not_a_semantic_change(self):
        old=record(category='Shared PowerShell module');url=old['links'][0]['url'];fake=Fake({url:{'status':200,'body':''}})
        first=m.discover_catalogue([old],fetch=fake,now=NOW)
        second=m.discover_catalogue(first['records'],fetch=fake,now='2026-12-17T02:23:00Z')
        self.assertEqual(second['changed_ids'],[]);self.assertEqual(second['records'][0]['link_health']['checked_at'],'2026-12-17T02:23:00Z')
    def test_inventory_does_not_export_private_operating_fields(self):
        url=m.ORIGIN+'/tools/new-review/'
        inventory={'tools':[{'slug':'new-review','name':'New Review','version':'1.1.0','state':'published','url':url,'sourcePath':'public/tools/new-review','sourceCommit':'d'*40,'limits':'/home/private secret','sourceCheckout':'/home/private','localTests':'private transcript'}]}
        fake=Fake({url:'<h1>New Review</h1><p>Review supplied licence metadata and export a comparison worksheet.</p>'})
        result=m.discover_catalogue([],fetch=fake,inventory=inventory,now=NOW,check_links=False)
        self.assertEqual(result['records'][0]['version'],'1.1.0');self.assertNotIn('/home/private',json.dumps(result));self.assertNotIn('private transcript',json.dumps(result))
        self.assertTrue(any('d'*40 in l['url'] for l in result['records'][0]['links']))
    def test_malicious_public_metadata_is_ignored(self):
        url=m.ORIGIN+'/tools/bad-review/'
        bad=record('leak');bad['purpose']='Read /home/private/customer.csv before using this tool.'
        fake=Fake({m.TOOL_INDEX:'<a href="./bad-review/">Bad</a>',url:'<h1>Bad</h1><p>Read /Users/person/private/tenant.json for this assessment.</p>'},packages=[{'name':'m365-malicious','version':'1.0.0','description':'Read a tenant export.','url':'http://169.254.169.254/metadata'}])
        result=m.discover_catalogue([],fetch=fake,registry=[bad],now=NOW,check_links=False)
        self.assertEqual(result['records'],[]);self.assertTrue(result['warnings']);self.assertNotIn('/Users/person',json.dumps(result))
    def test_public_registry_can_add_a_private_prepared_pack_without_source_scraping(self):
        r=record('prepared',category='Development pack',status='Prepared',access='Private / restricted');r['links']=[];r['availability']='Private source/package; download unavailable publicly.'
        result=m.discover_catalogue([],fetch=Fake(),registry={'records':[r]},now=NOW)
        expected=copy.deepcopy(r);expected['checked_at']=NOW[:10]
        self.assertEqual(result['records'],[expected]);self.assertEqual(result['discovered_ids'],['prepared'])
    def test_dns_private_or_ip_literal_destinations_are_rejected(self):
        for url in ['https://127.0.0.1/','https://169.254.169.254/','https://localhost/x','https://example.internal/','https://example.com/?token=secret','http://example.com/','https://user:pass@example.com/','https://chatgpt.com/library','https://example.com/%2FUsers%2Fnk%2Fprivate']:
            with self.subTest(url=url),self.assertRaises(ValueError):m.public_url(url)
    def test_unknown_registered_public_host_is_not_contacted(self):
        with patch.object(m.socket,'getaddrinfo') as dns,patch.object(m.urllib.request,'build_opener') as opener:
            with self.assertRaises(ValueError):m.fetch_public('https://unapproved.example/tool/')
            dns.assert_not_called();opener.assert_not_called()
        self.assertEqual(m.public_url('https://unapproved.example/tool/'),'https://unapproved.example/tool/')
        fake=Fake({'https://unapproved.example/tool/':{'status':200,'body':''}})
        result=m.discover_catalogue([record(category='Related website',url='https://unapproved.example/tool/')],fetch=fake,now=NOW)
        self.assertEqual(result['records'][0]['link_health']['state'],'unverified')
        self.assertNotIn(('https://unapproved.example/tool/','HEAD'),fake.calls)
        for host in ['github.com.evil.example','system8.com.au.evil.example','evilnetlify.app']:
            self.assertFalse(m.probe_host_allowed(host))
    def test_trusted_provider_fetch_still_checks_dns_and_uses_no_proxy_or_credentials(self):
        response=io.BytesIO(b'public metadata');response.status=200;response.url='https://github.com/enkayz/system8';response.headers={'Content-Type':'text/plain'}
        class Opener:
            def open(self,request,timeout):
                self.request=request
                return response
        opened=Opener()
        public=[(m.socket.AF_INET,m.socket.SOCK_STREAM,6,'',('8.8.8.8',443))]
        with patch.object(m.socket,'getaddrinfo',return_value=public) as dns,patch.object(m.urllib.request,'build_opener',return_value=opened) as factory:
            result=m.fetch_public(response.url)
            dns.assert_called_once();self.assertEqual(result['status'],200)
            self.assertNotIn('Authorization',opened.request.headers)
            self.assertEqual(factory.call_args.args[0].proxies,{})
        for host in ['365.system8.com.au','demo.system8.com.au','private.enkayz.chatgpt.site','demo.netlify.app','learn.microsoft.com']:
            self.assertTrue(m.probe_host_allowed(host))
    def test_s8_script_download_recovers_only_when_exact_source_matches(self):
        key='Get-S8LicenseCapacity.ps1';url=m.ORIGIN+'/tools/s8-examples/'+key;path='public/tools/s8-examples/'+key
        source='https://github.com/enkayz/system8-m365-tools/blob/'+SHA+'/'+path;raw='https://raw.githubusercontent.com/enkayz/system8-m365-tools/'+SHA+'/'+path
        old=record(key,category='PowerShell script',status='Web download unavailable',url=source);old['links'][0]['label']='View source'
        script='# PowerShell assessment\nGet-S8Data\n'
        fake=Fake({url:{'status':200,'body':script,'headers':{'Content-Type':'text/plain'}},raw:script,source:{'status':200,'body':''}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        r=result['records'][0];self.assertEqual(r['status'],'Source available');self.assertEqual(r['links'][0]['url'],url)
        self.assertNotEqual(r['status'],'Published')
    def test_s8_html_fallback_is_never_a_script_download(self):
        key='Install-S8.ps1';url=m.ORIGIN+'/tools/s8-examples/'+key;path='public/tools/s8-examples/'+key
        source='https://github.com/enkayz/system8-m365-tools/blob/'+SHA+'/'+path;raw='https://raw.githubusercontent.com/enkayz/system8-m365-tools/'+SHA+'/'+path
        old=record(key,category='Installer',status='Web download unavailable',url=source);old['links'][0]['label']='View source'
        fake=Fake({url:{'status':200,'body':'<!doctype html><h1>Sign in</h1>','headers':{'Content-Type':'text/html'}},raw:'# Genuine installer\n',source:{'status':200,'body':''}})
        result=m.discover_catalogue([old],fetch=fake,now=NOW)
        r=result['records'][0];self.assertEqual(r['status'],'Web download unavailable');self.assertTrue(all(l['url']!=url for l in r['links']))
    def test_head_method_not_supported_can_use_bounded_get(self):
        r=record(category='Shared module');url=r['links'][0]['url'];fake=Fake({(url,'HEAD'):{'status':405,'body':''},(url,'GET'):{'status':200,'body':'public source'}})
        result=m.discover_catalogue([r],fetch=fake,now=NOW)
        self.assertEqual(result['records'][0]['link_health']['state'],'reachable')
    def test_module_version_is_updated_without_executing_powershell(self):
        r=record('s8-m365-module',category='Shared PowerShell module',status='Source available');r['links'][0]['label']='View source'
        fake=Fake({BASE+'/tools/s8/packages/_shared/S8.M365.psd1':"@{ ModuleVersion = '1.2.3' }"})
        result=m.discover_catalogue([r],fetch=fake,now=NOW,check_links=False)
        self.assertEqual(result['records'][0]['version'],'1.2.3');self.assertIn(SHA,result['records'][0]['links'][0]['url'])

if __name__=='__main__':unittest.main()
