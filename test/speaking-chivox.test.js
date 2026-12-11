'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeChivox, normalizeIse, combineSpeaking, iseText } = require('../server/services/speaking-assessment');

test('Chivox returns normalized reading scores from the nested REST result', () => {
  const grade = normalizeChivox({ eof: true, result: { overall: 98, accuracy: 99, fluency: { overall: 97 }, integrity: 100 } });
  assert.equal(grade.overall, 9.8);
  assert.equal(grade.pronunciation, 9.9);
  assert.equal(grade.fluency, 9.7);
  assert.equal(grade.integrity, 10);
});

test('Chivox open response keeps native dimensions out of normalized averages', () => {
  const chivox = normalizeChivox({ eof: true, result: {
    overall: 97, details: { multi_dim: { cnt: 10, flu: 3, grammar: 3, pron: 4 }, rec: 'The train leaves at nine.' }
  } });
  assert.equal(chivox.transcript, 'The train leaves at nine.');
  assert.deepEqual(chivox.rawDimensions, { pronunciation: 4, fluency: 3, content: 10, grammar: 3 });
  const grade = combineSpeaking('dual', { xfyun: { overall: 8, pronunciation: 8.5 }, chivox }, {});
  assert.equal(grade.overall, 8.9);
  assert.equal(grade.difference, 1.7);
  assert.equal(grade.pronunciation, null);
});

test('Chivox silence, unrelated speech and incomplete frames are ungraded', () => {
  for (const details of ['no voice recognized', 'not related english', 'build network failed', 'Exception call']) {
    assert.equal(normalizeChivox({ eof: true, result: { overall: 0, details: { tips: details } } }), null);
  }
  assert.equal(normalizeChivox({ eof: true, result: { overall: 0, info: { tipId: 10010 } } }), null);
  assert.equal(normalizeChivox({ eof: false, result: { overall: 80 } }), null);
  assert.equal(normalizeChivox({ eof: true, result: { overall: 0 } }).overall, 0);
});

test('ISE open questions exclude image markers and rejected recordings stay ungraded', () => {
  const prompt = iseText({ kind: 'picture', prompt: 'Look at the picture （1）. [[exam-image:abc.png]]', references: ['He said “Hello”.'] });
  assert.equal(prompt, '[topic]\n1. Look at the picture 1.\n1.1. He said "Hello".');
  const xml = '<xml_result><retell><rec_paper><rec_paper total_score="4.37" except_info="0" is_rejected="false"/></rec_paper></retell></xml_result>';
  assert.equal(normalizeIse(xml).overall, 8.7);
  assert.equal(normalizeIse(xml.replace('except_info="0"', 'except_info="28676"')), null);
  assert.equal(combineSpeaking('dual', { chivox: { overall: 8.7 } }, { xfyun: '录音不匹配' }).overall, null);
});
