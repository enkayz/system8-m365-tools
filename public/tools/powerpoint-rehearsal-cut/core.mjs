export const MAX_CUES = 100;
export const MAX_LABEL = 80;
export const hasHidden = text => /[\p{C}\p{Default_Ignorable_Code_Point}]|[^\S ]/u.test(text);

export function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function reject(field, message) {
  throw Object.assign(new Error(message), { field });
}

export function seconds(text, field) {
  const min = field === 'reserve' ? 0 : 1;
  if (typeof text !== 'string' || text.length > 6 || !/^[0-9]{1,3}:[0-5][0-9]$/.test(text)) {
    reject(field, 'Enter minutes and two seconds digits (M:SS), up to 999:59.');
  }
  const [minutes, rest] = text.split(':').map(Number);
  const total = minutes * 60 + rest;
  if (total < min) reject(field, 'Use at least 0:01 (M:SS).');
  return total;
}

export function checkLabel(label, field) {
  if (typeof label !== 'string' || label.length > MAX_LABEL || hasHidden(label)) {
    reject(field, `Use a single-line cue name of up to ${MAX_LABEL} characters, without hidden characters.`);
  }
  return label;
}

function readCue(row, i) {
  const number = i + 1;
  if (!row) reject(`time-${number}`, 'Enter a slide duration in M:SS.');
  const label = checkLabel(row.label, `label-${number}`);
  if (typeof row.fixed !== 'boolean') reject(`fixed-${number}`, 'Choose whether to keep this slide fixed.');
  return { number, label, fixed: row.fixed, rehearsed: seconds(row.time, `time-${number}`) };
}

function apportion(cues, cut) {
  const cuts = cues.map(() => 0);
  if (!cut) return cuts;
  const capacity = cues.map(c => c.fixed ? 0 : c.rehearsed - 1);
  const available = capacity.reduce((sum, room) => sum + room, 0);
  if (cut > available) {
    reject('budget', `The slot is short by ${clock(cut - available)} with these slides and Q&A. Lengthen the slot, reserve less Q&A time, or revise the slide list or fixed timings.`);
  }
  // A feasible positive cut implies available > 0. Keep remainders as integer numerators.
  const ranking = capacity.map((room, i) => {
    const numerator = cut * room;
    cuts[i] = Math.floor(numerator / available);
    return { i, remainder: numerator % available };
  }).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const extra = cut - cuts.reduce((sum, seconds) => sum + seconds, 0);
  for (const { i } of ranking.slice(0, extra)) cuts[i]++;
  return cuts;
}

export function buildPlan(input) {
  const slot = seconds(input.slot, 'slot'), reserve = seconds(input.reserve, 'reserve');
  if (!Array.isArray(input.slides) || input.slides.length < 1 || input.slides.length > MAX_CUES) {
    reject('slides', `Enter 1–${MAX_CUES} slides in presentation order.`);
  }
  const slides = Array.from(input.slides, readCue);
  const rehearsed = slides.reduce((sum, c) => sum + c.rehearsed, 0);
  const qaAt = slot - reserve, cut = Math.max(0, rehearsed - qaAt);
  const cuts = apportion(slides, cut);
  let finish = 0;
  const cues = slides.map((c, i) => {
    const target = c.rehearsed - cuts[i];
    finish += target;
    return { ...c, target, cut: cuts[i], finish };
  });
  return { slot, reserve, qaAt, rehearsed, target: finish, cut, slack: qaAt - finish, cues };
}

export function cueName(cue) {
  return `Cue ${cue.number}${cue.label ? ` · ${cue.label}` : ''}${cue.fixed ? ' [fixed]' : ''}`;
}

export function cueSheet(input) {
  const p = buildPlan(input);
  return [
    'PowerPoint Rehearsal Cut · 1.0.0', 'Presenter cue sheet — elapsed from the start (M:SS)', '',
    `Presentation slot: ${clock(p.slot)} | Q&A reserve: ${clock(p.reserve)}`,
    `Rehearsed: ${clock(p.rehearsed)} | Target: ${clock(p.target)} | Cut: ${clock(p.cut)}`, '',
    ...p.cues.flatMap(c => [cueName(c),
      `  Rehearsed ${clock(c.rehearsed)} | Target ${clock(c.target)} | Cut ${clock(c.cut)} | Finish at ${clock(c.finish)}`]),
    '', `Finish slides at ${clock(p.target)}`, `${p.reserve ? 'Slack before Q&A' : 'Unused slot time'}: ${clock(p.slack)}`,
    ...(p.reserve ? [`Start reserved Q&A at ${clock(p.qaAt)}`] : []), `End slot at ${clock(p.slot)}`, ''
  ].join('\r\n');
}
