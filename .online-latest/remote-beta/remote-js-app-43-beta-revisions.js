/* ============================================================
   App module: Essay and speaking revisions with local audio storage.
============================================================ */
'use strict';

const betaWritingJobs = new Set();
const betaWritingDimensionJobs = new Set();
const betaWritingDimensionLabels = { content: '内容', organization: '结构', language: '语言' };
let betaSpeakingRecorder = null;
let betaSpeakingPreviewUrl = '';

// The topic attached to the answer, separate from the unconfirmed topic editor.
let writingAnswerTopic = null;

function selectedWritingTopic() {
  return {
    topic: document.getElementById('wTopicInput').value.trim(),
    examType: document.getElementById('wExamType').value,
    image: currentTopicImageDataUrl
  };
}

function sameWritingTopic(a, b) {
  return a.topic === b.topic && a.examType === b.examType && a.image === b.image;
}

function beginWritingTopic(next) {
  if (writingAnswerTopic && !sameWritingTopic(writingAnswerTopic, next)) {
    saveBetaWritingDraft();
    const editor = document.getElementById('wText');
    editor.value = '';
    editor.style.display = '';
    const overlay = document.getElementById('wAnnOverlay');
    if (overlay) {
      overlay.classList.remove('visible');
      delete overlay.dataset.segments;
    }
    updateAnswerPadding(editor);
    resetAnalysisForMode('writing');
  }
  writingAnswerTopic = next;
}

function stopBetaSpeakingRecording() {
  betaSpeakingRecorder?.stop();
  if (betaSpeakingPreviewUrl) {
    const audio = document.getElementById('speakingPreview');
    audio?.pause();
  }
}

function betaRevisionId() {
  return crypto.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function betaRevisionRows(key) {
  const rows = getSetting(key, []);
  return Array.isArray(rows) ? rows : [];
}

function betaRevisionBlob(mode, key, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('english-revision-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('media');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('media', mode);
      const store = transaction.objectStore('media');
      const operation = mode === 'readonly' ? store.get(key) : value == null ? store.delete(key) : store.put(value, key);
      transaction.oncomplete = () => { db.close(); resolve(operation.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

function betaWritingTopicKey(topic, examType, image) {
  let hash = 0;
  if (image) for (let i = 0; i < image.length; i++) hash = Math.imul(hash, 31) + image.charCodeAt(i) | 0;
  return JSON.stringify([topic, examType, image ? hash : null]);
}

function beginBetaWritingGrade() {
  const owner = currentUser();
  if (betaWritingJobs.has(owner)) { toastMsg('上一版还在评分'); return false; }
  betaWritingJobs.add(owner);
  saveAnswerDraft('writing');
  return true;
}

function endBetaWritingGrade(owner) { betaWritingJobs.delete(owner); }

function saveBetaWritingVersion({ text, topic, examType, grade, image }) {
  const group = betaWritingTopicKey(topic, examType, image);
  const rows = betaRevisionRows('betaWritingVersions');
  const previous = rows.find(row => row.group === group);
  const record = { id: betaRevisionId(), group, text, topic, examType, grade, timestamp: Date.now(),
    version: (previous?.version || 0) + 1, image: Boolean(image) };
  if (image) betaRevisionBlob('readwrite', JSON.stringify([currentUser(), 'essay', group]), image).catch(() => {});
  setSetting('betaWritingVersions', [record, ...rows].slice(0, 16));
  if (currentMode === 'writing') renderBetaWritingVersions();
  if (grade.score !== '草稿' && !betaWritingHasDimensions(grade)) fillBetaWritingDimensions(record, image);
}

function betaWritingHasDimensions(grade) {
  return Object.keys(betaWritingDimensionLabels).every(key => betaWritingValidScore(grade.dimensions?.[key]));
}

function betaWritingValidScore(value) { return typeof value === 'number' && value >= 0 && value <= 100; }

async function fillBetaWritingDimensions(row, image) {
  if (betaWritingDimensionJobs.has(row.id) || betaWritingHasDimensions(row.grade)) return;
  const owner = currentUser();
  betaWritingDimensionJobs.add(row.id);
  const refreshOpenVersion = (error) => {
    const open = document.querySelector('#analysisContent [data-beta-writing-version]');
    if (currentUser() === owner && currentMode === 'writing' && open?.dataset.betaWritingVersion === row.id) {
      openBetaWritingVersion(row.id, false, error);
    }
  };
  let failure;
  try {
    refreshOpenVersion();
    const attachment = image || (row.image && await betaRevisionBlob('readonly', JSON.stringify([owner, 'essay', row.group])));
    if (row.image && !attachment) throw new Error('当前设备没有原题图片');
    if (currentUser() !== owner) return;
    const essay = 'Topic: ' + row.topic + '\n\nEssay:\n' + row.text;
    const messages = [{ role: 'system', content: 'Grade this essay for ' + row.examType +
      '. Independently score content (task fulfillment and development), organization (coherence and structure), and language (accuracy and range), each from 0 to 100. Return one JSON object with exactly three numeric fields: content, organization, language. No commentary.' },
    { role: 'user', content: attachment ? [{ type: 'text', text: essay }, { type: 'image_url', image_url: { url: attachment } }] : essay }];
    const { obj: result } = await streamAndParseJSON(messages,
      { grading: true, keepalive: true, retryTransport: false, temperature: 0.2, maxTokens: null, reasoningEffort: 'max' },
      value => betaWritingHasDimensions(value) || betaWritingHasDimensions({ dimensions: value }));
    const dimensions = betaWritingHasDimensions(result) ? result.dimensions : result;
    if (currentUser() !== owner) return;
    const rows = betaRevisionRows('betaWritingVersions');
    if (rows.some(item => item.id === row.id)) {
      setSetting('betaWritingVersions', rows.map(item => {
        if (item.id !== row.id) return item;
        const merged = Object.fromEntries(Object.keys(betaWritingDimensionLabels).map(key => {
          const previous = item.grade.dimensions?.[key];
          return [key, betaWritingValidScore(previous) ? previous : dimensions[key]];
        }));
        return { ...item, grade: { ...item.grade, dimensions: merged } };
      }));
    }
  } catch (error) {
    failure = error;
    if (currentUser() === owner && currentMode === 'writing') toastMsg('作文分项评分暂未补齐，可在版本详情中重试');
  } finally {
    betaWritingDimensionJobs.delete(row.id);
    refreshOpenVersion(failure);
  }
}

function renderBetaWritingVersions() {
  const footer = document.querySelector('#writingArea .writing-actions');
  if (!footer) return;
  let panel = document.getElementById('betaWritingVersions');
  if (!panel) {
    panel = document.createElement('details');
    panel.id = 'betaWritingVersions';
    panel.className = 'beta-revision-list';
    footer.after(panel);
  }
  const rows = betaRevisionRows('betaWritingVersions');
  panel.innerHTML = '<summary>作文版本 · ' + rows.length + '</summary>' + (rows.length ? rows.map(row =>
    '<button type="button" class="dict-btn" data-action="beta-writing-version" data-arg1="' + esc(row.id) + '">' +
    esc((row.topic || '图片题').slice(0, 32) + ' · 第 ' + row.version + ' 版 · ' + row.grade.score) + '</button>').join('') :
    '<p>交卷后，可回看批注、基于该版本继续修改，并比较复评分数。</p>');
}

function betaEssayPairs(before, after) {
  const sentences = text => (text.match(/[^.!?\n]+(?:[.!?]+|$)|[^.!?\n]+(?=\n)/g) || []).map(text => text.trim()).filter(Boolean);
  const a = sentences(before), b = sentences(after);
  if (a.length * b.length > 40000) return [[before, after]];
  const matches = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    matches[i][j] = a[i] === b[j] ? 1 + matches[i + 1][j + 1] : Math.max(matches[i + 1][j], matches[i][j + 1]);
  }
  const rows = [];
  let i = 0, j = 0, removed = [], added = [];
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k++) rows.push([removed[k] || '', added[k] || '']);
    removed = []; added = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); rows.push([a[i++], b[j++]]); }
    else if (j === b.length || (i < a.length && matches[i + 1][j] >= matches[i][j + 1])) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  flush();
  return rows;
}

function openBetaWritingVersion(id, reveal = true, error) {
  const rows = betaRevisionRows('betaWritingVersions');
  const row = rows.find(item => item.id === id);
  if (!row) return;
  const previous = rows.find(item => item.group === row.group && item.version === row.version - 1);
  const compare = previous ? '<details open><summary>与第 ' + previous.version + ' 版比较</summary>' +
    '<p>综合评分 ' + esc(previous.grade.score) + ' → ' + esc(row.grade.score) + '</p>' + Object.entries(betaWritingDimensionLabels)
    .map(([key, label]) => '<p>' + label + ' ' + esc(previous.grade.dimensions?.[key] ?? '—') + ' → ' +
      esc(row.grade.dimensions?.[key] ?? '—') + '</p>').join('') +
    '<div class="beta-essay-diff"><b>上一版</b><b>本版</b>' + betaEssayPairs(previous.text, row.text).map(([a, b]) =>
      '<p' + (a !== b ? ' class="is-changed"' : '') + '>' + esc(a) + '</p><p' +
      (a !== b ? ' class="is-changed"' : '') + '>' + esc(b) + '</p>').join('') + '</div></details>' : '';
  const notes = Array.isArray(row.grade.segments) ? row.grade.segments.filter(item => item.note && item.type !== 'correct') : [];
  const missing = row.grade.score !== '草稿' && !betaWritingHasDimensions(row.grade);
  const dimensionsAction = missing ? (betaWritingDimensionJobs.has(row.id) ? '<p role="status">正在补齐分项评分…</p>' :
    '<button type="button" class="dict-btn" data-action="beta-writing-dimensions" data-arg1="' + esc(id) + '">补齐分项评分</button>') : '';
  showModuleFeedback('writing', '作文 · 第 ' + row.version + ' 版',
    '<button type="button" class="dict-btn" data-beta-writing-version="' + esc(id) + '" data-action="beta-writing-restore" data-arg1="' + esc(id) + '">基于此版修改</button>' + dimensionsAction +
    (missing && error ? '<div>' + writingGradeFailureMarkup(error, '分项评分失败') + '</div>' : '') +
    '<details><summary>该版原文与批注</summary><p class="beta-preserve-lines">' + esc(row.text) + '</p>' +
    notes.map(item => '<p><b>' + esc(item.text) + '</b><br>' + esc(item.note) + '</p>').join('') + '</details>' +
    compare + writingGradeMarkup(row.grade), !reveal, reveal);
}

async function restoreBetaWritingVersion(id) {
  const row = betaRevisionRows('betaWritingVersions').find(item => item.id === id);
  if (!row) return;
  const editor = document.getElementById('wText');
  const owner = currentUser();
  if (editor.value.trim() && editor.value !== row.text) saveBetaWritingDraft();
  const image = row.image ? await betaRevisionBlob('readonly', JSON.stringify([owner, 'essay', row.group])).catch(() => null) : null;
  if (currentUser() !== owner || currentMode !== 'writing') return;
  currentTopicImageDataUrl = image || null;
  document.getElementById('wExamType').value = row.examType;
  document.getElementById('wTopicInput').value = row.topic;
  writingAnswerTopic = selectedWritingTopic();
  editor.value = row.text;
  updateTopicDisplay(row.topic);
  annBackToEdit('w');
  updateWordCount();
  saveAnswerDraft('writing');
}

function saveBetaWritingDraft() {
  const text = document.getElementById('wText').value;
  if (!text.trim()) return;
  const { topic, examType, image } = writingAnswerTopic || selectedWritingTopic();
  const group = betaWritingTopicKey(topic, examType, image);
  const rows = betaRevisionRows('betaWritingVersions');
  if (rows.some(row => row.group === group && row.text.trim() === text.trim())) return;
  saveBetaWritingVersion({ text, topic, examType, grade: { score: '草稿' }, image });
}

function betaSpeakingRows() { return betaRevisionRows('betaSpeakingVersions'); }

function saveBetaSpeakingVersion(row) {
  const previous = betaSpeakingRows();
  const rows = [row, ...previous.filter(item => item.id !== row.id)].slice(0, 24);
  setSetting('betaSpeakingVersions', rows);
  for (const stale of previous.slice(23)) {
    if (stale.audio && !rows.some(item => item.id === stale.id)) {
      betaRevisionBlob('readwrite', JSON.stringify([currentUser(), 'audio', stale.id]), null).catch(() => {});
    }
  }
}

function renderBetaSpeakingVersions(root) {
  const region = root.querySelector('[data-beta-speaking-versions]');
  const exercise = root.speakingPractice;
  const rows = betaSpeakingRows().filter(row => row.exerciseId === exercise.id);
  region.innerHTML = '<summary>录音与转写版本 · ' + rows.length + '</summary>' + rows.map(row =>
    '<button type="button" class="dict-btn" data-action="beta-speaking-version" data-arg1="' + esc(row.id) + '">' +
    esc(new Date(row.timestamp).toLocaleString()) + (row.audio ? ' · 录音' : ' · 转写') +
    (row.grade ? ' · ' + esc(row.grade.overall) + '/10' : '') + '</button>').join('');
}

function betaSpeakingPreview(blob) {
  const audio = document.getElementById('speakingPreview');
  if (betaSpeakingPreviewUrl) URL.revokeObjectURL(betaSpeakingPreviewUrl);
  betaSpeakingPreviewUrl = blob ? URL.createObjectURL(blob) : '';
  questionGameAudioBlob = blob || null;
  if (!audio) return;
  if (blob) audio.src = betaSpeakingPreviewUrl;
  else audio.removeAttribute('src');
  audio.hidden = !blob;
}

async function openBetaSpeakingVersion(root, row, feedback = false) {
  const owner = currentUser();
  const exercise = root.speakingPractice;
  if (!row || row.exerciseId !== exercise.id) return;
  const editor = root.querySelector('#speakingTranscript');
  exercise.betaVersionId = row.id;
  editor.value = row.transcript || '';
  betaSpeakingPreview(null);
  const blob = row.audio ? await betaRevisionBlob('readonly', JSON.stringify([owner, 'audio', row.id])).catch(() => null) : null;
  if (currentUser() !== owner || root.speakingPractice !== exercise || !editor.isConnected || exercise.betaVersionId !== row.id) return;
  betaSpeakingPreview(blob);
  const status = root.querySelector('#speakingRecordStatus');
  status.textContent = blob ? '已恢复录音' : row.audio ? '该录音保存在录制它的浏览器' : '已恢复口语稿';
  if (feedback && row.grade) showGamePracticeFeedback('speaking', exercise.title, renderSpeakingGrade(row.grade));
}

function bindBetaSpeaking(root) {
  const exercise = root.speakingPractice;
  const editor = root.querySelector('#speakingTranscript');
  editor.insertAdjacentHTML('afterend', '<details class="beta-revision-list" data-beta-speaking-versions></details>');
  renderBetaSpeakingVersions(root);
  const saved = betaSpeakingRows().find(row => row.exerciseId === exercise.id);
  if (saved) openBetaSpeakingVersion(root, saved);
  editor.addEventListener('input', () => {
    const existing = betaSpeakingRows().find(row => row.id === exercise.betaVersionId);
    if (existing?.grade && existing.audio) return;
    const id = existing && !existing.grade ? existing.id : betaRevisionId();
    exercise.betaVersionId = id;
    saveBetaSpeakingVersion({ ...existing, id, exerciseId: exercise.id, transcript: editor.value.slice(0, 8000),
      audio: Boolean(existing?.audio), grade: null, timestamp: Date.now() });
    renderBetaSpeakingVersions(root);
  });
}

async function recordBetaSpeaking() {
  const root = document.getElementById('questionGameContent');
  const exercise = root.speakingPractice;
  const owner = currentUser();
  const button = root.querySelector('[data-action="speaking-record"]');
  const status = root.querySelector('#speakingRecordStatus');
  if (betaSpeakingRecorder) { betaSpeakingRecorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    status.textContent = '当前浏览器不支持录音，可以输入文字稿。'; return;
  }
  button.disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (currentUser() !== owner || !button.isConnected || currentMode !== 'game' || currentGameTab !== 'speaking') {
      stream.getTracks().forEach(track => track.stop()); return;
    }
    const recorder = new MediaRecorder(stream);
    const id = betaRevisionId();
    const chunks = [];
    const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
    betaSpeakingRecorder = { stop };
    const timer = setTimeout(stop, 120000);
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
      betaSpeakingRecorder = null;
      button.textContent = '重新录制';
      if (!chunks.length || currentUser() !== owner) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      let saved = true;
      try { await betaRevisionBlob('readwrite', JSON.stringify([owner, 'audio', id]), blob); }
      catch (_) { saved = false; }
      if (currentUser() !== owner) return;
      const row = { id, exerciseId: exercise.id, timestamp: Date.now(), transcript: '', audio: saved };
      if (saved) saveBetaSpeakingVersion(row);
      if (root.speakingPractice !== exercise || !button.isConnected) return;
      exercise.betaVersionId = id;
      root.querySelector('#speakingTranscript').value = '';
      betaSpeakingPreview(blob);
      status.textContent = saved ? '录音已保存' : '浏览器存储失败，可在本页播放或评分。';
      renderBetaSpeakingVersions(root);
    };
    recorder.start(1000);
    button.textContent = '停止录音';
    status.textContent = '录音中 · 最长 2 分钟';
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    status.textContent = '无法启动录音：' + error.message;
  } finally { button.disabled = false; }
}

function saveBetaSpeakingGrade(exercise, id, grade) {
  const row = betaSpeakingRows().find(item => item.id === id);
  const next = { ...row, id: row?.id || betaRevisionId(), exerciseId: exercise.id,
    timestamp: Date.now(), transcript: grade.transcript, grade, audio: Boolean(row?.audio) };
  saveBetaSpeakingVersion(next);
  const root = document.getElementById('questionGameContent');
  if (root?.speakingPractice === exercise && root.querySelector('[data-beta-speaking-versions]')) {
    renderBetaSpeakingVersions(root);
    if (exercise.betaVersionId === id) {
      exercise.betaVersionId = next.id;
      const editor = root.querySelector('#speakingTranscript');
      if (!editor.value.trim()) editor.value = next.transcript;
    }
  }
}

registerAction('beta-writing-version', function () { openBetaWritingVersion(this.dataset.arg1); });
registerAction('beta-writing-restore', function () { restoreBetaWritingVersion(this.dataset.arg1); });
registerAction('beta-writing-dimensions', function () {
  const row = betaRevisionRows('betaWritingVersions').find(item => item.id === this.dataset.arg1);
  if (row) fillBetaWritingDimensions(row);
});
registerAction('beta-speaking-version', function () {
  const row = betaSpeakingRows().find(item => item.id === this.dataset.arg1);
  if (row) openBetaSpeakingVersion(document.getElementById('questionGameContent'), row, true);
});

registerAction('toggle-writing-topic', function () {
  setWritingTopicOpen(document.getElementById('wTopicDisplay').hidden);
});

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('wText')?.addEventListener('input', () => saveAnswerDraft('writing'));
  if (!betaPracticeEnabled()) return;
  window.addEventListener('pagehide', () => betaSpeakingRecorder?.stop());
});
