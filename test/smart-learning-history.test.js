'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { combineSpeaking, normalizeChivox } = require('../server/services/speaking-assessment');

const source = fs.readFileSync(path.resolve(__dirname, '../js/app/56-smart-learning-history.js'), 'utf8');
const english = { goal: '上海高考英语达到 130 分' };
const at = Date.parse('2026-07-19T07:00:00Z');

function harness(settings = {}, other = {}) {
  const state = { user: 'learner-a', loggedIn: true, reads: [], writes: 0 };
  const cache = new Map([['ai_en_cache_owner', state.user]]);
  const context = vm.createContext({
    currentUser: () => state.user, isAuthed: () => state.loggedIn,
    getSetting(key, fallback) { state.reads.push(key); return settings[key] ?? fallback; },
    localStorage: {
      getItem: key => cache.get(key) ?? null,
      setItem() { state.writes++; }, removeItem() { state.writes++; }
    },
    getWeak() { state.writes++; }, setSetting() { state.writes++; }, apiSave() { state.writes++; },
    ...other
  });
  new vm.Script(source, { filename: '56-smart-learning-history.js' }).runInContext(context);
  const read = (profile = english) => JSON.parse(JSON.stringify(context.smartLearningPriorLearning(profile)));
  return { read, state, cache, context };
}

function dual(overall) {
  return { mode: 'dual', status: 'done', overall, scores: { xfyun: { overall }, chivox: { overall } } };
}

test('非英语目标、未登录、缓存归属不明或账号不一致时不读取历史', () => {
  const { read, state, cache } = harness({ trHistory: [{ score: '9/10' }] });
  for (const profile of [null, {}, { goal: '练习日语口语' }, { goal: '法语 CEFR B1' }, { goal: '语文阅读理解' }]) assert.equal(read(profile), null);
  state.loggedIn = false;
  assert.equal(read(), null);
  state.loggedIn = true;
  cache.delete('ai_en_cache_owner');
  assert.equal(read(), null);
  cache.set('ai_en_cache_owner', 'learner-b');
  assert.equal(read(), null);
  assert.equal(state.reads.length, 0);
  cache.set('ai_en_cache_owner', state.user);
  assert.equal(read({ goal: 'IELTS 7.0' }).results[0].score, 9);
  assert.equal(state.writes, 0);
});

test('读取真实翻译、作文和概要格式，保留有效零分并排除草稿、失败、空分数和越界成绩', () => {
  const { read } = harness({
    trHistory: [
      { status: 'error', score: '0/10' }, { status: 'pending', score: '9/10' },
      { score: false }, { score: '' }, { score: null }, { score: '7/8' }, { score: '11/10' },
      { status: 'done', action: 'submit', t: at, question: '关于气候变化的翻译', feedback: '第三人称单数，注意主谓一致', score: '0/10' }
    ],
    betaWritingVersions: [
      { grade: { score: '草稿' } }, { status: 'error', grade: { score: '90/100' } },
      { timestamp: at, grade: { score: '72/100 — Pass', weaknesses: ['时态切换不自然'] } }
    ],
    gameSummaryHistory: [
      { status: 'unanswered', total: 10 }, { status: 'done', total: 7.5, updatedAt: at, grade: { copyPenalty: 1, grammarPenalty: 0.5 } }
    ]
  });
  const result = read();
  assert.equal(result.results.length, 3);
  assert.equal(result.unscored.trHistory, 7);
  assert.deepEqual(result.results.find(row => row.source === 'trHistory'), {
    source: 'trHistory', skill: '翻译', score: 0, maxScore: 10, at: '2026-07-19',
    feedbackTopics: ['主谓一致', '第三人称单数'], topics: ['环境与生态']
  });
  assert.equal(result.results.find(row => row.source === 'betaWritingVersions').score, 72);
  assert.deepEqual(result.results.find(row => row.source === 'gameSummaryHistory').deductions, ['语法', '连续复用原文']);
});

test('按专项区分原始得分和错题订正，空答不当成概念错误，不对重复作答累加', () => {
  const settings = { gamePracticeHistory: [
    { type: 'reading', exerciseId: 'r1', retryOnly: true, score: 1, maxScore: 1, rows: [{ number: 1, correct: true }] },
    { type: 'reading', exerciseId: 'r1', createdAt: at, score: 1, maxScore: 4, rows: [
      { number: 1, correct: false, response: 'A', note: '细节定位' },
      { number: 2, correct: false, response: 'C', note: '主旨题' },
      { number: 3, correct: false, response: '', note: '拼写' },
      { number: 4, correct: true, response: 'D' }
    ] },
    { type: 'reading', exerciseId: 'r1', score: 0, maxScore: 4 },
    { type: 'listening', score: 14.5, maxScore: 25, createdAt: at },
    { type: 'grammar', score: null, maxScore: 10 }, { type: 'super-reading', score: 4, maxScore: 3 }
  ] };
  const before = JSON.stringify(settings);
  const { read, state } = harness(settings);
  const { results } = read();
  assert.equal(results.length, 2);
  assert.deepEqual(results.find(row => row.skill === '阅读理解'), {
    source: 'gamePracticeHistory', skill: '阅读理解', at: '2026-07-19', score: 1, maxScore: 4,
    remainingErrors: 1, unanswered: 1, feedbackTopics: ['主旨']
  });
  assert.equal(results.find(row => row.skill === '听力理解').score, 14.5);
  assert.equal(JSON.stringify(settings), before);
  assert.equal(state.writes, 0);
});

test('全真模拟只核对对应原卷的已答听力题，口语只计可用双评且最新一答优先', () => {
  const grade = dual(8.5);
  const { read } = harness({
    fullSpeakingExamRuns: [
      { owner: 'learner-b', complete: true, mode: 'listening', listeningId: 'p1', choices: [0, 1, 2, 3] },
      { complete: false, checkpoint: { nextOral: 3 }, recordings: ['paused'] },
      { complete: true, submissionKind: 'partial', recordings: ['partial'] },
      { complete: true, discardedAt: at, recordings: ['discarded'] },
      { complete: true, submittedAt: at, listeningComplete: true, listeningId: 'p1', choices: ['0', 0, null, ''],
        recordings: ['old', 'a', 'a', 'b', 'c', 'd', 'e', 'missing'], scorer: 'dual' }
    ],
    betaSpeakingVersions: [
      ...['paused', 'partial', 'discarded'].map(id => ({ id, grade: dual(10) })),
      { id: 'old', exerciseId: 'task1', timestamp: at - 15, grade: dual(1) },
      { id: 'a', exerciseId: 'task1', timestamp: at, grades: { dual: grade } },
      { id: 'b', exerciseId: 'task2', grade: dual(9.5) },
      { id: 'c', grade: { ...dual(0), scores: { xfyun: { overall: 0, nativeMeta: { is_rejected: 'true' } }, chivox: { overall: 0 } } } },
      { id: 'd', grade: { ...dual(9), scores: { chivox: { overall: 9 } } } },
      { id: 'e', grade: { ...dual(9), status: 'error', retained: true } }
    ],
    gamePracticeHistory: [{ type: 'speaking', score: 8.5, maxScore: 10, grade }]
  }, { window: { SHANGHAI_PRACTICE_BANK: { listening: [
    { id: 'other', questions: [{ answer: 3, options: ['A', 'B', 'C', 'D'] }] },
    { id: 'p1', questions: [0, 1, 2, 3].map(answer => ({ answer, options: ['A', 'B', 'C', 'D'] })) }
  ] } } });
  const result = read();
  assert.equal(result.results.length, 2);
  assert.deepEqual(result.results.find(row => row.skill === '听力理解'), {
    source: 'fullSpeakingExamRuns', skill: '听力理解', scope: '已答且可核对的题数', totalQuestions: 4,
    score: 1, maxScore: 2, at: '2026-07-19'
  });
  assert.deepEqual(result.results.find(row => row.skill === '口语表达'), {
    source: 'fullSpeakingExamRuns', skill: '口语表达', scope: '有效口语题均分', gradedQuestions: 2,
    score: 9, maxScore: 10, at: '2026-07-19'
  });
  assert.equal(result.unscored.speaking, 4);
});

test('拒识、缺引擎、评分失败和无效录音仅标注未计分，不回退到另一份总分', () => {
  const invalid = [
    { overall: 0, nativeMeta: { except_info: '28673' } }, { overall: 0, noSpeech: true },
    { overall: 0, valid: false }, { overall: 0, isRejected: true }, { overall: null }, { overall: 10.1 }
  ];
  const { read } = harness({
    fullSpeakingExamRuns: [{ mode: 'listening', complete: true, listeningId: 'missing', choices: [1, 2], totalScore: 10 }],
    betaSpeakingVersions: [
      ...invalid.map((engine, i) => ({ id: 'r' + i, grade: { ...dual(4), scores: { xfyun: { overall: 8 }, chivox: engine } } })),
      { id: 'failed', grade: { ...dual(5), errors: { chivox: '拒识' } } }, { id: 'missing', score: 10 },
      { id: 'bad', grade: { mode: 'dual', overall: 10, scores: {} } }
    ],
    gamePracticeHistory: [{ type: 'speaking', score: 10, maxScore: 10 }]
  });
  const result = read();
  assert.deepEqual(result.results, []);
  assert.equal(result.unscored.speaking, 9);
  assert.equal(result.unscored.mockListening, 1);
});

test('保留单项练习、完整口语套卷和听说联练的不同来源，合法零分与缺分分开', () => {
  const { read } = harness({
    speakingExamRuns: [{ complete: true, scorer: 'dual', recordings: ['paper'] }],
    speakingCombinedSession: { owner: 'learner-a', stage: 'review', recordings: ['combined'] },
    betaSpeakingVersions: [
      { id: 'paper', grade: dual(0) }, { id: 'combined', grade: dual(8) },
      { id: 'single', grade: { mode: 'chivox', overall: 7, scores: { chivox: { overall: 7 } } } }
    ]
  });
  const rows = read().results;
  assert.equal(rows.length, 3);
  assert.equal(rows.find(row => row.source === 'speakingExamRuns').score, 0);
  assert.equal(rows.find(row => row.source === 'speakingCombinedSession').score, 8);
  assert.equal(rows.find(row => row.source === 'betaSpeakingVersions').score, 7);
  assert.equal(rows.find(row => row.source === 'betaSpeakingVersions').scorer, 'chivox');
  assert.equal(rows.find(row => row.source === 'betaSpeakingVersions').scope, '旧版单评单题');
});

test('历史双评要求同次两项均有效，按服务端精度核对合分并兼容旧版成绩格式', () => {
  const { context } = harness();
  const score = (grade, mode = 'dual') => context.smartLearningHistorySpeakingGrade({ grades: { [mode]: grade } }, mode);
  const single = { mode: 'xfyun', overall: 9, scores: { xfyun: { overall: 9 } } };
  assert.equal(score(single), null);
  assert.equal(context.smartLearningHistorySpeakingGrade({ grades: { dual: single } }), null);
  assert.equal(score(single, 'xfyun'), 9);
  assert.equal(score(dual(0)), 0);
  const chivox = normalizeChivox({ eof: 1, result: { overall: 85.5, precision: 0.5, rank: 100 } },
    { native: true, profile: 'mock-native' });
  const valid = combineSpeaking('dual', { xfyun: { overall: 8 }, chivox }, {});
  assert.equal(score(valid), 8.3);
  assert.equal(score({ ...valid, overall: '8.3/10', scores: { xfyun: { overall: '8' }, chivox } }), 8.3);
  assert.equal(score(combineSpeaking('chivox', { chivox }, {}), 'chivox'), 8.6);
  assert.equal(score({ mode: 'chivox', overall: 8.55, scores: { chivox } }, 'chivox'), 8.55);
  assert.equal(score({ ...dual(10), scores: { xfyun: { overall: 0 }, chivox: { overall: 2 } } }), null);
  assert.equal(score({ ...valid, overall: 8.2 }), null);
  assert.equal(score({ ...valid, scores: { ...valid.scores, other: { overall: 8.3 } } }), null);
  assert.equal(score({ ...valid, errors: { other: 'timeout' } }), null);
  assert.equal(score({ ...valid, status: 'error', retained: true }), null);
  for (const flag of [
    { nativeMeta: { isRefused: '1' } }, { is_refused: true }, { details: { tips: [{ reason: 'no valid speech' }] } },
    { nativeMeta: { info: { tipId: 10010 } } }, { errors: { request: 'timeout' } }
  ]) {
    assert.equal(score({ ...valid, scores: { ...valid.scores, chivox: { ...chivox, ...flag } } }), null);
  }
});

test('旧版联练只取同一评分方式的均分，优先有效双评，旧单评仍注明来源', () => {
  const single = { mode: 'chivox', overall: 9, scores: { chivox: { overall: 9 } } };
  const { read } = harness({
    speakingCombinedSession: { stage: 'review', recordings: ['a', 'b', 'c'] },
    speakingExamRuns: [{ complete: true, scorer: 'chivox', recordings: ['legacy'] }],
    betaSpeakingVersions: [
      { id: 'a', grade: dual(0) }, { id: 'b', grade: single }, { id: 'c', grades: { dual: dual(8) } },
      { id: 'legacy', grades: { chivox: single } }
    ]
  });
  const rows = read().results;
  const combined = rows.find(row => row.source === 'speakingCombinedSession');
  assert.equal(combined.gradedQuestions, 2);
  assert.equal(combined.score, 4);
  const old = rows.find(row => row.source === 'speakingExamRuns');
  assert.equal(old.score, 9);
  assert.equal(old.scorer, 'chivox');
  assert.equal(old.scope, '旧版单评题均分');
});

test('精读、生词和查词是学习线索，错点只取未归档标签。摘要不传身份、录音、原文、笔记、识别结果或自由文本', () => {
  const secret = 'private-identity-learner-a@example.invalid';
  const text = secret.repeat(400);
  const { read, cache, state } = harness({
    trHistory: [{ score: '8/10', question: text, feedback: text, feedbackHtml: text, userAnswer: text, ref: text }],
    betaSpeakingVersions: [{ id: secret, grade: { ...dual(8), transcript: text }, audio: text, transcript: text }],
    dictHistory: [{ text: 'climate ' + secret, feedback: text }, { owner: 'learner-b', text: 'robotics' }]
  }, { readingState: {
    article: { id: secret, title: 'AI and the Future of Work ' + secret, paragraphs: [text] },
    highlights: [{ text, note: text }], history: [{ id: secret, updatedAt: at }]
  } });
  cache.set('ai_en_vocab', JSON.stringify([
    { word: secret, senses: [{ focus: true, text }] }, { word: 'learn', senses: [{ unknown: true }] },
    { owner: 'learner-b', word: 'ignore', senses: [{ unknown: true }] }
  ]));
  cache.set('ai_en_weak', JSON.stringify({
    ['grammar|主谓一致' + secret]: { count: 5, suggestion: text },
    archived: { category: '语法', point: '定语从句', count: 10, archived: true },
    other: { owner: 'learner-b', point: '介词', count: 30 }
  }));
  const result = read();
  assert.deepEqual(result.weakPoints, [{ category: '语法', point: '主谓一致', count: 5 }]);
  assert.deepEqual(result.studySignals.reading, { source: '精读', highlights: 1, topics: ['科技'], openedAt: '2026-07-19' });
  assert.deepEqual(result.studySignals.vocabulary, { source: '生词本', saved: 2, sampled: 2, markedUnknown: 1, markedFocus: 1 });
  assert.deepEqual(result.studySignals.dictionary, { source: '查词历史', recentLookups: 1, topics: ['环境与生态'] });
  assert.equal(state.writes, 0);
  const json = JSON.stringify(result);
  assert.doesNotMatch(json, /learner-|private-identity|transcript|feedbackHtml|example\.invalid|audio/);
  assert.ok(json.length < 1200);
});

test('切换账号时忽略旧阅读状态，账号在读取中改变时丢弃整份摘要', () => {
  const { read, state, cache, context } = harness({}, { readingState: { article: { title: 'Climate' } } });
  assert.ok(read().studySignals.reading);
  state.user = 'learner-b';
  cache.set('ai_en_cache_owner', state.user);
  assert.equal(read(), null);
  context.getSetting = key => {
    if (key === 'trHistory') { state.user = 'learner-c'; return [{ score: '8/10' }]; }
    return null;
  };
  assert.equal(read(), null);
});

test('空环境、损坏记录和不可用缓存安全降级，支持仅注入设置读取函数的 VM', () => {
  const context = vm.createContext({});
  new vm.Script(source).runInContext(context);
  assert.equal(context.smartLearningPriorLearning(english), null);
  context.currentUser = () => 'a';
  context.getSetting = key => key === 'trHistory' ? [{ score: 8 }] : null;
  assert.equal(context.smartLearningPriorLearning(english).results[0].score, 8);
  const { read, cache } = harness({ trHistory: {}, gamePracticeHistory: [null, 1, false], betaWritingVersions: [null] });
  cache.set('ai_en_weak', '{');
  cache.set('ai_en_vocab', '{}');
  assert.equal(read(), null);
});

test('整份空答没有能力证据，缺分或拒识可回看更早的有效成绩，日期仍取原作答', () => {
  const { read } = harness({
    gamePracticeHistory: [
      { type: 'grammar', createdAt: at, score: 0, maxScore: 2, rows: [
        { response: '  ', correct: false }, { response: null, correct: false }
      ] }
    ],
    fullSpeakingExamRuns: [
      { complete: true, mode: 'speaking', timestamp: at, scorer: 'dual', recordings: ['new', 'invalid'] },
      { complete: true, mode: 'speaking', timestamp: at - 86400000, scorer: 'dual', recordings: ['old'] }
    ],
    betaSpeakingVersions: [
      { id: 'new', grade: { ...dual(0), refused: true } },
      { id: 'invalid', grade: { ...dual(0), scores: { xfyun: { overall: 0 }, chivox: { overall: 0, details: { tips: ['no valid speech'] } } } } },
      { id: 'old', grade: dual(7.5) }
    ]
  });
  const summary = read();
  assert.equal(summary.results.length, 1);
  assert.equal(summary.results[0].at, '2026-07-18');
  assert.equal(summary.results[0].score, 7.5);
  assert.deepEqual(summary.unscored, { gamePracticeHistory: 1, speaking: 2 });
});

test('词汇复习阶段与错点次数保留原始含义，重复标签不合计出错次数', () => {
  const { read, cache } = harness({ ankiVocabPhase: { read: { p: 1, s: 0 }, draft: { p: 2, s: 3 } } });
  cache.set('ai_en_vocab', JSON.stringify([{ word: 'Read' }, { word: 'draft' }, { word: 'new' }]));
  cache.set('ai_en_weak', JSON.stringify({
    a: { category: 'grammar', point: '过去时态', count: 2 },
    b: { category: 'grammar', point: '时态变化', count: 5 },
    c: { category: 'grammar', point: '主谓一致', count: 4 }
  }));
  const summary = read();
  assert.deepEqual(summary.results, []);
  assert.deepEqual(summary.weakPoints.map(point => [point.point, point.count]), [['时态', 5], ['主谓一致', 4]]);
  assert.equal(summary.studySignals.vocabulary.reviewPhase1, 1);
  assert.equal(summary.studySignals.vocabulary.reviewPhase2, 1);
});

test('大批量合成记录输出有界，优先匹配目标，并且每个设置仅取一次', () => {
  const { read, state, cache } = harness({
    gamePracticeHistory: Array.from({ length: 120 }, (_, i) => ({
      type: ['reading', 'listening', 'cloze', 'grammar', 'six-four', 'super-reading', 'eleven-ten'][i % 7],
      score: 1, maxScore: 2, createdAt: at, rows: [{ number: 1, response: 'A', correct: false, note: '细节与主旨' }]
    })),
    trHistory: Array.from({ length: 100 }, () => ({ score: '6/10', t: at, feedbackHtml: 'x'.repeat(1000) })),
    betaSpeakingVersions: Array.from({ length: 70 }, (_, i) => ({ id: 'item-' + i, grade: dual(8), audio: 'x'.repeat(1000) })),
    gameSummaryHistory: [{ status: 'done', total: 7, updatedAt: at }],
    betaWritingVersions: [{ timestamp: at - 86400000, grade: { score: '85/100' } }]
  });
  cache.set('ai_en_vocab', JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ word: 'word' + i, senses: [{ focus: true }] }))));
  const summary = read({ goal: '用英语写作文' });
  assert.equal(summary.results[0].skill, '书面表达');
  assert.equal(summary.results.length, 10);
  assert.equal(summary.studySignals.vocabulary.sampled, 50);
  assert.ok(JSON.stringify(summary).length < 2400);
  assert.equal(state.reads.length, new Set(state.reads).size);
  assert.equal(state.writes, 0);
});
