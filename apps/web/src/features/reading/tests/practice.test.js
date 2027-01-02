'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { practiceSections, practiceRounds, compareTyping, compareRecall } = require('../services/practice.mjs');

test('practice rounds group sentences or paragraphs without skipping the last partial round', () => {
  const units = practiceSections(['Read this! Then listen.', 'Try it again. You can do it.', '', 'One more.']);
  assert.deepEqual(practiceRounds(units, 3).map(round => [round.start, round.end, round.text]), [
    [0, 3, 'Read this! Then listen.\n\nTry it again.'],
    [3, 5, 'You can do it.\n\nOne more.']
  ]);
  assert.deepEqual(practiceRounds(units, 'paragraph').map(round => round.text), [
    'Read this! Then listen.', 'Try it again. You can do it.', 'One more.'
  ]);
});

test('long practice text is bounded without splitting surrogate pairs', () => {
  const text = 'A' + '𠮷'.repeat(600) + '!';
  const units = practiceSections([text]);
  const rounds = practiceRounds(units, 'paragraph');
  assert.equal(rounds.map(round => round.text).join(''), text);
  assert.ok(rounds.every(round => round.text.length <= 640 && round.text.isWellFormed()));
});

test('live typing normalizes canonical accents and curly quotes and reports missing or extra input', () => {
  const reference = 'It’s café time.';
  assert.equal(compareTyping(reference, "It's cafe\u0301 time.").complete, true);
  const mistyped = compareTyping(reference, "It's catch");
  assert.equal(mistyped.runs.map(run => run.text).join(''), reference);
  assert.ok(mistyped.runs.some(run => run.kind === 'wrong'));
  assert.ok(mistyped.runs.some(run => run.kind === 'pending'));
  assert.equal(compareTyping(reference, reference + '!').extra, 1);
  assert.equal(compareTyping(reference, reference + '!').complete, false);
});

test('recall aligns omissions, insertions and changes without shifting the remainder', () => {
  assert.deepEqual(compareRecall('She went home today.', 'She home today!'), {
    errors: 2,
    changes: [{ kind: 'missing', expected: 'went', typed: '' }, { kind: 'wrong', expected: '.', typed: '!' }]
  });
  assert.deepEqual(compareRecall('He reads.', 'He also reads.').changes, [
    { kind: 'extra', expected: '', typed: 'also' }
  ]);
  assert.equal(compareRecall('你好！', '你号！').changes[0].expected, '好');
  assert.equal(compareRecall('One  line.\nTwo.', 'One line. Two.').errors, 0);
});

test('sentence practice keeps abbreviated titles together and preserves unspaced punctuation', () => {
  assert.deepEqual(practiceRounds(practiceSections(['Dr. Lee arrived. She read aloud.']), 1).map(round => round.text), [
    'Dr. Lee arrived.', 'She read aloud.'
  ]);
  assert.equal(practiceRounds(practiceSections(['你好。再见！']), 2)[0].text, '你好。再见！');
});
