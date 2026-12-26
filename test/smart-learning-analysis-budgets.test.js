'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { makeTutorHarness } = require('./learning-harness');
const { learningJavaScript } = require('../js/learning-analysis-worker');
const engine = require('../vendor/learning-quickjs');
const { learningFunctions } = require('../server/services/learning-functions');
const { validJob } = require('../server/services/learning-analysis');
const goal = '上海英语高考 135 分';
const json = row => JSON.parse(JSON.stringify(row));

function make() {
  const { context: app, values } = makeTutorHarness();
  app.Worker = class {};
  values.set('smartLearningProfile', { goal });
  app.smartLearningBrowserAnalysis = job => learningJavaScript(job, engine);
  const profile = app.smartLearningCurrentProfile(), agent = app.smartLearningAgentState();
  const context = () => ({ availableTools: { analysis: app.smartLearningAnalysisOptions() } });
  const calc = (args, name = 'run_javascript') => app.smartLearningCalculate(name, {
    code: 'return data.length', source: 'items', ...args }, profile, context(), { agent });
  return { app, values, profile, agent, context, calc };
}

function histories(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: 'row-' + i, goalKey: goal, track: 'exam', source: 'bank_set', questionType: 'reading',
    attemptKind: 'independent', evidenceKey: 'passage-' + i, score: 50, verdict: 'partial',
    timeSpentMs: 60000, draft: 'private draft', example: { results: ['private choices'] },
    observations: [{ track: 'language', kind: 'indirect', dimension: '理解', fieldIds: ['q1'], observed: 'private notes' }],
    items: Array.from({ length: 24 }, (_, j) => ({ id: 'q' + j, kind: 'single', questionNumber: j + 1,
      correct: j % 2 === 0, answered: true, status: 'answered', verdict: j % 2 === 0 ? 'secure' : 'needs_work' }))
  }));
}

test('default JS covers all 5,760 marked items and joins activities with observations without duplicating their time', async () => {
  const { app, values, profile, agent, calc } = make();
  const rows = histories(240);
  values.set('smartLearningEvidenceLog', [...rows, rows[0], { ...rows[0], id: 'excluded', excluded: true },
    { ...rows[0], id: 'other', goalKey: 'another' }]);
  const limits = app.smartLearningResourceMenu(profile, 15).analysisBudgets.browser;
  assert.deepEqual([limits.milliseconds, limits.memoryMiB, limits.calls, limits.rows], [6000, 64, 12, 8192]);
  const full = await calc({ code: 'return data.filter(x=>x.correct).length' });
  assert.deepEqual([full.result, full.rows, full.total, full.nextOffset], [2880, 5760, 5760, undefined]);
  const joined = await calc({ source: 'joined', code: 'return [data.length,data.reduce((n,r)=>n+r.seconds,0),' +
    'data.flatMap(r=>r.items).length,data.filter(r=>r.observations.some(o=>o.track==="language")).length]' });
  assert.deepEqual(json(joined.result), [240, 14400, 5760, 240]);
  assert.doesNotMatch(JSON.stringify(app.smartLearningAnalysisData('joined', profile)), /private|excluded|another/);
  const stats = app.smartLearningStatistics(profile, { groupBy: [] }).result.groups[0];
  assert.deepEqual([stats.objective, stats.correct, stats.activities, stats.meanActivitySeconds], [5760, 2880, 240, 60]);
  for (let i = 2; i < 12; i++) assert.equal((await calc({ source: 'records' })).callsLeft, 11 - i);
  assert.equal((await calc({ budget: 'extended' })).error, 'analysis_budget');
  assert.equal(agent.calculations.length, 12);
});

test('user-selected budgets survive host changes, are independently counted and cannot be assigned by a model or ordinary account', async () => {
  const { app, values, context, agent, calc } = make();
  const select = (arg1, value) => app.actions['smart-learning-analysis-options'].call({
    dataset: { arg1 }, value, checked: value === true }, { type: 'change' });
  values.set('smartLearningAnalysisPrefs', { localBudget: 'constructor' });
  assert.equal(app.smartLearningAnalysisBudget('browser'), 'standard');
  select('serverBudget', 'extended'); select('server', true); select('localBudget', 'invalid');
  assert.equal(values.get('smartLearningAnalysisPrefs').serverBudget, undefined);
  assert.equal(context().availableTools.analysis.javascript, 'browser');
  select('localBudget', 'light');
  assert.equal((await calc({ source: 'input', budget: 'extended', code: 'return "x".repeat(6500)' })).error, 'output_limit');
  assert.equal(agent.calculations[0].budget, 'light');
  vm.runInContext('smartLearningToolStatus={backendAnalysis:true,python:true}', app);
  select('serverBudget', 'extended'); select('python', true);
  app.authHeaders = () => ({});
  const jobs = [];
  app.apiFetch = async (url, { body }) => {
    const job = JSON.parse(body);
    jobs.push(job);
    return { ok: true, json: async () => ({ result: job.data.length }) };
  };
  assert.equal((await calc({ code: 'len(data)' }, 'run_python')).callsLeft, 19);
  select('server', true);
  assert.equal((await calc({})).callsLeft, 18);
  assert.deepEqual(jobs.map(j => [j.language, j.budget]), [['python', 'extended'], ['javascript', 'extended']]);
  assert.deepEqual(json(agent.analysisRuns), { browser: 1, server: 2 });
  app.smartLearningHandleAccountChange();
  assert.equal((await calc({}, 'run_python')).error, 'analysis_unavailable');
  assert.equal(context().availableTools.analysis.javascript, 'browser');
  assert.equal(jobs.length, 2);
});

test('each size-limited page is contiguous, including node-heavy inputs and a single large row', async () => {
  const { app, values, calc } = make();
  values.set('smartLearningAnalysisPrefs', { localBudget: 'light' });
  const source = Array.from({ length: 540 }, (_, id) => ({ id, list: Array(25).fill(1) }));
  app.smartLearningAnalysisData = () => source;
  let offset = 0;
  for (;;) {
    const page = await calc({ code: 'return [data[0].id,data[data.length-1].id]', offset });
    assert.equal(page.total, 540);
    assert.ok(page.rows > 0 && page.rows < 400);
    assert.deepEqual(json(page.result), [offset, offset + page.rows - 1]);
    offset += page.rows;
    if (!page.nextOffset) break;
    assert.equal(page.nextOffset, offset);
  }
  assert.equal(offset, 540);
  app.smartLearningAnalysisData = () => [{ x: 'x'.repeat(56000) }];
  assert.equal((await calc({})).error, 'input_too_large');
  for (const data of [Array(6501).fill(1), { constructor: 'x' }, Array.from({ length: 13 }).reduce(x => [x], 0)]) {
    const job = { language: 'javascript', budget: 'light', code: 'return 1', data };
    assert.equal(validJob(job), false);
    assert.equal((await learningJavaScript(job, engine)).error, 'invalid_input');
  }
});

test('a native multi-round analysis can inspect twelve successive results while failed calculations cannot prolong a loop', async () => {
  const { app, context, agent, profile, values } = make();
  values.set('smartLearningEvidenceLog', histories(1));
  const c = context();
  for (let i = 0; i < 12; i++) {
    const call = { id: 'step-' + i, type: 'function', function: { name: 'run_javascript',
      arguments: JSON.stringify({ purpose: '统计', source: 'items', code: 'return data[' + i + '].correct' }) } };
    await app.smartLearningNativeTurn([call], profile, c, { agent });
    assert.equal(agent.rounds.at(-1)[0].output.result, i % 2 === 0);
    assert.equal(learningFunctions(json(agent.rounds), c, {}).tool_choice, 'auto');
  }
  const failures = json(agent.rounds);
  for (const [entry] of failures) entry.output = { error: 'program_error' };
  assert.equal(learningFunctions(failures.slice(0, 10), c, {}).tool_choice.function.name, 'teach');
  assert.equal(learningFunctions(failures, c, {}), null);
});

test('multi-table calculations compare histories without silent truncation or access to private sources', async () => {
  const { app, values, calc, agent } = make();
  app.currentUser = () => 'learner';
  values.set('smartLearningEvidenceLog', histories(2));
  values.set('trHistory', [{ score: 9, answer: 'private essay' }, { score: -1 }]);
  const args = { source: 'datasets', datasets: ['joined', 'practice'],
    code: 'return [data.joined.reduce((n,r)=>n+r.items.filter(x=>x.correct).length,0),data.practice[0].score]' };
  const out = await calc(args);
  assert.deepEqual(json(out.result), [24, 9]);
  assert.deepEqual(json(out.coverage), { joined: 2, practice: 1 });
  assert.deepEqual(json(out.unscoredPractice), { trHistory: 1 });
  assert.doesNotMatch(JSON.stringify(out), /private/);
  assert.equal((await calc({ ...args, code: 'return data' })).result, null);
  for (const name of ['webpage', 'input', 'datasets', 'joined', 'constructor', 'material', 'candidates'])
    assert.equal((await calc({ ...args, datasets: ['joined', name] })).error, 'invalid_datasets');
  assert.equal((await calc({ ...args, limit: 2 })).error, 'input_too_large');
  assert.equal((await calc({ ...args, offset: 1 })).error, 'invalid_range');
  app.currentUser = () => '';
  assert.equal((await calc(args)).error, 'no_material');
  assert.equal(agent.analysisRuns.browser, 2);
});

test('ordinary practice analysis retains scores and retry groups without account data, text, audio or drafts', async () => {
  const { app, profile, values, calc, agent } = make();
  const privateText = 'private custom title / transcript / response';
  app.currentUser = () => 'owner-a';
  app.isAuthed = () => true;
  app.localStorage = { getItem: key => key === 'ai_en_cache_owner' ? 'owner-a' : null };
  const row = { id: 'r0', owner: 'owner-a', score: 1, maxScore: 3, type: 'reading',
    exerciseId: privateText, title: privateText, rows: [
      { number: 1, correct: true, response: privateText }, { number: 2, correct: false, response: 'A' },
      { number: 3, correct: false, response: '' }] };
  values.set('gamePracticeHistory', [
    { ...row, id: 'r1', score: 1, maxScore: 1, retryOnly: true, rows: row.rows.slice(0, 1) },
    { ...row, id: 'r2', owner: 'owner-b' }, { ...row, id: 'r3', status: 'pending' }, row, row,
    { ...row, id: 'r4', rows: [row.rows[2]] }, { ...row, id: 'r5', excluded: true }
  ]);
  values.set('trHistory', [{ t: 1700000000000, score: '8/10', question: privateText, answer: privateText },
    { t: 1600000000000, score: '6/10', feedback: privateText }]);
  const grade = { mode: 'dual', overall: 8, scores: { xfyun: { overall: 7 }, chivox: { overall: 9 } } };
  values.set('betaSpeakingVersions', [{ id: 'ok', grade, transcript: privateText }, { id: 'bad', grade: { ...grade, refused: true } },
    { id: 'paused', grade }, { id: 'single', grade, recording: privateText }]);
  values.set('fullSpeakingExamRuns', [{ complete: false, recordings: ['paused'] },
    { complete: true, mode: 'speaking', recordings: ['ok'] }]);
  values.set('speakingExamRuns', [{ complete: true, recordings: ['ok'] }]);
  const entries = app.smartLearningAnalysisData('practice', profile);
  assert.equal(entries.length, 6);
  assert.doesNotMatch(JSON.stringify(entries), /private|owner-a|owner-b|paused|r0/);
  const reading = entries.filter(row => row.type === 'reading');
  assert.equal(reading[0].material, reading[1].material);
  assert.deepEqual(json(reading.map(r => [r.retryOnly, r.correct, r.answered])), [[true, 1, 1], [false, 1, 2]]);
  assert.equal(entries.filter(row => row.skill === '口语表达').length, 2);
  const translations = await calc({ source: 'practice', code: 'return data.filter(r=>r.source==="trHistory")' });
  assert.deepEqual(json(translations.result.map(row => row.score)), [8, 6]);
  assert.match(translations.basis, /不保证首次独立/);
  agent.passages.set('secret', {});
  await calc({ source: 'practice', code: 'return 2' });
  app.smartLearningHoldCalculations({ id: 'message', goalKey: goal }, agent);
  assert.equal(vm.runInContext('smartLearningCalculations.get("message").runs.length', app), 1);
  assert.throws(() => app.smartLearningAnalysisData('practice', { goal: '法语 CEFR B1' }), /no_material/);
  app.currentUser = () => 'owner-b';
  assert.throws(() => app.smartLearningAnalysisData('practice', profile), /no_material/);
});
