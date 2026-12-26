'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const app = vm.createContext({ window: {} });
const moduleFile = 'js/app/52-smart-learning-bank.js';
for (const file of ['js/shanghai-practice-bank.js', 'js/shanghai-2027-exam.js', moduleFile]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), app, { filename: file });
}
const bank = app.window.SHANGHAI_PRACTICE_BANK;
const profile = { goal: '上海高考英语达到 130/150 分' };
const select = (dimension, overrides = {}) => app.smartLearningBankActivity(profile, { dimension, minutes: 5, ...overrides });
const grade = app.smartLearningGradeBankActivity;

function original(activity) {
  const [id, n] = activity.sourceId.split(':q');
  const row = bank[id.split(':')[1]].find(item => item.id === id);
  assert.ok(row, 'The source is a real bundled paper');
  const question = row.questions[Number(n) - 1];
  assert.ok(question);
  assert.ok(activity.sourceLabel.includes(row.title));
  assert.deepEqual(Array.from(activity.options), Array.from(question.options, option => option.trim()));
  assert.equal(activity.correctIndex, question.answer);
  assert.ok(activity.answer.includes('ABCD'[question.answer] + '. ' + question.options[question.answer].trim()));
  return { row, question, n };
}

test('Shanghai reading and contextual vocabulary retain complete source texts, prompts and answer keys', () => {
  for (const dimension of ['阅读理解', '词汇与语法运用']) {
    const groups = [];
    for (const difficulty of ['easy', 'normal', 'hard']) {
      const activity = select(dimension, { difficulty, excludeIds: groups, reason: '换一份材料复核。' });
      assert.ok(activity);
      assert.equal(activity.source, 'bank');
      assert.equal(activity.type, 'diagnosis');
      assert.equal(activity.hints.length, 0);
      assert.equal(activity.diagnosticReason, '换一份材料复核。');
      assert.deepEqual(Array.from(activity.diagnosticDimensions), [dimension]);
      assert.ok(activity.estimatedMinutes > 0 && activity.estimatedMinutes <= 5);
      assert.ok(!groups.includes(activity.evidenceGroup));
      groups.push(activity.evidenceGroup);
      const { row, question, n } = original(activity);
      assert.equal(activity.evidenceGroup, row.id);
      assert.equal(activity.material, row.passage.trim());
      assert.ok(activity.material.length <= 2800);
      const front = [activity.material, activity.prompt, activity.instructions, activity.success, ...activity.options].join('\n');
      assert.doesNotMatch(front, /\[\[exam-|题库答案|【答案】|【解析】/);
      if (dimension === '阅读理解') assert.equal(activity.prompt, question.q);
      else {
        assert.ok(activity.prompt.includes('[' + n + ']'));
        assert.ok(activity.material.includes('[' + n + ']'));
        const sentence = activity.material.split(/[.!?\n]/).find(text => text.includes('[' + n + ']'));
        assert.equal(sentence.match(/\[\d+\]/g).length, 1);
        assert.ok(activity.answer.includes(sentence.trim().replace('[' + n + ']', question.options[question.answer])));
      }
    }
  }
});

test('every eligible reading and cloze choice can be traced back to its own original paper', () => {
  const isolated = vm.createContext({ window: { SHANGHAI_PRACTICE_BANK: {} } });
  vm.runInContext(fs.readFileSync(path.join(root, moduleFile), 'utf8'), isolated);
  for (const [type, dimension] of [['reading', '阅读理解'], ['cloze', '词汇与语法运用']]) {
    const ids = new Set();
    const groups = new Set();
    for (const row of bank[type]) {
      isolated.window.SHANGHAI_PRACTICE_BANK[type] = [row];
      const excludeIds = [];
      for (let i = 0; i < row.questions.length; i++) {
        const activity = isolated.smartLearningBankActivity(profile, { dimension, minutes: 15, kind: 'question', excludeIds });
        if (!activity) break;
        const { question, row: source } = original(activity);
        assert.equal(source, row);
        assert.equal(activity.material, row.passage.trim());
        assert.ok(activity.answer.length <= 2200);
        assert.equal(activity.hints.length, 2);
        assert.ok(activity.hints.every(text => text.length > 0 && text.length <= 300));
        assert.doesNotMatch(activity.hints.join(' '), /题库答案|代回原句|【解析】/);
        if (type === 'cloze') assert.ok(activity.hints[1].includes('[' + activity.sourceId.split(':q')[1] + ']'));
        assert.ok(!ids.has(activity.sourceId));
        assert.equal(isolated.smartLearningGradeBankActivity(activity, question.answer).verdict, 'secure');
        assert.equal(isolated.smartLearningGradeBankActivity(activity, (question.answer + 1) % 4).verdict, 'needs_work');
        ids.add(activity.sourceId);
        groups.add(activity.evidenceGroup);
        excludeIds.push(activity.sourceId);
      }
    }
    assert.ok(ids.size >= (type === 'reading' ? 800 : 1300), type + ' item coverage');
    assert.ok(groups.size >= (type === 'reading' ? 220 : 95), type + ' material coverage');
  }
});

test('topic preferences change the selected real material without rewriting the question', () => {
  for (const interests of ['音乐', 'music']) {
    const activity = app.smartLearningBankActivity({ ...profile, interests }, { dimension: '阅读理解', minutes: 5 });
    const { row, question } = original(activity);
    assert.match(row.passage, /\bmusic\w*\b/i);
    assert.equal(activity.prompt, question.q);
  }
  const listening = app.smartLearningBankActivity({ ...profile, interests: '美食' }, { dimension: '听力理解', minutes: 2 });
  assert.match(original(listening).question.transcript, /restaurant/i);
});

test('all 20 original listening items preserve the two audio roles, hidden transcripts and 13 independent stimuli', () => {
  const used = [];
  const groups = new Map();
  const files = new Set();
  for (let count = 0; count < 20; count++) {
    const activity = select('听力理解', { kind: 'question', excludeIds: used });
    assert.ok(activity);
    assert.equal(activity.type, 'question');
    assert.ok(!used.includes(activity.sourceId));
    used.push(activity.sourceId);
    const { row, question, n } = original(activity);
    assert.equal(row.id, app.window.SHANGHAI_2027_EXAM.listeningId);
    assert.equal(activity.audioUrl, question.audio);
    assert.equal(activity.passageAudioUrl, question.passageAudio || '');
    assert.equal(!!activity.passageAudioUrl, Number(n) > 10);
    assert.equal(activity.estimatedMinutes, Number(n) > 10 ? 5 : 2);
    assert.notEqual(activity.audioUrl, row.audioFile);
    assert.equal(activity.hints.length, 2);
    const front = [activity.title, activity.prompt, activity.material, activity.instructions, activity.success, ...activity.options, ...activity.hints].join('\n');
    for (const text of [question.transcript, question.question]) {
      assert.ok(!front.includes(text));
      assert.ok(activity.answer.includes(text));
    }
    assert.ok(activity.answer.length < 2200);
    for (const file of [activity.audioUrl, activity.passageAudioUrl].filter(Boolean)) {
      assert.match(file, /^img\/exam-assets\/shanghai-2027-1\/bkres\/\d+\.mp3$/);
      assert.ok(fs.statSync(path.join(root, file)).size > 1024);
      files.add(file);
    }
    const stimulus = question.passageAudio || question.audio;
    if (groups.has(stimulus)) assert.equal(groups.get(stimulus), activity.evidenceGroup);
    groups.set(stimulus, activity.evidenceGroup);
    assert.equal(grade(activity, String(question.answer)).verdict, 'secure');
  }
  assert.equal(groups.size, 13);
  assert.equal(new Set(groups.values()).size, 13);
  assert.equal(files.size, 23);
  assert.equal(select('听力理解', { excludeIds: used }), null);
  assert.equal(select('听力理解', { excludeIds: [...groups.values()] }), null);
});

test('difficulty and time choose viable material, exclusions can skip one question or an entire stimulus', () => {
  const first = select('听力理解', { difficulty: 'hard' });
  assert.ok(first.passageAudioUrl);
  const same = select('听力理解', { difficulty: 'hard', excludeIds: [first.sourceId] });
  assert.notEqual(same.sourceId, first.sourceId);
  assert.equal(same.passageAudioUrl, first.passageAudioUrl);
  assert.equal(same.evidenceGroup, first.evidenceGroup);
  const next = select('听力理解', { difficulty: 'hard', excludeIds: ['group:' + first.evidenceGroup] });
  assert.ok(next.passageAudioUrl);
  assert.notEqual(next.passageAudioUrl, first.passageAudioUrl);
  assert.equal(select('听力理解', { minutes: 2, difficulty: 'hard' }).passageAudioUrl, '');
  assert.equal(select('阅读理解', { minutes: 2 }), null);
  assert.equal(select('词汇与语法运用', { minutes: 2 }), null);
  for (const minutes of [0, 1, null, undefined, NaN, Infinity, -1]) {
    assert.equal(select('听力理解', { minutes }), null);
  }
  assert.equal(select('书面表达'), null);
  for (const goal of ['CEFR B2', '主持产品复盘', '上海高考数学', '']) {
    assert.equal(app.smartLearningBankActivity({ goal }, { dimension: '阅读理解', minutes: 15 }), null);
  }
});

test('local grading observes this question only and refuses missing, stale or forged choices', () => {
  for (const dimension of ['阅读理解', '词汇与语法运用', '听力理解']) {
    const activity = select(dimension);
    const { question } = original(activity);
    const snapshot = JSON.stringify(activity);
    const { answer } = question;
    const wrong = (answer + 1) % 4;
    for (const [selected, verdict] of [[answer, 'secure'], [String(wrong), 'needs_work']]) {
      const feedback = grade(activity, selected);
      assert.equal(feedback.verdict, verdict);
      assert.equal(feedback.score, null);
      assert.equal(feedback.abilityEvidence.length, 1);
      const [evidence] = feedback.abilityEvidence;
      assert.equal(evidence.dimension, dimension);
      assert.equal(evidence.confidence, 'low');
      assert.ok(evidence.observed.includes(activity.sourceLabel));
      assert.ok(feedback.summary.includes(question.options[selected]));
      assert.ok(feedback.nextStep);
      if (verdict === 'needs_work') assert.ok(feedback.correction.includes(question.options[answer]));
    }
    for (const bad of [null, undefined, false, '', ' ', 'A', '01', -1, 4, 0.5, NaN]) {
      assert.equal(grade(activity, bad), null);
    }
    for (const replacement of [
      { source: 'tutor' }, { sourceId: 'unknown' }, { correctIndex: wrong },
      { options: [...activity.options].reverse() }, { options: [] }
    ]) assert.equal(grade({ ...activity, ...replacement }, answer), null);
    assert.equal(JSON.stringify(activity), snapshot);
    activity.options[answer] = 'edited copy';
    assert.notEqual(question.options[answer], 'edited copy');
  }
});

test('the tutor keeps trusted bank metadata, respects past practice and requires listening before recording evidence', () => {
  const history = [], log = [];
  const tutor = vm.createContext({
    window: app.window, registerAction() {}, gamePracticeHistory: () => history,
    getSetting(key, fallback) { return key === 'smartLearningEvidenceLog' ? log : fallback; },
    document: { addEventListener() {}, getElementById() { return null; } }
  });
  for (const file of ['50-smart-learning.js', '52-smart-learning-bank.js', '53-smart-learning-diagnostics.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'js/app', file), 'utf8'), tutor, { filename: file });
  }
  const pick = (dimension, user = profile) => tutor.smartLearningBankPick(user, dimension, 5, 'diagnosis', '', 'hard');
  const listening = pick('听力理解');
  assert.equal(listening.status, 'offered');
  assert.ok(listening.audioUrl && listening.passageAudioUrl);
  assert.ok(tutor.smartLearningPrepareOffer(listening, profile, { deferred: false }).diagnosticImpact);
  const score = tutor.smartLearningGradeBankActivity(listening, listening.correctIndex);
  assert.equal(tutor.smartLearningFilterAbilityEvidence(listening, score, profile).abilityEvidence.length, 0);
  listening.audioHeard = true;
  assert.equal(tutor.smartLearningFilterAbilityEvidence(listening, score, profile).abilityEvidence.length, 1);
  log.push({ goalKey: profile.goal, sourceId: listening.sourceId, evidenceKey: tutor.smartLearningEvidenceKey(listening) });
  assert.notEqual(pick('听力理解').passageAudioUrl, listening.passageAudioUrl);
  assert.equal(pick('听力理解', { ...profile, constraints: '今天没带耳机' }), null);
  assert.equal(pick('阅读理解', { ...profile, constraints: '只用我的资料' }), null);
  const reading = pick('阅读理解');
  history.push({ exerciseId: reading.evidenceGroup });
  assert.notEqual(pick('阅读理解').evidenceGroup, reading.evidenceGroup);
  const practice = tutor.smartLearningBankPick(profile, '阅读理解', 5, 'question', '', 'normal');
  assert.equal(practice.hints.length, 2);
  assert.equal(tutor.smartLearningSupportUsed(practice), '');
  practice.hintsShown = 1;
  assert.match(tutor.smartLearningSupportUsed(practice), /提示/);
  const tutorActivity = tutor.smartLearningNormalizeActivity(reading, { source: 'tutor', goalKey: profile.goal });
  assert.equal(tutorActivity.source, 'tutor');
  assert.equal(tutorActivity.correctIndex, undefined);
  assert.equal(tutor.smartLearningGradeBankActivity(tutorActivity, reading.correctIndex), null);
});

test('incomplete material or a missing bank never becomes a silent substitute question', () => {
  const sandbox = vm.createContext({ window: {} });
  vm.runInContext(fs.readFileSync(path.join(root, moduleFile), 'utf8'), sandbox);
  const pick = () => sandbox.smartLearningBankActivity(profile, { dimension: '阅读理解', minutes: 10 });
  assert.equal(pick(), null);
  const { row, question } = original(select('阅读理解'));
  const reading = [];
  sandbox.window.SHANGHAI_PRACTICE_BANK = { reading };
  for (const replacement of [
    { passage: row.passage + ' [[exam-image:missing.png]]' }, { passage: row.passage.repeat(3) },
    { questions: [{ ...question, answer: null }] }, { questions: [{ ...question, answer: 4 }] },
    { questions: [{ ...question, q: 'What does the underlined sentence mean?' }] },
    { questions: [{ ...question, options: ['A', 'B', 'C', 'b'] }] },
    { questions: [{ ...question, options: ['a', 'b', 'c', '[[exam-table:[]]]'] }] }
  ]) {
    reading[0] = { ...row, ...replacement };
    assert.equal(pick(), null);
  }
  reading[0] = { ...row, questions: [{ ...question, explanation: '仅提交后显示这段解析。' }] };
  const activity = pick();
  assert.ok(activity.answer.includes('仅提交后显示这段解析。'));
  assert.ok(!activity.material.includes('仅提交后显示这段解析。'));
  reading.push({ ...reading[0], id: 'sh-exam:reading:other-paper', passage: row.passage.replace(/\s+/g, ' ') });
  const repeated = sandbox.smartLearningBankActivity(profile, { dimension: '阅读理解', minutes: 10, excludeIds: [activity.sourceId] });
  assert.notEqual(repeated.sourceId, activity.sourceId);
  assert.equal(repeated.evidenceGroup, activity.evidenceGroup);
  assert.equal(sandbox.smartLearningBankActivity(profile, { dimension: '阅读理解', minutes: 10, excludeIds: [activity.evidenceGroup] }), null);
});
