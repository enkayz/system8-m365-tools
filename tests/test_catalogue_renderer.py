"""Automatic-update rendering contracts; fixtures never reach a live server."""
import copy
import csv
import importlib.util
import io
import json
from html.parser import HTMLParser
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('render_catalogue', ROOT/'scripts'/'render_catalogue.py')
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)


class Page(HTMLParser):
    def __init__(self, value):
        super().__init__()
        self.cards = []
        self.options = {}
        self.attributes = []
        self.script_attrs = []
        self.data = []
        self.select = None
        self.in_json = False
        self.json_text = ''
        self.feed(value)
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.attributes.append((tag, attrs))
        if tag == 'article': self.cards.append(attrs['data-id'])
        if tag == 'select': self.select = attrs['id']; self.options[self.select] = []
        if tag == 'option': self.options[self.select].append(attrs['value'])
        if tag == 'script':
            self.script_attrs.append(attrs)
            self.in_json = attrs.get('id') == 'catalogue-data'
    def handle_endtag(self, tag):
        if tag == 'select': self.select = None
        if tag == 'script': self.in_json = False
    def handle_data(self, value):
        self.data.append(value)
        if self.in_json: self.json_text += value


class RendererContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = json.loads((ROOT/'public/catalogue/catalogue.json').read_text())
    def fresh(self): return copy.deepcopy(self.base)
    def render(self, data=None, **kwargs):
        files = renderer.render_catalogue(self.fresh() if data is None else data, **kwargs)
        normalized = json.loads(files['catalogue.json'])
        return files, normalized, Page(files['index.html'].decode())
    def new_record(self, **changes):
        row = copy.deepcopy(next(r for r in self.base['records'] if r['category'] == 'Browser tool'))
        row.update(id='new-published-tool', name='New Microsoft 365 tool',
                   links=[{'label':'Open tool','url':'https://365.system8.com.au/tools/new-published-tool/','access':'Public'}])
        row.update(changes)
        return row
    def test_new_record_updates_counts_static_cards_json_csv_and_coverage(self):
        d=self.fresh(); d['records'].append(self.new_record())
        files,normalized,page=self.render(d)
        self.assertEqual(normalized['metadata']['record_count'],len(d['records']))
        self.assertEqual(normalized['metadata']['browser_tool_count'],self.base['metadata']['browser_tool_count']+1)
        self.assertEqual(len(page.cards),len(d['records']))
        self.assertIn('new-published-tool',page.cards)
        self.assertEqual(json.loads(page.json_text),normalized)
        csv_rows=list(csv.DictReader(io.StringIO(files['catalogue.csv'].decode('utf-8-sig'))))
        self.assertCountEqual([r['id'] for r in csv_rows],page.cards)
        self.assertIn(f"{len(d['records'])} records include",' '.join(normalized['metadata']['coverage']))
    def test_removed_record_leaves_no_stale_card_or_count(self):
        d=self.fresh(); gone=d['records'].pop(0)['id']; _,n,p=self.render(d)
        self.assertNotIn(gone,p.cards)
        self.assertEqual(n['metadata']['record_count'],len(d['records']))
    def test_link_status_version_and_new_category_options_refresh(self):
        d=self.fresh(); row=d['records'][0]
        row.update(version='2.4.0', status='Maintenance', group='New delivery group', access='Public',
                   links=[{'label':'New destination','url':'https://new.system8.com.au/releases/latest/','access':'Public'}])
        files,n,p=self.render(d)
        self.assertIn('New delivery group',p.options['category'])
        self.assertIn('Maintenance',p.options['status'])
        self.assertIn('2.4.0',files['index.html'].decode())
        self.assertIn('https://new.system8.com.au/releases/latest/',files['index.html'].decode())
        self.assertEqual(n['records'][0]['status'],'Maintenance')
    def test_timestamps_are_normalized_and_displayed_without_claiming_tenant_tests(self):
        files,n,p=self.render(refreshed_at='2026-12-17T18:30:00+08:00', changed_at='2026-12-17T10:00:00Z',
                              refresh_health={'state':'partial','detail':'One source is unavailable.','checked_sources':4,'failed_sources':1})
        self.assertEqual(n['metadata']['last_refreshed'],'2026-12-17T10:30:00Z')
        text=' '.join(p.data)
        self.assertIn('Last refreshed',text)
        self.assertIn('Catalogue changed',text)
        self.assertIn('Refresh partial',text)
        self.assertIn('One source is unavailable.',text)
        self.assertIn('does not prove live tenant acceptance',text)
        targets={attrs.get('id'):attrs for _,attrs in p.attributes if attrs.get('id')}
        self.assertEqual(targets['catalogue-refresh-status']['role'],'status')
        self.assertEqual(targets['catalogue-last-checked']['datetime'],'2026-12-17T10:30:00Z')
        self.assertEqual(targets['catalogue-last-changed']['datetime'],'2026-12-17T10:00:00Z')
    def test_health_targets_exist_for_a_legacy_snapshot(self):
        legacy=self.fresh()
        for key in ('last_refreshed','last_changed','refresh_health'):legacy['metadata'].pop(key,None)
        _,_,p=self.render(legacy)
        targets={attrs.get('id'):attrs for _,attrs in p.attributes if attrs.get('id')}
        self.assertIn('catalogue-refresh-status',targets)
        self.assertEqual(targets['catalogue-last-checked']['datetime'],self.base['metadata']['as_of'])
    def test_link_health_keeps_lifecycle_and_access_independent(self):
        d=self.fresh(); row=d['records'][0]
        row['link_health']={'state':'restricted','checked_at':'2026-12-17T10:01:00Z','summary':'Private site access is required.'}
        _,n,p=self.render(d)
        self.assertEqual(n['records'][0]['status'],row['status'])
        self.assertEqual(n['records'][0]['access'],row['access'])
        self.assertIn('Link check · restricted',' '.join(p.data))
        self.assertIn('Private site access is required.',' '.join(p.data))
    def test_private_packs_remain_unavailable_without_invented_downloads(self):
        _,n,p=self.render()
        private=[r for r in n['records'] if not r['links']]
        self.assertTrue(private)
        self.assertTrue(all(r['access']=='Private / restricted' for r in private))
        self.assertEqual(' '.join(p.data).count('No public download'),len(private))
    def test_renderer_does_not_modify_caller_data_and_is_deterministic(self):
        d=self.fresh(); original=copy.deepcopy(d)
        a=renderer.render_catalogue(d); b=renderer.render_catalogue(d)
        self.assertEqual(d,original)
        self.assertEqual(a,b)
    def test_html_and_embedded_json_escape_untrusted_text(self):
        d=self.fresh(); row=d['records'][0]
        row.update(name='</script><img src=x onerror=alert(1)>', status='" onclick="alert(1)',
                   notes=['<script>alert(2)</script>'])
        files,n,p=self.render(d)
        self.assertEqual(json.loads(p.json_text),n)
        self.assertFalse(any(tag=='img' for tag,_ in p.attributes))
        self.assertFalse(any(k.startswith('on') for _,attrs in p.attributes for k in attrs))
        self.assertIn('&lt;img',files['index.html'].decode())
    def test_csv_formula_prefix_is_protected_but_json_retains_source_text(self):
        d=self.fresh(); d['records'][0]['name']='=HYPERLINK("https://malicious.net")'
        d['records'][0]['purpose']='\t@SUM(A1:A2)'
        files,n,p=self.render(d)
        first=next(csv.DictReader(io.StringIO(files['catalogue.csv'].decode('utf-8-sig'))))
        self.assertTrue(first['name'].startswith("'="))
        self.assertTrue(first['purpose'].startswith("'\t@"))
        self.assertEqual(n['records'][0]['name'],d['records'][0]['name'])
    def test_no_inline_executable_or_style_content(self):
        _,_,p=self.render()
        self.assertTrue(all(a.get('src')=='catalogue.js' or a.get('type')=='application/json' for a in p.script_attrs))
        self.assertFalse(any(tag=='style' or 'style' in a for tag,a in p.attributes))
    def test_unknown_private_schema_fields_and_provenance_are_rejected(self):
        variants=[lambda d:d['records'][0].update(source='/home/private/source'),
                  lambda d:d['metadata'].update(raw_receipt={'secret':'anything'}),
                  lambda d:d['records'][0].update(notes=['See /Users/person/private']),
                  lambda d:d['records'][0].update(notes=['libfile_12345']),
                  lambda d:d['records'][0].update(notes=['client_secret=abc123'])]
        for change in variants:
            with self.subTest(change=change):
                d=self.fresh();change(d)
                with self.assertRaises(renderer.CatalogueError):renderer.render_catalogue(d)
    def test_unsafe_or_private_urls_are_rejected(self):
        values=['http://365.system8.com.au/tool/','https://127.0.0.1/tool/','https://127.1/tool/',
                'https://0177.0.0.1/tool/','https://0x7f.1/tool/','https://user:pass@365.system8.com.au/',
                'https://chatgpt.com/library?file_id=private','https://private.local/tool/',
                'https://365.system8.com.au/?token=secret','javascript:alert(1)','https://365.system8.com.au:8443/tool/']
        for value in values:
            with self.subTest(value=value):
                d=self.fresh();d['records'][0]['links'][0]['url']=value
                with self.assertRaises(renderer.CatalogueError):renderer.render_catalogue(d)
    def test_private_record_cannot_silently_promote_link_access(self):
        d=self.fresh(); row=next(r for r in d['records'] if r['access']=='Private / restricted' and r['links'])
        row['links'][0]['access']='Public'
        with self.assertRaises(renderer.CatalogueError):renderer.render_catalogue(d)
    def test_duplicate_ids_invalid_timestamps_and_invalid_health_are_rejected(self):
        d=self.fresh();d['records'].append(copy.deepcopy(d['records'][0]))
        with self.assertRaises(renderer.CatalogueError):renderer.render_catalogue(d)
        for value in ['yesterday','2026-12-17T10:30:00','2026-13-99T00:00:00Z']:
            with self.assertRaises(renderer.CatalogueError):renderer.render_catalogue(self.fresh(),refreshed_at=value)
        with self.assertRaises(renderer.CatalogueError):
            renderer.render_catalogue(self.fresh(),refreshed_at='2026-12-16T00:00:00Z',changed_at='2026-12-17T00:00:00Z')
        with self.assertRaises(renderer.CatalogueError):
            renderer.render_catalogue(self.fresh(),refresh_health={'state':'healthy','detail':'ok','failed_sources':2,'checked_sources':1})
        with self.assertRaises(renderer.CatalogueError):
            renderer.render_catalogue(self.fresh(),refresh_health={'state':{},'detail':'ok'})
    def test_candidate_write_preserves_css_js_and_rejects_unreviewed_files(self):
        with tempfile.TemporaryDirectory() as directory:
            dest=Path(directory)/'candidate'
            files=renderer.write_catalogue(self.fresh(),dest,asset_dir=ROOT/'public/catalogue')
            self.assertEqual(set(files),renderer.RELEASE_FILES)
            self.assertEqual({p.name for p in dest.iterdir()},renderer.RELEASE_FILES)
            for name in renderer.ASSETS:
                self.assertEqual((dest/name).read_bytes(),(ROOT/'public/catalogue'/name).read_bytes())
            (dest/'private-evidence.json').write_text('private')
            before=(dest/'index.html').read_bytes()
            with self.assertRaises(renderer.CatalogueError):renderer.write_catalogue(self.fresh(),dest,asset_dir=ROOT/'public/catalogue')
            self.assertEqual((dest/'index.html').read_bytes(),before)
    def test_validation_failure_does_not_create_output_tree(self):
        with tempfile.TemporaryDirectory() as directory:
            dest=Path(directory)/'candidate';d=self.fresh();d['records'][0]['purpose']='/home/secret/project'
            with self.assertRaises(renderer.CatalogueError):renderer.write_catalogue(d,dest,asset_dir=ROOT/'public/catalogue')
            self.assertFalse(dest.exists())


if __name__=='__main__':unittest.main()
