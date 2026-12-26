'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const { makeTutorHarness } = require('./learning-harness');

const goal = '上海高考英语阅读';
const custom = (title, minutes = 2) => ({ activity: { title, prompt: '简述依据。', estimatedMinutes: minutes } });

function setup() {
  const { context: app, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal });
  const { document } = parseHTML('<html><body><section id="smartLearningSet"></section></body></html>');
  app.document = document;
  const calls = [], notices = [];
  app.toastMsg = message => notices.push(message);
  app.callAPI = async (_, request) => {
    calls.push(request.learningAction);
    return JSON.stringify({ reply: '模拟教学回复。', verdict: 'secure', summary: '有证据。' });
  };
  const start = (parts, feedback = 'paper', agent = app.smartLearningAgentState()) => {
    const result = app.smartLearningSetResolve({ title: '阅读组合', parts, feedback },
      app.smartLearningCurrentProfile(), { availableMinutes: 15, availableTools: { passages: { types: ['reading'] } } }, { agent });
    assert.ok(result.assignment, result.problem);
    app.smartLearningStartSet(result.assignment);
    const id = result.assignment.id;
    return () => app.smartLearningFindSet(id);
  };
  const answer = draft => values.set('smartLearningActiveActivity', { ...app.smartLearningGetActiveActivity(), draft });
  return { app, values, document, start, calls, notices, answer };
}

test('start now opens the last paused part, with drafts intact across goals and a fresh session', async () => {
  const { app, values, start, answer, calls, document } = setup();
  const paper = start([custom('第一组'), custom('第二组'), custom('第三组')]);
  answer('First answer.');
  await app.smartLearningSubmitActivity();
  assert.equal(paper().parts[0].state, 'saved');
  assert.ok(app.smartLearningOpenPart(paper().id, 2));
  answer('Unfinished third answer.');
  app.smartLearningFinishSession();
  assert.equal(paper().phase, 'paused');
  assert.equal(document.querySelector('.sl-message-actions button').dataset.arg2, '2');
  app.smartLearningUpdateProfile({ goal: '学习法语' });
  assert.equal(app.smartLearningSets().length, 0);
  app.smartLearningRestoreGoal(goal);
  const restored = setup();
  for (const [key, value] of values) restored.values.set(key, structuredClone(value));
  await restored.app.smartLearningStartNow();
  const active = restored.app.smartLearningGetActiveActivity();
  assert.equal(active.setIndex, 2);
  assert.equal(active.draft, 'Unfinished third answer.');
  assert.equal(restored.app.smartLearningFindSet(active.setId).parts[0].activity.draft, 'First answer.');
  assert.deepEqual([...calls, ...restored.calls], []);
});

test('a short session or unsuitable audio leaves the paper accessible without requesting a replacement', async () => {
  const { app, start, values, document, calls, notices } = setup();
  const paper = start([custom('整篇', 20)]);
  await app.smartLearningStartNow();
  assert.equal(paper().phase, 'paused');
  assert.equal(app.smartLearningGetActiveActivity(), null);
  assert.match(notices.at(-1), /时间/);
  assert.equal(document.querySelector('details').open, true);
  values.set('smartLearningTime', 30);
  const saved = paper();
  saved.parts[0].activity.audioUrl = 'local.mp3';
  app.smartLearningSetSave(saved);
  app.actions['smart-learning-condition'].call({ dataset: { arg1: 'quiet' } });
  await app.smartLearningStartNow();
  assert.equal(app.smartLearningGetActiveActivity(), null);
  assert.match(notices.at(-1), /条件/);
  assert.deepEqual(calls, []);
});

test('review and interrupted grading require a deliberate hand-in and never grade a completed part twice', async () => {
  const { app, start, answer, values, calls, document } = setup();
  const paper = start([custom('第一组'), custom('第二组')]);
  for (const draft of ['First.', 'Second.']) {
    answer(draft);
    await app.smartLearningSubmitActivity();
  }
  await app.smartLearningStartNow();
  assert.equal(paper().phase, 'review');
  assert.deepEqual(calls, []);
  const original = app.callAPI;
  app.callAPI = async (...args) => {
    if (calls.length === 1) throw new Error('模拟中断');
    return original(...args);
  };
  await app.smartLearningHandIn(paper().id);
  assert.equal(paper().phase, 'interrupted');
  assert.equal(paper().parts[0].state, 'graded');
  const stale = { ...paper().parts[1].activity, status: 'submitted' };
  values.set('smartLearningActiveActivity', stale);
  document.querySelector('details').open = false;
  await app.smartLearningStartNow();
  assert.equal(document.querySelector('details').open, true);
  assert.equal(document.querySelector('[data-action=smart-learning-set-hand]').textContent, '继续讲评');
  assert.deepEqual(calls, ['feedback']);
  app.callAPI = original;
  assert.ok(await app.smartLearningHandIn(paper().id));
  assert.equal(paper().phase, 'done');
  assert.deepEqual(calls, ['feedback', 'feedback']);
  assert.equal(app.smartLearningLog(goal).length, 2);
});

test('an original partial submission survives compression, a reload and explicit hand-in without grading a skipped draft', async () => {
  const { app, start, values } = setup();
  const item = { id: 'local-passage', type: 'reading', label: '阅读理解', paper: '样例卷',
    material: 'Costs fell last year.', dimension: '阅读理解', evidenceGroup: 'sample',
    questions: [1, 2, 3].map(number => ({ number, stem: 'Question ' + number, options: ['A', 'B'], key: 0 })) };
  const agent = app.smartLearningAgentState();
  agent.passages.set(item.id, item);
  app.smartLearningCurrentPassage = () => item;
  const paper = start([{ use: { kind: 'passage', id: item.id } }], 'paper', agent);
  const task = app.smartLearningGetActiveActivity();
  values.set('smartLearningActiveActivity', { ...task, responses: { q1: 0, q2: 1, q3: null },
    participation: { q2: 'skipped', q3: 'unknown' } });
  await app.smartLearningSubmitActivity();
  assert.equal(paper().phase, 'review');
  assert.equal(paper().parts[0].activity.fields, undefined);
  assert.equal(app.smartLearningLog(goal).length, 0);
  const restored = setup();
  for (const [key, value] of values) restored.values.set(key, structuredClone(value));
  restored.app.smartLearningCurrentPassage = () => item;
  assert.equal(await restored.app.smartLearningHandIn(paper().id), true);
  const result = restored.app.smartLearningSetScores(restored.app.smartLearningFindSet(paper().id))[0];
  assert.deepEqual([result.keyed, result.correct, result.skipped], [1, 1, 2]);
  assert.equal(restored.app.smartLearningLog(goal)[0].items[1].verdict, null);
  assert.equal(restored.calls.length, 0);
  assert.equal(restored.app.smartLearningSetContext({ goal })[0].skippedItems, 2);
  const log = restored.values.get('smartLearningEvidenceLog');
  restored.values.set('smartLearningEvidenceLog', []);
  const summary = () => restored.app.smartLearningSetScores(restored.app.smartLearningFindSet(paper().id))[0];
  assert.deepEqual([summary().keyed, summary().correct, summary().skipped], [1, 1, 2]);
  restored.values.set('smartLearningEvidenceLog', log);
  restored.app.smartLearningCorrectObservation(log[0].id, 'mistaken');
  restored.values.set('smartLearningEvidenceLog', []);
  assert.deepEqual([summary().keyed, summary().excluded], [0, 1]);
  restored.values.set('smartLearningEvidenceLog', log);
  restored.app.smartLearningCorrectObservation(log[0].id, 'restore');
  assert.equal(summary().correct, 1);
});

test('skipping a whole original counts the selected questions after compression, plus each custom response', () => {
  const { app, start, document, calls } = setup();
  const item = { id: 'local-passage', type: 'reading', label: '阅读理解', paper: '样例卷',
    material: 'Costs fell last year.', dimension: '阅读理解', evidenceGroup: 'sample',
    questions: [1, 2, 3, 4].map(number => ({ number, stem: 'Question ' + number, options: ['A', 'B'], key: 0 })) };
  const agent = app.smartLearningAgentState();
  agent.passages.set(item.id, item);
  app.smartLearningCurrentPassage = () => item;
  const paper = start([{ use: { kind: 'passage', id: item.id, questionNumbers: [1, 3, 4] } },
    { activity: { title: '补充', prompt: '写出两个要点。', fields: [
      { id: 'first', kind: 'text', label: '要点一' }, { id: 'second', kind: 'text', label: '要点二' }
    ] } }, custom('总结')], 'paper', agent);
  for (let i = 0; i < 3; i++) assert.ok(app.smartLearningSkipActivity(app.smartLearningGetActiveActivity(), 'declined'));
  assert.equal(paper().phase, 'done');
  assert.ok(paper().parts[0].activity.catalogueDigest);
  assert.equal(paper().parts[0].activity.fields, undefined);
  const scores = app.smartLearningSetScores(paper());
  assert.deepEqual(Array.from(scores, row => row.skipped), [3, 2, 1]);
  assert.ok(scores.every(row => !row.keyed && !row.rubric));
  assert.match(document.querySelector('.sl-set-score').textContent, /未评 3/);
  const context = app.smartLearningSetContext(app.smartLearningCurrentProfile())[0];
  assert.equal(context.skippedItems, 6);
  assert.deepEqual(Array.from(context.results, row => row.skipped), [3, 2, 1]);
  assert.equal(app.smartLearningLog(goal).length, 0);
  assert.deepEqual(calls, []);
});
