# PowerPoint Rehearsal Cut

**Version 1.0.0 · 19 December 2026 · System8**

Route: `/tools/powerpoint-rehearsal-cut/`

Turn a rehearsed presentation into a cut list and presenter cue sheet for a different slot. This is a planning worksheet, not a rehearsal timer, an assessment of delivery, or a PowerPoint add-in.

## Prepare a cue sheet

1. Enter the **full presentation slot**, including questions. Enter the **Q&A reserve** at the end, or `0:00` for none. All times use minutes and two seconds digits (`M:SS`).
2. Enter only the slides you will show, in presentation order. Use actual per-slide durations from your rehearsal or PowerPoint’s Slide Sorter, **not** cumulative times. Each row is a cue; an optional name can identify the original slide number or title when you skip slides. Select **Keep fixed** for a video, demo, or any slide that cannot be shortened. Use **Add slide** and **Remove** to adjust the list.
3. Choose **Build cue sheet**. Read each cue’s rehearsed duration, target, seconds to cut, and cumulative finish time. All cues are elapsed from the start of the talk, not wall-clock times. The final lines distinguish finishing the slides, any unused time, the reserved Q&A start (when applicable), and the end of the slot.
4. Choose **Download cue sheet (.txt)** for a UTF-8 plain-text copy with CRLF line endings. Edits remove the previous result; build it again before downloading. **Clear inputs** asks before discarding the entries and cue sheet in this tab.

## How cuts work

Slide budget = slot minus Q&A. If the rehearsal fits, every duration stays unchanged. Surplus is slack before the reserved Q&A or, without Q&A, unused slot time.

If cuts are needed, a fixed slide contributes no reducible seconds; any other slide can give up at most its rehearsed duration minus one second. For each slide, allocate the floor of `required cut × that slide’s reducible seconds / total reducible seconds`. Give the remaining whole seconds to the largest remainders, breaking ties by speaking order. The algorithm uses integer-second products within JavaScript’s exact integer range for the supported bounds.

No slide is dropped, stretched, or reduced to zero. If the required cut exceeds the available reducible time, the tool reports the exact shortfall instead of a partial sheet. Increase the slot, reduce the Q&A reserve, or revise the selected slides or fixed timings and try again. A mathematically feasible target may still be too short for the content; rehearse the revised run before presenting.

## Limits and custody

- 1–100 cues. Slot and slide durations: `0:01`–`999:59`. Reserve: `0:00`–`999:59`. Enter 1–3 ASCII minute digits and two seconds digits (`00`–`59`), without surrounding whitespace. Hours, fractions and bare minutes are not supported.
- Optional cue names: up to 80 UTF-16 code units. Use one line, ordinary spaces and visible characters. Hidden/control characters are rejected. Entries are not loaded from a file or parsed from a deck.
- No sign-in, tenant connection, Microsoft 365 or browser permission request, admin consent, licence purchase, add-in or API. Only the initial page and its local scripts and stylesheet are needed. No fonts, analytics, beacons, cookies, browser storage, or input-bearing network requests. An explicitly followed navigation link is ordinary browser navigation.
- The static host receives normal page/asset request metadata. Entered data and the current plan exist in tab memory. Clear inputs or reload to discard them. The tool does not read, change, save, or restore a deck. It cannot revoke a downloaded copy; delete that file yourself. Cue names may contain internal information.

## Local tests

From the source checkout, run `node --test --test-reporter=tap tests/powerpoint-rehearsal-cut-core.test.mjs`.

For the browser suite, serve `public/` on a static test origin. Set `POWERPOINT_CUT_TOOL_URL` to the tool’s full URL (including the trailing slash) and `POWERPOINT_CUT_EVIDENCE_DIR` to an absolute writable output directory. Run `node --test --test-reporter=tap tests/powerpoint-rehearsal-cut-browser.test.mjs`. The suite uses Playwright Chromium; `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` can select an installed module and browser. Fixtures and screenshots are synthetic, not rehearsal records.
