'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/shanghai-practice-bank.js'), 'utf8'), context);
const bank = context.window.SHANGHAI_PRACTICE_BANK;

test('Shanghai grammar renders the printed slots and grades all slots under their original question number', () => {
  const sandbox = { window: { SHANGHAI_PRACTICE_BANK: bank }, esc: String, registerAction() {}, renderTrBankPanel() {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js/app/39-question-banks.js'), 'utf8'), sandbox);
  const examples = [
    ['2025 一模 · 金山', 10, 3],
    ['2025 一模 · 青浦', 5, 2],
    ['2025 一模 · 青浦', 8, 2],
    ['2018 上海春考', 4, 2],
    ['2018 上海春考', 3, 1]
  ];
  for (const [title, number, count] of examples) {
    const paper = bank.grammar.find(row => row.title === title);
    const root = {};
    sandbox.renderFocusedQuestions(root, '', paper.questions, 'grammar', title, paper.passage, paper.id);
    assert.equal(root.innerHTML.split('name="focused-answer-' + (number - 1) + '"').length - 1, count, title);
  }
  const exerciseRoot = {};
  sandbox.renderFocusedQuestions(exerciseRoot, '', [{ answer: 'so that' }, { answer: 'had spent' }], 'grammar',
    'Example', '[1] ______ it works, she [2] (spend) less.', 'example');
  const responses = [['so', 'that'], ['had spent']];
  exerciseRoot.querySelectorAll = selector => responses[Number(selector.match(/(\d+)/)[1])].map(value => ({ value }));
  exerciseRoot.querySelector = () => ({});
  sandbox.document = { getElementById: () => exerciseRoot };
  let grade;
  sandbox.saveGamePracticeAttempt = (_exercise, result) => { grade = result; };
  sandbox.submitFocusedReading();
  assert.equal(grade.score, 2);
  responses[0] = ['so that', ''];
  sandbox.submitFocusedReading();
  assert.equal(grade.score, 1);
  assert.equal(grade.maxScore, 2);
});

test('bundled exam search matches a full-width year and an independent district term', () => {
  const sandbox = { window: { SHANGHAI_PRACTICE_BANK: bank } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js/app/09-gaokao.js'), 'utf8'), sandbox);
  const results = vm.runInNewContext(`bundledGaokaoExams().filter(exam =>
    questionBankMatches(questionBankSearchTerms('２０２６　嘉定'), exam.exam, exam.year, exam.category))`, sandbox);
  assert.ok(results.length > 0);
  assert.ok(results.every(exam => /嘉定/.test(exam.exam) && Number(exam.year) === 2026 && exam.bundled.length === exam.q_count));
});

test('Shanghai original paper exercises are complete and grouped by source', () => {
  const ids = new Set();
  for (const [type, exercises] of Object.entries(bank)) {
    for (const row of exercises) {
      assert.ok(row.paperTitle && row.origin && row.category);
      assert.ok(!ids.has(row.id), row.id);
      ids.add(row.id);
      if (['grammar', 'eleven-ten', 'cloze', 'six-four'].includes(type)) {
        const count = row.questions?.length ?? row.answers.length;
        const markers = Array.from(row.passage.matchAll(/\[(\d+)\]/g), match => Number(match[1]));
        assert.deepEqual(markers, Array.from({ length: count }, (_, index) => index + 1), row.id);
      }
      if (type === 'eleven-ten') {
        assert.equal(new Set(row.options).size, 11, row.id);
        assert.equal(row.questions.length, 10, row.id);
        assert.ok(row.questions.every(question => row.options.includes(question.answer)), row.id);
      }
      if (type === 'reading') {
        assert.match(row.readingType, /^[A-D]$/);
        const figures = Array.from(row.passage.matchAll(/\[\[exam-image:([a-f0-9]{16}\.[a-z]+)\]\]/g), match => match[1]);
        assert.ok(row.passage.split(/\s+/).length >= 35 || figures.length, row.id);
        figures.forEach(file => assert.ok(fs.statSync(path.join(root, 'img/exam-assets', file)).size > 0, file));
      }
      if (['reading', 'cloze', 'listening'].includes(type)) {
        assert.ok(row.questions.every(question => question.options.length === 4 &&
          question.options[question.answer]?.trim()), row.id);
      }
      if (type === 'listening' && row.audioFile) {
        assert.ok(fs.statSync(path.join(root, row.audioFile)).size > 1024, row.audioFile);
      }
      if (type === 'speaking') {
        for (const recording of row.recordings || []) {
          assert.ok(recording.label);
          assert.ok(fs.statSync(path.join(root, recording.file)).size > 1024, recording.file);
        }
      }
    }
  }
  for (const kind of ['mock1', 'mock2', 'mock3', 'gaokao', 'spring-gaokao']) {
    assert.ok(bank.reading.some(row => row.sourceType === kind), kind);
  }
});

test('recovered primary-source layouts retain every expected section', () => {
  for (const title of ['2025 上海秋考', ...['浦东新区', '虹口', '静安', '嘉定', '杨浦', '金山'].map(district => '2026 一模 · ' + district)]) {
    const rows = type => bank[type].filter(row => row.paperTitle === title);
    assert.deepEqual(Array.from(rows('reading'), row => row.readingType).sort(), ['A', 'B', 'C'], title);
    for (const type of ['grammar', 'eleven-ten', 'cloze', 'six-four', 'writing', 'summary']) {
      assert.equal(rows(type).length, 1, title + ' / ' + type);
    }
  }
  const byTitle = title => bank.speaking.find(row => row.title === title);
  const bao = byTitle('2026 一模 · 宝山 · II Section E');
  assert.equal(bao.recordings.length, 4);
  const volume1 = byTitle('2026 一模 · 浦东新区 · 卷1 · III Section B');
  const volume2 = byTitle('2026 一模 · 浦东新区 · 卷2 · III Section B');
  assert.equal(volume1.recordings.length, 4);
  assert.equal(volume2.recordings.length, 4);
  assert.notEqual(volume1.recordings[0].file, volume2.recordings[0].file);
  for (const title of ['奉贤', '浦东新区 · 卷1', '浦东新区 · 卷2']) {
    const row = byTitle('2026 一模 · ' + title + ' · III Section A');
    assert.ok(row.needsPromptAudio);
    assert.equal(row.recordings.length, 4);
    assert.ok(row.recordings.every(recording => recording.provider === 'elevenlabs'), row.id);
    assert.equal(new Set(row.recordings.map(recording => recording.file)).size, 4);
  }
});

test('writing prompts retain directions and material without a reference answer tail', () => {
  const essay = title => bank.writing.find(row => row.title === title).prompt;
  const topic = essay('2021 上海秋考');
  assert.match(topic, /120-150 words/);
  assert.match(topic, /比较两门课程，并说明你的推荐理由/);
  const rows = JSON.parse(topic.split('\n').find(line => line.startsWith('[[exam-table:')).slice(13, -2));
  assert.deepEqual(rows[0], ['课程名称', '汉语听说', '汉语读写']);
  assert.match(rows[2][2], /16周/);
  assert.match(essay('2024 二模 · 长宁'), /Changes in my community/);
  for (const title of ['2017 上海秋考', '2013 上海秋考', '2012 上海秋考', '2010 上海秋考', '2006 上海秋考']) {
    assert.doesNotMatch(essay(title), /【解答】|Dear Sir\/Madam|To whom it may concern|参考答案|答案要点|第\s*I\s*卷/);
  }
});

test('all original reading and essay images are available including choices and question stems', () => {
  const all = [...bank.reading, ...bank.writing];
  for (const row of all) {
    for (const match of JSON.stringify(row).matchAll(/\[\[exam-image:([a-f0-9]{16}\.[a-z]+)\]\]/g)) {
      assert.ok(fs.statSync(path.join(root, 'img/exam-assets', match[1])).size > 0, row.id + ' ' + match[1]);
    }
  }
});
