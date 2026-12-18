'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '../js/app/39-question-banks.js'), 'utf8');
const makeItem = (id, category = '2026 一模') => ({ id, title: id, category });
const oldItem = makeItem('old-item');
const newItem = makeItem('new-item');
const aiItem = makeItem('ai-item', '上海高考六选四 · AI 生成');

function setup(initialSettings, history) {
  const settings = new Map(Object.entries(initialSettings));
  const selects = { innerHTML: '' };
  const next = { textContent: '换一题' };
  const root = {
    innerHTML: '',
    sixFourExercise: newItem,
    sixFourAttempt: {},
    querySelector(selector) {
      if (selector.includes('qg-bank-controls')) return selects;
      if (selector.includes('question-game-new')) return next;
    }
  };
  const switched = [];
  const context = createContext({
    window: { SHANGHAI_PRACTICE_BANK: { 'six-four': [oldItem, newItem] } },
    document: { getElementById: () => root },
    getSetting: (key, fallback) => settings.get(key) ?? fallback,
    setSetting: (key, value) => settings.set(key, value),
    gamePracticeHistory: () => history,
    gamePracticeHistoryMarkup: () => '',
    esc: String,
    registerAction() {},
    renderTrBankPanel() {},
    resetAnalysisForMode() {},
    stopListeningPlayer() {},
    switchGameTab(game) { switched.push([game, settings.get('questionGameSixFour')]); }
  });
  runInContext(source, context);
  return { context, root, selects, switched, next };
}

test('range settings filter the picker in place, preserving current work and explicit selection', () => {
  const { context, root, selects, switched } = setup({}, [{ type: 'six-four', exerciseId: oldItem.id }]);
  const attempt = root.sixFourAttempt;
  context.sixFourSettingsChanged({ dataset: { qgSetting: 'mode' }, value: 'old' });
  assert.equal(root.sixFourExercise, newItem);
  assert.equal(root.sixFourAttempt, attempt);
  assert.match(selects.innerHTML, /<option value="" selected>选择一题<\/option>/);
  assert.match(selects.innerHTML, /<option value="old-item">/);
  assert.doesNotMatch(selects.innerHTML, /<option value="new-item">/);
  const manual = { dataset: { qgBankType: 'six-four' }, value: 'new-item' };
  context.changeQuestionGameBank(manual, false);
  assert.equal(switched.length, 0);
  manual.value = 'old-item';
  context.changeQuestionGameBank(manual, false);
  assert.deepEqual(switched, [['six-four', oldItem]]);
});

test('empty scope has no selectable options, and the AI source exposes saved AI questions', async () => {
  const { context, root, selects, next } = setup({
    qgSixQuestionMode: 'old',
    'questionBank:six-four': [aiItem]
  }, []);
  await context.renderQuestionGame('six-four');
  assert.equal(root.sixFourExercise, null);
  assert.match(root.innerHTML, /当前范围暂无可选题目/);
  context.sixFourSettingsChanged({ dataset: { qgSetting: 'source' }, value: 'ai' });
  assert.equal(next.textContent, 'AI 出题');
  assert.match(selects.innerHTML, /aria-label="选择题目"[^>]+disabled/);
  context.sixFourSettingsChanged({ dataset: { qgSetting: 'mode' }, value: 'new' });
  assert.match(selects.innerHTML, /<option value="ai-item">/);
  assert.doesNotMatch(selects.innerHTML, /<option value="new-item">/);
});
