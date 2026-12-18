'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

test('full-exam captures reject a disconnected source even while the processed track remains live', async () => {
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const app = readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8');
  assert.match(full, /speakingCapture\(captureStream, trial\.controller\.signal, trialSeconds \* 1000, stream\)/);
  assert.match(full, /speakingCapture\(view\.stream, view\.controller\.signal, task\.duration \* 1000, view\.sourceStream\)/);
  class Recorder {
    state = 'inactive';
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.onstop?.(); }
  }
  const sourceTrack = Object.assign(new EventTarget(), { readyState: 'live' });
  const processedTrack = Object.assign(new EventTarget(), { readyState: 'live' });
  const signal = new AbortController().signal;
  const context = vm.createContext({
    MediaRecorder: Recorder, setTimeout, clearTimeout, performance, Blob, signal,
    processed: { getAudioTracks: () => [processedTrack] }, source: { getAudioTracks: () => [sourceTrack] }
  });
  const helperSource = app.slice(app.indexOf('function speakingThrowIfAborted('), app.indexOf('async function speakingWithTimeout('));
  const captureSource = helperSource + app.slice(app.indexOf('function speakingCapture('), app.indexOf('function speakingClock('));
  const capture = vm.runInContext(captureSource + '\nspeakingCapture(processed, signal, 10000, source)', context);
  sourceTrack.readyState = 'ended';
  sourceTrack.dispatchEvent(new Event('ended'));
  await assert.rejects(capture.result, /麦克风连接中断/);
  assert.equal(processedTrack.readyState, 'live');
});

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
    esc: String, EXAM_IMAGE_MARKER: /\[\[exam-image:[^\]]+\]\]/g, AbortController, performance, recording, trace,
    getSetting: (key, fallback) => key === 'speakingAutoLimit' ? true : fallback,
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
    speakingStartCapturePipeline = async (view, stream) => ({ stream, close() {} });
    speakingCapture = (stream, signal, ms) => { trace.push(['record', ms]); return { result: Promise.resolve(recording) }; };
    storeSpeakingAnswer = async (view, task, blob) => ({ task, blob, row: { audio: true, id: task.id } });
    saveSpeakingExamRun = view => { trace.push(['saved', view.answers.length, view.run.complete === true]); };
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
  assert.deepEqual(trace.filter(event => event[0] === 'saved').map(([, count, complete]) => [count, complete]),
    [...Array.from({ length: 12 }, (_, index) => [index + 1, false]), [12, true]]);
  assert.deepEqual(structuredClone(trace.slice(-3)), ['mic stop', 'close', ['review', '', 12]]);
});

test('speaking UI keeps the target prompt prominent and exposes scoped full-exam modes', () => {
  const app = readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8');
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const combined = readFileSync(path.join(root, 'js/app/49-speaking-combined.js'), 'utf8');
  const css = readFileSync(path.join(root, 'css/style.css'), 'utf8');
  const settings = readFileSync(path.join(root, 'js/app/12-settings.js'), 'utf8');
  const server = readFileSync(path.join(root, 'server/routes/registry.js'), 'utf8');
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

test('official video recovery has four staged reloads and cached resources are refreshed only after timed retries', () => {
  const source = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  assert.match(source, /\{ label: '立即重试', reload: 'load' \}/);
  assert.match(source, /\{ label: '下一次界面更新后重试', reload: 'frame' \}/);
  assert.match(source, /\{ label: '1 秒后重试', delay: 1000, reload: 'refresh' \}/);
  assert.match(source, /\{ label: '5 秒后重试', delay: 5000, reload: 'refresh' \}/);
  assert.match(source, /for \(let attempt = 0; attempt <= retries\.length; attempt\+\+\)/);
  assert.match(source, /cache: 'reload'/);
  assert.match(source, /仅重试失败资源/);
  assert.match(source, /for \(let attempt = 0; attempt <= 3; attempt\+\+\)/);
});

test('official 2027 chapter-intro video exposes its duration timer separately from frame retention', () => {
  const bank = readFileSync(path.join(root, 'js/shanghai-2027-exam.js'), 'utf8');
  const runner = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  assert.match(bank, /introVideoHasDuration:\s*index\s*===\s*0/);
  assert.match(runner, /playOralDirections\(view, task\.introVideo, \{ showClock: task\.introVideoHasDuration \}\)/);
  assert.match(runner, /playOralDirections\(view, task\.promptVideo, \{ keepFrame: true, showClock: true \}\)/);
  assert.match(runner, /async function playOralDirections\(view, file, \{ keepFrame = false, showClock = false \} = \{\}\)/);
});

test('full-exam recording persistence returns before optional cloud upload finishes', async () => {
  const saved = [];
  let uploadStarted = false;
  let finishUpload;
  const context = vm.createContext({
    window: { addEventListener() {} }, document: { addEventListener() {}, querySelector() { return null; } },
    navigator: {}, currentUser: () => 'student', betaRevisionId: () => 'row-1',
    betaRevisionBlob: async () => {}, speakingRecordingKey: (_view, id) => id,
    getSetting: () => true, saveBetaSpeakingVersion: row => saved.push({ ...row }),
    registerAction() {}
  });
  vm.runInContext(readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8'), context);
  context.uploadSpeakingRecording = (_view, row) => {
    uploadStarted = true;
    return new Promise(resolve => { finishUpload = () => { row.serverAudio = true; resolve(true); }; });
  };
  context.testView = { owner: 'student' };
  const result = await vm.runInContext(
    "storeSpeakingAnswer(testView, { id: 'task-1' }, { size: 128 })", context
  );
  assert.equal(uploadStarted, true);
  assert.equal(result.row.audio, true);
  assert.equal(result.row.serverAudio, undefined);
  assert.equal(saved.length, 1, 'the local recording reference is saved before upload resolves');

  finishUpload();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.row.serverAudio, true);
  assert.equal(saved.at(-1).serverAudio, true, 'the completed sync state is persisted in the background');
});

test('full-exam trial waveform accumulates from left to right', () => {
  const source = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  assert.match(source, /fixed bin represents one horizontal time slice/);
  assert.match(source, /const maxBins = Math\.max\(1, wave\.width\)/);
  assert.match(source, /Math\.floor\(progress \* maxBins\)/);
  assert.match(source, /for \(let index = 0; index <= bin; index\+\+\)/);
  assert.doesNotMatch(source, /history\.splice\(/);
});

test('full-exam sidebar keeps its official inner frame on narrow screens', () => {
  const css = readFileSync(path.join(root, 'css/speaking-exam.css'), 'utf8');
  const mobile = css.slice(css.lastIndexOf('@media (max-width: 660px)'));
  assert.match(css, /#examination\.page \.exam-controls\.right\s*\{[^}]*align-items:\s*stretch;[^}]*width:\s*202px;[^}]*flex:\s*0 0 202px/s);
  assert.match(css, /#examination\.page \.exam-screen\s*\{[^}]*flex:\s*0 0 auto;[^}]*margin:\s*0/s);
  assert.match(css, /#examination\.page \.exam-student-info\s*\{[^}]*width:\s*100%;[^}]*border-right:\s*0/s);
  assert.match(mobile, /#examination\.page \.panel \.top \{[^}]*flex-direction:\s*row/s);
  assert.match(mobile, /#examination\.page \.panel \.top \.left\.exam-paper \{[^}]*flex:\s*1 1 0/s);
  assert.match(mobile, /#examination\.page \.panel \.top \.right\.exam-controls\s*\{[^}]*width:\s*clamp\(104px, 26vw, 152px\)/s);
  assert.match(mobile, /#examination\.page \.exam-student-info\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*border-right:\s*0/s);
  assert.match(mobile, /#examination\.page \.exam-listening #exam-navigation \{\s*display:\s*block;/);
  assert.match(mobile, /body\.exam-listening #examination\.page \.exam-candidate-info\s*\{[^}]*flex-direction:\s*column/s);
  assert.doesNotMatch(mobile, /#examination\.page \.exam-student-info\s*\{[^}]*display:\s*none/s);
});

test('the Beta trial text wraps and retains the ExamFormal footer icon states', () => {
  const css = readFileSync(path.join(root, 'css/speaking-exam.css'), 'utf8');
  assert.match(css, /flow > \.content\s*\{[^}]*min-width:\s*0;[^}]*background:\s*#dff0ff/s);
  assert.match(css, /flow \.text3\s*\{[^}]*color:\s*#1e60ac;[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css, /flow \.text3:first-child\s*\{[^}]*border-bottom:\s*1px dashed #8fbaea/s);
  assert.match(css, /#exam-content \.container \.flow > \.content p\s*\{\s*margin:\s*0;\s*\}/);
  assert.match(css, /\.exam-listening \.exam-candidate-item:nth-child\(2\)\s*\{\s*padding:\s*0;\s*\}/);
  assert.match(css, /\.exam-indicators \.exam-footer-icon\s*\{[^}]*color:\s*#85b1e4;[^}]*font-size:\s*34px/s);
  assert.match(css, /\.exam-footer-icon\.exam-speaker::before\s*\{\s*content:\s*"\\e64c";\s*\}/);
  assert.match(css, /\.exam-progress\[data-signal="record"\] \.exam-mic,[\s\S]*\.exam-progress\[data-signal="sound"\] \.exam-speaker\s*\{\s*color:\s*#fff;\s*\}/);
  const font = readFileSync(path.join(root, 'img/exam-assets/reference-ui/font_986912_rgn3qhswstn.woff2'));
  assert.equal(font.toString('ascii', 0, 4), 'wOF2');
});

test('recorded listening switches to the compact question sidebar after the opening cue', () => {
  const source = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  assert.match(source, /volumeLabel\.hidden = !\['opening', 'listening', 'listen-intro', 'oral', 'break', 'result'\]\.includes\(stage\)/);
  const start = source.indexOf('async function runRecordedListening(view)');
  const end = source.indexOf('\n  async function recordedRest', start);
  const flow = source.slice(start, end);
  const fullSidebar = flow.indexOf("setScreen('listen-intro', '')");
  const openingCue = flow.indexOf("await playRecordedAudio(view, [latest.cue('beikong/LC_begin')], '')");
  const compactSidebar = flow.indexOf("setScreen('listening', '听力')", openingCue);
  assert.ok(fullSidebar >= 0 && openingCue > fullSidebar && compactSidebar > openingCue);
});

test('starting a new attempt keeps the abandoned checkpoint report and queues its saved answers for grading', () => {
  const support = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), support);
  const paper = [{ id: 'paper:1' }, { id: 'paper:2' }];
  const checkpoint = { version: 1, nextListening: 1, nextOral: 1, nextOralTaskId: 'paper:2' };
  const pending = { id: 'old-run', paperId: 'paper', mode: 'full', listeningId: 'listen', complete: false,
    checkpoint, recordings: ['record-1', 'record-1'] };
  const source = support.speakingExamRestartGradeSource([pending], 'old-run', 'paper', 'full', 'listen', paper, 3);
  assert.equal(source.id, 'old-run');
  assert.deepEqual(Array.from(source.recordings), ['record-1']);
  assert.equal(support.speakingExamRestartGradeSource([{ ...pending, abandonedAt: 20 }], 'old-run',
    'paper', 'full', 'listen', paper, 3), null);
  assert.equal(support.speakingExamRestartGradeSource([{ ...pending, discardedAt: 20 }], 'old-run',
    'paper', 'full', 'listen', paper, 3), null);
  assert.equal(support.speakingExamRestartGradeSource([{ ...pending, complete: true }], 'old-run',
    'paper', 'full', 'listen', paper, 3), null);

  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const setup = full.slice(full.indexOf('function renderSetup()'), full.indexOf('\n  function renderTrial()'));
  assert.match(setup, /!run\.abandonedAt[\s\S]*fullExamCheckpoint\(run/);
  assert.match(setup, /<button id="exam-resume" type="button">继续上次作答<\/button>[\s\S]*<button id="exam-restart" type="button">不接着，重新开始<\/button>/);
  assert.doesNotMatch(setup, /exam-submit-partial/);
  assert.match(setup, /run\.abandonedAt \? ' · 未完成（已另开新作答）'/);

  const start = full.slice(full.indexOf('async function start()'), full.indexOf('\n  async function loadSpeakingExamMedia'));
  assert.match(start, /speakingExamRestartGradeSource\(betaRevisionRows\(historyKey\), setup\.closeRunId/);
  assert.match(start, /abandonedAnswers = await loadStoredAnswers\(view, closeRun\.recordings\)/);
  assert.match(start, /saveRun\(view\);\s*if \(abandonedAnswers\.length\) queueMissingExamGrades\(view, abandonedAnswers, closeRun\.scorer \|\| view\.scorer\)/);

  const save = full.slice(full.indexOf('function saveRun(view)'), full.indexOf('\n  async function loadStoredAnswers'));
  assert.match(save, /item\.id === view\.closeRunId\s*\? \{ \.\.\.item, abandonedAt: savedAt, checkpoint: null, updatedAt: savedAt \}/);
  assert.doesNotMatch(save, /item\.id === view\.closeRunId[\s\S]{0,180}(?:recordings: \[\]|choices: \[\])/);

  const restore = full.slice(full.indexOf('async function restore('), full.indexOf('\n  function queueMissingExamGrades'));
  assert.match(restore, /if \(run\.discardedAt\) return;/);
  assert.match(restore, /view\.answers = await loadStoredAnswers\(view, run\.recordings \|\| \[\]\)/);
  assert.doesNotMatch(restore, /run\.abandonedAt\) return/);
  assert.match(restore, /renderReview\(view, '', Boolean\(run\.checkpoint\)\);\s*queueMissingExamGrades\(view\)/);

  const review = full.slice(full.indexOf('function renderReview('), full.indexOf("content.addEventListener('change'"));
  assert.match(review, /const historicalIncomplete = Boolean\(view\.abandonedAt\)/);
  assert.match(review, /id="exam-grade-all"/);
  assert.match(review, /data-recording|speakingPreview/);
});

test('completed exam restores retry cached not-configured grades once current server credentials exist', () => {
  const support = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), support);
  assert.equal(support.speakingExamGradeNeedsConfigRetry({ overall: null, errors: { xfyun: '讯飞评测尚未配置' } }, {}), true);
  assert.equal(support.speakingExamGradeNeedsConfigRetry({ overall: null, errors: { xfyun: '讯飞未能将录音与题目匹配' } }, {}), false);
  assert.equal(support.speakingExamGradeNeedsConfigRetry({ overall: 8.5, errors: { xfyun: '尚未配置' } }, {}), false);
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const restore = full.slice(full.indexOf('async function restore('), full.indexOf('\n  function queueMissingExamGrades'));
  assert.match(restore, /renderResult\(view\);[\s\S]*speakingExamGradeNeedsConfigRetry[\s\S]*queueMissingExamGrades\(view, staleConfigAnswers\)/);
});

test('dual-provider failures retain saved scores and persist the latest engine errors', async () => {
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
    window: { addEventListener() {} }, navigator: {}, AbortController, DOMException, setTimeout, clearTimeout,
    document: { addEventListener() {}, querySelector() { return null; } },
    currentUser: () => 'test', isAuthed: () => true, registerAction() {}, esc: String, authHeaders: () => ({}),
    FileReader: class { readAsDataURL() { this.result = 'data:audio/wav;base64,ZmFrZQ=='; this.onload(); } },
    apiFetch: async () => ({ ok: false, async json() { return { error: '讯飞评测尚未配置；驰声评测尚未配置', grade: {
      mode: 'dual', overall: null, scores: {}, errors: { xfyun: '讯飞评测尚未配置', chivox: '驰声评测尚未配置' }
    } }; } })
  });
  for (const file of ['js/speaking-paper-bank.js', 'js/app/46-speaking.js']) {
    vm.runInContext(readFileSync(path.join(root, file), 'utf8'), context);
  }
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

  context.persistSpeakingGrade(view.answer, 'dual', {
    overall: 8, scores: { xfyun: { overall: 7.5 }, chivox: { overall: 8.5 } }, errors: {}
  }, 'done', '');
  context.apiFetch = async () => ({ ok: true, async json() { return { grade: {
    mode: 'dual', overall: null, scores: { chivox: { overall: 9.5 } }, errors: { xfyun: '讯飞评测超时' }
  } }; } });
  await vm.runInContext('gradeSpeakingAnswer(speakingView, speakingView.answer)', context);
  const grade = saved[0].grades.dual;
  assert.equal(saved[0].gradeStatus, 'error');
  assert.equal(grade.retained, true);
  assert.equal(grade.overall, 8);
  assert.equal(grade.scores.xfyun.overall, 7.5);
  assert.equal(grade.scores.chivox.overall, 8.5);
  assert.equal(grade.lastAttemptScores.chivox.overall, 9.5);
  assert.equal(grade.errors.xfyun, '讯飞评测超时');
  assert.match(context.renderSpeakingGrade(grade), /保留上一次得分/);
  assert.match(context.renderSpeakingGrade(grade), /讯飞评测超时/);

  const recovered = context.persistSpeakingGrade(view.answer, 'dual', {
    overall: 9, scores: { xfyun: { overall: 8.5 }, chivox: { overall: 9.5 } }, errors: {}
  }, 'done', '');
  assert.equal(recovered.overall, 9);
  assert.equal(recovered.retained, undefined);
  assert.equal(recovered.lastAttemptScores, undefined);
});

test('2027 recorded listening allows early choices and uses the sidebar to review answers', () => {
  const full = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const bank = readFileSync(path.join(root, 'js/shanghai-2027-exam.js'), 'utf8');
  assert.match(full, /view\.listeningPages = isA \? pagesA : pagesB/);
  assert.match(full, /view\.listeningMode = 'preview'/);
  assert.match(full, /view\.listeningMode = 'mark'/);
  assert.match(full, /view\.listeningMode = 'review'/);
  assert.match(full, /live\.listeningPages\.findIndex\(entry => index >= entry\.from && index < entry\.to\)/);
  assert.match(full, /setPageTurning\(view, false\)/);
  assert.match(full, /pageCount > 1 && view.listeningMode !== 'review'/);
  const recordedListening = full.slice(full.indexOf('async function runRecordedListening'), full.indexOf('async function recordedRest'));
  assert.match(recordedListening, /view\.listeningMode = 'mark';\s*if \(previewBlock\) \{\s*view\.listeningStage = 'question';\s*saveRun\(view\);\s*updateListeningNavigation\(view\);\s*await playRecordedAudio\(view, \[latest\.cue\('du'\)\]/);
  assert.match(full, /timer\.value = elapsed/);
  assert.match(full, /mode !== 'speaking' \? '<details><summary>查看听力作答/);
  const css = readFileSync(path.join(root, 'css/speaking-exam.css'), 'utf8');
  assert.match(css, /\.exam-flagged::before \{ background-color: #fab32a; \}/);
  assert.match(full, /data-oral-question/);
  assert.doesNotMatch(full, /recordedListeningQuestionLocked/);
  assert.match(bank, /listeningDirectionsA:/);
  assert.match(bank, /listeningDirectionsB:/);
  assert.match(bank, /Now you have 40 seconds to read all the choices on the screen\./);
  assert.match(bank, /preview: index === 2 \? 40 : 30/);
  const scoring = readFileSync(path.join(root, 'js/app/46-speaking.js'), 'utf8');
  const review = readFileSync(path.join(root, 'js/speaking-review.js'), 'utf8');
  assert.match(scoring, /persistSpeakingGrade\(answer, scorer, failedGrade, 'error', job\.error\)/);
  assert.match(scoring, /gradeStatus: status/);
  assert.match(review, /SPEAKING_REPORT_HISTORY_KEYS/);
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
  assert.equal(context.recordedListeningNavigationDisabled('mark', 9, { from: 10, to: 13 }), false);
  assert.equal(context.recordedListeningNavigationDisabled('preview', 9, { from: 0, to: 10 }), true);
  assert.equal(context.recordedListeningNavigationDisabled('mark', 19, { from: 10, to: 13 }), false);
  assert.equal(context.recordedListeningNavigationDisabled('review', 0, { from: 16, to: 20 }), false);
});

test('exam checkpoints keep finished listening choices and bind the next oral task to the paper', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), ctx);
  const paper = [{ id: 'A:1' }, { id: 'A:2' }];
  const checkpoint = { version: 1, nextListening: 2, nextOral: 1, nextOralTaskId: 'A:2' };
  assert.equal(ctx.fullExamCheckpoint({ checkpoint }, paper, 20), checkpoint);
  assert.equal(ctx.fullExamCheckpoint({ checkpoint, complete: true }, paper, 20), null);
  assert.equal(ctx.fullExamCheckpoint({ checkpoint }, paper.toReversed(), 20), null);
  const view = { choices: [0, 1, 2, 3], nextListening: 2 };
  assert.deepEqual(ctx.fullExamSavedChoices(view), [0, 1, null, null]);
  assert.deepEqual(ctx.fullExamSavedChoices({ ...view, listeningComplete: true }), view.choices);
  const stale = { id: 'run', timestamp: 1, updatedAt: 4, checkpoint };
  const restarted = { ...stale, updatedAt: 5, checkpoint: null };
  assert.equal(ctx.mergeFullExamRuns([stale], [restarted])[0], restarted);
  const discarded = { ...stale, updatedAt: 5, discardedAt: 5, checkpoint: null };
  assert.equal(ctx.fullExamCheckpoint(discarded, paper, 20), null);
  assert.equal(ctx.mergeFullExamRuns([stale], [discarded])[0], discarded);
  const abandoned = { ...stale, updatedAt: 5, abandonedAt: 5, checkpoint: null, choices: [0, 1], recordings: ['recording-1'] };
  assert.equal(ctx.fullExamCheckpoint(abandoned, paper, 20), null);
  assert.equal(ctx.mergeFullExamRuns([stale], [abandoned])[0], abandoned);
  const staleCheckpoint = { ...stale, updatedAt: 99 };
  assert.equal(ctx.mergeFullExamRuns([staleCheckpoint], [abandoned])[0], abandoned,
    'a stale checkpoint must not reopen after the restart marker syncs');
  assert.equal(ctx.mergeFullExamRuns([abandoned], [staleCheckpoint])[0], abandoned);
  assert.deepEqual(Array.from(abandoned.choices), [0, 1]);
  assert.deepEqual(Array.from(abandoned.recordings), ['recording-1']);
  const partial = { ...stale, complete: true, submissionKind: 'partial', submittedAt: 5, updatedAt: 5, checkpoint: null };
  assert.equal(ctx.mergeFullExamRuns([stale], [partial])[0], partial);
  assert.equal(ctx.mergeFullExamRuns([partial], [stale])[0], partial);
});

test('exam identity uses the account username before candidate or practice names', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fullExamCandidateIdentity({ username: 'catten' }))),
    { name: 'catten', numberId: '未填写' });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fullExamCandidateIdentity({ username: 'catten' }, {
    name: '练习者', numberId: '练习 001'
  }))), { name: 'catten', numberId: '练习 001' });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.fullExamCandidateIdentity({
    student: { name: '考生甲', numberId: '00123456' }, username: 'catten'
  }))), { name: 'catten', numberId: '00123456' });
});

test('Baoshan full listening plays all 20 questions and resumes at the next unfinished question', async () => {
  const trace = [];
  const audioFile = 'img/listening/exams/4be7cadb24e36781.mp3';
  const context = vm.createContext({
    trace,
    latest: { paperId: '2027', cue: name => name },
    listening: { id: 'sh-exam:listening:4be7cadb24e36781', audioFile },
    content: { querySelector: () => null },
    setScreen() {},
    setPhase(label) { trace.push(['phase', label]); },
    renderListening() {},
    setPageTurning() {},
    updateListeningNavigation() {},
    showRecordedListeningPage(view, index) { trace.push(['review', view.listeningPages.length, index]); },
    async playSpeakingClips(view, [clip]) { trace.push(['clip', clip.file, clip.start, clip.end]); },
    async countdown(view, label, seconds) { trace.push(['timer', label, seconds, view.activeListeningQuestion]); },
    saveRun(view) { trace.push(['save', view.nextListening, view.listeningStage, Boolean(view.listeningComplete)]); }
  });
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-exam-support.js'), 'utf8'), context);
  const source = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const runtime = source.slice(source.indexOf('async function runListening('), source.indexOf('async function runRecordedListening('));
  vm.runInContext(readFileSync(path.join(root, 'js/speaking-paper-bank.js'), 'utf8') + '\n' + runtime, context);

  await context.runListening({ paperId: 'legacy', nextListening: 0, listeningStage: 'preview' });
  assert.deepEqual(trace.filter(([type, label]) => type === 'timer' && label === '请选择'),
    Array.from({ length: 20 }, (_, index) => ['timer', '请选择', 7, index]));
  assert.deepEqual(trace.filter(([type, label]) => type === 'timer' && label === '答题准备').map(event => event[2]),
    [100, 30, 30, 40]);
  assert.equal(trace.filter(([type, file]) => type === 'clip' && file === audioFile).length, 27);
  assert.ok(trace.some(event => event[0] === 'clip' && event[2] === 935.15 && event[3] === undefined),
    'the last question plays through the end of the original audio');
  assert.deepEqual(trace.slice(-5), [
    ['review', 5, 0], ['phase', '听指令'], ['clip', 'tlksjs', undefined, undefined],
    ['timer', '请确认作答', 80, null], ['save', 20, 'preview', true]
  ]);

  trace.length = 0;
  await context.runListening({ paperId: 'legacy', nextListening: 17, listeningStage: 'question' });
  assert.deepEqual(trace.filter(event => event[0] === 'clip').slice(0, 2),
    [['clip', audioFile, 752.6, 900.6], ['clip', audioFile, 913.2, 918.35]]);
  assert.deepEqual(trace.filter(([type, label]) => type === 'timer' && label === '请选择').map(event => event[3]), [17, 18, 19]);
  assert.ok(!trace.some(([type, label]) => type === 'timer' && label === '答题准备'));
});
