'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..', 'js');
const dataset = fs.readFileSync(path.join(root, 'smart-learning-vocabulary-data.js'), 'utf8');
const sizes = [600, 900, 1100, 1400];
const profile = { goal: '上海高考英语达到 130 分' };

function makeHarness({ data = dataset, integrate = false } = {}) {
  const values = new Map([['smartLearningProfile', profile]]);
  const context = vm.createContext({
    document: { getElementById() {}, querySelector() {}, querySelectorAll() { return []; }, addEventListener() {} },
    getSetting: (key, fallback) => values.get(key) ?? fallback,
    setSetting: (key, value) => values.set(key, value),
    registerAction() {}, toastMsg() {}, questionBankEntries: () => [], console, setTimeout, clearTimeout
  });
  // Reproducible shuffles without altering the host's random number generator.
  vm.runInContext('let seed = 831; Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);', context);
  vm.runInContext(data, context);
  const files = integrate
    ? fs.readdirSync(path.join(root, 'app')).filter(name => /^(5\d|6\d)-smart-learning(?:-.*)?\.js$/.test(name)).sort()
    : ['59-smart-learning-vocabulary.js'];
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, 'app', file), 'utf8'), context, { filename: file });
  return context;
}

function answerKey(context, activity) {
  const { entries } = context.smartLearningVocabularyBank();
  return Object.fromEntries(activity.fields.map((field, i) => {
    const entry = entries.get(activity.vocabulary[i].id);
    return [field.id, field.options.indexOf(entry.meaning)];
  }));
}

function result(entry, outcome = 'right') {
  return { id: entry.id, band: entry.band, correct: outcome === 'right', unknown: outcome === 'unknown' };
}

function sample(context, counts, outcome = () => 'right') {
  const { bands } = context.smartLearningVocabularyBank();
  return { source: 'vocabulary', vocabularyResults: bands.flatMap((groups, band) =>
    groups.slice(0, counts[band]).map(([entry], i) => result(entry, outcome(band, i)))) };
}

test('授权词表的 4,000 个词无重复，并按标注次数和指定词性组成四选一', () => {
  const context = makeHarness();
  const { entries, bands } = context.smartLearningVocabularyBank();
  assert.equal(entries.size, 4000);
  assert.deepEqual(Array.from(bands, groups => groups.length * 4), sizes);
  const rows = vm.runInContext('SMART_LEARNING_VOCABULARY_DATA', context);
  assert.equal(rows.length, 1000);
  for (const [i, row] of rows.entries()) {
    assert.equal(new Set(row.slice(1).map(item => item[1])).size, 4);
    const pos = { n: '名词', a: '形容词', v: '动词' }[row[0]];
    const expectedBand = entries.get('wn-cow-1:' + row[1][0]).band;
    for (const [word, meaning, count] of row.slice(1)) {
      const entry = entries.get('wn-cow-1:' + word);
      assert.equal(entry.group, i);
      assert.equal(entry.meaning, meaning);
      assert.equal(entry.label, word + ' · ' + pos);
      assert.equal(entry.band, expectedBand);
      assert.equal(entry.band, count >= 25 ? 0 : count >= 8 ? 1 : count >= 3 ? 2 : 3);
    }
  }
  assert.match(dataset, /WordNet 3\.0 Copyright 2006 by Princeton University/);
  assert.match(dataset, /Chinese Open Wordnet Copyright 2013,2014 by Francis Bond/);
});

test('只为英译中辨认出题，按时间均衡抽取四层且整组避开已见的选项', () => {
  const c = makeHarness();
  for (const goal of ['演讲结构', '日语词汇量', '法语 CEFR B2', 'German CEFR A2']) {
    assert.equal(c.smartLearningVocabularyActivity({ goal }), null);
  }
  const { entries, bands } = c.smartLearningVocabularyBank();
  const excludeIds = new Set(), seen = new Set(), positions = new Set();
  for (const minutes of [0, -1, NaN, 0.5, 1, 2, 3, 10]) {
    const activity = c.smartLearningVocabularyActivity(profile, { minutes, excludeIds });
    if (!(minutes >= 1)) { assert.equal(activity, null); continue; }
    const count = Math.min(minutes, 3);
    assert.equal(activity.estimatedMinutes, count);
    assert.equal(activity.fields.length, count * 4);
    assert.equal(activity.track, 'language');
    assert.equal(activity.type, 'diagnosis');
    const totals = [0, 0, 0, 0];
    for (const [i, { id }] of activity.vocabulary.entries()) {
      const entry = entries.get(id);
      assert.equal(seen.has(entry.group), false);
      seen.add(entry.group);
      excludeIds.add(id);
      totals[entry.band]++;
      const field = activity.fields[i];
      assert.equal(field.options[4], '不认识');
      assert.equal(new Set(field.options).size, 5);
      assert.equal(field.correctIndex, undefined);
      positions.add(field.options.indexOf(entry.meaning));
    }
    assert.deepEqual(totals, [count, count, count, count]);
  }
  assert.deepEqual(positions, new Set([0, 1, 2, 3]));
  const almostFull = bands[0].slice(1).map(group => group[1].id);
  assert.equal(c.smartLearningVocabularyActivity(profile, { excludeIds: almostFull }).fields.length, 4);
  const full = new Set([...almostFull, bands[0][0][3].id]);
  assert.equal(c.smartLearningVocabularyActivity(profile, { excludeIds: full }), null);
});

test('按本地词表核对，逐词区分错选与不认识，给出纠错和应用练习', () => {
  const c = makeHarness();
  const activity = c.smartLearningVocabularyActivity(profile, { minutes: 1 });
  const answers = answerKey(c, activity);
  assert.equal(c.smartLearningGradeVocabulary(activity, answers).verdict, 'secure');
  const result = c.smartLearningGradeVocabulary(activity, { ...answers, f1: 4, f2: (answers.f2 + 1) % 4 });
  assert.equal(result.score, null);
  assert.equal(result.verdict, 'partial');
  assert.equal(result.vocabularyResults[0].unknown, true);
  assert.equal(result.vocabularyResults[1].unknown, false);
  assert.equal(result.vocabularyResults[1].correct, false);
  assert.equal(result.vocabularyReview[0].correctAnswer, activity.fields[0].options[answers.f1]);
  assert.match(result.summary, /答对 2\/4，不认识 1 个，错选 1 个/);
  assert.ok(result.correction.includes(result.vocabularyReview[1].selected));
  assert.ok(result.nextStep.includes(result.vocabularyReview[0].word));
  assert.equal(result.abilityEvidence[0].confidence, 'low');
  assert.equal(c.smartLearningGradeVocabulary(activity, { f1: 4, f2: 4, f3: 4, f4: 4 }).verdict, 'needs_work');
});

test('旧版本、错误题面、无效选项、样本重复和缺漏作答均拒绝计分', () => {
  const c = makeHarness();
  const activity = c.smartLearningVocabularyActivity(profile);
  const answers = answerKey(c, activity);
  for (const value of [null, undefined, -1, 1.2, '2', 5]) {
    assert.equal(c.smartLearningGradeVocabulary(activity, { ...answers, f1: value }), null);
  }
  for (const mutate of [
    x => { x.source = 'tutor'; }, x => { x.sourceId = 'wn-cow-0:old'; },
    x => { x.vocabulary[0].id = 'wn-cow-0:test'; }, x => { x.fields[0].label = 'old'; },
    x => { x.fields[0].options[0] = '错误'; }, x => { x.fields[0].options.pop(); },
    x => { x.fields.pop(); }, x => { x.vocabulary[1] = x.vocabulary[0]; x.fields[1] = { ...x.fields[0], id: 'f2' }; }
  ]) {
    const copy = structuredClone(activity);
    mutate(copy);
    assert.equal(c.smartLearningGradeVocabulary(copy, answers), null);
  }
});

test('以首次接触的组去重，排除猜测、受助、作废、其他来源和矛盾记录', () => {
  const c = makeHarness();
  const [a, b, d, e, f] = c.smartLearningVocabularyBank().bands[0];
  const attempts = [
    { at: 2, vocabularyResults: [result(a[0]), result(a[1]), result(b[2]), result(d[0]), result(e[1])] },
    { at: 1, vocabularyResults: [result(a[0], 'unknown'), { ...result(b[3]), assisted: true }] },
    { at: 1, assisted: '自报猜测', vocabularyResults: [result(d[2])] },
    { at: 1, excluded: true, vocabularyResults: [result(e[0])] },
    { at: 3, source: 'tutor', vocabularyResults: [result(f[0])] },
    { at: 3, vocabularyResults: [null, { ...result(f[0]), band: 1 }, { ...result(f[0]), unknown: true }] }
  ];
  const report = c.smartLearningVocabularySummary(attempts);
  assert.equal(report.total, 1);
  assert.equal(report.bands[0].unknown, 1);
  assert.equal(report.bands[0].correct, 0);
  assert.equal(report.remaining, 47);
  assert.equal(report.range, null);
  assert.equal(c.smartLearningVocabularySummary([]), null);
  assert.equal(c.smartLearningVocabularySummary([{ ...attempts[0], excluded: true }]), null);
});

test('每层需 12 个样本，按层内错选扣分后按真实层规模加权，参考范围随样本增加缩窄', () => {
  const c = makeHarness();
  const report = (counts, outcome) => c.smartLearningVocabularySummary([sample(c, counts, outcome)]);
  assert.equal(report([50, 50, 50, 11]).estimate, null);
  assert.equal(report([50, 50, 50, 11]).remaining, 1);
  const n = [12, 12, 12, 12];
  assert.equal(report(n).estimate, 4000);
  assert.equal(report(n).range[1], 4000);
  assert.equal(report(n, () => 'unknown').estimate, 0);
  assert.equal(report(n, (_, i) => i % 4 ? 'wrong' : 'right').estimate, 0);
  assert.equal(report(n, b => b === 0 ? 'right' : 'unknown').estimate, 600);
  const half = (_, i) => i % 2 ? 'right' : 'unknown';
  const small = report(n, half), large = report([60, 60, 60, 60], half);
  assert.equal(small.estimate, 2000);
  assert.ok(small.range[0] < large.range[0] && small.range[1] > large.range[1]);
  assert.match(large.detail, /仅限本表 4000/);
  assert.match(large.detail, /不代表英语总词汇量/);
  assert.equal(report([60, 60, 60, 60], () => 'wrong').estimate, null);
});

test('词表缺失或损坏时停用本地估算', () => {
  for (const data of ['', 'const SMART_LEARNING_VOCABULARY_DATA = [["v",null,null,null,null]];']) {
    const c = makeHarness({ data });
    assert.equal(c.smartLearningVocabularyActivity(profile), null);
    assert.equal(c.smartLearningVocabularySummary([]), null);
  }
});

test('压缩保存每组的首次接触，经历 250 轮仍能去重、排除或恢复，且不复制题面和作答原文', () => {
  const c = makeHarness();
  const key = 'smartLearningVocabularySamples';
  const goalKey = profile.goal;
  const items = c.smartLearningVocabularyBank().items;
  const log = () => c.smartLearningVocabularyRecords(goalKey);
  const summary = () => c.smartLearningVocabularySummary(log());
  // Exercise the entire storage address space, including the last word.
  const rows = [];
  for (let i = 0; i < 250; i++) {
    const row = {
      id: 'slevidence-exercise-' + i, goalKey, source: 'vocabulary', at: new Date(1700000000000 + i).toISOString(),
      activityTitle: '不应复制到样本库', evidence: '不应复制到样本库',
      vocabularyResults: [0, 1, 2, 3].map(j => result(items[i * 16 + 4 * j + j], ['right', 'wrong', 'unknown', 'right'][j]))
    };
    c.smartLearningRememberVocabulary(row);
    rows.push(row);
  }
  const saved = JSON.stringify(c.getSetting(key));
  assert.ok(saved.length < 18000);
  assert.doesNotMatch(saved, /不应复制到样本库|vocabularyResults/);
  c.setSetting(key, JSON.parse(saved));
  assert.equal(log().length, 250);
  assert.equal(log().at(-1).vocabularyResults.at(-1).id, items.at(-1).id);
  assert.deepEqual(summary(), c.smartLearningVocabularySummary(rows));
  assert.equal(summary().total, 1000);
  c.smartLearningRememberVocabulary({ ...rows[0], id: 'retry', at: Date.now() });
  assert.equal(log().length, 250);
  c.smartLearningRememberVocabulary({ ...rows[0], excluded: '我见过这题' });
  assert.equal(summary().total, 996);
  c.smartLearningRememberVocabulary({ ...rows[0], excluded: '' });
  assert.equal(summary().total, 1000);
  c.smartLearningRememberVocabulary({ ...rows[1], assisted: '使用了提示' });
  assert.equal(summary().total, 996);
  c.smartLearningRememberVocabulary({ ...rows[0], goalKey: '英语写作' });
  assert.equal(c.smartLearningVocabularySummary(c.smartLearningVocabularyRecords('英语写作')).total, 4);
  assert.equal(summary().total, 996);
});

test('损坏的压缩行、跨版本词号和未完成的旧记录不混入统计', () => {
  const c = makeHarness();
  const key = 'smartLearningVocabularySamples';
  const rows = [['bad', 1, 1, 'xx'], ['bad2', 1, 0, 'zzz'], ['bad3', 1, 4, '000'], null];
  c.setSetting(key, [
    { goal: profile.goal, version: 'wn-cow-0', rows: [['old', 1, 0, '000']] },
    { goal: profile.goal, version: 'wn-cow-1', rows }
  ]);
  c.smartLearningRememberVocabulary({ id: 'missing', source: 'vocabulary', goalKey: profile.goal });
  assert.equal(c.smartLearningVocabularyRecords(profile.goal).length, 0);
});

test('导师调用、字段规范化、证据记录、去重、换目标和能力报告贯通', () => {
  const c = makeHarness({ integrate: true });
  const seen = new Set();
  for (let round = 0; round < 4; round++) {
    const activity = c.smartLearningVocabularyPick(profile, 3);
    assert.equal(activity.fields.length, 12);
    assert.equal(activity.track, 'language');
    assert.equal(activity.source, 'vocabulary');
    assert.equal(activity.answer, '');
    for (const { id } of activity.vocabulary) {
      const group = c.smartLearningVocabularyBank().entries.get(id).group;
      assert.equal(seen.has(group), false);
      seen.add(group);
    }
    const feedback = c.smartLearningGradeVocabulary(activity, answerKey(c, activity));
    const record = c.smartLearningRecordEvidence(activity, feedback, '');
    assert.equal(record.vocabularyResults.length, 12);
    assert.equal(record.track, 'language');
    assert.equal(record.dimensions[0], '词汇量');
    assert.equal(c.smartLearningVocabularyReport(profile).total, 12 * (round + 1));
  }
  assert.equal(c.smartLearningVocabularyReport(profile).estimate, 4000);
  assert.equal(c.smartLearningVocabularyReport({ goal: '备考雅思' }), null);
  assert.equal(c.smartLearningVocabularyPick({ goal: '学习摄影' }, 2), null);
});
