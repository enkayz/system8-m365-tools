# Automatic catalogue maintenance

The catalogue separates lifecycle, access and link availability. Public page reachability is never evidence of successful tenant authentication, Windows execution, deployment acceptance or migration completion.

## Discovery and cadence

An always-on user service on the existing origin reconciles the live tools archive and collections, programme inventory, the observed GitHub stable package manifest and shared module, and an approved public metadata registry. A timer runs two minutes after boot and fifteen minutes after each completed run. Inventory, registry and explicit request-marker changes also request a refresh. It uses the existing user manager and credentials; it makes no model API calls or purchases.

The companion Codex heartbeat reconciles connected Sites and local/development sources. It registers only public descriptions, versions, lifecycle/access and links, then records its actual check time. That reconciliation requires its Codex environment and connected sources to be available. The server does not possess or borrow the Sites connector's OAuth context. Missing, failed or older-than-two-hour connected coverage is shown as partial/stale rather than healthy. Unknown external probe hosts are not contacted automatically.

## Metadata registration

Use the public record schema in `public/catalogue/catalogue.json`. On the existing origin, the private registry is `catalogue-auto/registry.json` under the programme directory; its parent is private (`0700`), entries are `0600`. The request marker is `catalogue-auto/refresh.request`.

```sh
python3 scripts/catalogue_register.py \
  --registry /private/programme/catalogue-auto/registry.json \
  --input approved-public-record.json --approve-public-metadata \
  --request-file /private/programme/catalogue-auto/refresh.request
```

Registration is a stable-ID merge under a lock. Repeating an identical record is a no-op. Metadata can describe a prepared, blocked, private, source-only or withdrawn development; it does not have to be published. A private item without a public link must say its download is unavailable publicly. The approval flag is the developing agent's explicit assertion that this metadata is suitable for the owner-authorized public catalogue; it is not permission to publish the underlying private package.

## Refresh and publication

`ops/catalogue_refresh.py` reads public metadata only, never executes collected code and never modifies a Microsoft tenant. It validates/escapes data, preserves existing entries on source failures, and renders dynamic counts/cards/options/JSON/CSV. Link checks update `link_health`; HTTP success does not rewrite an attested lifecycle. Known unavailable S8 script routes recover only when their public plaintext bytes match immutable source.

Only a semantic change produces a generated source commit on `catalogue-auto-updates` and a new immutable catalogue release. Check timestamps alone, including a date rollover, do not create commits. The updater verifies immutable GitHub bytes, promotes only `catalogue-current`, checks live files/headers/MIME and restores the previous link on failure. It never promotes dashboard/tools releases or edits nginx during a recurring run. CSS/JS must match the reviewed installed engine; a different interface requires an explicit engine upgrade.

A durable pending candidate reuses its exact bytes and timestamp after an uncertain source response. A promotion journal restores the last good release after interruption. No missing source deletes entries. Health metadata at the exact `/catalogue/refresh.json` route reports real last-check/change times and source coverage without creating source commits on every check. The page uses only a same-origin, credential-free request to this bounded status file.

## Evidence and reporting

Private runtime state, source-check status, pending source/publication recovery, source commit receipts and SOE report queues stay outside the served roots. The origin has no working SOE reporting credential route. Material reports are queued with stable request IDs; the connected Codex reconciliation forwards them through the existing supported wrapper and acknowledges each only after a successful receipt. No queued report is represented as delivered.

The installed units are `system8-m365-catalogue-refresh.service`, `.timer` and `.path`. Inspect them through `systemctl --user`; pause `.timer` and `.path` to stop automatic updates. The separate daily tool-creation job is not the catalogue updater. This setup does not change its schedule or provider.

Validation: run `python3 -m unittest discover -s tests -p 'test_catalogue*.py' -v`, JavaScript syntax checking, real CSP/browser workflows and an initial live reconciliation. Verify a second unchanged run produces no source/publication change, and test the request event through the service before declaring automation active.
