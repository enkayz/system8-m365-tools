import copy
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('refresh',ROOT/'ops/catalogue_refresh.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class FakeOrigin:
    def __init__(self,path):self.path=path;self.calls=[]
    def current(self):return self.path
    def promote(self,assets,previous,commit):
        self.calls.append((assets,previous,commit));return {'source_commit':commit,'public_tree':'a'*64}
class FakeSource:
    def __init__(self,fail=False):self.calls=[];self.fail=fail
    def publish(self,assets,stamp):
        self.calls.append(assets)
        if self.fail:raise RuntimeError('Unavailable')
        return 'a'*40

class RefreshTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        self.live=self.root/'live';(self.live/'catalogue').mkdir(parents=True)
        self.data=json.loads((ROOT/'public/catalogue/catalogue.json').read_text())
        self.data['metadata']['as_of']='2026-12-16'
        self.data['metadata']['version_note']='Individual package versions, shared module versions and distribution bundle versions are recorded separately.'
        self.data=module.validate_catalogue(self.data)
        (self.live/'catalogue/catalogue.json').write_text(json.dumps(self.data))
        for name in ('catalogue.css','catalogue.js'):shutil.copyfile(ROOT/'public/catalogue'/name,self.live/'catalogue'/name)
        self.state=self.root/'auto/state';self.origin=FakeOrigin(self.live);self.source=FakeSource()
        self.state.mkdir(parents=True)
        (self.state.parent/'registry.json').write_text('{"records":[]}')
        (self.state/'connected-check.json').write_text('{"checked_at":"2026-12-16T10:30:00Z","state":"healthy"}')
        self.inventory=self.root/'inventory.json';self.inventory.write_text('{"tools":[]}')
    def tearDown(self):self.temp.cleanup()
    def collect(self,rows=None,changed=(),added=()):
        def fn(baseline,**kwargs):
            r=copy.deepcopy(rows if rows is not None else baseline['records'])
            return {'records':r,'summary':{'record_count':len(r),'sources':[{'source':'test','ok':True}],'link_health_counts':{}},'warnings':[],'discovered_ids':list(added),'changed_ids':list(changed)}
        return fn
    def run_refresh(self,collector,source=None,now='2026-12-16T11:00:00Z'):
        return module.refresh(self.state,self.inventory,publish=True,collector=collector,source_publisher=source or self.source,origin=self.origin,now=now,assets_dir=ROOT/'public/catalogue',health_file=self.root/'health/refresh.json')
    def test_new_development_publishes_and_queues_stable_report(self):
        new=copy.deepcopy(self.data['records'][0]);new.update(id='new-development',name='New 365 development')
        r=self.run_refresh(self.collect(self.data['records']+[new],added=['new-development']))
        self.assertTrue(r['published']);self.assertEqual(r['record_count'],len(self.data['records'])+1)
        self.assertEqual(len(self.source.calls),1);self.assertEqual(len(self.origin.calls),1)
        reports=list((self.state/'soe-pending').glob('*.json'));self.assertEqual(len(reports),1)
        report=json.loads(reports[0].read_text());self.assertEqual(report['request_id'],'m365-catalogue-auto-'+'a'*24)
        public=json.loads(self.source.calls[0]['catalogue.json']);self.assertEqual(public['metadata']['record_count'],len(public['records']))
    def test_unchanged_refresh_updates_health_without_git_or_site_publication(self):
        r=self.run_refresh(self.collect());self.assertFalse(r['changed']);self.assertFalse(r['published'])
        self.assertFalse(self.source.calls);self.assertFalse(self.origin.calls)
        health=json.loads((self.root/'health/refresh.json').read_text());self.assertEqual(health['state'],'healthy');self.assertEqual(health['last_checked_at'],'2026-12-16T11:00:00Z')
    def test_public_health_remains_readable_under_service_umask(self):
        previous=os.umask(0o077)
        try:
            self.run_refresh(self.collect())
            self.assertEqual((self.root/'health/refresh.json').stat().st_mode & 0o777,0o644)
            self.assertEqual((self.state/'state.json').stat().st_mode & 0o777,0o600)
            self.run_refresh(self.collect(),now='2026-12-16T11:15:00Z')
            self.assertEqual((self.root/'health/refresh.json').stat().st_mode & 0o777,0o644)
        finally:os.umask(previous)
    def test_link_check_time_alone_is_not_a_content_change(self):
        before=copy.deepcopy(self.data);after=copy.deepcopy(before)
        for d,t in [(before,'2026-12-16T10:00:00Z'),(after,'2026-12-16T11:00:00Z')]:d['records'][0]['link_health']={'state':'reachable','checked_at':t,'summary':'Link available.'}
        self.assertEqual(module.semantic_hash(before),module.semantic_hash(after))
    def test_removed_entry_is_refused(self):
        with self.assertRaises(ValueError):self.run_refresh(self.collect(self.data['records'][1:]))
        self.assertFalse(self.source.calls);self.assertFalse(self.origin.calls)
    def test_private_provenance_is_refused_before_publication(self):
        rows=copy.deepcopy(self.data['records']);rows[0]['purpose']='/Users/private/source'
        with self.assertRaises(ValueError):self.run_refresh(self.collect(rows,changed=[rows[0]['id']]))
        self.assertFalse(self.source.calls);self.assertFalse(self.origin.calls)
    def test_source_failure_never_promotes_or_records_success(self):
        rows=copy.deepcopy(self.data['records']);rows[0]['version']='2.0.0'
        with self.assertRaises(RuntimeError):self.run_refresh(self.collect(rows,changed=[rows[0]['id']]),source=FakeSource(fail=True))
        self.assertFalse(self.origin.calls);self.assertFalse((self.state/'state.json').exists())
        self.assertTrue((self.state/'pending-publication.json').exists())
    def test_uncertain_source_retry_reuses_exact_frozen_candidate(self):
        rows=copy.deepcopy(self.data['records']);rows[0]['version']='2.0.0'
        failed=FakeSource(fail=True)
        with self.assertRaises(RuntimeError):self.run_refresh(self.collect(rows,changed=[rows[0]['id']]),source=failed)
        pending=(self.state/'pending-publication.json').read_bytes()
        resumed=FakeSource()
        r=self.run_refresh(lambda *a,**k: self.fail('Pending candidate must be reconciled before fresh discovery'),source=resumed,now='2026-12-16T11:15:00Z')
        self.assertTrue(r['published']);self.assertEqual(resumed.calls[0],failed.calls[0]);self.assertFalse((self.state/'pending-publication.json').exists())
    def test_failed_live_verification_restores_previous_catalogue(self):
        site=self.root/'site';old=site/'catalogue-releases/old/public';(old/'catalogue').mkdir(parents=True)
        (site/'catalogue-current').symlink_to(old)
        def fake_run(argv,payload=None):
            a=argv[2:];kind=a[0]
            if kind=='install':Path(a[-1]).mkdir(parents=True,exist_ok=True)
            elif kind=='tee':Path(a[-1]).write_bytes(payload)
            elif kind=='chmod':os.chmod(a[-1],int(a[-2],8))
            elif kind=='ln':Path(a[-1]).symlink_to(a[-2])
            elif kind=='mv':os.replace(a[-2],a[-1])
            else:raise AssertionError(a)
            return b''
        assets={name:b'public fixture' for name in module.FILES}
        with patch.object(module,'BASE',site),patch.object(module,'command',fake_run),patch.object(module.urllib.request,'urlopen',side_effect=RuntimeError('Synthetic read failure')):
            with self.assertRaises(RuntimeError):module.OriginPublisher().promote(assets,old,'a'*40)
        self.assertEqual((site/'catalogue-current').resolve(),old.resolve())
    def test_next_day_alone_does_not_make_a_source_commit(self):
        r=self.run_refresh(self.collect(),now='2026-12-17T11:00:00Z')
        self.assertFalse(r['changed']);self.assertFalse(self.source.calls)
        health=json.loads((self.root/'health/refresh.json').read_text());self.assertEqual(health['state'],'partial')
    def test_missing_inventory_and_stale_connected_check_are_visible(self):
        self.inventory.unlink()
        r=self.run_refresh(self.collect(),now='2026-12-17T11:00:00Z')
        health=json.loads((self.root/'health/refresh.json').read_text())
        self.assertEqual(health['state'],'partial')
        self.assertTrue(any(x['state']=='missing' for x in health['sources']))
        self.assertTrue(any(x['state']=='stale' for x in health['sources']))
    def test_changed_interface_is_not_overwritten(self):
        (self.live/'catalogue/catalogue.js').write_text('// a newer manually published interface')
        with self.assertRaises(RuntimeError):self.run_refresh(self.collect())
        self.assertFalse(self.source.calls)
    def test_invalid_connected_timestamp_is_not_published(self):
        (self.state/'connected-check.json').write_text('{"checked_at":"/private/internal/context","state":"healthy"}')
        self.run_refresh(self.collect())
        text=(self.root/'health/refresh.json').read_text();self.assertNotIn('/private',text)

if __name__=='__main__':unittest.main()
