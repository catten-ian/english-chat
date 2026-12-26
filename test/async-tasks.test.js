'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/app/48-async-tasks.js'), 'utf8');

function setup() {
  let account = 'first';
  const store = new Map();
  const window = new EventTarget();
  const sidebar = { innerHTML: '' };
  const context = vm.createContext({
    window, Event, document: { getElementById: id => id === 'asyncTaskSidebar' ? sidebar : null },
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
  assert.match(sidebar.innerHTML, /需处理 1/);
});

test('timeout, cancelled and complete tasks have distinct terminal states', () => {
  const { run } = setup();
  assert.equal(run(`failAsyncTask(registerAsyncTask({}), { name: 'TimeoutError' }).status`), 'timeout');
  assert.equal(run(`failAsyncTask(registerAsyncTask({}), { name: 'AbortError' }).status`), 'cancelled');
  assert.equal(run(`completeAsyncTask(registerAsyncTask({})).progress`), 100);
});
