'use strict';

const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = join(__dirname, '..', 'js');
const profile = { goal: '英语阅读和日常口语达到 CEFR B2' };
const old = 'wn-cow-1', current = 'lex-2', key = 'smartLearningVocabularySamples';
const scripts = new Map();
function run(file, app) {
  if (!scripts.has(file)) scripts.set(file, new vm.Script(readFileSync(join(root, file), 'utf8'), { filename: file }));
  scripts.get(file).runInContext(app);
}
function harness(expanded = true) {
  const settings = new Map([['smartLearningProfile', profile]]);
  const app = vm.createContext({
    getSetting(name, fallback) { return settings.has(name) ? structuredClone(settings.get(name)) : fallback; },
    setSetting(name, value) { settings.set(name, structuredClone(value)); },
    document: { getElementById() {}, querySelector() {}, querySelectorAll() { return []; }, addEventListener() {} },
    registerAction() {}, toastMsg() {}, questionBankEntries: () => [], console, setTimeout, clearTimeout,
    URL, AbortController, currentUser: () => 'test'
  });
  vm.runInContext('let seed = 123; Math.random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;', app);
  run('smart-learning-vocabulary-data.js', app);
  if (expanded) run('smart-learning-vocabulary-extra.js', app);
  for (const file of readdirSync(join(root, 'app')).filter(f => /^\d+-smart-learning.*\.js$/.test(f)).sort())
    run('app/' + file, app);
  return app;
}

function answerKey(app, activity) {
  const bank = app.smartLearningVocabularyBank(activity.sourceId.split(':')[0]);
  return Object.fromEntries(activity.fields.map((field, i) =>
    [field.id, field.options.indexOf(bank.entries.get(activity.vocabulary[i].id).meaning)]));
}
function record(id, at, entries, extra = {}) {
  return { id, at, goalKey: profile.goal, source: 'vocabulary',
    vocabularyResults: entries.map(({ id, band }) => ({ id, band, correct: true, unknown: false })), ...extra };
}
function overlap(app) {
  const legacy = app.smartLearningVocabularyBank(old), updated = app.smartLearningVocabularyBank(current);
  const [first, distractor] = legacy.groups.find(group => group.every(e => updated.entries.has(current + ':' + e.word)));
  const target = updated.entries.get(current + ':' + distractor.word);
  const same = updated.groups[target.group];
  const words = new Set(legacy.groups[first.group].map(e => e.word));
  const other = updated.groups.find(group => group.every(e => !words.has(e.word)));
  return { first, matched: same.find(e => !words.has(e.word)), other: other[0] };
}

test('扩展表用真实词频分层，每词只出现一次，按词性查等级并保留独立考试标签', () => {
  const app = harness();
  const bank = app.smartLearningVocabularyBank();
  assert.equal(bank.version, current);
  assert.equal(bank.entries.size, 21712);
  assert.deepEqual(Array.from(bank.bands, rows => rows.length * 4), [5428, 5428, 5428, 5428]);
  let previous = Infinity;
  for (const groups of bank.bands) {
    const items = groups.flat();
    assert.ok(Math.max(...items.map(e => e.zipf)) <= previous);
    previous = Math.min(...items.map(e => e.zipf));
    for (const group of groups) {
      assert.equal(new Set(group.map(e => e.pos)).size, 1);
      assert.equal(new Set(group.map(e => e.meaning)).size, 4);
      assert.ok(group.every(e => bank.items[e.index] === e && bank.entries.get(e.id) === e));
    }
  }
  assert.ok(app.smartLearningWordLevels('book', 'n').some(x => x.source === 'CEFR-J' && x.level === 'A1'));
  assert.ok(app.smartLearningWordLevels('book', 'v').every(x => x.pos === 'v'));
  assert.ok(bank.items.some(e => app.smartLearningWordLevels(e.word, e.pos).some(l => l.source === 'Octanove')));
  assert.ok(bank.items.some(e => app.smartLearningExamWordTags(e).includes('高考')));
  assert.equal(app.smartLearningWordLevels('constructor').length, 0);
  const legacy = app.smartLearningVocabularyBank(old);
  assert.equal(legacy.entries.size, 4000);
  assert.equal(legacy.items.filter(e => bank.entries.has(current + ':' + e.word)).length, 3905);
});

test('导师出题后经真实提交、逐词反馈、分层计数和估算，不因词数并非 10 的倍数而损失满分', async () => {
  const app = harness(), seen = new Set(), bank = app.smartLearningVocabularyBank();
  for (let round = 0; round < 4; round++) {
    const activity = app.smartLearningVocabularyPick(profile, 3);
    assert.ok(activity.sourceId.startsWith(current + ':'));
    assert.equal(activity.fields.length, 12);
    assert.equal(activity.answer, '');
    for (const item of activity.vocabulary) {
      const entry = bank.entries.get(item.id);
      assert.ok(!seen.has(entry.group));
      seen.add(entry.group);
    }
    activity.responses = answerKey(app, activity);
    app.smartLearningSetActiveActivity(activity);
    await app.smartLearningSubmitActivity();
    const submitted = app.smartLearningGetActiveActivity();
    assert.equal(submitted.status, 'feedback', submitted.evaluationError);
    assert.equal(submitted.feedback.verdict, 'secure');
    assert.equal(submitted.feedback.vocabularyReview.length, 12);
    assert.ok(submitted.feedback.vocabularyReview.every(row => row.correct && row.profile.includes('频层')));
    const report = app.smartLearningVocabularyReport(profile);
    assert.equal(report.total, 12 * (round + 1));
    assert.equal(report.remaining, 36 - round * 12);
    assert.equal(report.estimate, round === 3 ? bank.items.length : null);
  }
  const extra = app.smartLearningVocabularyPick(profile, 1);
  const answers = answerKey(app, extra);
  const feedback = app.smartLearningGradeVocabulary(extra, { ...answers, f1: 4, f2: (answers.f2 + 1) % 4 });
  assert.match(feedback.summary, /答对 2\/4，不认识 1 个，错选 1 个/);
  assert.equal(feedback.vocabularyReview[0].unknown, true);
  assert.equal(feedback.vocabularyReview[1].unknown, false);
  assert.equal(feedback.vocabularyReview[1].correct, false);
});

test('升级后仍可核对旧题，新抽题整组避开旧表已见的干扰项', () => {
  const app = harness(), task = harness(false).smartLearningVocabularyPick(profile, 1);
  const checked = app.smartLearningGradeVocabulary(task, answerKey(app, task));
  assert.equal(checked.verdict, 'secure');
  assert.equal(checked.vocabularyReview[0].profile, undefined);
  assert.equal(app.smartLearningGradeVocabulary({ ...task, sourceId: task.sourceId.replace(old, current) }, answerKey(app, task)), null);
  const { first, matched } = overlap(app);
  const bank = app.smartLearningVocabularyBank();
  const excludeIds = bank.bands[matched.band].filter(g => g[0].group !== matched.group).map(g => g[0].id);
  assert.equal(app.smartLearningVocabularyActivity(profile, { excludeIds }).fields.length, 4);
  assert.equal(app.smartLearningVocabularyActivity(profile, { excludeIds: [...excludeIds, first.id] }), null);
});

test('同目标的在做和暂停题先保留组别，未交草稿不进入统计，也不影响其他目标', () => {
  const app = harness(), { first, matched } = overlap(app);
  const bank = app.smartLearningVocabularyBank();
  const excludeIds = bank.bands[matched.band].filter(g => g[0].group !== matched.group).map(g => g[0].id);
  const scope = goal => app.smartLearningVocabularyActivity({ goal }, { excludeIds });
  for (const item of [first, matched]) {
    const active = { goalKey: profile.goal, source: 'vocabulary', status: 'active', vocabulary: [{ id: item.id }] };
    app.setSetting('smartLearningActiveActivity', active);
    assert.equal(scope(profile.goal), null);
    app.setSetting('smartLearningActiveActivity', null);
    app.setSetting('smartLearningPausedActivities', [{ ...active, status: 'paused' }]);
    assert.equal(scope(profile.goal), null);
    assert.equal(scope('商务英语演讲').fields.length, 4);
    assert.equal(app.smartLearningVocabularyReport(profile), null);
    app.setSetting('smartLearningPausedActivities', []);
    assert.equal(scope(profile.goal).fields.length, 4);
  }
});

test('旧表干扰项在新版重新分组，统计和分析均只计首次独立接触，按时间保留版本', () => {
  const app = harness();
  const { first, matched, other } = overlap(app);
  assert.notEqual(matched.word, first.word);
  const rows = [record('new', 20, [matched, other]), record('old', 10, [first])];
  assert.equal(app.smartLearningVocabularySummary(rows, old).total, 1);
  assert.equal(app.smartLearningVocabularySummary(rows).total, 1);
  const samples = records => Array.from(app.smartLearningVocabularySamples(records),
    ({ version, record, entry, result }) => [version, record.id, entry.word, result.correct]);
  assert.deepEqual(samples(rows), [[old, 'old', first.word, true], [current, 'new', other.word, true]]);
  for (const flags of [{ excluded: '猜的' }, { assisted: true }, { repeated: true }, { selfReport: 'seen' }]) {
    const mixed = [rows[0], { ...rows[1], ...flags }];
    assert.equal(app.smartLearningVocabularySummary(mixed, old), null);
    assert.deepEqual(samples(mixed), [[current, 'new', other.word, true]]);
  }
  // A paused legacy activity may also be submitted after a newer one.
  const reversed = [rows[0], { ...rows[1], at: 30 }];
  assert.equal(app.smartLearningVocabularySummary(reversed, old), null);
  assert.equal(app.smartLearningVocabularySummary(reversed).total, 2);
});

test('新旧表分开压缩，最后一个词能解码，纠错、恢复和刷新不影响另一版', () => {
  const app = harness();
  const { first, matched, other } = overlap(app);
  const tail = app.smartLearningVocabularyBank().items.at(-1);
  const original = record('older', 1, [first]);
  const latest = record('later', 2, [matched, other, tail]);
  app.smartLearningRememberVocabulary(original);
  app.smartLearningRememberVocabulary(latest);
  const read = () => app.smartLearningVocabularyRecords(profile.goal);
  const count = () => Array.from(app.smartLearningVocabularySamples(read())).length;
  assert.equal(read().find(row => row.id === 'later').vocabularyResults.at(-1).id, tail.id);
  assert.equal(count(), 3);
  assert.equal(app.smartLearningVocabularyReport(profile).previous.total, 1);
  const source = () => Array.from(app.smartLearningAnalysisData('vocabulary', profile), row => [row.version, row.id]);
  assert.deepEqual(source(), [[old, first.id], [current, other.id], [current, tail.id]]);
  const filler = Array.from({ length: 81 }, (_, i) => ({ id: 'f' + i, at: 3 + i, goalKey: profile.goal, source: 'tutor' }));
  app.setSetting('smartLearningEvidenceLog', app.smartLearningEvidenceWindow([original, latest, ...filler]));
  assert.equal(app.smartLearningLog()[0].vocabularyResults, undefined);
  app.smartLearningCorrectObservation(original.id, 'seen');
  assert.equal(count(), 2);
  assert.deepEqual(source(), [[current, other.id], [current, tail.id]]);
  assert.equal(app.smartLearningVocabularySummary(read(), old), null);
  assert.equal(app.smartLearningVocabularyReport(profile).total, 2);
  app.smartLearningCorrectObservation(original.id, 'restore');
  assert.equal(count(), 3);
  app.smartLearningCorrectObservation(latest.id, 'mistaken');
  assert.equal(count(), 1);
  assert.deepEqual(source(), [[old, first.id]]);
  assert.equal(app.smartLearningVocabularyReport(profile).legacy, true);
  const restored = harness();
  restored.setSetting(key, JSON.parse(JSON.stringify(app.getSetting(key))));
  assert.equal(restored.smartLearningVocabularyReport(profile).legacy, true);
  assert.equal(restored.smartLearningVocabularyRecords('其他目标').length, 0);
  app.smartLearningCorrectObservation(latest.id, 'restore');
  assert.equal(count(), 3);
  app.setSetting('smartLearningEvidenceLog', []);
  assert.equal(count(), 3);
  assert.equal(app.getSetting(key).length, 2);
});

test('扩展表 540 个样本超过单页容量时，本地 QuickJS 按 nextOffset 续查与面板逐层一致', async () => {
  const app = harness();
  app.setSetting('smartLearningAnalysisPrefs', { localBudget: 'light' });
  const { bands } = app.smartLearningVocabularyBank();
  const at = Date.UTC(2026, 10, 1);
  for (let i = 0; i < 45; i++) {
    const words = bands.flatMap(rows => rows.slice(i * 3, i * 3 + 3).map(group => group[i % 4]));
    const row = record('set-' + i, at + i, words);
    for (let j = 0; j < words.length; j++) {
      const n = (i * words.length + j) % 5;
      row.vocabularyResults[j].correct = n > 1;
      row.vocabularyResults[j].unknown = n === 0;
    }
    app.smartLearningRememberVocabulary(row);
  }
  app.Worker = class {};
  const seen = new Set();
  app.smartLearningBrowserAnalysis = job => {
    assert.ok(JSON.stringify(job.data).length <= 56000);
    for (const entry of job.data) {
      assert.equal(entry.version, current);
      assert.ok(!seen.has(entry.id));
      seen.add(entry.id);
    }
    return require('../js/learning-analysis-worker').learningJavaScript(job, require('../vendor/learning-quickjs'));
  };
  const context = app.smartLearningTutorContext(profile, '分层看看词汇量测评情况');
  const agent = app.smartLearningAgentState();
  const report = app.smartLearningVocabularyReport(profile);
  assert.equal(report.total, 540);
  const totals = [0, 1, 2, 3].map(() => [0, 0, 0]);
  let offset = 0;
  do {
    const output = await app.smartLearningCalculate('run_javascript', {
      source: 'vocabulary', offset, code: `return [0,1,2,3].map(i => {
        const group=data.filter(r=>r.band===i);
        return [group.length,group.filter(r=>r.correct).length,group.filter(r=>r.unknown).length];
      })`
    }, profile, context, { agent });
    assert.equal(output.error, undefined);
    assert.equal(output.total, report.total);
    assert.equal(output.offset, offset);
    assert.ok(output.rows > 0);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) totals[i][j] += output.result[i][j];
    if (output.nextOffset != null) assert.equal(output.nextOffset, offset + output.rows);
    offset = output.nextOffset;
  } while (offset != null);
  assert.equal(seen.size, report.total);
  assert.deepEqual(totals, Array.from(report.bands, b => [b.total, b.correct, b.unknown]));
});
