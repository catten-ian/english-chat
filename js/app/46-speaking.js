/* ============================================================
   App module: Shanghai speaking practice, microphone check and timed paper runner.
============================================================ */
'use strict';

const speakingJobs = new Map();
const SPEAKING_SCORERS = { dual: '智能双评', xfyun: '讯飞单评', chivox: '驰声单评' };
let speakingView = null;
let speakingPreviewUrl = '';

function speakingPracticeControls(groups, selected) {
  const sections = [...new Set(groups.map(group => group.speakingSection).filter(Boolean))].sort();
  const section = getSetting('questionGameSpeakingSection', selected?.speakingSection || sections[0] || 'A');
  const sectionGroups = groups.filter(group => group.speakingSection === section);
  const currentId = selected?.id || getSetting('questionGameSpeakingSelection', sectionGroups[0]?.id || '');
  const range = ['new', 'old', 'all'].includes(getSetting('qgSpeakingRange', 'all')) ? getSetting('qgSpeakingRange', 'all') : 'all';
  const random = getSetting('qgSpeakingRandom', false) === true || String(getSetting('qgSpeakingRandom', false)).toLowerCase() === 'true';
  const selectedSource = sectionGroups.find(group => group.id === currentId) || sectionGroups[0];
  const sourceLabel = group => group.title || group.paperTitle || group.id;
  return '<div class="qg-speaking-picker-controls" role="group" aria-label="口语分项题库选择">' +
    '<label>题库类型 <select data-action="speaking-section" aria-label="口语题库类型">' +
    sections.map(item => '<option value="' + esc(item) + '"' + (item === section ? ' selected' : '') + '>Section ' + esc(item) + '</option>').join('') + '</select></label>' +
    '<label>题库来源 <select data-action="speaking-source" aria-label="口语题库来源">' +
    sectionGroups.map(group => '<option value="' + esc(group.id) + '"' + (group.id === selectedSource?.id ? ' selected' : '') + '>' + esc(sourceLabel(group)) + '</option>').join('') + '</select></label>' +
    '<label>选择题目 <select data-action="speaking-task" aria-label="口语题目">' +
    speakingTasks(selectedSource || selected || {}).map((task, index) => '<option value="' + index + '"' + (task.id === getSetting('questionGameSpeakingTask', '') ? ' selected' : '') + '>' + esc(task.label || ('第 ' + (index + 1) + ' 小题')) + '</option>').join('') + '</select></label>' +
    '<label>题目范围 <select data-action="speaking-range" aria-label="口语题目范围"><option value="new"' + (range === 'new' ? ' selected' : '') + '>只做未做过</option><option value="old"' + (range === 'old' ? ' selected' : '') + '>只做做过的</option><option value="all"' + (range === 'all' ? ' selected' : '') + '>全部题目</option></select></label>' +
    '<label class="qg-speaking-random"><input type="checkbox" data-action="speaking-random"' + (random ? ' checked' : '') + '> 随机换题</label>' +
    '<button type="button" class="dict-btn" data-action="speaking-next-task">下一题</button></div>';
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
  if (typeof closeSpeakingReport === 'function') closeSpeakingReport();
  const view = speakingView;
  if (!view) return;
  if (view.combined) saveSpeakingCombinedSession(view, true);
  speakingView = null;
  if (view.previewStop) view.previewStop();
  view.controller.abort();
  view.stream?.getTracks().forEach(track => track.stop());
  void view.sound?.close().catch(() => {});
  speakingPreview(view, null);
  if (typeof stopListeningPlayer === 'function') stopListeningPlayer();
}

function renderSpeakingGame(root, options = {}) {
  stopSpeakingPractice();
  if (typeof stopListeningPlayer === 'function') stopListeningPlayer();
  const groups = questionBankEntries('speaking');
  const section = getSetting('questionGameSpeakingSection', 'A');
  const sectionGroups = groups.filter(item => item.speakingSection === section);
  const selectedId = getSetting('questionGameSpeakingSelection', '');
  const selected = groups.find(item => item.id === selectedId) || sectionGroups[0] || groups[0];
  const tasks = speakingTasks(selected);
  const paperGroups = speakingPaperGroups(groups);
  const paperId = getSetting('questionGameSpeakingPaperSelection', '');
  const selectedPaper = paperGroups.find(item => item.id === paperId && speakingPaperTasks(groups, item.id).length) ||
    paperGroups.find(item => /宝山/.test(item.title) && item.groups.some(group => group.speakingSection === 'F')) || paperGroups[0];
  const paper = selectedPaper ? speakingPaperTasks(groups, selectedPaper.id) : [];
  const restoredIndex = tasks.findIndex(task => task.id === getSetting('questionGameSpeakingTask', ''));
  const index = options.index ?? Math.max(0, restoredIndex);
  const combinedSaved = loadSpeakingCombinedSession();
  const requestedMode = options.mode || getSetting('speakingPracticeMode', 'practice');
  const view = {
    root, owner: currentUser(), controller: new AbortController(), tasks, paper, paperId: selectedPaper?.id, index,
    mode: requestedMode, task: tasks[index], answers: [], interruptions: [],
    scorer: getSetting('speakingScorer', 'dual'), combined: null
  };
  if (!Object.hasOwn(SPEAKING_SCORERS, view.scorer)) view.scorer = 'dual';
  if (!['practice', 'exam', 'combined'].includes(view.mode)) view.mode = 'practice';
  if (view.mode === 'combined') {
    const listeningEntries = questionBankEntries('listening');
    const listeningId = combinedSaved?.listeningId || getSetting('questionGameListeningSelection', '') || listeningEntries[0]?.id;
    const combinedPaper = paperGroups.find(item => item.id === combinedSaved?.speakingId) ||
      paperGroups.find(item => item.groups.some(group => group.id === combinedSaved?.speakingId)) || selectedPaper;
    const speakingId = combinedPaper?.id;
    view.combined = {
      id: combinedSaved?.id || betaRevisionId(), timestamp: combinedSaved?.timestamp || Date.now(),
      lastExitAt: combinedSaved?.lastExitAt || null, stage: combinedSaved?.stage || 'setup',
      listeningId, speakingId, listeningChoices: combinedSaved?.listeningChoices || [],
      listeningReview: combinedSaved?.listeningReview || null, unlimited: Boolean(combinedSaved?.unlimited),
      recordings: Array.isArray(combinedSaved?.recordings) ? combinedSaved.recordings.slice() : [],
      interruptions: combinedSaved?.interruptions || []
    };
    view.interruptions = view.combined.interruptions;
    view.tasks = speakingId ? speakingPaperTasks(groups, speakingId) : [];
    const legacyGroup = groups.find(group => group.id === combinedSaved?.speakingId);
    const legacyTasks = legacyGroup ? speakingTasks(legacyGroup) : [];
    const savedIndex = combinedSaved?.speakingIndex || 0;
    const legacyIndex = legacyTasks.length ? view.tasks.findIndex(task => task.id === legacyTasks[savedIndex]?.id) : -1;
    view.index = Math.min(legacyIndex < 0 ? savedIndex : legacyIndex, Math.max(0, view.tasks.length - 1));
    view.task = view.tasks[view.index];
  }
  speakingView = view;
  root.speakingPractice = view.task;
  const version = new URLSearchParams(location.search).get('version');
  const examVersion = version === 'dev' || location.pathname.startsWith('/english-dev/') ? 'dev' : 'beta';
  root.innerHTML = '<div class="qg-head"><div><h2>口语练习</h2></div></div>' +
    '<div class="qg-record-row qg-speaking-modes" role="group" aria-label="口语练习模式">' +
    [['practice', '分项练习'], ['combined', '听力＋口语整套'], ['exam', '口语整套练习']].map(([mode, label]) => '<button type="button" class="game-tab' + (mode === view.mode ? ' active' : '') + '" data-action="speaking-mode" data-arg1="' +
      mode + '" aria-pressed="' + (mode === view.mode) + '">' + label + '</button>').join('') +
    '</div>' +
    (paper.length ? '<nav class="qg-full-exam-links" aria-label="全真模拟"><span>全真模拟</span>' +
      '<a class="qg-full-exam-link qg-full-exam-link-primary" href="speaking-exam.html?version=' + examVersion + '">听力＋口语</a>' +
      '<a class="qg-full-exam-link" href="speaking-exam.html?version=' + examVersion + '&amp;part=listening">只模拟听力</a>' +
      '<a class="qg-full-exam-link" href="speaking-exam.html?version=' + examVersion + '&amp;part=speaking">只模拟口语</a>' +
      '<button type="button" class="qg-full-exam-link qg-full-exam-info" data-action="speaking-exam-info">双评说明</button></nav>' : '') +
    speakingFullExamHistoryMarkup() + '<div data-speaking-panel></div>';
  const panel = root.querySelector('[data-speaking-panel]');
  if (view.mode === 'combined') {
    renderCombinedSpeakingSetup(view, panel, combinedSaved);
  } else if (view.mode === 'exam') {
    panel.innerHTML = paper.length ? '<article class="qg-speaking-prompt"><h3>' + esc(selectedPaper?.title || '口语整套练习') + '</h3>' +
      '<div class="qg-speaking-paper-picker">' + speakingPaperSelectMarkup(groups, selectedPaper?.id || '') + '</div>' +
      '<p>' + paper.length + ' 道口语小题 · 试音后按题序计时和录音。</p>' + speakingScorerMarkup(view) +
      '<div class="qg-record-row"><button type="button" class="dict-btn" data-action="speaking-mic">录制试音</button>' +
      '<button type="button" class="send-btn" data-action="speaking-exam" disabled>试音正常，开始练习</button></div></article>' +
      speakingExamHistoryMarkup()
      : '<p>当前题库缺少可供整套模拟的配套材料。</p>';
  } else {
    const task = view.task;
    panel.innerHTML = speakingPracticeControls(groups, selected) +
      '<div class="qg-record-row"><label><input type="checkbox" data-speaking-timed> 按原题时限练习</label></div>' + speakingScorerMarkup(view) +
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


function speakingPromptMarkup(task, exam) {
  const promptLabel = task.kind === 'sentence' ? '请朗读句子' : task.kind === 'paragraph' ? '请朗读短文' : '请完成作答';
  const mainPrompt = task.hidePrompt ? (exam ? '' : '<details><summary>查看提示原文</summary>' + renderImportedExamText(task.scenario, true) + '</details>')
    : renderImportedExamText(task.scenario, true) + (task.figures?.[0]
      ? '<img class="exam-figure" src="' + esc(task.figures[0]) + '" alt="故事配图">' : '');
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
    (row.grade?.overall != null ? ' · ' + esc(row.grade.overall) + '/10' : '') + '</button>' +
    (typeof speakingReportLink === 'function' ? speakingReportLink(row.id, '查看报告') : '')).join('');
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
    buffer = await trackAsyncTask({ type: 'audio', label: '口语示范音频', stage: '读取录音' }, async () => {
      const response = await fetch(clip.file, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
      if (!response.ok) throw new Error('题目录音无法加载');
      return context.decodeAudioData(await response.arrayBuffer());
    });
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
    const timedControl = view.root.querySelector('[data-speaking-timed]');
    const timed = !trial && Boolean(timedControl?.checked) && !view.combined?.unlimited;
    if (!trial && (timed || view.task.hidePrompt) && view.task.audio.length) {
      speakingStatus(view, '正在播放题目');
      await playSpeakingClips(view, view.task.audio);
    }
    if (timed && view.task.prepare) await speakingClock(view, '准备', view.task.prepare);
    const seconds = trial ? 5 : timed ? view.task.duration : view.combined?.unlimited ? 24 * 60 * 60 : 120;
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
    view.answers = Array.isArray(view.answers) ? view.answers : [];
    view.answers.push(answer);
    view.onAnswerStored?.(answer);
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
  view.run = { id: betaRevisionId(), timestamp: Date.now(), scorer: view.scorer, paperId: view.paperId, mode: 'speaking', complete: false };
  view.interruptions = Array.isArray(view.interruptions) ? view.interruptions : [];
  view.interruptionStartedAt = null;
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
    view.controller.signal.throwIfAborted();
    view.run.complete = true;
    saveSpeakingExamRun(view);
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
    '<p class="qg-combined-meta">中断 ' + esc(speakingInterruptionSummary(view)) + (view.lastExitAt ? ' · 最近退出 ' + esc(new Date(view.lastExitAt).toLocaleString()) : '') + '</p>' +
    (view.answers.length ? speakingScorerMarkup(view) + '<div class="qg-record-row"><label>查看本次作答 <select data-action="speaking-review">' +
      view.answers.map((answer, i) => '<option value="' + i + '">' + esc(answer.task.title) + '</option>').join('') +
      '</select></label><button type="button" class="dict-btn" data-action="speaking-grade-answer" disabled>评分</button>' +
      '<button type="button" class="send-btn" data-action="speaking-grade-paper">统一评分（整套）</button></div><p data-speaking-paper-score role="status"></p>' +
      '<audio id="speakingPreview" controls hidden></audio><div id="qgFeedback" class="qg-feedback"></div>' : '') +
    (view.run && view.answers.length ? speakingReportLink(view.run.id) : '') +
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

function speakingAnswerMatchesTask(answer) {
  const exerciseId = answer?.row?.exerciseId;
  const task = answer?.task;
  return Boolean(exerciseId && task && (exerciseId === task.id || exerciseId === task.groupId && task.id.endsWith(':1')));
}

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
  return '<div class="qg-score">' + (grade.overall == null ? '评分未完成' : esc(grade.overall) + '<small>/10</small>') + '</div>' +
    (grade.retained ? '<p>本次重评未完成，保留上一次得分。</p>' : '') +
    (grade.mode === 'dual' ? '<p><b>智能双评</b>' + (grade.difference == null ? '' : ' · 两家相差 ' + esc(grade.difference) + ' 分') + '</p>' : '') +
    scores.filter(([key]) => grade.scores?.[key] || grade.errors?.[key]).map(([key, name]) => {
      const score = grade.scores?.[key];
      return '<details class="qg-review-row"><summary>' + (grade.mode === 'dual' ? name : SPEAKING_SCORERS[key]) + ' · ' +
        (score ? esc(score.overall) + '/10' : '暂未评分') + '</summary>' +
        (score ? dimensions.filter(([field]) => score[field] != null).map(([field, label]) =>
          '<p>' + label + ' · ' + esc(score[field]) + '/10</p>').join('') +
          dimensions.filter(([field]) => score.rawDimensions?.[field] != null).map(([field, label]) =>
            '<p>' + label + ' · ' + esc(score.rawDimensions[field]) + '（引擎原始分）</p>').join('')
          : '') + (grade.errors?.[key] ? '<p>' + esc(grade.errors[key]) + '</p>' : '') + '</details>';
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
  const gradeError = job?.error || (grade?.status === 'error' ? grade.error : '');
  const button = view.root.querySelector('[data-action="speaking-grade-answer"]');
  if (button) {
    button.disabled = !answer?.blob?.size || !answer.task.references.length || !speakingAnswerMatchesTask(answer) ||
      view.busy || view.gradingPaper || job?.status === 'pending';
    button.textContent = job?.status === 'pending' ? '评分中…' : grade?.status === 'error' || (grade && grade.overall == null) ? '重试评分' : grade ? '重新评分' : '评分';
  }
  const feedback = view.root.querySelector('#qgFeedback');
  if (!feedback) return;
  const html = job?.status === 'pending' ? '<p role="status">' + SPEAKING_SCORERS[view.scorer] + '评分中，可以先做其他练习。</p>'
    : gradeError ? '<p class="qg-error" role="alert">' + esc(gradeError) + '</p>' + (grade ? renderSpeakingGrade(grade) : '')
      : grade ? '<p>' + (grade.overall == null ? '双评暂未完成，可保留本次录音后重试。' : '得分 ' + esc(grade.overall) + '/10，已保存到练习记录。') + '</p>' : '';
  feedback.innerHTML = html;
  if (html && !view.busy) {
    if (job?.status === 'done' && job.record) openGamePracticeRecord(job.record.id, reveal);
    else showGamePracticeFeedback('speaking', answer.task.title, grade && !gradeError ? renderSpeakingGrade(grade) : html, reveal);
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
  if (view.busy && !options.background || !answer?.blob?.size || !answer.task.references.length || !speakingAnswerMatchesTask(answer)) return;
  if (!isAuthed()) { toastMsg('请登录后评分'); return; }
  const key = speakingJobKey(view, answer, scorer);
  if (Object.keys(SPEAKING_SCORERS).some(mode => speakingJobs.get(speakingJobKey(view, answer, mode))?.status === 'pending')) return;
  const job = { status: 'pending' };
  speakingJobs.set(key, job);
  updateSpeakingReview(view, true);
  let receivedGrade = null;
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
    receivedGrade = result.grade || null;
    if (!res.ok) throw Object.assign(new Error(result.error || '评分暂未完成，请重试'), { speakingGrade: receivedGrade });
    if (!receivedGrade?.scores || !Object.keys(receivedGrade.scores).length) {
      throw Object.assign(new Error('评测未返回有效成绩，请重试'), { speakingGrade: receivedGrade });
    }
    if (!Number.isFinite(receivedGrade.overall)) {
      const providerErrors = Object.values(receivedGrade.errors || {}).join('；');
      throw Object.assign(new Error(providerErrors || '评分未完成，请重试'), { speakingGrade: receivedGrade });
    }
    if (currentUser() !== view.owner) return;
    const grade = persistSpeakingGrade(answer, scorer, receivedGrade, 'done', '');
    const task = answer.task;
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
    if (currentUser() === view.owner) {
      const engines = scorer === 'dual' ? ['xfyun', 'chivox'] : [scorer];
      const failedGrade = error.speakingGrade || receivedGrade || { mode: scorer, overall: null, scores: {},
        errors: Object.fromEntries(engines.map(engine => [engine, job.error])) };
      job.grade = persistSpeakingGrade(answer, scorer, failedGrade, 'error', job.error);
    }
  } finally {
    if (job.status === 'pending') speakingJobs.delete(key);
    if (speakingView?.answer && speakingJobKey(speakingView, speakingView.answer) === key) {
      renderSpeakingVersions(speakingView);
      updateSpeakingReview(speakingView);
    }
  }
}

function persistSpeakingGrade(answer, scorer, grade, status, error) {
  const saved = betaSpeakingRows().find(row => row.id === answer.row.id);
  const current = saved || answer.row;
  const previous = current.grades?.[scorer] || ((current.grade?.mode || 'chivox') === scorer ? current.grade : null);
  const nextGrade = { ...grade, mode: scorer, status, error: error || undefined };
  if (status === 'error' && previous) {
    if (Number.isFinite(previous.overall)) {
      // Keep the earlier complete grade paired with the engine scores from its own attempt.
      Object.assign(nextGrade, previous, {
        mode: scorer, status, error, errors: grade.errors, retained: true, lastAttemptScores: grade.scores
      });
    } else {
      nextGrade.scores = { ...previous.scores, ...grade.scores };
    }
  }
  Object.assign(answer.row, {
    grade: nextGrade,
    transcript: grade.transcript || saved?.transcript || answer.row.transcript || '',
    grades: { ...answer.row.grades, ...saved?.grades, [scorer]: nextGrade },
    gradeStatus: status,
    gradeError: error || '',
    updatedAt: Date.now()
  });
  saveBetaSpeakingVersion(answer.row);
  return nextGrade;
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
  if (speakingView.mode === 'exam' && speakingView.run) {
    speakingInterruptionStart(speakingView);
    speakingInterruptionEnd(speakingView);
    speakingView.lastExitAt = Date.now();
    saveSpeakingExamRun(speakingView);
  }
  if (speakingView.combined) saveSpeakingCombinedSession(speakingView, true);
  setSetting('speakingPracticeMode', this.dataset.arg1);
  renderSpeakingGame(speakingView.root, { mode: this.dataset.arg1 });
});
registerAction('speaking-combined-start', function () {
  if (speakingView) void startCombinedPractice(speakingView);
});
registerAction('speaking-combined-unlimited', function (event) {
  if (event.type !== 'change' || !speakingView?.combined) return;
  speakingView.combined.unlimited = Boolean(this.checked);
  saveSpeakingCombinedSession(speakingView);
});
registerAction('speaking-combined-new', function () {
  if (speakingView) void startCombinedPractice(speakingView, true);
});
registerAction('speaking-combined-exit', function () {
  const view = speakingView;
  if (!view?.combined) return;
  saveSpeakingCombinedSession(view, true);
  view.combined.listeningSession = null;
  stopListeningPlayer();
  speakingStatus(view, '已保存本次进度，可从“继续上次练习”恢复');
  renderCombinedSpeakingSetup(view, view.root.querySelector('[data-speaking-panel]'), loadSpeakingCombinedSession());
});
registerAction('speaking-combined-back', function () {
  const view = speakingView;
  if (!view?.combined || view.index < 1) return;
  view.index--;
  saveSpeakingCombinedSession(view);
  renderCombinedSpeaking(view);
});
registerAction('speaking-combined-next', function () {
  const view = speakingView;
  if (!view?.combined) return;
  if (view.index + 1 < view.tasks.length) {
    view.index++;
    saveSpeakingCombinedSession(view);
    renderCombinedSpeaking(view);
  } else finishCombinedPractice(view);
});
registerAction('speaking-combined-listening', function (event) {
  if (event.type !== 'change' || !speakingView?.combined) return;
  speakingView.combined.listeningId = this.value;
  setSetting('questionGameListeningSelection', this.value);
  saveSpeakingCombinedSession(speakingView);
  if (speakingView.combined.stage === 'listening') renderCombinedListening(speakingView);
});
registerAction('speaking-combined-speaking', function (event) {
  if (event.type !== 'change' || speakingView?.combined?.stage !== 'setup') return;
  const tasks = speakingPaperTasks(questionBankEntries('speaking'), this.value);
  if (!tasks.length) return;
  speakingView.combined.speakingId = this.value;
  setSetting('questionGameSpeakingPaperSelection', this.value);
  speakingView.tasks = tasks;
  speakingView.index = 0;
  speakingView.task = speakingView.tasks[0];
  saveSpeakingCombinedSession(speakingView);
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
registerAction('speaking-section', function (event) {
  if (event.type !== 'change') return;
  const groups = questionBankEntries('speaking');
  const next = groups.find(group => group.speakingSection === this.value);
  setSetting('questionGameSpeakingSection', this.value);
  if (next) setSetting('questionGameSpeakingSelection', next.id);
  setSetting('questionGameSpeakingTask', '');
  if (speakingView) renderSpeakingGame(speakingView.root, { mode: 'practice' });
});
registerAction('speaking-source', function (event) {
  if (event.type !== 'change') return;
  const group = questionBankEntries('speaking').find(item => item.id === this.value);
  if (!group) return;
  setSetting('questionGameSpeakingSection', group.speakingSection || 'A');
  setSetting('questionGameSpeakingSelection', group.id);
  setSetting('questionGameSpeakingTask', '');
  if (speakingView) renderSpeakingGame(speakingView.root, { mode: 'practice' });
});
registerAction('speaking-range', function (event) {
  if (event.type === 'change' && ['new', 'old', 'all'].includes(this.value)) setSetting('qgSpeakingRange', this.value);
});
registerAction('speaking-random', function (event) {
  if (event.type === 'change') setSetting('qgSpeakingRandom', Boolean(this.checked));
});
registerAction('speaking-next-task', function () {
  const view = speakingView;
  if (!view || view.mode !== 'practice' || !view.tasks.length) return;
  const rows = view.tasks;
  const answered = new Set(betaSpeakingRows().map(row => row.exerciseId));
  const range = getSetting('qgSpeakingRange', 'all');
  const candidates = rows.filter(task => range === 'all' || range === 'new' && !answered.has(task.id) || range === 'old' && answered.has(task.id));
  if (!candidates.length) { toastMsg('当前范围没有可做的口语题目'); return; }
  const random = getSetting('qgSpeakingRandom', false) === true || String(getSetting('qgSpeakingRandom', false)).toLowerCase() === 'true';
  const current = view.task?.id;
  const pool = candidates.filter(task => task.id !== current);
  const next = (random ? (pool.length ? pool[Math.floor(Math.random() * pool.length)] : candidates[0]) :
    candidates[(Math.max(0, candidates.findIndex(task => task.id === current)) + 1) % candidates.length]);
  const index = rows.findIndex(task => task.id === next.id);
  setSetting('questionGameSpeakingTask', next.id);
  renderSpeakingGame(view.root, { mode: 'practice', index: Math.max(0, index) });
});
registerAction('speaking-paper-selection', function (event) {
  if (event.type !== 'change') return;
  setSetting('questionGameSpeakingPaperSelection', this.value);
  if (speakingView) renderSpeakingGame(speakingView.root, { mode: 'exam' });
});
registerAction('speaking-exam-info', function () {
  let dialog = document.getElementById('speakingExamInfoDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'speakingExamInfoDialog';
    dialog.className = 'speaking-info-dialog';
    document.body.appendChild(dialog);
  }
  dialog.innerHTML = '<form method="dialog"><h3>全真模拟的双评说明</h3>' +
    '<p>上海的听说训练和考试会采用两路评价来交叉检查作答表现。本网站的“智能双评”也使用同源的两路口语评测，并把发音、流利度、完整度和内容反馈合并展示。</p>' +
    '<p>但真实高考使用的是当地当次考试配置的评分模型、题目和校准规则，具体权重、阈值和人工复核流程可能变化。因此，本模拟适合练习和定位问题，不等同于官方成绩或录取依据。</p>' +
    '<button type="submit" class="dict-btn">知道了</button></form>';
  if (typeof dialog.showModal === 'function') dialog.showModal();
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
  if (!view || !['exam', 'combined'].includes(view.mode)) return;
  view.paused = !view.paused;
  if (view.paused) {
    speakingInterruptionStart(view);
    view.activeCapture?.pause();
    void view.sound?.suspend?.();
  } else {
    speakingInterruptionEnd(view);
    view.activeCapture?.resume();
    void view.sound?.resume?.();
  }
  this.textContent = view.paused ? '继续' : '暂停';
  speakingStatus(view, view.paused ? '已暂停' : '继续作答');
  if (view.combined) saveSpeakingCombinedSession(view);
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
