/* ============================================================
   App module: Chat voice
   Chat 语音模式：录音、转写和回复显示偏好
   ============================================================ */
'use strict';

let chatVoiceEnabled = false;
let chatVoiceRecording = null;

function renderChatVoiceControls() {
  const toggle = document.getElementById('chatVoiceToggle');
  if (!toggle) return;
  const showText = getSetting('chatVoiceShowText', true);
  document.getElementById('chatArea').classList.toggle('chat-voice-hide-text', chatVoiceEnabled && !showText);
  toggle.classList.toggle('active', chatVoiceEnabled);
  toggle.setAttribute('aria-pressed', String(chatVoiceEnabled));
  document.getElementById('chatVoiceOptions').hidden = !chatVoiceEnabled;
  document.getElementById('chatVoiceText').checked = showText;
  document.getElementById('chatVoiceTts').checked = autoReadAloud;
  const mic = document.getElementById('chatVoiceMic');
  const recording = chatVoiceRecording?.phase === 'recording';
  mic.hidden = !chatVoiceEnabled;
  mic.disabled = isSending || (!!chatVoiceRecording && !recording);
  mic.classList.toggle('active', recording);
  mic.setAttribute('aria-pressed', String(recording));
  mic.textContent = recording ? '⏹ 停止录音' : '🎙️ 说话';
}

function chatVoiceStatus(text) {
  document.getElementById('chatVoiceStatus').textContent = text;
}

function stopChatVoiceInput() {
  chatVoiceStatus('');
  const job = chatVoiceRecording;
  if (!job) return;
  chatVoiceRecording = null;
  job.controller.abort();
  job.stream?.getTracks().forEach(track => track.stop());
  renderChatVoiceControls();
}

async function recordChatVoiceInput() {
  if (!chatVoiceEnabled || isSending) return;
  if (chatVoiceRecording) {
    chatVoiceRecording.capture?.stop();
    return;
  }
  const job = { controller: new AbortController(), phase: 'connecting' };
  const { signal } = job.controller;
  chatVoiceRecording = job;
  try {
    renderChatVoiceControls();
    speakingCheckSupport();
    stopChatSpeech();
    chatVoiceStatus('正在连接麦克风…');
    job.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
    signal.throwIfAborted();
    job.capture = speakingCapture(job.stream, signal, 60000);
    job.phase = 'recording';
    renderChatVoiceControls();
    chatVoiceStatus('正在录音 · 最长 60 秒');
    const blob = await job.capture.result;
    signal.throwIfAborted();
    job.stream.getTracks().forEach(track => track.stop());
    job.stream = null;
    job.phase = 'transcribing';
    renderChatVoiceControls();
    chatVoiceStatus('正在转写…');
    const wav = await speakingWav(blob);
    signal.throwIfAborted();
    const response = await apiFetch('/api/proxy/transcribe', {
      method: 'POST', headers: { 'Content-Type': 'audio/wav', ...authHeaders() },
      body: wav, signal: AbortSignal.any([signal, AbortSignal.timeout(45000)])
    });
    const result = await response.json().catch(() => ({}));
    signal.throwIfAborted();
    if (!response.ok) throw new Error(result.error || '转写失败，请重试。');
    const text = typeof result.text === 'string' ? result.text.trim() : '';
    if (!text) throw new Error('没有识别到语音，请重录。');
    const input = document.getElementById('userInput');
    input.value += (input.value && !/\s$/.test(input.value) ? ' ' : '') + text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    chatVoiceStatus('已转写，可编辑后发送。');
  } catch (error) {
    if (!signal.aborted) chatVoiceStatus(error.name === 'NotAllowedError' ? '请允许麦克风权限后重试。'
      : error.name === 'TimeoutError' ? '转写超时，请重试。' : error.message);
  } finally {
    job.stream?.getTracks().forEach(track => track.stop());
    if (chatVoiceRecording === job) {
      chatVoiceRecording = null;
      renderChatVoiceControls();
    }
  }
}

registerAction('toggle-chat-voice', () => {
  chatVoiceEnabled = !chatVoiceEnabled;
  stopChatVoiceInput();
  if (!chatVoiceEnabled) stopChatSpeech(true);
  if (chatVoiceEnabled && !autoReadAloud && getSetting('chatVoiceAutoEnableTts', true)) {
    setChatAutoRead(true);
    toastMsg('语音模式已开启自动朗读，可随时关闭。');
  }
  renderChatVoiceControls();
  scrollToBottom();
});
registerAction('chat-voice-text', function (event) {
  if (event.type !== 'change') return;
  setSetting('chatVoiceShowText', this.checked);
  renderChatVoiceControls();
});
registerAction('chat-voice-tts', function (event) {
  if (event.type === 'change') setChatAutoRead(this.checked);
});
registerAction('chat-voice-mic', () => { void recordChatVoiceInput(); });
window.addEventListener('pagehide', () => {
  stopChatVoiceInput();
  stopChatSpeech();
});

