# Word Merge Field Check

System8 · Version 1.0.0 · 22 December 2026 · `/tools/word-merge-field-check/`

Compare the merge field names in a Word template with the column headings in a new Excel recipient list.

## Prepare the two inputs

1. In Word, list the names of the **individual** merge fields you want to check, one per line. Enter the name literally or include one complete pair of Word display marks, as in `ProjectCode` or `«ProjectCode»`. Do not paste template paragraphs, field codes, switches, previewed values, or a recipient’s details. Address Block and Greeting Line combine multiple components: check them separately using **Match Fields** in Word.
2. In Excel, select **only the heading cells** from one row, in their original order. Copy them together and paste into **Excel column headings**. Tabs delimit columns; one heading alone is valid. Commas and semicolons are ordinary characters, not separators. Do not paste data rows. A single row of values cannot reliably be distinguished from a single row of headings; check your selection yourself.
3. Choose **Compare names**. Numbers refer to the pasted inputs, starting at 1, not to Word document lines or absolute worksheet columns. Repeated identical Word names appear once with all their line numbers. A validation error blocks the whole comparison. A rejected clipboard paste leaves the earlier input unchanged; edit that input or paste a valid replacement before comparing again. Any edit invalidates the previous result and download.

**Text contract.** LF and CRLF are accepted. Exactly one optional final record terminator is removed from either input; extra rows (even empty ones), blank field lines, blank heading cells and tabs within a field name are rejected. Case, leading/trailing and repeated spaces, underscores, punctuation and Unicode spelling are otherwise kept. The checker never trims, normalizes Unicode, guesses a CSV dialect, decodes quotes or changes a label to make it fit. `«…»` is a wrapper only on the Word side, and spaces *inside* it count. A comma-separated string is treated as one heading.

The tool does not parse Word instructions, quoted TSV or multiline cells. It rejects braces, unmatched or nested display marks, recognized instruction/switch syntax and composite or rule placeholders rather than interpreting them as individual fields. A heading like `"Cost"` includes both quote characters literally; ambiguous opening/doubled quotes that could change cell boundaries are rejected. If a name resembles unsupported syntax or Excel’s clipboard representation is not the actual heading, verify it directly in Word and Excel rather than simplifying it. Do not assume every unsupported Word construct can be recognized from plain text.

Each input is limited to 20,000 UTF-16 code units, with at most 128 field lines, 128 heading cells and 128 code units per name. Control characters, Unicode formatting controls, line/paragraph separators and isolated surrogates are not supported. The tool rejects oversized input, never truncates it. These are checker limits, not specifications for Word or Excel.

## Read the comparison

| Finding | What it means and what to do |
| --- | --- |
| Exact spelling | Exactly one heading equals the field name character for character. Preview it in Word; this is not a verified binding. Other similar headings, if any, stay separate. |
| No exact heading; similar spelling | A suggestion has the same spelling after lowercasing and removing ordinary spaces and underscores. This key is never used for an exact match. Check the indicated column in the workbook. |
| No exact heading; several candidates | Every candidate column is listed, including repeated headings. Choose nothing automatically. Confirm which column supplies the intended value. |
| Missing heading | No literal or similar spelling was found. Check for a renamed or omitted column. In the template copy, use **Insert Merge Field** for the intended column if needed. |
| Ambiguous; duplicate heading | Multiple columns have the very same literal heading. Check their contents in Excel, give them distinct headings in a copy, reconnect the list and run the check again. All duplicate headings are reported, even those absent from the Word field list. |
| Unused heading | No listed Word field has this exact spelling. Suggestions still count as unused by exact spelling. Keep an intentional extra column, or insert the intended field in Word. Do not delete source columns based on this list. |

Names in the comparison and export are delimited by double quotes to expose boundary spaces. `\"` inside a label denotes a literal quote and `\\` denotes a literal backslash. The checker does not infer misspellings beyond the stated comparison rule, semantic aliases, field formats, connector behavior or whether a recipient value is present.

## Check in Word and export

Work on a template copy. In **Mailings → Select Recipients → Use an Existing List**, choose the intended workbook and worksheet or table. If used, verify the individual Address Block and Greeting Line mappings in **Match Fields**. Turn on **Preview Results**. Use **Next** and **Previous** to inspect several recipients, including a record with an empty optional value. Compare each previewed field against the intended cell for that same recipient. Check for unexpected blanks, wrong columns or recipients, unresolved field names, punctuation and date/number formatting. Stop before **Finish & Merge** if the preview differs; fix the template or source and preview again. This tool never starts or sends a merge.

**Download checklist (.txt)** saves a UTF-8 plain-text checklist named `word-merge-field-check.txt`, with the version, UTC comparison time, findings, source positions and manual preview steps. Downloads contain the literal field names and headings, not a workbook, script, recipient report or confirmed Word mapping. Review where you save or share the file.

## Setup, permissions and custody

Modern browser with JavaScript modules enabled; no build, sign-in, file access, Microsoft 365 permissions, administrator consent, extra licence or API. Word and Excel are needed separately for working with the actual files. The page requests only its HTML, CSS and two JavaScript modules from the static host. There is no tenant access, upload, telemetry, clipboard polling, browser storage or service worker. Inputs are handled in tab memory. **Clear inputs** or reload to discard the in-page check. Downloaded files remain on your device until you delete them; the checker does not clear your operating-system clipboard, undo a download or restore edits you make in Word or Excel.

To run locally, from the source root:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:8000/tools/word-merge-field-check/`. Use HTTP rather than opening `index.html` as a local file so the browser can load the modules.

## Tests

```sh
node --test --test-reporter=tap tests/word-merge-field-core.test.mjs tests/word-merge-field-browser.test.mjs
```

The browser suite uses Playwright and Chromium. It resolves an installed `playwright` package or the programme test installation; use `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` to select another installed module and browser. No packages are downloaded by the test runner. Without `WORD_MERGE_TOOL_URL` it starts a loopback-only server on an ephemeral port, serving just the four assets from paths relative to the test module. Set `WORD_MERGE_TOOL_URL` to a separately served tool URL, including the trailing slash, to run the same checks there. Set `WORD_MERGE_EVIDENCE_DIR` to a fresh absolute directory to retain screenshots and the synthetic TXT download. Evidence is optional and is not needed to run the suite.

Fixtures contain synthetic headings and field names only. Tests exercise the comparison, validation, native keyboard paste, rendering, mobile-width layout, downloading, stale-result invalidation and custody in Chromium. They are not a live Word, Excel, tenant, screen-reader or cross-browser acceptance test.
