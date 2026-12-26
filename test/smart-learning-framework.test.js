'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { makeTutorHarness } = require('./learning-harness');

const bank = { window: {} };
for (const name of ['shanghai-practice-bank', 'shanghai-2027-exam']) {
  vm.runInNewContext(readFileSync(path.resolve(__dirname, '../js/' + name + '.js'), 'utf8'), bank);
}
const papers = bank.window.SHANGHAI_PRACTICE_BANK;
const shanghai = { goal: '上海高考英语达到 135 分' };
const english = { goal: '用英语接待境外访客，能听懂并回答问题' };
const plain = v => JSON.parse(JSON.stringify(v));
const target = (skill, fieldIds, level = 'B1') => ({ skill, level, criterion: '辨别并说明更改时间的原因', fieldIds });
const marked = verdict => ({ verdict, summary: '本次任务已核对。', abilityEvidence: [] });

function setup(profile = english) {
  const { context: a, values } = makeTutorHarness();
  a.window = bank.window;
  values.set('smartLearningProfile', profile);
  const report = () => a.smartLearningFrameworkReport(profile);
  const group = name => report().groups.find(row => (row.type || row.skill) === name);
  function record(raw, text, feedback = marked('secure')) {
    const activity = a.smartLearningNormalizeActivity({ type: 'practice', prompt: '请用英语说明原因。', ...raw }, { profile });
    Object.assign(activity, { responses: raw.responses, draft: text, participation: raw.participation,
      audioHeard: raw.audioHeard, transcriptRevealed: raw.transcriptRevealed,
      assessment: raw.assessment, hintsShown: raw.hintsShown, selfReport: raw.selfReport });
    return a.smartLearningRecordEvidence(activity, feedback, text);
  }
  function original(item, numbers, errors = [], options = {}) {
    const questions = a.smartLearningPassageSelection(item, numbers);
    const task = a.smartLearningNewOriginal(item, questions, options, profile);
    if (item.open) return a.smartLearningRecordEvidence(task, marked('secure'), questions[0].key || 'Here is my essay.');
    if (item.type === 'listening') task.audioHeard = true;
    for (const q of questions) task.responses['q' + q.number] = typeof q.key !== 'number' ? q.key.split(/[/|]/)[0] :
      errors.includes(q.number) ? (q.key + 1) % q.options.length : q.key;
    const evaluation = a.smartLearningGradeOriginal(task);
    assert.ok(evaluation, item.id);
    return a.smartLearningRecordEvidence(task, evaluation, a.smartLearningReadFields(task).answer);
  }
  return { a, values, report, group, record, original };
}

test('only authentic Shanghai first/second mocks and official exams count, including legacy summary IDs', () => {
  const { a, original, report, group } = setup(shanghai);
  let legacy = 0;
  for (const [type, rows] of Object.entries(papers)) {
    if (type === 'speaking') continue;
    const open = ['writing', 'translate', 'summary'].includes(type);
    for (const row of rows) {
      const expected = !!row.origin && !row.practiceOnly &&
        ['mock1', 'mock2', 'gaokao', 'spring-gaokao'].includes(row.sourceType);
      const source = open ? 'bank_writing' : 'bank_set';
      const actual = a.smartLearningPaperReference({ source, sourceId: row.id });
      assert.equal(!!actual, expected, row.id);
      if (expected && /^[a-f0-9]{12}$/.test(row.id)) legacy++;
      assert.equal(a.smartLearningPaperReference({ source: 'tutor', sourceId: row.id, paper: row }), null);
    }
  }
  assert.equal(legacy, 108);
  const summary = a.smartLearningPassages('summary').find(p => /^[a-f0-9]{12}$/.test(p.id));
  assert.equal(original(summary).paper.type, 'summary');
  assert.equal(group('summary').secure, 1);
  assert.equal(group('summary').maxPoints, 0);
  const third = a.smartLearningPassages('reading').find(p => p.paper.includes('三模'));
  original(third, [1]);
  original(a.smartLearningPassages('listening').find(p => p.paper.includes('2027')));
  original(a.smartLearningPassages('listening').find(p => p.paper === '2025 二模 · 闵行'), [1]);
  assert.equal(report().otherPractice, 3);
  assert.deepEqual(plain(report().sources), [summary.paper]);
  assert.equal(a.smartLearningPaperReference({ source: 'bank', sourceId: papers.reading[0].id + ':q57' }), null);
  assert.equal(a.smartLearningPaperReference({ source: 'bank_writing', sourceId: papers.reading[0].id }), null);
});

test('complete 2026 Xuhui paper awards 90 known objective points and tracks the six rubric results separately', () => {
  const { a, original, report, group } = setup(shanghai);
  const paper = '2026 二模 · 徐汇';
  for (const type of ['grammar', 'eleven-ten', 'cloze', 'reading', 'six-four', 'listening', 'summary', 'translate', 'writing']) {
    for (const item of a.smartLearningPassages(type).filter(p => p.paper === paper)) original(item);
  }
  const sum = key => report().groups.reduce((n, row) => n + row[key], 0);
  assert.equal(sum('total'), 70);
  assert.equal(sum('points'), 90);
  assert.equal(sum('maxPoints'), 90);
  assert.equal(sum('rubric'), 6);
  assert.equal(sum('secure'), 6);
  assert.equal(group('listening').points, 25);
  assert.equal(group('reading').points, 22);
  assert.deepEqual(plain(report().sources), [paper]);
  assert.equal(report().totalScore, undefined);
});

test('explicit listening weights survive subset selection and missing paper weights stay unknown', () => {
  const { a, original, group } = setup(shanghai);
  const listening = a.smartLearningPassages('listening');
  const item = listening.find(p => p.paper === '2026 二模 · 徐汇');
  const other = listening.find(p => p.paper === '2026 一模 · 奉贤');
  const record = original(item, [10, 11, 20], [11]);
  assert.deepEqual(plain(record.items.map(i => i.points)), [1, 1.5, 1.5]);
  original(other, [20]);
  const result = group('listening');
  assert.equal(result.total, 4);
  assert.equal(result.points, 2.5);
  assert.equal(result.maxPoints, 4);
  assert.equal(result.unweighted, 1);
  const odd = papers.grammar.find(row => row.questions.length === 12);
  assert.equal(a.smartLearningQuestionPoints(odd, 'grammar', 1), null);
  assert.equal(a.smartLearningQuestionPoints(papers.reading[0], 'reading', 0), null);
});

test('first answers to different questions on the same text count, even across single / group transitions', () => {
  const { a, group, original, report } = setup(shanghai);
  const single = a.smartLearningRequestBank(shanghai, '阅读理解', 20);
  assert.equal(single.source, 'bank');
  const id = single.sourceId.split(':q')[0];
  const first = Number(single.sourceId.split(':q')[1]);
  const passage = a.smartLearningCurrentPassage(id, 'reading');
  single.selectedIndex = (single.correctIndex + 1) % 4;
  const initial = a.smartLearningRecordEvidence(single, a.smartLearningGradeBankActivity(single, single.selectedIndex), 'A');
  const second = original(passage);
  assert.equal(second.attemptKind, 'repeat');
  assert.equal(second.items.find(q => q.questionNumber === first).repeated, true);
  assert.equal(group('reading').total, passage.questions.length);
  assert.equal(group('reading').correct, passage.questions.length - 1);
  assert.equal(group('reading').points, (passage.questions.length - 1) * 2);
  original(passage);
  assert.equal(report().excludedAttempts, 1);
  assert.equal(group('reading').total, passage.questions.length);
  for (const overrides of [{ assisted: '有提示' }, { selfReport: 'seen' }, { excluded: '猜对了' }, { priorExcluded: true }]) {
    assert.equal(a.smartLearningShanghaiResults([initial, { ...second, ...overrides }]).groups[0].total, 1);
  }
  assert.equal(a.smartLearningShanghaiResults([second]).groups.length, 0);
});

test('questionAttempt and attempt can be queried independently and have the same meaning in the local analysis tool', () => {
  const { a, group, original } = setup(shanghai);
  const passage = a.smartLearningPassages('reading')[0];
  const first = original(passage, [1], [1]);
  const rest = original(passage, [1, 2, 3]);
  first.at = '2026-01-01T10:00:00.000Z';
  rest.at = '2026-01-02T10:00:00.000Z';
  first.timeSpentMs = 20200;
  rest.timeSpentMs = 85500;
  first.behavior = { ...first.behavior, changes: 3, tutorHelp: false, draft: 'private' };
  first.cefr = [{ skill: 'reading', level: 'B2', criterion: 'private', verdict: 'partial' }];
  const joined = a.smartLearningAnalysisData('joined', shanghai)[0];
  assert.equal(joined.items[0].points, 2);
  assert.equal(joined.behavior.changes, 3);
  assert.deepEqual(plain(joined.paper), { source: first.paper.source, year: first.paper.year });
  assert.deepEqual(plain(joined.cefr), [{ skill: 'reading', level: 'B2', verdict: 'partial' }]);
  assert.doesNotMatch(JSON.stringify(joined), /private/);
  const query = args => a.smartLearningStatistics(shanghai, { groupBy: [], ...args }).result;
  const initial = query({ attempt: 'independent' }).groups[0];
  assert.equal(initial.objective, 1);
  assert.equal(initial.correct, 0);
  const independent = query({ questionAttempt: 'independent' }).groups[0];
  assert.equal(independent.objective, 3);
  assert.equal(independent.correct, 2);
  assert.equal(independent.objective, group('reading').total);
  assert.equal(independent.independentMaterials, 1);
  assert.equal(independent.activities, 2);
  assert.deepEqual([independent.weighted, independent.points, independent.maxPoints, independent.medianActivitySeconds],
    [3, 4, 6, 52.85]);
  const fresh = query({ attempt: 'repeat', questionAttempt: 'independent' }).groups[0];
  assert.equal(fresh.objective, 2);
  assert.equal(fresh.independentMaterials, 0);
  const split = query({ groupBy: ['attempt', 'questionAttempt'] }).groups;
  assert.deepEqual(plain(split.map(g => [g.key.attempt, g.key.questionAttempt, g.objective])), [
    ['independent', 'independent', 1], ['repeat', 'repeat', 1], ['repeat', 'independent', 2]
  ]);
  const items = a.smartLearningAnalysisData('items', shanghai, { agent: {} }, {}, {});
  assert.deepEqual(plain(items.map(row => [row.questionNumber, row.attempt, row.questionAttempt])), [
    [1, 'independent', 'independent'], [1, 'repeat', 'repeat'], [2, 'repeat', 'independent'], [3, 'repeat', 'independent']
  ]);
  const later = query({ since: '2026-01-02', questionAttempt: 'independent' });
  assert.equal(later.excluded.outsidePeriod, 1);
  assert.equal(later.groups[0].objective, 2);
  assert.equal(a.smartLearningStatistics(shanghai, { questionAttempt: 'random' }).error, 'invalid_filter');
});

test('assistance, corrections and a prior encounter cannot be upgraded to a fresh item in local analyses', () => {
  const { a, original } = setup(shanghai);
  const passage = a.smartLearningPassages('reading')[0];
  const first = original(passage, [1]);
  const rest = original(passage, [2, 3]);
  for (const prior of [{ excluded: '我见过这题' }, { assisted: '有提示' }, { selfReport: 'guess' }]) {
    const rows = a.smartLearningMeasureDataset([{ ...first, ...prior }, rest], 'items');
    assert.ok(rows.every(r => r.questionAttempt !== 'independent'));
  }
  for (const now of [{ assisted: '有提示' }, { selfReport: 'seen' }, { selfReport: 'guess' }, { priorExcluded: true }]) {
    const rows = a.smartLearningMeasureDataset([first, { ...rest, ...now }], 'items');
    assert.equal(rows.filter(r => r.questionAttempt === 'independent').length, 1);
  }
  a.smartLearningCorrectObservation(first.id, 'mistaken');
  const query = () => a.smartLearningStatistics(shanghai, { groupBy: [], questionAttempt: 'independent' }).result;
  assert.equal(query().excluded.corrected, 1);
  assert.equal(query().groups.length, 0);
  a.smartLearningCorrectObservation(first.id, 'restore');
  assert.equal(query().groups[0].objective, 3);
});

test('a correct reading task with an omitted explanation yields no writing or interaction credit', () => {
  const { record, group } = setup();
  const feedback = { ...marked('secure'), fieldFeedback: [{ id: 'q', verdict: 'secure' }, { id: 'extra', verdict: 'secure' }] };
  const row = record({
    fields: [{ kind: 'single', id: 'q', label: 'Why?', options: ['Delayed bus', 'Illness'] },
      { kind: 'long', id: 'extra', label: 'Explain.', optional: true }],
    material: 'Our class started late because a bus was delayed.',
    responses: { q: 0, extra: 'This draft has not been submitted.' }, participation: { extra: 'declined' },
    cefr: [target('reading', ['q']), target('writing', ['extra']), target('interaction', ['q'])]
  }, 'Delayed bus', feedback);
  assert.deepEqual(plain(row.cefr.map(s => s.skill)), ['reading']);
  assert.equal(group('reading').total, 1);
  assert.equal(group('writing').total, 0);
  assert.equal(group('interaction').total, 0);
  assert.equal(group('reading').supportedTaskBand, null);
});

test('CEFR uses only the material and graded fields linked to a given task criterion', () => {
  const { record } = setup();
  const fields = [{ kind: 'single', id: 'q', label: '请选择', options: ['1', '2'] },
    { kind: 'highlight', id: 'other', label: '划线', passage: 'A different text in this task.', optional: true }];
  const row = record({ fields, responses: { q: 1 }, participation: { other: 'skipped' },
    cefr: [target('reading', ['q']), target('writing', ['other'])] }, '2',
  { ...marked('secure'), fieldFeedback: [{ id: 'q', verdict: 'secure' }] });
  assert.equal(row.cefr, undefined);
  const next = record({
    material: 'Our class started later because of the delayed bus.',
    fields: [fields[0], { kind: 'long', id: 'extra', label: '附加说明', optional: true }],
    responses: { q: 1, extra: 'It was my fault.' },
    cefr: [target('reading'), target('writing', ['extra'])]
  }, '2\nIt was my fault.', { ...marked('partial'),
    fieldFeedback: [{ id: 'q', verdict: 'secure' }, { id: 'extra', verdict: 'needs_work' }] });
  assert.deepEqual(plain(next.cefr.map(s => [s.skill, s.verdict, s.fieldIds])), [
    ['reading', 'secure', ['q']], ['writing', 'needs_work', ['extra']]
  ]);
});

test('listening requires the actual stimulus and a complete independent listen, never an example or displayed script', () => {
  const { record, group } = setup();
  const task = { prompt: '听录音再选择', audio: { role: 'stimulus', text: 'Our train will leave at two.' },
    fields: [{ id: 'q', kind: 'single', label: '几点出发？', options: ['2', '3'] }],
    responses: { q: 0 }, audioHeard: true, cefr: [target('listening', ['q'])] };
  for (const change of [{ audioHeard: false }, { material: task.audio.text }, { audio: { ...task.audio, role: 'example' } },
    { audio: { role: 'stimulus', text: '这不是英文听力。' } }, { transcriptRevealed: true }]) {
    assert.equal(record({ ...task, ...change }, '2').cefr, undefined);
  }
  const valid = record({ ...task, audio: { ...task.audio, text: 'The train is set to leave at two.' } }, '2');
  assert.equal(valid.cefr[0].skill, 'listening');
  assert.equal(group('listening').total, 1);
});

test('local dictation uses its actual alignment for the listening task and does not certify independent writing', () => {
  const { a } = setup();
  const text = 'Our flight was delayed by two hours.';
  const task = a.smartLearningNormalizeActivity({ type: 'listening', prompt: '听一遍，写下原话。',
    fields: [{ id: 'words', kind: 'dictation', label: '听写' }], audio: { role: 'stimulus', text },
    cefr: [target('listening', ['words']), target('writing', ['words'])] }, { profile: english });
  task.audioHeard = true;
  task.responses = { words: text };
  const score = a.smartLearningListeningResult(task);
  assert.equal(score.verdict, 'secure');
  const row = a.smartLearningRecordEvidence(task, score, text);
  assert.deepEqual(plain(row.cefr.map(c => [c.skill, c.basis, c.medium])), [['listening', 'alignment', 'text']]);
});

test('interaction and mediation require task context, speech needs meaningful dual assessment', () => {
  const { record } = setup();
  const cefr = ['interaction', 'mediation', 'writing', 'speaking'].map(s => target(s));
  const text = 'The train had to wait for repairs.';
  const written = record({ material: 'The train was delayed.', cefr }, text);
  assert.deepEqual(plain(written.cefr.map(s => s.skill)), ['writing']);
  const dialog = record({ prompt: '请回复游客，向他转述通知的要点。', material: 'Service paused for repairs.', cefr }, text);
  assert.deepEqual(plain(dialog.cefr.map(s => s.skill)), ['interaction', 'mediation', 'writing']);
  const speech = { kind: 'scenario', prompt: 'Please explain why.', references: ['Our train was delayed.'] };
  const assessment = { mode: 'dual', valid: true, difference: 0.4, transcript: text };
  const spoken = record({ cefr, speech, assessment }, text);
  assert.deepEqual(plain(spoken.cefr.map(s => s.skill)), ['interaction', 'speaking']);
  assert.ok(spoken.cefr.every(s => s.basis === 'dual'));
  for (const change of [{ valid: false }, { mode: 'single' }, { difference: 2 }, { transcript: '' }, { transcript: 'I don’t know.' }]) {
    assert.equal(record({ cefr, speech, assessment: { ...assessment, ...change } }, text).cefr, undefined);
  }
  assert.equal(record({ cefr, speech: { kind: 'sentence', references: [text] }, assessment }, text).cefr, undefined);
  for (const value of ['不想打字', 'I don’t know.', 'skip', '我不愿回答']) {
    assert.equal(record({ cefr }, value).cefr, undefined);
  }
});

test('repeated, assisted and corrected attempts cannot certify a task band, lower counterevidence stays visible', () => {
  const { a, record, group, report } = setup();
  const reading = (material, level = 'B1', verdict = 'secure', other = {}) =>
    record({ material, cefr: [target('reading', [], level)], ...other }, 'There were delays.', marked(verdict));
  const first = reading('The class was delayed by an hour.');
  reading('The class was delayed by an hour.');
  reading('Roadworks changed the schedule.', 'B1', 'secure', { hintsShown: 1 });
  reading('The conductor received a warning.', 'B1', 'secure', { selfReport: 'guess' });
  assert.equal(group('reading').total, 1);
  assert.equal(group('reading').supportedTaskBand, null);
  const next = reading('A flood caused a delay.');
  assert.equal(group('reading').supportedTaskBand, 'B1');
  const counter = reading('The bus is late today.', 'A2', 'needs_work');
  assert.equal(group('reading').conflicting, true);
  assert.equal(group('reading').supportedTaskBand, null);
  a.smartLearningCorrectObservation(counter.id, 'mistaken');
  assert.equal(group('reading').supportedTaskBand, 'B1');
  a.smartLearningCorrectObservation(next.id, 'seen');
  assert.equal(group('reading').total, 1);
  a.smartLearningCorrectObservation(counter.id, 'restore');
  assert.equal(group('reading').conflicting, true);
  assert.equal(report().overall, undefined);
  const stale = { ...first, items: [{ ...first.items[0], status: 'declined' }] };
  assert.equal(a.smartLearningCefrResults([stale]).groups[0].total, 0);
});

test('the same original can support CEFR task performance while fresh subquestions stay one language sample', () => {
  const { a, group, original, report } = setup();
  const item = a.smartLearningPassages('reading')[0];
  const use = { cefr: [target('reading', ['q1'])] };
  const first = original(item, [1], [], use);
  assert.equal(first.cefr[0].basis, 'key');
  original(item, [2], [2], { cefr: [target('reading', ['q2'])] });
  assert.equal(report().framework, 'cefr');
  assert.equal(group('reading').total, 1);
  assert.equal(group('reading').levels[0].secure, 1);
  const grammar = a.smartLearningPassages('grammar')[0];
  assert.equal(original(grammar, [1], [], { cefr: [target('writing', ['q1'])] }).cefr, undefined);
});

test('goals outside English have neither a Shanghai paper estimate nor a CEFR task band', () => {
  const { report, record } = setup({ goal: '能独立主持一次中文产品复盘' });
  const row = record({ cefr: [target('writing')] }, 'Please review the short proposal.');
  assert.equal(report(), undefined);
  assert.equal(row.cefr, undefined);
  assert.equal(row.paper, undefined);
});
