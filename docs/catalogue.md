# Microsoft 365 development catalogue

The public catalogue at `https://365.system8.com.au/catalogue/` describes the developed tools, sites, packages, supporting components and delivery packs. The initial snapshot is 16 December 2026: 78 records, including 34 browser tools and 13 Microsoft 365 operator packages. Collections, supporting components and retained versions are labelled rather than counted as independent products.

`public/catalogue/` contains five deployable static files. HTML includes every card and link without JavaScript; the external script filters the existing cards by search, category, status and access. JSON and CSV contain the same public descriptions and links. No external script, font, telemetry, browser persistence or tenant connection is required.

## Updating the snapshot

Automatic discovery, metadata registration, publication and source coverage are described in [catalogue-automation.md](catalogue-automation.md). The public freshness endpoint reports actual completed checks separately from the versioned content snapshot.

Review current owning source, publication and acceptance evidence before changing an entry. A responding page, source availability, archive integrity and live tenant acceptance are distinct states. Keep package versions separate from S8.M365 and shared distribution bundle versions. Preserve attribution for adapted samples and redistributed queries.

Update JSON, the matching embedded JSON and server-rendered HTML cards, and CSV together; the release test checks their identities and parity. Retain the explicit checked date. Keep unavailable downloads, private access and unverified acceptance visible. Public package entries can link to their readme and the shared public bundle; private files must not be uploaded merely to make a download button available.

Publish only public metadata: no local filesystem paths, private document/library references, deployment IDs, internal logs, tenant exports, credentials, private archives or private handover details. An entry with no public link must state that its source/package is private and its download is unavailable publicly.

## Verification and publication

Run `python3 -m unittest discover -s tests -p test_catalogue.py -v` and `node --check public/catalogue/catalogue.js`. Check the real page under the origin's existing Content Security Policy, including combined filters, empty state, clear/reset, private access, CSV download, keyboard use and narrow layout.

Deploy only the five reviewed catalogue assets under exact `/catalogue/` routes, with correct content types and GET/HEAD handling. The independent catalogue release must survive normal tool releases. Preserve all other routes, security headers and existing authentication assets. If adding navigation to the home/tools pages, create new immutable copies of their current releases with only the reviewed HTML anchor additions; do not pin those pages to an nginx overlay that would hide subsequent releases. Keep backups and restore every changed link/configuration on failure.

Freeze hashes before independent review and verify the published source commit and HTTPS bytes after publication. Do not publish operating receipts or private research. This catalogue is a dated development register, not a continuous monitor or a tenant-wide deployment audit.
