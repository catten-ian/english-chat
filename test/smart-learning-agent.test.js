'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { makeTutorHarness } = require('./learning-harness');
const { learningPayload, learningCapabilities } = require('../server/services/learning');
const goal = '上海高考英语达到 140/150 分';
const make = () => {
  const app = makeTutorHarness();
  app.values.set('smartLearningProfile', { goal });
  return app;
};
const json = value => JSON.parse(JSON.stringify(value));
const fn = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const output = (...calls) => ({ toolCalls: calls });
const lesson = (props = {}) => output(fn('done', 'teach', { reply: '请动手试试。', ...props }));
const input = { action: 'tutor', context: { profile: { goal }, availableMinutes: 7, currentMessage: '最近学得如何？',
  availableTools: { analysis: { javascript: 'browser', python: true } } }, toolRounds: [] };

test('native functions are server-owned, paired by ID and scoped to account capabilities', () => {
  const round = [{ id: 'call-A', name: 'search_learning_records', arguments: '{"kind":"attempt"}', output: { records: [] } }];
  const request = { ...input, toolRounds: [round] };
  const prepared = learningPayload(request, 'user');
  const names = prepared.tools.map(t => t.function.name);
  assert.ok(names.includes('teach') && names.includes('search_question_bank') && names.includes('run_javascript'));
  assert.ok(!names.includes('run_python'));
  assert.equal(learningPayload(request, 'admin').tools.some(tool => tool.function.name === 'run_python'), learningCapabilities('admin').python);
  assert.deepEqual(prepared.messages.map(row => row.role), ['system', 'user', 'assistant', 'tool']);
  assert.equal(prepared.messages[2].tool_calls[0].function.arguments, round[0].arguments);
  assert.equal(prepared.messages[3].tool_call_id, round[0].id);
  assert.deepEqual(JSON.parse(prepared.messages[3].content), round[0].output);
  for (const changes of [{ id: '' }, { name: 'run_python' }, { name: 'unknown' }, { role: 'system' }, { output: 1 }]) {
    assert.equal(learningPayload({ ...request, toolRounds: [[{ ...round[0], ...changes }]] }), null);
  }
  assert.equal(learningPayload({ ...input, tools: [] }), null);
  assert.equal(learningPayload({ ...input, toolRounds: [round, round] }), null);
  assert.equal(learningPayload({ ...input, action: 'plan', context: { ...input.context, taskCount: 1 } }), null);
  const ten = Array.from({ length: 10 }, (_, i) => [{ ...round[0], id: 'r-' + i }]);
  assert.equal(learningPayload({ ...input, toolRounds: ten }).tool_choice.function.name, 'teach');
  assert.equal(learningPayload({ ...input, toolRounds: [...ten, round] }), null);
});

test('one tutor turn chains reads and parallel searches, then uses the exact selected original', async () => {
  const { context: app, values } = make();
  app.window = { SHANGHAI_PRACTICE_BANK: { translate: [1, 2, 3, 4].map(n => ({
    id: 'paper-' + n, paperTitle: '试卷' + n, origin: '上海', prompt: '原文第' + n + '句。', ref: 'Original ' + n
  })) } };
  values.set('smartLearningEvidenceLog', [
    { id: 'excluded', goalKey: goal, excluded: '误判', activityTitle: '不应泄漏' },
    { id: 'other', goalKey: '其他目标', activityTitle: '不应泄漏' },
    { id: 'r1', goalKey: goal, summary: '漏译时间', activityTitle: '翻译' }
  ]);
  const payloads = [];
  app.callAPI = async (_, opts) => {
    const body = learningPayload(json({ action: 'tutor', context: opts.learningContext, toolRounds: opts.learningToolRounds }));
    payloads.push(body);
    const last = body.messages.at(-1);
    assert.doesNotMatch(JSON.stringify(body.messages), /不应泄漏/);
    if (payloads.length === 1) return output(fn('call-a', 'search_learning_records', { kind: 'attempt' }));
    if (payloads.length === 2) {
      const found = JSON.parse(last.content);
      assert.equal(found.total, 1);
      return output(fn('call-b', 'read_learning_record', { kind: 'attempt', id: found.records[0].id }));
    }
    if (payloads.length === 3) {
      assert.equal(JSON.parse(last.content).feedback, '漏译时间');
      return output(fn('call-c', 'compare_methods', {}), fn('call-d', 'search_question_bank', { dimension: '翻译', count: 3 }));
    }
    assert.equal(payloads.length, 4);
    const candidates = JSON.parse(last.content).candidates;
    assert.deepEqual(candidates.map(item => item.sourceId), ['paper-1', 'paper-2', 'paper-3']);
    return lesson({ use: { kind: 'preview', id: candidates[1].id } });
  };
  await app.smartLearningSendMessage('对比三道题再选第二题。');
  const task = app.smartLearningGetActiveActivity();
  assert.equal(task.sourceId, 'paper-2');
  assert.equal(task.answer, 'Original 2');
  assert.equal(app.smartLearningTutorRows(goal).at(-1).toolTrace.length, 4);
  assert.equal(app.smartLearningTutorRows(goal).length, 2);
  assert.equal(app.smartLearningLog(goal).length, 2);
  assert.equal(values.get('smartLearningEvidenceLog').length, 3);
});

test('cancellation and invalid replies discard staged memory, generated lessons and support requests', async () => {
  const { context: app } = make();
  let release;
  const turn = new Promise(resolve => { release = resolve; });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  app.callAPI = async (_, opts) => {
    if (!opts.learningToolRounds.length) return output(
      fn('a', 'remember_learning', { category: 'interest', note: '喜欢地球科学', sourceIds: ['current'] }),
      fn('b', 'report_tool_gap', { capability: '实物观察', purpose: '观察地球', alternative: '先画示意图' }));
    started(); return turn;
  };
  const waiting = app.smartLearningSendMessage('我一直喜欢地球科学。');
  await ready;
  app.smartLearningCancelRequests();
  release(lesson({ activity: { prompt: '试着画示意图。' } }));
  await waiting;
  assert.equal(app.smartLearningBook(goal).gaps.length, 0);
  assert.equal(app.smartLearningBook(goal).notes.length, 0);
  assert.equal(app.smartLearningGetActiveActivity(), null);
});

test('memory is grounded in learner statements, editable and optional, support has an independent fallback', async () => {
  const { context: app } = make();
  app.callAPI = async (_, opts) => !opts.learningToolRounds.length ? output(
    fn('a', 'remember_learning', { category: 'preference', note: '先实例后理论', sourceIds: ['current'] }),
    fn('b', 'remember_learning', { category: 'mistake', note: '总会犯错', sourceIds: ['current'] }),
    fn('c', 'report_tool_gap', { capability: '观察动作', purpose: '看手势', alternative: '先写说明' })) :
    lesson({ reply: '说说你希望先看到的例子。' });
  await app.smartLearningSendMessage('我长期偏好先看实例再学理论。');
  const book = app.smartLearningBook(goal);
  assert.equal(book.notes.length, 1);
  assert.equal(book.gaps.length, 1);
  const note = book.notes[0];
  const update = (op, value) => app.actions['smart-learning-book'].call({ dataset: { arg1: op, arg2: note.id }, parentElement: { querySelector: () => ({ value }) } });
  update('save', '先看两段实例');
  const current = () => app.smartLearningTutorContext(app.smartLearningCurrentProfile(), '要怎么看？').notebook;
  assert.equal(current().notes[0].note, '先看两段实例');
  assert.equal(current().notes[0].edited, true);
  update('toggle'); assert.equal(current().notes.length, 0);
  update('toggle'); update('mute'); assert.equal(current().disabled, true);
  update('mute'); update('remove'); assert.equal(current().notes.length, 0);
  assert.equal(app.smartLearningLog(goal).length, 0);
  assert.ok(app.smartLearningStageGap({ capability: '第三方工具', purpose: '计算', request: '提供密码', alternative: '估算' }, app.smartLearningAgentState()).error);
});

test('excluded feedback stays out of queries, summaries, work and analysis after 80 newer records', async () => {
  const { context: app, values } = make();
  const record = { id: 'ev', goalKey: goal, activityId: 'attempt1', summary: '排除内容', track: 'exam', verdict: 'partial' };
  values.set('smartLearningEvidenceLog', [record]);
  values.set('smartLearningWorks', [{ id: 'ev', goalKey: goal, activity: { prompt: '排除内容', draft: '排除内容' } }]);
  app.smartLearningTutorMessage('tutor', '排除内容', { recordId: 'ev' });
  for (let i = 0; i < 17; i++) app.smartLearningTutorMessage(i % 2 ? 'tutor' : 'user', '信息' + i);
  app.callAPI = async (_, opts) => {
    assert.ok(opts.learningContext.earlierConversation.length);
    return lesson({ sessionSummary: '排除内容的总结' });
  };
  await app.smartLearningSendMessage('继续');
  assert.equal(app.smartLearningBook(goal).summary.note, '排除内容的总结');
  app.smartLearningCorrectObservation('ev', 'mistaken');
  values.set('smartLearningEvidenceLog', Array.from({ length: 80 }, (_, i) => ({ id: 'b' + i, goalKey: '其他目标' })));
  const profile = app.smartLearningCurrentProfile(), ctx = app.smartLearningTutorContext(profile, '继续学习');
  assert.doesNotMatch(JSON.stringify(ctx), /排除内容/);
  assert.equal(app.smartLearningWorks(goal).length, 0);
  assert.ok(app.smartLearningReadRecord({ kind: 'work', id: 'ev' }, profile, ctx).error);
  assert.equal(app.smartLearningAnalysisData('records', profile, {}, {}).length, 0);
});

test('practice experiments isolate tracks, exclude repeats and count transfer separately', () => {
  const { context: app, values } = make();
  const sample = { goalKey: goal, track: 'language', experiment: { target: '说明理由', method: '先画图' }, verdict: 'secure' };
  const data = [{}, { evidenceKey: 'k0' }, { assisted: '提示' }, { excluded: '误判' },
    { transfer: true, comparison: { kind: 'transfer', priorId: 'e0' }, verdict: 'partial' }, { track: 'exam' }];
  values.set('smartLearningEvidenceLog', data.map((row, i) => ({ ...sample, id: 'e' + i, evidenceKey: 'k' + i, ...row })));
  const methods = app.smartLearningMethodReport(goal).methods;
  assert.equal(methods.length, 2);
  assert.deepEqual(json([methods[0].independent, methods[0].secure, methods[0].assisted, methods[0].transfer, methods[0].transferSecure]), [2, 1, 1, 1, 0]);
  assert.equal(app.smartLearningMethodReport(goal, { track: 'exam' }).methods[0].independent, 1);
});

test('listening function keeps the text hidden, performs local comparison and does not treat reading as listening', async () => {
  const { context: app, values } = make();
  let calls = 0;
  const original = 'The nearest library opens early.';
  app.callAPI = async (_, opts) => {
    calls++;
    return !opts.learningToolRounds.length ? output(fn('a', 'prepare_listening', { mode: 'dictation', text: original, maxPlays: 3, timeLimitSeconds: 60 })) :
      lesson({ use: { kind: 'preview', id: opts.learningToolRounds[0][0].output.id } });
  };
  await app.smartLearningSendMessage('听音默写', { requestedField: 'dictation' });
  const task = app.smartLearningGetActiveActivity();
  assert.equal(task.audio.maxPlays, 3);
  assert.equal(task.timeLimitSeconds, 60);
  assert.doesNotMatch(JSON.stringify(app.smartLearningCurrentTaskContext(task)), /nearest library/);
  task.responses.listening = 'The library opens early.';
  await app.smartLearningSubmitActivity();
  assert.equal(task.status, 'active');
  task.audioHeard = true;
  await app.smartLearningSubmitActivity();
  assert.equal(calls, 2);
  assert.equal(task.feedback.verdict, 'partial');
  assert.equal(app.smartLearningLog(goal)[0].example.issues[0].expected, 'nearest');
  app.smartLearningRetryActivity();
  assert.equal(task.audioPlays, undefined);
  app.actions['smart-learning-voice-text'].call({ dataset: { arg1: task.id } });
  const alternative = values.get('smartLearningActiveActivity');
  assert.equal(alternative.fields, undefined);
  assert.equal(alternative.audio, undefined);
  assert.ok(alternative.transcriptRevealed);
  assert.equal(app.smartLearningCanObserve('听力理解', alternative), false);
});

test('time budget pauses when hidden; a staged follow-up selects independent or coached performance', () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const task = app.smartLearningNormalizeActivity({ prompt: '概括这个现象', timeLimitSeconds: 40 });
  values.set('smartLearningActiveActivity', task);
  vm.runInContext("smartLearningStopwatch={el:{classList:{toggle(){}}},scope:smartLearningRequestScope(),id:smartLearningGetActiveActivity().id,elapsed:0,from:1000,limit:40}", app);
  app.document.hidden = true;
  app.smartLearningTimeTick(3400);
  app.document.hidden = false;
  app.smartLearningTimeTick(10000); app.smartLearningStoreTime(task, 11000);
  assert.equal(task.timeSpentMs, 3400);
  const problem = app.smartLearningPhaseSpec(task, [
    { when: 'any', activity: { prompt: '新材料' } }, { when: 'secure', activity: { prompt: '换个情境' } },
    { when: 'needs_help', activity: { prompt: '再画示意图' } }
  ], profile, app.smartLearningTutorContext(profile, '练习'));
  assert.equal(problem, '');
  task.status = 'feedback'; task.feedback = { verdict: 'secure' };
  assert.equal(app.smartLearningNextPhase(task).prompt, '换个情境');
  task.hintsShown = 1;
  assert.equal(app.smartLearningNextPhase(task).prompt, '再画示意图');
  task.excluded = '误判'; assert.equal(app.smartLearningNextPhase(task), null);
});

test('analysis scope, range and cancellation are enforced before and after an actual worker handoff', async () => {
  const { context: app, values } = make();
  const workers = [];
  app.URL = URL;
  app.document.baseURI = 'https://example.test/english-beta/';
  app.Worker = class {
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(data) { this.job = data; }
    terminate() { this.stopped = true; }
  };
  const profile = app.smartLearningCurrentProfile();
  values.set('smartLearningAnalysisPrefs', { server: true, python: true, localBudget: 'light' });
  assert.deepEqual(json(app.smartLearningAnalysisOptions()), { javascript: 'browser', python: false });
  values.set('smartLearningEvidenceLog', [
    { id: 'e1', goalKey: goal, score: 80, draft: '不要发送', owner: 'private' },
    { id: 'e2', goalKey: goal, score: 50, excluded: '误判' },
    { id: 'e3', goalKey: '别的目标', score: 70 },
    { id: 'e4', goalKey: goal, score: 60, summary: '不发送' }
  ]);
  const ctx = app.smartLearningTutorContext(profile, '分析分数');
  const agent = app.smartLearningAgentState();
  const calculate = (args, name = 'run_javascript') => app.smartLearningCalculate(name,
    { source: 'records', code: 'return data.length', ...args }, profile, ctx, { agent });
  assert.equal((await calculate({}, 'run_python')).error, 'analysis_unavailable');
  assert.equal((await calculate({ offset: -1 })).error, 'invalid_range');
  assert.equal((await calculate({ source: 'input', inputJson: ']' })).error, 'invalid_input');
  assert.equal(workers.length, 0);
  const pending = calculate({ offset: 1, limit: 1 });
  assert.equal(workers[0].url.pathname, '/english-beta/js/learning-analysis-worker.js');
  assert.equal(workers[0].job.data[0].id, 'e4');
  assert.doesNotMatch(JSON.stringify(workers[0].job), /private|发送/);
  workers[0].onmessage({ data: { result: 1 } });
  const answer = await pending;
  assert.equal(answer.host, 'browser');
  assert.equal(answer.total, 2);
  assert.equal(answer.rows, 1);
  assert.equal(workers[0].stopped, true);
  const cancelled = calculate({});
  app.smartLearningCancelRequests();
  assert.equal((await cancelled).error, 'cancelled');
  assert.equal(workers[1].stopped, true);
  assert.equal(vm.runInContext('smartLearningRequests.size', app), 0);
  agent.analysisRuns.browser = 4;
  assert.equal((await calculate({})).error, 'analysis_budget');
  vm.runInContext('smartLearningToolStatus={backendAnalysis:true,python:true}', app);
  assert.deepEqual(json(app.smartLearningAnalysisOptions()), { javascript: 'server', python: true });
  assert.equal((await calculate({})).error, 'analysis_unavailable');
  app.actions['smart-learning-analysis-options'].call({ dataset: { arg1: 'python' }, checked: false }, { type: 'change' });
  assert.equal(app.smartLearningAnalysisOptions().python, false);
});

test('timed listening excludes preparation and hidden intervals, persists a redraw and resets for retry', () => {
  const { context: app, values } = make();
  const task = app.smartLearningNormalizeActivity({ prompt: '写下原句', timeLimitSeconds: 60,
    audio: { role: 'stimulus', text: 'Listen to this sentence.' } });
  values.set('smartLearningActiveActivity', task);
  vm.runInContext("smartLearningStopwatch={el:{classList:{toggle(){}}},scope:smartLearningRequestScope(),id:smartLearningGetActiveActivity().id,elapsed:0,from:null,limit:60}", app);
  app.smartLearningTrackSession(task, 1000);
  assert.match(vm.runInContext('smartLearningStopwatch.el.textContent', app), /首次播放/);
  assert.equal(vm.runInContext('smartLearningPracticeClock', app), null);
  app.smartLearningTimedAudioStarted(task, 9000);
  app.smartLearningTimedAudioStarted(task, 12000);
  app.smartLearningTrackSession({ status: 'away' }, 14000);
  app.smartLearningTimeTick(20000);
  assert.equal(task.timeSpentMs, 5000);
  app.smartLearningTrackSession(task, 25000);
  app.smartLearningStoreTime(task, 27000);
  assert.equal(task.timeSpentMs, 7000);
  app.smartLearningStopTimer();
  task.status = 'feedback';
  app.smartLearningRetryActivity();
  assert.equal(task.timeSpentMs, undefined);
  assert.equal(task.audioStarted, undefined);
  assert.equal(app.smartLearningWaitingForAudio(task), true);
});

test('summary spans and recent history are disjoint, corrections survive new messages, removed text is not regenerated', () => {
  const { context: app } = make();
  const profile = app.smartLearningCurrentProfile(), agent = app.smartLearningAgentState();
  const write = i => app.smartLearningTutorMessage(i % 2 ? 'tutor' : 'user', '学习片段' + i);
  const context = () => app.smartLearningTutorContext(profile, '继续');
  const commit = ctx => app.smartLearningCommitNotebook(profile, { sessionSummary: '自动摘要' }, ctx, { agent }, { at: 'today' });
  for (let i = 0; i < 20; i++) write(i);
  const first = context();
  assert.equal(first.earlierConversation.length, 6);
  assert.equal(first.conversationHistory.length, 14);
  assert.ok(first.earlierConversation.every(row => !first.conversationHistory.some(msg => msg.id === row.id)));
  const oversize = { ...first, recentEvents: [], plan: { material: '字'.repeat(109000) } };
  commit(oversize);
  assert.equal(app.smartLearningBook(goal).summary, null);
  commit(first);
  const change = op => app.actions['smart-learning-book'].call({ dataset: { arg1: op, arg2: 'summary' },
    parentElement: { querySelector: () => ({ value: '以我修正的内容为准' }) } });
  change('save');
  for (let i = 20; i < 28; i++) write(i);
  commit(context());
  assert.equal(context().notebook.summary, '以我修正的内容为准');
  change('remove');
  const next = context();
  assert.equal(next.notebook.summary, undefined);
  assert.equal(next.earlierConversation.length, 8);
  assert.ok(next.earlierConversation.every(row => !first.earlierConversation.some(old => old.id === row.id)));
});

test('two versions of the same answer do not establish a habit and exclusion is tracked per source', () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const log = ['one', 'one', 'two'].map((key, idx) => ({
    id: 'id' + idx, goalKey: goal, evidenceKey: key, verdict: 'partial', skill: '时态'
  }));
  values.set('smartLearningEvidenceLog', log);
  const ctx = app.smartLearningTutorContext(profile, '目前有什么问题？');
  const options = { agent: app.smartLearningAgentState() };
  const stage = i => app.smartLearningStageObservation({ category: 'mistake', note: '过去时漏写词尾', sourceIds: ['id0', 'id' + i] }, profile, ctx, options);
  assert.ok(stage(1).error);
  assert.equal(stage(2).staged, true);
  app.smartLearningCommitNotebook(profile, {}, ctx, options, { at: '2026-12-24' });
  app.smartLearningInvalidateSources({ ...log[0], excluded: '误判' });
  app.smartLearningInvalidateSources({ ...log[2], excluded: '误判' });
  values.set('smartLearningEvidenceLog', []);
  app.smartLearningInvalidateSources(log[2]);
  assert.equal(app.smartLearningBook(goal).notes[0].invalidated, true);
  app.smartLearningInvalidateSources(log[0]);
  assert.equal(app.smartLearningBook(goal).notes[0].invalidated, false);
});

test('iframe choices and language production are distinguished, submitted answers reach feedback without executable content', async () => {
  const { context: app, values } = make();
  const html = '<button name="route" value="A">Route A</button><button name="route" value="B">Route B</button>' +
    '<label data-if="route=B">Reason<textarea name="reason"></textarea></label>';
  const raw = { type: 'practice', prompt: 'Which route would you choose?', track: 'language', widget: { html } };
  const task = app.smartLearningNormalizeActivity(raw);
  assert.equal(task.track, 'language');
  task.widgetState = { answers: { route: 'A', reason: 'hidden reason' } };
  assert.equal(app.smartLearningTrackFor(task), 'exam');
  assert.doesNotMatch(app.smartLearningWidgetAnswer(task), /hidden reason/);
  task.widgetState = { answers: { route: 'B', reason: 'It is closer.' } };
  assert.equal(app.smartLearningTrackFor(task), 'language');
  values.set('smartLearningActiveActivity', task);
  let received;
  app.callAPI = async (_, opts) => {
    received = opts.learningContext;
    return JSON.stringify({ summary: '说明了距离。', verdict: 'secure', skill: '书面表达', evidence: '给出具体原因' });
  };
  await app.smartLearningSubmitActivity();
  assert.match(received.learnerAnswer, /It is closer/);
  assert.match(received.activity.widget, /route/);
  assert.doesNotMatch(JSON.stringify(received), /<button|<textarea|hidden reason/);
  assert.equal(app.smartLearningLog(goal)[0].track, 'language');
  const leaked = app.smartLearningNormalizeActivity({ ...raw, audio: { role: 'stimulus', text: 'Which route would you choose?' } });
  assert.ok(app.smartLearningExamIssue(leaked));
  assert.equal(app.smartLearningCanObserve('听力理解', { speech: { kind: 'sentence' }, audio: leaked.audio, audioHeard: true }), false);
});

function simulationHarness() {
  const harness = make();
  const { context: app, values } = harness;
  app.Worker = class {};
  const { document } = require('linkedom').parseHTML('<html><body><article></article></body></html>');
  app.document = document;
  const card = document.querySelector('article');
  const code = 'const km = Number(data.answers.km); const budget = (data.state?.budget ?? 60) - km * 2;' +
    'return {text:"剩余 " + budget + " 分钟", state:{budget}, score: 10, submit:true}';
  const task = app.smartLearningNormalizeActivity({ prompt: 'Choose the distances for two legs of your trip.',
    widget: { html: '<label>Distance <input name="km" type="number"></label>' },
    simulation: { action: '试算行程', code } });
  task.widgetState = { answers: { km: '6', hidden: 'not a response' } };
  task.answer = 'not sent to program';
  values.set('smartLearningActiveActivity', task);
  app.smartLearningRenderSimulation(task, card);
  const simulate = () => app.actions['smart-learning-simulate'].call(card.querySelector('button'));
  return { ...harness, task, card, simulate };
}

test('learner-triggered simulation uses real QuickJS, only receives visible answers and carries isolated state across steps', async () => {
  const { context: app, task, card, simulate } = simulationHarness();
  const { learningJavaScript } = require('../js/learning-analysis-worker');
  const engine = require('../vendor/learning-quickjs');
  const jobs = [];
  app.smartLearningBrowserAnalysis = job => {
    jobs.push(json(job));
    return learningJavaScript(job, engine);
  };
  await simulate();
  assert.deepEqual(jobs[0].data, { answers: { km: '6' }, step: 1, state: null });
  assert.equal(card.querySelector('.sl-simulation-output').textContent, '剩余 48 分钟');
  task.widgetState.answers.km = '10';
  await simulate();
  assert.deepEqual(jobs[1].data, { answers: { km: '10' }, step: 2, state: { budget: 48 } });
  assert.equal(card.querySelector('.sl-simulation-output').textContent, '剩余 28 分钟');
  assert.equal(task.status, 'active');
  assert.equal(task.score, undefined);
  assert.equal(app.smartLearningLog(goal).length, 0);
  assert.equal(app.smartLearningSupportUsed(task), '使用了互动推演');
  assert.equal(app.smartLearningSimulationHistory(task).length, 2);
  assert.doesNotMatch(app.smartLearningWidgetAnswer(task), /剩余|48|hidden|not sent/);
  assert.doesNotMatch(JSON.stringify(app.smartLearningCurrentTaskContext(task)), /budget|data.answers/);
  const resumed = app.smartLearningSimulationPanel(json(task));
  assert.match(resumed.textContent, /剩余 28 分钟/);
  assert.equal(app.smartLearningSimulationOutput({ text: 'x'.repeat(961) }), null);
  assert.equal(app.smartLearningSimulationOutput({ text: 'x', state: 'y'.repeat(2001) }), null);
});

test('disabled, stale, cancelled and exhausted simulations preserve the answer and do not award points', async () => {
  const { context: app, values, task, card, simulate } = simulationHarness();
  let complete, count = 0;
  app.smartLearningBrowserAnalysis = () => { count++; return new Promise(resolve => { complete = resolve; }); };
  values.set('smartLearningAnalysisPrefs', { javascript: false });
  await simulate();
  assert.equal(count, 0);
  values.set('smartLearningAnalysisPrefs', {});
  const pending = simulate();
  task.widgetState.answers.km = '5';
  complete({ result: { text: 'stale' } });
  await pending;
  assert.doesNotMatch(card.textContent, /stale/);
  const aborted = simulate();
  app.smartLearningStopSimulation();
  complete({ result: { text: 'cancelled' } });
  await aborted;
  assert.doesNotMatch(card.textContent, /cancelled/);
  assert.equal(task.widgetState.answers.km, '5');
  task.simulationRun.runs = 8;
  await simulate();
  assert.equal(count, 2);
  assert.equal(app.smartLearningSimulationHistory(task).length, 0);
  assert.equal(app.smartLearningSimulationSpec({ action: '提交', code: 'return 2' }), null);
  assert.equal(app.smartLearningSimulationSpec({ action: '费用', code: ' '.repeat(6100) }), null);
});

test('data analysis only uses the selected material and never writes programs or intermediate results to synced conversation rows', async () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  values.set('smartLearningSources', [{ id: 'source', goalKey: goal, content: '6,7,8' }]);
  values.set('smartLearningSelectedSourceId', 'source');
  app.Worker = class {};
  app.smartLearningBrowserAnalysis = async job => {
    assert.equal(job.data, '6,7,8');
    return { result: 'temporary-output' };
  };
  app.callAPI = async (_, opts) => opts.learningToolRounds?.length ? lesson({ reply: '选中资料共有三项。' }) :
    output(fn('calc', 'run_javascript', { purpose: '统计样本数', source: 'material', code: 'return data.split(",").length' }));
  await app.smartLearningSendMessage('统计所选资料的条目数。');
  const row = app.smartLearningTutorRows(goal).at(-1);
  assert.match(row.toolTrace[0], /JavaScript/);
  assert.doesNotMatch(JSON.stringify([...values]), /temporary-output|data.split/);
  assert.equal(vm.runInContext('smartLearningCalculations.size', app), 1);
  const context = app.smartLearningTutorContext(profile, '再算一次');
  values.set('smartLearningSelectedSourceId', 'new');
  const result = await app.smartLearningCalculate('run_javascript', { source: 'material', code: 'return 0' }, profile, context, { agent: app.smartLearningAgentState() });
  assert.equal(result.error, 'no_material');
  app.smartLearningHandleAccountChange();
  assert.equal(vm.runInContext('smartLearningCalculations.size', app), 0);
});

test('the complete tool envelope fits the multibyte transport budget and refuses extra computations before dispatch', async () => {
  const { context: app } = make();
  app.TextEncoder = TextEncoder;
  const history = [{ text: '问'.repeat(26500) }, { text: '答'.repeat(27500) }, { text: '近'.repeat(18000) }];
  const rounds = [[{ id: 'a', name: 'read_learning_record', arguments: '{}', output: { text: '例'.repeat(78000) } }]];
  const context = { currentMessage: '继续', selectedMaterials: [{ content: '原文'.repeat(4400) }], conversationHistory: history };
  const compact = app.smartLearningFitContext(context, rounds);
  assert.ok(Buffer.byteLength(JSON.stringify({ action: 'tutor', context: compact, toolRounds: rounds })) < 384 * 1024);
  assert.equal(compact.currentMessage, '继续');
  assert.equal(compact.selectedMaterials[0].content.length, 8800);
  assert.equal(history.length, 3);
  const agent = app.smartLearningAgentState();
  agent.calls = 32;
  let dispatched = false;
  app.smartLearningAgentTool = () => { dispatched = true; };
  await assert.rejects(app.smartLearningNativeTurn([fn('c', 'run_javascript', { code: 'return 3' })], {}, {}, { agent }), /learning_tool_budget/);
  assert.equal(dispatched, false);
  assert.equal(JSON.parse(await app.smartLearningNativeTurn([fn('d', 'teach', { reply: '完成' })], {}, {}, { agent })).reply, '完成');
});

test('server calculation is opt-in even after an administrator signs in', () => {
  const { context: app } = make();
  app.Worker = class {};
  vm.runInContext('smartLearningToolStatus={backendAnalysis:true,python:true}', app);
  assert.deepEqual(json(app.smartLearningAnalysisOptions()), { javascript: 'browser', python: false });
  for (const arg1 of ['server', 'python']) {
    app.actions['smart-learning-analysis-options'].call({ dataset: { arg1 }, checked: true }, { type: 'change' });
  }
  assert.deepEqual(json(app.smartLearningAnalysisOptions()), { javascript: 'server', python: true });
  vm.runInContext('smartLearningToolStatus={}', app);
  assert.deepEqual(json(app.smartLearningAnalysisOptions()), { javascript: 'browser', python: false });
});

test('a tutor inspecting raw input receives the schema without losing separately returned aggregate values', async () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  values.set('smartLearningEvidenceLog', [
    { id: 'old-attempt', goalKey: goal, score: 60, verdict: 'partial', skill: '阅读' },
    { id: 'new-attempt', goalKey: goal, score: 80, verdict: 'secure', skill: '阅读' }
  ]);
  app.Worker = class {};
  const agent = app.smartLearningAgentState();
  const context = app.smartLearningTutorContext(profile, '看看平均得分如何');
  app.smartLearningBrowserAnalysis = job => require('../js/learning-analysis-worker').learningJavaScript(job, require('../vendor/learning-quickjs'));
  const calc = code => app.smartLearningCalculate('run_javascript', { source: 'records', code }, profile, context, { agent });
  const printed = await calc('console.log(data); return data.reduce((n,r)=>n+r.score,0)/data.length');
  assert.equal(printed.result, 70);
  assert.equal(printed.printed, '');
  assert.equal(printed.inputSummary.rows, 2);
  assert.ok(printed.inputSummary.fields.includes('score'));
  assert.equal((await calc('return data')).result, null);
  assert.equal((await calc('return data.length')).result, 2);
  assert.doesNotMatch(JSON.stringify(agent.calculations), /old-attempt|new-attempt/);
  const rows = [{ id: 'raw1', score: 60, assisted: false }];
  const python = app.smartLearningAnalysisForTutor('records', rows, {
    result: { count: 1 }, printed: "[{'id': 'raw1', 'score': 60, 'assisted': False}]\n"
  });
  assert.equal(python.result.count, 1);
  assert.doesNotMatch(JSON.stringify(python), /raw1/);
  assert.equal(app.smartLearningAnalysisForTutor('material', 'private material', { printed: 'private material\n' }).printed, '');
  assert.equal(app.smartLearningAnalysisForTutor('input', rows, { result: rows }).result, rows);
  assert.equal(app.smartLearningAnalysisForTutor('records', rows, { result: ['id', 'score', 'assisted'] }).result.length, 3);
});

test('untimed practice measures foreground work for analysis without showing a countdown', () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const task = app.smartLearningNormalizeActivity({ prompt: '选择理由并说明' });
  const scope = {};
  app.setInterval = () => assert.fail('No interval for an untimed activity');
  values.set('smartLearningActiveActivity', task);
  app.document.hidden = true;
  app.smartLearningRenderWorkspace(task, scope);
  assert.equal(vm.runInContext('smartLearningStopwatch.el', app), null);
  app.document.hidden = false;
  app.smartLearningTimeTick(1000);
  vm.runInContext('smartLearningTutorBusy=true', app);
  app.smartLearningTimeTick(5000);
  vm.runInContext('smartLearningTutorBusy=false', app);
  app.smartLearningTimeTick(15000);
  app.smartLearningStoreTime(task, 17000);
  assert.equal(task.timeSpentMs, 6000);
  app.smartLearningStopTimer();
  const result = app.smartLearningRecordEvidence(task, { summary: '解释了理由', verdict: 'secure', abilityEvidence: [] }, 'I chose this one.');
  assert.equal(result.timeSpentMs, 6000);
  assert.equal(result.timeLimitSeconds, undefined);
  assert.equal(app.smartLearningAnalysisData('records', profile).at(-1).seconds, 6);
  assert.equal(app.smartLearningWaitingForAudio({ audioUrl: 'audio' }), true);
  assert.equal(app.smartLearningWaitingForAudio({ audio: { role: 'stimulus' } }), true);
  assert.equal(app.smartLearningWaitingForAudio({ audio: { role: 'example' } }), false);
});

test('vocabulary calculations page through the same independent first exposures as the progress panel', async () => {
  const { context: app, values } = make();
  const profile = app.smartLearningCurrentProfile();
  const items = app.smartLearningVocabularyBank().items;
  const archived = Array.from({ length: 205 }, (_, index) => [
    'older-' + index, index + 1, index === 0 ? 1 : index === 1 ? 2 : 0,
    [0, 1, 2, 3].map(i => ((index * 4 + i) * 16 + 1).toString(36).padStart(3, '0')).join('')
  ]);
  values.set('smartLearningVocabularySamples', [{ goal, version: 'wn-cow-1', rows: archived }]);
  const entry = (i, extra) => ({ id: items[i].id, band: items[i].band, correct: false, unknown: true, ...extra });
  values.set('smartLearningEvidenceLog', [{ id: 'recent', at: 500, source: 'vocabulary', goalKey: goal,
    vocabularyResults: [entry(1), entry(17), entry(33), entry(3280, { excluded: true }), entry(3284)] }]);
  const expected = app.smartLearningVocabularyReport(profile);
  assert.equal(expected.total, 813);
  app.Worker = class {};
  const seen = [];
  app.smartLearningBrowserAnalysis = async job => {
    seen.push(...job.data);
    return { result: job.data.length };
  };
  const agent = app.smartLearningAgentState();
  const context = app.smartLearningTutorContext(profile, '分析词义');
  for (const offset of [0, 400, 800]) {
    const output = await app.smartLearningCalculate('run_javascript', { source: 'vocabulary', offset, limit: 400, code: 'return data.length' },
      profile, context, { agent });
    assert.equal(output.total, expected.total);
    assert.equal(output.result, Math.min(400, expected.total - offset));
  }
  assert.equal(new Set(seen.map(item => item.id)).size, expected.total);
  assert.equal(seen.at(0).id, items[32].id);
  assert.equal(seen.at(-1).id, items[3284].id);
  assert.equal(seen.filter(item => item.unknown).length, 1);
  assert.ok(seen.every(item => !item.assisted));
});
