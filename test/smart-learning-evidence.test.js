'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const { makeTutorHarness } = require('./learning-harness');

const goal = '英语综合能力达到 CEFR C1';
const profile = { goal, domain: '英语' };
const plain = value => JSON.parse(JSON.stringify(value));
function setup() {
  const { context: app, values } = makeTutorHarness();
  values.set('smartLearningProfile', profile);
  const task = (id, props = {}) => ({ id, goalKey: goal, type: 'reading', title: '阅读练习', track: 'language',
    prompt: 'Explain the statement ' + id, source: 'tutor', ...props });
  const grade = (activity, verdict = 'secure', parts = {}) => app.smartLearningRecordEvidence(activity, {
    verdict, summary: '反馈', abilityEvidence: [{ dimension: '阅读理解', observed: '解释了作者的依据。', verdict }], ...parts
  }, 'This is a response.');
  const find = (name, track) => app.smartLearningBaselineFor(profile)?.dimensions.find(item => item.name === name && item.track === track);
  return { app, values, task, grade, find };
}

const original = 'Researchers changed the temperature. Only the warmer samples grew. The other samples did not change.';
function combination() {
  const api = setup();
  const activity = api.app.smartLearningNormalizeActivity({ type: 'diagnosis', prompt: '选出结论并划出证据。', diagnosticDimensions: ['阅读理解'],
    fields: [{ kind: 'single', id: 'choice', label: 'What changed?', options: ['Heat', 'Light'] },
      { kind: 'highlight', id: 'span', label: 'Find the evidence.', passage: original },
      { kind: 'long', id: 'writing', label: 'Explain other choices', optional: true }]
  }, { source: 'tutor', profile, goalKey: goal });
  activity.responses = { choice: 0, span: [4, 8], writing: '' };
  activity.participation = { writing: 'declined' };
  activity.fieldBehavior = { choice: { changes: 1 } };
  const parts = {
    fieldFeedback: [{ id: 'choice', verdict: 'secure', comment: '选对了。' }, { id: 'span', verdict: 'secure', comment: '依据匹配。' }],
    abilityEvidence: [
      { track: 'exam', dimension: '阅读理解', observed: '选择恰当。', fieldIds: ['choice'], verdict: 'secure' },
      { track: 'language', dimension: '信息定位', observed: '定位了实验结果。', fieldIds: ['span'], verdict: 'secure' },
      { track: 'language', dimension: '书面表达', observed: '没有解释。', fieldIds: ['writing'], verdict: 'needs_work' },
      { track: 'language', dimension: '划分实验条件', observed: '能选出条件。', fieldIds: ['span'], verdict: 'secure' },
      { track: 'learning', dimension: '方法迁移', observed: '只做了一次。', verdict: 'secure' }
    ]
  };
  return { ...api, activity, parts };
}

test('choice and checked highlighting support several dimensions without credit for omitted writing', () => {
  const { app, grade, find, activity, parts } = combination();
  const log = grade(activity, 'secure', parts);
  assert.equal(log.incomplete, false);
  assert.equal(log.attemptKind, 'independent');
  assert.equal(log.behavior.answered, 2);
  assert.equal(log.behavior.states.declined, 1);
  assert.equal(log.behavior.changes, 1);
  assert.equal(log.items[2].verdict, null);
  assert.equal(log.items[2].answered, false);
  assert.equal(find('书面表达', 'language'), undefined);
  assert.equal(find('阅读理解', 'exam').sampleCount, 1);
  assert.equal(find('信息定位', 'language').sampleCount, 1);
  assert.equal(find('划分实验条件', 'language').sampleCount, 1);
  assert.equal(find('方法迁移', 'learning'), undefined);
  assert.equal(app.smartLearningObservationSummary(profile).independentMaterials, 1);
  assert.equal(app.smartLearningLog().length, 1);
  assert.ok(!JSON.stringify(log).includes(original));
  const review = app.smartLearningReviews(profile);
  assert.ok(review.language.observedDimensions.includes('信息定位'));
  assert.ok(review.language.indirectDimensions.includes('阅读理解'));
  assert.ok(review.language.missingDimensions.includes('阅读理解'));
  assert.ok(review.exam.observedDimensions.includes('阅读理解'));
  app.smartLearningCorrectObservation(log.id, 'mistaken');
  assert.equal(app.smartLearningBaselineSummary(profile).dimensions.length, 0);
  assert.equal(app.smartLearningObservationSummary(profile).total, 0);
  app.smartLearningCorrectObservation(log.id, 'restore');
  assert.equal(app.smartLearningObservationSummary(profile).independentMaterials, 1);
});

test('the marked item constrains the verdict even if another field is wrong, guesses remain separate', () => {
  const { app, grade, find, activity, parts } = combination();
  activity.participation = { span: 'uncertain', writing: 'inconvenient' };
  activity.fields[2].optional = false;
  parts.fieldFeedback[0].verdict = 'needs_work';
  parts.abilityEvidence[1].verdict = 'needs_work';
  const record = grade(activity, 'partial', parts);
  assert.ok(record.incomplete);
  assert.equal(record.items[1].status, 'uncertain');
  assert.equal(record.items[1].answered, true);
  assert.equal(record.items[2].verdict, null);
  assert.equal(find('信息定位', 'language').observations[0].verdict, 'secure');
  assert.equal(find('阅读理解', 'exam').observations[0].verdict, 'needs_work');
  const next = grade({ ...activity, id: 'again', selfReport: 'guess' }, 'secure', parts);
  assert.equal(next.attemptKind, 'assisted');
  assert.ok(next.repeated);
  assert.equal(app.smartLearningObservationSummary(profile).independentMaterials, 1);
});

test('a plain reading option is an indirect signal, never independent production or a general level', () => {
  const { app, task, grade, find } = setup();
  const activity = task('item', { source: 'bank', sourceId: 'sh-exam:reading:abc:q3', evidenceGroup: 'abc',
    track: 'exam', material: original, selectedIndex: 0, options: ['A', 'B'], diagnosticDimensions: ['阅读理解'] });
  const first = grade(activity);
  assert.equal(first.items[0].correct, true);
  assert.equal(first.items[0].questionNumber, 3);
  assert.equal(find('阅读理解', 'language').sampleCount, 0);
  assert.equal(find('阅读理解', 'exam').sampleCount, 1);
  const next = grade({ ...activity, id: 'item2', sourceId: 'sh-exam:reading:abc:q4' }, 'needs_work');
  assert.equal(next.items[0].repeated, false);
  assert.equal(next.repeated, true);
  assert.equal(find('阅读理解', 'exam').observations[0].verdict, 'secure');
  const copy = task('copy', { material: original.toUpperCase() });
  assert.equal(app.smartLearningSeenMaterial(copy, profile), true);
  assert.equal(grade(copy).attemptKind, 'repeat');
  const closed = { fields: [{ id: 'x', kind: 'single', options: ['yes', 'no'], label: 'Pick one.' }], responses: { x: 0 } };
  for (const dimension of ['主动用词', '发音', '口语', '英语写作', '词汇量', '听音辨词', '综合等级']) {
    const data = app.smartLearningFilterAbilityEvidence(closed, { verdict: 'secure',
      abilityEvidence: [{ track: 'language', dimension, observed: '无依据', fieldIds: ['x'] }] }, profile);
    assert.equal(data.abilityEvidence.length, 0, dimension);
  }
});

test('hinted exposure, subsequent repetition and true fresh attempts remain distinct', () => {
  const { app, task, grade, find } = setup();
  const first = grade(task('hinted', { hintsShown: 2, material: original }), 'needs_work');
  assert.equal(first.attemptKind, 'assisted');
  assert.equal(find('阅读理解', 'language').sampleCount, 0);
  assert.equal(grade(task('repeat', { material: original })).attemptKind, 'repeat');
  assert.equal(find('阅读理解', 'language').sampleCount, 0);
  assert.equal(grade(task('application', { type: 'transfer', planStage: 'checkpoint' })).transfer, false);
  assert.equal(find('阅读理解', 'language').sampleCount, 1);
  assert.deepEqual(plain(app.smartLearningObservationSummary(profile).attempts),
    { independent: 1, assisted: 1, repeat: 1, unobserved: 0 });
});

test('retention requires elapsed time and the same task, and cannot inflate language sample count', () => {
  const { app, task, grade, find } = setup();
  const first = task('before', { material: original });
  const prior = grade(first);
  prior.at = new Date(Date.now() - 3 * 86400000).toISOString();
  const second = grade({ ...first, id: 'later' }, 'partial');
  assert.equal(second.comparison.kind, 'retention');
  assert.equal(second.comparison.days, 3);
  assert.equal(second.comparison.priorId, prior.id);
  assert.equal(find('阅读理解', 'language').sampleCount, 1);
  assert.equal(find('延迟保持', 'learning').sampleCount, 1);
  assert.equal(grade({ ...first, id: 'other', prompt: 'Another unrelated question' }).comparison, undefined);
  app.smartLearningCorrectObservation(prior.id, 'mistaken');
  assert.equal(find('延迟保持', 'learning').sampleCount, 0);
  assert.equal(app.smartLearningObservationSummary(profile).comparisons.length, 0);
  app.smartLearningCorrectObservation(prior.id, 'restore');
  assert.equal(find('延迟保持', 'learning').sampleCount, 1);
  assert.equal(find('阅读理解', 'language').sampleCount, 1);
});

test('only a due, independent new exercise can prove transfer and update the linked milestone', () => {
  const { app, values, task, grade, find } = setup();
  const milestone = { id: 'm1', title: '定位依据', evidence: '能凭正文核对说法', status: 'todo' };
  values.set('smartLearningPlan', { goal, tasks: [{ id: 't1', milestoneId: 'm1' }], milestones: [milestone] });
  const prior = grade(task('start', { taskId: 't1', milestoneId: 'm1' }), 'secure', {
    revisit: { afterDays: 2, target: '定位依据', why: '检验对新材料的迁移' }
  });
  const revisit = values.get('smartLearningRevisits')[0];
  assert.equal(grade(task('early', { revisitId: prior.id })).transfer, false);
  revisit.dueAt = Date.now() - 10;
  const hinted = task('hint', { revisitId: prior.id, hintsShown: 1 });
  assert.equal(grade(hinted).transfer, false);
  assert.equal(grade({ ...hinted, hintsShown: 0 }).transfer, false);
  assert.equal(revisit.resultId, undefined);
  const record = grade(task('new', { revisitId: prior.id }));
  assert.equal(record.transfer, true);
  assert.equal(record.comparison.priorId, prior.id);
  assert.equal(record.milestoneId, 'm1');
  assert.equal(find('换情境应用', 'learning').sampleCount, 1);
  assert.equal(milestone.status, 'met');
  app.smartLearningCorrectObservation(prior.id, 'mistaken');
  assert.equal(record.transfer, false);
  assert.equal(find('换情境应用', 'learning').sampleCount, 0);
  assert.equal(milestone.status, 'todo');
  app.smartLearningCorrectObservation(prior.id, 'restore');
  assert.equal(record.transfer, true);
  assert.equal(milestone.status, 'met');
});

test('an earlier exposure cannot be counted twice, including after compacting the recent log', () => {
  const { app, task, grade } = setup();
  const first = task('first');
  grade(first);
  for (let i = 0; i < 245; i++) grade(task('other-' + i));
  const rows = app.smartLearningLog();
  assert.equal(rows.length, 240);
  assert.ok(rows[159].compact && !rows[160].compact);
  assert.equal(rows[0].observations[0].observed, undefined);
  assert.ok(app.smartLearningSeenMaterial(first, profile));
  assert.equal(grade({ ...first, id: 'repeat' }).attemptKind, 'repeat');
  assert.equal(app.smartLearningObservationSummary({ goal: '另一个目标' }).total, 0);
});

test('the observation panel shows rationale and counts, including indirect and omitted observations', () => {
  const { app, activity, parts, grade } = combination();
  grade(activity, 'secure', parts);
  const { document } = parseHTML('<body><aside></aside></body>');
  app.document = document;
  const host = document.querySelector('aside');
  app.smartLearningProgressSection(profile, 'language', app.smartLearningBaselineFor(profile), host);
  app.smartLearningRenderLearningEvidence(profile, host);
  assert.match(host.textContent, /信息定位/);
  assert.match(host.textContent, /间接线索/);
  assert.match(host.textContent, /学习能力/);
  assert.match(host.textContent, /学习行为/);
  assert.match(host.textContent, /不愿作答的项数1/);
  assert.match(host.textContent, /独立作答覆盖 1 份/);
});

test('word recognition remains an unfinished estimate until stratified coverage is adequate', () => {
  const { app } = setup();
  const task = app.smartLearningVocabularyPick(profile, 2);
  const responses = Object.fromEntries(task.fields.map(field => [field.id, 0]));
  const result = app.smartLearningGradeVocabulary(task, responses);
  task.responses = responses;
  app.smartLearningRecordEvidence(task, result, 'sample');
  assert.ok(app.smartLearningVocabularyReport(profile).remaining > 0);
  const review = app.smartLearningReviews(profile);
  assert.ok(!review.language.observedDimensions.includes('词汇量'));
  assert.ok(!review.language.observedDimensions.includes('词汇运用'));
  assert.ok(review.language.missingDimensions.includes('词汇量'));
  assert.match(review.language.reason, /分层样本/);
});

test('a refused translation never borrows the verdict of an answered choice or an abandoned draft', () => {
  const { app, task, find } = setup();
  const a = task('mixed', {
    fields: [{ id: 'choice', label: 'Select the main idea.', kind: 'single', options: ['One', 'Two'] },
      { id: 'translation', label: '翻译最后一句。', kind: 'text' }],
    responses: { choice: 0, translation: 'This draft was not submitted.' }, participation: { translation: 'declined' }
  });
  const result = app.smartLearningReviewParticipation(a, {
    verdict: 'secure', summary: '选择正确。', fieldFeedback: [{ id: 'choice', verdict: 'secure', comment: '选对了。' }],
    abilityEvidence: [
      { track: 'exam', dimension: '阅读理解', observed: '选出了主旨。', verdict: 'secure' },
      { track: 'exam', dimension: '翻译', observed: '没有翻译。', verdict: 'needs_work' },
      { track: 'language', dimension: '书面表达', observed: '写了一句话。', verdict: 'secure', fieldIds: ['choice'] }
    ]
  });
  const record = app.smartLearningRecordEvidence(a, result, 'One');
  assert.deepEqual(plain(record.observations.map(note => [note.dimension, note.fieldIds])), [['阅读理解', ['choice']]]);
  assert.equal(record.items[1].verdict, null);
  assert.equal(record.incomplete, true);
  assert.equal(find('翻译', 'exam'), undefined);
  assert.equal(find('书面表达', 'language'), undefined);
  assert.equal(find('阅读理解', 'exam').sampleCount, 1);
});

test('a refusal or blank is ungraded, including when the evaluator supplied a positive writing verdict', () => {
  const { app, task, find } = setup();
  const result = { verdict: 'secure', score: 96, summary: '表现很好。', abilityEvidence: [
    { dimension: '书面表达', observed: '能写出完整句子。' }
  ], revisit: { target: '书面表达', why: '换任务再写', afterDays: 1 } };
  for (const [id, answer] of ['我不想写了。', '不知道', 'I prefer not to answer.', '  '].entries()) {
    const record = app.smartLearningRecordEvidence(task('refusal-' + id, { type: 'writing', draft: 'old draft' }), result, answer);
    assert.equal(record.items[0].answered, false);
    assert.equal(record.items[0].verdict, null);
    assert.equal(record.attemptKind, 'unobserved');
    assert.equal(record.score, null);
    assert.equal(record.observations.length, 0);
  }
  assert.equal(app.smartLearningPendingRevisits(goal).length, 0);
  assert.equal(find('书面表达', 'language'), undefined);
  const legitimate = task('translate', { type: 'translation', source: 'bank_writing', prompt: '我不知道。',
    diagnosticDimensions: ['翻译'], answer: "I don't know.", draft: '' });
  const accepted = app.smartLearningRecordEvidence(legitimate, { verdict: 'secure', summary: '译文准确。',
    abilityEvidence: [{ dimension: '翻译', observed: '准确传达原意。' }] }, "I don't know.");
  assert.equal(accepted.attemptKind, 'independent');
  assert.equal(find('翻译', 'exam').sampleCount, 1);
});

test('one written greeting cannot support unrelated skills, CEFR levels or predicted exam totals', () => {
  const { app, task, find } = setup();
  const a = task('greeting', { title: '问候语', prompt: 'Say hello.', type: 'writing' });
  const record = app.smartLearningRecordEvidence(a, {
    verdict: 'secure', summary: '写出了问候语。整体英语水平达到 CEFR C2。', evidence: '高考预计 145/150。',
    abilityEvidence: ['书面表达', '阅读理解', '互动与协作', '中介与转述', '语言准确性', 'CEFR C2', '高考估分'].map(dimension =>
      ({ track: 'language', dimension, observed: '使用了简单的问候语。达到 C2 水平。', estimate: '高考预测 145 分', verdict: 'secure' }))
  }, 'Hello there.');
  assert.deepEqual(plain(record.dimensions), ['书面表达', '语言准确性']);
  assert.equal(find('书面表达', 'language').observed, '使用了简单的问候语。');
  assert.doesNotMatch(JSON.stringify(app.smartLearningBaselineFor(profile)) + JSON.stringify(record), /C2|145(?:[／/]|\s*分)|估分/);
  const short = app.smartLearningRecordEvidence({ ...a, id: 'short', prompt: 'Greet someone.' },
    { verdict: 'secure', summary: '问候。', abilityEvidence: [{ dimension: '书面表达', observed: '能组织完整文章。' }] }, 'hi');
  assert.equal(short.observations.length, 0);
});

test('filtering twice cannot recreate rejected structured evidence, or certify an unrelated original exam section', () => {
  const { app, task } = setup();
  const a = task('open', { type: 'translation', source: 'bank_writing', title: '翻译原题', prompt: '我在等。', draft: 'I am waiting.',
    diagnosticDimensions: ['翻译'] });
  const result = { verdict: 'secure', summary: '写出了句子。', skill: '翻译', evidence: '有文本。',
    abilityEvidence: [{ track: 'exam', dimension: '书面表达', observed: '写作达标。' }],
    revisit: { target: '书面表达', why: '换话题写作', afterDays: 2 } };
  const once = app.smartLearningFilterAbilityEvidence(a, result, profile);
  assert.equal(once.abilityEvidence.length, 0);
  assert.equal(once.revisit, undefined);
  const record = app.smartLearningRecordEvidence(a, once, a.draft);
  assert.equal(record.observations.length, 0);
  assert.equal(app.smartLearningPendingRevisits(goal).length, 0);
  assert.equal(app.smartLearningRevisitSpec({ target: '达到 CEFR C2', why: '已达标', afterDays: 2 }), null);
  const related = app.smartLearningFilterAbilityEvidence(a, { ...result, abilityEvidence: [
    { track: 'exam', dimension: '翻译', observed: '意思正确。' },
    { track: 'language', dimension: '语言准确性', observed: '时态准确。' }
  ] }, profile);
  assert.deepEqual(plain(related.abilityEvidence.map(x => x.dimension)), ['翻译', '语言准确性']);
});

test('only visible widget text can support writing, while a short answer can match a reference', () => {
  const { app, task } = setup();
  const widget = app.smartLearningWidgetSpec({ html:
    '<button name="route" value="A">Route A</button><button name="route" value="B">Route B</button>' +
    '<label data-if="route=B">Reason<textarea name="reason"></textarea></label>' });
  const grade = (widgetState, answer) => app.smartLearningFilterAbilityEvidence(
    task('widget', { type: 'writing', widget, widgetState, answer }), {
      verdict: 'secure', summary: '有理由。', abilityEvidence: [{ track: 'language', dimension: '书面表达', observed: '解释了选择。' }]
    }, profile);
  const hidden = grade({ answers: { route: 'A', reason: 'Ignored response.' } });
  assert.equal(hidden.abilityEvidence.length, 0);
  const declined = grade({ answers: { route: 'B', reason: '不知道。' } });
  assert.equal(declined.abilityEvidence.length, 0);
  assert.equal(declined.verdict, 'secure');
  assert.equal(grade({ manual: '不答了。' }).verdict, 'uncertain');
  assert.equal(grade({ answers: { route: 'B', reason: 'It is closer.' } }).abilityEvidence.length, 1);
  assert.equal(grade({ manual: 'Closer.' }, 'Closer.').abilityEvidence.length, 1);
});

test('independent observations survive bursts of assisted, indirect and newly named dimensions', () => {
  const { app, task, grade, find } = setup();
  const first = grade(task('first'));
  const second = grade(task('second'), 'needs_work');
  app.smartLearningCorrectObservation(first.id, 'mistaken');
  for (let i = 0; i < 10; i++) grade(task('hint-' + i, { hintsShown: 1 }));
  for (let i = 0; i < 10; i++) grade(task('indirect-' + i), 'secure', { abilityEvidence: [
    { track: 'language', dimension: '阅读理解', kind: 'indirect', observed: '仅作间接参考。' }
  ] });
  const dimension = find('阅读理解', 'language');
  assert.equal(dimension.sampleCount, 1);
  app.smartLearningCorrectObservation(first.id, 'restore');
  assert.deepEqual(plain(app.smartLearningValidObservations(dimension).map(row => row.recordId)), [first.id, second.id]);
  assert.ok(dimension.observations.length <= 11);
  assert.ok(app.smartLearningReviews(profile).language.conflictingDimensions.includes('阅读理解'));
  for (let i = 0; i < 40; i++) grade(task('extra-' + i, { hintsShown: 1 }), 'partial', {
    abilityEvidence: [{ dimension: '补充练习' + i, observed: '有提示。' }]
  });
  assert.ok(app.smartLearningBaselineFor(profile).dimensions.length <= 36);
  assert.equal(find('阅读理解', 'language').sampleCount, 2);
  app.smartLearningCorrectObservation(first.id, 'mistaken');
  assert.equal(find('阅读理解', 'language').sampleCount, 1);
  app.smartLearningCorrectObservation(first.id, 'restore');
  assert.equal(find('阅读理解', 'language').sampleCount, 2);
});

test('only a graded, direct observation of the same target closes a revisit and supports a milestone', () => {
  const { app, values, task, grade, find } = setup();
  const milestone = { id: 'm1', title: '定位依据', evidence: '能凭正文核对说法', status: 'todo' };
  values.set('smartLearningPlan', { goal, tasks: [{ id: 't1', milestoneId: 'm1' }], milestones: [milestone] });
  const first = grade(task('start', { taskId: 't1', milestoneId: 'm1' }), 'secure', {
    revisit: { afterDays: 2, target: '定位依据', why: '换材料确认' }
  });
  const due = values.get('smartLearningRevisits')[0];
  due.dueAt = Date.now() - 50;
  assert.equal(due.priorProof.dimension, '阅读理解');
  const context = { availableTools: { revisit: app.smartLearningRevisitMenu(profile) } };
  const greeting = task('greeting', { title: '问候语', type: 'writing', prompt: 'Greet a friend.', diagnosticDimensions: ['书面表达'] });
  assert.ok(app.smartLearningBindRevisit(greeting, first.id, context, profile));
  for (const [i, note] of [
    { dimension: '书面表达', observed: '写出了完整问候语。' },
    { dimension: '阅读理解', observed: '概括了全文主旨。' },
    { dimension: '阅读理解', observed: '定位了时间。' },
    { dimension: '阅读理解', observed: '看起来能定位依据。', kind: 'indirect' },
    { dimension: '阅读理解', observed: '定位依据尚待观察。', verdict: 'uncertain' }
  ].entries()) {
    const follow = grade(task('unrelated-' + i, { revisitId: first.id }), 'secure', { abilityEvidence: [note] });
    assert.equal(follow.transfer, false);
    assert.equal(follow.comparison, undefined);
    assert.equal(due.resultId, undefined);
    assert.equal(milestone.status, 'todo');
  }
  const partial = grade(task('same-target', { revisitId: first.id }), 'secure', {
    abilityEvidence: [{ dimension: '阅读理解', observed: '定位依据时遗漏限制词。', verdict: 'partial' }]
  });
  assert.equal(partial.transfer, true);
  assert.equal(partial.comparison.verdict, 'partial');
  assert.equal(due.result, 'partial');
  assert.equal(find('换情境应用', 'learning').observations[0].verdict, 'partial');
  assert.equal(milestone.status, 'todo');
  app.smartLearningCorrectObservation(partial.id, 'mistaken');
  const next = grade(task('actual-transfer', { revisitId: first.id }));
  assert.equal(next.transfer, true);
  assert.equal(milestone.status, 'met');
  assert.deepEqual(plain(milestone.evidenceIds), [first.id, next.id]);
});

test('a compact verified pair still supports correction and restore after queue eviction', () => {
  const { app, values, task, grade } = setup();
  const milestone = { id: 'm1', title: '定位依据', evidence: '凭正文核对说法', status: 'todo' };
  values.set('smartLearningPlan', { goal, tasks: [{ id: 't1', milestoneId: 'm1' }], milestones: [milestone] });
  const start = grade(task('start', { taskId: 't1', milestoneId: 'm1' }), 'secure', {
    revisit: { target: '定位依据', why: '替换原文', afterDays: 2 }
  });
  values.get('smartLearningRevisits')[0].dueAt = Date.now() - 1;
  const follow = grade(task('new', { revisitId: start.id }));
  assert.equal(milestone.status, 'met');
  values.set('smartLearningRevisits', []);
  const fillers = Array.from({ length: 80 }, (_, i) => ({ id: 'other-' + i, goalKey: 'other' }));
  for (const count of [79, 80]) {
    const rows = app.smartLearningEvidenceWindow([start, follow, ...fillers.slice(0, count)]);
    assert.equal(rows[0].compact, true);
    values.set('smartLearningEvidenceLog', rows);
    app.smartLearningCorrectObservation(start.id, 'mistaken');
    assert.equal(milestone.status, 'todo');
    app.smartLearningCorrectObservation(start.id, 'restore');
    assert.equal(milestone.status, 'met');
    assert.deepEqual(plain(milestone.evidenceIds), [start.id, follow.id]);
  }
});

test('revisit carries its original proof beyond the evidence window and accepts a verifiable older queue entry', () => {
  for (const archived of [false, true]) {
    const { values, task, grade } = setup();
    const prior = grade(task('start'), 'partial', {
      revisit: { afterDays: 2, target: '定位依据', why: '换证据' }
    });
    const source = values.get('smartLearningRevisits')[0];
    source.dueAt = Date.now() - 1;
    if (archived) values.set('smartLearningEvidenceLog', []);
    else delete source.priorProof;
    const result = grade(task('new', { revisitId: prior.id }));
    assert.equal(result.transfer, true);
    assert.equal(result.comparison.priorVerdict, 'partial');
    assert.equal(result.comparison.dimension, '阅读理解');
  }
});
