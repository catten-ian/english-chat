'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

function setup(streamAndParseJSON) {
  let clock = 0;
  let owner = 'test';
  let activeId = '';
  const accounts = new Map();
  const feedback = [];
  const region = { dataset: {}, innerHTML: '' };
  const app = createContext({
    currentMode: 'game',
    currentGameTab: 'reading',
    currentUser: () => owner,
    getSetting: (_, fallback) => structuredClone(accounts.get(owner) ?? fallback),
    setSetting: (_, rows) => accounts.set(owner, structuredClone(rows)),
    showGamePracticeFeedback: (type, title, html, reveal) => feedback.push({ type, title, html, reveal }),
    esc: String,
    renderImportedExamText: String,
    document: {
      querySelectorAll: () => [],
      querySelector: () => activeId ? region : null
    },
    streamAndParseJSON,
    performance: { now: () => clock },
    registerAction() {}
  });
  runInContext(readFileSync(join(__dirname, '../js/app/40-game-practice-history.js'), 'utf8'), app);
  return {
    app, accounts, feedback, region,
    setClock: value => { clock = value; },
    setOwner: value => { owner = value; },
    setActive: id => { activeId = id; region.dataset.qgAi = id; }
  };
}

test('response timing is measured per item at the first answer and remains unknown when unavailable', () => {
  const { app, setClock } = setup();
  const session = {};
  setClock(100);
  app.beginLearningTiming(session, 2);
  assert.equal(app.measuredLearningResponseTime(session, 0), null, 'a visible but unanswered question has no response time');
  setClock(180);
  app.markLearningResponse(session, 0);
  setClock(330);
  app.markLearningResponse(session, 1);
  setClock(900);
  assert.equal(app.measuredLearningResponseTime(session, 0), 80);
  assert.equal(app.measuredLearningResponseTime(session, 1), 230);
  assert.equal(app.measuredLearningResponseTime({}, 0), null);
});

const snapshot = {
  type: 'reading', title: 'A mock exam', passage: 'Passage used as evidence.',
  score: 1, maxScore: 2,
  rows: [
    { number: 1, correct: true, response: 'A', expected: 'A' },
    { number: 2, correct: false, response: 'B', expected: 'C' }
  ]
};

test('graded attempts share vocabulary concepts, skip blanks and do not record double submissions', () => {
  const {app} = setup();
  const calls=[];
  app.nativeSchedulerAdapter={recordLearning:async data=>calls.push(structuredClone(data))};
  const source=readFileSync(join(__dirname,'../js/app/06-anki.js'),'utf8');
  runInContext(source.slice(source.indexOf('function vocabConceptId('),source.indexOf('function wpTag(')),app);
  const session={};
  const attempt={...snapshot,type:'eleven-ten',exerciseId:'bank-7',rows:[
    {...snapshot.rows[0],expected:'cut down',response:'cut down'}, {...snapshot.rows[1],response:''}
  ]};
  app.saveGamePracticeAttempt(session,attempt,false);
  app.saveGamePracticeAttempt(session,attempt,false);
  assert.equal(calls.length,1);
  assert.equal(calls[0].events.length,1);
  assert.equal(calls[0].events[0].concept_id,'word:cut_down');
  assert.equal(calls[0].events[0].ability,'recognition');
  assert.equal(calls[0].events[0].success,true);
  assert.equal(calls[0].events[0].response_time_ms,null,'legacy or unmeasured rows stay unknown');
  const timed={...snapshot,type:'grammar',exerciseId:'exam',rows:[{...snapshot.rows[0],responseTimeMs:1842}]};
  app.createLearningEvent=input=>({...input,factoryApplied:true});
  app.saveGamePracticeAttempt({},timed,false);
  assert.equal(calls[1].events[0].response_time_ms,1842);
  assert.equal(calls[1].events[0].factoryApplied,true,'the canonical event factory may load after this legacy script');
  app.saveGamePracticeAttempt({},{...snapshot,type:'grammar',exerciseId:'exam-2'},false);
  assert.equal(calls[2].events[1].ability,'production');
  assert.equal(calls[2].events[1].success,false);
});

test('submits once, retries incomplete AI explanations and saves only to the original attempt', async () => {
  let resolve;
  let calls = 0;
  const { app, feedback, region, setActive } = setup(async (messages, options, valid) => {
    calls++;
    const payload = JSON.parse(messages[1].content);
    assert.deepEqual(payload.mistakes, [snapshot.rows[1]]);
    assert.equal(options.grading, true);
    assert.equal(valid({ items: [] }), false);
    if (calls === 1) return { obj: { items: [] } };
    const obj = { items: [{ number: 2, explanation: 'The passage supports C.' }] };
    assert.equal(valid(obj), true);
    return new Promise(done => { resolve = () => done({ obj }); });
  });
  const session = {};
  const record = app.saveGamePracticeAttempt(session, snapshot);
  assert.equal(app.saveGamePracticeAttempt(session, snapshot).id, record.id);
  assert.equal(app.gamePracticeHistory().length, 1);
  assert.match(feedback.at(-1).html, /标准答案 · C/);
  setActive(record.id);
  await app.explainGamePracticeMistakes(record.id);
  assert.match(region.innerHTML, /重试 AI 讲解/);

  const pending = app.explainGamePracticeMistakes(record.id);
  await app.explainGamePracticeMistakes(record.id);
  assert.equal(calls, 2);
  setActive('another-attempt');
  region.innerHTML = 'newly viewed feedback';
  resolve();
  await pending;
  assert.equal(region.innerHTML, 'newly viewed feedback');
  app.openGamePracticeRecord(record.id);
  assert.match(feedback.at(-1).html, /The passage supports C/);
  assert.equal(app.gamePracticeHistory()[0].score, 1);
  app.currentGameTab = 'listening';
  const displays = feedback.length;
  app.restoreGamePracticeFeedback('listening');
  assert.equal(feedback.length, displays);
  app.currentGameTab = 'reading';
  app.restoreGamePracticeFeedback('reading');
  assert.equal(feedback.at(-1).reveal, false);
  assert.match(feedback.at(-1).html, /The passage supports C/);
});

test('AI results from an old account never write into the active account', async () => {
  let resolve;
  const { app, accounts, setOwner } = setup(() => new Promise(done => { resolve = done; }));
  const record = app.saveGamePracticeAttempt({}, snapshot);
  const pending = app.explainGamePracticeMistakes(record.id);
  setOwner('different-test-account');
  resolve({ obj: { items: [{ number: 2, explanation: 'Evidence.' }] } });
  await pending;
  assert.equal(app.gamePracticeHistory().length, 0);
  assert.equal(accounts.get('test')[0].explanations, undefined);
});

test('listening explanations keep newer flags and refresh the matching main panel', async () => {
  let resolve;
  let displayed;
  const { app, feedback, region, setActive } = setup(() => new Promise(done => { resolve = done; }));
  app.currentGameTab = 'listening';
  app.listeningAudioText = () => '';
  app.listeningTranscriptMarkup = String;
  app.renderListeningReview = session => { displayed = session.review; };
  const record = app.saveGamePracticeAttempt({}, {
    ...snapshot, type: 'listening', rows: [{ ...snapshot.rows[1], flagged: false }]
  });
  app.listeningSession = { review: record };
  setActive(record.id);
  const pending = app.explainGamePracticeMistakes(record.id);
  app.gamePracticeSave({ ...record, rows: [{ ...record.rows[0], flagged: true }] });
  resolve({ obj: { items: [{ number: 2, evidence: 'Passage used as evidence.', explanation: 'Choice C fits.' }] } });
  await pending;
  assert.equal(displayed.rows[0].flagged, true);
  assert.equal(displayed.explanations[0].explanation, 'Choice C fits.');
  assert.match(region.innerHTML, /Choice C fits/);
  app.openGamePracticeRecord(record.id);
  assert.match(feedback.at(-1).html, /已关注/);
});

test('old listening feedback can be regenerated with the matching transcript and verified quotes', async () => {
  const bank = createContext({ window: {} });
  runInContext(readFileSync(join(__dirname, '../js/shanghai-practice-bank.js'), 'utf8'), bank);
  const exercise = bank.window.SHANGHAI_PRACTICE_BANK.listening.find(item =>
    item.year === 2026 && item.title.endsWith('奉贤'));
  const numbers = [11, 14, 17];
  const quotes = exercise.script.split('\n').filter(line => line.length > 20 && !line.startsWith('Directions:')).slice(0, 3);
  const { app, feedback, region, setActive } = setup(async (messages, _options, valid) => {
    const payload = JSON.parse(messages[1].content);
    assert.equal(payload.passage, exercise.script);
    assert.deepEqual(payload.mistakes.map(row => row.number), numbers);
    const items = numbers.map((number, index) => ({ number, evidence: quotes[index], explanation: '解释干扰项。' }));
    assert.equal(valid({ items: items.map(item => ({ ...item, evidence: 'Invented material.' })) }), false);
    assert.equal(valid({ items }), true);
    return { obj: { items } };
  });
  app.currentGameTab = 'listening';
  app.questionBankEntries = () => [{ id: 'different-set', script: 'Different paper.' }, exercise];
  app.listeningAudioText = item => item?.script || '';
  app.listeningTranscriptMarkup = String;
  const record = app.saveGamePracticeAttempt({}, {
    type: 'listening', exerciseId: exercise.id, passage: '', score: 0, maxScore: 3,
    rows: numbers.map(number => ({ number, correct: false, response: 'B', expected: 'D' })),
    explanations: [{ number: 11, explanation: '未提供听力原文' }]
  });
  assert.match(feedback.at(-1).html, /根据听力原文重新讲解/);
  setActive(record.id);
  await app.explainGamePracticeMistakes(record.id);
  assert.equal(app.gamePracticeHistory()[0].explanations.length, 3);
  assert.ok(region.innerHTML.includes(quotes[0]));
  assert.doesNotMatch(region.innerHTML, /未提供听力原文|根据听力原文重新讲解/);
});
