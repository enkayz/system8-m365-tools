# Forms Branch Checklist · 1.0.0

Turn the answer routes you enter into respondent walks to follow in Microsoft Forms Preview. This tool prepares expectations; it does not inspect the form or verify what respondents actually see.

## Make a checklist

1. In form order, enter the title of **every** question, one per line. Choose **Set up answers**. Use only a fixed order of required, single-choice questions. Sections, shuffled questions or options, optional/skipped questions, multiple selections, open-text “Other” answers and other question types are outside this model.
2. Under **Question to edit**, enter the first answer and choose **Goes to**. Add the remaining answers in form order, including answers with identical destinations. **Next** is the following question (or the end at the last question). A numbered destination goes to that specific later question; **End of form** stops there. Check the defaults against the form. Use **Next question** or the question selector to continue. Enter the choices even for questions you suspect cannot be reached.
3. Choose **Build preview checklist**. Review the unreachable questions **and their answers**. If any should be reachable, compare the incoming routes with your form, correct the entries and rebuild. A missing route in your inputs is not evidence that the live form is broken.
4. Start each walk at Q1 in a fresh Forms Preview. Choose each listed answer and compare the next visible question or the end with the expectation. If a step differs, note where it diverged. Stop when you reach the end; submitting responses is not required. **Walk to follow** changes the walk on screen; **Download all walks (.txt)** always includes the full checklist.

## Editing and limits

- 1–24 questions, 1–8 answers each. Each title or answer is a nonblank single line of at most 100 UTF-16 code units (some symbols use two). The initial title list accepts at most 2,448 units, with LF or CRLF line endings and at most one final line ending. Internal blank titles are errors, not skipped rows.
- Ordinary spaces and visible text, including quotes, angle brackets and non-English lettering, are accepted. Hidden formatting, directional overrides, line breaks within a label and nonstandard whitespace are rejected. Nothing is shortened to fit. After a refused paste, edit the affected field or cancel the list edit before continuing.
- Question and answer numbers distinguish repeated wording. Changing the displayed question or walk does not change a route. Editing an answer or destination invalidates the checklist and its download until rebuilt.
- **Edit question list** keeps the original routes while you work. **Cancel list edits** restores the list. **Apply titles to existing numbers** changes wording at the same positions; it does not move answers. Do not use this for reordered questions. A changed question count or a recognized move of an existing title requires **Replace list and reset answers**, which asks before erasing the old routes. **Remove last answer** confirms removal of a populated row.

## What the walks cover

Every reachable supplied answer appears in at least one complete walk from Q1 to the end. The checklist does not cover every answer combination or promise the fewest possible walks. Missing inputs, unsupported features, divergence from the form and actual Preview outcomes remain unknown.

Working backward over the ordered questions, the planner chooses the continuation with the most not-yet-covered answers, breaking ties in entry order. It follows that choice from Q1, marks the answers traversed, and repeats until no new reachable answer remains. It does not enumerate combinations. Each walk adds at least one answer; there are at most 192 walks of at most 24 steps each (4,608 steps total). Only the selected walk is rendered at once.

The UTF-8, CRLF text file `forms-branch-checklist.txt` identifies the tool/version, scope, unknowns, counts, unreachable choices and all numbered walks with their expected destinations. Question/answer wording is quoted: embedded double quotes and backslashes use JSON string escaping. The blank marks and note lines are for your manual observations, not recorded pass/fail findings. There is no file re-import or on-page completion tracker.

## Permissions, custody and rollback

No setup, Microsoft sign-in, Graph/API permissions, admin consent or additional licence is needed for the checklist. You need your usual access to the actual form to perform the separate Preview checks. There is no Microsoft API call, tenant access, consent or credential broker, upload, third-party runtime, analytics, form modification or submission. The page requests its own HTML, CSS and two JavaScript modules; it keeps working offline after those static files have loaded. The optional source link navigates to GitHub; no form wording is put into links or requests.

Entries and results are in tab memory only. The application does not use cookies, browser storage or a service worker. **Clear entries** (confirmed), reload or close the tab to discard this working copy. Exports contain the actual supplied text: store them according to your organisation’s policy and delete unwanted files yourself. Resetting the page cannot recall a download, undo an action in Forms or change the original form. For a local install, stop its local HTTP server and remove the four static files to withdraw the tool; no tenant cleanup is involved.

## Local setup and tests

Use a current browser with JavaScript enabled. No build or package installation is needed for the tool. From the source root:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:8080/tools/forms-branch-checklist/`. Use Ctrl+C to stop that server; opening the HTML directly with `file:` is not supported by the module loader.

For the developer checks, use Node.js 22+, Playwright and a compatible Chromium/Chrome binary. In another terminal from the source root:

```sh
node --test --test-reporter=tap tests/forms-branch-core.test.mjs
FORMS_BRANCH_TOOL_URL=http://127.0.0.1:8080/tools/forms-branch-checklist/ \
FORMS_BRANCH_EVIDENCE_DIR="$(mktemp -d)" \
node --test --test-reporter=tap tests/forms-branch-browser.test.mjs
```

`PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` optionally select an existing installation. Use a fresh absolute evidence directory outside the served tree. The browser tests use **synthetic fixtures only**; they exercise the local interface, including mobile emulation and reading back downloaded bytes, not a Microsoft tenant.
