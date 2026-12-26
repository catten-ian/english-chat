'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const source = readFileSync(join(__dirname, '../js/app/38-game-summary.js'), 'utf8');

test('Summary navigation follows the channel after all classic scripts load', () => {
  const { parseHTML } = require('linkedom');
  for (const [path, visible] of [['/english/?version=beta', true], ['/english/?version=dev', true],
    ['/english/?version=old', false], ['/english-old/', false]]) {
    const { document, Event } = parseHTML(readFileSync(join(__dirname, '../index.html'), 'utf8'));
    const context = createContext({
      document, URL, location: { href: 'https://example.test' + path },
      localStorage: { getItem: () => null }, registerAction() {}, betaReadingPreparedSelect() {}
    });
    for (const script of document.querySelectorAll('script[src]')) {
      const file = script.getAttribute('src').split('?')[0];
      if (['js/app/15-modes.js', 'js/app/38-game-summary.js', 'js/app/41-beta-practice.js'].includes(file)) {
        runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), context);
      }
    }
    document.dispatchEvent(new Event('DOMContentLoaded'));
    const tab = document.querySelector('.game-tabs [data-game="summary"]');
    assert.equal(tab.style.display !== 'none', visible, path);
    context.ensureGameTabSelect();
    assert.equal(!!document.querySelector('#gameTabSelect option[value="summary"]'), visible, path);
  }
});

const exercise = {
  id: 'library', taskPrompt: 'Summarize the main idea and supporting points.',
  passage: 'The library now welcomes more residents. It stays open later and introduced a mobile service. This helps shift workers and people in outlying villages.',
  referenceSummary: 'The library widened access by extending its hours and launching a mobile service.',
  keyPointNotes: 'Shift workers and people in outlying villages benefit.'
};
const rubric = {
  core_points: [
    { point: '扩大图书馆服务覆盖范围', quote: 'widened access' },
    { point: '延长开放时间', quote: 'extending its hours' },
    { point: '推出流动服务', quote: 'launching a mobile service' }
  ],
  extension_points: [
    { point: '惠及轮班人员', quote: 'Shift workers' },
    { point: '惠及偏远村庄居民', quote: 'outlying villages' }
  ]
};

function load(globals = {}) {
  const document = { addEventListener() {}, ...globals.document };
  const context = createContext({ registerAction() {}, isBetaSummaryEnabled: () => false, ...globals, document });
  runInContext(source + '\nthis.api = { summaryRubricSources, summaryValidRubric, summaryMatchesRubric, summarySubmit, summaryBankEntries };', context);
  return { api: context.api, select: item => { context.next = item; runInContext('gameSummaryCurrent = next;', context); } };
}

test('rubric validation requires the reference for necessary points when available', () => {
  const { api } = load();
  const sources = api.summaryRubricSources(exercise);
  assert.equal(api.summaryValidRubric(rubric, sources), true);
  const invalid = structuredClone(rubric);
  invalid.core_points[0].quote = 'The library now welcomes more residents';
  assert.equal(api.summaryValidRubric(invalid, sources), false);
  invalid.core_points[0].quote = 'invented quote';
  assert.equal(api.summaryValidRubric(invalid, sources), false);
  const noReference = { ...sources, reference: '', notes: '' };
  invalid.core_points[0].quote = 'welcomes more residents';
  invalid.core_points[1].quote = 'stays open later';
  invalid.core_points[2].quote = 'introduced a mobile service';
  assert.equal(api.summaryValidRubric(invalid, noReference), true);
});

test('merging duplicate exam entries retains a reference and existing question ID', () => {
  const { api } = load({ window: {
    SHANGHAI_SUMMARY_BANK: [{ ...exercise, referenceSummary: '', keyPointNotes: '' }],
    SHANGHAI_PRACTICE_BANK: { summary: [{ ...exercise, id: 'other-library' }] }
  } });
  const [result] = api.summaryBankEntries();
  assert.equal(result.id, exercise.id);
  assert.equal(result.referenceSummary, exercise.referenceSummary);
  assert.equal(result.keyPointNotes, exercise.keyPointNotes);
});

test('submission defines the rubric without the learner answer and reuses it across attempts', async () => {
  const settings = new Map();
  const elements = {
    gsAnswer: { value: 'The library became easier to use by opening for longer and taking its services to local communities.' },
    gsStatus: {},
    gsOpenFeedback: { hidden: true }
  };
  const calls = [];
  const feedback = [];
  const { api, select } = load({
    currentUser: () => 'test',
    currentMode: 'game',
    currentGameTab: 'summary',
    showGamePracticeFeedback: (...args) => feedback.push(args),
    getSetting: (key, fallback) => settings.get(key) ?? fallback,
    setSetting: (key, value) => settings.set(key, structuredClone(value)),
    document: { getElementById: id => elements[id] },
    esc: String,
    streamAndParseJSON: async (messages, options, validate) => {
      const data = JSON.parse(messages[1].content);
      calls.push(data);
      assert.equal(options.grading, true);
      assert.equal(options.maxTokens, null);
      if (!data.learnerResponse) {
        assert.equal(data.reference, exercise.referenceSummary);
        assert.equal(Object.hasOwn(data, 'learnerResponse'), false);
        assert.equal(validate(rubric), true);
        return { obj: rubric };
      }
      assert.deepEqual(data.rubric, rubric);
      const marks = {
        core_points: [1, 2, 3].map(index => ({ index, hit: true, evidence: 'Meaning preserved.' })),
        extension_points: [1, 2].map(index => ({ index, hit: index === 2, evidence: 'Checked.' })),
        grammar_errors: []
      };
      assert.equal(validate({ ...marks, extension_points: marks.extension_points.slice(1) }), false);
      assert.equal(validate(marks), true);
      return { obj: marks };
    }
  });
  select({ ...exercise });
  await api.summarySubmit();
  const [first] = settings.get('gameSummaryHistory');
  assert.equal(first.grade.contentScore, 4);
  assert.equal(first.grade.total, 9);
  assert.deepEqual(feedback[0].slice(0, 2), ['summary', undefined]);
  assert.match(feedback[0][2], /正在整理/);
  assert.equal(feedback[0][3], true);
  assert.match(feedback.at(-1)[2], /根据本题参考答案/);
  assert.equal(feedback.at(-1)[3], false);
  assert.equal(elements.gsStatus.innerHTML, '');
  assert.equal(elements.gsOpenFeedback.hidden, false);
  select({ ...exercise });
  await api.summarySubmit();
  assert.equal(calls.length, 3);
  assert.deepEqual(settings.get('gameSummaryHistory')[0].exercise.contentRubric, rubric);
});
