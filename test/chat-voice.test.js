'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const appSource = name => fs.readFileSync(path.join(__dirname, '../js/app', name), 'utf8');

function voiceFixture(initial = {}) {
  const actions = {};
  const settings = new Map(Object.entries(initial));
  const elements = new Map();
  const notices = [];
  const stops = [];
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, { classList: { toggle() {} }, setAttribute() {}, textContent: '' });
      }
      return elements.get(id);
    }
  };
  const context = vm.createContext({
    document, autoReadAloud: settings.get('autoRead') ?? false, isSending: false,
    registerAction: (name, handler) => { actions[name] = handler; },
    localStorage: {
      getItem: key => JSON.stringify(settings.get(key.slice(14)) ?? null),
      setItem: (key, value) => { settings.set(key.slice(14), JSON.parse(value)); }
    },
    stopChatSpeech: automaticOnly => stops.push(automaticOnly), scrollToBottom() {},
    toastMsg: message => notices.push(message), window: { addEventListener() {} }
  });
  vm.runInContext(appSource('07-chat-actions.js').split('/* ---------- Edit / Delete Message ---------- */')[0], context);
  vm.runInContext(appSource('47-chat-voice.js'), context);
  return { actions, document, notices, settings, stops };
}

test('voice mode enables TTS and shows a notice only when it changes the TTS setting', () => {
  const { actions, document, notices, settings, stops } = voiceFixture();
  actions['toggle-chat-voice']();
  assert.equal(document.getElementById('chatVoiceTts').checked, true);
  assert.equal(notices.length, 1);
  actions['toggle-chat-voice']();
  actions['toggle-chat-voice']();
  assert.equal(notices.length, 1);
  actions['chat-voice-tts'].call({ checked: false }, { type: 'change' });
  assert.equal(settings.get('autoRead'), false);
  assert.equal(document.getElementById('chatVoiceTts').checked, false);
  assert.equal(stops.at(-1), true);
});

test('voice mode respects disabled auto-enable and stores reply visibility separately from TTS', () => {
  const { actions, document, notices, settings } = voiceFixture({ chatVoiceAutoEnableTts: false });
  actions['toggle-chat-voice']();
  assert.equal(document.getElementById('chatVoiceTts').checked, false);
  assert.equal(notices.length, 0);
  actions['chat-voice-text'].call({ checked: false }, { type: 'change' });
  assert.equal(settings.get('chatVoiceShowText'), false);
  assert.equal(document.getElementById('chatVoiceText').checked, false);
  assert.equal(document.getElementById('chatVoiceTts').checked, false);
});

test('a TTS response arriving after cancellation cannot start audio', async () => {
  let resolveResponse;
  const classes = new Set();
  const button = {
    isConnected: true, getAttribute: () => 'A reply',
    classList: { add: value => classes.add(value), remove: (...values) => values.forEach(value => classes.delete(value)) }
  };
  const context = vm.createContext({
    AbortController, BACKEND_URL: '', ELEVEN_VOICE_ID: 'test', ELEVEN_MODEL: 'test', autoReadAloud: true,
    authHeaders: () => ({}), fetch: () => new Promise(resolve => { resolveResponse = resolve; }),
    AudioManager: { speakBlob: () => assert.fail('Canceled speech played') }
  });
  vm.runInContext(appSource('08-selection.js').split('/* ---------- Translation ---------- */')[0], context);
  const pending = context.speakText(button, { automatic: true });
  assert.ok(classes.has('loading'));
  context.stopChatSpeech(true);
  resolveResponse({ ok: true, blob: async () => new Blob() });
  await pending;
  assert.equal(classes.size, 0);
  assert.equal(button.textContent, '🔊 朗读');
});
