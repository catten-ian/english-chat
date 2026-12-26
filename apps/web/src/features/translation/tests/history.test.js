'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeTranslationPrompt, translationCategoryLabel, translationStatKey, uniqueTranslationEntries } =
  require('../services/history.mjs')

test('translation history helpers normalize prompts, labels, and stat keys consistently', () => {
  assert.equal(normalizeTranslationPrompt('  Ａ good,  idea! '), 'Agoodidea')
  assert.equal(translationCategoryLabel('category', { label: '高考（20题）' }), '高考')
  assert.equal(translationStatKey('category', 4), 'category:4')
})

test('translation entry de-duplication keeps the first non-empty prompt and unkeyed rows', () => {
  const rows = [{ item: { zh: '你好，世界！' }, id: 1 }, { item: { zh: ' 你好 世界 ' }, id: 2 }, { item: {}, id: 3 }]
  assert.deepEqual(uniqueTranslationEntries(rows).map(row => row.id), [1, 3])
})
