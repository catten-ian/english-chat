'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { normalizeChivox, normalizeIse, combineSpeaking, iseText } = require('../server/services/speaking-assessment');

test('Chivox returns normalized reading scores from the nested REST result', () => {
  const grade = normalizeChivox({ eof: true, result: { overall: 98, accuracy: 99, fluency: { overall: 97 }, integrity: 100 } });
  assert.equal(grade.overall, 9.8);
  assert.equal(grade.pronunciation, 9.9);
  assert.equal(grade.fluency, 9.7);
  assert.equal(grade.integrity, 10);
});

test('Chivox reads the engine result inside the live REST envelope', () => {
  const result = { overall: 98, accuracy: 99, fluency: { overall: 97 }, integrity: 100 };
  const payload = { name: 'en_sentence_eval', result: { ccode: 0, eof: 1, result } };
  assert.equal(normalizeChivox(payload).overall, 9.8);
  assert.equal(normalizeChivox({ ...payload, result: { ...payload.result, eof: 0 } }), null);
  assert.equal(normalizeChivox({ ...payload, result: { ...payload.result, isRejected: true } }), null);
  assert.equal(normalizeChivox({ ...payload, result: { ...payload.result, result: { ...result, isRejected: true } } }), null);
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

test('Chivox evaluation preserves completion flags in the service response', async () => {
  const module = { exports: {} };
  const fakeChildProcess = { spawn() {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => queueMicrotask(() => {
      child.stdout.emit('data', Buffer.from('mp3'));
      child.emit('close', 0);
    });
    return child;
  } };
  let payload;
  const source = readFileSync(require.resolve('../server/services/speaking-assessment'), 'utf8');
  runInNewContext(source, {
    module, Buffer, AbortSignal,
    require: name => name === 'node:child_process' ? fakeChildProcess : require(name),
    fetch: async () => ({ ok: true, json: async () => payload })
  });
  const evaluate = () => module.exports.evaluateChivox(Buffer.alloc(640), { kind: 'sentence', references: ['Read aloud.'] }, 'test');
  payload = { eof: false, result: { overall: 80 } };
  await assert.rejects(evaluate, /未返回有效成绩/);
  payload = { eof: true, result: { eof: false, overall: 80 } };
  await assert.rejects(evaluate, /未返回有效成绩/);
  payload = { eof: true, result: { overall: 80 } };
  assert.equal((await evaluate()).overall, 8);
  payload = { name: 'en_sentence_eval', result: { eof: 1, result: { overall: 96 } } };
  assert.equal((await evaluate()).overall, 9.6);
  payload = { name: 'en_sentence_eval', result: { eof: 1, result: { error: { code: '123' } } } };
  await assert.rejects(evaluate, /（123）/);
});

test('ISE open questions exclude image markers and rejected recordings stay ungraded', () => {
  const prompt = iseText({ kind: 'picture', prompt: 'Look at the picture （1）. [[exam-image:abc.png]]', references: ['He said “Hello”.'] });
  assert.equal(prompt, '[topic]\n1. Look at the picture 1.\n1.1. He said "Hello".');
  const xml = '<xml_result><retell><rec_paper><rec_paper total_score="4.37" except_info="0" is_rejected="false"/></rec_paper></retell></xml_result>';
  assert.equal(normalizeIse(xml).overall, 8.7);
  assert.equal(normalizeIse(xml.replace('except_info="0"', 'except_info="28676"')), null);
  assert.equal(combineSpeaking('dual', { chivox: { overall: 8.7 } }, { xfyun: '录音不匹配' }).overall, null);
});

test('ISE reference alignment never becomes the student transcript', () => {
  const xml = '<xml_result><read_sentence><rec_paper><read_sentence total_score="3.5">' +
    '<sentence content="Read the whole reference."/><sentence content="This sentence is unspoken."/>' +
    '</read_sentence></rec_paper></read_sentence></xml_result>';
  const grade = normalizeIse(xml);
  assert.equal(grade.overall, 7);
  assert.equal(grade.transcript, '');
  const recognized = normalizeIse(xml.replace('total_score="3.5"', 'total_score="3.5" recognized_text="Read the reference."'));
  assert.equal(recognized.transcriptSource, 'xfyun');
  const chivox = normalizeChivox({ overall: 74, recognizedText: 'Read the reference.' });
  const combined = combineSpeaking('dual', { xfyun: grade, chivox }, {});
  assert.equal(combined.transcript, 'Read the reference.');
  assert.equal(combined.transcriptSource, 'chivox');
});
