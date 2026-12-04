# Licensing / Cost shared core — stable API v1

`public/tools/licensing-cost/core.mjs` is dependency-free ES module code for browsers and Node. All returned records are JSON-safe: amounts/quantities/rates are decimal **strings**, `minor` fields are integer strings, unknown amounts/dates are `null`. BigInt never leaves the module. Functions are synchronous and do not mutate caller records. No network, DOM, authentication, storage or clock reads occur.

## Workspace and UI contract

```js
import * as core from '../tools/licensing-cost/core.mjs';
let workspace = core.createWorkspace();
// {schemaVersion:1, toolVersion:'1.0.0', example:false,
//  lines:[], contracts:[], allocations:[], scenarios:[],
//  filters:{currency:null,basis:'gross',from:null,to:null,query:''}}
// User deliberately selects a currency before a financial total:
workspace.filters.currency = 'AUD';
const preview = core.importInvoiceCSV(rawText, {
  delimiter: ',', // explicit ',' or ';', never inferred
  mapping: {id:'Row ID', product:'Product', currency:'CCY',
            invoiceDate:'Date', net:'Net'}, // canonical field -> exact source header
  existing: workspace.lines
});
if (preview.ok) {
  workspace = core.normalizeWorkspace({...workspace,
    lines:[...workspace.lines,...preview.lines]});
}
const visible = core.filterLines(workspace.lines, workspace.filters);
const spend = core.summarizeSpend(workspace.lines, workspace.filters);
const csv = core.exportSpendCSV(workspace.lines, workspace.filters);
const resumeFile = core.exportWorkspace(workspace);
workspace = core.importWorkspace(resumeFile);
const derived = core.recomputeWorkspace(workspace);
```

`createWorkspace({example:false})` creates empty records, not invented zero totals. `exampleWorkspace()` is explicit opt-in only and returns a fresh labelled synthetic example across all four workflows. Its normalized shape matches `tests/licensing-cost-fixtures.json`. Never auto-load it. When real data replaces example data, UI must explicitly start from `createWorkspace()` or set `example:false`; merging into an example must not silently remove the label. Filters live on the shared workspace, not per-tab state. Initial currency is `null`, not inferred from a row.

`normalizeWorkspace(workspace)` validates the entire candidate atomically, including stable IDs, duplicate invoice keys, unique contract/scenario IDs, allocations against real source lines and one allocation per `(lineId,basis)`. It returns canonical source fields only. `exportWorkspace(workspace)` returns pretty JSON; `importWorkspace(jsonString)` enforces byte bounds, schemaVersion **1** and toolVersion **1.0.0**, validates and returns the normalized workspace. Unknown extra derived fields (totals, minor, estimates, deltas) are discarded, never trusted. Invalid source fields cause rejection. Future versions require an explicit migration; no permissive version coercion.

`recomputeWorkspace(workspace)` returns `{workspace, spend, contracts, allocations, scenarios}`. `spend` is an array of complete-source summaries **separate by currency**, sorted currency code; it intentionally ignores date/search filters, and uses `filters.basis` only. For visible totals use `summarizeSpend(lines, filters)`. `contracts` contains `{contract,estimate}`; allocations contain recomputed allocation results; scenarios contain comparison results. This is not persisted state.

UI owns editable input/error preservation, manual ID generation, explicit duplicate editing, file-read revision guards (late async results must not overwrite intervening edits/clear/new input), downloads and example replacement. Apply import only when `ok:true`. Render all strings via `textContent`; core returns plain text, not HTML. Display all unknown counts, coverage and the partial-source caveat beside totals. Do not label billed invoice actuals as paid, or estimates as savings guarantees. No payment state exists.

## Exact financial limits

- `CURRENCIES`: AUD/USD/EUR/GBP/CAD/NZD = 2 decimals; JPY = 0; KWD = 3. All others rejected. No conversion/FX or mixed-currency sums.
- `LIMITS`: 2,000,000 UTF-8 bytes per CSV/JSON input and workspace JSON export; 10,000 records per collection (invoice import includes existing rows); 2,000 characters per text/cell; 15 whole decimal digits per input; at most 1,000 shares per allocation; object nesting at most 16.
- Money inputs: strings of optional `-`, digits, optional decimal point and digits. No numbers, exponent, leading/trailing spaces, `+`, comma/thousands separators, locale inference, NaN or Infinity. Excess fractional precision is rejected, including redundant fractional zeros beyond the currency precision. Blank/omitted/null money means unknown, never zero. `-0` normalizes to zero. Actual billing amounts are never reconstructed from price/quantity or multiplied by recurrence.
- Supplied unit rates: up to 6 decimal places; quantities: up to 4. Both nonnegative; quantity required, rate optional. Percentage/weight allocation values: up to 4 decimals, nonnegative; amounts: signed currency precision. Missing rate stays unavailable even for zero quantity.
- `moneyToMinor(decimal,currency)` returns integer string or null. `formatMoney(minor,currency)` returns fixed-precision decimal string or null. `roundDivide(integerString,positiveIntegerString)` uses nearest integer, exact halves **away from zero**.
- Estimates multiply quantity × supplied unit price exactly before rounding to currency precision. A `year` rate is divided by 12 **once** for monthly normalization. Annual results use the raw exact annual amount, not rounded monthly × 12. Month rates use exact raw ×12 for annual. Each result rounds independently; displayed monthly ×12 may differ from annual. No tax, cancellation, proration, term changes or rights equivalence is inferred.
- Dates: strict civil Gregorian `YYYY-MM-DD`, years 0001–9999; no timezone conversion. `civilDate(value,optional=false)` returns validated string; optional empty returns null. `addMonths(date,integer)` clamps to destination month end and rejects dates outside supported years. Leap-year rule includes century exceptions. Date ranges are inclusive.

## Invoice records, import and Spend

Required line fields: `id`, `product`, `currency`, `invoiceDate`. Optional strings normalize to `''`: `invoiceRef`, `lineRef`, `sku`, `supplier`, `department`, `costCentre`. `net`, `tax`, `gross` normalize to fixed-precision strings or null. Optional `serviceStart`/`serviceEnd` normalize to civil dates or null and may not be reversed. If all three amounts are supplied, `net + tax` must equal `gross` exactly; missing components are **not** filled by inference. Signed credits remain signed. `LINE_FIELDS` exports the canonical template column order.

- `normalizeLine(input)` returns a canonical record or throws `Error`.
- `validateLines(inputs, existing=[])` returns `{ok,lines,errors}`; errors are `{row,message}`. Candidate row numbers start at 1; negative rows refer to invalid existing records. Any error blocks the **whole** candidate import (`lines:[]`). Duplicate `id` or nonblank `(supplier,invoiceRef,lineRef)` key blocks; equal amounts under distinct IDs and distinct reference keys remain legitimate.
- `parseCSV(raw, delimiter=',')` returns `{headers,rows,delimiter}` or throws. Supports initial BOM, quoted newlines, doubled quotes, CR/LF/CRLF, explicit comma/semicolon. Rejects malformed quoting, repeated/empty/unsafe headers, row-width mismatch and bounds. Blank records are ignored; preview row indexing uses nonblank logical records, not physical lines inside quoted cells.
- `importInvoiceCSV(raw,{delimiter=',',mapping,existing=[]}={})` returns `{ok,lines,errors,raw,headers,rows,delimiter}`. Omitted mapping uses exact canonical headers only. Mapping is canonical field -> exact source header, optional unmapped entry `null`/`''`; duplicate source mapping and missing headers fail. Validation error rows start at 2 (header is record 1); parse/mapping failures use `row:null` with a descriptive message. `raw` is always preserved. No universal Microsoft/reseller adapter, PDF or OCR inference.
- `invoiceTemplate()` returns header-only CSV. `exportSpendCSV(lines, filters={})` returns filtered canonical rows. `toCSV(headers,objectRows)` quotes/escapes all cells with CRLF and prefixes `'` to formula-leading `= + - @` (including whitespace variants) or leading tab/CR/LF. This includes signed numeric cells: CSV is a **spreadsheet-safe report**, not an exact raw-input resume format; use workspace JSON to round-trip credits and formula-leading source text. It never evaluates formulas. Exported HTML-like text remains plain text.
- `filterLines(lines,filters={})`: supports `currency`, inclusive `from`/`to` on invoice date, exact `month` (`YYYY-MM`), exact `product`/`supplier`/`department`/`costCentre`, case-insensitive substring `query` across canonical fields, `sort` canonical field and `descending:boolean`. Explicit empty dimension matches unallocated rows. Monetary sorting requires a currency; unknown sorts last. Returns normalized real rows.
- `summarizeSpend(lines,{currency,basis='gross',...filters})`: deliberate supported currency required. Returns `{currency,basis,rowCount,empty,net,tax,gross,pricedRows,coverage,partialSource:true}`. Each monetary component is `{minor,amount,known,unknown,complete}`. Sum covers **known rows only**, component completeness is false for empty/all-unknown/partially-priced inputs. With no known rows, amount/minor are null, not zero. `coverage` is `known/rowCount` or null when empty. Input may be a partial billing extract regardless of priced coverage.
- `groupSpend(lines,dimension,options)` supports `month`, `product`, `department`, `costCentre`, `supplier`; returns entries `{key,label,lineIds,...summary}`. Empty key labels `Unallocated`. Month groups sort chronologically; other groups rank by signed selected-basis sum descending, unknown last. Drill down using exact key filters, not synthetic aggregates.

## Allocation

Source request: `{lineId,currency?,basis:'net'|'tax'|'gross',mode:'amount'|'percentage'|'weight',shares:[{id,label?,value}]}`. IDs are required and unique per request. A request references one real line and one basis; supplied currency must agree. Workspace stores source request only, never trusted calculated amounts.

`allocateLine(line,request)` validates and returns `{lineId,currency,basis,mode,source,sourceMinor,shares,residual,residualMinor}`. Returned shares are `{id,label,value,minor,amount}`. Unknown source rejects allocation (export reports it explicitly). Amount allocations permit partial coverage, prohibit opposite signs and over-allocation. Percentage totals may not exceed 100; partial coverage produces an explicit signed residual. Weights must have positive sum and distribute all source units. For percentages the allocated target is the absolute source × total percent **truncated toward zero** to whole minor units; the remaining source is residual. Weight allocations use all source units. Within target use floor then largest fractional remainder, ties in original share order; apply credit sign afterwards. Every result conserves source exactly, including zero/negative sources.

`exportAllocationCSV(lines,allocations,filters={})` uses invoice filters and `basis` (default gross); one row per share plus explicit `Unallocated` residual row per line, or `Unknown source` row. It is a separate report, not Spend or workspace export.

## Contracts / Renewals

Required: `id`, `product`, `currency`, `taxBasis:'net'|'gross'`, `quantity` string, `pricePeriod:'month'|'year'`. Optional `unitPrice` decimal string/null, `sku`, `supplier`, `department`, `costCentre`, `renewalDate`, `deadline`. `billingFrequency:'monthly'|'annual'|'unknown'` defaults unknown. `commitment:'monthly'|'annual'|'other'|'unknown'` defaults unknown. **Price period, billing frequency and commitment are independent**; annual commitment paid monthly remains annual commitment. Renewal/deadline never inferred.

- `normalizeContract(input)` validates/returns canonical contract.
- `estimateContract(contract)` returns `{currency,taxBasis,monthly,annual,periodAmount,available,estimated:true}`. Unknown price gives null amounts and available:false. Estimates do not enter invoice actuals.
- `filterRenewals(contracts,filters={})` accepts `currency`, `query`, exact product/supplier/department/costCentre, inclusive `from`/`to`, and `dateField:'renewalDate'|'deadline'` (default renewalDate). UI can calculate editable upcoming horizon with `addMonths` and pass its chosen endpoints. Returns `{dateField,from,to,upcoming,unknown}`. Upcoming sorts ascending by selected civil date then ID. Unknown list stays visible regardless of date horizon but obeys non-date filters. No automatic renewal recurrence or cancellation promises.
- `exportRenewalsCSV(contracts,filters)` reports dates/terms/supplied prices and estimates. `exportRenewalsJSON(contracts,filters)` returns JSON of the filtered result with estimate fields added to each contract, keeping upcoming/unknown lists distinct. These are workflow reports, not workspace resume files. Optional ICS is deliberately not implemented.

## Scenarios

Source: `{id,name,currency,taxBasis:'net'|'gross',current:plan,proposed:plan}`. Each plan has `product`, optional `sku`, `quantity`, optional `unitPrice`, `pricePeriod`, `billingFrequency`, `commitment` as above. Currency/tax basis are inherited from scenario; if provided on a plan they must agree exactly. No mixed-basis or mixed-currency comparison. No price lookup or removal recommendation.

`compareScenario(input)` returns `{scenario,current,proposed,currency,taxBasis,monthlyDelta,annualDelta,estimated:true}`. `scenario` is normalized source; current/proposed are estimate objects. Delta = **proposed minus current**, so negative is an estimated reduction, not guaranteed saving. If either price is unknown, deltas are null. `exportScenariosCSV(scenarios)` and `exportScenariosJSON(scenarios)` provide distinct report outputs, validate unique scenario IDs, and recompute all estimates.

## Exact licence map allowlist

`MAP_CATALOGUE` contains exactly three frozen entries `{id,label,sku,guid,url}`:

| id | Exact product label | Exact SKU | Exact GUID |
|---|---|---|---|
| m365-e3 | Microsoft 365 E3 | SPE_E3 | 05e9a617-0261-4cee-bb44-138d3ef5d965 |
| m365-e5 | Microsoft 365 E5 | SPE_E5 | 06ebc4ee-1bb5-47dd-8120-11324bc54e06 |
| business-premium | Microsoft 365 Business Premium | SPB | cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46 |

`matchLicence(stringOrProductSkuObject,manualMapId?)` returns catalogue metadata plus `{matched,manual,reason,source}`. Matching is exact, case-sensitive, no trim/fuzzy normalization. All provided nonblank product/SKU tokens must independently match the same entry; unknown or conflicting/variant tokens go to the explicitly labelled map **index**. Office 365 E3, EEA/no-Teams, education/frontline variants are not silently equated. An optional exact allowlisted manual map ID is explicitly reported as `manual:true` human choice, not inferred entitlement. Never accept a user-provided URL as map target.

`MAP_SOURCE` bundles source/date and notice: 2026-12-04, Microsoft service-plan reference `https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference`, map index `https://m365maps.com/downloads.htm`. Product links are `https://m365maps.com/files/Microsoft-365-E3.htm`, `https://m365maps.com/files/Microsoft-365-E5.htm`, `https://m365maps.com/files/Microsoft-365-Business-Premium.htm`. The coordinator verified these source aliases/GUIDs and link responses in dated research before delegation. This module does not fetch them. m365maps is feature review, not purchased rights, prices, or endorsement. Open explicit external links using `rel="noopener noreferrer"` and no customer context; no diagrams are embedded/copied.

## Exercised commands / release boundary

```sh
node --test --test-reporter=tap tests/licensing-cost-core.test.mjs
```

Tests exercise actual module imports, exact signed arithmetic, 0/2/3 precision, bounds/invalids, leap/month end, duplicate atomicity, unknown/mixed currencies, filtering/grouping, BOM/quoted/custom CSV mapping, malicious keys/text/formula-safe reports, deterministic and randomized signed allocations/totals, renewals, annual-vs-monthly estimates, exact map matching, versioned workspace round-trip and tampered derived totals. Full TAP RED/GREEN evidence is retained privately by the coordinator, not referenced by public tests. This is local core verification, not tenant/browser/publication or independent release acceptance.
