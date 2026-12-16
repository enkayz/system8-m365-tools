#!/usr/bin/env python3
"""Validate a public catalogue and render its static, CSP-compatible release.

This renderer never reads private discovery evidence or fetches a URL. Its input
is an explicit public schema. Source collectors must keep their raw provenance,
credentials and operational receipts outside that input and the output tree.
"""
from __future__ import annotations

import argparse
import copy
import csv
from datetime import date, datetime, timezone
import html
import io
import ipaddress
import json
from pathlib import Path
import re
from typing import Any
from urllib.parse import urlsplit

ASSETS = ("catalogue.css", "catalogue.js")
RELEASE_FILES = frozenset(("index.html", "catalogue.json", "catalogue.csv", *ASSETS))
RECORD_FIELDS = frozenset(("id", "name", "category", "group", "purpose", "version",
                          "checked_at", "command", "access", "links", "status",
                          "status_detail", "notes", "availability", "attribution", "link_health"))
REQUIRED_FIELDS = RECORD_FIELDS - {"command", "attribution", "link_health"}
META_FIELDS = frozenset(("title", "as_of", "record_count", "browser_tool_count",
                        "operator_package_count", "summary", "coverage", "verification",
                        "version_note", "exclusions", "last_refreshed", "last_changed", "refresh_health"))
ACCESS = ("Public", "Private / restricted")
DEFAULT_GROUPS = ("Sites and collections", "Browser tools", "M365 operator packages",
                  "Modules and scripts", "Installers and runtime", "Development and delivery packs",
                  "Earlier versions and attributed downloads")
DEFAULT_STATUSES = ("Published", "Source available", "Preview", "Private preview", "Prepared",
                    "Blocked", "Web download unavailable", "Local preview unavailable", "Withdrawn",
                    "Earlier version")
BADGES = {"Published": "published", "Source available": "source", "Preview": "preview",
          "Private preview": "preview", "Prepared": "prepared", "Blocked": "blocked",
          "Web download unavailable": "blocked", "Local preview unavailable": "blocked",
          "Withdrawn": "withdrawn", "Earlier version": "earlier"}
PRIVATE_MARKERS = re.compile(
    r"/Users/|/home/|127\.0\.0\.1|localhost|libfile_|file_000|page_[a-f0-9]{20}|"
    r"appgdep_|appgprj_|rackmill|aster-[a-z0-9]+|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|"
    r"(?:client_secret|access_token|refresh_token|password)\s*[:=]\s*[^\s,;]+", re.I)
PRIVATE_HOST_SUFFIXES = (".local", ".localhost", ".internal", ".invalid", ".test", ".example")


class CatalogueError(ValueError):
    """Public input is invalid; callers must retain the last known good release."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise CatalogueError(message)


def text(value: Any, label: str, maximum: int = 5000, empty: bool = False) -> str:
    require(isinstance(value, str), f"{label}: expected text")
    require((empty or bool(value.strip())) and len(value) <= maximum, f"{label}: empty or too long")
    require(not any(ord(c) < 32 and c not in "\t\n\r" for c in value), f"{label}: control character")
    require(not PRIVATE_MARKERS.search(value), f"{label}: private provenance or credential marker")
    return value


def text_list(value: Any, label: str, maximum: int = 100) -> list[str]:
    require(isinstance(value, list) and len(value) <= maximum, f"{label}: expected bounded list")
    return [text(item, label) for item in value]


def iso_time(value: Any, label: str) -> str:
    value = text(value, label, 40)
    require("T" in value, f"{label}: timestamp required")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        require(parsed.tzinfo is not None and parsed.utcoffset() is not None, f"{label}: timezone required")
        return parsed.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    except (ValueError, OverflowError) as exc:
        raise CatalogueError(f"{label}: invalid aware ISO8601 timestamp") from exc


def iso_date(value: Any, label: str) -> str:
    value = text(value, label, 10)
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise CatalogueError(f"{label}: invalid ISO date") from exc
    require(parsed.isoformat() == value, f"{label}: use YYYY-MM-DD")
    return value


def checked_time(value: Any, label: str) -> str:
    return iso_time(value, label) if isinstance(value, str) and "T" in value else iso_date(value, label)


def url(value: Any, label: str) -> str:
    value = text(value, label, 2048)
    require(not any(c.isspace() for c in value) and "\\" not in value, f"{label}: malformed URL")
    try:
        parsed = urlsplit(value)
        host = parsed.hostname or ""
        port = parsed.port
    except ValueError as exc:
        raise CatalogueError(f"{label}: malformed URL") from exc
    require(parsed.scheme == "https" and bool(host), f"{label}: HTTPS URL required")
    require(not parsed.username and not parsed.password and not parsed.query, f"{label}: credentials/query not public")
    require(port in (None, 443), f"{label}: nonstandard port")
    require(host not in ("chatgpt.com", "chat.openai.com") and not host.endswith(PRIVATE_HOST_SUFFIXES),
            f"{label}: private document or local host")
    require(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+", host) is not None,
            f"{label}: public DNS hostname required")
    require(re.fullmatch(r"[a-z][a-z0-9-]*", host.rsplit(".", 1)[-1]) is not None,
            f"{label}: numeric/encoded IP hostname is not allowed")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise CatalogueError(f"{label}: IP destinations are not public catalogue links")
    require(not parsed.fragment or re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", parsed.fragment) is not None,
            f"{label}: only a named anchor is allowed")
    return value


def health(value: Any, label: str, link: bool = False) -> dict[str, Any]:
    require(isinstance(value, dict), f"{label}: object required")
    allowed = {"state", "checked_at", "summary"} if link else {"state", "detail", "checked_sources", "failed_sources"}
    required = {"state", "checked_at", "summary"} if link else {"state", "detail"}
    require(required <= value.keys() <= allowed, f"{label}: unexpected/missing field")
    result = dict(value)
    states = {"reachable", "restricted", "unavailable", "unverified"} if link else {"healthy", "partial", "stale", "failed"}
    result["state"] = text(result["state"], label + ".state", 30)
    require(result["state"] in states, f"{label}: unknown state")
    result["summary" if link else "detail"] = text(result["summary" if link else "detail"], label, 1000)
    if link:
        result["checked_at"] = iso_time(result["checked_at"], label + ".checked_at")
    else:
        for key in ("checked_sources", "failed_sources"):
            if key in result:
                require(type(result[key]) is int and 0 <= result[key] <= 10000, f"{label}.{key}: invalid count")
        if "checked_sources" in result and "failed_sources" in result:
            require(result["failed_sources"] <= result["checked_sources"], f"{label}: failures exceed checked sources")
    return result


def validate_catalogue(data: Any, *, refreshed_at: str | None = None,
                       changed_at: str | None = None, refresh_health: dict | None = None) -> dict:
    """Return a copied, normalized public catalogue; never modify caller data."""
    require(isinstance(data, dict) and set(data) == {"metadata", "records"}, "Catalogue requires metadata and records only")
    meta, rows = data["metadata"], data["records"]
    require(isinstance(meta, dict) and meta.keys() <= META_FIELDS, "Unexpected metadata field")
    require(isinstance(rows, list) and 0 < len(rows) <= 5000, "Catalogue requires 1-5000 public records")
    result = copy.deepcopy(data)
    metadata = result["metadata"]
    metadata["title"] = text(meta.get("title", "System8 Microsoft 365 catalogue"), "metadata.title", 200)
    metadata["as_of"] = iso_date(meta.get("as_of"), "metadata.as_of")
    for key in ("summary", "version_note", "exclusions"):
        if key in metadata:
            metadata[key] = text(metadata[key], "metadata." + key)
    for key in ("coverage", "verification"):
        if key in metadata:
            metadata[key] = text_list(metadata[key], "metadata." + key)
    if refreshed_at is not None: metadata["last_refreshed"] = refreshed_at
    if changed_at is not None: metadata["last_changed"] = changed_at
    if refresh_health is not None: metadata["refresh_health"] = refresh_health
    for key in ("last_refreshed", "last_changed"):
        if key in metadata:
            metadata[key] = iso_time(metadata[key], "metadata." + key)
    if "last_changed" in metadata and "last_refreshed" in metadata:
        require(metadata["last_changed"] <= metadata["last_refreshed"], "Last changed cannot follow last refreshed")
    if "refresh_health" in metadata:
        metadata["refresh_health"] = health(metadata["refresh_health"], "metadata.refresh_health")
    seen = set()
    for row in result["records"]:
        require(isinstance(row, dict) and REQUIRED_FIELDS <= row.keys() <= RECORD_FIELDS, "Unexpected/missing public record field")
        key = text(row["id"], "record.id", 128)
        require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", key) is not None and key not in seen,
                "Invalid or duplicate record ID")
        seen.add(key)
        for field in ("name", "category", "group", "purpose", "version", "status", "status_detail", "availability"):
            row[field] = text(row[field], key + "." + field, 4000 if field in ("purpose", "status_detail") else 1000)
        require(row["access"] in ACCESS, key + ": explicit public/restricted access required")
        row["checked_at"] = checked_time(row["checked_at"], key + ".checked_at")
        row["notes"] = text_list(row["notes"], key + ".notes", 30)
        if row.get("command") is not None:
            row["command"] = text(row["command"], key + ".command", 300)
        if "attribution" in row:
            row["attribution"] = text(row["attribution"], key + ".attribution", 2000)
        require(isinstance(row["links"], list) and len(row["links"]) <= 20, key + ": bounded links required")
        seen_links = set()
        for link in row["links"]:
            require(isinstance(link, dict) and set(link) == {"label", "url", "access"}, key + ": unexpected link field")
            link["label"] = text(link["label"], key + ".link.label", 200)
            link["url"] = url(link["url"], key + ".link.url")
            require(link["access"] in ACCESS, key + ": explicit link access required")
            require(link["url"] not in seen_links, key + ": duplicate link")
            seen_links.add(link["url"])
            if row["access"] == "Private / restricted":
                require(link["access"] == "Private / restricted", key + ": private links cannot become public")
        if not row["links"]:
            require(row["access"] == "Private / restricted" and "unavailable publicly" in row["availability"].lower(),
                    key + ": no link needs explicit private/public-unavailability state")
        if "link_health" in row:
            row["link_health"] = health(row["link_health"], key + ".link_health", True)
    count = len(result["records"])
    browsers = sum(r["category"] == "Browser tool" for r in result["records"])
    packages = sum(r["category"] == "Microsoft 365 operator package" for r in result["records"])
    metadata.update(record_count=count, browser_tool_count=browsers, operator_package_count=packages)
    # Count prose is generated too; retaining a previous snapshot's coverage
    # sentence would contradict a newly discovered record even with correct UI.
    metadata["coverage"] = [
        f"{browsers} browser tools and {packages} M365 operator packages, with related sites, scripts, installers, modules and prepared delivery packs.",
        f"{count} records include collections, supporting components and earlier versions; they are not {count} independent products.",
        "Public metadata describes the known development register. It is not a tenant-wide deployed-app inventory.",
    ]
    return result


def escaped(value: Any) -> str:
    return html.escape(str(value), quote=True)


def readable_time(value: str) -> str:
    if "T" in value:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return f"{parsed.day} {parsed.strftime('%B %Y')} at {parsed.strftime('%H:%M UTC')}"
    parsed = date.fromisoformat(value)
    return f"{parsed.day} {parsed.strftime('%B %Y')}"


def options(values: list[str], preferred: tuple[str, ...], first: str,
            labels: dict[str, str] | None = None) -> str:
    ordered = [value for value in preferred if value in values]
    ordered += sorted(set(values) - set(ordered), key=str.casefold)
    return '<option value="">' + escaped(first) + '</option>' + ''.join(
        '<option value="' + escaped(value) + '">' + escaped((labels or {}).get(value, value)) + '</option>'
        for value in ordered)


def card(row: dict) -> str:
    private = row["access"] == "Private / restricted"
    attrs = ' '.join(f'data-{name}="{escaped(row[field])}"' for name, field in (
        ("id", "id"), ("category", "group"), ("status", "status"), ("access", "access")))
    pieces = [f'<article class="catalogue-card" id="{escaped(row["id"])}" {attrs}>',
              '<div class="card-top"><p class="item-category">' + escaped(row["category"]) + '</p>',
              '<span class="badge ' + BADGES.get(row["status"], "source") + '">' + escaped(row["status"]) + '</span></div>',
              '<h3>' + escaped(row["name"]) + '</h3><div class="version">' + escaped(row["version"])]
    if private: pieces.append('<span class="access-label">Private access</span>')
    pieces.append('</div>')
    if row.get("command"): pieces.append('<p><code>' + escaped(row["command"]) + '</code></p>')
    pieces += ['<p class="purpose">' + escaped(row["purpose"]) + '</p>',
               '<p class="status-detail">' + escaped(row["status_detail"]) + '</p>']
    if "link_health" in row:
        h = row["link_health"]
        pieces.append('<p class="status-detail">Link check · ' + escaped(h["state"]) + ': ' + escaped(h["summary"]) +
                      ' <time datetime="' + escaped(h["checked_at"]) + '">' + escaped(readable_time(h["checked_at"])) + '</time>.</p>')
    if row["links"]:
        pieces.append('<div class="item-links">')
        for link in row["links"]:
            external = urlsplit(link["url"]).hostname != "365.system8.com.au"
            target = ' target="_blank" rel="noopener noreferrer"' if external else ''
            pieces.append('<a class="item-link" href="' + escaped(link["url"]) + '"' + target + '>' +
                          escaped(link["label"]) + '<span aria-hidden="true"> ↗</span></a>')
        pieces.append('</div>')
    else:
        pieces.append('<p class="unavailable">No public download</p>')
    pieces += ['<details><summary>Scope and availability</summary><p>' + escaped(row["availability"]) + '</p>',
               '<p>Record evidence checked: <time datetime="' + escaped(row["checked_at"]) + '">' +
               escaped(readable_time(row["checked_at"])) + '</time>.</p>']
    if row["notes"]: pieces.append('<ul>' + ''.join('<li>' + escaped(n) + '</li>' for n in row["notes"]) + '</ul>')
    if row.get("attribution"): pieces.append('<p>Attribution: ' + escaped(row["attribution"]) + '</p>')
    pieces.append('</details></article>')
    return ''.join(pieces)


def render_html(data: dict) -> str:
    meta, rows = data["metadata"], data["records"]
    n, b, p = (meta[k] for k in ("record_count", "browser_tool_count", "operator_package_count"))
    stamp = '<p class="updated"><span class="date-dot" aria-hidden="true"></span>Status snapshot · <time datetime="' + meta["as_of"] + '">' + escaped(readable_time(meta["as_of"])) + '</time></p>'
    # These stable elements are also the safe targets for the independent,
    # same-origin refresh-health JSON reader. Operational checks need not create
    # a source commit or rerender the full catalogue when its content is unchanged.
    checked = meta.get("last_refreshed", meta["as_of"])
    freshness = 'Last refreshed: <time id="catalogue-last-checked" datetime="' + escaped(checked) + '">' + escaped(readable_time(checked)) + '</time>.'
    if "last_changed" in meta:
        freshness += ' Catalogue changed: <time id="catalogue-last-changed" datetime="' + escaped(meta["last_changed"]) + '">' + escaped(readable_time(meta["last_changed"])) + '</time>.'
    refresh_summary = 'Recorded snapshot; automatic refresh status is not available.'
    if "refresh_health" in meta:
        h = meta["refresh_health"]
        refresh_summary = 'Refresh ' + escaped(h["state"]) + ': ' + escaped(h["detail"])
    fresh_html = '<p class="status-detail" id="catalogue-refresh-status" role="status">' + refresh_summary + '</p><p class="status-detail">' + freshness + '</p>'
    category_options = options([r["group"] for r in rows], DEFAULT_GROUPS, "All categories")
    status_options = options([r["status"] for r in rows], DEFAULT_STATUSES, "All statuses")
    access_options = options([r["access"] for r in rows], ACCESS, "All access", {"Public": "Public links"})
    verification = ''.join('<li>' + escaped(v) + '</li>' for v in meta.get("verification", []))
    version_note = escaped(meta.get("version_note", "Individual package, shared module, distribution bundle and vendor runtime versions are recorded separately."))
    embedded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Explore System8 Microsoft 365 tools, sites and packages, with direct links, versions and current development status."><meta name="color-scheme" content="light"><link rel="canonical" href="https://365.system8.com.au/catalogue/"><title>{escaped(meta['title'])} · System8</title><link rel="stylesheet" href="catalogue.css"><script src="catalogue.js" defer></script></head>
<body id="top"><a class="skip-link" href="#catalogue">Skip to catalogue</a><header class="site-header"><nav class="shell" aria-label="Main navigation"><a class="brand" href="/">system<span>8</span></a><div class="nav-links"><a href="/">365 dashboard</a><a href="/tools/">Browser tools</a><a href="/catalogue/" aria-current="page">Catalogue</a></div></nav></header>
<main><section class="hero shell"><p class="eyebrow">System8 development register</p><h1>Our Microsoft 365<br><span>tools, sites &amp; packages.</span></h1><p class="hero-copy">Find what each development does, open the right tool or package, and see where it stands today.</p><div class="hero-bottom">{stamp}<div class="download-links"><a href="catalogue.csv" download>Download CSV <span aria-hidden="true">↓</span></a><a href="catalogue.json" download>JSON <span aria-hidden="true">↓</span></a></div></div>{fresh_html}<div class="stats" aria-label="Catalogue totals"><div><strong>{b}</strong><span>browser tools</span></div><div><strong>{p}</strong><span>M365 operator packages</span></div><div><strong>{n}</strong><span>catalogue records</span></div></div></section>
<section class="shell status-note" aria-label="Understanding status"><div class="note-mark" aria-hidden="true">i</div><p><strong>Status and availability.</strong> A published page is available to open; it does not prove live tenant acceptance. Source releases, private previews, prepared packs and withdrawn downloads keep their own status below. Link checks are recorded separately from development status.</p></section>
<section class="shell catalogue-section" id="catalogue" aria-labelledby="catalogue-title"><div class="section-heading"><h2 id="catalogue-title">Explore the catalogue</h2><p>Search a workload, feature, name or command.</p></div><form class="filters" id="filters" role="search" action="#catalogue"><div class="search-control"><label for="search">Search</label><input id="search" name="search" type="search" placeholder="Try SharePoint, licensing, Copilot or s8access" autocomplete="off"></div><div><label for="category">Category</label><select id="category">{category_options}</select></div><div><label for="status">Status</label><select id="status">{status_options}</select></div><div><label for="access">Access</label><select id="access">{access_options}</select></div><button id="clear" type="button">Clear filters</button></form><p class="result-count" id="result-count" role="status" aria-live="polite">Showing all {n} records</p><div class="catalogue-grid" id="records">{chr(10).join(card(r) for r in rows)}</div><div class="empty" id="empty" hidden><h3>No matching records</h3><p>Try a broader term or clear the category, status and access filters.</p><button type="button" id="empty-clear">Clear filters</button></div><noscript><p class="noscript">JavaScript is disabled. All {n} records and links are displayed; use your browser’s Find command to search.</p></noscript></section>
<section class="shell about" aria-labelledby="about-title"><h2 id="about-title">About this catalogue</h2><div class="about-grid"><div><h3>What is counted</h3><p>The {n} records include {b} browser tools, {p} M365 operator packages, sites, supporting modules, scripts, installers, delivery packs and retained versions. Collections and variants are labelled; they are not extra independent products.</p></div><div><h3>What the status means</h3><p>Page availability, source presence, package integrity and live tenant acceptance are different checks. Refresh timestamps and link health describe the checks that ran; missing source evidence is not a healthy result. This is not a tenant-wide inventory of deployed apps.</p></div><div><h3>Private access stays private</h3><p>Private sites remain restricted. Private packages and build packs have no public download unless one already exists. This page publishes descriptions and links, not private source archives or tenant data.</p></div><div><h3>Versions and attribution</h3><p>{version_note} Adapted community samples and redistributed queries retain their original attribution.</p></div></div><details class="verification"><summary>Verification notes</summary><ul>{verification}</ul></details></section></main>
<footer class="site-footer"><div class="shell"><a class="brand" href="/">system<span>8</span></a><p>Microsoft 365 clarity, with evidence and explicit limits.</p><a href="#top" id="back-top">Back to top ↑</a></div></footer>
<script id="catalogue-data" type="application/json">{embedded}</script></body></html>
'''


def csv_cell(value: Any) -> str:
    if value is None: return ""
    value = str(value)
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def render_csv(data: dict) -> bytes:
    fields = ("id", "name", "category", "group", "version", "purpose", "status", "status_detail",
              "access", "availability", "command", "links", "notes", "attribution", "checked_at", "link_health")
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=fields, lineterminator="\r\n")
    writer.writeheader()
    for row in data["records"]:
        values = {field: row.get(field, "") for field in fields}
        values["links"] = " | ".join(link["label"] + ": " + link["url"] for link in row["links"])
        values["notes"] = " | ".join(row["notes"])
        h = row.get("link_health")
        values["link_health"] = f"{h['state']} | {h['checked_at']} | {h['summary']}" if h else ""
        writer.writerow({key: csv_cell(value) for key, value in values.items()})
    return output.getvalue().encode("utf-8-sig")


def render_catalogue(data: Any, *, refreshed_at: str | None = None,
                     changed_at: str | None = None, refresh_health: dict | None = None) -> dict[str, bytes]:
    """Produce the three generated assets; CSS and JS remain unchanged."""
    public = validate_catalogue(data, refreshed_at=refreshed_at, changed_at=changed_at, refresh_health=refresh_health)
    require(len(json.dumps(public, ensure_ascii=False).encode("utf-8")) <= 8 * 1024 * 1024,
            "Normalized public catalogue exceeds size limit")
    rendered = {
        "index.html": render_html(public).encode("utf-8"),
        "catalogue.json": (json.dumps(public, indent=2, ensure_ascii=False) + "\n").encode("utf-8"),
        "catalogue.csv": render_csv(public),
    }
    require(sum(len(v) for v in rendered.values()) <= 16 * 1024 * 1024, "Rendered catalogue exceeds size limit")
    return rendered


def write_catalogue(data: Any, destination: Path | str, *, asset_dir: Path | str,
                    refreshed_at: str | None = None, changed_at: str | None = None,
                    refresh_health: dict | None = None) -> dict[str, bytes]:
    """Validate everything before writing an explicit five-file release tree.

    The caller stages/promotes the completed directory atomically; this function
    does not publish it or modify a live release pointer.
    """
    output = Path(destination)
    assets = Path(asset_dir)
    generated = render_catalogue(data, refreshed_at=refreshed_at, changed_at=changed_at, refresh_health=refresh_health)
    for name in ASSETS:
        p = assets / name
        require(p.is_file() and not p.is_symlink(), "Missing regular static asset: " + name)
        generated[name] = p.read_bytes()
    require(not output.is_symlink(), "Output directory cannot be a symlink")
    if output.exists():
        require(output.is_dir() and all(p.name in RELEASE_FILES and p.is_file() and not p.is_symlink()
                                       for p in output.iterdir()), "Output contains unreviewed files or symlinks")
    output.mkdir(parents=True, exist_ok=True)
    for name, content in generated.items():
        (output / name).write_bytes(content)
    return generated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Validated public metadata JSON, never raw private discovery")
    parser.add_argument("--output-dir", required=True, type=Path, help="Candidate directory, not a live release")
    parser.add_argument("--asset-dir", type=Path, default=Path(__file__).resolve().parents[1] / "public" / "catalogue")
    parser.add_argument("--refreshed-at", help="Aware ISO8601 refresh time")
    parser.add_argument("--changed-at", help="Aware ISO8601 content-change time")
    parser.add_argument("--refresh-health", type=Path, help="Optional bounded public refresh-health JSON")
    args = parser.parse_args()
    require(args.input.stat().st_size <= 16 * 1024 * 1024, "Input catalogue exceeds size limit")
    data = json.loads(args.input.read_text(encoding="utf-8-sig"))
    refresh = json.loads(args.refresh_health.read_text()) if args.refresh_health else None
    files = write_catalogue(data, args.output_dir, asset_dir=args.asset_dir,
                            refreshed_at=args.refreshed_at, changed_at=args.changed_at, refresh_health=refresh)
    print(json.dumps({"files": sorted(files), "record_count": len(data["records"]), "published": False}))


if __name__ == "__main__":
    main()
