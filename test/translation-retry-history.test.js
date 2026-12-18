'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('js/app/37-translation-grading.js', 'utf8');

function createHarness(history, bank = {}) {
  const settings = { trHistory: history };
  const graded = [];
  const notices = [];
  const sandbox = {
    module: { exports: {} },
    TRANSLATION_BANK: bank,
    getSetting: (key, fallback) => settings[key] ?? fallback,
    toastMsg: message => notices.push(message),
    gradeTranslationSubmission: async submission => { graded.push(submission); },
    Date, Number, String, Object, Array
  };
  vm.createContext(sandbox);
  vm.runInContext(
    'let trFeedbackItems = []; let trFeedbackPage = 0;\n' +
    source.replace('async function gradeTranslationSubmission(submission) {', 'async function gradeTranslationSubmissionOriginal(submission) {') +
    '\nglobalThis.retry = retryTranslationGrade; globalThis.items = () => trFeedbackItems; globalThis.page = () => trFeedbackPage;',
    sandbox
  );
  return { sandbox, settings, graded, notices };
}

test('retry restores an errored translation task from history and reuses its saved grading context', async () => {
  const record = {
    id: 'tr-submit-saved', action: 'submit', status: 'error', t: 1234,
    question: '这是中文题目。', ref: 'Reference answer', userAnswer: 'My saved answer',
    words: ['required'], ruleVersion: 'gaokao', catKey: 'mock', catIdx: 2, score: '错误'
  };
  const { sandbox, graded } = createHarness([record]);

  sandbox.retry(record.id);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(graded.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(graded[0])), {
    id: 'tr-submit-saved', question: '这是中文题目。', ref: 'Reference answer', userAnswer: 'My saved answer',
    words: ['required'], catKey: 'mock', catIdx: 2, ruleVersion: 'gaokao',
    title: '这是中文题目。...', submittedAt: 1234, status: 'error', html: ''
  });
  assert.equal(sandbox.page(), sandbox.items().length - 1);
});

test('legacy errored history recovers required words and Shanghai rule from the original bank item', async () => {
  const record = {
    id: 'legacy-failed', action: 'submit', status: 'error', t: 42,
    question: '上海题目。', userAnswer: 'Saved translation', catKey: '2024届上海二模', catIdx: 0, score: '错误'
  };
  const { sandbox, graded } = createHarness([record], {
    '2024届上海二模': { label: '上海二模', items: [{ zh: '上海题目。', ref: 'Answer', words: ['evidence'] }] }
  });

  sandbox.retry(record.id);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(graded.length, 1);
  assert.deepEqual(Array.from(graded[0].words), ['evidence']);
  assert.equal(graded[0].ruleVersion, 'gaokao');
  assert.equal(graded[0].submittedAt, 42);
});

test('retry ignores successful history records and reports when no failed task exists', () => {
  const { sandbox, graded, notices } = createHarness([
    { id: 'done', action: 'submit', status: 'done', question: 'Done', userAnswer: 'Done', score: '10/10' }
  ]);

  sandbox.retry('done');

  assert.equal(graded.length, 0);
  assert.equal(sandbox.items().length, 0);
  assert.match(notices[0], /没有可重试/);
});
