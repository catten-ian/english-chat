'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

test('Baoshan simulation checks trial, records every timed task and saves each answer', async () => {
  const trace = [];
  const stage = { innerHTML: '', insertAdjacentHTML() {}, querySelector() { return null; } };
  const status = {};
  const start = {};
  const panel = { querySelector: () => stage };
  const nodes = new Map([
    ['[data-action="speaking-exam"]', start], ['[data-speaking-panel]', panel], ['[data-speaking-status]', status]
  ]);
  const recording = new Blob(['recording'], { type: 'audio/webm' });
  const actions = new Set(['speaking-record', 'speaking-grade']);
  const context = vm.createContext({
    window: { addEventListener() {}, AudioContext: class {
      state = 'running';
      async resume() { trace.push('unlock'); }
      async close() { trace.push('close'); }
    } },
    navigator: { mediaDevices: { async getUserMedia() {
      trace.push('mic');
      return { getTracks: () => [{ stop() { trace.push('mic stop'); } }] };
    } } },
    MediaRecorder: class {}, registerAction(name) {
      assert.ok(!actions.has(name), 'Duplicate action: ' + name);
      actions.add(name);
    }, currentUser: () => 'test', betaRevisionId: () => 'run',
    esc: String, EXAM_IMAGE_MARKER: /\[\[exam-image:[^\]]+\]\]/g, AbortController, recording, trace,
    examRoot: { isConnected: true, querySelector: selector => nodes.get(selector) || null }
  });
  for (const file of ['js/shanghai-practice-bank.js', 'js/speaking-paper-bank.js', 'js/app/46-speaking.js']) {
    vm.runInContext(readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  assert.ok(actions.has('speaking-grade-answer'));
  assert.ok(actions.has('speaking-scorer'));
  const view = vm.runInContext(`
    playSpeakingClips = async (view, clips) => { trace.push(['play', ...clips.filter(Boolean).map(clip => clip.file)]); };
    speakingPromptMarkup = () => '';
    speakingCue = () => { trace.push('cue'); };
    speakingClock = async (view, label, seconds) => { trace.push([label, seconds]); };
    speakingCapture = (stream, signal, ms) => { trace.push(['record', ms]); return { result: Promise.resolve(recording) }; };
    storeSpeakingAnswer = async (view, task, blob) => ({ task, blob, row: { audio: true, id: task.id } });
    saveSpeakingExamRun = view => { trace.push(['saved', view.answers.length]); };
    renderSpeakingExamReview = (view, failure) => { trace.push(['review', failure, view.answers.length]); };
    speakingView = { root: examRoot, paper: speakingPaperTasks(window.SHANGHAI_PRACTICE_BANK.speaking),
      owner: 'test', controller: new AbortController(), answers: [], scorer: 'dual' };
  `, context);
  assert.equal(view.paper.length, 12);
  for (const task of view.paper) {
    assert.ok(task.references.length, task.title);
    for (const clip of [task.intro, ...task.audio].filter(Boolean)) assert.ok(existsSync(path.join(root, clip.file)), clip.file);
  }
  await vm.runInContext('startSpeakingExam(speakingView)', context);
  assert.deepEqual(trace, []);
  view.micChecked = true;
  await vm.runInContext('startSpeakingExam(speakingView)', context);
  assert.deepEqual(trace.slice(0, 2), ['unlock', 'mic']);
  assert.deepEqual(trace.filter(event => event[0] === 'record').map(event => event[1]),
    [15000, 15000, 30000, 20000, 20000, 60000, 5000, 5000, 5000, 5000, 30000, 60000]);
  assert.deepEqual(trace.filter(event => event[0] === 'saved').map(event => event[1]),
    Array.from({ length: 12 }, (_, index) => index + 1));
  assert.deepEqual(structuredClone(trace.slice(-3)), ['mic stop', 'close', ['review', '', 12]]);
});

test('speaking UI keeps the target prompt prominent and exposes scoped full-exam modes', () => {
  const app = readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8');
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const combined = readFileSync(path.join(root, 'js/app/49-speaking-combined.js'), 'utf8');
  const css = readFileSync(path.join(root, 'css/style.css'), 'utf8');
  const settings = readFileSync(path.join(root, 'js/app/12-settings.js'), 'utf8');
  const server = readFileSync(path.join(root, 'server/app.js'), 'utf8');
  const staticRoutes = readFileSync(path.join(root, 'server/routes/static.js'), 'utf8');
  assert.match(app, /qg-speaking-target/);
  assert.match(app, /统一评分（整套）/);
  assert.match(app, /speaking-exam-pause/);
  assert.match(app, /speaking-exam-skip-rest/);
  assert.match(app, /queueSpeakingExamGrade/);
  assert.match(app, /speakingSyncRecordings/);
  assert.match(combined, /听力＋口语整套/);
  assert.match(combined, /speakingCombinedSession/);
  assert.match(combined, /speaking-combined-start/);
  assert.match(combined, /speaking-combined-exit/);
  assert.match(combined, /speakingInterruptionSummary/);
  assert.match(settings, /setSpeakingSyncRecordings/);
  assert.match(server, /api\/speaking\/recording/);
  assert.match(full, /mode === 'listening'/);
  assert.match(full, /mode === 'speaking'/);
  assert.match(full, /mode: setup\.mode/);
  assert.match(full, /interruptionCount/);
  assert.match(full, /lastExitAt/);
  assert.match(full, /paperId: view\.paperId \|\| selectedPaperId/);
  assert.match(full, /run\.paperId/);
  assert.match(full, /speaking-review\.html\?version=/);
  assert.match(combined, /speakingFullExamHistoryMarkup/);
  assert.match(staticRoutes, /speaking-review\.html/);
  assert.match(css, /\.qg-speaking-target/);
  assert.ok(existsSync(path.join(root, 'speaking-review.html')));
  assert.ok(existsSync(path.join(root, 'js/speaking-review.js')));
  assert.ok(existsSync(path.join(root, 'css/speaking-review.css')));
});

test('2027 supplied official media are present without zero-byte files', () => {
  const folder = path.join(root, 'img/exam-assets/shanghai-2027-1');
  const files = [];
  const visit = dir => {
    for (const entry of require('node:fs').readdirSync(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(target);
      else files.push(target);
    }
  };
  visit(folder);
  assert.ok(files.filter(file => file.endsWith('.mp4')).length >= 10);
  assert.ok(files.filter(file => file.endsWith('.mp3')).length >= 48);
  assert.ok(files.every(file => require('node:fs').statSync(file).size > 0), 'all imported official media must be non-empty');
});

test('full-exam trial waveform accumulates from left to right', () => {
  const source = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  assert.match(source, /fixed bin represents one horizontal time slice/);
  assert.match(source, /const maxBins = Math\.max\(1, wave\.width\)/);
  assert.match(source, /Math\.floor\(progress \* maxBins\)/);
  assert.match(source, /for \(let index = 0; index <= bin; index\+\+\)/);
  assert.doesNotMatch(source, /history\.splice\(/);
});

test('failed dual-provider assessments persist both provider errors on the linked answer row', async () => {
  const saved = [];
  const view = {
    root: { isConnected: true, querySelector() { return null; } }, owner: 'test', scorer: 'dual',
    answers: [],
    answer: {
      blob: { size: 1024 },
      task: { id: 'speaking:task-1', groupId: 'speaking:group-1', references: ['A reference sentence.'], scenario: 'Read a sentence.' },
      row: { id: 'row-1', exerciseId: 'speaking:task-1', transcript: 'Saved transcript' }
    }
  };
  view.task = view.answer.task;
  view.answers.push(view.answer);
  const context = vm.createContext({
    window: { addEventListener() {} }, navigator: {}, AbortSignal,
    document: { addEventListener() {}, querySelector() { return null; } },
    currentUser: () => 'test', isAuthed: () => true, registerAction() {}, esc: String, authHeaders: () => ({}),
    FileReader: class { readAsDataURL() { this.result = 'data:audio/wav;base64,ZmFrZQ=='; this.onload(); } },
    apiFetch: async () => ({ ok: false, async json() { return { error: '讯飞评测尚未配置；驰声评测尚未配置', grade: {
      mode: 'dual', overall: null, scores: {}, errors: { xfyun: '讯飞评测尚未配置', chivox: '驰声评测尚未配置' }
    } }; } })
  });
  vm.runInContext(readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8'), context);
  context.speakingWav = async blob => blob;
  context.betaSpeakingRows = () => saved;
  context.saveBetaSpeakingVersion = row => { saved.splice(0, saved.length, row); };
  context.testView = view;
  vm.runInContext('speakingView = testView', context);
  await vm.runInContext('gradeSpeakingAnswer(speakingView, speakingView.answer)', context);
  assert.equal(saved[0].gradeStatus, 'error');
  assert.equal(saved[0].grades.dual.errors.xfyun, '讯飞评测尚未配置');
  assert.equal(saved[0].grades.dual.errors.chivox, '驰声评测尚未配置');
  assert.match(saved[0].gradeError, /讯飞评测尚未配置/);
  assert.match(saved[0].gradeError, /驰声评测尚未配置/);
  assert.equal(saved[0].transcript, 'Saved transcript');
});

test('2027 recorded listening follows official composite preview, answer lock, marking and review pages', () => {
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const bank = readFileSync(path.join(root, 'js/shanghai-2027-exam.js'), 'utf8');
  assert.match(full, /view\.listeningPages = isA \? pagesA : pagesB/);
  assert.match(full, /view\.listeningMode = 'preview'/);
  assert.match(full, /view\.listeningMode = 'mark'/);
  assert.match(full, /view\.listeningMode = 'review'/);
  assert.match(full, /live\.listeningPages\.findIndex\(entry => index >= entry\.from && index < entry\.to\)/);
  assert.match(full, /setPageTurning\(view, false\)/);
  assert.match(full, /setPageTurning\(view, true\)/);
  assert.match(full, /data-oral-question/);
  assert.match(full, /recordedListeningQuestionLocked\(view\.listeningMode, index, view\.activeListeningQuestion\)/);
  assert.match(bank, /listeningDirectionsA:/);
  assert.match(bank, /listeningDirectionsB:/);
  assert.match(bank, /Now you have 40 seconds to read all the choices on the screen\./);
  assert.match(bank, /preview: index === 2 \? 40 : 30/);
  const scoring = readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8');
  const review = readFileSync(path.join(root, 'js/speaking-review.js'), 'utf8');
  assert.match(scoring, /persistSpeakingGrade\(answer, scorer, failedGrade, 'error', job\.error\)/);
  assert.match(scoring, /gradeStatus: status/);
  assert.match(review, /ai_en_setting_betaSpeakingVersions/);
  assert.match(review, /grade\.status === 'error'/);
  const context = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), context);
  const pages = context.recordedListeningPages([
    { from: 0, to: 10, title: 'I-Section A' },
    { from: 10, to: 13, title: 'I-Section B' },
    { from: 13, to: 16, title: 'I-Section B' },
    { from: 16, to: 20, title: 'I-Section B' }
  ]);
  assert.deepEqual(pages.map(page => [page.from, page.to]), [[0, 5], [5, 10], [10, 13], [13, 16], [16, 20]]);
  assert.equal(context.recordedListeningQuestionLocked('preview', 0, 0), true);
  assert.equal(context.recordedListeningQuestionLocked('mark', 7, 6), true);
  assert.equal(context.recordedListeningQuestionLocked('mark', 5, 6), false);
  assert.equal(context.recordedListeningNavigationDisabled('mark', 9, { from: 10, to: 13 }), true);
  assert.equal(context.recordedListeningNavigationDisabled('mark', 19, { from: 10, to: 13 }), false);
  assert.equal(context.recordedListeningNavigationDisabled('review', 0, { from: 16, to: 20 }), false);
});
