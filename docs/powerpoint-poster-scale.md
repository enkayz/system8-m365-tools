# PowerPoint Poster Scale

**System8 · Version 1.0.0 · 24 December 2026**

Route: `/tools/powerpoint-poster-scale/`

Calculate a PowerPoint slide size and a print-shop note from the dimensions of the **finished poster**, not the paper stock or an existing slide. The worksheet does not create a presentation or PDF.

## From finished size to print note

1. Choose centimetres or inches. Enter finished width, then finished height, in that unit. Each unit has its own pair of fields; switching units does not convert or relabel existing values. Enter the body-text size you want **on paper** in whole points (default: 32).
2. Choose **Calculate slide size**. In a **new blank presentation**, before layout, use **Design → Slide Size → Custom Slide Size** in desktop PowerPoint for Windows. Enter the calculated width and height, including their `cm` or `in` suffix, and set the body text to the indicated slide point size. Check the orientation. Changing slide size in an existing presentation can rescale its contents.
3. Export a **slide-sized PDF**. Check its actual page dimensions against the calculated slide size. If PowerPoint or the PDF export rounded a measurement, resolve the discrepancy with the shop rather than assuming the enlargement will deliver the exact target.
4. Choose **Download print note (.txt)** to save the displayed settings and instructions as UTF-8 text, including the tool version. The shop should scale **both axes** by the specified percentage to the explicit finished dimensions, with **no fit-to-page**. Confirm stock, printable area, margins and bleed separately. The note adds no bleed and does not check artwork, resolution, PDF properties or printer capability.

For example, a **48 in wide × 72 in high** poster with **32 pt** printed body text uses a **24 in × 36 in** slide and **16 pt** body text. Print the slide-sized PDF at **200%** in both directions. This is a planning example, not a print proof.

## How the scale is chosen

| Design size | Divide each finished dimension and the printed type size by | Print the PDF at |
| --- | ---: | ---: |
| Full | 1 | 100% |
| Half | 2 | 200% |
| Quarter | 4 | 400% |

Try these scales in order. Both resulting slide edges must be in the inclusive range **1–56 in** or **2.54–142.24 cm**. A short edge matters as much as a long one: a 60 in × 1.5 in request is too wide at full size and too short at half or quarter size. The worksheet reports that **none of its three scales fits**, not that the poster cannot be made. Check the inputs or discuss another scale with the printer.

- Dimensions: 1–4 digits before the decimal point, optionally followed by a point and 1–2 digits. Range: 0.01–9999.99, in one selected unit. No signs, exponents, thousands separators, spaces, unit suffixes or pasted line breaks in the input fields. The suffixes belong to the **calculated PowerPoint measurements**.
- Printed body text: 4–400 whole points. To keep slide fonts in whole points, the printed size must be even at half size or a multiple of four at quarter size. A size that does not divide evenly prompts a correction instead of changing the requested typography or rounding it silently. These are worksheet choices, not a PowerPoint font-size specification.
- The calculation compares integer hundredths against scaled bounds and emits exact finite slide dimensions in up to four decimal places. It neither converts between unit systems nor predicts the precision shown by PowerPoint or the print driver.
- An edit removes the prior result. Recalculate to download a replacement. The download action also checks that the current entries match the ones reviewed.

## Data and permissions

Use a browser with JavaScript enabled. No sign-in, Microsoft 365 permissions, administrator consent, add-in, additional licence or API is required for the worksheet. PowerPoint and printing are separate steps. No files, artwork, names or identifiers are requested. Only the static page, stylesheet and two local modules are loaded. Navigation links are followed only when chosen. The hosting service receives ordinary page and asset request metadata, never the poster entries from the worksheet.

Inputs and results stay in tab memory: no cookies, browser storage, analytics or input-bearing network requests. The worksheet works offline **after the page and modules have loaded**; it does not install an offline cache. Reload to clear the worksheet. Delete saved notes yourself; the worksheet cannot change a deck, send or undo a print job, or revoke a download.

## References

Checked 24 December 2026:

- [Microsoft Support — Change the size of your PowerPoint slides](https://support.microsoft.com/en-us/powerpoint/change-the-size-of-your-powerpoint-slides): custom size, per-edge limits and desktop measurement units. The instructions above target desktop PowerPoint for Windows, not the web application's unit-entry controls.
- [UNC Libraries — Creating a research poster in PowerPoint for Windows](https://guides.lib.unc.edu/posters/pptwindows2016) and [PosterPresentations — How to check your poster size](https://posterpresentations.com/how-to-check-your-research-poster-size.html): design at half size, print at 200%, and account for scaled type. Quarter size is the same proportional calculation, not a claim that a shop supports 400% enlargement.

## Local use and tests

From the source root, serve `public/` over loopback (ES modules need an HTTP origin):

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:8000/tools/powerpoint-poster-scale/`. In another terminal run:

```sh
export POSTER_TOOL_URL=http://127.0.0.1:8000/tools/powerpoint-poster-scale/
export POSTER_EVIDENCE_DIR="$(mktemp -d)"
node --test --test-reporter=tap tests/poster-scale-core.test.mjs tests/poster-scale-browser.test.mjs
```

Node 22 and an installed Playwright Chromium are required for the browser suite. `PLAYWRIGHT_MODULE`, `PLAYWRIGHT_BROWSERS_PATH` and `PLAYWRIGHT_EXECUTABLE` can select an installed module, browser cache or executable. The suite also recognizes the sibling platform's existing browser installation. With absolute paths to the test files these commands work from an unrelated current directory. Use a fresh absolute evidence directory for each run; it receives screenshots, accessibility snapshots and a synthetic downloaded note. These tests do not exercise PowerPoint or a print service.
