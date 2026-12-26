'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTutorHarness } = require('./learning-harness');
const { learningFunctions } = require('../server/services/learning-functions');

const goal = '上海高考英语达到 140/150 分';
function make(initialGoal = goal) {
  const { context: app, values } = makeTutorHarness();
  if (initialGoal) values.set('smartLearningProfile', { goal: initialGoal });
  return { app, values };
}
const fn = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const teach = args => ({ toolCalls: [fn('final', 'teach', { reply: '下一步。', ...args })] });
const plain = value => JSON.parse(JSON.stringify(value));

test('one submission is discoverable across axes, direct and indirect observations never multiply its material count', () => {
  const { app, values } = make();
  const at = new Date().toISOString();
  const profile = app.smartLearningCurrentProfile();
  app.smartLearningSaveMission({ id: 'm', goal, kind: 'survey', phase: 'active', startedAt: '2025-01-01' });
  const exam = { track: 'exam', dimension: '阅读理解', kind: 'direct', verdict: 'secure', fieldIds: ['answer'] };
  const language = { track: 'language', dimension: '定位依据', kind: 'direct', verdict: 'secure', fieldIds: ['quote'] };
  const comparison = { track: 'learning', dimension: '同题重试', kind: 'indirect', verdict: 'secure',
    priorId: 'prior', observed: '上次错过时间信息。' };
  const first = { id: 'prior', goalKey: goal, at, evidenceKey: 'one', track: 'exam', attemptKind: 'independent',
    observations: [exam, { ...language, kind: 'indirect' }, language] };
  const second = { ...first, id: 'later', attemptKind: 'repeat', repeated: true, observations: [exam, comparison],
    comparison: { kind: 'retry', priorId: 'prior', days: 3 } };
  values.set('smartLearningEvidenceLog', [first, second]);
  const search = track => app.smartLearningSearchHistory({ track, kind: 'attempt' }, profile, {});
  assert.equal(search('exam').total, 2);
  assert.equal(search('language').records[0].id, 'prior');
  assert.equal(search('learning').records[0].id, 'later');
  assert.equal(app.smartLearningReadRecord({ kind: 'attempt', id: 'prior' }, profile, {}).observations.length, 2);
  const summary = app.smartLearningMissionContext(profile);
  assert.equal(summary.independentMaterials, 1);
  assert.equal(summary.coverage.find(row => row.axis.startsWith('language')).indirect, 0);
  assert.equal(summary.coverage.find(row => row.axis.startsWith('exam')).independentMaterials, 1);
  assert.equal(app.smartLearningAnalysisData('observations', profile).length, 4);
  const stats = args => app.smartLearningStatistics(profile, { groupBy: [], ...args }).result;
  const byLanguage = stats({ track: 'language', dimension: '定位' });
  assert.equal(byLanguage.query.unit, 'observations');
  assert.deepEqual(plain(byLanguage.groups[0].direct), { secure: 1, partial: 0, needs_work: 0, uncertain: 0 });
  assert.equal(byLanguage.groups[0].indirect.secure, 0);
  assert.equal(byLanguage.groups[0].objective, undefined);
  assert.equal(stats({ track: 'learning' }).groups[0].indirect.secure, 1);
  assert.equal(stats({ track: 'learning' }).independentMaterials, 0);
  const across = stats({ groupBy: ['track', 'dimension'] });
  assert.deepEqual([across.selected, across.groups.length, across.materials, across.independentMaterials], [2, 3, 1, 1]);
  const detail = stats({ groupBy: ['track', 'dimension', 'evidenceKind', 'attempt'] });
  assert.deepEqual([detail.selected, detail.groups.length, detail.materials, detail.independentMaterials], [2, 4, 1, 1]);
  app.smartLearningCorrectObservation('prior', 'mistaken');
  assert.equal(search('learning').total, 0);
  assert.equal(search('language').total, 0);
  assert.equal(app.smartLearningAnalysisData('observations', profile).length, 1);
  assert.equal(app.smartLearningAnalysisData('joined', profile)[0].observations.length, 1);
  assert.equal(stats(byLanguage.query).selected, 0);
  assert.equal(stats({ track: 'learning' }).selected, 0);
  assert.equal(app.smartLearningMissionContext(profile).independentMaterials, 0);
  assert.doesNotMatch(JSON.stringify(app.smartLearningReadRecord({ kind: 'attempt', id: 'later' }, profile, {})), /时间信息|同题重试/);
  app.smartLearningCorrectObservation('prior', 'restore');
  assert.equal(search('learning').total, 1);
  assert.equal(stats(byLanguage.query).selected, 1);
  assert.equal(stats({ track: 'learning' }).selected, 1);
});

test('native evidence statistics count first directly graded materials once and preserve every requested group for audit', async () => {
  const { app, values } = make();
  const profile = app.smartLearningCurrentProfile(), agent = app.smartLearningAgentState();
  const at = '2026-01-08T13:00:00.000Z';
  const rows = Array.from({ length: 25 }, (_, i) => ({ goalKey: goal, id: 'a' + i, evidenceKey: 'm' + i, at,
    attemptKind: i === 1 ? 'assisted' : 'independent', timeSpentMs: 20000, track: 'exam',
    observations: [
      { track: 'language', kind: 'indirect', dimension: '词义', verdict: 'partial' },
      { track: 'language', kind: 'direct', dimension: '定位' + i, verdict: i === 2 ? 'uncertain' : 'secure' }
    ] }));
  values.set('smartLearningEvidenceLog', [...rows, rows[0]]);
  const tool = learningFunctions([], {}, {}).tools.find(t => t.function.name === 'summarize_learning').function;
  assert.ok(tool.parameters.properties.track.enum.includes('learning'));
  assert.ok(tool.parameters.properties.groupBy.items.enum.includes('evidenceKind'));
  const run = args => app.smartLearningAgentTool('summarize_learning', args, profile, {}, { agent });
  const first = await run({ unit: 'observations', groupBy: ['dimension'], limit: 24 });
  assert.deepEqual([first.total, first.nextOffset, first.result.selected, first.result.independentMaterials], [26, 24, 25, 23]);
  assert.equal(agent.statistics[0].groups.length, 24);
  assert.equal((await run({ ...first.result.query, offset: first.nextOffset })).result.groups.length, 2);
  const single = (await run({ unit: 'observations', groupBy: [] })).result.groups[0];
  assert.deepEqual([single.activities, single.materials, single.independentMaterials, single.timedActivities,
    single.meanActivitySeconds, single.direct.secure, single.direct.uncertain, single.indirect.partial], [25, 25, 23, 25, 20, 24, 1, 25]);
  assert.equal((await run({ evidenceKind: 'indirect' })).result.independentMaterials, 0);
  assert.ok((await run({ groupBy: ['type', 'type'] })).error);
  assert.ok((await run({ groupBy: ['bad'] })).error);
  assert.ok((await run({ unit: 'observations', questionAttempt: 'independent' })).error);
  assert.ok((await run({ unit: 'items', groupBy: ['dimension'] })).error);
  assert.ok((await run({ evidenceKind: 'random' })).error);
  const host = { values: [], append(element) { this.values.push(element); } };
  app.smartLearningRenderStatistics = (snapshot, node) => node.append(snapshot.groups.length);
  const row = { id: 'message', goalKey: goal, statistics: agent.statistics.at(-1) };
  app.smartLearningHoldCalculations(row, agent);
  app.smartLearningRenderCalculations(row, host);
  assert.deepEqual(host.values, [24, 2, 1, 1]);
});

test('a one-turn refusal encourages low-input automatic follow-ups without overriding deliberate writing or carrying permission to submit', async () => {
  const typed = { title: '填词', type: 'practice', prompt: '填两个单词。', fields: [
    { id: 'a', kind: 'text', label: '第一空' }, { id: 'b', kind: 'text', label: '第二空' }
  ] };
  const pick = { title: '点选', type: 'practice', prompt: '选出合适的代词。', fields: [
    { id: 'c', kind: 'single', label: '代词', options: ['he', 'stop'] }, { id: 'd', kind: 'long', optional: true, label: '解释' }
  ] };
  for (const [lowInput, automatic, count] of [[true, true, 2], [true, false, 1], [false, true, 1]]) {
    const { app } = make();
    const profile = app.smartLearningCurrentProfile();
    if (lowInput) app.smartLearningSessionInput('现在不方便打字，请尽量少打字。');
    const context = app.smartLearningTutorContext(profile, automatic ? '继续' : '我想练笔头填空', { automatic });
    assert.equal(!!context.inputRequest, lowInput);
    assert.equal(context.inputRequest?.submit, undefined);
    const calls = [];
    app.callAPI = async (_, opts) => {
      calls.push(opts.learningContext.correction);
      return teach({ activity: calls.length === 1 ? typed : pick });
    };
    const response = await app.smartLearningRequestTeaching(profile, context.currentMessage, context, { automatic }, () => true);
    assert.equal(calls.length, count);
    if (count > 1) assert.match(calls[1], /少打字/);
    assert.equal(app.smartLearningRequiredEntries(response.activity), count > 1 ? 0 : 2);
  }
  const { app } = make();
  const selected = { activity: { source: 'bank_set', questionNumbers: [1, 2, 3] } };
  assert.ok(app.smartLearningOriginalCountIssue('请给我1道阅读原题。', selected, false));
  assert.equal(app.smartLearningOriginalCountIssue('给我一篇阅读的全部原题。', selected, false), '');
  assert.equal(app.smartLearningOriginalCountIssue('给我11道原题。', selected, false), '');
});

test('the first goal keeps the current visit constraints and elapsed time, switching goals ends them', async () => {
  const { app, values } = make('');
  app.callAPI = async () => teach({ profileUpdate: { goal } });
  await app.smartLearningSendMessage('我要学英语，今天只有5分钟，只用文字，尽量少打字。');
  const context = app.smartLearningTutorContext(app.smartLearningCurrentProfile(), '接着学');
  assert.equal(context.profile.goal, goal);
  assert.equal(context.availableMinutes, 5);
  assert.deepEqual(plain(context.sessionConditions), { textOnly: true, cannotSpeak: true, lowInput: true });
  assert.equal(context.availableTools.audio, false);
  assert.equal(values.has('smartLearningTime'), false);
  app.smartLearningUpdateProfile({ goal: '法语' });
  assert.equal(app.smartLearningRemainingMinutes(), 15);
  assert.deepEqual(plain(app.smartLearningSessionConditions()), { textOnly: false, cannotSpeak: false });

  const { app: timed } = make('');
  timed.smartLearningTrackSession({ status: 'active' }, Date.now() - 125000);
  timed.smartLearningUpdateProfile({ goal });
  assert.equal(timed.smartLearningRemainingMinutes(), 13);
});

test('a mixed native batch reports rejected and successful writes to the model before final delivery', async () => {
  const { app } = make();
  const seen = [];
  app.callAPI = async (_, options) => {
    const protocol = learningFunctions(options.learningToolRounds, options.learningContext, {});
    seen.push(protocol);
    if (seen.length === 1) return { toolCalls: [
      fn('interest', 'remember_learning', { category: 'interest', note: '喜欢科幻', sourceIds: ['current'] }),
      fn('today', 'remember_learning', { category: 'preference', note: '只用文字', sourceIds: ['current'] }),
      fn('gap', 'report_tool_gap', { capability: '缺少说明' }),
      fn('final', 'teach', { reply: '以后一直只用文字。' })
    ] };
    return teach({ reply: '今天用文字，记住了你喜欢科幻。', profileUpdate: { constraints: '只用文字', interests: '科幻' } });
  };
  await app.smartLearningSendMessage('我平时喜欢科幻，但今天只用文字。');
  assert.equal(seen.length, 2);
  const results = seen[1].messages.filter(row => row.role === 'tool');
  assert.deepEqual(results.map(row => row.tool_call_id), ['interest', 'today', 'gap', 'final']);
  const [accepted, denied, invalid, deferred] = results.map(row => JSON.parse(row.content));
  assert.ok(accepted.staged && denied.error && invalid.error && deferred.deferred);
  assert.deepEqual(Array.from(app.smartLearningTutorRows(goal), row => row.text),
    ['我平时喜欢科幻，但今天只用文字。', '今天用文字，记住了你喜欢科幻。']);
  assert.deepEqual(Array.from(app.smartLearningBook(goal).notes, row => row.note), ['喜欢科幻']);
  assert.equal(app.smartLearningBook(goal).gaps.length, 0);
  app.smartLearningEndSession();
  const profile = app.smartLearningCurrentProfile();
  assert.equal(profile.interests, '科幻');
  assert.equal(profile.constraints, '');
  assert.equal(app.smartLearningVoiceAvailability(profile).audio, true);
  assert.equal(app.smartLearningLastingPreference('Today I have no mic, but I usually prefer stories.', 'no mic'), false);
  assert.equal(app.smartLearningLastingPreference('Today I have no mic, but I usually prefer stories.', 'stories'), true);
  assert.equal(app.smartLearningLastingPreference('我今天不方便听，以后喜欢看例子。', '只用文字'), false);
});

test('replanning preserves active, paused and review work and avoids milestone ID collisions', () => {
  const { app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const generate = (title, count) => app.smartLearningParseModelPlan(JSON.stringify({
    milestones: [{ id: 'm1', title, evidence: '独立完成' }],
    tasks: Array.from({ length: count }, (_, index) => ({
      title: title + index, minutes: 2, milestoneId: 'm1', activity: { prompt: '请造句。' }
    }))
  }), count, 15);
  const original = app.smartLearningApplyPlan(profile, generate('原任务', 5));
  const [paused, current, review, old, done] = original.tasks;
  app.smartLearningStartTask(paused.id);
  app.smartLearningGetActiveActivity().draft = 'Draft in progress';
  app.smartLearningPauseActivity(true);
  app.smartLearningStartTask(current.id);
  review.status = 'review';
  done.status = 'done';
  const next = app.smartLearningApplyPlan(profile, generate('新任务', 1));
  const pending = next.tasks.map(item => item.id);
  for (const task of [paused, current, review, done]) assert.ok(pending.includes(task.id));
  assert.ok(!pending.includes(old.id));
  assert.equal(next.activeTaskId, current.id);
  const fresh = next.tasks.at(-1);
  assert.notEqual(fresh.milestoneId, current.milestoneId);
  assert.equal(next.milestones.find(row => row.id === current.milestoneId).title, '原任务');
  assert.equal(next.milestones.find(row => row.id === fresh.milestoneId).title, '新任务');
  app.smartLearningRecordTask(current.id, 'done');
  assert.equal(values.get('smartLearningHistory').at(-1).title, current.title);
  app.smartLearningStartTask(paused.id);
  assert.equal(app.smartLearningGetActiveActivity().draft, 'Draft in progress');
  assert.equal(app.smartLearningGetPlan().activeTaskId, paused.id);
});

test('survey intent survives automatic and ordinary turns, only an explicit switch starts a fresh project', async () => {
  const { app, values } = make();
  const send = async (text, mission, options) => {
    app.callAPI = async () => teach({ mission });
    await app.smartLearningSendMessage(text, options);
    return app.smartLearningMission();
  };
  const first = await send('先全面了解我的英语水平。', { kind: 'survey', phase: 'active',
    objective: '全面了解英语能力', open: ['词汇', '阅读'] });
  const next = await send('继续', { kind: 'study', phase: 'active', objective: '只练翻译', open: ['翻译'] }, { automatic: true });
  assert.equal(next.kind, 'survey');
  assert.equal(next.objective, first.objective);
  assert.deepEqual(plain(next.open), ['词汇', '阅读']);
  for (const text of ['开始当前任务。', '调整当前任务的时间。', '换个方式完成任务。', '不要切换任务。']) {
    assert.equal(app.smartLearningMissionChange(text), false, text);
  }
  const continuing = await send('先别改变当前任务，继续。', { kind: 'survey', objective: '只看词汇', next: '再查一份阅读' });
  assert.equal(continuing.objective, first.objective);
  assert.equal(continuing.next, '再查一份阅读');
  const old = { id: 'past', goalKey: goal, at: '2025-01-01' };
  values.set('smartLearningEvidenceLog', [old]);
  const switched = await send('改变一下当前任务，改为写演讲稿。', { kind: 'project', phase: 'active', objective: '写一篇演讲稿' });
  assert.notEqual(switched.id, first.id);
  assert.equal(switched.kind, 'project');
  assert.equal(switched.request, '改变一下当前任务，改为写演讲稿。');
  assert.equal(switched.objective, '写一篇演讲稿');
  assert.equal(switched.open, undefined);
  assert.deepEqual(plain(switched.evidenceIds), []);
  assert.equal(switched.history.length, 1);
  assert.equal(switched.history[0].id, first.id);
  assert.equal(switched.history[0].request, first.request);
  assert.equal(app.smartLearningMissionContext({ goal }).history, undefined);
  const reset = await send('重新开始全面了解我的英语水平。', { kind: 'survey', objective: '重新摸底' });
  assert.equal(reset.kind, 'survey');
  assert.equal(reset.history.length, 2);
  assert.ok(reset.history.every(item => !item.history));
});

test('a filtered decision cannot complete a mission, and excluding a source also invalidates the archived result', () => {
  const { app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const commit = (currentMessage, mission) => app.smartLearningMissionCommit(profile, { mission }, { currentMessage, profile }, {});
  values.set('smartLearningEvidenceLog', [{ id: 'old', goalKey: goal, at: '2025-01-01' }]);
  commit('了解我的情况。', { kind: 'survey', objective: '了解整体情况', phase: 'complete', known: '整体为 C1。', decision: '高考总分 145 分。' });
  assert.equal(app.smartLearningMission().phase, 'active');
  assert.equal(app.smartLearningMission().known, undefined);
  commit('继续。', { kind: 'survey', phase: 'complete', decision: '阅读有独立例证。', evidenceIds: ['old'] });
  assert.equal(app.smartLearningMission().phase, 'complete');
  commit('开始新项目。', { kind: 'project', phase: 'active', objective: '写一份计划' });
  assert.equal(app.smartLearningMission().history[0].decision, '阅读有独立例证。');
  app.smartLearningInvalidateMission({ id: 'old', excluded: '误判' });
  assert.equal(app.smartLearningMission().history[0].decision, undefined);
  assert.equal(app.smartLearningMission().objective, '写一份计划');
});

test('the active task, recent work and both native record reads carry only submitted field answers and feedback', () => {
  const { app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const activity = app.smartLearningNormalizeActivity({
    title: '阅读', prompt: '选出结论并说明原因。', answer: 'SECRET_REFERENCE',
    fields: [{ id: 'choice', kind: 'single', label: '结论', options: ['甲', '乙'] },
      { id: 'why', kind: 'text', label: '原因' }]
  });
  Object.assign(activity, { responses: { choice: 0, why: 'SECRET_DRAFT' }, participation: { why: 'declined' },
    draft: 'SECRET_DRAFT', attempts: [{ answer: 'SECRET_DRAFT' }] });
  activity.fields[0].correct = 'SECRET_KEY';
  const current = app.smartLearningCurrentTaskContext(activity);
  assert.equal(current.feedback, null);
  assert.doesNotMatch(JSON.stringify(current), /SECRET/);
  activity.status = 'feedback';
  activity.recordId = 'submission';
  activity.feedback = { summary: '结论正确。', fieldFeedback: [
    { id: 'choice', verdict: 'secure', comment: '与原文相符。' },
    { id: 'why', verdict: 'needs_work', comment: 'SECRET_COMMENT' }
  ] };
  values.set('smartLearningActiveActivity', activity);
  values.set('smartLearningEvidenceLog', [{ id: 'submission', goalKey: goal, activityTitle: '阅读', verdict: 'secure' }]);
  app.smartLearningSaveWork(activity);
  const context = app.smartLearningTutorContext(profile, '为什么选这个？');
  const work = app.smartLearningReadRecord({ kind: 'work', id: 'submission' }, profile, context);
  const attempt = app.smartLearningReadRecord({ kind: 'attempt', id: 'submission' }, profile, context);
  const search = app.smartLearningSearchHistory({ kind: 'work' }, profile, context);
  for (const row of [context.activeActivity.feedback, context.recentWork[0], work, attempt]) {
    assert.deepEqual(plain(row.fieldFeedback), [{ id: 'choice', verdict: 'secure', comment: '与原文相符。' }]);
    assert.deepEqual(plain(row.fieldAnswers), [{ id: 'choice', kind: 'single', label: '结论', answer: '甲' }]);
  }
  assert.doesNotMatch(JSON.stringify([context.activeActivity, context.recentWork, work, attempt, search]), /SECRET/);
});

test('a hidden recall source stays out of the tutor context and record lookup until feedback', () => {
  const { app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const source = app.smartLearningTutorMessage('tutor', 'SECRET_RECALL');
  values.set('smartLearningRecallCards', [{ id: 'card', goal, sourceMessageId: source.id, cue: '回想关键点', answer: 'SECRET_RECALL' }]);
  values.set('smartLearningNotebook', [{ goal, summary: { id: 'summary', note: 'SECRET_RECALL', sourceIds: [source.id] } }]);
  app.smartLearningStartRecall('card');
  const context = app.smartLearningTutorContext(profile, '给我提示');
  assert.doesNotMatch(JSON.stringify(context), /SECRET_RECALL/);
  assert.ok(app.smartLearningReadRecord({ kind: 'message', id: source.id }, profile, context).error);
  values.set('smartLearningEvidenceLog', [{ id: 'older', goalKey: goal, cardId: 'card', example: { target: 'SECRET_RECALL' } }]);
  assert.ok(app.smartLearningReadRecord({ kind: 'attempt', id: 'older' }, profile, context).error);
  app.smartLearningGetActiveActivity().status = 'feedback';
  assert.equal(app.smartLearningReadRecord({ kind: 'message', id: source.id }, profile, context).text, 'SECRET_RECALL');
  assert.equal(app.smartLearningReadRecord({ kind: 'attempt', id: 'older' }, profile, context).example.target, 'SECRET_RECALL');
  assert.equal(app.smartLearningTutorContext(profile, '查看反馈').notebook.summary, 'SECRET_RECALL');
});
