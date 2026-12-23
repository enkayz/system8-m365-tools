# Word Section Print Range

System8 · Version 1.0.0 · `/tools/word-section-print-range/`

Convert physical page positions, counted from the front of a document, into text for the **Pages** box in English desktop Word for Windows. No document is opened, uploaded or printed by this tool.

## Map the sections

1. Open the document in Print Layout. Use the pagination for the printer and layout you intend to use. In Word’s status bar, enable **Section** and **Formatted Page Number** if available. Visit the first and last page of each section. Count the physical pages it occupies, including an unnumbered-looking cover. A cover is not automatically a separate section.
2. Add one row for **every** Word section in document order, beginning at section 1. Include sections you do not intend to print. Enter each section’s physical page count and **first logical page**: the number Word assigns, not necessarily the text displayed in a footer. If uncertain, check **Page Number → Format Page Numbers** in Word. When numbering continues, enter the actual first number; a blank never means “continue”.
3. Enter the physical positions to print. Position 1 is the first physical page regardless of its logical number. Use positive decimal singles and inclusive ranges separated by commas. Ordinary spaces around terms or hyphens are allowed. Use a plain hyphen, not an en dash, and no leading zeros, signs, open ranges, semicolons or line breaks.

**When not to use it:** every section must consist of consecutive whole pages, with one section per physical page and logical numbers increasing by one inside a section. Continuous or midpage section breaks, odd/even breaks that insert automatic blank pages, zero, Roman numerals, chapter labels and custom footer labels are outside this model. Do not substitute guessed values. The `p…s…` syntax here is for English desktop Word for Windows, not other language versions, Word for the web or macOS.

## Review and use the result

Choose **Build Pages text**. The worksheet sorts positions into document order, counts each physical page once and joins adjacent selections. It splits each run at every section boundary. Review **Selected pages**: each row shows the physical positions, section number and corresponding Word token. **Full section map** includes the unselected sections too. Any edit discards the result; rebuild after changing the inputs or if Word repaginates.

**Worked example (synthetic):** section 1 has two pages starting at logical page 5; section 2 has three pages restarting at 1. Selecting physical positions `4,2-3,3` gives the physical union `2-4`: position 2 is logical page 6 of section 1, and positions 3–4 are logical pages 1–2 of section 2. The Pages text is `p6s1,p1s2-p2s2`.

Select **Select Pages text**, then press **Ctrl+C** (or use your device’s Copy command). Paste only that text into **File → Print → Custom Print → Pages** in Word. Check the intended pages against the mapping **before printing**. If the preview does not confirm the selection, print to PDF first and inspect the resulting pages, their order and their count before using a physical printer. Stop if they differ. The worksheet does not verify the document, printer driver or Word build.

**Download review (.txt)** explicitly saves the range and its matching physical positions, selected section pieces, full section map and check instructions. The UTF-8 file is named `word-section-print-range.txt`; it is a review note, not a print file. No clipboard permission is requested. If downloads are blocked, the range remains selectable.

## Limits and custody

Up to 64 sections, 9,999 physical pages in total, and logical page numbers from 1 through 9,999. Enter at most 128 comma-separated items and 2,048 characters. Generated Pages text is capped at 200 characters. Nothing is truncated. If the range is too long, keep the complete map and split the **physical selection** into smaller, non-overlapping jobs. These are worksheet bounds, not promises about what a version of Word or a printer accepts.

A modern browser with JavaScript modules is required. No Microsoft 365 permissions, administrator consent, extra licence, Word add-in, API, document access or account is needed for the calculation. The static host serves only the page and its assets; inputs stay in tab memory. No analytics, cookies, browser storage, content requests or tenant operations are used by the worksheet. **Clear inputs** or reload to discard the current entries. The tool cannot erase a downloaded file or clipboard entry, modify the original document, or cancel or undo printing.

## Sources for the Word steps

- [Microsoft Support: Print a document in Word for Windows](https://support.microsoft.com/en-us/word/print-a-document-in-word) describes Custom Print, the Pages box, commas and ranges.
- [Word MVP: Printing a range spanning sections](https://wordmvp.com/FAQs/Formatting/PrintMultipleSections.htm) describes page/section notation. The worksheet deliberately emits within-section ranges only; it does not claim that Word requires splitting every cross-section selection.

## Local use and tests

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory public` and open `http://127.0.0.1:8000/tools/word-section-print-range/`. Serve the files over HTTP so module loading is supported.

```sh
node --test --test-reporter=tap tests/word-section-print-core.test.mjs tests/word-section-print-browser.test.mjs
```

The browser tests use installed Playwright and Chromium, with optional `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` overrides. By default they serve the four files from a temporary loopback listener. To check another serving origin, set `WSP_TOOL_URL` to the complete tool URL including its trailing slash. Set `WSP_EVIDENCE_DIR` to a fresh absolute directory to retain screenshots and the synthetic review download. Tests do not require private files, a tenant, a Word installation or a printer.
