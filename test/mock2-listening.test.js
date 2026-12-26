'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const app = vm.createContext({
  window: {}, registerAction() {}, renderTrBankPanel() {},
  getSetting: (_key, fallback) => fallback
});
for (const file of ['js/shanghai-practice-bank.js', 'js/listening-bank.js',
  'js/app/39-question-banks.js', 'js/app/45-listening-player.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), app, { filename: file });
}
const mockPapers = app.window.SHANGHAI_PRACTICE_BANK.listening.filter(
  paper => paper.sourceType === 'mock2' && [2025, 2026].includes(paper.year));

test('second mocks preserve complete listening sets, scoring and source choice order', () => {
  assert.equal(mockPapers.length, 7);
  assert.equal(new Set(mockPapers.map(paper => paper.id)).size, 7);
  assert.equal(mockPapers.filter(paper => paper.hasRecording).length, 6);
  assert.equal(mockPapers.filter(paper => paper.optionOrder === 'permuted').length, 4);
  for (const paper of mockPapers) {
    assert.equal(paper.questions.length, 20);
    assert.equal(paper.questions.reduce((total, q) => total + q.points, 0), 25);
    assert.ok(paper.script.length > 1000);
    assert.ok(fs.statSync(path.join(root, paper.audioFile)).size > 1024);
    assert.doesNotMatch(paper.script, /^\s*[A-D][.)]\s/m);
    for (const [i, question] of paper.questions.entries()) {
      assert.equal(question.section, i < 10 ? 'A' : 'B');
      assert.equal(question.options.length, 4);
      assert.ok(question.answer >= 0 && question.answer <= 3);
      if (paper.optionOrder === 'permuted') {
        assert.equal([...question.sourceOrder].sort().join(''), 'ABCD');
        assert.equal(question.sourceOrder[question.answer], 'A');
      }
    }
  }
});

test('only the checked, pre-rendered audio edition can appear in practice', () => {
  const paper = mockPapers.find(paper => paper.practiceOnly);
  assert.match(paper.paperTitle, /闵行/);
  assert.equal(paper.hasRecording, false);
  assert.equal(paper.audioProvider, 'elevenlabs');
  assert.equal(paper.practiceCues.length, 13);
  assert.deepEqual(Array.from(paper.practiceCues.flatMap(cue => cue.questions)),
    Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(app.hasListeningPracticeAudio(paper), true);
  assert.equal(app.hasListeningPracticeAudio({ ...paper, audioFile: undefined }), false);
  assert.equal(app.hasListeningPracticeAudio({ ...paper, practiceCues: paper.practiceCues.slice(0, -1) }), false);
  assert.equal(app.hasListeningPracticeAudio({ ...paper, audioFile: 'https://example.com/audio.mp3' }), false);
  assert.equal(app.hasListeningPracticeAudio({ ...paper, script: '' }), false);
});
