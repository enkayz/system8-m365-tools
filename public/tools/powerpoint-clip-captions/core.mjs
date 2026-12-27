export function parseTime(value) {
  if (typeof value !== 'string' || !/^\d{2}:[0-5]\d:[0-5]\d(?:[.,]\d{3})?$/.test(value)) {
    throw new Error('Enter HH:MM:SS, HH:MM:SS.mmm or HH:MM:SS,mmm with minutes and seconds from 00 to 59.');
  }
  const [hours, minutes, seconds, millis = 0] = value.split(/[:.,]/).map(Number);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

export function formatTime(ms) {
  if (!Number.isInteger(ms) || ms < 0 || ms >= 360000000) {
    throw new Error('Use whole milliseconds from 0 to 359999999.');
  }
  const seconds = Math.floor(ms / 1000);
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return clock.map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
}

const srtStamp = String.raw`\d{2}:[0-5]\d:[0-5]\d,\d{3}`;
const srtTiming = new RegExp(`^${srtStamp} --> ${srtStamp}$`);

function splitSrt(srt) {
  if (typeof srt !== 'string') throw new Error('Provide SRT captions as UTF-8 text.');
  const maxBytes = 512 * 1024;
  if (srt.length > maxBytes || new TextEncoder().encode(srt).length > maxBytes) {
    throw new Error('Choose an SRT file of 512 KiB or less.');
  }
  const source = srt.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  // Only terminal line breaks are optional. Preserve spaces in the last caption.
  let limit = source.length;
  while (source[limit - 1] === '\n') limit--;
  const blocks = source.slice(0, limit).split('\n\n', 2001);
  if (blocks.length > 2000) throw new Error('Choose an SRT file with at most 2000 cues.');
  return blocks;
}

function captionText(lines, label) {
  if (!lines.length || lines.some(line => !/[^\s\p{Default_Ignorable_Code_Point}]/u.test(line))) {
    throw new Error(`${label}: supply caption text without blank lines.`);
  }
  if (lines.some(line => /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}\uFEFF\uFFFD]/u.test(line))) {
    throw new Error(`${label}: use valid UTF-8 text without control characters.`);
  }
  const text = lines.join('\n');
  if (/[<>]|\{\\/.test(text)) {
    throw new Error(`${label}: remove markup or positioning. Use a blank line between merged cues.`);
  }
  return text;
}

function* readCues(srt) {
  let previousId = 0;
  let previousEnd = 0;
  for (const [index, block] of splitSrt(srt).entries()) {
    const label = `SRT block ${index + 1}`;
    const [number, timing, ...lines] = block.split('\n');
    if (!number || !timing) {
      throw new Error(`${label}: supply a number, timing and text. Use one blank line between cues only.`);
    }
    const text = captionText(lines, label);
    const id = Number(number);
    if (!/^\d+$/.test(number) || !Number.isSafeInteger(id) || id <= previousId) {
      throw new Error(`${label}: use positive, strictly increasing cue numbers up to 9007199254740991.`);
    }
    previousId = id;
    if (!srtTiming.test(timing)) {
      throw new Error(`${label}: use HH:MM:SS,mmm --> HH:MM:SS,mmm with no position settings.`);
    }
    const [from, to] = timing.split(' --> ').map(parseTime);
    if (to <= from) throw new Error(`${label}: set the cue end after its start.`);
    if (from < previousEnd) throw new Error(`${label}: put cues in time order without overlap.`);
    previousEnd = to;
    yield { id, from, to, text };
  }
}

export function planClip(srt, startString, endString) {
  const start = parseTime(startString);
  const end = parseTime(endString);
  if (end <= start) throw new Error('Set the clip end after its start.');
  let before = 0;
  let after = 0;
  const rows = [];
  // Exhaust the source: even cues outside the clip must pass validation.
  for (const { id, from, to, text } of readCues(srt)) {
    if (to <= start) {
      before++;
    } else if (from >= end) {
      after++;
    } else {
      rows.push({
        id,
        start: Math.max(from, start) - start,
        end: Math.min(to, end) - start,
        text,
        left: from < start,
        right: to > end,
      });
    }
  }
  if (!rows.length) throw new Error('No captions overlap this clip. Adjust the start or end time.');
  return { start, end, before, after, rows };
}

export function exportVtt(plan, decisions) {
  if (!(decisions instanceof Map)) throw new Error('Provide a Map of decisions for cut captions.');
  let reviewed = 0;
  const cues = [];
  for (const row of plan.rows) {
    let text = row.text;
    if (row.left || row.right) {
      if (!decisions.has(row.id)) throw new Error('Confirm or omit each cut caption before exporting.');
      reviewed++;
      text = decisions.get(row.id);
      if (text === null) continue;
    }
    if (typeof text !== 'string') throw new Error('Confirm caption text or omit the caption.');
    text = captionText(text.split(/\r?\n/), 'Caption');
    const timing = `${formatTime(row.start)} --> ${formatTime(row.end)}`;
    cues.push(`${timing}\n${text.replaceAll('&', '&amp;')}`);
  }
  // Each required id was present exactly once, so any surplus key is stale or uncut.
  if (decisions.size !== reviewed) throw new Error('Only provide decisions for cut captions in this clip.');
  if (!cues.length) throw new Error('Keep at least one caption to export a WebVTT file.');
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}
