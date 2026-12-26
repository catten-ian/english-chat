'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { combineSpeaking, normalizeChivox } = require('../server/services/speaking-assessment');

const files = ['js/speaking-paper-bank.js', 'js/speaking-review.js', 'js/app/46-speaking.js',
  'js/app/54-smart-learning-session.js', 'js/app/55-smart-learning-voice.js'];
const scripts = files.map(file => new vm.Script(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { filename: file }));
const tick = async () => { await new Promise(resolve => setImmediate(resolve)); };
const pending = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const reference = 'I would like to change my reservation.';
const makeActivity = (extra = {}) => ({
  id: 'test-activity', goalKey: '英语口语', title: '情境练习', status: 'active', type: 'speaking',
  prompt: 'Ask to change your booking.', diagnosticDimensions: ['口头表达'],
  speech: { kind: 'scenario', references: [reference], prompt: 'Ask to change your booking.' }, ...extra
});
const complete = () => ({
  mode: 'dual', overall: 8.5, errors: {}, pronunciation: 8.2, fluency: null,
  scores: {
    xfyun: { overall: 8, pronunciation: 8.1, fluency: 6.8, transcript: 'reference alignment only', nativeMeta: { is_rejected: 'false', except_info: '0' } },
    chivox: { overall: 9, pronunciation: 8.3, rawDimensions: { content: 4 }, transcript: 'Could I change my reservation?', transcriptSource: 'chivox' }
  }
});

function fixture(t, activity = makeActivity()) {
  const { document, window } = parseHTML('<html><body><article id="smartLearningActivityHost"></article></body></html>');
  const card = document.querySelector('article');
  const media = new Map(), urls = new Map(), calls = [], players = [], settings = [];
  let active = structuredClone(activity), user = 'learner-one', goal = activity.goalKey, nextId = 0, asks = 0, stops = 0;
  const route = { grade: complete(), status: 200 };
  const audio = { track: new EventTarget() };
  audio.track.stop = () => { stops++; };
  const stream = { getTracks: () => [audio.track], getAudioTracks: () => [audio.track] };
  class Player {
    constructor(src) { this.src = src; this.duration = 1; this.currentTime = 0; this.paused = true; players.push(this); }
    async play() { this.paused = false; this.ended = false; this.onplay?.(); }
    pause() { this.paused = true; this.onpause?.(); }
    end() { this.ended = this.paused = true; this.currentTime = 1; this.onended?.(); }
    removeAttribute() {}
    load() {}
  }
  class Recorder {
    state = 'inactive';
    mimeType = 'audio/wav';
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: wav });
      this.onstop();
    }
  }
  const sandbox = vm.createContext({
    document, Blob, AbortController, DOMException, btoa, performance, setTimeout, clearTimeout, setInterval, clearInterval,
    window: { addEventListener: window.addEventListener.bind(window) },
    navigator: { mediaDevices: { getUserMedia() { asks++; return Promise.resolve(stream); } } },
    Audio: Player, MediaRecorder: Recorder,
    URL: { createObjectURL(blob) { const url = 'blob:local-' + ++nextId; urls.set(url, blob); return url; }, revokeObjectURL(url) { urls.delete(url); } },
    currentUser: () => user, isAuthed: () => !!user, authHeaders: () => ({ 'X-Test': 'mock' }), registerAction() {},
    smartLearningCurrentProfile: () => ({ goal }), smartLearningTargetKind: () => 'cefr',
    smartLearningGetActiveActivity: () => structuredClone(active),
    getSetting: (_key, fallback) => fallback,
    setSetting(key, value) {
      assert.equal(key, 'smartLearningActiveActivity');
      if (route.settingsFull) throw new DOMException('full', 'QuotaExceededError');
      assert.ok(!JSON.stringify(value).includes('base64'));
      settings.push(structuredClone(value)); active = structuredClone(value);
    },
    betaRevisionId: () => 'mock-voice-' + ++nextId,
    async betaRevisionBlob(mode, key, blob) {
      if (mode === 'readonly') return media.get(key);
      if (route.quota) throw new Error('quota');
      if (!blob) media.delete(key); else media.set(key, blob);
    },
    BACKEND_URL: '/local-test', ELEVEN_VOICE_ID: 'test-voice', ELEVEN_MODEL: 'test-model',
    async apiFetch(url, options) {
      calls.push({ url, body: JSON.parse(options.body), signal: options.signal });
      if (route.wait) await route.wait.promise;
      if (url === '/api/proxy/tts/test-voice') return new Response('mock tts', { status: route.status, headers: { 'Content-Type': 'audio/mpeg' } });
      assert.equal(url, '/api/speaking/score');
      return new Response(JSON.stringify({ grade: route.grade }), { status: route.status });
    }
  });
  for (const script of scripts) script.runInContext(sandbox);
  const wav = sandbox.encodeSpeakingWav(new Float32Array(16000).fill(0.15));
  sandbox.speakingWav = async blob => blob;
  const render = () => { card.replaceChildren(); sandbox.smartLearningRenderVoice(structuredClone(active), card); };
  const find = name => card.querySelector('[data-voice-action="' + name + '"]');
  const upload = async (file = wav) => {
    const input = card.querySelector('input[type=file]');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change'));
    await tick();
  };
  t.after(() => { sandbox.smartLearningStopDemo(); sandbox.smartLearningStopVoice({ leave: true }); });
  return { sandbox, render, upload, find, route, media, urls, calls, players, card, window, settings, stream, wav,
    get active() { return active; }, set active(value) { active = value; }, set user(value) { user = value; },
    set goal(value) { goal = value; }, get asks() { return asks; }, get stops() { return stops; } };
}

function demoBubble(app, extra = {}) {
  const bubble = app.sandbox.document.createElement('div');
  bubble.className = 'sl-chat-message tutor';
  app.sandbox.smartLearningRenderDemo({ role: 'tutor', goalKey: '英语口语',
    demo: { role: 'example', text: reference }, ...extra }, bubble);
  app.card.append(bubble);
  return bubble;
}

test('a standalone dialogue example is click-only, slowable, pausable and replayable without an activity or score', async t => {
  const app = fixture(t);
  app.active = null;
  const bubble = demoBubble(app, { demo: { role: 'example', text: reference, model_id: 'ignored', src: 'file:///private' } });
  assert.equal(app.calls.length, 0);
  assert.equal(app.asks, 0);
  assert.equal(bubble.querySelector('textarea, input, audio, [data-voice-action=record]'), null);
  assert.ok(!bubble.textContent.includes(reference));
  app.find('demo-speed').click();
  assert.equal(app.calls.length, 0);
  app.find('demo').click(); await tick();
  assert.equal(app.calls[0].url, '/api/proxy/tts/test-voice');
  assert.deepEqual(app.calls[0].body, { text: reference, model_id: 'test-model',
    voice_settings: { stability: 0.5, similarity_boost: 0.75 } });
  const player = app.players[0];
  assert.equal(player.playbackRate, 0.8);
  player.currentTime = 0.25;
  player.ontimeupdate();
  assert.equal(bubble.querySelector('progress').value, 0.25);
  app.find('demo').click();
  assert.equal(player.paused, true);
  assert.equal(app.find('demo').textContent, '继续播放');
  app.find('demo-speed').click();
  app.find('demo').click(); await tick();
  assert.equal(player.paused, false);
  assert.equal(player.currentTime, 0.25);
  assert.equal(player.playbackRate, 1);
  player.end();
  assert.equal(app.find('demo').textContent, '重新播放');
  app.find('demo').click(); await tick();
  assert.equal(app.calls.length, 1);
  assert.equal(app.settings.length, 0);
  assert.equal(app.active, null);
  app.sandbox.smartLearningStopDemo();
  assert.equal(player.paused, true);
  assert.equal(app.urls.size, 0);
});

test('dialogue samples reject invalid scripts, other goals, diagnoses and hidden recall before synthesis', async t => {
  const app = fixture(t);
  for (const row of [
    { role: 'user' }, { goalKey: 'other goal' }, { notice: true },
    { demo: { role: 'example', text: '<script>bad</script>' } },
    { demo: { role: 'example', text: 'https://invalid.example' } },
    { demo: { role: 'question', text: reference } }, { demo: { role: 'example', text: 'x'.repeat(2601) } }
  ]) assert.equal(demoBubble(app, row).children.length, 0);
  demoBubble(app);
  for (const state of [{ type: 'diagnosis', status: 'offered' }, { type: 'diagnosis', status: 'active' },
    { type: 'diagnosis', status: 'submitted' }, { type: 'recall', status: 'active', cardId: 'hidden-card' }]) {
    app.active = makeActivity(state);
    assert.equal(demoBubble(app).children.length, 0);
    app.find('demo').click(); await tick();
  }
  assert.equal(app.calls.length, 0);
  app.active = makeActivity({ type: 'diagnosis', status: 'feedback' });
  assert.equal(demoBubble(app).children.length, 1);
});

test('a new example, recording or activity playback interrupts the previous speaker without overlapping', async t => {
  const app = fixture(t, makeActivity({ audio: { role: 'question', text: 'Can I help?' } }));
  app.render(); await app.upload();
  const first = demoBubble(app).querySelector('[data-voice-action=demo]');
  const second = demoBubble(app, { demo: { role: 'example', text: 'Could you repeat that?' } })
    .querySelector('[data-voice-action=demo]');
  first.click(); await tick();
  const old = app.players.at(-1);
  second.click(); await tick();
  assert.equal(old.paused, true);
  assert.equal(app.urls.has(old.src), false);
  const demo = app.players.at(-1);
  assert.equal(demo.paused, false);
  app.find('listen').click(); await tick();
  assert.equal(demo.paused, true);
  const question = app.players.at(-1);
  first.click(); await tick();
  assert.equal(question.paused, true);
  const spoken = app.players.at(-1);
  app.find('preview').click(); await tick();
  assert.equal(spoken.paused, true);
  assert.equal(app.players[0].paused, false);
  second.click(); await tick();
  assert.equal(app.players[0].paused, true);
  app.find('record').click();
  assert.equal(app.players.at(-1).paused, true);
  const count = app.calls.length;
  first.click(); await tick();
  assert.match(app.card.textContent, /请先结束录音/);
  second.click(); await tick();
  assert.equal(app.calls.length, count);
  assert.equal(app.active.audioHeard, undefined);
  app.find('record').click(); await tick();
  first.click(); await tick();
  assert.equal(app.players.at(-1).paused, false);
  app.window.dispatchEvent(new app.window.Event('app-auth-changed'));
  assert.ok(app.players.every(player => player.paused));
  assert.equal(app.urls.size, 0);
});

test('cancelled, detached and stale reply audio cannot start after a late TTS response', async t => {
  for (const action of ['cancel', 'account', 'goal', 'diagnosis', 'detached', 'leave', 'record']) {
    const app = fixture(t);
    app.render();
    const bubble = demoBubble(app);
    app.route.wait = pending();
    app.find('demo').click(); await tick();
    assert.equal(app.find('demo').textContent, '取消生成');
    if (action === 'cancel') app.find('demo').click();
    if (action === 'goal') app.goal = 'different goal';
    if (action === 'account') app.window.dispatchEvent(new app.window.Event('app-auth-changed'));
    if (action === 'detached') bubble.remove();
    if (action === 'diagnosis') app.active.type = 'diagnosis';
    if (action === 'leave') app.sandbox.smartLearningStopDemo();
    if (action === 'record') app.find('record').click();
    if (['cancel', 'account', 'leave', 'record'].includes(action)) assert.equal(app.calls[0].signal.aborted, true);
    app.route.wait.resolve(); await tick();
    assert.equal(app.urls.size, 0);
    assert.equal(app.players.length, 0);
    assert.equal(app.settings.length, 0);
  }
});

test('reply audio errors remain local and can retry without obscuring a written explanation', async t => {
  const app = fixture(t);
  const bubble = demoBubble(app);
  app.route.status = 429;
  app.find('demo').click(); await tick();
  assert.match(bubble.textContent, /稍后重试/);
  assert.equal(app.players.length, 0);
  app.route.status = 200;
  app.find('demo').click(); await tick();
  assert.doesNotMatch(bubble.textContent, /稍后重试/);
  app.players[0].onerror();
  assert.equal(app.urls.size, 0);
  assert.match(bubble.textContent, /无法播放/);
  app.find('demo').click(); await tick();
  assert.equal(app.calls.length, 3);
  assert.equal(app.players.at(-1).paused, false);
  assert.equal(app.settings.length, 0);
});

test('the tutor chat re-renders demo buttons and releases both sound and text while recalling the source', async t => {
  const { sandbox, card, calls, players, urls } = fixture(t);
  for (const file of ['50-smart-learning.js', '53-smart-learning-diagnostics.js', '58-smart-learning-memory.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/app', file), 'utf8'), sandbox, { filename: file });
  }
  const data = { smartLearningProfile: { goal: '英语口语' } };
  sandbox.getSetting = (key, fallback) => data[key] ?? fallback;
  sandbox.setSetting = (key, value) => { data[key] = value; };
  sandbox.smartLearningRenderScene = () => {};
  const host = sandbox.document.createElement('div');
  host.id = 'smartLearningChat';
  card.append(host);
  const row = sandbox.smartLearningTutorMessage('tutor', 'Focus on the second syllable of this example.',
    { demo: { role: 'example', text: reference } });
  sandbox.smartLearningRenderTutor();
  const button = host.querySelector('[data-voice-action=demo]');
  assert.ok(button);
  assert.equal(calls.length, 0);
  button.click(); await tick();
  assert.equal(players.length, 1);
  assert.equal(players[0].paused, false);
  data.smartLearningRecallCards = [{ id: 'card', sourceMessageId: row.id, goal: row.goalKey }];
  data.smartLearningActiveActivity = makeActivity({ type: 'recall', cardId: 'card' });
  sandbox.smartLearningRenderTutor();
  assert.equal(players[0].paused, true);
  assert.equal(urls.size, 0);
  assert.doesNotMatch(host.textContent, /second syllable|听示范/);
  assert.match(host.textContent, /已遮住/);
  data.smartLearningActiveActivity.status = 'feedback';
  sandbox.smartLearningRenderTutor();
  assert.match(host.textContent, /second syllable/);
  assert.ok(host.querySelector('[data-voice-action=demo]'));
  button.click(); await tick();
  assert.equal(calls.length, 1);
});

test('voice specs only accept supported text tasks, never model-supplied results, media URLs or engine parameters', t => {
  const { sandbox } = fixture(t);
  const spec = sandbox.smartLearningVoiceSpec({
    audio: { text: '  A short\nquestion. ', role: 'question', src: 'https://invalid.example' },
    speech: { kind: 'topic', references: [reference, reference, '中文', '', 'https://invalid.example'], prompt: 'Discuss.', mode: 'xfyun', keypoints: ['not allowed'] },
    assessment: { valid: true, overall: 10 }, audioHeard: true, voiceRecordingId: 'not-allowed'
  });
  assert.deepEqual(structuredClone(spec), {
    audio: { text: 'A short question.', role: 'question' },
    speech: { kind: 'topic', prompt: 'Discuss.', references: [reference] }
  });
  for (const references of [[], [''], ['假设答案'], ['file:///private'], ['<audio src="a">'], ['a'.repeat(1801)]]) {
    assert.equal(sandbox.smartLearningVoiceSpec({ speech: { kind: 'sentence', references } }).speech, undefined);
  }
  assert.equal(sandbox.smartLearningVoiceSpec({ audio: { role: 'example', text: 'Visit https://invalid.example' } }).audio, undefined);
  assert.equal(sandbox.smartLearningVoiceSpec({ speech: { kind: 'invented', references: [reference] } }).speech, undefined);
});

test('TTS is click-only and the whole stimulus or question must finish before recording listening evidence', async t => {
  for (const role of ['stimulus', 'question', 'example']) {
    const app = fixture(t, makeActivity({ audio: { text: 'One secret listening sentence.', role } }));
    app.render();
    assert.equal(app.calls.length, 0);
    assert.equal(app.asks, 0);
    assert.doesNotMatch(app.card.textContent, /secret listening|change my reservation/);
    app.find('listen').click(); await tick();
    assert.equal(app.calls.length, 1);
    assert.equal(app.calls[0].url, '/api/proxy/tts/test-voice');
    assert.deepEqual(app.calls[0].body, { text: 'One secret listening sentence.', model_id: 'test-model',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 } });
    app.active.draft = 'saved after starting playback';
    app.active.selfReport = 'unsure';
    app.find('listen').click();
    assert.ok(!app.active.audioHeard);
    app.find('listen').click(); await tick();
    app.players[0].end();
    assert.equal(!!app.active.audioHeard, role !== 'example');
    assert.equal(app.active.draft, 'saved after starting playback');
    assert.equal(app.active.selfReport, 'unsure');
    assert.equal(app.calls.length, 1);
    app.active.status = 'feedback'; app.render();
    assert.match(app.card.textContent, /One secret listening sentence/);
  }
});

test('play limits are optional integers on test audio only and a hidden reference must match the stimulus', t => {
  const { sandbox } = fixture(t);
  const spec = sandbox.smartLearningVoiceSpec;
  for (const role of ['stimulus', 'question', 'example']) {
    for (const maxPlays of [undefined, null, 0, -2, '3', 1.5, 1, 3, 5, 6, Infinity]) {
      const normalized = spec({ audio: { text: reference, role, maxPlays }, audioPlays: 3, audioHeard: true });
      assert.equal(normalized.audio.maxPlays, role !== 'example' && [1, 3, 5].includes(maxPlays) ? maxPlays : undefined);
      assert.equal(normalized.audioPlays, undefined);
      assert.equal(normalized.audioHeard, undefined);
    }
  }
  const audio = { text: reference, role: 'stimulus' };
  const speech = { kind: 'sentence', references: [reference], listenRepeat: true };
  for (const kind of ['sentence', 'paragraph']) {
    assert.equal(spec({ audio, speech: { ...speech, kind, references: ['  ' + reference + ' '] } }).speech.listenRepeat, true);
  }
  for (const activity of [{ speech }, { audio: { ...audio, role: 'question' }, speech }, { audio: { ...audio, role: 'example' }, speech },
    { audio, speech: { ...speech, references: ['Chinese.', reference] } },
    { audio, speech: { ...speech, references: ['无效', reference] } },
    { audio, speech: { ...speech, listenRepeat: 'true' } },
    { audio, speech: { ...speech, kind: 'topic', prompt: 'Discuss.' } }]) {
    assert.equal(spec(activity).speech, undefined);
  }
});

test('the tutor preserves listen-and-repeat rules, rejects visible scripts and ignores model-supplied progress', t => {
  const { sandbox } = fixture(t);
  for (const file of ['50-smart-learning.js', '53-smart-learning-diagnostics.js', '57-smart-learning-tutor.js', '64-smart-learning-exam-fields.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/app', file), 'utf8'), sandbox, { filename: file });
  }
  const profile = { goal: '英语口语' };
  const context = { availableMinutes: 5, availableTools: { audio: true, speech: true } };
  const raw = makeActivity({ prompt: '听完后复述原句。', estimatedMinutes: 2,
    audio: { role: 'stimulus', text: reference, maxPlays: 1 },
    speech: { kind: 'sentence', references: [reference], listenRepeat: true },
    audioHeard: true, audioPlays: 1 });
  const normalize = activity => sandbox.smartLearningNormalizeActivity(activity, { profile, goalKey: profile.goal });
  const normalized = normalize(raw);
  assert.equal(normalized.audio.maxPlays, 1);
  assert.equal(normalized.speech.listenRepeat, true);
  assert.equal(normalized.audioHeard, undefined);
  assert.equal(normalized.audioPlays, undefined);
  assert.equal(sandbox.smartLearningCheckActivity(normalized, profile, context, false, raw), '');
  for (const changes of [{ title: reference }, { hints: [reference] }, { material: reference.toUpperCase() },
    { prompt: '请复述 ' + reference }, { speech: { ...raw.speech, references: ['A different sentence.'] } }]) {
    const exposed = { ...raw, ...changes };
    assert.ok(sandbox.smartLearningCheckActivity(normalize(exposed), profile, context, false, exposed));
  }
});

test('only complete plays count, including after reopening, without replacing a newer draft or charging feedback', async t => {
  for (const role of ['question', 'stimulus']) {
    const app = fixture(t, makeActivity({ speech: undefined, audio: { text: reference, role, maxPlays: 2 } }));
    app.render();
    assert.match(app.card.textContent, /已听 0 \/ 2 次/);
    assert.equal(app.find('speed'), null);
    app.find('listen').click(); await tick();
    const first = app.players[0], staleEnd = first.onended;
    first.currentTime = 0.4;
    app.find('listen').click();
    assert.equal(first.paused, true);
    assert.equal(app.find('listen').textContent, '继续播放');
    assert.equal(app.settings.length, 0);
    app.find('listen').click(); await tick();
    assert.equal(first.currentTime, 0.4);
    app.active.draft = 'my latest answer';
    app.active.responses = { answer: 'saved input' };
    app.active.selfReport = 'unsure';
    app.render();
    first.end(); staleEnd(); first.end();
    assert.equal(app.settings.length, 1);
    assert.equal(app.active.audioPlays, 1);
    assert.equal(app.active.audioHeard, true);
    assert.equal(app.active.draft, 'my latest answer');
    assert.deepEqual(app.active.responses, { answer: 'saved input' });
    assert.equal(app.active.selfReport, 'unsure');
    assert.match(app.card.textContent, /还可听 1 次/);
    app.sandbox.smartLearningStopVoice({ leave: true }); app.render();
    assert.match(app.card.textContent, /已听 1 \/ 2 次/);
    app.find('listen').click(); await tick();
    const second = app.players.at(-1);
    second.end();
    assert.equal(app.active.audioPlays, 2);
    assert.equal(app.find('listen').disabled, true);
    assert.match(app.card.textContent, /提交后可回听/);
    app.sandbox.smartLearningStopVoice({ leave: true }); app.render();
    assert.equal(app.find('listen').disabled, true);
    app.find('listen').disabled = false; app.find('listen').click(); await tick();
    assert.equal(app.calls.length, 2, 'the action must enforce the limit independently of the disabled button');
    app.active.status = 'feedback'; app.render();
    assert.match(app.card.textContent, /可不限次回听/);
    assert.equal(app.find('listen').disabled, false);
    app.find('speed').click();
    for (let i = 0; i < 3; i++) {
      app.find('listen').click(); await tick();
      assert.equal(app.players.at(-1).playbackRate, 0.8);
      app.players.at(-1).end();
    }
    assert.equal(app.calls.length, 3);
    assert.equal(app.settings.length, 2);
    assert.equal(app.active.audioPlays, 2);
  }
});

test('failed, paused, superseded and abandoned plays cannot charge a listening attempt', async t => {
  const app = fixture(t, makeActivity({ speech: undefined, audio: { text: reference, role: 'stimulus', maxPlays: 1 } }));
  app.render();
  app.route.status = 429;
  app.find('listen').click(); await tick();
  assert.equal(app.settings.length, 0);
  app.route.status = 200;
  app.find('listen').click(); await tick();
  const failed = app.players[0];
  failed.onerror(); failed.end();
  assert.equal(app.settings.length, 0);
  app.find('listen').click(); await tick();
  const second = app.players.at(-1);
  app.find('listen').click();
  second.end();
  assert.equal(app.settings.length, 0);
  second.play = async () => { throw new DOMException('blocked', 'NotAllowedError'); };
  app.find('listen').click(); await tick();
  second.end();
  assert.equal(app.settings.length, 0);
  delete second.play;
  app.find('listen').click(); await tick();
  app.active.audio.text = 'A new stimulus.';
  second.end();
  assert.equal(app.settings.length, 0);
  app.render(); app.route.wait = pending();
  app.find('listen').click(); await tick();
  app.active.audio.text = 'A replacement stimulus.';
  app.route.wait.resolve(); await tick();
  assert.equal(app.players.length, 2, 'do not start obsolete audio even if the activity id did not change');
  app.render(); app.find('listen').click(); await tick();
  const third = app.players.at(-1);
  app.route.settingsFull = true;
  third.end();
  assert.match(app.card.textContent, /进度未能保存/);
  assert.equal(app.find('listen').disabled, false);
  app.route.settingsFull = false;
  app.find('listen').click(); await tick(); third.end();
  assert.equal(app.active.audioPlays, 1);
  assert.equal(app.find('listen').disabled, true);
});

test('listen and repeat keeps the script hidden until feedback and reuses the stimulus as its demonstration', async t => {
  for (const kind of ['sentence', 'paragraph']) {
    const app = fixture(t, makeActivity({ speech: { kind, references: [reference], listenRepeat: true },
      audio: { text: reference, role: 'stimulus', maxPlays: 1 } }));
    app.render();
    assert.ok(!app.card.innerHTML.includes(reference));
    assert.equal(app.find('record').disabled, true);
    assert.equal(app.find('upload').disabled, true);
    app.find('record').click(); await app.upload();
    assert.equal(app.asks, 0);
    assert.equal(app.settings.length, 0);
    const copy = { role: 'example', text: reference.toUpperCase().replace('.', '!') };
    assert.equal(demoBubble(app, { demo: copy }).children.length, 0);
    app.find('listen').click(); await tick(); app.players[0].end();
    assert.equal(app.find('record').disabled, false);
    assert.equal(app.find('upload').disabled, false);
    assert.ok(!app.card.innerHTML.includes(reference));
    await app.upload();
    app.active.status = 'submitted'; app.render();
    assert.ok(!app.card.innerHTML.includes(reference));
    const { assessment, evaluation } = await app.sandbox.smartLearningScoreVoice(app.active);
    assert.match(evaluation.summary, /听后跟读/);
    assert.equal(evaluation.abilityEvidence[0].dimension, '发音与流利度');
    assert.equal(app.calls.at(-1).body.mode, 'dual');
    assert.equal(app.calls.at(-1).body.kind, kind);
    assert.deepEqual(app.calls.at(-1).body.references, [reference]);
    assert.equal(app.calls.at(-1).body.listenRepeat, undefined);
    app.active.status = 'feedback'; app.active.assessment = assessment; app.render();
    assert.match(app.card.textContent, /跟读原文/);
    assert.equal(app.card.textContent.split(reference).length, 2);
    assert.equal(app.find('example'), null);
    app.find('listen').click(); await tick(); app.players[0].end();
    assert.equal(app.calls.length, 2, 'the feedback uses the same cached stimulus');
    assert.equal(app.active.audioPlays, 1);
    assert.equal(app.find('listen').disabled, false);
    assert.equal(demoBubble(app, { demo: copy }).children.length, 1);
  }
});

test('examples never consume plays or produce listening evidence, and legacy heard flags survive resume', async t => {
  const app = fixture(t, makeActivity({ audio: { role: 'example', text: reference, maxPlays: 1 } }));
  app.render();
  for (let i = 0; i < 3; i++) {
    app.find('listen').click(); await tick(); app.players.at(-1).end();
    assert.equal(app.find('listen').disabled, false);
  }
  assert.equal(app.settings.length, 0);
  assert.equal(app.calls.length, 1);
  assert.equal(app.active.audioHeard, undefined);
  assert.equal(app.active.audioPlays, undefined);
  app.active.audio = { ...app.active.audio, role: 'stimulus' };
  app.active.audioHeard = true;
  app.render();
  assert.equal(app.find('listen').disabled, true);
  assert.match(app.card.textContent, /已听 1 \/ 1 次/);
  app.sandbox.smartLearningResetVoice(app.active); app.render();
  assert.equal(app.find('listen').disabled, false);
});

test('another tab completing the last listen stops pending synthesis and active playback without extra writes', async t => {
  for (const loading of [true, false]) {
    const app = fixture(t, makeActivity({ speech: undefined, audio: { role: 'stimulus', text: reference, maxPlays: 1 } }));
    app.render();
    if (loading) app.route.wait = pending();
    app.find('listen').click(); await tick();
    app.active.audioPlays = 1; app.active.audioHeard = true;
    const event = new app.window.Event('storage');
    Object.defineProperty(event, 'key', { value: 'ai_en_setting_smartLearningActiveActivity' });
    app.window.dispatchEvent(event);
    if (loading) {
      assert.equal(app.calls[0].signal.aborted, true);
      app.route.wait.resolve(); await tick();
      assert.equal(app.players.length, 0);
    } else {
      assert.equal(app.players[0].paused, true);
      app.players[0].end();
    }
    assert.equal(app.settings.length, 0);
    assert.equal(app.find('listen').disabled, true);
    assert.match(app.card.textContent, /已听 1 \/ 1 次/);
  }
});

test('ordinary read-aloud still displays its text and unlimited audio continues counting beyond five plays', async t => {
  const app = fixture(t, makeActivity({ speech: { kind: 'sentence', references: [reference] },
    audio: { role: 'question', text: 'Read the sentence.' } }));
  app.render();
  assert.equal(app.card.querySelector('.sl-voice-read').textContent, reference);
  assert.equal(app.find('record').disabled, false);
  for (let i = 1; i <= 6; i++) {
    app.find('listen').click(); await tick(); app.players[0].end();
    assert.equal(app.active.audioPlays, i);
    assert.equal(app.find('listen').disabled, false);
  }
  assert.equal(app.calls.length, 1);
  assert.match(app.card.textContent, /已听 6 次 · 可重复播放/);
  app.sandbox.smartLearningResetVoice(app.active);
  assert.equal(app.active.audioPlays, undefined);
  assert.equal(app.active.audioHeard, undefined);
});

test('record/upload stores only scoped local WAV, restores after leaving, seeks in the waveform and downloads', async t => {
  const app = fixture(t);
  app.render();
  assert.equal(app.asks, 0);
  app.find('record').click(); await tick();
  assert.equal(app.asks, 1);
  assert.match(app.card.textContent, /结束录音/);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  app.find('record').click(); await tick();
  assert.equal(app.stops, 1);
  assert.equal(app.calls.length, 0);
  assert.equal(app.media.size, 1);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), true);
  const first = app.active.voiceRecordingId;
  assert.ok(first);
  assert.deepEqual(Object.keys(app.active).filter(key => !Object.hasOwn(makeActivity(), key)), ['voiceRecordingId']);
  assert.ok(JSON.stringify(app.active).length < 700);
  assert.match([...app.media.keys()][0], /learner-one.*local-test.*英语口语.*test-activity/);
  const download = app.card.querySelector('.sl-voice-download');
  assert.match(download.download, /\.wav$/);
  assert.deepEqual(await app.urls.get(download.href).arrayBuffer(), await app.wav.arrayBuffer());
  const seek = app.card.querySelector('input[type=range]');
  seek.value = '350'; seek.dispatchEvent(new app.window.Event('input')); seek.dispatchEvent(new app.window.Event('change'));
  assert.equal(app.players[0].currentTime, 0.35);
  assert.equal(app.players[0].paused, false);
  app.sandbox.smartLearningStopVoice({ leave: true });
  assert.equal(app.urls.size, 0);
  app.render(); await tick();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), true);
  await app.upload();
  assert.notEqual(app.active.voiceRecordingId, first);
  assert.equal(app.media.size, 1);
  assert.equal(app.calls.length, 0);
  app.active.assessment = { valid: false };
  app.sandbox.smartLearningResetVoice(app.active); await tick();
  assert.equal(app.active.voiceRecordingId, undefined);
  assert.equal(app.active.assessment, undefined);
  assert.equal(app.media.size, 0);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
});

test('a valid submission uses the shared dual endpoint and displays only real transcript, reference and normalized scores', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  assert.equal(app.calls.length, 0);
  app.active.status = 'submitted'; app.render();
  const { assessment, evaluation, answer } = await app.sandbox.smartLearningScoreVoice(app.active);
  assert.equal(app.calls.length, 1);
  const request = app.calls[0];
  assert.equal(request.url, '/api/speaking/score');
  assert.deepEqual(Object.keys(request.body).sort(), ['audio', 'kind', 'mode', 'prompt', 'references']);
  assert.equal(request.body.mode, 'dual');
  assert.equal(request.body.kind, 'scenario');
  assert.deepEqual(request.body.references, [reference]);
  assert.equal(Buffer.from(request.body.audio, 'base64').toString('ascii', 0, 4), 'RIFF');
  assert.equal(assessment.valid, true);
  assert.equal(assessment.overall, 8.5);
  assert.equal(assessment.difference, 1);
  assert.equal(assessment.dimensions.pronunciation, 8.2);
  assert.equal(assessment.dimensions.fluency, undefined);
  assert.equal(assessment.scores.chivox.rawDimensions.content, 4);
  assert.equal(assessment.transcriptSource, 'chivox');
  assert.equal(answer, 'Could I change my reservation?');
  assert.equal(evaluation.score, null);
  assert.equal(evaluation.abilityEvidence[0].dimension, '口头表达');
  assert.equal(evaluation.verdict, 'secure');
  assert.ok(!JSON.stringify(assessment).includes('nativeMeta'));
  app.active.assessment = assessment; app.active.status = 'feedback'; app.render();
  for (const expected of ['讯飞', '驰声', '8.5 / 10', '参考表达', reference, answer, '驰声原始分']) {
    assert.ok(app.card.textContent.includes(expected), expected);
  }
  assert.equal(app.card.querySelector('input[type=file]'), null);
  assert.doesNotMatch(app.card.textContent, /reference alignment only/);
});

test('engine refusal, partial HTTP 200, timeouts and malformed scores never receive credit and allow the same recording to retry', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  const id = app.active.voiceRecordingId;
  for (const modify of [
    grade => { delete grade.scores.xfyun; grade.errors.xfyun = '讯飞拒评'; grade.overall = null; },
    grade => { delete grade.scores.chivox; },
    grade => { grade.scores.other = { overall: 8.5 }; },
    grade => { grade.scores.chivox.nativeMeta = { noSpeech: true }; },
    grade => { grade.scores.chivox.nativeMeta = { isRefused: true }; },
    grade => { grade.scores.xfyun.isRefused = '1'; },
    grade => { grade.is_refused = 1; },
    grade => { grade.scores.chivox.details = { tips: [{ reason: 'no valid speech' }] }; },
    grade => { grade.scores.xfyun.errors = { evaluation: 'failed' }; },
    grade => { grade.scores.chivox.nativeMeta = { info: { tipId: '10010' } }; },
    grade => { grade.abandonedAt = 123; },
    grade => { grade.scores.xfyun.nativeMeta.is_rejected = 'true'; },
    grade => { grade.scores.xfyun.nativeMeta.except_info = '51'; },
    grade => { grade.scores.xfyun.overall = null; },
    grade => { grade.scores.chivox.overall = '9'; },
    grade => { grade.errors.chivox = 'timeout'; },
    grade => { grade.overall = 9.9; },
    grade => { grade.scores.chivox.overall = 8.1; grade.overall = 8; },
    grade => { grade.mode = 'xfyun'; },
    grade => { grade.retained = true; }
  ]) {
    const bad = complete(); modify(bad); app.route.grade = bad;
    await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active), /不计分/);
    assert.equal(app.active.voiceRecordingId, id);
    assert.equal(app.sandbox.smartLearningHasRecording(app.active), true);
  }
  app.route.status = 502;
  await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active), /录音已保留/);
  app.route.status = 200; app.route.grade = complete();
  const result = await app.sandbox.smartLearningScoreVoice(app.active);
  assert.equal(result.assessment.valid, true);
  assert.equal(new Set(app.calls.map(item => item.body.audio)).size, 1);
});

test('offline service grades preserve valid zero, native precision and optional dimension boundaries', t => {
  const { sandbox, active } = fixture(t);
  const assess = grade => sandbox.smartLearningVoiceAssessment(grade, active.speech, 1);
  const quietMark = { overall: 0, nativeMeta: { isRefused: false, is_rejected: '0', except_info: '0' } };
  const zero = assess(combineSpeaking('dual', { xfyun: quietMark, chivox: { overall: 0, valid: true } }, {}));
  assert.equal(zero.overall, 0);
  assert.equal(zero.valid, true);
  const chivox = normalizeChivox({ eof: 1, result: {
    overall: 85.5, rank: 100, precision: 0.5, details: { multi_dim: { cnt: 72.5 } }
  } }, { native: true, profile: 'mock-native' });
  const grade = combineSpeaking('dual', {
    xfyun: { overall: 8, pronunciation: 8.2, content: 7.5 }, chivox: { ...chivox, pronunciation: 8.4 }
  }, {});
  const native = assess(grade);
  assert.equal(native.scores.chivox.overall, 8.55);
  assert.equal(native.overall, 8.3);
  assert.equal(native.scores.chivox.rawDimensions.content, 72.5);
  assert.equal(native.dimensions.content, undefined);
  assert.equal(native.dimensions.pronunciation, 8.3);
  const conflict = assess({ ...grade, pronunciation: 2, content: 9 });
  assert.equal(conflict.overall, 8.3);
  assert.deepEqual(Object.keys(conflict.dimensions), []);
});

test('reopening a stored report rechecks engine refusals and the combined mark', t => {
  const app = fixture(t);
  const report = app.sandbox.smartLearningVoiceAssessment(complete(), app.active.speech, 1);
  app.active.status = 'feedback';
  app.active.assessment = report;
  app.render();
  assert.ok(app.card.querySelector('.sl-voice-report'));
  for (const edit of [
    copy => { copy.scores.xfyun.isRefused = true; },
    copy => { copy.errors = { chivox: 'failed' }; },
    copy => { copy.overall = 10; }
  ]) {
    app.active.assessment = structuredClone(report);
    edit(app.active.assessment);
    app.render();
    assert.equal(app.card.querySelector('.sl-voice-report'), null);
  }
});

test('word targeting requires an exact aligned reading term and never invents a transcript from words or reference text', async t => {
  const app = fixture(t, makeActivity({ speech: { kind: 'sentence', references: [reference] } }));
  app.render(); await app.upload();
  const grade = app.route.grade;
  delete grade.scores.chivox.transcript;
  grade.scores.xfyun.words = [
    { text: 'change', textStartIndex: 16, textEndIndex: 22, startMs: 300, endMs: 570, score: 2.5, scoreMax: 5 },
    { text: 'fabricated', textStartIndex: 16, textEndIndex: 22, startMs: 800, endMs: 970, score: 1, scoreMax: 5 }
  ];
  const result = await app.sandbox.smartLearningScoreVoice(app.active);
  assert.match(result.answer, /未提供识别文本/);
  assert.equal(result.assessment.transcript, '');
  assert.equal(result.assessment.clips.length, 1);
  assert.equal(result.assessment.clips[0].text, 'change');
  app.active.assessment = result.assessment; app.active.status = 'feedback'; app.render();
  assert.doesNotMatch(app.card.textContent, /fabricated/);
  app.find('clip').click();
  const player = app.players.at(-1);
  assert.ok(Math.abs(player.currentTime - 0.18) < 0.001);
  player.currentTime = 0.8; player.ontimeupdate();
  assert.ok(player.paused);
});

test('account, goal and activity changes cannot restore another recording or credit a delayed response', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  const original = app.active;
  app.sandbox.smartLearningStopVoice({ leave: true });
  app.user = 'other-owner'; app.render(); await tick();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  app.user = 'learner-one'; app.goal = 'another goal'; app.active = { ...original, goalKey: 'another goal' }; app.render(); await tick();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  app.goal = '英语口语'; app.active = { ...original, id: 'another-activity' }; app.render(); await tick();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  app.active = original; app.render(); await tick();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), true);
  app.route.wait = pending();
  const grading = app.sandbox.smartLearningScoreVoice(app.active);
  await tick();
  await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active));
  assert.equal(app.calls.length, 1);
  app.sandbox.smartLearningStopVoice({ leave: true });
  assert.equal(app.calls[0].signal.aborted, true);
  app.user = 'other-owner'; app.route.wait.resolve();
  await assert.rejects(() => grading, /取消/);
  assert.equal(app.settings.length, 1);
});

test('leaving while awaiting permission or actively recording promptly stops the microphone without publishing a partial answer', async t => {
  const app = fixture(t);
  const permission = pending();
  app.sandbox.navigator.mediaDevices.getUserMedia = () => permission.promise;
  app.render(); app.find('record').click();
  app.sandbox.smartLearningStopVoice({ leave: true });
  permission.resolve(app.stream); await tick();
  assert.equal(app.stops, 1);
  app.render(); app.find('record').click(); await tick();
  app.window.dispatchEvent(new app.window.Event('app-auth-changed')); await tick();
  assert.equal(app.stops, 2);
  assert.equal(app.media.size, 0);
  assert.equal(app.settings.length, 0);
  assert.equal(app.calls.length, 0);
});

test('local quota failure preserves the in-memory recording, playback and download without writing audio into settings', async t => {
  const app = fixture(t);
  app.route.quota = true;
  app.render(); await app.upload();
  assert.equal(app.media.size, 0);
  assert.match(app.card.textContent, /下载备份/);
  assert.ok(app.sandbox.smartLearningHasRecording(app.active));
  assert.ok(app.card.querySelector('.sl-voice-download').href);
  app.sandbox.smartLearningStopVoice({ leave: true }); app.render(); await tick();
  assert.ok(app.sandbox.smartLearningHasRecording(app.active));
  assert.equal(JSON.stringify(app.settings).includes('RIFF'), false);
  assert.equal(app.calls.length, 0);
});

test('failed or abandoned TTS playback never produces a listening observation or starts audio after a goal switch', async t => {
  const app = fixture(t, makeActivity({ speech: undefined, audio: { text: 'Listen to this speaker.', role: 'stimulus' } }));
  app.render();
  assert.equal(app.find('record'), null);
  app.route.status = 429;
  app.find('listen').click(); await tick();
  assert.match(app.card.textContent, /稍后重试/);
  assert.equal(app.active.audioHeard, undefined);
  assert.equal(app.players.length, 0);
  app.route.status = 200;
  app.route.wait = pending();
  app.find('listen').click(); await tick();
  app.goal = '新的学习目标';
  app.sandbox.smartLearningStopVoice({ leave: true });
  assert.equal(app.calls[1].signal.aborted, true);
  app.route.wait.resolve(); await tick();
  assert.equal(app.players.length, 0);
  assert.equal(app.settings.length, 0);
  assert.equal(app.urls.size, 0);
});

test('oral listening tasks require completed input audio, while an example alone is never required for a score', async t => {
  for (const role of ['question', 'example']) {
    const app = fixture(t, makeActivity({ audio: { text: 'Can you help me?', role } }));
    app.render(); await app.upload();
    if (role === 'question') {
      await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active), /先听完/);
      assert.equal(app.calls.length, 0);
      app.find('listen').click(); await tick(); app.players.at(-1).end();
    }
    app.route.grade.scores.xfyun.overall = 5;
    app.route.grade.overall = 7;
    const result = await app.sandbox.smartLearningScoreVoice(app.active);
    assert.equal(result.evaluation.verdict, 'uncertain');
    assert.equal(result.assessment.difference, 4);
    assert.equal(app.calls.filter(call => call.url === '/api/speaking/score').length, 1);
  }
});

test('a render of the same activity keeps a live recorder, and a late decode cannot replace another task', async t => {
  const app = fixture(t);
  app.render(); app.find('record').click(); await tick();
  app.active.selfReport = 'sure'; app.render();
  assert.equal(app.asks, 1);
  assert.equal(app.stops, 0);
  assert.equal(app.find('record').textContent, '结束录音');
  app.find('record').click(); await tick();
  assert.equal(app.active.selfReport, 'sure');
  const before = app.settings.length;
  const decode = pending();
  app.sandbox.speakingWav = () => decode.promise;
  await app.upload();
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  app.active = makeActivity({ id: 'second-task' }); app.render();
  decode.resolve(app.wav); await tick();
  assert.equal(app.settings.length, before);
  assert.equal(app.active.voiceRecordingId, undefined);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
});

test('a shared-cache owner change blocks submission even before another tab dispatches its event', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  app.sandbox.localStorage = { getItem: () => 'other-owner' };
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active));
  assert.equal(app.calls.length, 0);
  const event = new app.window.Event('storage');
  event.key = 'ai_en_cache_owner'; event.newValue = 'other-owner'; app.window.dispatchEvent(event);
  assert.equal(app.urls.size, 0);
  assert.equal(app.card.querySelector('.sl-voice'), null);
});

test('failed replacement recording or settings write never silently submits a different answer', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  const original = app.active.voiceRecordingId;
  await app.upload(new Blob(['too short']));
  assert.equal(app.active.voiceRecordingId, original);
  assert.match(app.card.textContent, /无法读取/);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), true);
  app.route.settingsFull = true;
  await app.upload();
  assert.equal(app.active.voiceRecordingId, original);
  assert.match(app.card.textContent, /请先下载录音/);
  assert.ok(app.card.querySelector('.sl-voice-download').href);
  assert.equal(app.sandbox.smartLearningHasRecording(app.active), false);
  await assert.rejects(() => app.sandbox.smartLearningScoreVoice(app.active));
  assert.equal(app.calls.length, 0);
});

test('language reading evaluates pronunciation and fluency separately from original speech, Shanghai tasks use their exam dimension', async t => {
  const app = fixture(t);
  const build = app.sandbox.smartLearningVoiceEvaluation;
  for (const track of ['language', 'exam']) {
    for (const kind of ['sentence', 'paragraph', 'scenario', 'topic', 'retell', 'picture']) {
      const activity = makeActivity({ track, diagnosticDimensions: ['口头表达'], speech: { kind, references: [reference] } });
      const assessment = app.sandbox.smartLearningVoiceAssessment(complete(), activity.speech, 1);
      const result = build(activity, assessment);
      const expected = track === 'exam' ? '口语表达' : ['sentence', 'paragraph'].includes(kind) ? '发音与流利度' : '口头表达';
      assert.equal(result.skill, expected);
      assert.equal(result.abilityEvidence[0].dimension, expected);
      assert.equal(result.abilityEvidence.length, 1);
      assert.equal(result.score, null);
    }
  }
});

test('the reference can be played slowly only after feedback and never earns a listening observation', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  assert.equal(app.find('example'), null);
  const { assessment } = await app.sandbox.smartLearningScoreVoice(app.active);
  app.active.assessment = assessment; app.active.status = 'feedback'; app.render();
  assert.equal(app.calls.length, 1, 'rendering the answer must not trigger TTS');
  app.find('speed').click(); app.find('example').click(); await tick();
  const example = app.players.at(-1);
  assert.equal(example.playbackRate, 0.8);
  assert.equal(app.calls.at(-1).body.text, reference);
  app.find('speed').click();
  assert.equal(example.playbackRate, 1);
  example.end();
  assert.equal(app.active.audioHeard, undefined);
  app.find('example').click(); await tick();
  assert.equal(app.calls.length, 2, 'replay should reuse the local audio');
  app.find('preview').click(); await tick();
  assert.equal(example.paused, true);
  app.sandbox.smartLearningStopVoice({ leave: true });
  assert.equal(app.urls.size, 0);
});

test('retry retains audio for the prior feedback card until the corresponding history item expires', async t => {
  const app = fixture(t);
  app.render(); await app.upload();
  assert.equal(await app.sandbox.smartLearningReleaseFinishedVoice(app.active), false);
  const { assessment } = await app.sandbox.smartLearningScoreVoice(app.active);
  app.active.status = 'feedback'; app.active.assessment = assessment;
  const history = structuredClone(app.active);
  app.sandbox.smartLearningResetVoice(app.active); await tick();
  assert.equal(app.media.size, 1);
  assert.equal(app.active.voiceRecordingId, undefined);
  app.active = makeActivity({ id: 'new-attempt' }); app.render(); await app.upload();
  assert.equal(app.media.size, 2);
  const latest = app.active;
  app.active = structuredClone(history); app.render(); await tick();
  assert.ok(app.card.querySelector('.sl-voice-download').href);
  assert.equal(app.find('record'), null);
  app.active = latest; app.render(); await tick();
  const record = { ...history, id: 'evidence-row', activityId: history.id };
  const snapshot = JSON.stringify(record);
  assert.equal(await app.sandbox.smartLearningReleaseFinishedVoice({ ...record, owner: 'other-owner' }), false);
  assert.equal(app.media.size, 2);
  assert.equal(await app.sandbox.smartLearningReleaseFinishedVoice(record), true);
  assert.equal(app.media.size, 1);
  assert.equal(JSON.stringify(record), snapshot);
  assert.equal(app.sandbox.smartLearningHasRecording(latest), true);
});

test('the task normalizer and evidence ledger only retain verifiable pronunciation observations from a reading diagnostic', t => {
  const { sandbox } = fixture(t);
  for (const file of ['50-smart-learning.js', '53-smart-learning-diagnostics.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/app', file), 'utf8'), sandbox, { filename: file });
  }
  const profile = { goal: '上海高考英语' };
  for (const [track, expected] of [['language', '发音与流利度'], ['exam', '口语表达']]) {
    const raw = makeActivity({ type: 'diagnosis', track, estimatedMinutes: 4, diagnosticDimensions: ['口头表达', '听力理解'],
      speech: { kind: 'paragraph', references: [reference] }, assessment: { valid: true, overall: 10 },
      voiceRecordingId: 'forged-recording', audioHeard: true });
    const normalized = sandbox.smartLearningNormalizeActivity(raw, { profile, goalKey: profile.goal });
    assert.deepEqual(Array.from(normalized.diagnosticDimensions), [expected]);
    assert.equal(normalized.assessment, undefined);
    assert.equal(normalized.voiceRecordingId, undefined);
    assert.equal(normalized.audioHeard, undefined);
    const assessment = sandbox.smartLearningVoiceAssessment(complete(), normalized.speech, 1);
    const result = sandbox.smartLearningVoiceEvaluation(normalized, assessment);
    assert.equal(sandbox.smartLearningFilterAbilityEvidence(normalized, result, profile).abilityEvidence.length, 0);
    normalized.assessment = assessment;
    const filtered = sandbox.smartLearningFilterAbilityEvidence(normalized, result, profile);
    assert.equal(filtered.abilityEvidence.length, 1);
    assert.equal(filtered.abilityEvidence[0].dimension, expected);
    assert.equal(filtered.score, null);
  }
});
