#!/usr/bin/env python3
"""Register explicitly approved public metadata and request a catalogue refresh.

This command writes metadata only. It never copies a project/package, opens a
URL, signs in, or changes a tenant. The refresh service consumes the private
registry and separately validates/publishes its public projection.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from urllib.parse import unquote
import uuid

_spec = importlib.util.spec_from_file_location('_catalogue_register_renderer', Path(__file__).with_name('render_catalogue.py'))
_renderer = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_renderer)
CatalogueError = _renderer.CatalogueError

MAX_INPUT = 128 * 1024
MAX_REGISTRY = 8 * 1024 * 1024
MAX_RECORDS = 2000
PRIVATE_REFERENCE = re.compile(
    r'/Users/|/home/|/root/|/private/|/etc/|/tmp/|/var/(?:www|log|folders)/|'
    r'\b[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|'
    r'libfile_|file_000|page_[a-f0-9]{20}|appg(?:prj|dep)_|'
    r'BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|'
    r'(?:client[_-]?secret|access[_-]?token|refresh[_-]?token|password)\s*[:=/]\s*[^\s,;]+', re.I)


def _privacy(value):
    """Reject known private-reference markers, including encoded URL forms."""
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str): raise CatalogueError('Public object keys must be text')
            if key.lower() in {'client_secret', 'clientsecret', 'access_token', 'refresh_token', 'password'}:
                raise CatalogueError('Private credential fields are not catalogue metadata')
            _privacy(item)
    elif isinstance(value, list):
        for item in value: _privacy(item)
    elif isinstance(value, str):
        decoded = value
        for _ in range(4):
            if PRIVATE_REFERENCE.search(decoded):
                raise CatalogueError('Metadata contains a private path, document or credential reference')
            next_value = unquote(decoded)
            if next_value == decoded: break
            decoded = next_value


def _private_parent(path):
    """Create a dedicated private directory; never chmod an existing broad one."""
    parent = path.parent
    if parent.is_symlink(): raise CatalogueError('Registry/request parent cannot be a symlink')
    parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    info = parent.stat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise CatalogueError('Registry/request parent must be an owner-controlled directory with mode 0700')


def _regular(path, *, missing=False):
    try: info = path.lstat()
    except FileNotFoundError:
        if missing: return None
        raise
    if not stat.S_ISREG(info.st_mode): raise CatalogueError('Metadata paths must be regular files, not symlinks')
    return info


def _atomic_write(path, body):
    _private_parent(path)
    _regular(path, missing=True)
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try: os.fsync(directory)
        finally: os.close(directory)
    finally:
        if os.path.exists(temporary): os.unlink(temporary)


@contextmanager
def _registry_lock(registry):
    _private_parent(registry)
    lock_path = registry.parent / 'registry.lock'
    _regular(lock_path, missing=True)
    flags = os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0)
    fd = os.open(lock_path, flags, 0o600)
    try:
        os.fchmod(fd, 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)


def _json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode('utf-8')


def read_record(path):
    path = Path(path)
    info = _regular(path)
    if info.st_size > MAX_INPUT: raise CatalogueError('Public record exceeds the input size limit')
    value = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(value, dict): raise CatalogueError('Input must be one public record object')
    return value


def _validate(rows):
    if len(rows) > MAX_RECORDS: raise CatalogueError('Registry record limit reached')
    _privacy(rows)
    wrapper = {'metadata': {'as_of': datetime.now(timezone.utc).date().isoformat()}, 'records': rows}
    return _renderer.validate_catalogue(wrapper)['records']


def _load_registry(path):
    info = _regular(path, missing=True)
    if info is None: return []
    if info.st_size > MAX_REGISTRY: raise CatalogueError('Registry exceeds its size limit')
    document = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(document, dict) or set(document) != {'records'} or not isinstance(document['records'], list):
        raise CatalogueError('Registry must contain only a records list')
    return _validate(document['records']) if document['records'] else []


def _paths(registry, request_file):
    def canonical(value):
        path = Path(os.path.abspath(os.path.expanduser(os.fspath(value))))
        if path.is_symlink() or path.parent.is_symlink():
            raise CatalogueError('Metadata file and immediate parent cannot be symlinks')
        return path.parent.resolve() / path.name
    registry = canonical(registry)
    request = canonical(request_file) if request_file else None
    if registry.name == 'registry.lock': raise CatalogueError('Registry cannot use the lock filename')
    if request and request in (registry, registry.parent/'registry.lock'):
        raise CatalogueError('Request marker must be separate from registry and lock')
    return registry, request


def _signal(request, *, reason, record_id=None):
    if request is None: return
    event = {'request_id': uuid.uuid4().hex, 'requested_at': datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z'),
             'reason': reason}
    if record_id is not None: event['record_id'] = record_id
    _atomic_write(request, _json_bytes(event))


def register_record(registry, record, *, approve_public_metadata=False, request_file=None):
    if not approve_public_metadata:
        raise CatalogueError('Explicit --approve-public-metadata is required before writing public metadata')
    incoming = _validate([record])[0]
    registry, request = _paths(registry, request_file)
    if request is not None:
        _private_parent(request)
        _regular(request, missing=True)
    with _registry_lock(registry):
        rows = _load_registry(registry)
        current = {row['id']: row for row in rows}
        if current.get(incoming['id']) == incoming:
            return {'status': 'unchanged', 'changed': False, 'record_id': incoming['id'], 'record_count': len(rows)}
        status = 'updated' if incoming['id'] in current else 'registered'
        current[incoming['id']] = incoming
        merged = _validate([current[key] for key in sorted(current)])
        body = _json_bytes({'records': merged})
        if len(body) > MAX_REGISTRY: raise CatalogueError('Registry exceeds its size limit')
        _atomic_write(registry, body)
        _signal(request, reason='registration', record_id=incoming['id'])
        return {'status': status, 'changed': True, 'record_id': incoming['id'], 'record_count': len(merged)}


def request_refresh(registry, *, approve_public_metadata=False, request_file=None):
    if not approve_public_metadata: raise CatalogueError('Explicit --approve-public-metadata is required')
    if request_file is None: raise CatalogueError('--request-file is required with --request-only')
    registry, request = _paths(registry, request_file)
    with _registry_lock(registry):
        _signal(request, reason='explicit-refresh')
    return {'status': 'requested', 'changed': False}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--registry', required=True, help='Private registry JSON path; parent must be mode 0700')
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--input', type=Path, help='One public-schema record JSON file')
    source.add_argument('--request-only', action='store_true', help='Request a refresh without changing any record')
    parser.add_argument('--approve-public-metadata', action='store_true', help='Explicitly attest that supplied metadata may appear in the public catalogue')
    parser.add_argument('--request-file', help='Private refresh marker, normally catalogue-auto/refresh.request')
    args = parser.parse_args(argv)
    if not args.approve_public_metadata: parser.error('--approve-public-metadata is required')
    try:
        if args.request_only:
            result = request_refresh(args.registry, approve_public_metadata=True, request_file=args.request_file)
        else:
            result = register_record(args.registry, read_record(args.input), approve_public_metadata=True, request_file=args.request_file)
    except (CatalogueError, ValueError, OSError) as exc:
        print('catalogue-register: ' + str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == '__main__': raise SystemExit(main())
