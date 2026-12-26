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
  const key = session.original ? session.audio.src : blob;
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
  const headings = { 0: 'Section A · 短对话', 10: 'Section B · 短文一', 13: 'Section B · 短文二', 16: 'Section B · 长对话' };
  const questions = exercise.questions.map((item, index) => {
    const heading = item.section && headings[index] ? '<h3>' + headings[index] + '</h3>' : '';
    const label = original ? '第 ' + (index + 1) + ' 题' : (index + 1) + '. ' + item.question;
    const options = item.options.map((option, choice) =>
      '<label><input type="radio" name="listen-' + index + '" value="' + choice + '"><span>' +
      String.fromCharCode(65 + choice) + '. ' + esc(option) + '</span></label>').join('');
    return heading + '<fieldset class="qg-question"><legend>' + esc(label) + '</legend>' + options + '</fieldset>';
  }).join('');
  const rates = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  const version = new URL(location.href).searchParams.get('version');
  const waveformEnabled = ['beta', 'beta/'].includes(version) || /^\/english-beta(?:\/|$)/.test(location.pathname);
  const seek = '<input type="range" min="0" max="1000" value="0" step="1" data-listening-seek aria-label="听力播放进度" disabled>';
  const timeline = waveformEnabled ? '<div class="qg-listening-timeline"><canvas data-listening-waveform aria-hidden="true"></canvas>' + seek + '</div>' : seek;
  root.innerHTML = `<div class="qg-head">
    <div><h2>🎧 听力理解</h2><p>${esc(exercise.title || '听力专项')} · ${exercise.questions.length} 题${original ? ' / 25 分' : ' · AI 练习'}</p></div>
    <div class="qg-listening-sources">${original ? '' : '<button type="button" class="send-btn" data-action="listening-original">高考真题</button>'}
      <button type="button" class="send-btn" data-action="listening-generate">AI 出题</button></div>
  </div>
  ${questionGameBankControls('listening', exercise.id)}
  <section class="qg-listening-player" aria-label="听力播放器">
    <div class="qg-listening-controls">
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
    <div class="qg-listening-status" data-listening-status role="status">${original ? '配套录音 · 题干随录音播放' : 'ElevenLabs 合成 · 播放对话和短文'}</div>
    <audio data-listening-audio preload="${original ? 'metadata' : 'none'}" hidden></audio>
  </section>
  <div class="qg-listen-questions">${questions}</div>
  <button type="button" class="send-btn" data-action="listening-submit">提交答案</button>
  <div id="qgFeedback" class="qg-feedback" aria-live="polite"></div>`;
  const session = {
    root, exercise, original,
    audio: root.querySelector('[data-listening-audio]'),
    waveform: root.querySelector('[data-listening-waveform]'),
    controller: new AbortController(),
    loading: false, error: '', url: '', started: false
  };
  listeningSession = session;
  bindListeningControls(session);
  if (session.waveform && typeof ResizeObserver === 'function') {
    session.waveformObserver = new ResizeObserver(() => drawListeningWaveform(session));
    session.waveformObserver.observe(session.waveform);
  }
  if (original) {
    session.audio.src = exercise.audioFile;
    void loadListeningWaveform(session);
  }
  if (typeof bindBetaPracticeAttempt === 'function') bindBetaPracticeAttempt(root, session, 'listening', exercise, exercise.questions.length);
}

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
  const cacheKey = ELEVEN_VOICE_ID + ':' + ELEVEN_MODEL + ':' + text;
  const cached = questionGameAudioCache.get(cacheKey);
  if (cached) return cached;
  const response = await fetch((BACKEND_URL || '') + '/api/proxy/tts/' + ELEVEN_VOICE_ID, {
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
  return blob;
}

async function toggleListeningPlayback() {
  const session = listeningSession;
  if (!session || session.loading) return;
  const { audio } = session;
  if (!audio.paused) { audio.pause(); return; }
  session.error = '';
  try {
    enableListeningGain(session);
    if (!session.original && !session.url) {
      session.loading = true;
      syncListeningPlayer(session);
      const blob = await getListeningAudio(session);
      if (listeningSession !== session) return;
      session.url = URL.createObjectURL(blob);
      audio.src = session.url;
      void loadListeningWaveform(session, blob);
    }
    if (audio.error && session.original) audio.load();
    if (audio.ended) audio.currentTime = 0;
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

function bindListeningControls(session) {
  const { root, audio, controller } = session;
  const seek = root.querySelector('[data-listening-seek]');
  const volume = root.querySelector('[data-listening-volume]');
  const volumeNumber = root.querySelector('[data-listening-volume-number]');
  const rate = root.querySelector('[data-listening-rate]');
  const listen = { signal: controller.signal };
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
    if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value) / 1000 * audio.duration;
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
  for (const event of ['loadedmetadata', 'timeupdate', 'seeked', 'durationchange', 'waiting']) {
    audio.addEventListener(event, () => syncListeningPlayer(session), listen);
  }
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
  const audio = listeningSession?.audio;
  const delta = Number(seconds);
  if (audio && Number.isFinite(audio.duration) && Number.isFinite(delta)) {
    audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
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
  const ready = Number.isFinite(audio.duration) && audio.duration > 0;
  const label = session.loading ? '正在生成语音…' : playing ? '暂停' : audio.ended ? '重播' : session.error ? '重试播放' : session.started ? '继续' : '播放';
  button.disabled = session.loading;
  button.textContent = (playing ? '⏸ ' : '▶ ') + label;
  button.setAttribute('aria-label', label + '听力');
  current.textContent = format(audio.currentTime);
  duration.textContent = format(audio.duration);
  seek.disabled = !ready;
  if (ready) {
    seek.value = String(Math.round(audio.currentTime / audio.duration * 1000));
    seek.setAttribute('aria-valuetext', current.textContent + ' / ' + duration.textContent);
  }
  drawListeningWaveform(session);
  root.querySelectorAll('[data-action="listening-jump"]').forEach(control => { control.disabled = !ready; });
  status.textContent = session.error || (session.loading ? '正在准备音频' : audio.ended ? '播放结束'
    : playing ? (audio.readyState < 3 ? '缓冲中…' : '播放中') : session.started ? '已暂停'
      : session.original ? '配套录音 · 题干随录音播放' : 'ElevenLabs 合成 · 播放对话和短文');
}
