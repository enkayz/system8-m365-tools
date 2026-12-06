import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from scanner import scan, export_json, export_csv, FINDING_TYPES  # noqa: E402

HEADER = "SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount"
CLEAN = "S1,https://contoso.sharepoint.com/sites/team,Team Hub,owner@example.com,active,3,2026-11-01,private,blocked,Confidential,42"
OPTS = dict(review_date="2026-12-07", stale_days=365, large_member_threshold=500, owner_site_threshold=20)
RISKY = HEADER + """
S-clean2,https://contoso.sharepoint.com/sites/zclean,Other Clean,other@example.com,active,2,2026-11-20,private,blocked,Confidential,5
S-departed,https://contoso.sharepoint.com/sites/old,Old Project,left@example.com,left,1,2024-01-01,private,blocked,Confidential,10
S-risk,https://contoso.sharepoint.com/sites/risk,Risky Hub,,unknown,0,Unknown,public,allowed,none,900
S-many,https://contoso.sharepoint.com/sites/many,Prolific Site,prolific@example.com,active,3,2026-11-01,private,blocked,Internal,42
S-many2,https://contoso.sharepoint.com/sites/many2,Prolific Site 2,prolific@example.com,active,2,2026-11-02,private,blocked,Internal,12
S-unknown,https://contoso.sharepoint.com/sites/unknown,Unknown Site,unk@example.com,active,2,Unknown,unknown,unknown,unknown,5
"""


def csv_with(row):
    return f"{HEADER}\n{row}\n"


def base_row(**over):
    cols = ["S1", "https://contoso.sharepoint.com/sites/team", "Team Hub", "owner@example.com",
            "active", "3", "2026-11-01", "private", "blocked", "Confidential", "42"]
    idx = {"SiteId": 0, "SiteUrl": 1, "Title": 2, "Owner": 3, "OwnerStatus": 4, "OwnerCount": 5,
           "LastActivity": 6, "Privacy": 7, "ExternalSharing": 8, "SensitivityLabel": 9, "MemberCount": 10}
    for k, v in over.items():
        cols[idx[k]] = v
    return ",".join(cols)


class ScannerTests(unittest.TestCase):
    def test_clean_site(self):
        r = scan(csv_with(CLEAN), **OPTS)
        self.assertEqual(r["counts"]["sites"], 1)
        self.assertEqual(r["counts"]["findings"], 0)
        self.assertEqual(r["queue"][0]["queue"], 1)
        self.assertIsNone(r["queue"][0]["topFinding"])
        self.assertEqual(r["queue"][0]["daysInactive"], 36)
        self.assertIn("OwnerlessSite", FINDING_TYPES)

    def test_risky_queue_and_counts(self):
        r = scan(RISKY, review_date="2026-12-07", stale_days=365, large_member_threshold=500, owner_site_threshold=2)
        self.assertEqual([q["siteId"] for q in r["queue"]],
                         ["S-risk", "S-departed", "S-unknown", "S-many", "S-many2", "S-clean2"])
        self.assertEqual(r["queue"][0]["topFinding"], "PublicExternalSite")
        self.assertEqual(r["queue"][0]["findings"],
                         ["PublicExternalSite", "OwnerlessSite", "ExternalSharingAllowed", "PublicSite",
                          "UnlabelledSite", "LargeMembershipSite", "ActivityUnknown"])
        self.assertEqual(r["counts"]["findings"], 15)
        self.assertEqual(r["counts"]["byType"]["OwnerWithManySites"], 1)
        many = [f for f in r["findings"] if f["type"] == "OwnerWithManySites"][0]
        self.assertEqual((many["owner"], many["count"]), ("prolific@example.com", 2))

    def test_validation_rejects_bad_rows(self):
        bad = [
            (csv_with(base_row(Privacy="semi")), "Privacy"),
            (csv_with(base_row(Owner="Owner <owner@example.com>")), "Owner must be"),
            (csv_with(base_row(Owner="", OwnerStatus="unknown", OwnerCount="2")), "Owner"),
            (csv_with(base_row(OwnerCount="0")), "Owner"),
            (csv_with(base_row(SiteUrl="http://contoso.sharepoint.com/sites/team")), "SiteUrl"),
            (csv_with(base_row(MemberCount="12.5")), "MemberCount"),
            (csv_with(base_row(LastActivity="2026-02-30")), "LastActivity"),
            (csv_with(base_row(SensitivityLabel="NONE")), "SensitivityLabel"),
            (f"{HEADER}\n{base_row()}\n{base_row()}\n", "duplicate SiteId"),
        ]
        for text, pattern in bad:
            with self.subTest(pattern=pattern):
                with self.assertRaisesRegex(ValueError, pattern):
                    scan(text, **OPTS)
        with self.assertRaisesRegex(ValueError, "after the review date"):
            scan(csv_with(base_row(LastActivity="2026-12-08")), **OPTS)

    def test_owner_status_unknown_is_a_finding_not_clean(self):
        r = scan(csv_with(base_row(OwnerStatus="unknown")), **OPTS)
        self.assertIn("OwnerStatusUnknown", r["queue"][0]["findings"])
        self.assertEqual(r["counts"]["byType"]["OwnerStatusUnknown"], 1)

    def test_trailing_newline_fields_rejected(self):
        row = 'S1,"https://contoso.sharepoint.com/sites/team\n",Team Hub,owner@example.com,active,3,2026-11-01,private,blocked,Confidential,42'
        with self.assertRaisesRegex(ValueError, "SiteUrl"):
            scan(csv_with(row), **OPTS)
        row2 = 'S1,https://contoso.sharepoint.com/sites/team,Team Hub,"owner@example.com\n",active,3,2026-11-01,private,blocked,Confidential,42'
        with self.assertRaisesRegex(ValueError, "Owner must be"):
            scan(csv_with(row2), **OPTS)
        with self.assertRaisesRegex(ValueError, "Review date"):
            scan(csv_with(CLEAN), review_date="2026-12-07\n", stale_days=365, large_member_threshold=500, owner_site_threshold=20)

    def test_strict_csv_dialect(self):
        with self.assertRaisesRegex(ValueError, "LF or CRLF"):
            scan(f"{HEADER}\r{CLEAN}\r", **OPTS)
        with self.assertRaisesRegex(ValueError, "Invalid CSV quote"):
            scan(csv_with(base_row(Title='ab"cd')), **OPTS)

    def test_feff_formula_title_prefixed_in_csv_export(self):
        r = scan(csv_with(base_row(Title="\ufeff=SUM(A1)")), **OPTS)
        self.assertIn("\"'\ufeff=SUM(A1)\"", export_csv(r))

    def test_exports_complete_and_formula_safe(self):
        import json
        r = scan(RISKY, review_date="2026-12-07", stale_days=365, large_member_threshold=500, owner_site_threshold=2)
        parsed = json.loads(export_json(r))
        self.assertEqual(parsed["version"], "1.0.0")
        self.assertIn("did not sign in", parsed["limitation"])
        self.assertEqual(len(parsed["findings"]), 15)
        csv_text = export_csv(r)
        lines = csv_text.strip().split("\r\n")
        self.assertEqual(len(lines), 7)
        self.assertTrue(lines[1].startswith('"1","S-risk"'))
        self.assertIn('"PublicExternalSite; OwnerlessSite', lines[1])
        formula = scan(csv_with(base_row(Title="=SUM(1+1)")), **OPTS)
        self.assertIn("\"'=SUM(1+1)\"", export_csv(formula))


if __name__ == "__main__":
    unittest.main(verbosity=2)
