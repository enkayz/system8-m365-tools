# Catalogue maintenance for Microsoft 365 developments

Keep the public development catalogue aligned with actual source and publication evidence when adding, changing, publishing, moving, withdrawing or blocking a Microsoft 365 tool, site or package.

The origin refresh service discovers the live tools archive, programme inventory and stable package/module metadata. Update the normal programme inventory after a publication; its change requests a catalogue refresh. Do not edit generated catalogue HTML, CSV or the `catalogue-auto-updates` branch as the canonical input.

For a development outside those automatic feeds, prepare one public-schema metadata record and run `scripts/catalogue_register.py` through the existing deployment host with `--approve-public-metadata`, the private registry path and refresh request marker. See `docs/catalogue-automation.md`. Stable IDs survive renamed tools, changed URLs and new versions. Record lifecycle, access and live acceptance accurately; link availability alone never establishes functional acceptance.

Registration publishes descriptions and links, not private source files. Strip private filesystem/document identifiers, customer records, credentials, raw logs and private handover detail. Keep restricted sites restricted and private packages explicitly unavailable publicly. Do not expand permissions, create credentials, deploy tenant configuration or spend money to update this register.

Run the catalogue contracts and independent review before changing the installed updater code. Code is pinned; ongoing data refreshes use the validated projection, renderer, source readback and rollback gates. Preserve the exact catalogue/freshness routes and navigation links in subsequent website releases.
