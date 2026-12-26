'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/app/48-async-tasks.js'), 'utf8');

function setup(beta = false) {
  let account = 'first';
  const store = new Map();
  const window = new EventTarget();
  const sidebar = Object.assign(new EventTarget(), { innerHTML: '', dataset: { betaWorkspace: String(beta) } });
  const context = vm.createContext({
    window, Event, CustomEvent, document: { getElementById: id => id === 'asyncTaskSidebar' ? sidebar : null },
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
    currentUser: () => account, getAnkiTasks: () => [{ id: 'anki-first', label: 'First Anki task', status: 'pending' }],
    esc: String, setTimeout() {}
  });
  vm.runInContext(source, context);
  return {
    run: code => vm.runInContext(code, context), store, sidebar,
    switchUser: user => { account = user; window.dispatchEvent(new Event('app-auth-changed')); }
  };
}

test('background progress follows the submitting account even if it completes after switching', () => {
  const { run, store, sidebar, switchUser } = setup();
  store.set('ai_en_cache_owner', 'first');
  run(`const firstTask = registerAsyncTask({ label: 'First task', stage: '准备录音' });
       updateAsyncTask(firstTask, { progress: 25, indeterminate: true, stage: '等待评测引擎' });`);
  assert.match(sidebar.innerHTML, /is-indeterminate/);
  assert.match(sidebar.innerHTML, /First task · 等待评测引擎/);
  assert.match(sidebar.innerHTML, /First Anki task/);
  switchUser('second');
  assert.doesNotMatch(sidebar.innerHTML, /First task|First Anki task/);
  run(`finishSpeakingScoreTask(firstTask, { mode: 'dual', scores: { chivox: { overall: 9.5 } } });`);
  assert.doesNotMatch(sidebar.innerHTML, /部分完成/);
  switchUser('first');
  assert.match(sidebar.innerHTML, /部分完成/);
  assert.match(sidebar.innerHTML, /失败 1/);
});

test('timeout, cancelled and complete tasks have distinct terminal states', () => {
  const { run } = setup();
  assert.equal(run(`failAsyncTask(registerAsyncTask({}), { name: 'TimeoutError' }).status`), 'timeout');
  assert.equal(run(`failAsyncTask(registerAsyncTask({}), { name: 'AbortError' }).status`), 'cancelled');
  assert.equal(run(`completeAsyncTask(registerAsyncTask({})).progress`), 100);
});

test('the Beta task outlet receives the current account snapshot without replacing its controls', () => {
  const { run, store, sidebar, switchUser } = setup(true);
  const snapshots = [];
  sidebar.innerHTML = '<details open><summary>完成记录</summary></details>';
  sidebar.addEventListener('beta-workspace-tasks', event => snapshots.push(event.detail));
  store.set('ai_en_cache_owner', 'first');
  run(`const now = Date.now(); asyncTaskWrite([
    { id: 'one', label: 'Finished', status: 'done', createdAt: now + 1, updatedAt: now + 2 },
    { id: 'two', label: 'In progress', status: 'running', updatedAt: now },
    { id: 'three', label: 'Older failure', status: 'failed', createdAt: now - 5, updatedAt: now + 3 }
  ]); renderAsyncTaskSidebar();`);
  assert.deepEqual(Array.from(snapshots[0].rows, row => row.id), ['one', 'two', 'three', 'anki:anki-first']);
  assert.deepEqual({ ...snapshots[0].counts }, { active: 2, failed: 1, done: 1, total: 4 });
  assert.match(sidebar.innerHTML, /<details open>/);
  switchUser('second');
  assert.equal(snapshots[1].rows.length, 0);
});
