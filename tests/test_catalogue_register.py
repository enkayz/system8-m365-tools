"""Public metadata registration and refresh-hook contracts; no live operations."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('catalogue_register', ROOT/'scripts/catalogue_register.py')
registration = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(registration)


class RegistrationContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data=json.loads((ROOT/'public/catalogue/catalogue.json').read_text())
        cls.example=next(r for r in data['records'] if r['category']=='Browser tool')
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.registry=self.root/'private'/'registry.json'
        self.request=self.root/'private'/'refresh.request'
    def row(self, **changes):
        row=copy.deepcopy(self.example)
        row.update(id='registered-m365-tool', name='Registered Microsoft 365 tool')
        row.update(changes)
        return row
    def register(self, row=None, **kwargs):
        return registration.register_record(self.registry,self.row() if row is None else row,
                                             approve_public_metadata=True,request_file=self.request,**kwargs)
    def load(self):return json.loads(self.registry.read_text())
    def test_approval_is_required_before_any_write(self):
        with self.assertRaises(registration.CatalogueError):
            registration.register_record(self.registry,self.row(),request_file=self.request)
        self.assertFalse(self.registry.parent.exists())
    def test_new_record_is_private_atomic_metadata_with_refresh_marker(self):
        result=self.register()
        self.assertEqual(result,{'status':'registered','changed':True,'record_id':'registered-m365-tool','record_count':1})
        self.assertEqual(self.load()['records'][0],self.row())
        self.assertEqual(stat.S_IMODE(self.registry.parent.stat().st_mode),0o700)
        for path in [self.registry,self.request,self.registry.parent/'registry.lock']:
            self.assertEqual(stat.S_IMODE(path.stat().st_mode),0o600)
        event=json.loads(self.request.read_text())
        self.assertEqual(event['reason'],'registration')
        self.assertEqual(event['record_id'],'registered-m365-tool')
        self.assertNotIn(str(self.registry),self.request.read_text())
        self.assertFalse(list(self.registry.parent.glob('.registry.json-*')))
    def test_status_version_and_link_update_preserves_stable_id_and_other_record(self):
        self.register()
        self.register(self.row(id='another-tool'))
        row=self.row(status='Blocked',status_detail='The release awaits an explicit acceptance check.',version='2.0.0',
                     links=[{'label':'Moved tool','url':'https://365.system8.com.au/tools/moved-tool/','access':'Public'}])
        result=self.register(row)
        self.assertEqual(result['status'],'updated')
        self.assertEqual(result['record_count'],2)
        records={r['id']:r for r in self.load()['records']}
        self.assertEqual(records[row['id']],row)
        self.assertIn('another-tool',records)
        self.assertEqual(list(records),sorted(records))
    def test_identical_registration_does_not_rewrite_registry_or_request(self):
        self.register()
        before={p:(p.read_bytes(),p.stat().st_ino,p.stat().st_mtime_ns) for p in [self.registry,self.request]}
        with patch.object(registration,'_atomic_write',side_effect=AssertionError('unexpected rewrite')):
            result=self.register()
        self.assertEqual(result['status'],'unchanged')
        self.assertFalse(result['changed'])
        self.assertEqual(before,{p:(p.read_bytes(),p.stat().st_ino,p.stat().st_mtime_ns) for p in before})
    def test_unknown_fields_and_private_paths_are_rejected(self):
        examples=[self.row(source='/home/operator/private'),self.row(purpose='Read /Users/operator/private'),
                  self.row(purpose=r'Read C:\Users\operator\private'),self.row(purpose='Read /var/log/private'),
                  self.row(purpose='Read /tmp/private'),self.row(client_secret='opaque-value')]
        for row in examples:
            with self.subTest(row=row):
                with self.assertRaises((registration.CatalogueError,ValueError)):self.register(row)
        self.assertFalse(self.registry.exists())
    def test_private_or_credential_urls_and_encoded_paths_are_rejected(self):
        urls=['https://chatgpt.com/library/private','https://example.com/?client_secret=opaque',
              'https://user:password@example.com/','file:///Users/operator/private',
              'https://example.com/%2FUsers%2Foperator%2Fprivate',
              'https://example.com/%252Fhome%252Foperator%252Fprivate',
              'https://example.com/client_secret/opaque']
        for url in urls:
            with self.subTest(url=url):
                row=self.row(links=[{'label':'Source','url':url,'access':'Public'}])
                with self.assertRaises((registration.CatalogueError,ValueError)):self.register(row)
        self.assertFalse(self.registry.exists())
    def test_restricted_pack_can_register_without_publishing_a_package(self):
        row=self.row(access='Private / restricted',links=[],status='Private preview',
                     availability='Private source/package; download unavailable publicly.')
        self.register(row)
        self.assertEqual(self.load()['records'][0]['links'],[])
        self.assertEqual(len(list(self.registry.parent.iterdir())),3)
    def test_request_only_signals_without_creating_registry(self):
        result=registration.request_refresh(self.registry,approve_public_metadata=True,request_file=self.request)
        self.assertEqual(result,{'status':'requested','changed':False})
        self.assertFalse(self.registry.exists())
        first=json.loads(self.request.read_text())
        registration.request_refresh(self.registry,approve_public_metadata=True,request_file=self.request)
        self.assertNotEqual(first['request_id'],json.loads(self.request.read_text())['request_id'])
        with self.assertRaises(registration.CatalogueError):registration.request_refresh(self.registry,request_file=self.request)
        with self.assertRaises(registration.CatalogueError):registration.request_refresh(self.registry,approve_public_metadata=True)
    def test_registry_and_marker_cannot_alias_lock_or_each_other(self):
        for marker in [self.registry,self.registry.parent/'registry.lock',self.registry.parent/'child'/'..'/'registry.json']:
            with self.subTest(marker=str(marker)):
                with self.assertRaises(registration.CatalogueError):
                    registration.register_record(self.registry,self.row(),approve_public_metadata=True,request_file=marker)
        with self.assertRaises(registration.CatalogueError):
            registration.register_record(self.registry.parent/'registry.lock',self.row(),approve_public_metadata=True)
    def test_existing_broad_parent_is_refused_without_chmod(self):
        self.registry.parent.mkdir(mode=0o755)
        with self.assertRaises(registration.CatalogueError):self.register()
        self.assertEqual(stat.S_IMODE(self.registry.parent.stat().st_mode),0o755)
        self.assertFalse(self.registry.exists())
    def test_symlink_files_and_parent_are_refused(self):
        target=self.root/'target.json';target.write_text('retain')
        self.registry.parent.mkdir(mode=0o700)
        for path in [self.registry,self.registry.parent/'registry.lock',self.request]:
            with self.subTest(path=path.name):
                path.symlink_to(target)
                with self.assertRaises((registration.CatalogueError,OSError)):self.register()
                self.assertEqual(target.read_text(),'retain')
                path.unlink()
        alias=self.root/'alias';alias.symlink_to(self.registry.parent,target_is_directory=True)
        with self.assertRaises(registration.CatalogueError):
            registration.register_record(alias/'registry.json',self.row(),approve_public_metadata=True)
    def test_malformed_existing_registry_is_retained(self):
        self.registry.parent.mkdir(mode=0o700)
        values=[{'records':[self.row(),self.row()]},{'records':[],'private':'unexpected'},[]]
        for value in values:
            body=json.dumps(value);self.registry.write_text(body)
            with self.subTest(value=value):
                with self.assertRaises((registration.CatalogueError,ValueError)):self.register()
                self.assertEqual(self.registry.read_text(),body)
    def test_cli_refuses_unapproved_and_oversized_input(self):
        source=self.root/'input.json';source.write_text(json.dumps(self.row()))
        cmd=[sys.executable,str(ROOT/'scripts/catalogue_register.py'),'--registry',str(self.registry),'--input',str(source)]
        result=subprocess.run(cmd,capture_output=True,text=True)
        self.assertEqual(result.returncode,2)
        self.assertFalse(self.registry.exists())
        result=subprocess.run(cmd+['--approve-public-metadata','--request-file',str(self.request)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr)
        source.write_text('x'*(registration.MAX_INPUT+1))
        result=subprocess.run(cmd+['--approve-public-metadata'],capture_output=True,text=True)
        self.assertEqual(result.returncode,1)
        self.assertNotIn(source.read_text()[:100],result.stderr)
    def test_concurrent_cli_registrations_preserve_both_records(self):
        commands=[]
        for key in ['first-new-tool','second-new-tool']:
            source=self.root/(key+'.json');source.write_text(json.dumps(self.row(id=key)))
            commands.append([sys.executable,str(ROOT/'scripts/catalogue_register.py'),'--registry',str(self.registry),
                             '--input',str(source),'--approve-public-metadata','--request-file',str(self.request)])
        processes=[subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True) for cmd in commands]
        for process in processes:
            stdout,stderr=process.communicate(timeout=15)
            self.assertEqual(process.returncode,0,stderr)
        self.assertEqual({r['id'] for r in self.load()['records']},{'first-new-tool','second-new-tool'})
    def test_user_units_use_existing_engine_and_bounded_schedules(self):
        service=(ROOT/'ops/system8-m365-catalogue-refresh.service').read_text()
        timer=(ROOT/'ops/system8-m365-catalogue-refresh.timer').read_text()
        watcher=(ROOT/'ops/system8-m365-catalogue-refresh.path').read_text()
        self.assertIn('TimeoutStartSec=5min',service)
        self.assertIn('UMask=0077',service)
        self.assertIn('engine/ops/catalogue_refresh.py --state-dir ',service)
        self.assertIn(' --inventory /home/hermes/projects/system8-m365-daily-tools/inventory.json --publish',service)
        self.assertIn('OnBootSec=2min',timer)
        self.assertIn('OnUnitInactiveSec=15min',timer)
        self.assertNotIn('Persistent=',timer)
        for path in ['inventory.json','catalogue-auto/registry.json','catalogue-auto/refresh.request']:
            self.assertIn(path,watcher)
        self.assertNotIn('sudo',service)


if __name__=='__main__':unittest.main()
