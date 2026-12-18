'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storage() {
  const values = new Map([['ai_en_token', 'token'], ['ai_en_user', 'test']]);
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] || null,
    get length() { return values.size; }
  };
}

function app(fetch) {
  const localStorage = storage();
  const context = vm.createContext({
    localStorage, sessionStorage: storage(), fetch, location: { protocol: 'http:' },
    navigator: { onLine: true }, console, setTimeout
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  return { context, localStorage };
}

function installSettingAccess(context) {
  const source = fs.readFileSync(path.join(__dirname, '../js/app/07-chat-actions.js'), 'utf8');
  const start = source.indexOf('function getSetting(');
  const end = source.indexOf('\nfunction toggleAnki()', start);
  vm.runInContext(source.slice(start, end), context);
}

test('删除失败保留重试队列，不会发送缺少会话的整份快照', async () => {
  const calls = [];
  const { context, localStorage } = app(async (url, options) => {
    calls.push({ url, body: options.body });
    return { ok: false, status: 503 };
  });
  localStorage.setItem('ai_en_convs', JSON.stringify({ conv_a: { id: 'conv_a', messages: [] } }));
  context.deleteConversation('conv_a');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(localStorage.getItem('ai_en_convs'), '{}');
  assert.deepEqual(JSON.parse(localStorage.getItem('ai_en_conv_deletes')), ['conv_a']);
  assert.deepEqual(calls.map(c => c.url), ['/api/conversations/delete']);
  assert.equal(vm.runInContext('syncStatus.failedKeys.has("conversation_deletions")', context), true);
});

test('服务器返回的会话并集更新缓存，不覆盖请求途中产生的新本地编辑', async () => {
  let respond;
  const { context, localStorage } = app(() => new Promise(resolve => { respond = resolve; }));
  const original = { conv_a: { id: 'conv_a', messages: [] } };
  context.saveAllConversations(original);
  await new Promise(resolve => setTimeout(resolve, 0));
  localStorage.setItem('ai_en_convs', JSON.stringify({ ...original, conv_b: { id: 'conv_b', messages: [] } }));
  respond({ ok: true, json: async () => ({ conversations: { ...original, conv_cloud: { id: 'conv_cloud', messages: [] } } }) });
  await vm.runInContext('_saveInflight.conversations', context);
  assert.equal(!!JSON.parse(localStorage.getItem('ai_en_convs')).conv_b, true);
  assert.equal(!!JSON.parse(localStorage.getItem('ai_en_convs')).conv_cloud, false);
});

test('localStorage 持续满额时新口语历史仍会保留在当前页并上传到服务器', async () => {
  const values = new Map([
    ['ai_en_token', 'token'], ['ai_en_user', 'student'],
    ['ai_en_setting_betaSpeakingVersions', JSON.stringify([{ id: 'old-speaking-run' }])],
    ['ai_en_settings_backup', JSON.stringify({ theme: 'dark' })],
    ['ai_en_backup_history', JSON.stringify([{ id: 'user-recovery-snapshot' }])],
    ['ai_en_backup_latest', JSON.stringify({ id: 'user-latest-snapshot' })]
  ]);
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: () => { const error = new Error('quota exceeded'); error.name = 'QuotaExceededError'; throw error; },
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] || null,
    get length() { return values.size; }
  };
  const requests = [];
  const context = vm.createContext({
    localStorage, sessionStorage: storage(), location: { protocol: 'http:' }, navigator: { onLine: true }, console, setTimeout,
    fetch: async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 200, json: async () => ({}) };
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  installSettingAccess(context);
  const history = [{ id: 'fresh-speaking-run', timestamp: 42, recordings: ['recording-fresh'] }];
  const runs = [{ id: 'fresh-full-exam', timestamp: 43, recordings: ['recording-full'] }];
  const conversations = { conv_fresh: { id: 'conv_fresh', messages: [{ role: 'user', content: 'new history' }] } };
  const vocab = [{ word: 'quota', translation: '配额' }];
  const weak = { 'wp-fresh': { id: 'wp-fresh', category: 'speaking', point: 'fresh point', count: 1 } };
  assert.equal(context.setSetting('betaSpeakingVersions', history), false,
    'the caller can tell that this record could not be persisted locally');
  assert.equal(context.setSetting('fullSpeakingExamRuns', runs), false);
  context.saveAllConversations(conversations);
  await context.saveVocab(vocab);
  context.saveWeak(weak);
  assert.equal(values.get('ai_en_backup_history'), JSON.stringify([{ id: 'user-recovery-snapshot' }]));
  assert.equal(values.get('ai_en_backup_latest'), JSON.stringify({ id: 'user-latest-snapshot' }));
  assert.equal(context.getSetting('betaSpeakingVersions', [])[0].id, 'fresh-speaking-run');
  assert.equal(context.getAllConversations().conv_fresh.messages[0].content, 'new history');
  assert.equal(context.getVocab()[0].word, 'quota');
  assert.equal(context.getWeak()['wp-fresh'].point, 'fresh point');
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  const settingsRequests = requests.filter(request => request.url === '/api/db/settings');
  assert.equal(settingsRequests.length, 2);
  assert.deepEqual(settingsRequests[0].body.betaSpeakingVersions, history);
  assert.equal(settingsRequests[0].body.theme, 'dark');
  assert.deepEqual(settingsRequests[1].body.betaSpeakingVersions, history);
  assert.deepEqual(settingsRequests[1].body.fullSpeakingExamRuns, runs,
    'later queued setting snapshots retain earlier records that could not enter localStorage');
  const conversationRequest = requests.find(request => request.url === '/api/db/conversations');
  assert.deepEqual(conversationRequest.body, conversations);
  assert.equal(requests.find(request => request.url === '/api/db/vocab').body[0].word, 'quota');
  assert.equal(requests.find(request => request.url === '/api/db/vocab').body[0].translation, '配额');
  assert.deepEqual(requests.find(request => request.url === '/api/db/weak').body, weak);
});

test('登录 hydration 在 localStorage 持续满额时不会中断，仍能读取服务端口语历史', async () => {
  const values = new Map([['ai_en_token', 'token'], ['ai_en_user', 'student']]);
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: () => { const error = new Error('quota exceeded'); error.name = 'QuotaExceededError'; throw error; },
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] || null,
    get length() { return values.size; }
  };
  const serverSettings = { betaSpeakingVersions: [{ id: 'server-speaking-run' }], speakingExamRuns: [] };
  const context = vm.createContext({
    localStorage, sessionStorage: storage(), location: { protocol: 'http:' }, navigator: { onLine: true }, console, setTimeout,
    fetch: async (url, options) => {
      if (url.endsWith('/api/db/conversations')) return { ok: true, json: async () => ({}) };
      if (url.endsWith('/api/db/vocab')) return { ok: true, json: async () => [] };
      if (url.endsWith('/api/db/weak')) return { ok: true, json: async () => ({}) };
      if (url.endsWith('/api/db/settings')) return { ok: true, json: async () => serverSettings };
      if (url.endsWith('/api/db/anki_tasks')) return { ok: true, json: async () => [] };
      if (url.endsWith('/api/db/avatar')) return { ok: true, json: async () => '' };
      if (url.endsWith('/api/db/characters') || url.endsWith('/api/db/strategist')) return { ok: true, json: async () => [] };
      throw new Error('unexpected request ' + url);
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  installSettingAccess(context);
  assert.equal(await context.loadUserData(), true);
  assert.equal(context.getSetting('betaSpeakingVersions', [])[0].id, 'server-speaking-run');
});

test('词汇 hydration 失败不会当成空本，也不会用未知版本覆盖服务端',async()=>{
  const context=vm.createContext({localStorage:storage(),sessionStorage:storage(),
    location:{protocol:'http:'},navigator:{onLine:true},console,setTimeout,
    fetch:async url=>({ok:!url.endsWith('/api/db/vocab'),headers:{get:()=>null},
      json:async()=>url.endsWith('/api/db/settings')?{}:url.endsWith('/api/db/conversations')?{}:[]})});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/storage.js'),'utf8'),context);
  installSettingAccess(context);
  assert.equal(await context.loadUserData(),true);
  assert.equal(context.readLocalCache('ai_en_vocab'),null);
  assert.equal(vm.runInContext("syncStatus.failedKeys.has('vocab')", context),true);
  assert.equal(await context.apiSave('vocab',[{word:'new'}]),false);
  assert.equal(vm.runInContext("syncStatus.failedKeys.has('vocab')", context),true);
});
