/* ============================================================
   App module: Shanghai speaking practice, microphone check and timed paper runner.
============================================================ */
'use strict';

// Keep the speaking renderer independent from the question-bank module.  The
// imported Shanghai papers use this marker for inline figures, and speaking
// tasks must still be constructible when the bank module is a versioned build.
const SPEAKING_EXAM_IMAGE_MARKER = /\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g;

const speakingJobs = new Map();
const SPEAKING_SCORERS = { dual: '智能双评', xfyun: '讯飞单评', chivox: '驰声单评' };
let speakingView = null;
let speakingPreviewUrl = '';

// The Baoshan source combines A–D and F in one recording. Segment boundaries
// follow the original narration. Section E has four separate source files.
const BAOSHAN_SPEAKING = new Map([
  ['5c982b7786f7ce7f', { media: [[0, 16.1], null], timing: [[30, 15], [30, 15]] }],
  ['20036f47b8ca073d', { media: [[47.5, 57.3]], timing: [[60, 30]] }],
  ['4d0a148c5def21e5', { media: [[100, 123], [130, 139.4]], timing: [[0, 20], [0, 20]], refs: [
    'What time does the train leave? Does the train stop at any stations along the way?',
    'When does the debate club usually meet? Is there a membership fee for joining the club?'
  ] }],
  ['cbbade9736835ce3', { media: [[146.4, 164.1]], timing: [[60, 60]], refs: [
    'It was a Saturday morning. Jun was playing basketball with his friends in the park. Suddenly it started to rain. The children took shelter under a tree. Jun rescued a puppy from the rain. The children dried it, and the puppy wagged its tail.'
  ] }],
  ['12d9c8029fab0560', { intro: [171, 182.4], timing: [[0, 5], [0, 5], [0, 5], [0, 5]], refs: [
    'That’s great! Morning exercise can really help.', 'Oh no, that must have been tiring.',
    'Sure, let’s go through it together.', 'Yes, I went last week. It’s really nice.'
  ] }],
  ['acd0b2f2d3f32506', { media: [[189.2, 434.2], [441, 449.3]], timing: [[30, 30], [60, 60]], refs: [
    'Practicing memory frees the mind to focus on higher goals, helps knowledge stay longer, and builds mental strength and flexibility. Give two of these points.',
    'I began writing down new English words every day and repeating them aloud. After a few weeks I could remember and use them much more easily.'
  ] }]
]);
const BAOSHAN_SPEAKING_AUDIO = 'img/listening/exams/5676fb77fbe9c3fc.mp3';
const BAOSHAN_MEMORY_RETELL_ISE = {
  topic: 'Why does memory practice matter?',
  references: [
    'Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer. Recalling information builds mental strength and flexibility.',
    'Training our memory makes it easier to reach important goals. We remember what we learn for longer. It also prepares our brains to handle new challenges.',
    'Remembering information lets us focus on more important things. The knowledge stays with us. It helps us adapt to new problems.'
  ],
  keypoints: [
    'Memory practice lets us focus on and achieve more important goals.',
    'It helps us retain knowledge for a longer time.',
    'It trains our brains to handle new challenges.'
  ]
};
// Reference answers from the accompanying 2026 mock-exam answer sheets.
const SPEAKING_REFERENCES = {
  'ddfdc5889f1db71b': [
    ['How many guests are coming to the dinner party? What time are the guests arriving?',
      'Are we having a specific theme for the party? What dishes are we serving for dinner?'],
    ['What was the cartoon movie about? Did you like the characters in the movie?',
      'What was your favorite part of the movie? Would you recommend it to others?']
  ],
  db06926506051d4a: [
    "This year, Ming Qi Middle School's spring outing took a different turn. Students discussed traditional handicrafts in ancient towns before the trip. A student interviewed a local craftsman and took notes. The students worked together to prepare a report with photos and descriptions. Later a student presented the project at school."
  ],
  '12cce61beb057db6': ["Yeah, I'm just a little tired. Thanks for asking.", 'Got it, thanks for the update!',
    "That's exciting. Good luck with the application!", 'Sounds fun! Count me in.'],
  c839a5b1df5a1c82: ['It helps children feel safe and understand the world better. It helps them grow into honest and confident adults.',
    'My role model is my mother. She is kind, patient, and always helps others. She stays calm during difficult times and never gives up.'],
  '4d0a148c5def21e5': [
    ['What time does the train leave? Does the train stop at any stations along the way?',
      'How much is a ticket to the other city? Can I buy the ticket online in advance?'],
    ['When does the debate club usually meet? Is there a membership fee for joining the club?',
      'What do members need to prepare before meetings? Can new members take part in competitions right away?']
  ],
  '12d9c8029fab0560': [[], ["Oh no, that must have been tiring.", "Oh, that's too bad!"]],
  acd0b2f2d3f32506: [
    ['Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer.',
      'Practicing memory frees the mind to focus on higher goals. Successfully recalling something trains the brain to handle challenges.',
      'Memory practice helps knowledge stay longer. Successfully recalling something trains the brain to handle challenges.'],
    'When I first started learning vocabulary, I forgot words quickly. I wrote them down and repeated them daily. After a few weeks I could remember them and use them without hesitation.'
  ],
  f86cdc13e6909cf4: [
    ['Where did you adopt the puppy? What does it look like?', 'How old is the puppy? What breed is it?'],
    ['Who will give the lecture? Where will it be held?', 'How long will the lecture last? What is its theme?']
  ],
  b46a0b8a8eb87a55: [
    'It was Saturday evening. Mom took Lingling to the theatre to watch Beijing opera. Lingling dreamed of performing it herself. Her mother sent her to opera school. She practiced hard and several years later she performed on stage.'
  ],
  '279334ab06eacbf9': [
    ['Sure, no problem.', "Sorry, I'm occupied for the moment."], ["That's all right.", 'Never mind.'],
    ['Thank you for the warning.', 'Thanks. I should look both ways first.'],
    ['Of course you should. I believe in you.', 'Just have a try!']
  ],
  '4f2c46f92cb97102': ['Control what you can and take action on small things first. See change as an opportunity instead of a disaster.',
    "Personally, I don't like the lying-flat attitude. We should strive for a better life. If we do nothing, we may gradually lose the ability to live independently."],
  ca58969fb8acf1b6: [
    ['Where is the rock-climbing club? How much is the membership fee?', 'How long has the club been running? How does it keep members safe?'],
    ['Where will the party be held? What present have you bought for Grandpa?', 'Does Grandpa know about the party? Should I buy a birthday cake?']
  ],
  d949c035b7dae1ba: [
    'It was Sunday morning. Dongdong and his father saw young people practicing martial arts in the park. Dongdong imitated their movements. His father found him a teacher. Dongdong practiced hard and eventually won a martial arts competition.'
  ],
  '501cff1e123db504': [
    ['The pleasure is mine.', "I'm glad you had a great time."], ['Of course not.', 'Not at all.'],
    ['Thank you for warning me.', "Got it. I'll be more careful."], ["That's great!", 'Congratulations! You deserve it!']
  ],
  '719393260a649552': ['Wear good sunglasses that block ultraviolet rays. Take regular screen breaks and follow the twenty-twenty-twenty rule.',
    'I think eye exercises can help relieve tired eyes. They relax the eye muscles after long periods of reading. It is important to follow the instructions.']
};

function speakingClip(range) {
  return range ? { file: BAOSHAN_SPEAKING_AUDIO, start: range[0], end: range[1] } : null;
}

function speakingTasks(group) {
  const isImported = Boolean(group.speakingSection);
  const [directions, ...body] = isImported ? group.prompt.split(/\n\s*\n/) : ['', group.title];
  const quick = /quick responses/i.test(directions);
  const passage = /hear a short passage/i.test(directions);
  const asking = /ask two questions/i.test(directions);
  const sentence = /read aloud the following (?:two )?sentences/i.test(directions);
  const paragraph = /read aloud the following passage/i.test(directions);
  const pieces = sentence || quick || passage || asking
    ? body.filter(text => /^(?:\d+\.|Questions?\s+\d)/i.test(text))
      .map(text => text.replace(/^(?:\d+\.\s*|Questions?\s+\d+\s*[~–-]\s*\d+:?\s*)/i, ''))
    : [body.join('\n\n')];
  const sourceId = group.id.split(':').at(-1);
  const original = BAOSHAN_SPEAKING.get(sourceId);
  const tracks = group.recordings || [];
  return (pieces.length ? pieces : [body.join('\n\n')]).map((prompt, index, list) => {
    const mapped = original?.media ? speakingClip(original.media[index]) : null;
    const passageAudio = passage && !original ? tracks.find(track => !track.provider && / · M$/.test(track.label)) : null;
    const questionAudio = passage && !original ? tracks.find(track => new RegExp(' · ' + (index + 1) + '(?:-|$)').test(track.label)) : null;
    const audio = mapped ? [mapped] : quick && tracks.length === list.length ? [tracks[index]]
      : [index === 0 ? passageAudio : null, index === 0 ? passageAudio : null, questionAudio].filter(Boolean);
    const [prepare, duration] = original?.timing[index] || (sentence ? [30, 15] : paragraph ? [60, 30]
      : quick ? [0, 5] : asking ? [0, 20] : passage && index === 0 ? [30, 30] : [60, 60]);
    const kind = sentence ? 'sentence' : paragraph ? 'paragraph' : quick || asking ? 'scenario'
      : passage ? (index === 0 ? 'retell' : 'topic') : /picture/i.test(directions) ? 'picture' : 'topic';
    const reference = SPEAKING_REFERENCES[sourceId]?.[index];
    const references = [].concat(reference?.length ? reference : original?.refs?.[index] ||
      (sentence || paragraph ? prompt.replace(SPEAKING_EXAM_IMAGE_MARKER, '').trim() : [])).filter(Boolean);
    return {
      id: list.length > 1 ? group.id + ':' + (index + 1) : group.id,
      groupId: group.id,
      source: group.paperTitle || group.category,
      label: list.length > 1 ? '第 ' + (index + 1) + ' 小题' : '整题',
      title: group.title + (list.length > 1 ? ' · 第 ' + (index + 1) + ' 小题' : ''),
      scenario: prompt, directions, kind, prepare, duration, audio,
      intro: index === 0 ? speakingClip(original?.intro) : null,
      references,
      iseReference: sourceId === 'acd0b2f2d3f32506' && kind === 'retell' ? BAOSHAN_MEMORY_RETELL_ISE : undefined,
      hidePrompt: quick,
      needsAudio: quick || (passage && index === 0)
    };
  });
}

function speakingPaperTasks(groups) {
  const byId = new Map(groups.map(group => [group.id.split(':').at(-1), group]));
  if (![...BAOSHAN_SPEAKING.keys()].every(id => byId.has(id))) return [];
  const tasks = [...BAOSHAN_SPEAKING.keys()].flatMap(id => speakingTasks(byId.get(id)));
  return tasks.length === 12 && tasks.every(task => !task.needsAudio || task.audio.length) ? tasks : [];
}

function speakingViewActive(view) {
  return speakingView === view && view.owner === currentUser() && view.root.isConnected;
}

function speakingStatus(view, message) {
  const status = view.root.querySelector('[data-speaking-status]');
  if (speakingViewActive(view) && status) status.textContent = message;
}

function speakingPreview(view, blob) {
  const audio = view.root.querySelector('#speakingPreview');
  if (!audio) return;
  audio.pause();
  if (speakingPreviewUrl) URL.revokeObjectURL(speakingPreviewUrl);
  speakingPreviewUrl = blob ? URL.createObjectURL(blob) : '';
  if (blob) audio.src = speakingPreviewUrl;
  else audio.removeAttribute('src');
  audio.hidden = !blob;
}

function stopSpeakingPractice() {
  const view = speakingView;
  if (!view) return;
  speakingView = null;
  if (view.previewStop) view.previewStop();
  view.controller.abort();
  view.stream?.getTracks().forEach(track => track.stop());
  void view.sound?.close().catch(() => {});
  speakingPreview(view, null);
}

function renderSpeakingGame(root, options = {}) {
  stopSpeakingPractice();
  const groups = questionBankEntries('speaking');
  const selectedId = getSetting('questionGameSpeakingSelection', '');
  const selected = groups.find(item => item.id === selectedId) || groups[0];
  const tasks = speakingTasks(selected);
  const paper = speakingPaperTasks(groups);
  const restoredIndex = tasks.findIndex(task => task.id === getSetting('questionGameSpeakingTask', ''));
  const index = options.index ?? Math.max(0, restoredIndex);
  const view = {
    root, owner: currentUser(), controller: new AbortController(), tasks, paper, index,
    mode: options.mode || getSetting('speakingPracticeMode', 'practice'), task: tasks[index], answers: [],
    scorer: getSetting('speakingScorer', 'dual')
  };
  if (!Object.hasOwn(SPEAKING_SCORERS, view.scorer)) view.scorer = 'dual';
  if (!['practice', 'exam'].includes(view.mode)) view.mode = 'practice';
  speakingView = view;
  root.speakingPractice = view.task;
  const version = new URLSearchParams(location.search).get('version');
  const examVersion = version === 'dev' || location.pathname.startsWith('/english-dev/') ? 'dev' : 'beta';
  root.innerHTML = '<div class="qg-head"><div><h2>口语练习</h2></div></div>' +
    '<div class="qg-record-row qg-speaking-modes" role="group" aria-label="口语练习模式">' +
    ['practice', 'exam'].map((mode, i) => '<button type="button" class="game-tab' + (mode === view.mode ? ' active' : '') + '" data-action="speaking-mode" data-arg1="' +
      mode + '" aria-pressed="' + (mode === view.mode) + '">' + ['分项练习', '口语整套练习'][i] + '</button>').join('') +
    '</div>' +
    (paper.length ? '<nav class="qg-full-exam-links" aria-label="全真模拟"><span>全真模拟</span>' +
      '<a class="qg-full-exam-link qg-full-exam-link-primary" href="speaking-exam.html?version=' + examVersion + '">听力＋口语</a>' +
      '<a class="qg-full-exam-link" href="speaking-exam.html?version=' + examVersion + '&amp;part=listening">只模拟听力</a>' +
      '<a class="qg-full-exam-link" href="speaking-exam.html?version=' + examVersion + '&amp;part=speaking">只模拟口语</a></nav>' : '') +
    '<div data-speaking-panel></div>';
  const panel = root.querySelector('[data-speaking-panel]');
  if (view.mode === 'exam') {
    panel.innerHTML = paper.length ? '<article class="qg-speaking-prompt"><h3>2026 一模 · 宝山口语</h3>' +
      '<p>12 道口语小题 · 试音后按题序计时和录音。</p>' + speakingScorerMarkup(view) +
      '<div class="qg-record-row"><button type="button" class="dict-btn" data-action="speaking-mic">录制试音</button>' +
      '<button type="button" class="send-btn" data-action="speaking-exam" disabled>试音正常，开始练习</button></div></article>' +
      speakingExamHistoryMarkup()
      : '<p>当前题库缺少可供整套模拟的配套材料。</p>';
  } else {
    const task = view.task;
    panel.innerHTML = questionGameBankControls('speaking', selected.id) +
      '<div class="qg-record-row">' + (tasks.length > 1
        ? '<label>选择小题 <select data-action="speaking-task">' +
          tasks.map((item, i) => '<option value="' + i + '"' + (i === index ? ' selected' : '') + '>' + esc(item.label) + '</option>').join('') +
          '</select></label>' : '') +
      '<label><input type="checkbox" data-speaking-timed> 按原题时限练习</label></div>' + speakingScorerMarkup(view) +
      speakingPromptMarkup(task, false) +
      (!task.references.length ? '<p>这道题缺少可供评测的参考答案，仍可录音和回听。</p>' : '') +
      '<div class="qg-record-row"><button type="button" class="dict-btn" data-action="speaking-record-answer"' +
      (task.needsAudio && !task.audio.length ? ' disabled' : '') + '>开始录音</button>' +
      '<button type="button" class="send-btn" data-action="speaking-grade-answer" disabled>评分</button></div>' +
      '<label class="qg-speaking-upload">使用已有录音 <input type="file" aria-label="使用已有录音" accept="audio/*,.webm,.m4a" data-action="speaking-upload"></label>' +
      '<details class="beta-revision-list" data-speaking-versions></details>';
  }
  panel.insertAdjacentHTML('beforeend', '<p role="status" data-speaking-status></p>' +
    '<audio id="speakingPreview" controls hidden></audio><div id="qgFeedback" class="qg-feedback"></div>');
  if (view.mode === 'practice') {
    renderSpeakingVersions(view);
    const latest = speakingVersions(view.task).find(row => row.audio || row.grade);
    if (latest) void restoreSpeakingAnswer(view, latest);
  }
}

function speakingScorerMarkup(view) {
  return '<label class="qg-record-row">评分方式 <select data-action="speaking-scorer">' +
    Object.entries(SPEAKING_SCORERS).map(([key, label]) => '<option value="' + key + '"' +
      (key === view.scorer ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>';
}

function speakingExamHistoryMarkup() {
  const runs = betaRevisionRows('speakingExamRuns');
  if (!runs.length) return '';
  return '<details class="beta-revision-list"><summary>整套模拟记录 · ' + runs.length + '</summary>' +
    runs.map(run => '<button type="button" class="dict-btn" data-action="speaking-exam-history" data-arg1="' + esc(run.id) + '">' +
      esc(new Date(run.timestamp).toLocaleString()) + ' · ' + esc(run.recordings.length) + '/12 题</button>').join('') + '</details>';
}

function saveSpeakingExamRun(view) {
  const recordings = view.answers.filter(answer => answer.row.audio).map(answer => answer.row.id);
  if (!recordings.length || view.owner !== currentUser()) return;
  const runs = betaRevisionRows('speakingExamRuns').filter(run => run.id !== view.run.id);
  setSetting('speakingExamRuns', [{ ...view.run, recordings }, ...runs].slice(0, 5));
}

async function restoreSpeakingExamRun(view, id) {
  if (view.busy) return;
  const run = betaRevisionRows('speakingExamRuns').find(item => item.id === id);
  if (!run) return;
  const saved = new Map(betaSpeakingRows().map(row => [row.id, row]));
  view.busy = true;
  try {
    const answers = await Promise.all(run.recordings.map(async recordId => {
      const row = saved.get(recordId);
      const task = view.paper.find(item => item.id === row?.exerciseId);
      if (!task) return null;
      const blob = await betaRevisionBlob('readonly', speakingRecordingKey(view, recordId)).catch(() => null);
      return { task, row, blob };
    }));
    if (!speakingViewActive(view)) return;
    view.answers = answers.filter(Boolean);
    view.scorer = Object.hasOwn(SPEAKING_SCORERS, run.scorer) ? run.scorer : view.scorer;
    renderSpeakingExamReview(view);
  } finally { view.busy = false; updateSpeakingReview(view); }
}

function speakingPromptMarkup(task, exam) {
  const promptLabel = task.kind === 'sentence' ? '请朗读句子' : task.kind === 'paragraph' ? '请朗读短文' : '请完成作答';
  const mainPrompt = task.hidePrompt ? (exam ? '' : '<details><summary>查看提示原文</summary>' + renderImportedExamText(task.scenario, true) + '</details>')
    : renderImportedExamText(task.scenario, true);
  const prompt = exam ? '<article class="qg-speaking-prompt">' + (task.directions ? '<p>' + esc(task.directions) + '</p>' : '') + mainPrompt + '</article>'
    : '<article class="qg-speaking-prompt qg-speaking-prompt-modern">' +
      (task.directions ? '<div class="qg-speaking-directions"><span>题目说明</span><p>' + esc(task.directions) + '</p></div>' : '') +
      '<div class="qg-speaking-target"><span>' + promptLabel + '</span><div>' + mainPrompt + '</div></div></article>';
  return prompt +
    (!exam && task.audio.length ? '<div class="qg-record-row"><button type="button" class="dict-btn" data-action="speaking-prompt">播放题目录音</button></div>' : '') +
    (!exam && task.needsAudio && !task.audio.length ? '<p>该小题缺少可用的题目录音，请切换小题。</p>' : '');
}

function speakingVersions(task) {
  return betaSpeakingRows().filter(row => row.exerciseId === task.id || row.exerciseId === task.groupId && task.id.endsWith(':1'));
}

function renderSpeakingVersions(view) {
  const region = view.root.querySelector('[data-speaking-versions]');
  if (!region) return;
  const rows = speakingVersions(view.task);
  region.hidden = !rows.length;
  region.innerHTML = '<summary>作答记录 · ' + rows.length + '</summary>' + rows.map(row =>
    '<button type="button" class="dict-btn" data-action="speaking-version" data-arg1="' + esc(row.id) + '">' +
    esc(new Date(row.timestamp).toLocaleString()) + (row.exerciseId !== view.task.id ? ' · 旧版整组录音' : '') +
    (row.grade?.overall != null ? ' · ' + esc(row.grade.overall) + '/10' : '') + '</button>').join('');
}

function speakingRecordingKey(view, id) { return JSON.stringify([view.owner, 'audio', id]); }

function speakingSyncRecordingsEnabled() {
  return getSetting('speakingSyncRecordings', true) !== false;
}

async function speakingAudioBase64(blob) {
  const wav = await speakingWav(blob);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ wav, audio: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(new Error('录音读取失败，请重试'));
    reader.readAsDataURL(wav);
  });
}

async function uploadSpeakingRecording(view, row, blob) {
  if (!speakingSyncRecordingsEnabled() || !blob?.size || currentUser() !== view.owner) return false;
  const { audio } = await speakingAudioBase64(blob);
  const res = await apiFetch('/api/speaking/recording', {
    method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: row.id, audio })
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(result.error || '录音上传失败');
  row.serverAudio = true;
  return true;
}

async function loadSpeakingRecording(view, row) {
  const local = row.audio ? await betaRevisionBlob('readonly', speakingRecordingKey(view, row.id)).catch(() => null) : null;
  if (local?.size) return local;
  if (!row.serverAudio || currentUser() !== view.owner) return null;
  try {
    const res = await apiFetch('/api/speaking/recording/' + encodeURIComponent(row.id), { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.blob();
  } catch (_) { return null; }
}

async function storeSpeakingAnswer(view, task, blob) {
  const row = { id: betaRevisionId(), exerciseId: task.id, timestamp: Date.now(), audio: false, transcript: '' };
  if (blob?.size) {
    try {
      await betaRevisionBlob('readwrite', speakingRecordingKey(view, row.id), blob);
      row.audio = true;
    } catch (_) { /* Keep the recording playable in the current session. */ }
  }
  if (row.audio && speakingSyncRecordingsEnabled() && currentUser() === view.owner) {
    try { await uploadSpeakingRecording(view, row, blob); }
    catch (error) { row.syncError = error.message || '录音上传失败'; }
  }
  if (row.audio && currentUser() === view.owner) saveBetaSpeakingVersion(row);
  return { task, row, blob };
}

async function restoreSpeakingAnswer(view, row, reveal = false) {
  if (view.busy) return;
  const pending = {};
  view.restoring = pending;
  const blob = await loadSpeakingRecording(view, row);
  if (!speakingViewActive(view) || view.restoring !== pending || view.busy) return;
  view.answer = { task: view.task, row, blob };
  speakingPreview(view, blob);
  speakingStatus(view, blob ? '录音已恢复' : row.audio ? '该录音保存在录制它的浏览器' : '历史口语稿');
  updateSpeakingReview(view, reveal);
}

async function importSpeakingAnswer(view, input) {
  const blob = input.files?.[0];
  input.value = '';
  if (!blob || view.busy) return;
  if (blob.size > 32 * 1024 * 1024) return speakingStatus(view, '请选择 32 MB 内的录音');
  view.busy = true;
  view.restoring = null;
  updateSpeakingReview(view);
  try {
    await speakingWav(blob);
    if (!speakingViewActive(view)) return;
    view.answer = await storeSpeakingAnswer(view, view.task, blob);
    if (!speakingViewActive(view)) return;
    speakingPreview(view, blob);
    speakingStatus(view, '录音已载入，可试听或评分');
    renderSpeakingVersions(view);
  } catch (error) { speakingStatus(view, error.message); }
  finally { view.busy = false; updateSpeakingReview(view); }
}

function speakingCheckSupport() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('当前浏览器无法录音，请使用支持麦克风的浏览器打开网站');
  }
}

function speakingCapture(stream, signal, milliseconds) {
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  let timer;
  let ended = false;
  const stop = () => {
    if (!ended && recorder.state !== 'inactive') recorder.stop();
  };
  const pause = () => { if (!ended && recorder.state === 'recording' && recorder.pause) recorder.pause(); };
  const resume = () => { if (!ended && recorder.state === 'paused' && recorder.resume) recorder.resume(); };
  const result = new Promise((resolve, reject) => {
    const finish = () => {
      ended = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    };
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => { finish(); reject(new Error('录音设备中断，请重试')); };
    recorder.onstop = () => { finish(); resolve(new Blob(chunks, { type: recorder.mimeType })); };
    try {
      signal.throwIfAborted();
      recorder.start();
      signal.addEventListener('abort', stop, { once: true });
      timer = setTimeout(stop, milliseconds);
    } catch (error) { finish(); reject(error); }
  });
  return { stop, pause, resume, result };
}

function speakingClock(view, label, seconds, signal = view.controller.signal) {
  return new Promise((resolve, reject) => {
    let remaining = seconds * 1000;
    let previous = performance.now();
    let timer;
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); };
    const cancel = () => { finish(); reject(signal.reason); };
    const tick = () => {
      const now = performance.now();
      if (!view.paused) remaining -= now - previous;
      previous = now;
      speakingStatus(view, (view.paused ? '已暂停 · ' : label + ' · ') + Math.max(0, Math.ceil(remaining / 1000)) + ' 秒');
      if (remaining <= 0) { finish(); resolve(); }
      else timer = setTimeout(tick, Math.min(remaining, 100));
    };
    if (signal.aborted) { reject(signal.reason); return; }
    signal.addEventListener('abort', cancel, { once: true });
    tick();
  });
}

async function playSpeakingClips(view, clips) {
  const signal = view.controller.signal;
  for (const clip of clips.filter(Boolean)) {
    signal.throwIfAborted();
    if (view.sound) {
      await playSpeakingExamClip(view, clip);
      continue;
    }
    await new Promise((resolve, reject) => {
      const audio = new Audio();
      let timer;
      let startTimer;
      let closed = false;
      const finish = error => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearTimeout(startTimer);
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        signal.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolve();
      };
      const abort = () => finish(signal.reason);
      const onTime = () => {
        clearTimeout(startTimer);
        clearTimeout(timer);
        if (clip.end && audio.currentTime >= clip.end - 0.045) finish();
        else if (clip.end) timer = setTimeout(onTime, 45);
      };
      const fail = () => finish(new Error('题目录音无法播放，请检查网络后重试'));
      signal.addEventListener('abort', abort, { once: true });
      audio.addEventListener('error', fail, { once: true });
      audio.addEventListener('ended', () => finish(), { once: true });
      audio.addEventListener('playing', onTime, { once: true });
      audio.preload = 'auto';
      audio.src = clip.file;
      if (clip.start) audio.currentTime = clip.start;
      startTimer = setTimeout(fail, 20000);
      audio.play().catch(fail);
    });
  }
}

async function playSpeakingExamClip(view, clip) {
  const signal = view.controller.signal;
  const context = view.sound;
  let buffer = view.media.get(clip.file);
  if (!buffer) {
    const response = await fetch(clip.file, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
    if (!response.ok) throw new Error('题目录音无法加载');
    buffer = await context.decodeAudioData(await response.arrayBuffer());
    view.media.set(clip.file, buffer);
  }
  signal.throwIfAborted();
  if (context.state !== 'running') throw new Error('题目录音未能开始，请保持页面在前台并重试');
  const offset = clip.start || 0;
  const duration = Math.min(clip.end || buffer.duration, buffer.duration) - offset;
  if (duration <= 0) throw new Error('题目录音不完整');
  await new Promise((resolve, reject) => {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(view.output || context.destination);
    const abort = () => { source.stop(); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    source.onended = () => {
      signal.removeEventListener('abort', abort);
      source.disconnect();
      resolve();
    };
    source.start(0, offset, duration);
  });
}

function speakingCue(view) {
  if (view.sound?.state !== 'running') return;
  const cue = view.sound.createOscillator();
  const gain = view.sound.createGain();
  const now = view.sound.currentTime;
  cue.frequency.value = 720;
  gain.gain.setValueAtTime(0.06, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  cue.connect(gain).connect(view.output || view.sound.destination);
  cue.start(now);
  cue.stop(now + 0.18);
}

async function speakingMicrophone(view, trial = false) {
  if (view.busy) return;
  view.busy = true;
  view.restoring = null;
  const button = view.root.querySelector('[data-action="' + (trial ? 'speaking-mic' : 'speaking-record-answer') + '"]');
  const start = view.root.querySelector('[data-action="speaking-exam"]');
  const preview = view.root.querySelector('#speakingPreview');
  if (start) start.disabled = true;
  if (!trial) updateSpeakingReview(view);
  button.disabled = true;
  try {
    speakingCheckSupport();
    speakingStatus(view, '正在连接麦克风…');
    if (trial) {
      view.micChecked = false;
      preview.onended = null;
      speakingPreview(view, null);
    } else preview.pause();
    view.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    view.controller.signal.throwIfAborted();
    const timed = !trial && view.root.querySelector('[data-speaking-timed]').checked;
    if (!trial && (timed || view.task.hidePrompt) && view.task.audio.length) {
      speakingStatus(view, '正在播放题目');
      await playSpeakingClips(view, view.task.audio);
    }
    if (timed && view.task.prepare) await speakingClock(view, '准备', view.task.prepare);
    const seconds = trial ? 5 : timed ? view.task.duration : 120;
    const capture = speakingCapture(view.stream, view.controller.signal, seconds * 1000);
    view.previewStop = capture.stop;
    button.textContent = '结束录音';
    button.disabled = false;
    speakingStatus(view, trial ? '请说几句话，试音最多 5 秒' : '正在录音');
    const clock = timed ? new AbortController() : null;
    if (clock) void speakingClock(view, '作答', seconds, clock.signal).catch(() => {});
    const blob = await capture.result.finally(() => clock?.abort());
    if (trial) {
      if (!speakingViewActive(view)) return;
      await speakingWav(blob);
      speakingPreview(view, blob);
      speakingStatus(view, '请播放试音，确认声音清晰');
      preview.onended = () => {
        if (speakingViewActive(view) && !view.busy) {
          view.micChecked = true;
          start.disabled = false;
        }
      };
      return;
    }
    const answer = await storeSpeakingAnswer(view, view.task, blob);
    if (!speakingViewActive(view)) return;
    view.answer = answer;
    speakingPreview(view, blob.size ? blob : null);
    speakingStatus(view, blob.size ? (answer.row.audio ? '录音已保存，可试听或评分' : '录音可在本页试听和评分') : '未录到声音，请重录');
    renderSpeakingVersions(view);
  } catch (error) {
    speakingStatus(view, error.name === 'NotAllowedError' ? '请允许使用麦克风，再重新试音或录音' : error.message);
  } finally {
    view.stream?.getTracks().forEach(track => track.stop());
    view.stream = null;
    view.previewStop = null;
    view.busy = false;
    button.textContent = trial ? '重新试音' : '重新录音';
    button.disabled = false;
    if (!trial && speakingViewActive(view)) updateSpeakingReview(view);
  }
}

async function startSpeakingExam(view) {
  if (view.busy || !view.micChecked) return;
  view.busy = true;
  view.root.querySelector('[data-action="speaking-exam"]').disabled = true;
  const panel = view.root.querySelector('[data-speaking-panel]');
  view.run = { id: betaRevisionId(), timestamp: Date.now(), scorer: view.scorer };
  let failure = '';
  try {
    speakingCheckSupport();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('当前浏览器无法播放模拟录音');
    view.sound = new AudioCtx();
    view.media = new Map();
    const unlock = view.sound.resume();
    // Unlock playback while the Start button still has a user activation.
    await unlock;
    if (typeof musicAudio !== 'undefined' && musicAudio && !musicAudio.paused) {
      musicAudio.pause();
      updateMusicUI();
    }
    speakingPreview(view, null);
    view.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    view.controller.signal.throwIfAborted();
    panel.innerHTML = '<div data-speaking-stage></div><p role="status" data-speaking-status></p>' +
      '<button type="button" class="dict-btn" data-action="speaking-mode" data-arg1="exam">退出本次模拟</button>';
    const stage = panel.querySelector('[data-speaking-stage]');
    for (let index = 0; index < view.paper.length; index++) {
      view.controller.signal.throwIfAborted();
      view.examIndex = index;
      if (index > 0 && view.paper[index - 1].groupId !== view.paper[index].groupId) {
        await speakingExamBreak(view);
      }
      const task = view.paper[index];
      stage.innerHTML = '<h3>' + esc(task.title) + '</h3><p>' + (index + 1) + ' / ' + view.paper.length + '</p>';
      stage.insertAdjacentHTML('afterbegin', speakingExamControlsMarkup(view, index));
      if (task.intro || task.audio.length) {
        if (!task.hidePrompt && !task.needsAudio) stage.insertAdjacentHTML('beforeend', speakingPromptMarkup(task, true));
        speakingStatus(view, '正在播放题目');
        await playSpeakingClips(view, [task.intro, ...task.audio]);
      }
      if (!stage.querySelector('article')) stage.insertAdjacentHTML('beforeend', speakingPromptMarkup(task, true));
      if (task.prepare) await speakingClock(view, '准备', task.prepare);
      speakingCue(view);
      if (view.sound?.state === 'running') await speakingClock(view, '开始作答', 0.22);
      const capture = speakingCapture(view.stream, view.controller.signal, task.duration * 1000);
      view.activeCapture = capture;
      const clock = new AbortController();
      void speakingClock(view, '作答', task.duration, clock.signal).catch(() => {});
      // Save a partially completed response if the user leaves during recording.
      const blob = await capture.result.finally(() => { clock.abort(); view.activeCapture = null; });
      const answer = await storeSpeakingAnswer(view, task, blob);
      view.answers.push(answer);
      queueSpeakingExamGrade(view, answer);
      saveSpeakingExamRun(view);
      if (view.backRequested && index > 0) {
        view.backRequested = false;
        view.answers.splice(Math.max(0, view.answers.length - 2), 2);
        index -= 2;
        saveSpeakingExamRun(view);
      }
    }
  } catch (error) {
    failure = error.message || '模拟已中断';
  } finally {
    view.stream?.getTracks().forEach(track => track.stop());
    view.stream = null;
    void view.sound?.close().catch(() => {});
    view.sound = null;
    view.busy = false;
  }
  if (!speakingViewActive(view)) return;
  renderSpeakingExamReview(view, failure);
}

function speakingExamControlsMarkup(view, index, rest = false) {
  return '<div class="qg-speaking-exam-controls" role="toolbar" aria-label="整套口语控制">' +
    (!rest ? '<button type="button" class="dict-btn" data-action="speaking-exam-pause">' + (view.paused ? '继续' : '暂停') + '</button>' : '') +
    (!rest ? '<button type="button" class="dict-btn" data-action="speaking-exam-back"' + (index < 1 ? ' disabled' : '') + '>上一题</button>' : '') +
    (rest ? '<button type="button" class="dict-btn" data-action="speaking-exam-skip-rest">跳过休息</button>' : '') +
    '<span>' + (rest ? '小节间休息' : '可随时暂停，上一题会重新录音') + '</span></div>';
}

async function speakingExamBreak(view) {
  const stage = view.root.querySelector('[data-speaking-stage]');
  if (!stage) return;
  view.skipRest = false;
  view.breakController = new AbortController();
  stage.innerHTML = speakingExamControlsMarkup(view, view.examIndex, true) +
    '<h3>小节间休息</h3><p>下一小节即将开始，可以检查设备或跳过休息。</p>';
  try { await speakingClock(view, '休息', 10, view.breakController.signal); }
  catch (error) { if (!view.skipRest) throw error; }
  finally { view.breakController = null; }
}

function renderSpeakingExamReview(view, failure = '') {
  const panel = view.root.querySelector('[data-speaking-panel]');
  panel.innerHTML = '<h3>' + (failure ? '模拟中断' : '模拟结束') + '</h3><p role="status" data-speaking-status>' +
    esc(failure || '已保存 ' + view.answers.length + '/' + view.paper.length + ' 道小题，可逐题回听和评分。') + '</p>' +
    (view.answers.length ? speakingScorerMarkup(view) + '<div class="qg-record-row"><label>查看本次作答 <select data-action="speaking-review">' +
      view.answers.map((answer, i) => '<option value="' + i + '">' + esc(answer.task.title) + '</option>').join('') +
      '</select></label><button type="button" class="dict-btn" data-action="speaking-grade-answer" disabled>评分</button>' +
      '<button type="button" class="send-btn" data-action="speaking-grade-paper">统一评分（整套）</button></div><p data-speaking-paper-score role="status"></p>' +
      '<audio id="speakingPreview" controls hidden></audio><div id="qgFeedback" class="qg-feedback"></div>' : '') +
    '<button type="button" class="dict-btn" data-action="speaking-mode" data-arg1="exam">重新试音</button>';
  if (view.answers.length) selectSpeakingReview(view, 0);
}

function selectSpeakingReview(view, index) {
  if (!view.answers[index]) return;
  view.answer = view.answers[index];
  speakingPreview(view, view.answer.blob?.size ? view.answer.blob : null);
  updateSpeakingReview(view);
}

function speakingJobKey(view, answer, scorer = view.scorer) { return JSON.stringify([view.owner, answer.row.id, scorer]); }

// Full-paper runs grade one completed recording at a time in the background.
// The review page only reveals the accumulated results after the run ends.
function queueSpeakingExamGrade(view, answer) {
  if (!answer?.blob?.size || !answer.task.references.length || typeof isAuthed !== 'function' || !isAuthed()) return;
  view.examGradePending = (view.examGradePending || 0) + 1;
  view.examGradeQueue = (view.examGradeQueue || Promise.resolve()).then(async () => {
    if (currentUser() !== view.owner) return;
    await gradeSpeakingAnswer(view, answer, view.scorer, { background: true });
  }).catch(error => {
    answer.row.gradeError = error.message || '后台评分失败';
  }).finally(() => {
    view.examGradePending = Math.max(0, (view.examGradePending || 1) - 1);
    if (speakingView === view) {
      updateSpeakingReview(view);
      view.onReview?.();
    }
  });
}

function speakingSavedGrade(answer, scorer) {
  const grade = answer?.row.grades?.[scorer] || ((answer?.row.grade?.mode || 'chivox') === scorer ? answer?.row.grade : null);
  if (!grade || grade.overall === 0 && !grade.scores) return null;
  return grade;
}

function renderSpeakingGrade(grade) {
  const dimensions = [['content', '任务完成'], ['expression', '表达'], ['fluency', '流利度'], ['integrity', '完整度'],
    ['grammar', '语法'], ['vocabulary', '词汇'], ['pronunciation', '发音']];
  const scores = [['xfyun', '讯飞 · 一评'], ['chivox', '驰声 · 二评']];
  return '<div class="qg-score">' + (grade.overall == null ? '双评未完成' : esc(grade.overall) + '<small>/10</small>') + '</div>' +
    (grade.mode === 'dual' ? '<p><b>智能双评</b>' + (grade.difference == null ? '' : ' · 两家相差 ' + esc(grade.difference) + ' 分') + '</p>' : '') +
    scores.filter(([key]) => grade.scores?.[key] || grade.errors?.[key]).map(([key, name]) => {
      const score = grade.scores?.[key];
      return '<details class="qg-review-row"><summary>' + (grade.mode === 'dual' ? name : SPEAKING_SCORERS[key]) + ' · ' +
        (score ? esc(score.overall) + '/10' : '暂未评分') + '</summary>' +
        (score ? dimensions.filter(([field]) => score[field] != null).map(([field, label]) =>
          '<p>' + label + ' · ' + esc(score[field]) + '/10</p>').join('') +
          dimensions.filter(([field]) => score.rawDimensions?.[field] != null).map(([field, label]) =>
            '<p>' + label + ' · ' + esc(score.rawDimensions[field]) + '（引擎原始分）</p>').join('')
          : '<p>' + esc(grade.errors[key]) + '</p>') + '</details>';
    }).join('') +
    dimensions.filter(([key]) => grade[key] != null).map(([key, label]) => '<p><b>' + label + '</b> ' + esc(grade[key]) + '/10</p>').join('') +
    ['strengths', 'improvements'].map((key, i) => grade[key]?.length
      ? '<h4>' + ['做得好的地方', '可以改进的地方'][i] + '</h4><ul>' +
        grade[key].map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>' : '').join('') +
    (grade.transcript ? '<details><summary>口语作答文本</summary><p>' + esc(grade.transcript) + '</p></details>' : '');
}

function updateSpeakingReview(view, reveal = false) {
  if (!speakingViewActive(view)) return;
  if (view.onReview) { view.onReview(); return; }
  updateSpeakingPaperScore(view);
  const answer = view.answer;
  const job = answer && speakingJobs.get(speakingJobKey(view, answer));
  const grade = job?.grade || speakingSavedGrade(answer, view.scorer);
  const button = view.root.querySelector('[data-action="speaking-grade-answer"]');
  if (button) {
    button.disabled = !answer?.blob?.size || !answer.task.references.length || answer.row.exerciseId !== answer.task.id ||
      view.busy || view.gradingPaper || job?.status === 'pending';
    button.textContent = job?.status === 'pending' ? '评分中…' : job?.status === 'error' || (grade && grade.overall == null) ? '重试评分' : grade ? '重新评分' : '评分';
  }
  const feedback = view.root.querySelector('#qgFeedback');
  if (!feedback) return;
  const html = job?.status === 'pending' ? '<p role="status">' + SPEAKING_SCORERS[view.scorer] + '评分中，可以先做其他练习。</p>'
    : job?.status === 'error' ? '<p class="qg-error" role="alert">' + esc(job.error) + '</p>'
      : grade ? '<p>' + (grade.overall == null ? '双评暂未完成，可保留本次录音后重试。' : '得分 ' + esc(grade.overall) + '/10，已保存到练习记录。') + '</p>' : '';
  feedback.innerHTML = html;
  if (html && !view.busy) {
    if (job?.status === 'done' && job.record) openGamePracticeRecord(job.record.id, reveal);
    else showGamePracticeFeedback('speaking', answer.task.title, grade && !job?.error ? renderSpeakingGrade(grade) : html, reveal);
  } else if (!view.busy && currentMode === 'game') {
    resetAnalysisForMode('game');
  }
}

function updateSpeakingPaperScore(view) {
  const status = view.root.querySelector('[data-speaking-paper-score]');
  if (!status || view.gradingPaper) return;
  const scores = view.answers.map(answer => speakingSavedGrade(answer, view.scorer)?.overall).filter(Number.isFinite);
  const attempted = view.paperScorer === view.scorer || view.answers.some(answer => speakingSavedGrade(answer, view.scorer));
  const complete = scores.length === view.paper.length;
  status.textContent = attempted ? SPEAKING_SCORERS[view.scorer] + ' · 已评 ' + scores.length + '/' + view.paper.length +
    (complete ? ' · 小题平均 ' + (scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1) + '/10' : '') : '';
}

async function gradeSpeakingAnswer(view, answer = view.answer, scorer = view.scorer, options = {}) {
  if (view.busy && !options.background || !answer?.blob?.size || !answer.task.references.length || answer.row.exerciseId !== answer.task.id) return;
  if (!isAuthed()) { toastMsg('请登录后评分'); return; }
  const key = speakingJobKey(view, answer, scorer);
  if (Object.keys(SPEAKING_SCORERS).some(mode => speakingJobs.get(speakingJobKey(view, answer, mode))?.status === 'pending')) return;
  const job = { status: 'pending' };
  speakingJobs.set(key, job);
  updateSpeakingReview(view, true);
  try {
    const wav = await speakingWav(answer.blob);
    const audio = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('录音读取失败，请重试'));
      reader.readAsDataURL(wav);
    });
    if (currentUser() !== view.owner) return;
    const res = await apiFetch('/api/speaking/score', {
      method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: scorer, kind: answer.task.kind, prompt: answer.task.scenario,
        references: answer.task.references, iseReference: answer.task.iseReference, audio }),
      signal: AbortSignal.timeout(155000)
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || '评分暂未完成，请重试');
    const grade = result.grade;
    if (!grade?.scores || !Object.keys(grade.scores).length) throw new Error('评测未返回有效成绩，请重试');
    if (currentUser() !== view.owner) return;
    const task = answer.task;
    const saved = betaSpeakingRows().find(row => row.id === answer.row.id);
    Object.assign(answer.row, { grade, transcript: grade.transcript || saved?.transcript || '',
      grades: { ...answer.row.grades, ...saved?.grades, [scorer]: grade } });
    saveBetaSpeakingVersion(answer.row);
    job.grade = grade;
    if (grade.overall != null) job.record = saveGamePracticeAttempt(answer, {
      type: 'speaking', title: task.title, exerciseId: task.id, source: task.source, passage: task.scenario,
      score: grade.overall, maxScore: 10, grade
    }, false);
    job.status = 'done';
    return grade;
  } catch (error) {
    job.status = 'error';
    job.error = error.name === 'TimeoutError' ? '评分超时，请用本次录音重试' : error.message;
  } finally {
    if (job.status === 'pending') speakingJobs.delete(key);
    if (speakingView?.answer && speakingJobKey(speakingView, speakingView.answer) === key) {
      renderSpeakingVersions(speakingView);
      updateSpeakingReview(speakingView);
    }
  }
}

async function gradeSpeakingPaper(view) {
  if (view.gradingPaper || view.busy || !view.answers.length) return;
  const scorer = view.scorer;
  const button = view.root.querySelector('[data-action="speaking-grade-paper"]');
  const status = view.root.querySelector('[data-speaking-paper-score]');
  view.gradingPaper = true;
  view.paperScorer = scorer;
  button.disabled = true;
  updateSpeakingReview(view);
  const modeSelect = view.root.querySelector('[data-action="speaking-scorer"]');
  if (modeSelect) modeSelect.disabled = true;
  try {
    if (view.examGradeQueue) await view.examGradeQueue;
    for (const [index, answer] of view.answers.entries()) {
      if (currentUser() !== view.owner) return;
      if (speakingViewActive(view)) status.textContent = '评测进度 · ' + (index + 1) + '/' + view.answers.length;
      if (speakingSavedGrade(answer, scorer)?.overall == null) await gradeSpeakingAnswer(view, answer, scorer);
    }
  } finally {
    view.gradingPaper = false;
    if (modeSelect) modeSelect.disabled = false;
    if (speakingViewActive(view)) {
      button.disabled = false;
      updateSpeakingReview(view);
    }
  }
}

async function speakingWav(blob) {
  if (!blob?.size) throw new Error('录音为空，请重新录制');
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('当前浏览器无法解码录音');
  const context = new AudioCtx({ sampleRate: 16000 });
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    if (audio.duration < 0.4 || audio.duration > 120.2) throw new Error('录音时长应在 0.4 秒至 2 分钟之间');
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const length = Math.min(1920000, Math.round(audio.duration * 16000));
    const mono = new Offline(1, length, 16000);
    const source = mono.createBufferSource();
    source.buffer = audio;
    source.connect(mono.destination);
    source.start();
    return encodeSpeakingWav((await mono.startRendering()).getChannelData(0));
  } finally { await context.close(); }
}

function encodeSpeakingWav(samples) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  write(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, 'data'); view.setUint32(40, samples.length * 2, true);
  let audibleWindows = 0;
  let energy = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    energy += sample ** 2;
    if ((i + 1) % 320 === 0) {
      if (energy / 320 >= (64 / 32768) ** 2) audibleWindows++;
      energy = 0;
    }
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  if (audibleWindows < 5) throw new Error('录音声音太小，请检查麦克风后重录');
  return new Blob([bytes], { type: 'audio/wav' });
}

registerAction('speaking-mode', function () {
  if (!speakingView) return;
  setSetting('speakingPracticeMode', this.dataset.arg1);
  renderSpeakingGame(speakingView.root, { mode: this.dataset.arg1 });
});
registerAction('speaking-upload', function (event) {
  if (event.type === 'change' && speakingView) void importSpeakingAnswer(speakingView, this);
});
registerAction('speaking-exam-history', function () {
  if (speakingView) void restoreSpeakingExamRun(speakingView, this.dataset.arg1);
});
registerAction('speaking-task', function (event) {
  const index = Number(this.value);
  if (event.type !== 'change' || !speakingView?.tasks[index]) return;
  setSetting('questionGameSpeakingTask', speakingView.tasks[index].id);
  renderSpeakingGame(speakingView.root, { index });
});
registerAction('speaking-review', function (event) {
  if (event.type === 'change' && speakingView) selectSpeakingReview(speakingView, Number(this.value));
});
registerAction('speaking-mic', () => {
  if (speakingView?.previewStop) speakingView.previewStop();
  else if (speakingView) void speakingMicrophone(speakingView, true);
});
registerAction('speaking-exam', () => { if (speakingView) void startSpeakingExam(speakingView); });
registerAction('speaking-exam-pause', function () {
  const view = speakingView;
  if (!view || view.mode !== 'exam' || !view.run) return;
  view.paused = !view.paused;
  if (view.paused) {
    view.activeCapture?.pause();
    void view.sound?.suspend?.();
  } else {
    view.activeCapture?.resume();
    void view.sound?.resume?.();
  }
  this.textContent = view.paused ? '继续' : '暂停';
  speakingStatus(view, view.paused ? '已暂停' : '继续作答');
});
registerAction('speaking-exam-back', function () {
  const view = speakingView;
  if (!view || view.mode !== 'exam' || !view.run || view.examIndex < 1) return;
  view.backRequested = true;
  speakingStatus(view, '本题结束后返回上一题并重新录音');
});
registerAction('speaking-exam-skip-rest', function () {
  const view = speakingView;
  if (!view?.breakController) return;
  view.skipRest = true;
  view.breakController.abort(new DOMException('skip rest', 'AbortError'));
});
registerAction('speaking-record-answer', () => {
  if (speakingView?.previewStop) speakingView.previewStop();
  else if (speakingView) void speakingMicrophone(speakingView);
});
registerAction('speaking-prompt', function () {
  const view = speakingView;
  if (!view || view.busy || this.disabled) return;
  this.disabled = true;
  view.busy = true;
  updateSpeakingReview(view);
  speakingStatus(view, '正在播放题目');
  playSpeakingClips(view, view.task.audio).then(() => speakingStatus(view, '已播放题目录音'),
    error => speakingStatus(view, error.message)).finally(() => {
    this.disabled = false;
    view.busy = false;
    updateSpeakingReview(view);
  });
});
registerAction('speaking-grade-answer', () => { if (speakingView) void gradeSpeakingAnswer(speakingView); });
registerAction('speaking-grade-paper', () => { if (speakingView) void gradeSpeakingPaper(speakingView); });
registerAction('speaking-scorer', function (event) {
  if (event.type !== 'change' || !speakingView || !Object.hasOwn(SPEAKING_SCORERS, this.value)) return;
  speakingView.scorer = this.value;
  setSetting('speakingScorer', this.value);
  updateSpeakingReview(speakingView);
});
registerAction('speaking-version', function () {
  const view = speakingView;
  const row = view && speakingVersions(view.task).find(item => item.id === this.dataset.arg1);
  if (row) void restoreSpeakingAnswer(view, row, true);
});
window.addEventListener('pagehide', stopSpeakingPractice);
