/* ============================================================
   App module: Listening media, playback controls and volume amplification.
============================================================ */
'use strict';

const LISTENING_VOLUME_MAX = 300;
const LISTENING_VOLUME_DEFAULT = 180;
const LISTENING_VOLUME_KEY = 'listeningVolumePercent';
const listeningWaveformCache = new Map();

function listeningWaveformPeaks(buffer) {
  const peaks = new Float32Array(Math.min(240, buffer.length));
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < peaks.length; i++) {
      const end = Math.floor((i + 1) * samples.length / peaks.length);
      let peak = peaks[i];
      for (let j = Math.floor(i * samples.length / peaks.length); j < end; j++) {
        peak = Math.max(peak, Math.abs(samples[j]));
      }
      peaks[i] = peak;
    }
  }
  const scale = Math.max(0.05, ...peaks);
  return peaks.map(peak => Math.sqrt(peak / scale));
}

function drawListeningWaveform(session) {
  const { waveform, peaks, audio } = session;
  if (!peaks?.length) return;
  const width = waveform.clientWidth;
  const height = waveform.clientHeight;
  if (!width || !height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * density);
  const pixelHeight = Math.round(height * density);
  if (waveform.width !== pixelWidth) waveform.width = pixelWidth;
  if (waveform.height !== pixelHeight) waveform.height = pixelHeight;
  const context = waveform.getContext('2d');
  if (!context) return;
  const style = getComputedStyle(waveform);
  const position = Number.isFinite(audio.duration) && audio.duration > 0
    ? Math.max(0, Math.min(1, audio.currentTime / audio.duration)) * width : 0;
  const count = Math.min(peaks.length, Math.max(1, Math.floor(width / 4)));
  const pitch = width / count;
  const accent = style.getPropertyValue('--primary').trim();
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);
  for (let i = 0; i < count; i++) {
    const end = Math.floor((i + 1) * peaks.length / count);
    let peak = 0;
    for (let j = Math.floor(i * peaks.length / count); j < end; j++) peak = Math.max(peak, peaks[j]);
    const size = Math.max(2, peak * (height - 8));
    context.globalAlpha = i * pitch < position ? 1 : 0.45;
    context.fillStyle = i * pitch < position ? accent : style.color;
    context.fillRect(i * pitch + 1, (height - size) / 2, Math.max(1, pitch - 2), size);
  }
  context.globalAlpha = 1;
  context.fillStyle = accent;
  context.fillRect(Math.min(position, width - 2), 3, 2, height - 6);
}

async function loadListeningWaveform(session, blob) {
  if (!session.waveform) return;
  const AudioDecoder = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AudioDecoder) return;
  const signal = session.controller.signal;
  const key = session.fileAudio ? session.audio.src : blob;
  const source = session.audio.src;
  try {
    let peaks = listeningWaveformCache.get(key);
    if (!peaks) {
      let recording = blob;
      if (!recording) {
        const response = await fetch(key, { signal, priority: 'low' });
        if (!response.ok) return;
        recording = await response.blob();
      }
      const bytes = await recording.arrayBuffer();
      if (signal.aborted) return;
      const decoder = new AudioDecoder(1, 1, 16000);
      peaks = listeningWaveformPeaks(await decoder.decodeAudioData(bytes));
      if (signal.aborted || !peaks.length) return;
      if (listeningWaveformCache.size >= 12) listeningWaveformCache.delete(listeningWaveformCache.keys().next().value);
      listeningWaveformCache.set(key, peaks);
    }
    if (signal.aborted || session.audio.src !== source) return;
    session.peaks = peaks;
    session.waveform.parentElement.classList.add('has-waveform');
    drawListeningWaveform(session);
  } catch (_) {
    // Playback and the native seek control remain available when decoding fails.
  }
}

function listeningVolumeLimit(session) {
  return session.gainUnavailable || !(window.AudioContext || window.webkitAudioContext) ? 100 : LISTENING_VOLUME_MAX;
}

function setListeningVolume(session, value) {
  const max = listeningVolumeLimit(session);
  const percent = Math.min(max, Math.max(0, Math.round(value)));
  session.volume = percent;
  if (session.gain) {
    session.gain.gain.setTargetAtTime(percent / 100, session.audioContext.currentTime, 0.015);
  } else {
    session.audio.volume = Math.min(1, percent / 100);
  }
  return percent;
}

function enableListeningGain(session) {
  if (!session.audioContext && listeningVolumeLimit(session) > 100) {
    let context;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      context = new AudioContextClass();
      const gain = context.createGain();
      const compressor = context.createDynamicsCompressor();
      // Tame peaks after gain so louder recordings do not overload as easily.
      compressor.threshold.value = -5;
      compressor.knee.value = 4;
      compressor.ratio.value = 20;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;
      gain.gain.value = session.volume / 100;
      gain.connect(compressor);
      compressor.connect(context.destination);
      context.createMediaElementSource(session.audio).connect(gain);
      session.audioContext = context;
      session.gain = gain;
      session.audio.volume = 1;
    } catch (_) {
      context?.close().catch(() => {});
      session.gainUnavailable = true;
      session.syncVolumeControls(session.volume);
    }
  }
  if (session.audioContext && session.audioContext.state !== 'running') {
    // Request resume directly from the play gesture, before fetching TTS.
    void session.audioContext.resume().catch(() => {});
  }
}

function renderListeningExercise(root, exercise) {
  stopListeningPlayer();
  const original = exercise.format === 'shanghai-gaokao-listening-original';
  const segmented = hasListeningPracticeAudio(exercise);
  const groupStarts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 16];
  const groupLabel = index => index < 10 ? '第 ' + (index + 1) + ' 题' : ['第 11–13 题', '第 14–16 题', '第 17–20 题'][index - 10];
  const picker = segmented ? '<label>题组<select data-listening-segment aria-label="合成朗读题组">' +
    groupStarts.map((_, i) => '<option value="' + i + '">' + groupLabel(i) + '</option>').join('') + '</select></label>' : '';
  const notice = [exercise.optionOrder === 'permuted' && '原卷选项已重排', exercise.audioNote,
    segmented && '无原录音，按题组点播 ElevenLabs 合成朗读'].filter(Boolean).join(' · ');
  const maxPoints = exercise.questions.reduce((total, question) => total + (question.points || 1), 0);
  const headings = { 0: 'Section A · 短对话', 10: 'Section B · 短文一', 13: 'Section B · 短文二', 16: 'Section B · 长对话' };
  const questions = exercise.questions.map((item, index) => {
    const heading = item.section && headings[index] ? '<h3>' + headings[index] + '</h3>' : '';
    const label = original ? '第 ' + (index + 1) + ' 题' : (index + 1) + '. ' + item.question;
    const group = groupStarts.indexOf(index);
    const play = segmented && group >= 0 ? ' <button type="button" class="dict-btn" data-listening-play-segment="' + group +
      '" aria-label="合成朗读' + groupLabel(group) + '">▶ 合成朗读</button>' : '';
    const options = item.options.map((option, choice) =>
      '<label data-listening-choice="' + choice + '"><input type="radio" name="listen-' + index + '" value="' + choice + '"><span>' +
      String.fromCharCode(65 + choice) + '. ' + esc(option) + '</span></label>').join('');
    return heading + '<fieldset class="qg-question" data-listening-question="' + index + '"><legend>' + esc(label) + play +
      ' <button type="button" class="qg-listening-flag" data-action="listening-flag" data-arg1="' + index +
      '" aria-label="关注第 ' + (index + 1) + ' 题" aria-pressed="false" title="标记这道题，稍后复听">☆</button></legend>' + options +
      '<div class="qg-listening-review" data-listening-review hidden></div></fieldset>';
  }).join('');
  const rates = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  const version = new URL(location.href).searchParams.get('version');
  const waveformEnabled = ['beta', 'beta/'].includes(version) || /^\/english-beta(?:\/|$)/.test(location.pathname);
  const seek = '<input type="range" min="0" max="1000" value="0" step="1" data-listening-seek aria-label="听力播放进度" disabled>';
  const timeline = waveformEnabled ? '<div class="qg-listening-timeline"><canvas data-listening-waveform aria-hidden="true"></canvas>' + seek + '</div>' : seek;
  root.innerHTML = `<div class="qg-head">
    <div><h2>🎧 听力理解</h2><p>${esc(exercise.title || '听力专项')} · ${exercise.questions.length} 题${original ? ' / ' + maxPoints + ' 分' : ' · AI 练习'}</p>${notice ? '<p>' + esc(notice) + '</p>' : ''}</div>
    <div class="qg-listening-sources">${original ? '' : '<button type="button" class="send-btn" data-action="listening-original">高考真题</button>'}
      <button type="button" class="send-btn" data-action="listening-generate">AI 出题</button></div>
  </div>
  ${questionGameBankControls('listening', exercise.id)}
  <section class="qg-listening-player" aria-label="听力播放器">
    <div class="qg-listening-controls">
      ${picker}
      <button type="button" class="send-btn qg-play-audio" data-action="listening-toggle" aria-label="播放听力">▶ 播放</button>
      <div class="qg-listening-jump"><button type="button" data-action="listening-jump" data-argc="1" data-arg1="-10" aria-label="后退 10 秒" disabled>↶ 10 秒</button>
      <button type="button" data-action="listening-jump" data-argc="1" data-arg1="10" aria-label="前进 10 秒" disabled>10 秒 ↷</button></div>
      <label>倍速 <select data-listening-rate aria-label="播放倍速">${rates.map(rate => '<option value="' + rate + '">' + rate + '×</option>').join('')}</select></label>
      <div class="qg-listening-volume">
        <label>音量 <input type="range" min="0" step="1" data-listening-volume aria-label="听力音量"></label>
        <label><input type="number" min="0" step="1" inputmode="numeric" data-listening-volume-number aria-label="听力音量百分比">%</label>
      </div>
    </div>
    <div class="qg-listening-progress"><span data-listening-current>0:00</span>${timeline}<span data-listening-duration>--:--</span></div>
    <div class="qg-listening-status" data-listening-status role="status"></div>
    <audio data-listening-audio preload="${original ? 'metadata' : 'none'}" hidden></audio>
  </section>
  <div class="qg-listen-questions">${questions}</div>
  <button type="button" class="send-btn" data-action="listening-submit">提交答案</button>
  <div id="qgFeedback" class="qg-feedback" aria-live="polite"></div>`;
  const session = {
    root, exercise, original: original && !segmented, fileAudio: original,
    ...(segmented ? { segmentIndex: 0, segments: exercise.practiceCues } : {}),
    audio: root.querySelector('[data-listening-audio]'),
    waveform: root.querySelector('[data-listening-waveform]'),
    controller: new AbortController(),
    loading: false, error: '', url: '', started: false, flagged: new Set()
  };
  if (typeof beginLearningTiming === 'function') beginLearningTiming(session, exercise.questions.length);
  listeningSession = session;
  bindListeningControls(session);
  root.querySelectorAll('input[name^="listen-"]').forEach(control => control.addEventListener('change', () => {
    if (control.checked) markLearningResponse(session, Number(control.name.slice('listen-'.length)));
  }));
  if (session.waveform && typeof ResizeObserver === 'function') {
    session.waveformObserver = new ResizeObserver(() => drawListeningWaveform(session));
    session.waveformObserver.observe(session.waveform);
  }
  if (session.fileAudio) {
    session.audio.src = exercise.audioFile;
    void loadListeningWaveform(session);
  }
  if (typeof bindBetaPracticeAttempt === 'function') bindBetaPracticeAttempt(root, session, 'listening', exercise, exercise.questions.length);
  for (const index of session.flagged) updateListeningFlag(session, index);
  root.querySelector('.qg-listen-questions').addEventListener('change', event => {
    if (!session.review || event.target.type !== 'radio') return;
    session.review = null;
    renderListeningReview(session);
    root.querySelector('#qgFeedback').replaceChildren();
    resetAnalysisForMode('game');
  }, { signal: session.controller.signal });
}

function updateListeningFlag(session, index) {
  const question = session.root.querySelector('[data-listening-question="' + index + '"]');
  const button = question?.querySelector('[data-action="listening-flag"]');
  if (!button) return;
  const flagged = session.flagged.has(index);
  button.setAttribute('aria-pressed', String(flagged));
  button.textContent = flagged ? '★' : '☆';
  button.title = flagged ? '取消关注' : '标记这道题，稍后复听';
}

function showListeningSubmission(session) {
  const { rows, score, maxScore } = session.review;
  const correct = rows.filter(row => row.correct).length;
  const feedback = session.root.querySelector('#qgFeedback');
  feedback.textContent = '答对 ' + correct + '/' + rows.length + ' · 得分 ' + score + '/' + maxScore;
  feedback.insertAdjacentHTML('beforeend', listeningTranscriptMarkup(listeningAudioText(session.exercise)));
  renderListeningReview(session);
}

function restoreListeningReview(record) {
  const session = listeningSession;
  if (record?.type !== 'listening' || !session || record.exerciseId !== session.exercise.id ||
      record.retryOnly || record.rows?.length !== session.exercise.questions.length ||
      betaPracticeDrafts().some(draft => draft.type === 'listening' && draft.id === record.exerciseId)) return;
  const selected = record.rows.map(row => {
    const index = row.number - 1;
    const question = session.exercise.questions[index];
    const choice = question?.options.findIndex((_, option) => gamePracticeAnswer(question.options, option) === row.response);
    if (!(choice >= 0)) return null;
    return session.root.querySelector('input[name="listen-' + index + '"][value="' + choice + '"]');
  });
  if (!selected.every(Boolean)) return;
  selected.forEach(input => { input.checked = true; });
  session.flagged = new Set(record.rows.filter(row => row.flagged).map(row => row.number - 1));
  for (let index = 0; index < session.exercise.questions.length; index++) updateListeningFlag(session, index);
  session.review = record;
  session.lastAttempt = { id: record.id, signature: JSON.stringify(record.rows.map(row => row.response)) };
  session.graded = true;
  showListeningSubmission(session);
}

function renderListeningReview(session) {
  const record = session.review;
  for (const [index, question] of session.exercise.questions.entries()) {
    const field = session.root.querySelector('[data-listening-question="' + index + '"]');
    if (!field) continue;
    const row = record?.rows.find(item => item.number === index + 1);
    const expected = row ? field.querySelector('[data-listening-choice="' + question.answer + '"]') : null;
    const selected = row ? field.querySelector('input:checked')?.closest('label') : null;
    for (const option of field.querySelectorAll('[data-listening-choice]')) {
      option.classList.toggle('qg-listening-right', option === expected);
      option.classList.toggle('qg-listening-wrong', option === selected && !row?.correct);
    }
    const region = field.querySelector('[data-listening-review]');
    region.hidden = !row;
    const explanation = row && record.explanations?.find(item => item.number === row.number);
    region.innerHTML = row ? '<strong class="' + (row.correct ? 'qg-correct' : 'qg-error') + '">' +
      (row.correct ? '✓ 答对' : '✗ 答错') + '</strong><div>你的答案 · ' + esc(row.response) +
      '</div><div>标准答案 · ' + esc(row.expected) + '</div>' +
      (row.note ? '<p>' + esc(row.note) + '</p>' : '') +
      (explanation ? '<details' + (region.querySelector('details')?.open ? ' open' : '') + '><summary>AI 错题讲解</summary>' +
        (explanation.evidence ? '<p lang="en">“' + esc(explanation.evidence) + '”</p>' : '') +
        '<p>' + esc(explanation.explanation) + '</p></details>' : '') : '';
  }
}

registerAction('listening-flag', function (event) {
  const session = listeningSession;
  const index = Number(this.dataset.arg1);
  if (event.type !== 'click' || !session?.exercise.questions[index]) return;
  if (session.flagged.has(index)) session.flagged.delete(index);
  else session.flagged.add(index);
  updateListeningFlag(session, index);
  if (session.review?.rows.some(row => row.number === index + 1)) {
    const latest = gamePracticeHistory().find(row => row.id === session.review.id) || session.review;
    const rows = latest.rows.map(row => row.number === index + 1 ? { ...row, flagged: session.flagged.has(index) } : row);
    session.review = { ...latest, rows };
    gamePracticeSave(session.review);
    openGamePracticeRecord(session.review.id, false);
  } else session.betaAttempt?.saveDraft();
});

function stopListeningPlayer() {
  if (!listeningSession) return;
  const session = listeningSession;
  listeningSession = null;
  session.controller.abort();
  session.waveformObserver?.disconnect();
  AudioManager.releasePlayer(session.audio);
  session.audio.pause();
  session.audio.removeAttribute('src');
  session.audio.load();
  session.audioContext?.close().catch(() => {});
  if (session.url) URL.revokeObjectURL(session.url);
}

async function getListeningAudio(session) {
  const text = listeningSpeechText(session.exercise);
  if (!text) throw new Error('当前题组没有可用的语音原稿');
  const voice = typeof defaultTtsVoice === 'function' ? defaultTtsVoice() : ELEVEN_VOICE_ID;
  const cacheKey = voice + ':' + ELEVEN_MODEL + ':' + text;
  const cached = questionGameAudioCache.get(cacheKey);
  if (cached) return cached;
  const taskId = typeof registerAsyncTask === 'function' ? registerAsyncTask({ type: 'audio', label: '听力音频', stage: '生成音频' }) : null;
  try {
    const response = await fetch((BACKEND_URL || '') + '/api/proxy/tts/' + voice, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ text, model_id: ELEVEN_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
      signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(45000)])
    });
    if (!response.ok) throw new Error('语音生成失败（HTTP ' + response.status + '）');
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith('audio/')) throw new Error('语音服务没有返回可播放的音频');
    if (questionGameAudioCache.size >= 6) questionGameAudioCache.delete(questionGameAudioCache.keys().next().value);
    questionGameAudioCache.set(cacheKey, blob);
    if (taskId && typeof completeAsyncTask === 'function') completeAsyncTask(taskId, '音频已缓存');
    return blob;
  } catch (error) {
    if (taskId && typeof failAsyncTask === 'function') failAsyncTask(taskId, error);
    throw error;
  }
}

// A practice prompt may reuse the same cached recording more than once.
// The temporary URL belongs to one playback, including aborts and failures.
async function withListeningSpeechUrl(controller, script, play) {
  controller.signal.throwIfAborted();
  const blob = await getListeningAudio({ controller, exercise: { script } });
  controller.signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  try { await play(url); }
  finally { URL.revokeObjectURL(url); }
}

async function toggleListeningPlayback() {
  const session = listeningSession;
  if (!session || session.loading) return;
  const { audio } = session;
  if (!audio.paused) { audio.pause(); return; }
  session.error = '';
  try {
    enableListeningGain(session);
    if (!session.fileAudio && !session.url) {
      session.loading = true;
      syncListeningPlayer(session);
      const blob = await getListeningAudio(session);
      if (listeningSession !== session) return;
      session.url = URL.createObjectURL(blob);
      audio.src = session.url;
      void loadListeningWaveform(session, blob);
    }
    if (audio.error && session.fileAudio) audio.load();
    const segment = session.segments?.[session.segmentIndex];
    if (segment && (!session.started || audio.currentTime >= segment.end)) audio.currentTime = segment.start;
    else if (audio.ended) audio.currentTime = 0;
    AudioManager.claimPlayer(audio);
    await audio.play();
  } catch (error) {
    AudioManager.releasePlayer(audio);
    if (listeningSession !== session) return;
    session.error = error.name === 'TimeoutError' ? '语音生成超时，请重试'
      : error.name === 'NotAllowedError' ? '音频已准备好，请再点一次播放'
        : session.error || error.message || '听力暂时无法播放';
  } finally {
    session.loading = false;
    syncListeningPlayer(session);
  }
}

function changeListeningSegment(session, index) {
  if (session !== listeningSession || session.loading ||
      !Number.isInteger(index) || !session.segments?.[index]) return false;
  if (index === session.segmentIndex) return true;
  AudioManager.releasePlayer(session.audio);
  session.audio.pause();
  session.started = false;
  session.error = '';
  session.segmentIndex = index;
  session.audio.currentTime = session.segments[index].start;
  session.root.querySelector('[data-listening-segment]').value = String(index);
  syncListeningPlayer(session);
  return true;
}

function bindListeningControls(session) {
  const { root, audio, controller } = session;
  const seek = root.querySelector('[data-listening-seek]');
  const volume = root.querySelector('[data-listening-volume]');
  const volumeNumber = root.querySelector('[data-listening-volume-number]');
  const rate = root.querySelector('[data-listening-rate]');
  const listen = { signal: controller.signal };
  if (session.segments) {
    const picker = root.querySelector('[data-listening-segment]');
    picker.addEventListener('change', () => changeListeningSegment(session, Number(picker.value)), listen);
    session.segmentButtons = root.querySelectorAll('[data-listening-play-segment]');
    for (const button of session.segmentButtons) {
      button.addEventListener('click', () => {
        if (changeListeningSegment(session, Number(button.dataset.listeningPlaySegment))) void toggleListeningPlayback();
      }, listen);
    }
  }
  const legacyVolume = getSetting('listeningVolume', null);
  const savedVolume = getSetting(LISTENING_VOLUME_KEY,
    Number.isFinite(legacyVolume) && legacyVolume !== 0.8 ? legacyVolume * 100 : LISTENING_VOLUME_DEFAULT);
  session.syncVolumeControls = value => {
    const max = listeningVolumeLimit(session);
    volume.max = volumeNumber.max = String(max);
    volume.value = volumeNumber.value = String(setListeningVolume(session, value));
    volume.setAttribute('aria-valuetext', volume.value + '%');
  };
  session.syncVolumeControls(Number.isFinite(savedVolume) ? savedVolume : LISTENING_VOLUME_DEFAULT);
  const savedRate = String(getSetting('listeningRate', 1));
  rate.value = [...rate.options].some(option => option.value === savedRate) ? savedRate : '1';
  audio.defaultPlaybackRate = audio.playbackRate = Number(rate.value);
  seek.addEventListener('input', () => {
    if (Number.isFinite(audio.duration)) {
      const segment = session.segments?.[session.segmentIndex];
      audio.currentTime = Math.max(segment?.start ?? 0,
        Math.min(segment?.end ?? audio.duration, Number(seek.value) / 1000 * audio.duration));
    }
    syncListeningPlayer(session);
  }, listen);
  const saveVolume = () => setSetting(LISTENING_VOLUME_KEY, session.volume);
  volume.addEventListener('input', () => session.syncVolumeControls(volume.valueAsNumber), listen);
  volume.addEventListener('change', saveVolume, listen);
  const commitVolumeNumber = () => {
    const entered = volumeNumber.valueAsNumber;
    const previous = session.volume;
    session.syncVolumeControls(Number.isFinite(entered) ? entered : session.volume);
    if (session.volume !== previous) saveVolume();
  };
  volumeNumber.addEventListener('blur', commitVolumeNumber, listen);
  volumeNumber.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      commitVolumeNumber();
      volumeNumber.blur();
    }
  }, listen);
  rate.addEventListener('change', () => {
    audio.defaultPlaybackRate = audio.playbackRate = Number(rate.value);
    setSetting('listeningRate', audio.playbackRate);
  }, listen);
  for (const event of ['loadedmetadata', 'seeked', 'durationchange', 'waiting']) {
    audio.addEventListener(event, () => syncListeningPlayer(session), listen);
  }
  audio.addEventListener('timeupdate', () => {
    const segment = session.segments?.[session.segmentIndex];
    if (segment && !audio.paused && audio.currentTime >= segment.end) {
      audio.pause();
      audio.currentTime = segment.end;
    }
    syncListeningPlayer(session);
  }, listen);
  audio.addEventListener('playing', () => {
    session.started = true;
    syncListeningPlayer(session);
  }, listen);
  for (const event of ['pause', 'ended', 'error']) {
    audio.addEventListener(event, () => {
      if (event === 'pause' && !audio.paused) return;
      AudioManager.releasePlayer(audio);
      if (event === 'error') {
        session.error = '录音加载失败，请重试';
        if (session.url) { URL.revokeObjectURL(session.url); session.url = ''; }
      }
      syncListeningPlayer(session);
    }, listen);
  }
  syncListeningPlayer(session);
}

function jumpListeningAudio(seconds) {
  const session = listeningSession;
  const audio = session?.audio;
  const delta = Number(seconds);
  if (audio && Number.isFinite(audio.duration) && Number.isFinite(delta)) {
    const segment = session.segments?.[session.segmentIndex];
    audio.currentTime = Math.max(segment?.start ?? 0,
      Math.min(segment?.end ?? audio.duration, audio.currentTime + delta));
    syncListeningPlayer(listeningSession);
  }
}

function syncListeningPlayer(session) {
  if (!session || listeningSession !== session) return;
  const { root, audio } = session;
  const button = root.querySelector('.qg-play-audio');
  const seek = root.querySelector('[data-listening-seek]');
  const current = root.querySelector('[data-listening-current]');
  const duration = root.querySelector('[data-listening-duration]');
  const status = root.querySelector('[data-listening-status]');
  const format = value => Number.isFinite(value) && value >= 0 ? Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0') : '--:--';
  const playing = !audio.paused && !audio.ended;
  const segment = session.segments?.[session.segmentIndex];
  const ended = audio.ended || (segment && audio.currentTime >= segment.end);
  const ready = Number.isFinite(audio.duration) && audio.duration > 0;
  const label = session.loading ? '正在生成语音…' : playing ? '暂停' : ended ? '重播' : session.error ? '重试播放' : session.started ? '继续' : '播放';
  button.disabled = session.loading;
  button.textContent = (playing ? '⏸ ' : '▶ ') + label;
  button.setAttribute('aria-label', label + '听力');
  if (session.segments) {
    root.querySelector('[data-listening-segment]').disabled = session.loading;
    for (const control of session.segmentButtons) {
      const index = Number(control.dataset.listeningPlaySegment);
      control.disabled = session.loading;
      const currentGroup = index === session.segmentIndex;
      const active = currentGroup && (session.started || session.loading || session.error);
      const action = active ? (session.error ? '请重试' : label) : '合成朗读';
      const content = (currentGroup && playing ? '⏸ ' : '▶ ') + action;
      if (control.textContent !== content) {
        control.textContent = content;
        control.setAttribute('aria-label', action + root.querySelector('[data-listening-segment]').options[index].text);
      }
    }
  }
  current.textContent = format(audio.currentTime);
  duration.textContent = format(audio.duration);
  seek.disabled = !ready;
  if (ready) {
    seek.value = String(Math.round(audio.currentTime / audio.duration * 1000));
    seek.setAttribute('aria-valuetext', current.textContent + ' / ' + duration.textContent);
  } else { seek.value = '0'; seek.removeAttribute('aria-valuetext'); }
  drawListeningWaveform(session);
  root.querySelectorAll('[data-action="listening-jump"]').forEach(control => { control.disabled = !ready; });
  status.textContent = session.error || (session.loading ? '正在准备音频' : ended ? '播放结束'
    : playing ? (audio.readyState < 3 ? '缓冲中…' : '播放中') : session.started ? '已暂停'
      : session.segments ? 'ElevenLabs 合成 · 点击播放所选题组的材料与提问'
        : session.original ? '配套录音 · 题干随录音播放' : 'ElevenLabs 合成 · 播放对话和短文');
}

