"""Pure guard checks; no deployment, subprocess or tenant operation runs."""
import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[1] / 'ops' / 'publish-catalogue.py'
spec = importlib.util.spec_from_file_location('catalogue_publisher',path)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)

class PublisherGuards(unittest.TestCase):
    def test_configuration_is_additive_and_idempotent(self):
        old=b"server {\n    add_header Content-Security-Policy self always;\n    location / { return 404; }\n}\n"
        new=publisher.merge_config(old)
        self.assertEqual(new.replace(publisher.catalogue_block().encode(),b'',1),old)
        self.assertEqual(publisher.merge_config(new),new)
        self.assertEqual(new.count(b'location = /catalogue/'),7)
        self.assertNotIn(b'add_header',publisher.catalogue_block().encode())
    def test_unrecognized_existing_route_is_refused(self):
        old=b"server {\n    location /catalogue/ { root /other; }\n    location / { return 404; }\n}\n"
        with self.assertRaises(AssertionError):publisher.merge_config(old)
    def test_missing_deny_catchall_is_refused(self):
        with self.assertRaises(AssertionError):publisher.merge_config(b'server {}')
    def test_navigation_has_only_one_anchor_delta(self):
        before=b'<header><a href="/">System8</a></header><main>Keep exactly</main>'
        after=publisher.nav_patch(before,'Catalogue')
        marker=b'<a href="/catalogue/" data-system8-catalogue="1">Catalogue</a>'
        self.assertEqual(after.replace(marker,b'',1),before)
        self.assertEqual(publisher.nav_patch(after,'Catalogue'),after)
    def test_ambiguous_navigation_is_refused(self):
        with self.assertRaises(AssertionError):publisher.nav_patch(b'<header></header><header></header>','Catalogue')
        with self.assertRaises(AssertionError):publisher.nav_patch(b'<header><a href="/catalogue/">Existing</a></header>','Catalogue')
    def test_head_uses_header_only_curl_mode(self):
        calls=[]
        original=publisher.run
        try:
            publisher.run=lambda args: calls.append(args) or b'HTTP/1.1 200 OK\r\nContent-Length: 12345\r\n\r\n'
            status,headers,body=publisher.request('/catalogue/',method='HEAD')
        finally:publisher.run=original
        self.assertEqual(status,200)
        self.assertEqual(body,b'')
        self.assertIn('--head',calls[0])
        self.assertNotIn('-X',calls[0])
        self.assertNotIn('-k',calls[0])
        self.assertNotIn('--insecure',calls[0])

if __name__=='__main__':unittest.main()
