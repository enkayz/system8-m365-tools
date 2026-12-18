# Excel Date Handoff · 1.0.0

Move a column of raw, whole-date Excel serial values between workbooks while preserving calendar dates. Use this for numbers copied as values or obtained from an export, **not dates Excel has already converted during a transfer**. It does not open or edit either workbook.

## Prepare a column

1. In the **original** workbook, note one displayed calendar date and which row it will occupy in your paste. If the numbers are not visible, apply General format to a spare copy of the source column. Copy only the raw values, without a header.
2. Paste the numbers into **Raw serials**. Enter the **Pasted row** and **Original date**. Row 1 is the first line of the paste, not necessarily row 1 in Excel. Count all empty lines. Use one consistent source system: one matching date cannot establish the origin of every row in mixed data.
3. Check the **destination** workbook’s *Use 1904 date system* setting. In Windows desktop Excel: File → Options → Advanced → When calculating this workbook; select the destination workbook. On Mac: open the destination workbook, then Excel → Preferences (or Settings) → Calculation. Choose **1904** if checked, **1900** if unchecked. Do not change the setting. If it is unavailable, ask the owner rather than guessing.
4. Choose **Review dates**. The review shows the inferred source, the selected destination, the row count and blanks, and the calendar date represented on each row. Use Previous/Next for reviews longer than 25 rows. A same-system match leaves numeric values unchanged.
5. Choose **Select column** and copy with your device’s Copy command, or **Download TXT** and copy the full column from a plain-text editor. Paste into a **blank destination column formatted as dates**. Compare the known date, other dates and blank positions before replacing any original values. Keep the original column or a workbook backup until you have checked the result.

## Data contract

- At least one numeric row; at most 10,000 rows including blanks and 100,000 UTF-16 code units of pasted text. Each nonblank line accepts 1–7 ASCII digits. Leading zeroes are numeric padding, not formatting to retain. No trimming: a blank row is empty, not spaces. Headers, signs, formulas, tabs, multiple columns, fractions (including `.0`), displayed date strings, separators and scientific notation are rejected. Nothing is evaluated or rounded.
- LF, CRLF and CR delimit rows. A final line break terminates the preceding row; each **additional** final break is an actual blank row. Leading and interior empty rows also count. Browser textareas normally normalize line breaks to LF before validation. The tool rejects oversized input rather than truncating it.
- A positive 1-based row must point at a nonblank entry. The date input uses the browser’s date control; calendar comparison uses the exact Gregorian date without local time or daylight-saving arithmetic. A source system is inferred only if exactly one of the two interpretations matches. A mismatch shows the interpretations to check; it never silently changes the anchor or chooses the nearest date.
- In the **1900 system**, serial 1 is 1900-01-01, 59 is 1900-02-28, and 61 is 1900-03-01. Serial 60 is the fictitious 1900-02-29 and is rejected; zero is not a supported 1900-system calendar date. The last serial is 2,958,465 (9999-12-31).
- In the **1904 system**, serial 0 is 1904-01-01; serial 60 is the real 1904-03-01. The last serial is 2,957,003 (9999-12-31). A pre-1904 date cannot be handed off as a nonnegative 1904 serial. Correct the source or handle that date separately; do not force a negative number.
- Every row must be valid before output appears. Feedback shows up to eight issues at once, with pasted row numbers where applicable. Edits discard the prior review, manual selection and export. Re-review after correcting the input. No rows are silently omitted.
- Both outputs are the **entire numeric column**, not just the review page. The TXT is UTF-8 without a BOM or header, one LF after every row (including blank rows). Example: source `40729`, blank, `40730` in the 1900 system, with 2011-07-05 on pasted row 1, becomes `39267\n\n39268\n` for the 1904 system. Here `\n` denotes one line break. The date review is for checking, not pasting.

## Permissions, custody and limits

No sign-in, Graph API, permissions, admin consent, tenant access, workbook upload, additional licence or runtime library. A browser with JavaScript loads the static page, stylesheet and two modules from the tool’s origin. The tool makes no data requests, reads no clipboard, and does not store inputs in cookies, browser storage, URLs or a service worker. Manual copy uses your own Copy command. The Source link goes to GitHub only when opened, without a referrer.

Clear inputs or reload to discard the in-page data. Files you downloaded, clipboard copies and edits you made in Excel remain outside the tool; delete those files, clear the clipboard or restore the workbook yourself if necessary. The tool cannot verify workbook settings, detect every mixed-source row, or undo a paste.

## Run the focused checks

From the repository root:

```sh
node --test --test-reporter=tap tests/excel-date-handoff-core.test.mjs
```

Serve `public/` over local HTTP with `.mjs` served as JavaScript. For browser tests, set `EXCEL_HANDOFF_TOOL_URL` to the full tool URL ending in `/tools/excel-date-handoff/`, and `EXCEL_HANDOFF_EVIDENCE_DIR` to a fresh absolute directory **outside** the checkout. Set `PLAYWRIGHT_MODULE` to a local Playwright module and `PLAYWRIGHT_EXECUTABLE` to its compatible Chromium executable. These are test-only dependencies; there is no product build or installation step.

```sh
node --test --test-reporter=tap tests/excel-date-handoff-browser.test.mjs
```

## Changelog

- **2026-12-18 · 1.0.0:** Original-date source matching, explicit destination, row-aligned date review and complete numeric TXT/manual handoff.

References: [Microsoft Support: Date systems in Excel](https://support.microsoft.com/en-us/office/date-systems-in-excel-e7fe7167-48a9-4b96-bb53-5612a800b487) · [Microsoft Learn: Excel incorrectly assumes that the year 1900 is a leap year](https://learn.microsoft.com/en-us/troubleshoot/microsoft-365-apps/excel/wrongly-assumes-1900-is-leap-year).
