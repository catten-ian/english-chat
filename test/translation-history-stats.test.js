'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function createStatsHarness(history, initialStats = {}) {
  const helpers = fs.readFileSync(path.join(root, 'js/app/33-translation-stats.js'), 'utf8');
  assert.ok(helpers, 'translation stats helpers should be present');
  const values = { trHistory: history, trQuestionStats: initialStats };
  const raw = new Map([
    ['ai_en_setting_trHistory', JSON.stringify(history)],
    ['ai_en_setting_trQuestionStats', JSON.stringify(initialStats)]
  ]);
  let settingReads = 0;
  const sandbox = {
    TRANSLATION_BANK: {
      gaokao: { items: [{ zh: '随着中国经济的发展，人们的生活水平有了显著提高。' }, { zh: '随着中国经济的发展，人们的生活水平有了显著提高！' }] },
      '2024届上海二模': { items: [{ zh: '开车时用手机，会有生命危险。' }, { zh: '短视频越来越受欢迎的原因是什么？' }] },
      cet4: { items: [{ zh: '随着中国经济的发展，人们的生活水平有了显著提高！' }] }
    },
    getSetting: (key, fallback) => { settingReads++; return values[key] ?? fallback; },
    setSetting: (key, value) => {
      values[key] = value;
      raw.set('ai_en_setting_' + key, JSON.stringify(value));
    },
    localStorage: { getItem: key => raw.get(key) ?? null },
    Date, Number, String, Map, Math, JSON
  };
  vm.createContext(sandbox);
  vm.runInContext(helpers + '\nglobalThis.reconcile = trReconcileStatsFromHistory; globalThis.getStat = trGetStat; globalThis.unique = trUniqueTranslationEntries; globalThis.categoryEntries = trTranslationCategoryEntries; globalThis.categoryLabel = trTranslationCategoryLabel;', sandbox);
  return { reconcile: sandbox.reconcile, getStat: sandbox.getStat, unique: sandbox.unique, categoryEntries: sandbox.categoryEntries, categoryLabel: sandbox.categoryLabel, values, getSettingReads: () => settingReads };
}

test('legacy translation history restores answered state and scores by normalized prompt', () => {
  const { reconcile, values } = createStatsHarness([
    { action: 'submit', question: '随着中国经济的发展，人们的生活水平有了显著提高', userAnswer: 'Answer one', score: '9/10', feedback: 'Good', t: 100 },
    { action: 'show_answer', question: '随着中国经济的发展，人们的生活水平有了显著提高。', userAnswer: '(查看参考答案)', score: 'N/A', t: 200 }
  ]);

  const stats = reconcile();
  assert.equal(stats['gaokao:0'].answered, 1);
  assert.equal(stats['gaokao:0'].bestScore, 9);
  assert.equal(stats['gaokao:0'].lastAnswer, 'Answer one');
  assert.equal(stats['cet4:0'].answered, 1);
  assert.equal(values.trQuestionStats['gaokao:0'].lastScore, 9);
});

test('history reconciliation preserves existing counts and is idempotent', () => {
  const { reconcile, values } = createStatsHarness([
    { action: 'submit', question: '随着中国经济的发展，人们的生活水平有了显著提高。', userAnswer: 'Answer', score: '7/10', t: 100 }
  ], { 'gaokao:0': { answered: 4, bestScore: 8, lastScore: 6, lastTime: 50 } });

  const first = reconcile();
  assert.equal(first['gaokao:0'].answered, 4);
  assert.equal(first['gaokao:0'].bestScore, 8);
  assert.equal(first['gaokao:0'].lastScore, 7);
  const snapshot = JSON.stringify(values.trQuestionStats);
  reconcile();
  assert.equal(JSON.stringify(values.trQuestionStats), snapshot);
});

test('history from the old mock-exam category is recovered after category rename', () => {
  const prompt = '短视频越来越受欢迎的原因是什么？';
  const { reconcile } = createStatsHarness([
    { action: 'submit', catKey: '上海高考 2024', catIdx: 1, question: prompt, userAnswer: 'Answer', score: '8/10', t: 100 }
  ]);
  const stats = reconcile();
  assert.equal(stats['2024届上海二模:1'].answered, 1);
  assert.equal(stats['2024届上海二模:1'].bestScore, 8);
});

test('standalone score summaries migrate by saved prompt after category rename', () => {
  const prompt = '短视频越来越受欢迎的原因是什么？';
  const { reconcile } = createStatsHarness([], {
    '上海高考 2024:1': { answered: 3, bestScore: 9, lastScore: 8, lastTime: 100, lastZh: prompt, lastAnswer: 'Saved answer' }
  });
  const stats = reconcile();
  assert.equal(stats['2024届上海二模:1'].answered, 3);
  assert.equal(stats['2024届上海二模:1'].bestScore, 9);
  assert.equal(stats['2024届上海二模:1'].lastAnswer, 'Saved answer');
});

test('repeated question lookups reuse the reconciled history snapshot', () => {
  const { getStat, getSettingReads } = createStatsHarness([
    { action: 'submit', question: '随着中国经济的发展，人们的生活水平有了显著提高。', userAnswer: 'Answer', score: '7/10', t: 100 }
  ]);
  getStat('gaokao', 0);
  const readsAfterFirstLookup = getSettingReads();
  getStat('gaokao', 0);
  getStat('cet4', 0);
  assert.equal(getSettingReads(), readsAfterFirstLookup);
});

test('duplicate prompts are listed once and share their strongest history', () => {
  const { getStat, unique, values } = createStatsHarness([], {
    'gaokao:0': { answered: 1, bestScore: 6, lastScore: 6, lastTime: 100 },
    'gaokao:1': { answered: 2, bestScore: 9, lastScore: 8, lastTime: 200 }
  });
  values.trQuestionStats = values.trQuestionStats;
  const entries = unique([
    { catKey: 'gaokao', catIdx: 0, item: { zh: '同一句。' } },
    { catKey: 'gaokao', catIdx: 1, item: { zh: '同一句' } }
  ]);
  assert.equal(entries.length, 1);
  assert.equal(getStat('gaokao', 0).bestScore, 9);
  assert.equal(getStat('gaokao', 0).answered, 2);
});

test('only-new selection filters the de-duplicated pool', () => {
  const { unique } = createStatsHarness([]);
  const entries = unique([
    { catKey: 'gaokao', catIdx: 0, item: { zh: '重复题。' } },
    { catKey: 'gaokao', catIdx: 1, item: { zh: '重复题' } },
    { catKey: 'gaokao', catIdx: 2, item: { zh: '新题。' } }
  ]);
  assert.deepEqual(entries.map(x => x.catIdx), [0, 2]);
  const answered = new Set(['gaokao:0']);
  assert.deepEqual(entries.filter(x => !answered.has(`${x.catKey}:${x.catIdx}`)).map(x => x.catIdx), [2]);
});

test('mock exam categories identify the session and include 2025/2026 first mocks', () => {
  const source = fs.readFileSync(path.join(root, 'js/shgaoka_bank.js'), 'utf8');
  const bankContext = { window: {} };
  vm.createContext(bankContext);
  vm.runInContext(source, bankContext);
  const settings = {};
  const sandbox = {
    TRANSLATION_BANK: bankContext.window.SH_GAOKAO_BANK,
    getSetting: (key, fallback) => settings[key] ?? fallback,
    setSetting: (key, value) => { settings[key] = value; },
    Date, Number, String, Map, Math, JSON
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app/33-translation-stats.js'), 'utf8') +
    '\nglobalThis.entries = trTranslationCategoryEntries; globalThis.label = trTranslationCategoryLabel;', sandbox);
  const bank = bankContext.window.SH_GAOKAO_BANK;
  assert.equal(bank['2024届上海二模'].items.length, 60);
  assert.equal(bank['2024届上海一模'].items.length, 48);
  assert.equal(bank['2025届上海一模'].items.length, 48);
  assert.equal(bank['2026届上海一模'].items.length, 64);
  assert.equal(sandbox.entries('2025届上海一模').length, 48);
  assert.equal(sandbox.label('2025届上海一模'), '2025届上海一模');
  assert.ok(Object.values(bank).every(category => !/上海高考\s+20\d{2}/.test(category.label)));
  assert.ok(bank['2025届上海一模'].items.every(item => item.source && item.words.length && item.ref));
  assert.equal(bank['2026届上海一模'].items.find(item => item.source.includes('金山区')).source, '2026届上海市金山区一模');
});

test('new mock-exam category names still select Shanghai exam translation rules', () => {
  const source = fs.readFileSync(path.join(root, 'js/app/13-banks.js'), 'utf8');
  const start = source.indexOf('const TRANSLATION_RULES =');
  const end = source.indexOf('/* 构造翻译评分 prompt', start);
  assert.ok(start >= 0 && end > start);
  const resolver = new Function('getSetting', 'document', 'currentTranslation', 'TRANSLATION_BANK', `${source.slice(start, end)}\nreturn getTranslationRuleVersion;`);
  const getRule = resolver(() => null, { getElementById: () => ({ value: '2025届上海一模' }) }, null, {});
  assert.equal(getRule(), 'gaokao');
  const getRuleFromCurrentQuestion = resolver(() => null, { getElementById: () => ({ value: '' }) }, { _catKey: '2024届上海模考类型待核' }, {});
  assert.equal(getRuleFromCurrentQuestion(), 'gaokao');
  const getRuleFromActualGaokaoLabel = resolver(() => null, { getElementById: () => ({ value: 'shanghai_2020_spring' }) }, null,
    { shanghai_2020_spring: { label: '上海春季高考 2020' } });
  assert.equal(getRuleFromActualGaokaoLabel(), 'gaokao');
});
