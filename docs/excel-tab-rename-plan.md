# Excel Tab Rename Plan

Version 1.0.0 · System8 · `/tools/excel-tab-rename-plan/`

Prepare an ordered, manual checklist for renaming sheet tabs in one Excel workbook. The tool does not open a workbook, inspect its dependencies or apply a rename.

## Prepare the list

1. Work on a copy. Record the exact name of **every** sheet, including hidden, very hidden and chart sheets. If you cannot verify the complete inventory, stop; an omitted sheet can already hold a name the checklist needs.
2. Enter each current name in its own row. Enter the desired name beside it, or leave that field empty to keep the sheet unchanged. **Add sheet** adds another pair. Removing a row removes it from the plan, not the workbook.
3. Alternatively, expand **Paste several sheets**. Paste one current name per line, optionally followed by a tab and a desired name on the same line. No headers, quotes, extra columns or empty records. LF and CRLF separate lines; one final line ending is allowed. Select **Add pasted sheets** to append the pairs, then review them. A rejected list adds nothing; an unadded draft blocks planning.

Use 1–31 ASCII characters per name: `A–Z`, `a–z`, `0–9`, hyphens, underscores and ordinary spaces inside names. Names cannot begin or end with a space or equal `History` in any case. Internal spaces, including repeated spaces, and letter case are preserved. The limits are 200 sheets and 13,000 characters per paste. These are this planner’s limits, not a complete specification of Excel naming rules. Do not substitute a simplified name for an unsupported current name.

## Use the checklist

Choose **Build rename plan**. Current names must be unique ignoring case. The same must be true of the complete set of final names, including names kept unchanged. An error identifies the affected row; no partial plan is produced. An edit invalidates the existing checklist and its download.

The planner first moves sheets whose destination name is free. When only cycles remain, it moves one sheet to a temporary `S8_Temp_…` name, then continues. Temporary names do not match any listed current or final name, ignoring case. This also handles changing only the capitalization of a name. If no changes were requested, the checklist says so without inventing a step.

Before applying the list, check workbook structure protection, text-based references to sheet names (such as `INDIRECT`), macros and any other dependencies. The planner cannot check whether Excel will permit a change. In the copy, follow the numbered steps one at a time, including temporary names. Stop if the workbook differs from the list or Excel refuses a step.

**Undo the full plan** reverses the completed checklist in exact reverse order. Use it only after the whole plan was applied and no sheet names have changed since. If interrupted, undo only the steps actually completed, last completed first. If the current names differ from what those steps predict, stop and compare against the saved copy. Undo restores tab names only, not other workbook edits or broken references.

## Export and data handling

**Download checklist (.txt)** requests one UTF-8 plain-text file, `excel-tab-rename-plan.txt`, with the tool version, current-to-final name pairs and any forward and undo steps. It is not a CSV, script or Excel file. The tool does not automatically copy or save anything. Keep or delete a downloaded checklist yourself; it contains the entered names.

No sign-in, account permissions, administrator consent, additional licence, workbook access or Microsoft API is required. Only the page, stylesheet and two JavaScript modules are requested from the static host. Names are held in tab memory; there are no analytics, cookies, browser storage or service worker used by the tool. **Clear inputs** or reload to discard the in-page entries and result.

## Run and test locally

Serve the repository’s `public` directory over HTTP. For example, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory public` from the repository root and open `http://127.0.0.1:8000/tools/excel-tab-rename-plan/`. No build or external runtime assets are needed.

```sh
node --test --test-reporter=tap tests/excel-tab-rename-core.test.mjs tests/excel-tab-rename-browser.test.mjs
```

The browser tests use Playwright with Chromium. `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` can override the runner’s installed module and executable paths. Without `EXCEL_TAB_TOOL_URL` the suite starts a scoped, ephemeral loopback preview from files relative to the test module. Set `EXCEL_TAB_TOOL_URL` to the full tool URL (with trailing slash) to exercise a separately served copy. Set `EXCEL_TAB_EVIDENCE_DIR` to a fresh absolute directory to retain desktop/mobile screenshots and a synthetic downloaded checklist. All workbook examples used in the tests are synthetic; these tests are not Excel or tenant acceptance.
