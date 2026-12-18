const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('Shanghai Gaokao translation records are grouped into five-year collections', () => {
  const context = { window: {}, TRANSLATION_BANK: {}, WRITING_TOPICS: [] };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/shanghai_exam_bank.js'), 'utf8'), context);

  const records = context.window.SHANGHAI_EXAM_BANK.records;
  const bank = context.TRANSLATION_BANK;
  assert.deepEqual(Object.keys(bank), [
    'shanghai_gaokao_2025_2029',
    'shanghai_gaokao_2020_2024',
    'shanghai_gaokao_2015_2019'
  ]);

  const expectedCounts = {
    shanghai_gaokao_2015_2019: 21,
    shanghai_gaokao_2020_2024: 24,
    shanghai_gaokao_2025_2029: 4
  };
  for (const [key, count] of Object.entries(expectedCounts)) {
    assert.equal(bank[key].items.length, count);
    assert.match(bank[key].label, /上海高考 \d{4}-\d{4}（\d+题）/);
  }

  for (const record of records) {
    const startYear = Math.floor(record.year / 5) * 5;
    const key = `shanghai_gaokao_${startYear}_${startYear + 4}`;
    const expectedItems = record.translation.map(item => ({
      zh: item.zh,
      ref: item.ref,
      words: item.words || [],
      source: record.label
    }));
    const actualItems = JSON.parse(JSON.stringify(bank[key].items));
    for (const item of expectedItems) assert.ok(actualItems.some(actual => JSON.stringify(actual) === JSON.stringify(item)));
  }

  assert.equal(context.WRITING_TOPICS.length, records.length);
  assert.ok(records.every(record => context.WRITING_TOPICS.includes('[' + record.label + '] ' + record.writing)));
});
