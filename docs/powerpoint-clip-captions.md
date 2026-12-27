# PowerPoint Clip Captions 1.0.0

Use an existing plain SRT from a full recording to caption one separately exported, constant-speed excerpt. The clip must start at time zero in its own file and contain no new lead-in, internal cuts or speed changes. This does not apply PowerPoint trim settings, listen to the media, recognise speech, fix drift or edit a presentation.

1. Choose the recording’s UTF-8 `.srt` file (up to 512 KiB, 2,000 captions). It must have strictly increasing positive cue numbers, non-overlapping times in `HH:MM:SS,mmm --> HH:MM:SS,mmm` format and one blank line between blocks. Multiline plain text, LF/CRLF and an initial BOM are supported. Remove markup, positioning, angle brackets and control characters first. Keep the original file.
2. Enter the original recording’s start and end positions, not a duration. Use two digits per component (hours 00–99); optionally include exactly three decimal digits after a dot or comma. Choose **Review captions**. Captions touching but outside the interval are excluded. Remaining times are clamped to the clip and shifted by its start. A gap before the first caption stays a gap.
3. Listen to the exported clip. Edit any words cut off at the start or end. **Confirm words** keeps the displayed text; **Omit caption** leaves it out. Re-edit to reset a decision. At least one caption must remain. Changing the file or times resets the review. The preview shows WebVTT source, including escaped ampersands.
4. Choose **Download .vtt** to save `clip.vtt` in UTF-8. In a copy of the presentation, select the exported video in PowerPoint for Microsoft 365 desktop. Use **Playback → Insert Captions → Insert Captions**, select the file, and play the clip with captions enabled to check timing and wording. See [Microsoft’s caption instructions](https://support.microsoft.com/en-us/powerpoint/add-closed-captions-or-subtitles-to-media-in-powerpoint). Keep the original presentation for rollback. Browser checks are not PowerPoint playback tests.

## Access and custody

A modern browser with JavaScript, UTF-8 file reading and downloads is required. No sign-in, Microsoft licence, Graph/API scope, admin consent or upload is needed here. Use only authorised text. Normal page and asset requests go to the System8 origin; captions stay in tab memory until cleared or discarded. Clear or reload does not erase existing downloads or edits made elsewhere. Handle the saved text as you would the original captions. Using it in PowerPoint requires an appropriate app version and permission to edit the deck.

## Tests

From the checkout: `node --test --test-reporter=tap tests/clip-captions-{core,archive}.test.mjs` (Bash). Serve `public/` on loopback. With Playwright and Chromium available, set `CLIP_TOOL_URL` to the absolute URL ending in `/tools/powerpoint-clip-captions/` and `CLIP_EVIDENCE_DIR` to a new private directory outside this checkout. Run `node --test --test-reporter=tap tests/clip-captions-browser.test.mjs`. Only synthetic captions are used. The static release uses the same dated archive and exact asset routes as the rest of the collection; roll back the tools pointer and matching site configuration together to the previous verified release.

## Separate source download

[Guest sharing by domain](../public/tools/guest-sharing-domains/) retains the [unmodified query](https://github.com/enkayz/Sentinel-Queries/blob/96b1908558c5d5201dbf61c63cedce4c53e8f672/Office%20365/OfficeActivity-VisualizeFileShareTopGuestDomains.kql) and MIT licence from the enkayz fork of reprise99/Sentinel-Queries. Running it requires authorised workspace access to OfficeActivity. It groups matching secure-link events by an inferred guest domain, not confirmed file access or distinct files. No query is executed here.
