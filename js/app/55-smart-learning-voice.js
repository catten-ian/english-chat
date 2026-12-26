/* ============================================================
   App module: Smart Learning listening, recording and dual speech evaluation
   合成和双评均由用户主动触发。录音只在此浏览器保存，活动中仅记本地引用。
   ============================================================ */
'use strict';

const SMART_LEARNING_VOICE_FIELDS = Object.freeze({
  pronunciation: '发音', fluency: '流利度', integrity: '完整度', content: '任务完成', grammar: '语法', vocabulary: '词汇'
});
const SMART_LEARNING_VOICE_PROVIDERS = Object.freeze({ xfyun: '讯飞', chivox: '驰声' });
const smartLearningVoiceMemory = new Map();
let smartLearningVoiceActive = null;
let smartLearningDemoActive = null;

// Only allow data needed to present a task. Never take URLs, grades, transcripts,
// recording identifiers, credentials or engine parameters from a tutor response.
function smartLearningVoiceSpec(activity) {
  const text = (value, limit) => {
    if (typeof value !== 'string' || value.length > limit ||
        /(?:https?|ftp|javascript|data|blob|file):|www\.|\/\/|<[^>]*>|\[\[|\[(?:keypoints?|keywords?|content|topic|choice)\]|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i.test(value)) return '';
    return value.replace(/\s+/g, ' ').trim();
  };
  const result = {};
  const { audio, speech } = activity || {};
  const script = text(audio?.text, 2600);
  if (script && ['stimulus', 'question', 'example'].includes(audio.role)) {
    result.audio = { text: script, role: audio.role };
    if (audio.role !== 'example' && Number.isInteger(audio.maxPlays) && audio.maxPlays >= 1 && audio.maxPlays <= 5) {
      result.audio.maxPlays = audio.maxPlays;
    }
  }
  if (['sentence', 'paragraph', 'scenario', 'retell', 'topic', 'picture'].includes(speech?.kind) && Array.isArray(speech.references)) {
    const reading = ['sentence', 'paragraph'].includes(speech.kind);
    const references = [...new Set(speech.references.slice(0, 12).map(line => text(line, 1800))
      .filter(line => /[a-z]{2}/i.test(line) && !/[\u3400-\u9fff{}\[\]]/.test(line)))].slice(0, reading ? 1 : 12);
    const prompt = text(speech.prompt, 1500) || text(activity.prompt, 1500);
    if (references.length && (reading || prompt)) {
      // Never turn a malformed listen-and-repeat into a reading that exposes the key.
      if (speech.listenRepeat && (speech.listenRepeat !== true || !reading || result.audio?.role !== 'stimulus' ||
          script !== text(speech.references[0], 1800) || script !== references[0])) return result;
      result.speech = { kind: speech.kind, references, prompt: prompt || references[0] };
      if (speech.listenRepeat) result.speech.listenRepeat = true;
    }
  }
  return result;
}

function smartLearningVoiceProblem(message) {
  return Object.assign(new Error(message), { voiceMessage: true });
}

function smartLearningVoiceOwnerMatches() {
  // A second tab can switch the shared cache before this tab receives its storage event.
  try {
    const cached = typeof localStorage !== 'undefined' && localStorage.getItem('ai_en_cache_owner');
    return !cached || cached === smartLearningOwner();
  } catch (_) { return false; }
}

function smartLearningVoiceKey(activity, id = activity?.voiceRecordingId) {
  const owner = smartLearningOwner();
  const activityId = activity?.activityId || activity?.id;
  if (!owner || !smartLearningVoiceOwnerMatches() || !activityId || (activity.owner && activity.owner !== owner) ||
      typeof id !== 'string' || !/^[a-z0-9_-]{8,90}$/i.test(id)) return '';
  const version = (typeof BACKEND_URL === 'string' && BACKEND_URL) || (typeof _queryVersion === 'string' && _queryVersion) || '';
  return JSON.stringify([owner, 'smart-learning-voice', version, activity.goalKey || smartLearningCurrentProfile().goal, activityId, id]);
}

function smartLearningVoiceCurrent(state) {
  if (!state || state !== smartLearningVoiceActive || !smartLearningScopeCurrent(state.scope) || !smartLearningVoiceOwnerMatches()) return null;
  const latest = smartLearningGetActiveActivity();
  return latest?.id === state.id && (!latest.goalKey || latest.goalKey === state.scope.goal) ? latest : null;
}

function smartLearningVoiceReady(state) {
  const latest = smartLearningVoiceCurrent(state);
  return latest && latest.voiceRecordingId === state.recording?.id && !!state.recording?.blob?.size &&
    !state.capture && !state.converting && !state.restoring && !state.scoring;
}

function smartLearningHasRecording(activity) {
  const state = smartLearningVoiceActive;
  return !!(state?.spec.speech && state.id === activity?.id && state.recording?.id === activity.voiceRecordingId &&
    smartLearningVoiceReady(state));
}

function smartLearningVoiceForget(key) {
  if (!key) return;
  const pending = smartLearningVoiceMemory.get(key)?.write;
  smartLearningVoiceMemory.delete(key);
  return Promise.resolve(pending).then(() => betaRevisionBlob('readwrite', key, null)).then(() => true).catch(() => false);
}

// History records have their own id as well as the originating activityId.
// Dropping a recording must never change the evidence or retained transcript.
async function smartLearningReleaseFinishedVoice(activity) {
  const key = smartLearningVoiceKey(activity);
  if (!key) return false;
  const active = smartLearningGetActiveActivity();
  if (active && active.status !== 'feedback' && key === smartLearningVoiceKey(active)) return false;
  return smartLearningVoiceForget(key);
}

function smartLearningResetVoice(activity) {
  if (!activity) return;
  const state = smartLearningVoiceActive;
  if (state?.id === activity.id) smartLearningStopVoice({ leave: true });
  // Graded attempts still belong to the history card, even when the learner starts over.
  if (!activity.assessment?.valid) smartLearningVoiceForget(smartLearningVoiceKey(activity));
  delete activity.voiceRecordingId;
  delete activity.assessment;
  delete activity.audioHeard;
  delete activity.audioStarted;
  delete activity.audioPlays;
}

function smartLearningVoicePause(state) {
  state.ttsRequest?.abort();
  state.ttsRequest = null;
  state.ttsRun = null;
  state.tts?.pause();
  state.preview?.pause();
  state.clipEnd = null;
}

function smartLearningVoiceReleaseCapture(capture) {
  if (!capture) return;
  clearInterval(capture.timer);
  capture.controller.abort();
  const tracks = [...(capture.stream?.getTracks() || []), ...(capture.pipeline?.stream?.getTracks() || [])];
  new Set(tracks).forEach(track => track.stop());
  void capture.pipeline?.close();
  capture.stream = capture.pipeline = null;
}

function smartLearningStopVoice({ leave = false } = {}) {
  const state = smartLearningVoiceActive;
  if (!state) return;
  if (leave) smartLearningVoiceActive = null;
  smartLearningVoicePause(state);
  if (!leave) { smartLearningVoiceUpdate(state); return; }
  state.scoring?.abort();
  smartLearningVoiceReleaseCapture(state.capture);
  state.capture = null;
  state.observer?.disconnect();
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  for (const url of state.ttsLibrary.values()) URL.revokeObjectURL(url);
  state.ttsLibrary.clear();
  for (const player of [state.preview, state.tts]) if (player) {
    player.onended = player.ontimeupdate = player.onpause = player.onplay = player.onplaying = player.onerror = null;
    player.removeAttribute('src');
    player.load();
  }
  if (state.recording?.saved) smartLearningVoiceMemory.delete(state.recording.key);
}

function smartLearningVoiceIssue(state, message) {
  if (!smartLearningVoiceCurrent(state)) return;
  state.message = message;
  smartLearningVoiceUpdate(state);
}

function smartLearningVoiceHttpError(response, voice) {
  if (response.status === 401 || response.status === 403) return smartLearningVoiceProblem('请登录后重试。');
  if (response.status === 429) return smartLearningVoiceProblem('请求较多，请稍后重试。');
  if (response.status === 422) return smartLearningVoiceProblem('录音太短、声音太小或格式不符，请先试听再重录。');
  return smartLearningVoiceProblem(voice ? '暂时无法生成语音，请重试或改用文字练习。' : '双评暂未完成，录音已保留，请稍后重试。');
}

async function smartLearningVoiceSynthesize(text, request) {
  const blob = await speakingWithTimeout(request.signal, 45000, async signal => {
    const response = await apiFetch('/api/proxy/tts/' + encodeURIComponent(ELEVEN_VOICE_ID), {
      method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ text, model_id: ELEVEN_MODEL,
        voice_settings: { stability: 0.5, similarity_boost: 0.75 } })
    });
    if (!response.ok) throw smartLearningVoiceHttpError(response, true);
    return response.blob();
  });
  if (!blob.size || !blob.type.startsWith('audio/')) throw smartLearningVoiceProblem('没有收到可播放的音频，请重试。');
  return blob;
}

// A spoken example in a conversation has no activity id or assessment. Keep
// it independent so finishing playback can never credit listening evidence.
function smartLearningDemoAllowed(demo) {
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.status === 'feedback') return true;
  if (activity.type === 'diagnosis' || activity.cardId) return false;
  // Keep unrelated conversation examples available without offering an unlimited copy of the test audio.
  const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]+/gu, '');
  return !activity.audio?.text || activity.audio.role === 'example' || key(activity.audio.text) !== key(demo?.text);
}

function smartLearningStopDemo() {
  const state = smartLearningDemoActive;
  if (!state) return;
  smartLearningDemoActive = null;
  state.request?.abort();
  state.request = null;
  state.operation = null;
  const player = state.player;
  if (player) {
    player.ontimeupdate = player.onplay = player.onpause = player.onended = player.onerror = null;
    player.pause();
    player.removeAttribute('src');
    player.load();
    state.player = null;
  }
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = '';
  state.update();
}

function smartLearningRenderDemo(row, bubble) {
  const audio = smartLearningVoiceSpec({ audio: row?.demo }).audio;
  const scope = smartLearningRequestScope();
  if (!bubble || row?.role !== 'tutor' || row.notice || audio?.role !== 'example' ||
      (row.goalKey != null && row.goalKey !== scope.goal) || !smartLearningDemoAllowed(audio)) return;
  const group = smartLearningLine('div', 'sl-voice sl-voice-demo', '');
  const bar = smartLearningLine('div', 'sl-voice-listen', '');
  const status = smartLearningLine('p', 'sl-voice-status', '');
  status.setAttribute('role', 'status');
  const meter = document.createElement('progress');
  meter.max = 1;
  meter.setAttribute('aria-label', '示范播放进度');
  const time = smartLearningLine('span', 'sl-voice-time', '');
  const state = { speed: 1, update };
  const valid = () => group.isConnected && !document.hidden && smartLearningScopeCurrent(scope) && smartLearningDemoAllowed(audio);
  const current = () => smartLearningDemoActive === state && valid();
  const play = smartLearningVoiceButton('听示范', 'demo', () => { void toggle(); });
  const speed = smartLearningVoiceButton('1×', 'demo-speed', () => {
    if (!valid()) return;
    state.speed = state.speed === 1 ? 0.8 : 1;
    if (state.player) state.player.playbackRate = state.speed;
    update();
  });
  bar.append(play, meter, time, speed);
  group.append(bar, status);
  bubble.append(group);
  update();

  function update(message = '') {
    const player = state.player;
    play.textContent = state.request ? '取消生成' : player && !player.paused ? '暂停播放'
      : player?.ended ? '重新播放' : player?.currentTime > 0 ? '继续播放' : '听示范';
    speed.textContent = state.speed + '×';
    speed.setAttribute('aria-label', state.speed === 1 ? '放慢到 0.8 倍速' : '恢复正常语速');
    meter.value = player?.duration ? player.currentTime / player.duration : 0;
    time.textContent = player?.duration ? speakingFormatTime(player.currentTime) + ' / ' + speakingFormatTime(player.duration)
      : state.request ? '正在生成…' : 'ElevenLabs 合成';
    status.textContent = message;
    status.hidden = !message;
  }

  async function toggle() {
    if (!valid()) return;
    if (!isAuthed()) return update('请登录后播放语音。');
    if (smartLearningVoiceActive?.capture) return update('请先结束录音，再播放示范。');
    if (smartLearningDemoActive !== state) {
      smartLearningStopDemo();
      smartLearningDemoActive = state;
    }
    if (state.request) return smartLearningStopDemo();
    if (state.player && !state.player.paused) { state.operation = null; state.player.pause(); return; }
    smartLearningStopVoice();
    smartLearningStopAudio();
    const request = state.operation = new AbortController();
    try {
      if (!state.player) {
        state.request = request;
        update();
        const blob = await smartLearningVoiceSynthesize(audio.text, request);
        if (request.signal.aborted || !current()) return;
        state.request = null;
        state.url = URL.createObjectURL(blob);
        const player = state.player = new Audio(state.url);
        player.playbackRate = state.speed;
        player.onplay = player.onpause = player.onended = player.ontimeupdate = () => {
          if (smartLearningDemoActive !== state || state.player !== player) return;
          if (!valid()) { smartLearningStopDemo(); return; }
          update();
        };
        player.onerror = () => {
          if (smartLearningDemoActive !== state || state.player !== player) return;
          smartLearningStopDemo();
          update('示范无法播放，请重试。');
        };
      }
      await state.player.play();
    } catch (error) {
      if (state.operation !== request || request.signal.aborted || !current()) return;
      if (state.request === request) state.request = null;
      if (!state.player && state.url) { URL.revokeObjectURL(state.url); state.url = ''; }
      update(error.voiceMessage ? error.message : error.name === 'NotAllowedError'
        ? '示范已准备好，请再点一次播放。' : '示范播放未完成，请重试。');
    } finally {
      if (state.operation === request) {
        state.operation = null;
        if (smartLearningDemoActive === state && !valid()) smartLearningStopDemo();
      }
    }
  }
}

function smartLearningVoicePlays(activity) {
  // Older saved activities recorded the first complete listen as a flag only.
  return Math.max(activity.audioHeard ? 1 : 0, Number.isSafeInteger(activity.audioPlays) ? activity.audioPlays : 0);
}

function smartLearningVoiceAtLimit(activity, audio) {
  return activity.status !== 'feedback' && audio.role !== 'example' &&
    !!audio.maxPlays && smartLearningVoicePlays(activity) >= audio.maxPlays;
}

async function smartLearningVoiceListen(state, example = false) {
  const latest = smartLearningVoiceCurrent(state);
  const audio = example ? state.example : state.spec.audio;
  if (!latest || !audio || state.ttsRequest || state.capture || state.scoring || !['active', 'feedback'].includes(latest.status)) return;
  const playable = current => {
    if (current?.status !== latest.status || smartLearningVoiceAtLimit(current, audio)) return false;
    const spec = smartLearningVoiceSpec(current);
    if (example) return current.status === 'feedback' && spec.speech?.references[0] === audio.text;
    return spec.audio?.text === audio.text && spec.audio.role === audio.role && spec.audio.maxPlays === audio.maxPlays;
  };
  if (!playable(latest)) return smartLearningVoiceUpdate(state);
  if (!isAuthed()) return smartLearningVoiceIssue(state, '请登录后播放语音。');
  smartLearningStopDemo();
  if (state.ttsSource !== audio) {
    state.ttsRun = null;
    state.tts?.pause();
    state.tts = null;
    state.ttsSource = audio;
  }
  if (state.tts && !state.tts.paused) { state.ttsRun = null; state.tts.pause(); return; }
  state.preview?.pause();
  const request = new AbortController();
  state.ttsRequest = request;
  state.message = '';
  smartLearningVoiceUpdate(state);
  try {
    if (!state.ttsLibrary.has(audio.text)) {
      const blob = await smartLearningVoiceSynthesize(audio.text, request);
      if (request.signal.aborted || !playable(smartLearningVoiceCurrent(state))) return;
      state.ttsLibrary.set(audio.text, URL.createObjectURL(blob));
    }
    if (!state.tts) {
      const player = state.tts = new Audio(state.ttsLibrary.get(audio.text));
      player.playbackRate = state.speed;
      player.ontimeupdate = player.onpause = player.onplay = () => smartLearningVoiceUpdate(state);
      player.onplaying = () => {
        if (!state.ttsRun || state.tts !== player || example || typeof smartLearningTimedAudioStarted !== 'function') return;
        const current = smartLearningVoiceCurrent(state);
        if (playable(current)) smartLearningTimedAudioStarted(current);
      };
      player.onerror = () => {
        if (!smartLearningVoiceCurrent(state) || state.tts !== player) return;
        state.ttsRun = null;
        state.tts = null;
        URL.revokeObjectURL(state.ttsLibrary.get(audio.text));
        state.ttsLibrary.delete(audio.text);
        smartLearningVoiceIssue(state, '语音无法播放，请重试或改用文字练习。');
      };
    }
    const player = state.tts;
    state.ttsRun = request;
    player.onended = () => {
      if (state.ttsRun !== request || state.tts !== player || !player.ended) return;
      state.ttsRun = null;
      const current = smartLearningVoiceCurrent(state);
      if (playable(current) && current.status === 'active' && audio.role !== 'example') {
        // Read the latest draft, choices and self-report. A completed play is charged exactly once.
        const audioPlays = smartLearningVoicePlays(current) + 1;
        try {
          setSetting('smartLearningActiveActivity', { ...current, audioHeard: true, audioPlays });
          if (smartLearningVoiceCurrent(state)?.audioPlays !== audioPlays) throw new Error('not_saved');
        } catch (_) { smartLearningVoiceIssue(state, '听完了，但进度未能保存。请检查本机存储空间。'); }
      }
      smartLearningVoiceUpdate(state);
    };
    await player.play();
  } catch (error) {
    if (state.ttsRun === request) state.ttsRun = null;
    if (!request.signal.aborted) smartLearningVoiceIssue(state, error.voiceMessage ? error.message :
      error.name === 'NotAllowedError' ? '音频已准备好，请再点一次播放。' : '语音播放未完成，请重试或改用文字练习。');
  } finally {
    if (state.ttsRequest === request) state.ttsRequest = null;
    smartLearningVoiceUpdate(state);
  }
}

// The shared speakingWav encoder always produces mono 16-bit 16 kHz PCM. Reading
// its samples directly avoids decoding a second time for the seekable waveform.
async function smartLearningVoiceRecording(blob, id, key) {
  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength < 12844 || bytes.byteLength > 3840044 || bytes.byteLength % 2) throw new Error('音频长度无效');
  const data = new DataView(bytes);
  if (data.getUint32(0) !== 0x52494646 || data.getUint32(8) !== 0x57415645 ||
      data.getUint32(4, true) !== bytes.byteLength - 8 || data.getUint16(20, true) !== 1 ||
      data.getUint16(22, true) !== 1 || data.getUint32(24, true) !== 16000 || data.getUint16(34, true) !== 16 ||
      data.getUint32(40, true) !== bytes.byteLength - 44) throw new Error('音频格式无效');
  const frames = (bytes.byteLength - 44) / 2;
  const samples = [];
  const step = Math.max(1, Math.ceil(frames / 800));
  for (let from = 0; from < frames; from += step) {
    let peak = 0;
    for (let i = from; i < Math.min(frames, from + step); i++) peak = Math.max(peak, Math.abs(data.getInt16(44 + i * 2, true)));
    samples.push(Math.sqrt(peak / 32768) * 0.63);
  }
  return { id, key, blob, samples, duration: frames / 16000 };
}

function smartLearningVoicePreview(state, recording) {
  state.preview?.pause();
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  state.recording = recording;
  state.previewUrl = URL.createObjectURL(recording.blob);
  const player = state.preview = new Audio(state.previewUrl);
  player.volume = Math.max(0, Math.min(1, Number(getSetting('speakingPlaybackVolume', 75)) / 100 || 0));
  player.onplay = player.onpause = player.onended = player.ontimeupdate = () => {
    if (state.preview !== player) return;
    if (state.clipEnd && player.currentTime >= state.clipEnd) { state.clipEnd = null; player.pause(); }
    smartLearningVoiceUpdate(state);
  };
  player.onerror = () => {
    if (state.preview === player) smartLearningVoiceIssue(state, '此浏览器无法回放，可以下载录音后检查。');
  };
  smartLearningVoiceUpdate(state);
}

async function smartLearningVoiceRestore(state, activity) {
  const key = smartLearningVoiceKey(activity);
  if (!key || state.recording?.key === key || state.restoring || state.converting) return;
  state.restoring = key;
  smartLearningVoiceUpdate(state);
  let timer;
  try {
    let recording = smartLearningVoiceMemory.get(key);
    if (!recording) {
      const blob = await Promise.race([betaRevisionBlob('readonly', key),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('本地读取超时')), 6000); })]);
      if (!blob?.size) throw new Error('本机无录音');
      recording = await smartLearningVoiceRecording(blob, activity.voiceRecordingId, key);
      recording.saved = true;
    }
    if (smartLearningVoiceCurrent(state)?.voiceRecordingId !== recording.id || state.restoring !== key) return;
    smartLearningVoicePreview(state, recording);
  } catch (_) {
    smartLearningVoiceIssue(state, '录音仅保存在原设备的浏览器中，这里没有找到。');
  } finally {
    clearTimeout(timer);
    if (state.restoring === key) state.restoring = null;
    smartLearningVoiceUpdate(state);
  }
}

async function smartLearningVoiceAccept(state, blob) {
  const activity = smartLearningVoiceCurrent(state);
  if (!blob || activity?.status !== 'active' || state.capture || state.scoring || state.converting || state.restoring) return;
  if (state.spec.speech.listenRepeat && !activity.audioHeard) return;
  if (blob.size > 32 * 1024 * 1024) return smartLearningVoiceIssue(state, '请选择 32 MB 内的录音。');
  smartLearningVoicePause(state);
  state.converting = true;
  state.message = '';
  smartLearningVoiceUpdate(state);
  try {
    const wav = await speakingWav(blob);
    const id = betaRevisionId();
    const key = smartLearningVoiceKey(activity, id);
    if (!key || !smartLearningVoiceCurrent(state)) return;
    const recording = await smartLearningVoiceRecording(wav, id, key);
    const latest = smartLearningVoiceCurrent(state);
    if (latest?.status !== 'active') return;
    const priorKey = smartLearningVoiceKey(latest);
    try { setSetting('smartLearningActiveActivity', { ...latest, voiceRecordingId: id }); }
    catch (_) {
      // A failed setting write must not pair a replacement with an older saved answer.
      smartLearningVoicePreview(state, recording);
      smartLearningVoiceIssue(state, '作答进度未能保存，请先下载录音，清理本机空间后再选择该文件。');
      return;
    }
    smartLearningVoiceMemory.set(key, recording);
    smartLearningVoicePreview(state, recording);
    // Saving locally must not trigger a cloud upload or block resubmission.
    recording.write = betaRevisionBlob('readwrite', key, wav).then(() => {
      recording.saved = true;
      if (state !== smartLearningVoiceActive) smartLearningVoiceMemory.delete(key);
      if (priorKey && priorKey !== key) smartLearningVoiceForget(priorKey);
    }).catch(() => {
      recording.temporary = true;
      if (smartLearningVoiceMemory.size > 5) smartLearningVoiceMemory.delete(smartLearningVoiceMemory.keys().next().value);
    }).finally(() => smartLearningVoiceUpdate(state));
  } catch (error) {
    const known = /^(录音为空|录音声音太小|录音时长应在|当前浏览器无法解码录音)/.test(error.message);
    const message = known ? error.message : '录音无法读取。请重录或换用本机可以播放的音频。';
    smartLearningVoiceIssue(state, message + (state.recording ? '当前保留的是上一段录音。' : ''));
  } finally {
    state.converting = false;
    smartLearningVoiceUpdate(state);
  }
}

async function smartLearningVoiceCapture(state) {
  const activity = smartLearningVoiceCurrent(state);
  if (activity?.status !== 'active' || state.converting || state.restoring || state.scoring ||
      (state.spec.speech.listenRepeat && !activity.audioHeard)) return;
  if (state.capture) {
    if (state.capture.recorder) state.capture.recorder.stop();
    else { smartLearningVoiceReleaseCapture(state.capture); state.capture = null; smartLearningVoiceUpdate(state); }
    return;
  }
  smartLearningStopDemo();
  smartLearningVoicePause(state);
  const capture = state.capture = { controller: new AbortController(), samples: [] };
  const current = () => state.capture === capture && !capture.controller.signal.aborted &&
    smartLearningVoiceCurrent(state)?.status === 'active';
  state.message = '';
  smartLearningVoiceUpdate(state);
  let blob;
  try {
    speakingCheckSupport();
    const selected = String(getSetting('speakingInputDevice', '') || '');
    const constraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: false };
    // Respect the practice microphone without rewriting its settings on device loss.
    const open = audio => navigator.mediaDevices.getUserMedia({ audio });
    try { capture.stream = await open(selected ? { ...constraints, deviceId: { exact: selected } } : constraints); }
    catch (error) {
      if (!current() || !selected || !['OverconstrainedError', 'NotFoundError'].includes(error.name)) throw error;
      capture.stream = await open(constraints);
    }
    if (!current()) return;
    capture.pipeline = await speakingStartCapturePipeline({}, capture.stream);
    if (!current()) return;
    // Leave a short margin for the encoder tail under the API's 120 s WAV limit.
    capture.recorder = speakingCapture(capture.pipeline.stream, capture.controller.signal, 119800, capture.stream);
    capture.started = Date.now();
    const analyser = capture.pipeline.analyser;
    const data = analyser && new Uint8Array(analyser.fftSize);
    capture.timer = setInterval(() => {
      if (!current()) return smartLearningVoiceReleaseCapture(capture);
      if (analyser) {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const value of data) peak = Math.max(peak, Math.abs(value - 128) / 128);
        capture.samples.push(Math.sqrt(peak) * 0.65);
        if (capture.samples.length > 140) capture.samples.shift();
      }
      smartLearningVoiceUpdate(state);
    }, 100);
    smartLearningVoiceUpdate(state);
    const result = await capture.recorder.result;
    if (current()) blob = result;
  } catch (error) {
    if (current()) smartLearningVoiceIssue(state, error.name === 'NotAllowedError'
      ? '没有麦克风权限。可允许录音、选择已有音频，或改用文字练习。'
      : '无法使用麦克风。请检查设备，或选择已有音频。');
  } finally {
    smartLearningVoiceReleaseCapture(capture);
    if (state.capture === capture) state.capture = null;
    smartLearningVoiceUpdate(state);
  }
  if (blob) await smartLearningVoiceAccept(state, blob);
}

function smartLearningVoiceNumber(value) {
  return Number.isFinite(value) && value >= 0 && value <= 10;
}

function smartLearningVoiceInvalidScore(row) {
  if (!row || row.error || row.retained || row.discardedAt || row.abandonedAt ||
      Object.values(row.errors || {}).some(Boolean) || !smartLearningVoiceNumber(row.overall) ||
      (row.status && !['done', 'success', 'graded', 'complete', 'completed'].includes(row.status))) return true;
  return [row, row.nativeMeta].some(value => value && (
    [value.isRejected, value.is_rejected, value.rejected, value.refused, value.isRefused, value.is_refused, value.noSpeech, value.no_speech]
      .some(flag => /^(?:true|1)$/i.test(String(flag))) ||
    [value.valid, value.eof].some(flag => /^(?:false|0)$/i.test(String(flag))) ||
    Number(value.except_info || 0) !== 0 || [10000, 10010].includes(Number(value.info?.tipId)) ||
    /no (?:valid )?(?:speech|voice)|silent|静音|无有效语音|build network failed|not related english|exception call/i
      .test(JSON.stringify(value.details?.tips ?? ''))
  ));
}

// Match combineSpeaking on normalized scores. Only the combined mark is rounded.
function smartLearningVoiceMatchesAverage(value, xfyun, chivox) {
  return [value, xfyun, chivox].every(smartLearningVoiceNumber) &&
    value === Math.round((xfyun + chivox) / 2 * 10) / 10;
}

function smartLearningVoiceValidDual(grade) {
  const { xfyun, chivox } = grade?.scores || {};
  return grade?.mode === 'dual' && Object.keys(grade.scores || {}).length === 2 && !smartLearningVoiceInvalidScore(grade) &&
    !smartLearningVoiceInvalidScore(xfyun) && !smartLearningVoiceInvalidScore(chivox) &&
    smartLearningVoiceMatchesAverage(grade.overall, xfyun.overall, chivox.overall);
}

function smartLearningVoiceWordClips(speech, scores, duration) {
  if (!['sentence', 'paragraph'].includes(speech.kind) || typeof speakingAlignedWords !== 'function') return [];
  const reference = speech.references[0];
  const clips = [];
  for (const provider of ['xfyun', 'chivox']) {
    const engine = scores[provider];
    if (engine.nativeMeta?.pauseCompactionMs || !Array.isArray(engine.words)) continue;
    const words = engine.words.slice(0, 200).filter(word => typeof word?.text === 'string' && word.text.length <= 80);
    for (const { start, end, word } of speakingAlignedWords(reference, words)) {
      if (![5, 100].includes(word.scoreMax) || !Number.isFinite(word.score) || word.score < 0 ||
          word.score / word.scoreMax >= 0.85 || [16, 32, 64].includes(Number(word.flags?.dp_message)) ||
          !Number.isFinite(word.startMs) || !Number.isFinite(word.endMs) || word.startMs < 0 ||
          word.endMs <= word.startMs || word.endMs > duration * 1000 + 100) continue;
      clips.push({ provider, text: reference.slice(start, end), start: word.startMs / 1000,
        end: Math.min(word.endMs / 1000, duration), score: word.score, max: word.scoreMax });
    }
  }
  const seen = new Set();
  return clips.sort((a, b) => a.score / a.max - b.score / b.max).filter(item => {
    const key = item.text.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

// The API deliberately returns HTTP 200 for a partial attempt. Both named engines
// must have returned valid normalized scores in this same response.
function smartLearningVoiceAssessment(grade, speech, duration) {
  if (!smartLearningVoiceValidDual(grade)) {
    const missing = Object.keys(SMART_LEARNING_VOICE_PROVIDERS).filter(key =>
      grade?.errors?.[key] || smartLearningVoiceInvalidScore(grade?.scores?.[key]));
    if (!missing.length) throw smartLearningVoiceProblem('双评结果不完整，本次不计分。录音已保留，可以重试。');
    const labels = missing.map(key => SMART_LEARNING_VOICE_PROVIDERS[key]).join('和');
    const rejected = missing.some(key => /拒评|拒绝|未识别|未检测到|无有效语音/.test(grade?.errors?.[key] || ''));
    throw smartLearningVoiceProblem(labels + (rejected ? '未识别到可评的作答' : '未返回完整有效成绩') + '。本次不计分，录音已保留，可重试或重录。');
  }
  const { xfyun, chivox } = grade.scores;
  const fields = Object.keys(SMART_LEARNING_VOICE_FIELDS);
  const numbers = (row, valid) => Object.fromEntries(fields.filter(key => valid(row?.[key])).map(key => [key, row[key]]));
  const compact = row => ({
    overall: row.overall, ...numbers(row, smartLearningVoiceNumber),
    rawDimensions: numbers(row.rawDimensions, value => Number.isFinite(value) && value >= 0)
  });
  const dimensions = Object.fromEntries(fields.filter(key => smartLearningVoiceMatchesAverage(grade[key], xfyun[key], chivox[key]))
    .map(key => [key, grade[key]]));
  // A forced alignment is not a transcript. The shared report helper ignores ISE
  // sentence alignment without an explicitly identified recognition field.
  const recognized = reportRecognizedAnswer(grade);
  return {
    mode: 'dual', valid: true, kind: speech.kind, overall: grade.overall,
    difference: Math.round(Math.abs(xfyun.overall - chivox.overall) * 10) / 10,
    dimensions, scores: { xfyun: compact(xfyun), chivox: compact(chivox) },
    transcript: recognized?.text.slice(0, 1800) || '', transcriptSource: recognized?.source || '',
    transcriptTruncated: !!recognized && recognized.text.length > 1800,
    clips: smartLearningVoiceWordClips(speech, grade.scores, duration)
  };
}

function smartLearningVoiceEvaluation(activity, assessment) {
  const { overall, difference, dimensions, scores, clips } = assessment;
  const reading = ['sentence', 'paragraph'].includes(assessment.kind);
  const exam = activity.track === 'exam' || (activity.track !== 'language' &&
    smartLearningTargetKind(smartLearningCurrentProfile()) === 'shanghai_gaokao');
  const dimension = exam ? '口语表达' : reading ? '发音与流利度' : '口头表达';
  const sorted = Object.entries(dimensions).sort((a, b) => a[1] - b[1]);
  const weakest = sorted[0];
  const strongest = sorted.at(-1);
  // These bands only select a teaching action. Do not issue a CEFR level or exam prediction.
  const verdict = difference >= 2 ? 'uncertain' : overall >= 8 && (!weakest || weakest[1] >= 6) ? 'secure'
    : overall >= 6 ? 'partial' : 'needs_work';
  const suggestions = {
    pronunciation: '把难读的词放回短语，先慢读一遍，再恢复自然语速。',
    fluency: '按意群划分短句，在语意停顿处换气，再连起来说一遍。',
    integrity: '对照朗读文本和录音，逐句核对是否有遗漏，再完整读一遍。',
    content: '先用一句话正面回答，再补充一个能支持回答的细节。',
    grammar: '先把主语和谓语说清，再补上时间、原因或条件。',
    vocabulary: '先用熟悉的词完整表达，再换一个更准确的词重说。'
  };
  const task = activity.speech?.listenRepeat ? '听后跟读' : reading ? '朗读' : '口语作答';
  const observed = '本次' + task + '双评 ' + overall + '/10，讯飞 ' +
    scores.xfyun.overall + '/10，驰声 ' + scores.chivox.overall + '/10。';
  const correction = verdict === 'uncertain' ? '两家相差 ' + difference + ' 分，先用另一段录音复核。'
    : clips.length ? '可点按回听「' + clips.map(clip => clip.text).join('」「') + '」，检查这些词在句中的读法。'
      : weakest && weakest[1] < 8 ? SMART_LEARNING_VOICE_FIELDS[weakest[0]] + '这次为 ' + weakest[1] + '/10，可优先复练。' : '';
  const nextStep = verdict === 'uncertain' ? '先确认录音清晰完整，再换一道同类题独立作答。'
    : verdict === 'secure' ? (activity.speech?.listenRepeat ? '换一句长度相近的新材料，听一遍再完整说出原句。'
      : reading ? '换一句没读过、长度相近的材料，试着一次读顺。' : '换一个新情境，不看参考表达，独立回答。')
      : (weakest && suggestions[weakest[0]]) || (reading ? '对照原文分意群慢读，然后连起来重录。' : '对照参考表达梳理要点，再用自己的话重录。');
  return {
    verdict, verdictLabel: verdict === 'uncertain' ? '两家分差较大，建议复核' : '双评完成', score: null,
    summary: observed, evidence: observed + correction, skill: dimension, correction, nextStep,
    strength: strongest && strongest[1] >= 8 && verdict !== 'uncertain' ?
      SMART_LEARNING_VOICE_FIELDS[strongest[0]] + '这次为 ' + strongest[1] + '/10。' : '',
    abilityEvidence: [{ dimension, observed, estimate: '本次' + task + ' · ' + overall + '/10',
      verdict, confidence: 'low' }]
  };
}

async function smartLearningScoreVoice(activity) {
  if (!isAuthed()) throw smartLearningVoiceProblem('请登录后再提交录音。');
  const state = smartLearningVoiceActive;
  const speech = smartLearningVoiceSpec(activity).speech;
  if (!speech || !['active', 'submitted'].includes(activity.status) ||
      !smartLearningHasRecording(activity) || JSON.stringify(speech) !== JSON.stringify(state.spec.speech)) {
    throw smartLearningVoiceProblem('请先完成本题录音，或选择一段可以播放的录音。');
  }
  if (state.spec.audio && state.spec.audio.role !== 'example' && !smartLearningVoiceCurrent(state)?.audioHeard) {
    throw smartLearningVoiceProblem('请先听完本题的语音。');
  }
  const request = state.scoring = new AbortController();
  const recording = state.recording;
  const current = () => !request.signal.aborted && state.scoring === request &&
    smartLearningVoiceCurrent(state)?.voiceRecordingId === recording.id;
  const cancelled = () => smartLearningVoiceProblem('已取消本次评测，录音仍可重试。');
  smartLearningVoicePause(state);
  smartLearningVoiceUpdate(state);
  try {
    const bytes = new Uint8Array(await recording.blob.arrayBuffer());
    if (!current()) throw cancelled();
    let binary = '';
    for (let start = 0; start < bytes.length; start += 16384) binary += String.fromCharCode(...bytes.subarray(start, start + 16384));
    const { response, data } = await speakingWithTimeout(request.signal, 155000, async signal => {
      const response = await apiFetch('/api/speaking/score', {
        method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ mode: 'dual', kind: speech.kind, prompt: speech.prompt,
          references: speech.references, audio: btoa(binary) })
      });
      return { response, data: await response.json().catch(() => ({})) };
    });
    if (!current()) throw cancelled();
    if (!response.ok || data?.error) {
      if (data?.grade?.errors?.xfyun || data?.grade?.errors?.chivox) smartLearningVoiceAssessment(data.grade, speech, recording.duration);
      throw smartLearningVoiceHttpError(response, false);
    }
    const assessment = smartLearningVoiceAssessment(data?.grade, speech, recording.duration);
    return { assessment, evaluation: smartLearningVoiceEvaluation(activity, assessment),
      answer: assessment.transcript || '已提交录音，评测引擎未提供识别文本。' };
  } catch (error) {
    if (!current()) throw cancelled();
    if (error.voiceMessage) throw error;
    throw smartLearningVoiceProblem(error.name === 'TimeoutError' ? '双评超时，录音已保留，请重试。' : '双评没有完成，录音已保留，请稍后重试。');
  } finally {
    if (state.scoring === request) state.scoring = null;
    smartLearningVoiceUpdate(state);
  }
}

function smartLearningVoiceButton(label, action, handler) {
  const button = smartLearningLine('button', 'sl-voice-button', label);
  button.type = 'button';
  button.dataset.voiceAction = action;
  button.addEventListener('click', handler);
  return button;
}

function smartLearningVoiceUpdate(state) {
  const activity = smartLearningVoiceCurrent(state);
  const ui = state.ui;
  if (!activity || !ui) return;
  const capture = state.capture;
  const busy = !!(state.scoring || state.converting || state.restoring || activity.status === 'submitted');
  for (const controls of ui.audioControls) {
    const { audio, button, meter, time, speed } = controls;
    const selected = state.ttsSource === audio;
    const player = selected ? state.tts : null;
    const exhausted = smartLearningVoiceAtLimit(activity, audio);
    button.disabled = busy || !!capture || !!state.ttsRequest || exhausted;
    button.textContent = exhausted ? '已听完' : selected && state.ttsRequest ? '正在生成…' : player && !player.paused ? '暂停播放'
      : player?.currentTime > 0 && !player.ended ? '继续播放' : player?.ended ? '重新播放' : controls.label;
    meter.value = player?.duration ? player.currentTime / player.duration : 0;
    time.textContent = player?.duration ? speakingFormatTime(player.currentTime) + ' / ' + speakingFormatTime(player.duration)
      : activity.audioHeard && audio.role !== 'example' ? '已听完' : 'ElevenLabs 合成';
    if (controls.count) {
      const plays = smartLearningVoicePlays(activity);
      const label = activity.status === 'feedback' ? '可不限次回听'
        : !audio.maxPlays ? '可重复播放' : exhausted ? '提交后可回听'
          : '还可听 ' + (audio.maxPlays - plays) + ' 次';
      const progress = (plays || audio.maxPlays ? '已听 ' + plays + (audio.maxPlays ? ' / ' + audio.maxPlays : '') + ' 次 · ' : '') + label;
      if (controls.count.textContent !== progress) controls.count.textContent = progress;
    }
    if (speed) {
      speed.textContent = state.speed + '×';
      speed.setAttribute('aria-label', state.speed === 1 ? '放慢到 0.8 倍速' : '恢复正常语速');
    }
  }
  if (ui.record) {
    const wait = state.spec.speech.listenRepeat && !activity.audioHeard;
    ui.record.disabled = busy || !state.scope.owner || !!wait;
    ui.record.textContent = capture ? (capture.recorder ? '结束录音' : '取消请求') : state.recording ? '重新录音' : '开始录音';
    ui.record.classList.toggle('is-recording', !!capture);
    ui.upload.disabled = busy || !!capture || !state.scope.owner || !!wait;
    ui.live.hidden = !capture?.recorder;
    if (capture?.recorder) {
      ui.clock.textContent = speakingFormatTime((Date.now() - capture.started) / 1000) + ' / 02:00';
      speakingDrawWaveform(ui.liveCanvas, capture.samples, 0, true);
    }
  }
  if (ui.preview) {
    const recording = state.recording;
    const player = state.preview;
    ui.preview.hidden = !recording || !!capture;
    if (recording && player) {
      const position = Math.min(1, player.currentTime / recording.duration);
      ui.play.disabled = busy;
      ui.play.textContent = player.paused ? '播放' : '暂停';
      ui.play.setAttribute('aria-label', player.paused ? '播放我的录音' : '暂停我的录音');
      ui.seek.disabled = busy;
      ui.seek.value = String(Math.round(position * 1000));
      ui.seek.setAttribute('aria-valuetext', speakingFormatTime(player.currentTime));
      ui.previewTime.textContent = speakingFormatTime(player.currentTime) + ' / ' + speakingFormatTime(recording.duration);
      ui.download.href = state.previewUrl;
      ui.download.download = '智能学习-' + String(activity.title || '口语录音').replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 36) + '.wav';
      speakingDrawWaveform(ui.waveform, recording.samples, position);
    }
  }
  const message = !state.scope.owner ? '请登录后使用语音，或改为文字练习。'
    : capture ? (capture.recorder ? '正在录音，最长 2 分钟。' : '正在等待麦克风权限…')
      : state.converting ? '正在检查录音…' : state.restoring ? '正在读取本机录音…' : state.message ||
        (state.recording?.temporary ? '本机空间不足，录音暂存在此页面。请先下载备份。'
          : state.recording && activity.status === 'active' ? '可以先试听，确认后再提交。' : '');
  if (ui.status.textContent !== message) ui.status.textContent = message;
  ui.status.hidden = !message;
}

async function smartLearningVoicePlayRecording(state, start = null, end = null) {
  const activity = smartLearningVoiceCurrent(state);
  const player = state.preview;
  if (!activity || !player || activity.status === 'submitted' || state.capture || state.scoring || state.converting) return;
  if (start === null && !player.paused) { player.pause(); return; }
  smartLearningStopDemo();
  smartLearningVoicePause(state);
  try {
    if (Number.isFinite(start)) player.currentTime = Math.max(0, Math.min(state.recording.duration, start));
    state.clipEnd = end;
    await player.play();
  } catch (_) { smartLearningVoiceIssue(state, '回放没有开始，请重试或下载录音。'); }
}

function smartLearningVoiceRecorderView(state, activity, group) {
  const ui = state.ui;
  if (activity.status === 'active') {
    const actions = smartLearningLine('div', 'sl-voice-actions', '');
    ui.record = smartLearningVoiceButton('开始录音', 'record', () => { void smartLearningVoiceCapture(state); });
    ui.record.classList.add('sl-voice-record');
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'audio/*,.wav,.m4a,.mp3,.webm,.ogg'; input.hidden = true;
    input.setAttribute('aria-label', '选择已有录音');
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) void smartLearningVoiceAccept(state, file);
    });
    ui.upload = smartLearningVoiceButton('选择已有录音', 'upload', () => { if (smartLearningVoiceCurrent(state)) input.click(); });
    actions.append(ui.record, ui.upload, input);
    group.append(actions);
    ui.live = smartLearningLine('div', 'sl-voice-live', '');
    ui.liveCanvas = document.createElement('canvas');
    ui.liveCanvas.setAttribute('aria-hidden', 'true');
    ui.clock = smartLearningLine('span', 'sl-voice-time', '');
    ui.live.append(ui.liveCanvas, ui.clock);
    group.append(ui.live);
  }
  ui.preview = smartLearningLine('div', 'sl-voice-preview', '');
  ui.play = smartLearningVoiceButton('播放', 'preview', () => { void smartLearningVoicePlayRecording(state); });
  const track = smartLearningLine('div', 'sl-voice-track', '');
  ui.waveform = document.createElement('canvas');
  ui.waveform.setAttribute('aria-hidden', 'true');
  ui.seek = document.createElement('input');
  ui.seek.type = 'range'; ui.seek.min = '0'; ui.seek.max = '1000'; ui.seek.step = '1'; ui.seek.value = '0';
  ui.seek.setAttribute('aria-label', '选择录音回放位置');
  ui.seek.addEventListener('input', () => {
    if (!smartLearningVoiceCurrent(state) || !state.preview || !state.recording) return;
    state.clipEnd = null;
    state.preview.currentTime = state.recording.duration * Number(ui.seek.value) / 1000;
    smartLearningVoiceUpdate(state);
  });
  ui.seek.addEventListener('change', () => {
    if (state.recording) void smartLearningVoicePlayRecording(state, state.recording.duration * Number(ui.seek.value) / 1000);
  });
  track.append(ui.waveform, ui.seek);
  ui.previewTime = smartLearningLine('span', 'sl-voice-time', '');
  ui.download = smartLearningLine('a', 'sl-voice-download', '下载录音');
  ui.preview.append(ui.play, track, ui.previewTime, ui.download);
  group.append(ui.preview);
  if (activity.status === 'active') group.append(smartLearningLine('p', 'sl-voice-note',
    '录音仅保存在本机。提交后发送给讯飞和驰声双评。最长 2 分钟，可点波形回听。'));
  if (typeof ResizeObserver !== 'undefined') {
    state.observer = new ResizeObserver(() => smartLearningVoiceUpdate(state));
    state.observer.observe(ui.waveform);
  }
}

function smartLearningVoiceAudioView(state, activity, group, example = false) {
  const audio = example ? state.example : state.spec.audio;
  const label = example ? '听参考示范' : { stimulus: '播放材料', question: '播放提问', example: '播放示范' }[audio.role];
  const controls = smartLearningLine('div', 'sl-voice-listen', '');
  const button = smartLearningVoiceButton(label, example ? 'example' : 'listen', () => { void smartLearningVoiceListen(state, example); });
  const meter = document.createElement('progress'); meter.max = 1;
  meter.setAttribute('aria-label', label + '进度');
  const time = smartLearningLine('span', 'sl-voice-time', '');
  controls.append(button, meter, time);
  let speed;
  if (activity.status === 'feedback' || audio.role === 'example') {
    speed = smartLearningVoiceButton('1×', 'speed', () => {
      if (!smartLearningVoiceCurrent(state)) return;
      state.speed = state.speed === 1 ? 0.8 : 1;
      if (state.tts) state.tts.playbackRate = state.speed;
      smartLearningVoiceUpdate(state);
    });
    controls.append(speed);
  }
  group.append(controls);
  let count;
  if (audio.role !== 'example') {
    const info = smartLearningLine('div', 'sl-voice-listening', '');
    count = smartLearningLine('span', 'sl-voice-plays', '');
    count.setAttribute('role', 'status');
    info.append(count);
    if (activity.status === 'active') {
      const note = state.spec.speech?.listenRepeat ? '先听完，再按原句录音。提交后可看原文。'
        : audio.maxPlays ? '整段听完算一次，暂停后可继续。' : '';
      if (note) info.append(smartLearningLine('span', '', note));
    }
    group.append(info);
  }
  state.ui.audioControls.push({ audio, button, meter, time, speed, label, count });
}

function smartLearningVoiceFeedback(state, activity, group) {
  const result = activity.assessment;
  const { speech, audio } = state.spec;
  const line = smartLearningLine;
  const showReport = speech && result?.valid === true && smartLearningVoiceValidDual(result);
  if (showReport) {
    const panel = line('section', 'sl-voice-report', '');
    const top = line('div', 'sl-voice-report-top', '');
    top.append(line('strong', '', '本题双评'), line('span', 'sl-voice-overall', result.overall + ' / 10'));
    panel.append(top);
    const table = document.createElement('table');
    table.setAttribute('aria-label', '口语双评分项，满分 10 分');
    const row = (heading, cells) => {
      const tr = document.createElement('tr');
      for (const [index, value] of cells.entries()) {
        const cell = line(heading || !index ? 'th' : 'td', '', value);
        if (heading || !index) cell.scope = heading ? 'col' : 'row';
        tr.append(cell);
      }
      table.append(tr);
    };
    row(true, ['项目', '讯飞', '驰声', '双评']);
    row(false, ['总分', result.scores.xfyun.overall, result.scores.chivox.overall, result.overall]);
    const raw = [];
    for (const [key, label] of Object.entries(SMART_LEARNING_VOICE_FIELDS)) {
      const values = [result.scores.xfyun[key], result.scores.chivox[key], result.dimensions?.[key]];
      if (!smartLearningVoiceMatchesAverage(values[2], values[0], values[1])) values[2] = null;
      if (values.some(smartLearningVoiceNumber)) row(false, [label, ...values.map(value => smartLearningVoiceNumber(value) ? value : '—')]);
      const native = result.scores.chivox.rawDimensions?.[key];
      if (Number.isFinite(native)) raw.push(label + ' ' + native);
    }
    panel.append(table);
    if (raw.length) panel.append(line('p', 'sl-voice-note', '驰声原始分（未换算） · ' + raw.join(' / ')));
    if (result.clips?.length) {
      panel.append(line('strong', '', '值得回听的词'));
      const words = line('div', 'sl-voice-words', '');
      for (const clip of result.clips.slice(0, 3)) {
        if (!Number.isFinite(clip.start) || !Number.isFinite(clip.end) || clip.start < 0 || clip.end <= clip.start) continue;
        const button = smartLearningVoiceButton(clip.text + ' · ' + SMART_LEARNING_VOICE_PROVIDERS[clip.provider] +
          ' ' + clip.score + '/' + clip.max, 'clip', () => {
          if (!state.preview) return smartLearningVoiceIssue(state, '此设备没有这段录音。');
          void smartLearningVoicePlayRecording(state, clip.start - 0.12, clip.end + 0.12);
        });
        words.append(button);
      }
      panel.append(words);
    }
    panel.append(line('strong', '', '识别文本' + (result.transcriptSource ? ' · ' + SMART_LEARNING_VOICE_PROVIDERS[result.transcriptSource] : '') +
      (result.transcriptTruncated ? '（前 1800 字符）' : '')),
      line('p', 'sl-voice-script', result.transcript || '本次评测没有提供识别文本。'));
    const reading = ['sentence', 'paragraph'].includes(speech.kind);
    panel.append(line('strong', '', speech.listenRepeat ? '跟读原文' : reading ? '朗读原文' : '参考表达'),
      line('p', 'sl-voice-script', speech.references[0]));
    if (audio?.text !== speech.references[0]) {
      state.example ||= { text: speech.references[0], role: 'example' };
      smartLearningVoiceAudioView(state, activity, panel, true);
    }
    if (speech.references.length > 1) {
      const variants = document.createElement('details');
      variants.append(line('summary', '', '更多参考表达'));
      speech.references.slice(1).forEach(text => variants.append(line('p', 'sl-voice-script', text)));
      panel.append(variants);
    }
    group.append(panel);
  }
  if (audio && !(showReport && speech.listenRepeat)) {
    const script = document.createElement('details');
    script.className = 'sl-voice-original';
    script.append(line('summary', '', audio.role === 'example' ? '示范原文' : '听力原文'), line('p', 'sl-voice-script', audio.text));
    group.append(script);
  }
}

function smartLearningRenderVoice(activity, card) {
  const spec = smartLearningVoiceSpec(activity);
  let state = smartLearningVoiceActive;
  const scope = smartLearningRequestScope();
  if (!activity?.id || !card || !smartLearningVoiceOwnerMatches() || !['active', 'submitted', 'feedback'].includes(activity.status) ||
      (!spec.audio && !spec.speech) || (activity.goalKey && activity.goalKey !== scope.goal)) {
    smartLearningStopVoice({ leave: true });
    return;
  }
  if (!state || state.id !== activity.id || !smartLearningScopeCurrent(state.scope) ||
      JSON.stringify(spec) !== JSON.stringify(state.spec) ||
      (state.recording && state.recording.id !== activity.voiceRecordingId)) {
    smartLearningStopVoice({ leave: true });
    state = smartLearningVoiceActive = { scope, spec, id: activity.id, message: '', speed: 1, ttsLibrary: new Map() };
  }
  state.observer?.disconnect();
  const group = smartLearningLine('section', 'sl-voice', '');
  group.dataset.activityId = activity.id;
  group.setAttribute('aria-label', spec.speech ? '口语作答' : '语音材料');
  const ui = state.ui = { group, audioControls: [] };
  if (spec.audio) smartLearningVoiceAudioView(state, activity, group);
  if (spec.speech) {
    if (activity.status !== 'feedback' && !spec.speech.listenRepeat && ['sentence', 'paragraph'].includes(spec.speech.kind) &&
        ![activity.prompt, activity.material].some(value => String(value || '').replace(/\s+/g, ' ').includes(spec.speech.references[0]))) {
      group.append(smartLearningLine('p', 'sl-voice-read', spec.speech.references[0]));
    }
    smartLearningVoiceRecorderView(state, activity, group);
  }
  ui.status = smartLearningLine('p', 'sl-voice-status', '');
  ui.status.setAttribute('role', 'status');
  group.append(ui.status);
  if (activity.status === 'feedback') smartLearningVoiceFeedback(state, activity, group);
  card.append(group);
  smartLearningVoiceUpdate(state);
  if (spec.speech && activity.voiceRecordingId) return smartLearningVoiceRestore(state, activity);
}

if (typeof window !== 'undefined') {
  const leaveVoiceAccount = () => {
    smartLearningStopDemo();
    smartLearningVoiceActive?.ui?.group.remove();
    smartLearningStopVoice({ leave: true });
    smartLearningVoiceMemory.clear();
  };
  window.addEventListener?.('app-auth-changed', leaveVoiceAccount);
  window.addEventListener?.('storage', event => {
    if (!event.key || (event.key === 'ai_en_cache_owner' && event.newValue !== smartLearningOwner())) leaveVoiceAccount();
    if (event.key === 'ai_en_setting_smartLearningProfile' || event.key === 'ai_en_setting_smartLearningActiveActivity') smartLearningStopDemo();
    if (event.key === 'ai_en_setting_smartLearningActiveActivity' && smartLearningVoiceActive) {
      const state = smartLearningVoiceActive;
      const latest = smartLearningVoiceCurrent(state);
      if (!latest) return smartLearningStopVoice({ leave: true });
      // Another tab can finish the last play while this tab is loading or paused.
      if ((state.ttsRun || state.ttsRequest) && smartLearningVoiceAtLimit(latest, state.ttsSource)) smartLearningVoicePause(state);
      smartLearningVoiceUpdate(state);
    }
  });
  window.addEventListener?.('pagehide', () => { smartLearningStopDemo(); smartLearningStopVoice({ leave: true }); });
}
if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => {
  if (document.hidden) { smartLearningStopDemo(); smartLearningStopVoice({ leave: true }); return; }
  if (smartLearningVoiceActive || (typeof currentMode !== 'undefined' && currentMode !== 'smart-learning')) return;
  const group = document.querySelector('#smartLearningActivityHost .sl-voice');
  const current = smartLearningGetActiveActivity();
  if (group && current?.id === group.dataset.activityId) {
    const holder = document.createDocumentFragment();
    smartLearningRenderVoice(current, holder);
    group.replaceWith(holder);
  }
});
