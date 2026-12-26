'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function makeTutorHarness() {
  const values = new Map();
  const document = {
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const context = vm.createContext({
    document,
    getSetting(key, fallback) { return values.has(key) ? values.get(key) : fallback; },
    setSetting(key, value) { values.set(key, value); },
    actions: {},
    registerAction(name, fn) { context.actions[name] = fn; },
    toastMsg() {},
    CEFR_LEVELS: [{ code: 'A1' }, { code: 'A2' }, { code: 'B1' }, { code: 'B2' }, { code: 'C1' }, { code: 'C2' }],
    currentLevel: 4,
    questionBankEntries: () => [],
    console,
    setTimeout,
    clearTimeout,
    URL, AbortController
  });
  new vm.Script(fs.readFileSync(path.join(ROOT, 'js/smart-learning-vocabulary-data.js'), 'utf8')).runInContext(context);
  for (const file of fs.readdirSync(path.join(ROOT, 'js/app')).filter(file => /^\d+-smart-learning(?:-[a-z-]+)?\.js$/.test(file)).sort()) {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'app', file), 'utf8');
    new vm.Script(source, { filename: file }).runInContext(context);
  }
  return { context, values };
}

module.exports = { makeTutorHarness };
