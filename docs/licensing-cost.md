# Licensing / Cost workspace

Open `/tools/licensing-cost/`. Four tabs share one in-memory workspace: **Spend**, **Renewals**, **Allocation**, **Scenarios**. Nothing is loaded automatically. **Load example** explicitly supplies synthetic records; the synthetic label stays visible when those records are edited or supplemented. To replace the example with real records, **Clear workspace** first. Reloading closes the in-memory session. Only explicit downloads save copies.

## Start with invoice lines

Choose **Add invoice line**, enter a stable unique `id`, product, currency and invoice date, then the amounts actually invoiced. Net, tax and gross may be unknown (blank); supplying all three requires exact reconciliation. Negative credits remain negative. Do not turn annual invoice lines into monthly repeated charges. Invoice date, service dates and payment evidence are different; this tool does not infer payments.

For CSV, use **Import CSV / workspace** and download the header template, choose comma or semicolon, then select a local file or paste text. **Review columns** shows the first eight logical records and a mapper for every supported invoice field. Map your custom headers, then **Validate preview**. Row-specific errors block the entire import; raw text remains editable. Duplicate IDs or supplier/invoice/line keys require explicit correction. **Apply invoice import** appends validated rows; editing any input requires validation again. This is not a universal Microsoft/reseller adapter, PDF parser or OCR tool.

Choose a currency explicitly in the shared filter bar. No mixed-currency total or exchange conversion is performed. Gross/net/tax totals are separate known invoiced amounts, with priced-row coverage and a partial-source notice. Empty/all-unknown is not zero. The selected basis controls breakdowns and allocations. Click invoice month, product, department, cost centre or supplier to filter the actual source rows. **Back one filter** restores one previous filter state. **Clear filters** removes all product/month/team/supplier/date/search drilldowns while retaining the selected currency, without erasing records. Unallocated selections remain explicit in the filter path. Search and monetary/date/product sorting operate on source rows. Source-table IDs, dates and amounts do not wrap mid-value; product names wrap at word boundaries. Scroll horizontally inside the labelled source-table region (or focus it and use keyboard scrolling) for all columns. Currency is repeated in the source heading and breakdown amount headings. Signed bars show known positive charges in blue and credits in red; adjacent table cells give exact values and coverage, including unknown amounts. Charts never add recurrence.

## Renewals

**Add contract** or edit an existing contract. Supply quantity, optional unit price, rate period, currency and tax basis. Commitment, payment frequency and rate period are independent fields. Enter renewal date and cancellation deadline only when known. Select renewal/deadline and an inclusive civil-date horizon; **Next 12 months from date** uses the chosen start date and month-end clamping. Unknown dates remain in a separate list. Contract estimates never enter historical invoice totals. Export the filtered renewal CSV or JSON report; neither is a workspace resume file. Calendar ICS is not implemented.

## Allocation

Select a currency and invoice basis, then **Allocate [source ID]**. Supply named share IDs/labels and signed amounts, percentages or recorded weights; add shares as needed. Amounts must have the source sign and may not exceed its amount. Percentages may not exceed 100; weights distribute the full source. Source currency/ID and signed unallocated residual are retained. Unknown source amounts cannot be allocated. The allocation CSV includes share and residual rows for filtered source lines. Editing an invoice cannot invalidate an existing allocation silently: full workspace validation blocks incompatible edits.

## Scenarios

**Add scenario** or edit a scenario. Enter current/proposed product, quantity, supplied unit rate, rate period, payment frequency and commitment. Currency and net/gross tax basis are explicit for the comparison. Monthly-normalized and annual estimates round independently; proposed minus current is an estimated delta, not realized savings, a licence-removal recommendation or feature equivalence. Blank rate stays unknown. Scenario CSV/JSON reports include all scenarios (separate currencies, never combined); shared currency/search affects displayed scenarios. Invoice dates and departmental invoice drilldowns do not define scenario assumptions.

## Resume, exports and limits

**Download workspace JSON** includes schema/tool versions, source records, allocations, scenarios and shared invoice filters. Paste/select that JSON under Import and **Resume workspace**: the entire candidate is validated atomically and derived totals are recomputed; imported computed fields are not trusted. Renewal horizon controls and browser navigation history are session-only. Spend/allocation/renewal CSV exports respect their applicable filters. CSV reports prefix formula-leading cells (including negative numeric values) for spreadsheet safety; use workspace JSON, not report CSV, for lossless resume.

Supported currencies: AUD/USD/EUR/GBP/CAD/NZD (2 decimals), JPY (0), KWD (3). Money uses strict decimal-point strings; no thousands separators, scientific notation, NaN/Infinity or locale guessing. Rates allow 6 decimals, quantities 4; inputs are bounded to 15 whole digits, 2 MB per file/text import, 10,000 records per collection and 2,000 characters per cell. Exact core arithmetic uses nearest rounding with halves away from zero. Dates are civil Gregorian dates, not timezone-shifted timestamps. See [shared schema](licensing-cost-schema.md) for full rounding and validation rules.

Product-specific map links use the core's exact verified allowlist for Microsoft 365 E3/E5/Business Premium labels/SKUs/GUIDs. Unknown/conflicting/variant plans use the labelled m365maps index, not guessed URLs. Links open explicitly with no referrer/customer context. Maps are for human feature review, not purchased rights, price evidence or endorsement. No diagrams are embedded. No storage, cookies, analytics, uploads, customer URL requests, tenant reads or auth are implemented. Static assets are the only network requests during data workflows.

## Local reproduction

From the checkout, start a loopback preview:

```sh
python -B -m http.server 18764 --bind 127.0.0.1 --directory public
```

In another shell, use a fresh absolute evidence directory:

```sh
node --test --test-reporter=tap tests/licensing-cost-core.test.mjs
LICENSING_COST_URL=http://127.0.0.1:18764/tools/licensing-cost/ \
LICENSING_COST_EVIDENCE_DIR=/absolute/fresh/evidence \
LICENSING_COST_WIDTH=390 \
node --test --test-reporter=tap tests/licensing-cost-browser.test.mjs
```

Repeat widths 320, 390, 1440. Tests use the established Playwright import/executable defaults from the incumbent suite; `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` can override them. Browser tests exercise real interactions, signed arithmetic output, custom paste mapping, file import, errors, duplicate atomicity, raw preservation, invalidated/stale imports, JSON recomputation, all four views, keyboard tabs/focus, filter continuity, signed trend and map URLs, downloaded report readbacks and storage/network/runtime checks. Screenshots are captured for empty plus four loaded views. Capture/mechanical layout assertions are not semantic visual/accessibility acceptance. Independent financial/security/UX reproduction and publication remain separate gates. Stop only the preview process you own.
