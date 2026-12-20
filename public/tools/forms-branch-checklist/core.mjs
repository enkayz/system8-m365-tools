export const MAX_QUESTIONS = 24, MAX_ANSWERS = 8, MAX_LABEL = 100;

function reject(field, message) { throw Object.assign(new Error(message), { field }); }

export function label(text, field) {
  if (typeof text !== 'string' || text.length > MAX_LABEL || !text.trim() ||
      /[\p{C}\p{Default_Ignorable_Code_Point}]|[^\S ]/u.test(text)) {
    reject(field, `Enter 1–${MAX_LABEL} characters on one line. Use ordinary spaces, without hidden characters.`);
  }
  return text;
}

export const MAX_TITLE_INPUT = MAX_QUESTIONS * (MAX_LABEL + 2);

export function parseTitles(text) {
  if (typeof text !== 'string' || text.length > MAX_TITLE_INPUT) {
    reject('titles', `Use at most ${MAX_QUESTIONS} titles, each up to ${MAX_LABEL} characters.`);
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop(); // One final line ending is not another question.
  if (!lines.length || lines.length > MAX_QUESTIONS) reject('titles', `Enter 1–${MAX_QUESTIONS} question titles.`);
  return lines.map((s,i) => {
    try { return label(s, 'titles'); }
    catch (e) { reject('titles', `Line ${i+1}: ${e.message}`); }
  });
}

function readQuestions(source) {
  if (!Array.isArray(source) || !source.length || source.length > MAX_QUESTIONS) {
    reject('titles', `Enter 1–${MAX_QUESTIONS} questions in form order.`);
  }
  return Array.from(source, (q, i) => {
    const title = label(q?.title, `title-${i+1}`);
    if (!Array.isArray(q.answers) || !q.answers.length || q.answers.length > MAX_ANSWERS) {
      reject(`answers-${i+1}`, `Enter 1–${MAX_ANSWERS} answers for this question.`);
    }
    const answers = Array.from(q.answers, (a,j) => {
      const name = label(a?.label, `answer-${i+1}-${j+1}`), to = a.to;
      if (to !== 'next' && to !== 'end') {
        const n = typeof to === 'string' && to.length <= 3 ? Number(to.slice(1)) : NaN;
        if (!Number.isInteger(n) || to !== `q${n}` || n <= i+1 || n > source.length) {
          reject(`to-${i+1}-${j+1}`, 'Choose Next, End of form, or a later question.');
        }
      }
      return { label: name, to };
    });
    return { title, answers };
  });
}

function target(to, i, count) {
  if (to === 'end') return null;
  if (to === 'next') return i + 1 === count ? null : i + 1;
  return Number(to.slice(1)) - 1;
}

export function buildPlan(source) {
  const questions = readQuestions(source);
  const edges = questions.map((q,i) => q.answers.map(a => target(a.to, i, questions.length)));
  const seen = edges.map(row => row.map(() => false));
  const totalAnswers = edges.reduce((sum,row) => sum + row.length,0), walks = [];
  // With forward-only routes, the best continuation at every later question is already known.
  // Each walk adds at least one new answer; ties keep the earlier answer in form order.
  for (let n = 0; n < totalAnswers; n++) {
    const gain = [], best = [];
    for (let i = edges.length - 1; i >= 0; i--) {
      gain[i] = -1;
      edges[i].forEach((to, j) => {
        const score = Number(!seen[i][j]) + (to === null ? 0 : gain[to]);
        if (score > gain[i]) { gain[i] = score; best[i] = j; }
      });
    }
    if (gain[0] === 0) break;
    const walk = [];
    for (let i = 0; i !== null;) {
      const j = best[i], to = edges[i][j];
      walk.push([i, j, to]); seen[i][j] = true; i = to;
    }
    walks.push(walk);
  }
  const unreachable = [];
  let reachableAnswers = 0;
  seen.forEach((row,i) => { if (row.some(Boolean)) reachableAnswers += row.length; else unreachable.push(i); });
  return { questions, walks, unreachable, reachableAnswers, totalAnswers };
}

export const VERSION = '1.0.0';
export const previewInstruction = 'Start each walk in a fresh Forms Preview. Choose each answer and compare the next question or end with the expectation. Stop at the end; do not submit.';
export const scopeNote = 'Covers reachable supplied answers, not every answer combination. Live behavior is not verified. Unknown: omitted questions, answers and routes, or differences from the actual form.';
export const questionName = (qs, i) => `Q${i+1} ${JSON.stringify(qs[i].title)}`;
export const answerName = (qs, i, j) => `A${j+1} ${JSON.stringify(qs[i].answers[j].label)}`;
export const destinationName = (qs, to) => to === null ? 'End of form' : questionName(qs, to);
export function missingChoices(plan, i) {
  return plan.questions[i].answers.map((a,j) => `${answerName(plan.questions,i,j)} | Expect ${destinationName(plan.questions,target(a.to,i,plan.questions.length))}`);
}

export function checklistText(snapshot) {
  const plan = buildPlan(snapshot?.questions);
  const { questions, walks, unreachable, reachableAnswers, totalAnswers } = plan;
  const lines = [`Forms Branch Checklist · ${VERSION}`, 'Manual Preview checklist | Not yet tested', '', previewInstruction,
    'Model: ordered, required single-choice questions; forward question routes only. No sections, shuffling or skipped answers.',
    scopeNote, '', `${walks.length} preview ${walks.length === 1 ? 'walk' : 'walks'}; ${reachableAnswers} of ${totalAnswers} supplied answers reachable.`, '',
    'Unreachable questions and answers (from Q1 under the supplied routes):'];
  if (!unreachable.length) lines.push('  None in the supplied model.');
  for (const i of unreachable) lines.push(questionName(questions,i), ...missingChoices(plan,i).map(a => `  Not covered: ${a}`));
  walks.forEach((walk,n) => {
    lines.push('', `Walk ${n+1} of ${walks.length}`);
    for (const [i,j,to] of walk) lines.push(`  [ ] ${questionName(questions,i)} | Choose ${answerName(questions,i,j)} | Expect ${destinationName(questions,to)}`);
    lines.push('  Observed differences: ______________________________');
  });
  return [...lines,''].join('\r\n');
}
