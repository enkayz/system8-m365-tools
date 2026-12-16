"""Release contracts for the public catalogue and its downloadable data."""
import csv
import io
import json
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1] / 'public' / 'catalogue'
FILES = {'index.html','catalogue.css','catalogue.js','catalogue.json','catalogue.csv'}

class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.cards = []
        self.scripts = []
        self.styles = []
        self.handlers = []
        self.feed(text)
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.handlers += [name for name in a if name.startswith('on')]
        if tag == 'article' and 'catalogue-card' in a.get('class','').split(): self.cards.append(a.get('data-id'))
        if tag == 'script': self.scripts.append(a)
        if tag == 'style' or 'style' in a: self.styles.append(a)

class CatalogueContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT/'catalogue.json').read_text())
        cls.rows = cls.data['records']
        cls.by_id = {r['id']:r for r in cls.rows}
        cls.html = (ROOT/'index.html').read_text()
        cls.page = Page(cls.html)
    def test_public_release_contains_only_expected_assets(self):
        self.assertEqual({p.name for p in ROOT.iterdir()}, FILES)
    def test_complete_unique_inventory(self):
        self.assertEqual(len(self.rows),78)
        self.assertEqual(len(self.by_id),78)
        self.assertEqual(sum(r['category']=='Browser tool' for r in self.rows),34)
        self.assertEqual(sum(r['category']=='Microsoft 365 operator package' for r in self.rows),13)
    def test_static_html_and_script_data_match_download(self):
        self.assertCountEqual(self.page.cards,list(self.by_id))
        embedded = re.search(r'<script[^>]*\bid="catalogue-data"[^>]*>(.*?)</script>',self.html,re.S)
        self.assertIsNotNone(embedded)
        self.assertEqual(json.loads(embedded.group(1)),self.data)
    def test_csv_has_same_inventory_and_no_formula_cells(self):
        rows = list(csv.DictReader(io.StringIO((ROOT/'catalogue.csv').read_text(encoding='utf-8-sig'))))
        self.assertEqual(len(rows),78)
        self.assertCountEqual([r['id'] for r in rows],list(self.by_id))
        for row in rows:
            for value in row.values(): self.assertFalse(value.lstrip().startswith(('=','+','-','@')), value[:50])
    def test_public_files_exclude_private_provenance(self):
        pattern = re.compile(r'/Users/|/home/|127\.0\.0\.1|localhost|libfile_|file_000|page_[a-f0-9]{20}|appgdep_|appgprj_|rackmill|aster-\w+|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY',re.I)
        for p in ROOT.iterdir(): self.assertIsNone(pattern.search(p.read_text(encoding='utf-8-sig')),p.name)
    def test_links_are_https_and_scoped(self):
        hosts = {'365.system8.com.au','github.com','raw.githubusercontent.com','modern-work-platform-enkayz.netlify.app'}
        for r in self.rows:
            self.assertTrue(r['purpose'] and r['version'] and r['status_detail'])
            for link in r['links']:
                u=urlparse(link['url'])
                self.assertEqual(u.scheme,'https')
                self.assertTrue(u.hostname in hosts or u.hostname.endswith('.enkayz.chatgpt.site'))
                self.assertFalse(u.username or u.password or u.query)
                self.assertFalse('/tree/' in u.path and u.path.endswith(('.ps1','.py','.md','.json')))
    def test_private_resources_have_explicit_access(self):
        private=[r for r in self.rows if r['access']=='Private / restricted']
        self.assertEqual(len(private),11)
        for r in private:
            self.assertTrue('private' in r['availability'].lower() or 'restricted' in r['availability'].lower())
            for link in r['links']: self.assertEqual(link['access'],'Private / restricted')
        no_links=[r for r in self.rows if not r['links']]
        self.assertEqual(len(no_links),7)
        for r in no_links: self.assertIn('download unavailable publicly',r['availability'])
    def test_known_unavailable_and_withdrawn_artifacts_are_not_offered(self):
        ids=['Install-S8.ps1','Get-S8LicenseCapacity.ps1','Export-S8LicenseAssignments.ps1','Export-S8PermissionManifest.ps1']
        for key in ids:
            r=self.by_id[key]
            self.assertEqual(r['status'],'Web download unavailable')
            self.assertIn('404',r['status_detail'])
            self.assertTrue(all('github.com' in link['url'] for link in r['links']))
        self.assertEqual(self.by_id['s8-dashboard']['status'],'Withdrawn')
        self.assertFalse(any(link['url'].endswith(('.exe','.msix')) for link in self.by_id['s8-dashboard']['links']))
    def test_operator_bundle_and_module_versions_are_separate(self):
        packages=[r for r in self.rows if r['category']=='Microsoft 365 operator package']
        for r in packages:
            bundle=[x for x in r['links'] if 'bundle' in x['label'].lower()]
            self.assertEqual(len(bundle),1)
            self.assertIn('System8Packages-1.0.2.zip',bundle[0]['url'])
            self.assertIn(r['version'],('1.0.0','1.1.0'))
        self.assertEqual(self.by_id['s8-m365-module']['version'],'1.1.1')
    def test_host_csp_works_without_inline_executable_content(self):
        self.assertFalse(self.page.styles)
        self.assertFalse(self.page.handlers)
        for s in self.page.scripts:
            self.assertTrue(s.get('src')=='catalogue.js' or s.get('type')=='application/json')
        js=(ROOT/'catalogue.js').read_text()
        self.assertNotRegex(js,r'\b(?:eval|fetch)\s*\(|localStorage|sessionStorage|innerHTML')
    def test_publication_is_not_mistaken_for_tenant_acceptance(self):
        self.assertIn('unverified',self.by_id['test-my-365-portal']['status_detail'])
        self.assertIn('pending',self.by_id['s8-365-browser-source']['status_detail'])
        self.assertEqual(self.by_id['lasp-phase2-dev-source']['status'],'Blocked')
    def test_community_attribution_is_retained(self):
        self.assertIn('reprise99',self.by_id['redirect-uri-audit']['attribution'])
        self.assertIn('MIT',self.by_id['Get-S8LicenseCapacity.ps1']['attribution'])

if __name__=='__main__': unittest.main()
