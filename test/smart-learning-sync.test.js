'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function cacheHarness() {
  const data = new Map([['ai_en_token', 'test'], ['ai_en_user', 'first'], ['ai_en_cache_owner', 'first']]);
  const calls = [], warnings = [], timers = [];
  const state = { full: true, quota: Infinity, remote: {}, fail: false };
  const localStorage = {
    getItem: k => data.get(k) ?? null,
    removeItem: k => data.delete(k),
    key: i => [...data.keys()][i] ?? null,
    get length() { return data.size; },
    setItem(k, v) {
      const updated = new Map(data).set(k, String(v));
      const usage = [...updated].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
      if ((state.full && !['ai_en_cache_owner', 'ai_en_token', 'ai_en_user'].includes(k)) || usage > state.quota) {
        throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
      }
      data.set(k, String(v));
    }
  };
  const app = vm.createContext({
    localStorage, sessionStorage: localStorage, navigator: { onLine: true }, location: { protocol: 'http:' },
    console: { warn() {} }, setTimeout: cb => timers.push(cb), toastMsg: message => warnings.push(message),
    fetch: async (url, options) => {
      const key = url.split('/').pop();
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        calls.push({ key, body });
        if (!state.fail) state.remote[key] = body;
        return { ok: !state.fail, status: state.fail ? 503 : 200, json: async () => ({}) };
      }
      return { ok: true, json: async () => state.remote[key] ?? null };
    }
  });
  const file = name => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');
  vm.runInContext(file('storage.js'), app);
  vm.runInContext(file('app/07-chat-actions.js').split('function toggleAnki')[0], app);
  return { app, calls, warnings, data, state };
}

test('本地配额已满仍可读取账号设置、保留最新草稿、同步其他历史并重试失败请求', async () => {
  const { app, calls, warnings, data, state } = cacheHarness();
  data.set('ai_en_setting_smartLearningProfile', '{"goal":"过时目标"}');
  data.set('ai_en_settings_backup', '{"theme":"过时设置"}');
  state.remote.settings = { theme: 'dark', smartLearningProfile: { goal: '当前目标' }, trHistory: [{ id: 1 }] };
  state.remote.vocab = [{ word: 'sound' }];
  assert.equal(await app.loadUserData(), true);
  assert.equal(warnings.length, 1);
  assert.equal(app.getSetting('smartLearningProfile').goal, '当前目标');
  assert.equal(app.getVocab()[0].word, 'sound');
  app.setSetting('smartLearningActiveActivity', { draft: '初稿' });
  app.setSetting('smartLearningActiveActivity', { draft: '最后的草稿' });
  app.setSetting('trHistory', [{ id: 2 }, { id: 1 }]);
  state.fail = true;
  assert.equal(await app.flushSettingSync(), false);
  const payload = calls.at(-1).body;
  assert.equal(payload.theme, 'dark');
  assert.equal(payload.smartLearningActiveActivity.draft, '最后的草稿');
  assert.deepEqual(payload.trHistory, [{ id: 2 }, { id: 1 }]);
  state.fail = false;
  await app.flushLocalToServer();
  assert.deepEqual(state.remote.settings, payload);
  state.full = false;
  app.setSetting('smartLearningActiveActivity', { draft: '恢复正常' });
  assert.equal(await app.flushSettingSync(), true);
  assert.equal(app.getSetting('smartLearningActiveActivity').draft, '恢复正常');
  assert.equal(JSON.parse(data.get('ai_en_settings_backup')).smartLearningActiveActivity.draft, '恢复正常');
  assert.equal(state.remote.settings.smartLearningProfile.goal, '当前目标');
});

test('更换账号或另一个标签接管本地缓存，不得沿用上一个账号的溢出缓存或待同步内容', async () => {
  const { app, calls, data } = cacheHarness();
  app.setSetting('smartLearningProfile', { goal: '第一个目标' });
  data.set('ai_en_cache_owner', 'second');
  assert.equal(app.getSetting('smartLearningProfile', null), null);
  await app.flushSettingSync();
  assert.equal(calls.length, 0);
  app.setAuth('next', 'second', false);
  assert.equal(app.getSetting('smartLearningProfile', null), null);
  app.setSetting('smartLearningProfile', { goal: '第二个目标' });
  await app.flushSettingSync();
  assert.deepEqual(calls.map(item => item.body), [{ smartLearningProfile: { goal: '第二个目标' } }]);
});

test('配额不足时挪出最旧备份的空间，最新草稿可以在刷新后读到', () => {
  const { app, data, state, warnings } = cacheHarness();
  const oldest = { time: '2026-12-01', content: 'o'.repeat(400) };
  const recent = { time: '2026-12-02', content: 'r'.repeat(400) };
  data.set('ai_en_backup_history', JSON.stringify([oldest, recent]));
  data.set('ai_en_backup_latest', JSON.stringify({ time: '2026-12-03' }));
  data.set('ai_en_draft_writing', '{"text":"初稿"}');
  data.set('unrelated', 'unrelated website data');
  state.full = false;
  state.quota = [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0);

  const newest = JSON.stringify({ text: '新'.repeat(250) });
  assert.equal(app.writeLocalCache('ai_en_draft_writing', newest), true);
  assert.equal(data.get('ai_en_draft_writing'), newest);
  assert.deepEqual(JSON.parse(data.get('ai_en_backup_history')), [recent]);
  assert.equal(JSON.parse(data.get('ai_en_backup_latest')).time, '2026-12-03');
  assert.equal(data.get('unrelated'), 'unrelated website data');
  assert.equal(warnings.length, 0);

  const oversized = JSON.stringify({ text: '新'.repeat(state.quota + 1) });
  assert.equal(app.writeLocalCache('ai_en_draft_writing', oversized), false);
  assert.equal(app.readLocalCache('ai_en_draft_writing'), oversized);
  assert.equal(data.get('ai_en_draft_writing'), newest);
  assert.deepEqual(JSON.parse(data.get('ai_en_backup_history')), [recent]);
  assert.match(warnings.at(-1), /草稿/);
});

test('加大最新备份时优先淘汰旧快照，历史列表不重复存最新备份', () => {
  const { app, data, state } = cacheHarness();
  const source = fs.readFileSync(path.join(__dirname, '../js/app/11-ui-panels.js'), 'utf8');
  vm.runInContext(source.slice(source.indexOf('const BACKUP_RETENTION_MS'), source.indexOf('function backupNow(')), app);
  const older = { time: '2026-12-01', content: 'o'.repeat(400) };
  const previous = { time: '2026-12-02', content: 'r'.repeat(130) };
  data.set('ai_en_backup_history', JSON.stringify([older, previous]));
  data.set('ai_en_backup_latest', JSON.stringify(previous));
  data.set('ai_en_convs', JSON.stringify({ conv: { id: 'conv', text: 'new'.repeat(90) } }));
  state.full = false;
  state.quota = [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0);

  assert.equal(app.localStorageBackup(), true);
  const latest = JSON.parse(data.get('ai_en_backup_latest'));
  assert.equal(latest.conversations.conv.text, 'new'.repeat(90));
  assert.deepEqual(JSON.parse(data.get('ai_en_backup_history')), [previous]);
  assert.equal(app.latestLocalBackup().time, latest.time);
});
