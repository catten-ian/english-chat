'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { APP_DIR, startServer } = require('./helpers');

function listeningApp(extra = {}) {
  const sandbox = vm.createContext({ registerAction() {}, renderTrBankPanel() {}, ...extra });
  const testRoot = process.env.LISTENING_TEST_ROOT || APP_DIR;
  for (const file of ['js/listening-bank.js', 'js/app/39-question-banks.js', 'js/app/45-listening-player.js']) {
    vm.runInContext(fs.readFileSync(path.join(testRoot, file), 'utf8'), sandbox, { filename: file });
  }
  return sandbox;
}

test('2023 Shanghai autumn listening uses keyed original options, transcripts and recording', () => {
  const app = listeningApp();
  const paper = vm.runInContext('SHANGHAI_LISTENING_BANK[0]', app);
  assert.equal(paper.questions.length, 20);
  assert.equal(paper.audioSegments.length, 13);
  assert.equal(paper.questions.map(q => 'ABCD'[q.answer]).join(''), 'BDCAACABDAADBBACBCDC');
  assert.equal(paper.questions.reduce((sum, q) => sum + q.points, 0), 25);
  assert.ok(fs.statSync(path.join(process.env.LISTENING_TEST_ROOT || APP_DIR, paper.audioFile)).size > 0);
});

test('listening transcript is revealed only after a valid submission and is saved with the attempt', () => {
  const fixture = { title: 'Listening', audioSegments: [{ transcript: 'M: A < B.\nW: Yes.' }], questions: [{ answer: 0, options: ['Yes', 'No'] }] };
  const markup = [];
  const attempts = [];
  const feedback = { insertAdjacentHTML: (_, html) => markup.push(html) };
  let answered = false;
  const root = {
    querySelector(selector) {
      if (selector === '#qgFeedback') return feedback;
      return answered && selector.endsWith(':checked') ? { value: '0' } : null;
    }
  };
  const app = listeningApp({
    root, fixture, esc: text => text.replace(/</g, '&lt;'), toastMsg() {},
    gamePracticeAnswer: (options, index) => options[index],
    saveGamePracticeAttempt: (_session, snapshot) => { attempts.push(snapshot); return snapshot; }
  });
  vm.runInContext('listeningSession = { root, exercise: fixture, flagged: new Set([0]) }', app);
  app.submitListening();
  assert.equal(markup.length, 0);
  assert.equal(attempts.length, 0);
  answered = true;
  app.submitListening();
  assert.equal(attempts[0].passage, 'M: A < B.\nW: Yes.');
  assert.equal(attempts[0].rows[0].flagged, true);
  assert.match(markup[0], /<details[^>]*><summary>查看听力原文/);
  assert.match(markup[0], /M: A &lt; B\.\nW: Yes\./);
  assert.match(feedback.textContent, /得分 1\/1/);
});

test('listening amplification applies real gain and clamps to the available playback range', () => {
  const connections = [];
  const gain = { gain: { value: 1, setTargetAtTime(value) { this.value = value; } }, connect: node => connections.push(node) };
  const compressor = Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(key => [key, { value: 0 }]));
  compressor.connect = node => connections.push(node);
  const destination = {};
  class AudioContext {
    state = 'running';
    destination = destination;
    createGain() { return gain; }
    createDynamicsCompressor() { return compressor; }
    createMediaElementSource() { return { connect: node => connections.push(node) }; }
  }
  const app = listeningApp({ window: { AudioContext } });
  const session = { volume: 180, audio: { volume: 1 } };
  app.enableListeningGain(session);
  assert.deepEqual(connections, [compressor, destination, gain]);
  assert.equal(gain.gain.value, 1.8);
  assert.equal(app.setListeningVolume(session, 450), 300);
  assert.equal(gain.gain.value, 3);
  assert.equal(session.audio.volume, 1);
  assert.equal(app.setListeningVolume(session, 0), 0);
  assert.equal(gain.gain.value, 0);
  const nativeApp = listeningApp({ window: {} });
  const nativeSession = { audio: { volume: 0.8 } };
  assert.equal(nativeApp.setListeningVolume(nativeSession, 180), 100);
  assert.equal(nativeSession.audio.volume, 1);
});

test('ElevenLabs receives the transcript rather than questions, choices or keys', async () => {
  const transcripts = Array.from({ length: 13 }, (_, index) =>
    index === 10 ? 'A local gardener explains how volunteers restored the old river path by planting native species and recording wildlife.' :
    index === 11 ? 'A museum guide describes how the collection travelled between three cities before its permanent exhibition opened.' :
    index === 12 ? 'M: The afternoon train leaves at five, but the meeting may run late.\nW: We can take the later service and still reach the hotel before dinner.' :
      'W: We cannot move the delivery to Friday.\nM: The hall is already booked then. What about Monday morning?');
  const options = ['Choice alpha.', 'Choice beta.', 'Choice gamma.', 'Choice delta.'];
  const set = {
    format: 'shanghai-gaokao-listening-v2',
    audioSegments: transcripts.map((transcript, index) => ({ section: index < 10 ? 'A' : 'B', transcript })),
    questions: Array.from({ length: 20 }, (_, i) => ({ section: i < 10 ? 'A' : 'B', question: 'Practice question ' + i, options, answer: 1 }))
  };
  const requests = [];
  const app = listeningApp({
    AbortSignal, ELEVEN_VOICE_ID: 'fixture-voice', ELEVEN_MODEL: 'eleven_v3', BACKEND_URL: '/english-beta',
    authHeaders: () => ({}),
    fetch: async (url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response('audio-data', { headers: { 'Content-Type': 'audio/mpeg' } });
    }
  });
  assert.equal(app.isValidListeningExercise(set), true);
  assert.equal(app.isValidListeningExercise({ script: 'A. Choice alpha.', questions: set.questions.slice(0, 5) }), false);
  assert.equal(app.isValidListeningExercise({ ...set, audioSegments: transcripts.map((transcript, index) => ({ section: index < 10 ? 'A' : 'B', transcript: transcript + (index === 0 ? '\nA. Choice alpha.' : '') })) }), false);
  assert.equal(app.isValidListeningExercise({ ...set, audioSegments: transcripts.map((transcript, index) => ({ section: index < 10 ? 'A' : 'B', transcript: transcript + (index === 0 ? '\nPractice question 0' : '') })) }), false);
  const session = { exercise: set, controller: new AbortController() };
  await app.getListeningAudio(session);
  await app.getListeningAudio(session);
  assert.equal(requests.length, 1, 'Replay should reuse generated audio');
  assert.equal(requests[0].text.includes('Practice question'), false);
  assert.equal(options.some(option => requests[0].text.includes(option)), false);
  assert.equal(requests[0].text, app.listeningSpeechText(set));
});

test('original listening supports partial HTTP reads for playback seeking', async t => {
  const server = await startServer();
  t.after(async () => { await server.stop(); server.cleanup(); });
  const url = 'http://127.0.0.1:' + server.port + '/img/listening/shanghai-2023-autumn.mp3';
  const full = await fetch(url);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  const bytes = Number(full.headers.get('content-length'));
  assert.ok(bytes > 100);
  await full.body.cancel();
  const metadata = await fetch(url, { method: 'HEAD' });
  assert.equal(metadata.status, 200);
  assert.equal(metadata.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Number(metadata.headers.get('content-length')), bytes);
  assert.equal((await metadata.arrayBuffer()).byteLength, 0);
  for (const [range, expected] of [
    ['bytes=100-199', 'bytes 100-199/' + bytes],
    ['bytes=-100', 'bytes ' + (bytes - 100) + '-' + (bytes - 1) + '/' + bytes]
  ]) {
    const response = await fetch(url, { headers: { Range: range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), expected);
    assert.equal((await response.arrayBuffer()).byteLength, 100);
  }
  const invalid = await fetch(url, { headers: { Range: 'bytes=' + bytes + '-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + bytes);
});
