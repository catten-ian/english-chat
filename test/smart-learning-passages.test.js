'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { makeTutorHarness } = require('./learning-harness');
const { learningBankPattern } = require('../js/learning-bank-search-worker');
const { learningPayload } = require('../server/services/learning');

const bank = { window: {} };
for (const file of ['shanghai-practice-bank', 'shanghai-2027-exam']) {
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../js/' + file + '.js'), 'utf8'), bank);
}
const papers = bank.window.SHANGHAI_PRACTICE_BANK;
const profile = { goal: '上海高考英语达到 135 分' };
const plain = value => JSON.parse(JSON.stringify(value));
const tool = (id, name, args) => ({ toolCalls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
function setup() {
  const { context: a, values } = makeTutorHarness();
  a.window = bank.window;
  values.set('smartLearningProfile', profile);
  const ctx = a.smartLearningTutorContext(profile, '按篇查找题库', { minutes: 60 });
  const opts = { agent: a.smartLearningAgentState() };
  const search = args => a.smartLearningAgentTool('search_question_bank', args, profile, ctx, opts);
  const read = args => a.smartLearningAgentTool('read_bank_passage', args, profile, ctx, opts);
  const use = args => a.smartLearningResolveUse({ kind: 'passage', ...args }, profile, ctx, opts);
  return { a, ctx, opts, values, search, read, use };
}

test('every bundled set is renderable, kept intact, and graded from the real keys without truncation', () => {
  const { a, ctx } = setup();
  const counts = {};
  for (const type of ctx.availableTools.passages.types) {
    const items = a.smartLearningPassages(type);
    counts[type] = [items.length, 0];
    for (const item of items) {
      const task = a.smartLearningNewOriginal(item, item.questions, {}, profile);
      assert.ok(task, item.id);
      assert.equal(task.track, 'exam');
      assert.doesNotMatch(task.material + task.prompt, /【(?:参考)?答案】/);
      assert.equal(task.material, type === 'listening' ? '' : item.material);
      counts[type][1] += item.questions.length;
      if (item.open) {
        assert.equal(task.source, 'bank_writing');
        assert.equal(task.prompt, item.questions[0].stem.trim());
        continue;
      }
      assert.equal(task.fields.length, item.questions.length);
      assert.equal(task.answer, '');
      if (type === 'listening') {
        assert.ok(task.audioPlaylist.length);
        assert.ok(!task.material);
        assert.ok(task.audioPlaylist.every(url => fs.existsSync(path.resolve(__dirname, '..', url))));
      }
      for (const q of item.questions) task.responses['q' + q.number] = typeof q.key === 'number' ? q.key :
        q.key.split(/[/|]/).at(-1).trim().replaceAll(' ', '   ').toUpperCase();
      assert.equal(a.smartLearningReadFields(task).missing, '');
      const grade = a.smartLearningGradeOriginal(plain(task));
      assert.equal(grade?.score, 100, item.id);
      assert.equal(grade.fieldFeedback.length, item.questions.length);
    }
  }
  assert.deepEqual(counts, { reading: [474, 1739], cloze: [151, 2265], grammar: [148, 1483], 'eleven-ten': [144, 1440],
    'six-four': [146, 584], summary: [149, 149], writing: [171, 171], translate: [616, 616], listening: [78, 1320] });
});

test('selection and measurement recognise prior practice only for verified submissions by this account', async () => {
  const { a, values, search, use } = setup();
  a.currentUser = () => 'learner';
  a.isAuthed = () => true;
  a.localStorage = { getItem: key => key === 'ai_en_cache_owner' ? 'learner' : null };
  const args = { scope: 'passage', type: 'reading', count: 8 };
  const initial = await search(args);
  const [item, other, blank, rejected] = initial.passages;
  const record = { id: 'real', exerciseId: item.id, type: 'reading', score: 1, maxScore: 1,
    rows: [{ number: 1, correct: true, response: 'A' }] };
  values.set('gamePracticeHistory', [record, { ...record, id: 'foreign', owner: 'other', exerciseId: other.id },
    { ...record, id: 'empty', exerciseId: blank.id, rows: [{ number: 1, correct: false, response: ' ' }] },
    { ...record, id: 'error', exerciseId: rejected.id, status: 'error' }]);
  const fresh = await search({ ...args, unseen: true });
  assert.deepEqual(plain(fresh.practiceCheck.types), ['reading']);
  assert.ok(!fresh.passages.some(x => x.id === item.id));
  for (const row of [other, blank, rejected]) assert.ok(fresh.passages.some(x => x.id === row.id));
  const repeat = (await search(args)).passages[0];
  assert.equal(repeat.practiced, true);
  const task = use({ id: repeat.id, questionNumbers: [1] }).activity;
  task.responses.q1 = 0;
  const row = a.smartLearningRecordEvidence(task, a.smartLearningGradeOriginal(task), 'A');
  assert.equal(row.priorPractice, true);
  assert.equal(row.attemptKind, 'repeat');
  assert.equal(a.smartLearningAnalysisData('items', profile)[0].questionAttempt, 'repeat');
  assert.equal(a.smartLearningStatistics(profile, { attempt: 'independent' }).result.selected, 0);
  assert.equal(a.smartLearningShanghaiResults(a.smartLearningLog(profile.goal)).groups.length, 0);
  a.currentUser = () => 'other';
  assert.equal(a.smartLearningPracticeExposures(profile).size, 0);
  assert.equal((await search(args)).practiceCheck.types.length, 0);
  a.currentUser = () => 'learner';
  values.set('gamePracticeHistory', []);
  a.smartLearningCorrectObservation(row.id, 'mistaken');
  assert.equal((await search(args)).passages[0].practiced, true);
  values.set('smartLearningEvidenceLog', []);
  assert.equal((await search(args)).passages[0].practiced, true);
});

test('a submitted exam exposes the shared listening clip only, without revealing other clips or unfinished papers', async () => {
  const { a, values } = setup();
  a.currentUser = () => 'learner';
  const listeningId = bank.window.SHANGHAI_2027_EXAM.listeningId;
  const run = { id: 'one', complete: true, mode: 'listening', listeningId, choices: { 10: 0 } };
  const groups = a.smartLearningPassages('listening').filter(p => p.id.startsWith(listeningId + ':part'));
  const part = n => groups.find(g => g.questions.some(q => q.number === n)).evidenceGroup;
  values.set('fullSpeakingExamRuns', [run, { ...run, id: 'two', choices: { 0: 0 }, complete: false }]);
  const used = a.smartLearningPracticeExposures(profile);
  assert.equal(used.size, 1);
  assert.ok(used.has(part(11)) && used.has(part(12)));
  assert.ok(!used.has(part(1)));
});

test('explicit omissions on a real passage preserve correct answers, question weights and the difference between skipped and uncertain', () => {
  const { a } = setup();
  const item = a.smartLearningPassages('reading').find(row => row.questions.length === 4 &&
    a.smartLearningPaperReference({ source: 'bank_set', sourceId: row.id })?.row.year === 2026);
  const task = a.smartLearningNewOriginal(item, item.questions, {}, profile);
  const [first, skipped, third, fourth] = item.questions;
  const field = q => 'q' + q.number;
  task.responses[field(first)] = first.key;
  task.responses[field(skipped)] = (skipped.key + 1) % 4;
  task.responses[field(third)] = third.key;
  assert.equal(a.smartLearningGradeOriginal(task), null, 'unmarked blanks are not silently submitted');
  task.participation = { [field(skipped)]: 'skipped', [field(third)]: 'uncertain', [field(fourth)]: 'inconvenient' };
  const read = a.smartLearningReadFields(task);
  assert.equal(read.missing, '');
  assert.ok(!read.answer.includes(task.fields[1].label));
  const grade = a.smartLearningGradeOriginal(task);
  assert.equal(grade.score, null);
  assert.deepEqual(plain(grade.points), { earned: 4, outOf: 4 });
  assert.deepEqual(plain(grade.reviews.map(r => r.number)), [first.number, third.number]);
  assert.equal(grade.verdict, 'secure');
  const row = a.smartLearningRecordEvidence(task, grade, read.answer);
  assert.equal(row.incomplete, true);
  assert.deepEqual(plain(row.items.map(i => i.status)), ['answered', 'skipped', 'uncertain', 'inconvenient']);
  assert.equal(row.items[1].correct, undefined);
  assert.equal(row.items[2].correct, true);
  assert.ok(row.observations.length >= 2);
  for (const obs of row.observations) assert.deepEqual(plain(obs.fieldIds), [field(first), field(third)]);
  const details = a.smartLearningReadRecord({ id: row.id, kind: 'attempt' }, profile, {});
  assert.deepEqual(plain(details.questions.map(q => q.number)), [first.number, third.number]);
  assert.equal(details.fieldAnswers.length, 2);
  const report = a.smartLearningShanghaiResults(a.smartLearningLog(profile.goal)).groups[0];
  assert.deepEqual([report.correct, report.total, report.points, report.maxPoints, report.skipped], [2, 2, 4, 4, 2]);
  const stats = a.smartLearningStatistics(profile).result;
  assert.deepEqual([stats.groups[0].correct, stats.groups[0].objective, stats.excluded.omitted], [2, 2, 2]);
  task.participation = Object.fromEntries(item.questions.map(q => [field(q), 'unknown']));
  assert.equal(a.smartLearningGradeOriginal(task), null);
  const single = a.smartLearningNewOriginal(item, [first], {}, profile);
  single.participation = { [field(first)]: 'skipped' };
  assert.ok(a.smartLearningReadFields(single).missing);
});

test('typing an explicit non-answer in a grammar blank is not a wrong answer and cannot erase the remaining work', async () => {
  const { a } = setup();
  const item = a.smartLearningPassages('grammar').find(row => row.questions.length === 10);
  const task = a.smartLearningNewOriginal(item, item.questions.slice(0, 5), {}, profile);
  const valid = item.questions[0].key.split(/[/|]/)[0];
  task.responses = { q1: valid, q2: '不会', q3: 'n/a', q4: '暂时不方便打字', q5: 'definitely-a-wrong-answer' };
  a.smartLearningSetActiveActivity(task);
  await a.smartLearningSubmitActivity();
  const graded = a.smartLearningGetActiveActivity();
  assert.equal(graded.status, 'feedback');
  assert.equal(graded.feedback.reviews.length, 2);
  assert.doesNotMatch(graded.draft, /不会|n\/a|不方便/);
  assert.deepEqual(plain(a.smartLearningLog(profile.goal)[0].items.map(i => i.status)),
    ['answered', 'unknown', 'skipped', 'inconvenient', 'answered']);
  assert.equal(a.smartLearningOriginalNonAnswer({ key: 'skip' }, 'skip'), '');
  assert.equal(a.smartLearningOriginalNonAnswer({ key: 'go/goes' }, ''), '');
});

test('a private read is not an assignment, permits selected and whole originals and keeps real numbering', async () => {
  const { a, search, read, use, values } = setup();
  const found = await search({ type: 'reading', fields: ['passage'], query: 'BuzzMan', paper: '嘉定', year: 2026, readingType: 'A' });
  const { id } = found.passages[0];
  assert.equal(id, papers.reading[0].id);
  assert.ok(read({ id: 'unknown' }).error);
  const preview = read({ id });
  assert.equal(preview.material, papers.reading[0].passage);
  assert.equal(preview.questions.length, papers.reading[0].questions.length);
  assert.ok(!JSON.stringify(preview).includes('.docx'));
  assert.equal(read({ id, questionNumbers: [3] }).questions[0].number, 3);
  assert.ok(!values.get('smartLearningActiveActivity'));
  assert.ok(!values.get('smartLearningEvidenceLog'));
  const whole = use({ id }).activity;
  assert.equal(whole.fields.length, preview.questions.length);
  for (const numbers of [[], [0], [1, 1], ['1'], [52]]) assert.ok(use({ id, questionNumbers: numbers }).problem);
  const task = use({ id, questionNumbers: [3, 1], timeLimitSeconds: 90 }).activity;
  assert.deepEqual(plain(task.questionNumbers), [1, 3]);
  assert.deepEqual(plain(task.fields.map(field => field.id)), ['q1', 'q3']);
  assert.equal(task.timeLimitSeconds, 90);
  assert.equal(a.smartLearningEvidenceKey(task), a.smartLearningEvidenceKey(whole));
  task.responses.q1 = papers.reading[0].questions[0].answer;
  assert.ok(a.smartLearningReadFields(task).missing);
  assert.equal(a.smartLearningGradeOriginal(task), null);
  task.responses.q3 = (papers.reading[0].questions[2].answer + 1) % 4;
  const modified = plain(task);
  modified.fields[0].options.reverse();
  assert.equal(a.smartLearningGradeOriginal(modified), null);
  values.set('smartLearningActiveActivity', task);
  a.smartLearningPauseActivity();
  a.smartLearningResumeActivity(task.id);
  assert.equal(a.smartLearningGetActiveActivity().responses.q3, task.responses.q3);
  await a.smartLearningSubmitActivity();
  const done = a.smartLearningGetActiveActivity();
  assert.equal(done.feedback.score, 50);
  assert.equal(done.feedback.reviews[0].ok, true);
  assert.equal(done.feedback.reviews[1].ok, false);
  assert.equal(a.smartLearningCanRevise(done), false);
  assert.equal(a.smartLearningLog(profile.goal).length, 1);
  assert.deepEqual(plain(a.smartLearningReadAttempt(a.smartLearningLog(profile.goal)[0]).questions.map(q => q.number)), [1, 3]);
  a.smartLearningRetryActivity();
  assert.equal(a.smartLearningGetActiveActivity().feedback, null);
  assert.deepEqual(plain(a.smartLearningGetActiveActivity().responses), {});
});

test('question, paper, option, answer and material lookup stay separate and paginate', async () => {
  const { search, ctx, a } = setup();
  const reading = papers.reading[0];
  const one = await search({ type: 'reading', fields: ['question'], query: reading.questions[0].q });
  assert.deepEqual(plain(one.passages[0].matchedQuestions), [1]);
  assert.equal((await search({ type: 'reading', fields: ['paper'], query: reading.questions[0].q })).total, 0);
  const text = reading.questions[0].options[reading.questions[0].answer];
  for (const name of ['answer', 'options']) {
    const page = await search({ type: 'reading', fields: [name], query: text });
    assert.deepEqual(plain(page.passages[0].matchedFields), [name]);
  }
  const page = await search({ type: 'cloze', count: 3 });
  const next = await search({ type: 'cloze', offset: page.nextOffset, count: 3 });
  assert.equal(next.passages[0].id, papers.cloze[3].id);
  assert.ok((await search({ type: 'reading', fields: ['origin'] })).error);
  assert.equal(a.smartLearningResourceMenu({ ...profile, constraints: '不要真题' }, 10).passages, undefined);
  const payload = learningPayload(plain({ action: 'tutor', context: ctx, toolRounds: [] }));
  assert.ok(payload.tools.find(t => t.function.name === 'read_bank_passage'));
});

test('regex runs off the page, accepts flags, diagnoses mistakes and cancels an outstanding worker', async () => {
  const { a, search } = setup();
  const workers = [];
  a.document.baseURI = 'http://localhost/english-beta/';
  a.Worker = class {
    constructor(url) { assert.match(url.pathname, /^\/english-beta\/js\/learning-bank-search-worker\.js$/); workers.push(this); }
    postMessage(data) { if (data.query !== 'wait') this.onmessage({ data: learningBankPattern(data) }); }
    terminate() { this.done = true; }
  };
  const matches = await search({ type: 'reading', mode: 'regex', query: '/buzzM[aA]n\\b/i', fields: ['passage'] });
  assert.equal(matches.passages[0].id, papers.reading[0].id);
  assert.equal((await search({ type: 'reading', mode: 'regex', query: 'BUZZMAN', flags: '' })).total, 0);
  for (const query of ['/[a/iu', '/foo/gi', '/foo/ii', '']) {
    assert.equal((await search({ type: 'reading', mode: 'regex', query })).error, 'invalid_regex');
  }
  const pending = search({ type: 'reading', mode: 'regex', query: 'wait' });
  a.smartLearningCancelRequests();
  assert.equal((await pending).error, 'cancelled');
  assert.ok(workers.every(worker => worker.done));
});

test('native search → private reading → adaptation uses the full text, keeps all keys out of the display and records safe actions', async () => {
  const { a, values } = setup();
  const long = papers.reading.find(row => row.passage.length > 2800);
  a.callAPI = async (_, opts) => {
    const rounds = opts.learningToolRounds;
    if (!rounds.length) return tool('s', 'search_question_bank', { type: 'reading', query: long.questions[0].q.slice(0, 90), fields: ['question'] });
    if (rounds.length === 1) return tool('p', 'read_bank_passage', { id: long.id, questionNumbers: [1] });
    return tool('f', 'teach', { reply: '只做改编练习。', activity: { title: '寻找依据', prompt: '用自己的话概括文意。',
      materialPassageId: long.id, estimatedMinutes: 4 } });
  };
  await a.smartLearningSendMessage('请查阅原题，重新设计练习。');
  const task = a.smartLearningGetActiveActivity();
  assert.equal(task.source, 'tutor');
  assert.equal(task.sourceLabel, undefined);
  assert.equal(task.sourceId, null);
  assert.equal(task.material, long.passage);
  assert.equal(task.answer, '');
  const row = values.get('smartLearningTutor').at(-1);
  assert.equal(row.execution.status, 'done');
  assert.equal(row.execution.steps.filter(step => /查阅原文/.test(step.title)).length, 1);
  assert.doesNotMatch(JSON.stringify(row), /answerForTutorOnly|\.docx|query|questions|keyPoint/);
  assert.ok(!JSON.stringify(row).includes(long.questions[0].q));
  assert.equal(a.smartLearningLog(profile.goal).length, 0);
});

test('articles need no task, and adaptations need no binding, attribution or retained question number', async () => {
  const { a, search, use, read, opts } = setup();
  const { id } = (await search({ type: 'reading' })).passages[0];
  assert.equal(use({ id, kind: 'article' }).article.passageId, id);
  assert.equal(a.smartLearningCreateTutorActivity({ prompt: 'x', materialPassageId: 'unseen' }, profile, opts), null);
  read({ id, questionNumbers: [1] });
  const custom = a.smartLearningCreateTutorActivity({ material: '自行改写', prompt: '选择理由。' }, profile, opts);
  assert.equal(a.smartLearningRequestedPractice(custom, 'adapted', opts.agent), '');
  assert.equal(custom.material, '自行改写');
  assert.equal(custom.sourceId, null);
  assert.equal(custom.questionNumbers, undefined);
  assert.ok(!JSON.stringify(custom).includes(id));
  const standalone = a.smartLearningAgentState();
  assert.equal(a.smartLearningRequestedPractice(custom, undefined, standalone), '');
  standalone.candidates.set('listening-1', { source: 'tutor' });
  assert.match(a.smartLearningRequestedPractice(custom, 'adapted', standalone), /先查阅/);
  standalone.candidates.set('candidate-2', { source: 'bank' });
  assert.equal(a.smartLearningRequestedPractice(custom, 'adapted', standalone), '');
});

test('an optional credit survives grading without turning a new exercise into a bank question', async () => {
  const { a, values } = setup();
  const original = papers.reading[0];
  const credit = '这道练习借鉴了' + original.paperTitle + '的阅读材料。';
  const answer = 'The second experiment ruled out another explanation.';
  let graded;
  a.callAPI = async (_, opts) => {
    if (opts.learningAction === 'feedback') {
      graded = opts.learningContext.activity;
      return JSON.stringify({ verdict: 'secure', summary: '解释了实验怎样排除了另一种可能。' });
    }
    const rounds = opts.learningToolRounds;
    if (!rounds.length) return tool('search', 'search_question_bank', { type: 'reading', count: 1 });
    if (rounds.length === 1) return tool('read', 'read_bank_passage', { id: original.id, questionNumbers: [1] });
    return tool('deliver', 'teach', { reply: '换个情境试试。', activity: {
      title: '分析证据', instructions: credit, prompt: '用一句英语解释复测的意义。', material: 'A second trial used different equipment.',
      answer, estimatedMinutes: 3
    } });
  };
  await a.smartLearningSendMessage('看过一道原题后重新设计练习。', { requestedField: 'adapted' });
  const task = a.smartLearningGetActiveActivity();
  assert.equal(task.source, 'tutor');
  assert.equal(task.instructions, credit);
  assert.equal(task.sourceLabel, undefined);
  assert.ok(!JSON.stringify(task).includes(original.id));
  task.draft = 'The repeated test ruled out equipment failure.';
  values.set('smartLearningActiveActivity', task);
  await a.smartLearningSubmitActivity();
  assert.equal(graded.instructions, credit);
  assert.equal(graded.referenceAnswer, answer);
  assert.equal(a.smartLearningGetActiveActivity().status, 'feedback');
  assert.equal(a.smartLearningLog(profile.goal)[0].source, 'tutor');
});

test('listening with shared audio preserves original numbers and plays just the selected questions', async () => {
  const { search, read, use, ctx } = setup();
  const found = await search({ type: 'listening', year: 2027, query: 'popcorn', fields: ['passage'] });
  const { id } = found.passages[0];
  assert.deepEqual(plain(read({ id }).allNumbers), [11, 12, 13]);
  const task = use({ id, questionNumbers: [11, 13] }).activity;
  assert.equal(task.audioPlaylist.length, 3);
  assert.deepEqual(plain(task.fields.map(f => f.id)), ['q11', 'q13']);
  assert.equal(task.material, '');
  assert.ok(use({ kind: 'article', id }).problem);
  const full = (await search({ type: 'listening', year: 2026 })).passages[0];
  assert.match(full.audio, /整卷/);
  ctx.availableMinutes = 10;
  assert.ok(use({ id: full.id, questionNumbers: [1] }).problem);
});

test('programs can count the privately read article without duplicating answer keys or copying its text into code', async () => {
  const { a, opts, ctx, search, read, use } = setup();
  const { id } = (await search({ type: 'reading', count: 1 })).passages[0];
  const data = () => a.smartLearningAnalysisData('passage', profile, opts, { sourceId: id }, ctx);
  assert.throws(data, /no_material/);
  const preview = read({ id });
  assert.equal(data(), papers.reading[0].passage);
  assert.equal(a.smartLearningRequestedPractice(use({ id }).activity, 'passage', opts.agent), '');
  assert.ok(a.smartLearningRequestedPractice(use({ id, questionNumbers: [3] }).activity, 'passage', opts.agent));
  const { learningJavaScript } = require('../js/learning-analysis-worker');
  const engine = require('../vendor/learning-quickjs');
  a.Worker = class {};
  ctx.availableTools.analysis.javascript = 'browser';
  a.smartLearningBrowserAnalysis = job => learningJavaScript(job, engine);
  const result = await a.smartLearningCalculate('run_javascript', { source: 'passage', sourceId: id, purpose: '单词数',
    code: 'return data.trim().split(/\\s+/).length;' }, profile, ctx, opts);
  assert.equal(result.result, preview.material.split(/\s+/).length);
  assert.ok(!JSON.stringify(result).includes(preview.questions[0].answerForTutorOnly));
});
