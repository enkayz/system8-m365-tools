# Vendored runtime notice — Pyodide 0.27.7

This directory vendors the Pyodide WebAssembly Python runtime so scans run
entirely on the client device with no CDN or server dependency.

- Source: npm package `pyodide@0.27.7` (https://github.com/pyodide/pyodide)
- npm tarball integrity: sha512-RUSVJlhQdfWfg[...]dulEgO26qpSRA== (npm pack, 2026-12-07)
- Licence: MPL-2.0 (see package.json `license` field in the npm package)
- Files vendored in `vendor/`: `pyodide.mjs`, `pyodide.asm.js`,
  `pyodide.asm.wasm`, `python_stdlib.zip`, `pyodide-lock.json`
- SHA-256 hashes and sizes: recorded in
  `receipts/scanner-on-demand-20261207/pyodide-vendor-sha256.log`
  at the on-demand project root (one level above this tool in the
  working tree; re-verify against the release manifest at publication).

`scanner.py` in this directory is byte-identical to the unit-tested
`python/scanner.py` at the on-demand project root (enforced by
`tests/site-estate-scanner-wasm-contract.test.mjs`).

Publication note (updated 2026-12-07): serving this runtime requires the host
Content-Security-Policy to permit WebAssembly instantiation from `'self'` and
same-origin fetch of the vendored runtime files. The policy change was
explicitly approved by Dylan on 2026-12-07 and is recorded in this batch:
`ops/365-tools.nginx.conf` adds `'wasm-unsafe-eval'` to `script-src` and
`'self'` to `connect-src` only (scripts remain `'self'` only; no other
directive changed). The connect-src addition is required because Pyodide
fetches `pyodide.asm.wasm` and `python_stdlib.zip` at runtime — verified
2026-12-07: under the previous connect-src the WASM load hung with no
vendor fetch occurring; with `'self'` added it becomes ready in seconds.
