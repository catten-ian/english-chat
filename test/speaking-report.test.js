'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const reportScript = read('js/speaking-review.js');
const group = { id: 'section-a', paperTitle: '完整口语试卷', title: 'Section A', speakingSection: 'A', timedTasks: [
  { id: 'section-a:1', groupId: 'section-a', title: '第一小题', scenario: 'Read the sentence.', references: ['Read the sentence.'] },
  { id: 'section-a:2', groupId: 'section-a', title: '第二小题', scenario: 'Read another sentence.' }
] };
const listening = { id: 'listening-paper', title: '听力卷', questions: [{ options: ['One', 'Two'], answer: 1 }] };
const bank = { speaking: [group], listening: [listening] };
const paperId = 'speaking-paper:' + encodeURIComponent(group.paperTitle);
const firstRecording = 'recording-first';
const secondRecording = 'recording-second';

function getReportContext(globals = {}) {
  const context = vm.createContext({ document: { querySelector: () => null }, ...globals });
  vm.runInContext(read('js/speaking-paper-bank.js'), context);
  vm.runInContext(reportScript, context);
  return context;
}

test('Baoshan report uses question-specific source excerpts and the same clips as the simulation', () => {
  const context = getReportContext({ window: {} });
  vm.runInContext(read('js/shanghai-practice-bank.js'), context);
  const exam = context.window.SHANGHAI_PRACTICE_BANK.listening.find(row => row.id.endsWith(':4be7cadb24e36781'));
  const entries = exam.questions.map((_, index) => context.listeningReportMaterial(exam, index));
  assert.equal(entries.length, 20);
  assert.ok(entries.every(item => item.audio.startsWith(exam.audioFile + '#t=') && item.question && item.transcript));
  assert.match(entries[0].audio, /#t=38\.8,55\.5$/);
  assert.match(entries[0].transcript, /track animals in the forest/);
  assert.doesNotMatch(entries[0].transcript, /study group/);
  assert.equal(entries[10].passageAudio, entries[12].passageAudio);
  assert.equal(entries[10].transcript, entries[12].transcript);
  assert.notEqual(entries[10].passageAudio, entries[13].passageAudio);
  assert.doesNotMatch(entries[10].transcript, /Now listen again|11\. What/);
  assert.match(entries[19].audio, /#t=935\.15$/);
  assert.equal(entries[19].question, 'What are the speakers mainly talking about?');
  assert.equal(context.listeningReportMaterial(listening, 0).audio, undefined);
});

test('listening report only labels source-matched AI quotations as evidence', () => {
  const { reportListeningEvidence } = getReportContext();
  const transcript = 'W: The store’s hours have changed.\nIt closes at four.';
  assert.equal(reportListeningEvidence("store's hours have changed. It closes", transcript), "store's hours have changed. It closes");
  assert.equal(reportListeningEvidence('It closes at five.', transcript), '');
  assert.equal(reportListeningEvidence('It closes at four.', undefined), '');
});

test('report removes old reference alignments from both transcript and score evidence', () => {
  const { reportRecognizedAnswer, reportScoreEvidence } = getReportContext();
  const grade = { mode: 'dual', overall: 8, transcript: 'Unspoken reference', scores: {
    xfyun: { overall: 8, transcript: 'Unspoken reference' }, chivox: { overall: 8, transcript: 'Actually spoken' }
  } };
  assert.equal(reportRecognizedAnswer(grade).text, 'Actually spoken');
  assert.equal(reportRecognizedAnswer({ mode: 'xfyun', transcript: 'Unspoken reference' }), null);
  assert.doesNotMatch(JSON.stringify(reportScoreEvidence(grade, {})), /Unspoken|Actually spoken/);
});

test('word feedback marks only an unambiguous reading position and keeps omitted words silent', () => {
  const context = getReportContext();
  const words = [
    { text: 'Say', score: 4.5, scoreMax: 5, startMs: 100, endMs: 300 },
    { text: 'well', flags: { dp_message: '32' }, startMs: 350, endMs: 420 },
    { text: 'it', flags: { dp_message: '16' }, startMs: 450, endMs: 650 },
    { text: 'again', score: 3, scoreMax: 5, startMs: 700, endMs: 925, syllables: [{ text: 'gen', score: 2, scoreMax: 5,
      flags: { serr_msg: '1' }, startMs: 790, endMs: 925, phones: [{ text: 'g', startMs: 795, endMs: 817, nativeScores: { gwpp: -0.12 } }] }] }
  ];
  const text = 'Say it again.';
  const markup = context.speakingScoreWordMarkup(text, words, 'xfyun', String, true);
  assert.match(markup, /data-score-start="0\.1" data-score-end="0\.3"[^>]*>Say<\/button>/);
  assert.match(markup, /讯飞 · it · 漏读">it<\/mark>/);
  assert.doesNotMatch(markup, /well/);
  assert.doesNotMatch(context.speakingScoreWordMarkup('Say it again. Say it again.', words, 'xfyun', String, true), /<mark/);
  const details = context.speakingEngineEvidenceMarkup('xfyun', { words, nativeScores: { standard_score: 4.3 } }, String, true);
  assert.match(details, /标准度[\s\S]*增读[\s\S]*漏读[\s\S]*音节读错[\s\S]*gwpp -0.12/);
  assert.match(details, /data-score-start="0\.795" data-score-end="0\.817"/);
});

test('Chivox inclusive character offsets mark the exact contracted word and preserve its playback time', () => {
  const { speakingScoreWordMarkup } = getReportContext();
  const text = "I agree. Her performance was wonderful.";
  const words = [
    { text: 'i', textStartIndex: 0, textEndIndex: 0, startMs: 40, endMs: 240, score: 100, scoreMax: 100 },
    { text: 'agree', textStartIndex: 2, textEndIndex: 6, startMs: 240, endMs: 760, score: 89, scoreMax: 100 },
    { text: 'her', textStartIndex: 9, textEndIndex: 11, startMs: 800, endMs: 1000, score: 100, scoreMax: 100 },
    { text: 'performance', textStartIndex: 13, textEndIndex: 23, startMs: 1000, endMs: 1540, score: 99, scoreMax: 100 },
    { text: 'was', textStartIndex: 25, textEndIndex: 27, startMs: 1540, endMs: 1720, score: 100, scoreMax: 100 },
    { text: 'wonderful', textStartIndex: 29, textEndIndex: 37, startMs: 1720, endMs: 2420, score: 100, scoreMax: 100 }
  ];
  const markup = speakingScoreWordMarkup(text, words, 'chivox', String, true);
  assert.equal((markup.match(/<mark /g) || []).length, 6);
  assert.match(markup, /data-score-start="0\.24" data-score-end="0\.76"[^>]*>agree<\/button>/);
  assert.match(markup, /data-score-start="1\.72" data-score-end="2\.42"[^>]*>wonderful<\/button>/);
});

test('report selects the original mock, paper, combined, and single records by ID', () => {
  const { speakingReportRecords, speakingReportSelection, speakingReportRunStatus } = getReportContext();
  const data = {
    fullSpeakingExamRuns: [{ id: 'mock-exam-id', listeningId: listening.id, paperId, recordings: [firstRecording], choices: [0] }],
    speakingExamRuns: [{ id: 'old-paper-id', recordings: [firstRecording] }, { id: 'new-paper-id', paperId, recordings: [] }],
    speakingCombinedSession: { id: 'combined-exam-id', owner: 'student', stage: 'review', listeningId: listening.id,
      speakingId: group.id, recordings: [secondRecording, secondRecording], listeningChoices: ['1', '', null, 'wrong'] },
    betaSpeakingVersions: [
      { id: firstRecording, timestamp: 100, exerciseId: 'section-a:1', audio: true },
      { id: secondRecording, timestamp: 200, exerciseId: 'section-a:2', audio: true },
      { id: 'standalone-recording', timestamp: 300, exerciseId: 'section-a:1', audio: true },
      { id: 'another-student-recording', exerciseId: 'section-a:2', owner: 'someone-else', audio: true }
    ]
  };
  const { runs, revisions } = speakingReportRecords(data, {}, 'student');
  const get = id => runs.find(row => row.id === id);
  const selection = id => speakingReportSelection(bank, get(id), revisions);
  assert.equal(get('mock-exam-id').source, 'mock');
  assert.equal(selection('mock-exam-id').listening, listening);
  assert.equal(selection('old-paper-id').tasks.length, 2);
  assert.equal(selection('new-paper-id').title, group.paperTitle);
  assert.equal(selection('new-paper-id').answers.length, 0);
  assert.equal(selection('new-paper-id').listening, null);
  assert.equal(selection('combined-exam-id').answers[0].id, secondRecording);
  assert.equal(selection('combined-exam-id').tasks.length, 2);
  assert.deepEqual(Array.from(get('combined-exam-id').choices), [1, null, null, null]);
  assert.deepEqual(Array.from(get('combined-exam-id').recordings), [secondRecording]);
  assert.equal(get(firstRecording).linkedToRun, true);
  assert.equal(get(secondRecording).linkedToRun, true);
  assert.equal(get('standalone-recording').linkedToRun, false);
  assert.equal(selection(secondRecording).tasks.length, 1);
  assert.equal(selection(secondRecording).tasks[0].id, 'section-a:2');
  assert.equal(get('another-student-recording'), undefined);
  assert.equal(speakingReportRecords(data, {}, 'someone-else').runs.some(row => row.id === 'combined-exam-id'), false);
  assert.equal(speakingReportRunStatus({ source: 'mock', complete: false, abandonedAt: 42 }), '未完成（已另开新作答）');
});

test('report listening accuracy uses attempted questions and keeps the full paper denominator visible', () => {
  const { speakingReportListeningSummary } = getReportContext();
  const questions = [{ answer: 1 }, { answer: 0 }, { answer: 2 }];
  assert.deepEqual({ ...speakingReportListeningSummary(questions, [1, null, 0]) },
    { total: 3, attempted: 2, correct: 1, accuracy: 33 });
  assert.deepEqual({ ...speakingReportListeningSummary(questions, []) },
    { total: 3, attempted: 0, correct: 0, accuracy: null });
});

test('mock report keeps abandoned and partial submissions, labels them, and omits discarded runs', () => {
  const { speakingReportRecords, speakingReportRunStatus, speakingReportSelection } = getReportContext();
  const data = { fullSpeakingExamRuns: [
    { id: 'abandoned-run', timestamp: 300, paperId, recordings: [firstRecording], complete: false, abandonedAt: 320 },
    { id: 'partial-run', timestamp: 200, paperId, recordings: [secondRecording], complete: true, submissionKind: 'partial' },
    { id: 'discarded-run', timestamp: 100, paperId, recordings: [], complete: false, discardedAt: 150 },
    { id: 'active-run', timestamp: 400, paperId, recordings: [], complete: false, checkpoint: { nextOral: 1 } }
  ], betaSpeakingVersions: [{ id: firstRecording, timestamp: 330, exerciseId: 'section-a:1', audio: true,
    grade: { mode: 'dual', overall: 8.6 }, grades: { dual: { mode: 'dual', overall: 8.6 } } }] };
  const { runs } = speakingReportRecords(data, {}, 'student');
  assert.ok(runs.some(row => row.id === 'active-run'));
  assert.ok(runs.some(row => row.id === 'abandoned-run'));
  assert.ok(runs.some(row => row.id === 'partial-run'));
  assert.equal(runs.some(row => row.id === 'discarded-run'), false);
  const get = id => runs.find(row => row.id === id);
  assert.equal(speakingReportRunStatus(get('abandoned-run')), '未完成（已另开新作答）');
  assert.equal(speakingReportRunStatus(get('partial-run')), '中途交卷');
  assert.equal(speakingReportRunStatus(get('active-run')), '已保存进度');
  assert.equal(get('abandoned-run').recordings[0], firstRecording);
  assert.equal(get('partial-run').recordings[0], secondRecording);
  assert.equal(get('discarded-run'), undefined);
  const abandonedReport = speakingReportSelection(bank, get('abandoned-run'), speakingReportRecords(data, {}, 'student').revisions);
  assert.equal(abandonedReport.answers[0].grades.dual.overall, 8.6,
    'the old incomplete run still resolves a later grade saved against its original recording ID');
});

test('a cross-tab scoring update keeps the latest local revision and earlier engine scores', () => {
  const { speakingReportRecords } = getReportContext();
  const make = (score, scorer) => ({ betaSpeakingVersions: [{ id: firstRecording, exerciseId: 'section-a:1', audio: true,
    grade: { mode: scorer, overall: score }, grades: { [scorer]: { overall: score } } }] });
  const server = make(7, 'xfyun');
  const local = make(8, 'chivox');
  const report = speakingReportRecords(local, server, 'student', 'betaSpeakingVersions');
  assert.equal(report.revisions[0].grade.mode, 'chivox');
  assert.equal(report.revisions[0].grades.xfyun.overall, 7);
  assert.equal(report.revisions[0].grades.chivox.overall, 8);
});

test('leaving a resumed combined setup preserves its report recordings and starting again creates a new run', async () => {
  const { window, document } = parseHTML('<html><body><div id="practice"></div></body></html>');
  const root = document.querySelector('#practice');
  const settings = { speakingCombinedSession: { id: 'combined-exam-id', owner: 'student', timestamp: 100, stage: 'review',
    speakingId: paperId, listeningId: listening.id, listeningChoices: ['1'], recordings: [firstRecording] } };
  const context = getReportContext({ window, root, location: new URL('http://localhost/index.html?version=beta'),
    URLSearchParams, AbortController, currentUser: () => 'student', questionBankEntries: key => bank[key],
    getSetting: (key, fallback) => settings[key] ?? fallback, setSetting: (key, value) => { settings[key] = value; },
    registerAction() {}, esc: String, betaRevisionRows: () => [], betaRevisionId: () => 'new-combined-exam-id',
    renderListeningExercise() {} });
  vm.runInContext(read('js/app/46-speaking.js'), context);
  vm.runInContext(read('js/app/49-speaking-combined.js'), context);
  context.renderSpeakingGame(root, { mode: 'combined' });
  assert.ok(root.querySelector('[href="#speaking-report/combined-exam-id"]'));
  root.querySelector('#speakingPreview').pause = () => {};
  context.stopSpeakingPractice();
  assert.deepEqual(Array.from(settings.speakingCombinedSession.recordings), [firstRecording]);
  assert.equal(settings.speakingCombinedSession.id, 'combined-exam-id');
  assert.equal(settings.speakingCombinedSession.listeningChoices[0], '1');

  context.renderSpeakingGame(root, { mode: 'combined' });
  await vm.runInContext('startCombinedPractice(speakingView, true)', context);
  assert.equal(settings.speakingCombinedSession.id, 'new-combined-exam-id');
  assert.equal(settings.speakingCombinedSession.recordings.length, 0);
  assert.equal(settings.speakingCombinedSession.listeningChoices.length, 0);
});

test('standalone report analyzes the saved answer, preserves vocabulary, and clears on account change', async () => {
  const { window, document, Event } = parseHTML(read('speaking-review.html'));
  const cache = new Map();
  const localStorage = { getItem: key => cache.get(key) ?? null, setItem: (key, value) => cache.set(key, value) };
  const settings = { speakingExamRuns: [{ id: 'ordinary-run', paperId, recordings: [firstRecording] }],
    betaSpeakingVersions: [{ id: firstRecording, exerciseId: 'section-a:1', audio: true, serverAudio: true, transcript: 'Student transcript',
      grade: { mode: 'chivox', overall: 8.2, transcript: 'Student transcript' } }] };
  const requests = [];
  let vocabSyncWorks = false;
  let recordingStatus = 503;
  let analyzedAnswer;
  const responses = { '/api/auth/me': { username: 'student' }, '/api/db/settings': settings,
    '/api/db/vocab': [{ word: 'previous word' }], '/api/proxy/chat': { choices: [{ message: { content: JSON.stringify({
      title: '本题讲解', explanation: '复习录音中的动词', vocabulary: [{ word: 'read aloud', meaning: '朗读' }]
    }) } }] } };
  const realRoot = document.querySelector('main');
  // Evaluate with a separate startup document so the test controls mount timing.
  const testDocument = { querySelector: () => null, querySelectorAll: document.querySelectorAll.bind(document),
    addEventListener: document.addEventListener.bind(document), createElement: document.createElement.bind(document), baseURI: 'http://localhost/' };
  const checkpoint = getReportContext({ window, document: testDocument,
    location: new URL('http://localhost/speaking-review.html?version=beta&run=ordinary-run'),
    history: { replaceState: () => {} }, URL, URLSearchParams, AbortController, AbortSignal, CSS: { escape: String },
    currentUser: () => 'student', isAuthed: () => true, authHeaders: () => ({ Authorization: 'test' }),
    apiFetch: async (req, init) => {
      requests.push(req);
      if (req === '/api/speaking/recording/' + firstRecording) {
        return { ok: recordingStatus === 200, status: recordingStatus, blob: async () => new Blob(['test audio'], { type: 'audio/wav' }) };
      }
      assert.ok(Object.hasOwn(responses, req));
      if (req === '/api/proxy/chat') analyzedAnswer = JSON.parse(JSON.parse(init.body).messages[1].content);
      return { ok: true, json: async () => responses[req] };
    },
    ensureCacheOwner: user => localStorage.setItem('ai_en_cache_owner', user), localStorage,
    readLocalCache: key => localStorage.getItem(key),
    writeLocalCache: (key, value) => localStorage.setItem(key, value),
    getVocab: () => JSON.parse(localStorage.getItem('ai_en_vocab') || '[]'),
    saveVocab: async words => {
      localStorage.setItem('ai_en_vocab', JSON.stringify(words));
      return vocabSyncWorks;
    },
    renderImportedExamText: input => input
  });
  window.SHANGHAI_PRACTICE_BANK = bank;
  const view = checkpoint.mountSpeakingReport(realRoot);
  await view.ready;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, ['/api/auth/me', '/api/db/settings', '/api/db/vocab']);
  assert.equal(realRoot.querySelector('#report-paper-name').textContent, group.paperTitle);
  assert.deepEqual(Array.from(realRoot.querySelectorAll('#report-run-select option'), option => option.value), ['ordinary-run']);
  assert.match(realRoot.querySelector('#report-panel').textContent, /评分方式 驰声/);
  realRoot.querySelector('[data-report-tab="speaking"]').dispatchEvent(new Event('click', { bubbles: true }));
  assert.match(realRoot.querySelector('#report-panel').textContent, /回听我的录音/);
  assert.match(realRoot.querySelector('#report-panel').textContent, /8\.2\/10/);
  realRoot.querySelector('[data-explain="speaking"]').dispatchEvent(new Event('click', { bubbles: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(analyzedAnswer.studentTranscript, 'Student transcript');
  assert.equal(analyzedAnswer.studentTranscriptSource, 'chivox');
  assert.equal(analyzedAnswer.score.transcript, undefined);
  assert.match(realRoot.querySelector('[data-ai="speaking-0"]').textContent, /复习录音中的动词/);
  const saved = JSON.parse(cache.get('ai_en_speaking_report_analysis_student'));
  assert.equal(saved[0].key, 'ordinary-run:speaking-0');
  assert.equal(saved[0].result.title, '本题讲解');
  const addWord = realRoot.querySelector('[data-add-vocab]');
  const click = element => element.dispatchEvent(new Event('click', { bubbles: true }));
  const directionDialog = realRoot.querySelector('.report-vocab-direction');
  const chooseDirection = direction => click(directionDialog.querySelector('[data-vocab-direction="' + direction + '"]'));
  click(addWord);
  assert.equal(directionDialog.hasAttribute('open'), true);
  chooseDirection('word-to-meaning');
  assert.equal(addWord.textContent, '正在同步…');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(addWord.textContent, '同步失败，重试');
  assert.equal(addWord.disabled, false);
  vocabSyncWorks = true;
  click(addWord);
  chooseDirection('word-to-meaning');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(addWord.textContent, '已加入生词本');
  assert.equal(addWord.disabled, true);
  const savedVocab = JSON.parse(localStorage.getItem('ai_en_vocab'));
  assert.deepEqual(savedVocab.map(word => word.word), ['read aloud', 'previous word']);
  assert.equal(savedVocab[0].direction, 'word-to-meaning');
  const loadRecording = realRoot.querySelector('[data-load-recording="' + firstRecording + '"]');
  const recordingHost = realRoot.querySelector('[data-recording="' + firstRecording + '"]');
  click(loadRecording);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(recordingHost.textContent, /同步的录音暂时无法载入（HTTP 503），请重试/);
  recordingStatus = 200;
  click(loadRecording);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(recordingHost.querySelector('audio').src, /^blob:/);
  recordingHost.querySelector('audio').pause = () => {};
  const accountChange = new Event('storage');
  accountChange.key = 'ai_en_cache_owner';
  accountChange.newValue = 'different-student';
  window.dispatchEvent(accountChange);
  assert.equal(realRoot.querySelector('#report-app').hidden, true);
  assert.equal(realRoot.querySelector('#report-panel').textContent, '');

  const reopened = checkpoint.mountSpeakingReport(realRoot);
  await reopened.ready;
  click(realRoot.querySelector('[data-report-tab="speaking"]'));
  assert.match(realRoot.querySelector('[data-ai="speaking-0"]').textContent, /复习录音中的动词/);
  assert.equal(requests.filter(req => req === '/api/proxy/chat').length, 1);
  reopened.dispose();

  settings.betaSpeakingVersions[0].updatedAt = 42;
  const rescored = checkpoint.mountSpeakingReport(realRoot);
  await rescored.ready;
  click(realRoot.querySelector('[data-report-tab="speaking"]'));
  assert.equal(realRoot.querySelector('[data-ai="speaking-0"]').textContent, '');
  rescored.dispose();
});
