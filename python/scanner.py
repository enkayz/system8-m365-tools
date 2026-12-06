"""Site Estate Scanner core (Python).

Runs anywhere CPython runs, including in the browser via Pyodide (WASM):
the scan executes entirely on the client machine. Pure stdlib only —
csv, io, json, re, datetime — so the same module is unit-tested with the
system python3 and inside the browser WASM runtime unchanged.

Input is a reshaped site inventory CSV (one row per site). Output is a
remediation-ordered queue of sites with ranked findings. Unknowns in the
supplied data are reported as their own findings, never treated as clean.
"""
import csv
import io
import json
import re
from datetime import date

MAX_BYTES = 1048576
FINDING_TYPES = [
    "PublicExternalSite", "OwnerlessSite", "DepartedOwnerSite", "ExternalSharingAllowed",
    "PublicSite", "StaleSite", "UnlabelledSite", "LargeMembershipSite", "SingleOwnerSite",
    "OwnerStatusUnknown", "ActivityUnknown", "LabelUnknown", "PrivacyUnknown", "ExternalSharingUnknown", "OwnerWithManySites",
]
FINDING_RANK = {t: i + 1 for i, t in enumerate(FINDING_TYPES[:-1])}
COLUMNS = ["SiteId", "SiteUrl", "Title", "Owner", "OwnerStatus", "OwnerCount", "LastActivity",
           "Privacy", "ExternalSharing", "SensitivityLabel", "MemberCount"]
LIMITATION = ("Supplied inventory only, assessed against the entered review date and thresholds. "
              "This scanner did not sign in, connect to a tenant, or check live site permissions, "
              "activity, labels or membership; values are exactly as supplied in the reshaped CSV. "
              "Unknown means the supplied data did not say, not that the site is clean.")

_DOT_ATOM = re.compile(r"[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*")
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _parse_date(value, name):
    if not isinstance(value, str) or not _DATE_RE.fullmatch(value):
        raise ValueError(f"{name} must be a YYYY-MM-DD date.")
    y, m, d = (int(p) for p in value.split("-"))
    try:
        parsed = date(y, m, d)
    except ValueError:
        raise ValueError(f"{name} must be a real date from 2000-01-01 to 2099-12-31.") from None
    if y < 2000 or y > 2099:
        raise ValueError(f"{name} must be a real date from 2000-01-01 to 2099-12-31.")
    return parsed


def _normalised_address(value, row):
    parts = value.split("@")
    valid = len(parts) == 2
    if valid:
        local, domain = parts
        labels_ok = all(
            1 <= len(label) <= 63 and re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?", label)
            for label in domain.split(".")
        )
        valid = (bool(_DOT_ATOM.fullmatch(local)) and len(local) <= 64 and bool(domain)
                 and len(domain) <= 253 and labels_ok)
    if len(value) > 254 or not valid:
        raise ValueError(f"Row {row}: Owner must be a bare ASCII email address without spaces or prefixes.")
    return value.lower()


def _whole_text(value, name, minimum, maximum, row):
    if not re.fullmatch(r"[0-9]+", value or ""):
        raise ValueError(f"Row {row}: {name} must be a whole number from {minimum} to {maximum}.")
    n = int(value)
    if not minimum <= n <= maximum:
        raise ValueError(f"Row {row}: {name} must be a whole number from {minimum} to {maximum}.")
    return n


def _whole_opt(value, name, minimum, maximum, default):
    if value is None:
        value = default
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        raise ValueError(f"{name} must be a whole number from {minimum} to {maximum}.")
    return value


def _parse_records(text):
    """Strict CSV record parser mirroring the JS engine: LF/CRLF only, quotes only at field start."""
    records = []
    row = []
    field = []
    state = "start"
    i = 0
    while i < len(text):
        c = text[i]
        if state == "quoted":
            if c == '"':
                if i + 1 < len(text) and text[i + 1] == '"':
                    field.append('"')
                    i += 2
                    continue
                state = "closed"
            else:
                field.append(c)
            i += 1
            continue
        if c == ",":
            row.append("".join(field))
            field = []
            state = "start"
            i += 1
            continue
        if c == "\r" or c == "\n":
            if c == "\r":
                if i + 1 >= len(text) or text[i + 1] != "\n":
                    raise ValueError("CSV requires LF or CRLF line endings.")
                i += 1
            row.append("".join(field))
            field = []
            state = "start"
            records.append(row)
            row = []
            i += 1
            continue
        if state == "closed":
            raise ValueError("Invalid CSV: characters after a closing quote.")
        if c == '"':
            if state != "start":
                raise ValueError("Invalid CSV quote.")
            state = "quoted"
        else:
            field.append(c)
            state = "bare"
        i += 1
    if state == "quoted":
        raise ValueError("Invalid CSV: unclosed quote.")
    if field or row or state != "start":
        row.append("".join(field))
        records.append(row)
    return records


def _parse_csv(text):
    if not isinstance(text, str) or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValueError("Use UTF-8 CSV of at most 1 MiB.")
    if text.startswith("\ufeff"):
        text = text[1:]
    records = _parse_records(text)
    if not records or records[0] != COLUMNS:
        raise ValueError(f"Use the exact CSV header {','.join(COLUMNS)}.")
    if not 2 <= len(records) <= 1001:
        raise ValueError("Supply 1-1,000 site rows.")
    seen_ids, seen_urls = set(), set()
    sites = []
    for i, r in enumerate(records[1:]):
        n = i + 2
        if len(r) != len(COLUMNS):
            raise ValueError(f"Row {n}: exactly {len(COLUMNS)} columns required; blank rows are not allowed.")
        (site_id, site_url, title, owner_raw, owner_status, owner_count_raw, last_activity,
         privacy, external_sharing, sensitivity_label, member_count_raw) = r
        if not site_id or len(site_id) > 100 or site_id.strip() != site_id:
            raise ValueError(f"Row {n}: SiteId is required (at most 100 characters, no surrounding spaces).")
        if not title or len(title) > 200:
            raise ValueError(f"Row {n}: Title is required (at most 200 characters).")
        if not re.fullmatch(r"https://[^\s\"<>]+", site_url) or len(site_url) > 500:
            raise ValueError(f"Row {n}: SiteUrl must be an https:// URL without spaces (at most 500 characters).")
        if owner_status not in ("active", "disabled", "left", "unknown"):
            raise ValueError(f"Row {n}: OwnerStatus must be exactly active, disabled, left or unknown.")
        owner_count = _whole_text(owner_count_raw, "OwnerCount", 0, 10000, n)
        owner = "" if owner_raw == "" else _normalised_address(owner_raw, n)
        if owner == "" and owner_count != 0:
            raise ValueError(f"Row {n}: Owner is blank but OwnerCount is {owner_count}; blank Owner means ownerless, so OwnerCount must be 0.")
        if owner != "" and owner_count == 0:
            raise ValueError(f"Row {n}: Owner is supplied but OwnerCount is 0; OwnerCount must be at least 1 when Owner is present.")
        if owner == "" and owner_status != "unknown":
            raise ValueError(f"Row {n}: OwnerStatus must be unknown when Owner is blank.")
        if last_activity != "Unknown":
            _parse_date(last_activity, f"Row {n} LastActivity")
        if privacy not in ("private", "public", "unknown"):
            raise ValueError(f"Row {n}: Privacy must be exactly private, public or unknown.")
        if external_sharing not in ("allowed", "blocked", "unknown"):
            raise ValueError(f"Row {n}: ExternalSharing must be exactly allowed, blocked or unknown.")
        if not sensitivity_label or len(sensitivity_label) > 100 or sensitivity_label.strip() != sensitivity_label:
            raise ValueError(f"Row {n}: SensitivityLabel is required (at most 100 characters, no surrounding spaces).")
        if sensitivity_label not in ("none", "unknown") and sensitivity_label.lower() in ("none", "unknown"):
            raise ValueError(f"Row {n}: SensitivityLabel none and unknown are reserved tokens and must be written in lower case.")
        member_count = _whole_text(member_count_raw, "MemberCount", 0, 1000000, n)
        if site_id in seen_ids:
            raise ValueError(f"Row {n}: duplicate SiteId.")
        if site_url in seen_urls:
            raise ValueError(f"Row {n}: duplicate SiteUrl.")
        seen_ids.add(site_id)
        seen_urls.add(site_url)
        sites.append({
            "siteId": site_id, "siteUrl": site_url, "title": title, "owner": owner,
            "ownerStatus": owner_status, "ownerCount": owner_count, "lastActivity": last_activity,
            "privacy": privacy, "externalSharing": external_sharing,
            "sensitivityLabel": sensitivity_label, "memberCount": member_count,
        })
    return sites


def scan(text, review_date=None, stale_days=365, large_member_threshold=500, owner_site_threshold=20):
    """Scan supplied inventory CSV text. Returns the full result dict (JSON-ready)."""
    if not review_date:
        raise ValueError("A review date is required: choose the date to assess activity against.")
    review = _parse_date(review_date, "Review date")
    opts = {
        "reviewDate": review_date,
        "staleDays": _whole_opt(stale_days, "Stale threshold (days)", 1, 3650, 365),
        "largeMemberThreshold": _whole_opt(large_member_threshold, "Large membership threshold", 1, 100000, 500),
        "ownerSiteThreshold": _whole_opt(owner_site_threshold, "Owner sites threshold", 2, 1000, 20),
    }
    sites = _parse_csv(text)

    owner_map = {}
    for site in sites:
        if not site["owner"]:
            continue
        o = owner_map.setdefault(site["owner"], {
            "owner": site["owner"], "sites": 0, "publicSites": 0, "externalAllowedSites": 0,
            "staleSites": 0, "unlabelledSites": 0, "statuses": set(),
        })
        o["sites"] += 1
        o["statuses"].add(site["ownerStatus"])
        if site["privacy"] == "public":
            o["publicSites"] += 1
        if site["externalSharing"] == "allowed":
            o["externalAllowedSites"] += 1
        if site["sensitivityLabel"] == "none":
            o["unlabelledSites"] += 1
        if site["lastActivity"] != "Unknown":
            inactive = (review - _parse_date(site["lastActivity"], "LastActivity")).days
            if inactive > opts["staleDays"]:
                o["staleSites"] += 1
    owner_summary = sorted(
        ({**{k: v for k, v in o.items() if k != "statuses"}, "statuses": sorted(o["statuses"])}
         for o in owner_map.values()),
        key=lambda o: o["owner"],
    )

    findings = []
    queue = []
    for idx, site in enumerate(sites):
        days_inactive = None
        if site["lastActivity"] != "Unknown":
            days_inactive = (review - _parse_date(site["lastActivity"], "LastActivity")).days
            if days_inactive < 0:
                raise ValueError(f"Row {idx + 2}: LastActivity is after the review date.")
        base = {"siteId": site["siteId"], "siteUrl": site["siteUrl"], "title": site["title"],
                "owner": site["owner"] or None}
        site_findings = []

        def add(type_, count, detail):
            findings.append({**base, "type": type_, "count": count, "detail": detail})
            site_findings.append(type_)

        if site["privacy"] == "public" and site["externalSharing"] == "allowed":
            add("PublicExternalSite", None, "Privacy is public and external sharing is allowed in the supplied data.")
        if not site["owner"] or site["ownerCount"] == 0:
            add("OwnerlessSite", None, "No owner is supplied for this site.")
        if site["owner"] and site["ownerStatus"] in ("left", "disabled"):
            add("DepartedOwnerSite", None, f"The supplied primary owner is marked {site['ownerStatus']}.")
        if site["externalSharing"] == "allowed":
            add("ExternalSharingAllowed", None, "External sharing is allowed in the supplied data.")
        if site["privacy"] == "public":
            add("PublicSite", None, "Privacy is public in the supplied data.")
        if days_inactive is not None and days_inactive > opts["staleDays"]:
            add("StaleSite", days_inactive,
                f"Last activity {site['lastActivity']} is {days_inactive} day(s) before the review date "
                f"(entered stale threshold {opts['staleDays']} days).")
        if site["sensitivityLabel"] == "none":
            add("UnlabelledSite", None, "SensitivityLabel is none in the supplied data.")
        if site["memberCount"] >= opts["largeMemberThreshold"]:
            add("LargeMembershipSite", site["memberCount"],
                f"{site['memberCount']} members in the supplied data (entered large-membership threshold {opts['largeMemberThreshold']}).")
        if site["ownerCount"] == 1:
            add("SingleOwnerSite", None, "Exactly one owner is supplied for this site.")
        if site["owner"] and site["ownerStatus"] == "unknown":
            add("OwnerStatusUnknown", None, "OwnerStatus is unknown in the supplied data; departed-owner status cannot be assessed.")
        if site["lastActivity"] == "Unknown":
            add("ActivityUnknown", None, "LastActivity is Unknown in the supplied data; staleness cannot be assessed.")
        if site["sensitivityLabel"] == "unknown":
            add("LabelUnknown", None, "SensitivityLabel is unknown in the supplied data.")
        if site["privacy"] == "unknown":
            add("PrivacyUnknown", None, "Privacy is unknown in the supplied data.")
        if site["externalSharing"] == "unknown":
            add("ExternalSharingUnknown", None, "ExternalSharing is unknown in the supplied data.")

        site_findings.sort(key=lambda t: FINDING_RANK.get(t, 15))
        queue.append({**site, "queue": 0, "daysInactive": days_inactive,
                      "findings": site_findings, "topFinding": site_findings[0] if site_findings else None})

    for o in owner_summary:
        if o["sites"] >= opts["ownerSiteThreshold"]:
            findings.append({
                "type": "OwnerWithManySites", "siteId": None, "siteUrl": None, "title": None,
                "owner": o["owner"], "count": o["sites"],
                "detail": f"{o['sites']} supplied sites list this primary owner (entered threshold {opts['ownerSiteThreshold']}).",
            })

    def queue_rank(q):
        return min((FINDING_RANK.get(t, 15) for t in q["findings"]), default=99)

    def sort_key(q):
        # oldest dated activity first; unknown activity after dated within same rank
        return (
            queue_rank(q),
            1 if q["daysInactive"] is None else 0,
            -(q["daysInactive"] or 0),
            -q["memberCount"],
            q["siteUrl"],
            q["siteId"],
        )

    queue.sort(key=sort_key)
    for i, q in enumerate(queue):
        q["queue"] = i + 1

    findings.sort(key=lambda f: (FINDING_RANK.get(f["type"], 15), f["siteId"] or f["owner"] or ""))
    by_type = {t: sum(1 for f in findings if f["type"] == t) for t in FINDING_TYPES}
    return {
        "version": "1.0.0",
        "options": opts,
        "reviewDate": opts["reviewDate"],
        "input": sites,
        "queue": queue,
        "findings": findings,
        "ownerSummary": owner_summary,
        "counts": {
            "sites": len(sites),
            "owners": len(owner_summary),
            "findings": len(findings),
            "sitesWithFindings": sum(1 for q in queue if q["findings"]),
            "byType": by_type,
        },
    }


def export_json(data):
    return json.dumps({**data, "limitation": LIMITATION}, indent=2)


def _cell(value):
    s = str(value if value is not None else "")
    if re.match(r"^[\s\ufeff]*[=+@\-]", s) or (s and s[0] in "\t\r\n"):
        s = "'" + s
    return s


def export_csv(data):
    owner_types = {}
    for f in data["findings"]:
        if f["type"] == "OwnerWithManySites":
            owner_types.setdefault(f["owner"], []).append(f["type"])
    header = ["Queue", "SiteId", "SiteUrl", "Title", "Owner", "OwnerStatus", "OwnerCount", "LastActivity",
              "Privacy", "ExternalSharing", "SensitivityLabel", "MemberCount", "DaysInactive", "TopFinding",
              "Findings", "ReviewDate", "StaleDays", "LargeMemberThreshold", "OwnerSiteThreshold", "Limitation"]
    out = io.StringIO(newline="")
    writer = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    writer.writerow(header)
    for q in data["queue"]:
        types = list(q["findings"]) + owner_types.get(q["owner"], []) if q["owner"] else list(q["findings"])
        writer.writerow([_cell(v) for v in [
            q["queue"], q["siteId"], q["siteUrl"], q["title"], q["owner"] or "", q["ownerStatus"], q["ownerCount"],
            q["lastActivity"], q["privacy"], q["externalSharing"], q["sensitivityLabel"], q["memberCount"],
            "Unknown" if q["daysInactive"] is None else q["daysInactive"], q["topFinding"] or "",
            "; ".join(types), data["reviewDate"], data["options"]["staleDays"],
            data["options"]["largeMemberThreshold"], data["options"]["ownerSiteThreshold"], LIMITATION,
        ]])
    return out.getvalue()
