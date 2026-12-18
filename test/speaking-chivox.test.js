'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { normalizeChivox, normalizeIse, combineSpeaking, iseText, ISE_CATEGORIES } = require('../server/services/speaking-assessment');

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

test('Chivox reading words expose provider timings, scores, and pronunciation flags', () => {
  const grade = normalizeChivox({ eof: true, result: {
    overall: 82,
    details: [
      { char: 'hello', beginindex: 0, endindex: 4, start: 120, end: 480, dur: 360,
        score: 82, fluency: 77, accent: 2, indict: 1, pause_ref: 0, stressref: 1 },
      { char: 'there', beginindex: 6, endindex: 10, start: 520, end: 850, dur: 330, score: 91, fluency: 89 }
    ]
  } });
  assert.deepEqual(grade.words.map(({ text, index, textStartIndex, textEndIndex, startMs, endMs, durationMs, score }) =>
    ({ text, index, textStartIndex, textEndIndex, startMs, endMs, durationMs, score })), [
    { text: 'hello', index: 0, textStartIndex: 0, textEndIndex: 4, startMs: 120, endMs: 480, durationMs: 360, score: 82 },
    { text: 'there', index: 1, textStartIndex: 6, textEndIndex: 10, startMs: 520, endMs: 850, durationMs: 330, score: 91 }
  ]);
  assert.deepEqual(grade.words[0].nativeScores, { score: 82, fluency: 77, accent: 2 });
  assert.deepEqual(grade.words[0].flags, { indict: 1, pause_ref: 0, stressref: 1, accent: 2 });
  assert.deepEqual(grade.words[0].syllables, []);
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

test('ISE picture prompts omit optional keypoints and rejected recordings stay ungraded', () => {
  const prompt = iseText({ kind: 'picture', prompt: 'Look at the picture （1）. [[exam-image:abc.png]]', references: ['He said “Hello”.'] });
  assert.equal(prompt, '[topic]\n1. Look at the picture 1.\n1.1. He said "Hello".');
  const retell = iseText({ kind: 'retell', prompt: 'Retell the story.', references: ['He said “Hello”.'],
    iseReference: { topic: 'Retell the story.', references: ['He said “Hello”.'], keypoints: ['He said “Hello”.'] } });
  assert.match(retell, /\[keypoint\]/);
  const xml = '<xml_result><retell><rec_paper><rec_paper total_score="4.37" except_info="0" is_rejected="false"/></rec_paper></retell></xml_result>';
  assert.equal(normalizeIse(xml).overall, 8.7);
  assert.equal(normalizeIse(xml.replace('except_info="0"', 'except_info="28676"')), null);
  assert.equal(combineSpeaking('dual', { chivox: { overall: 8.7 } }, { xfyun: '录音不匹配' }).overall, null);
});

test('ISE A-F task categories and reading paper text follow the provider format', () => {
  assert.deepEqual(ISE_CATEGORIES, {
    sentence: 'read_sentence', paragraph: 'read_chapter', scenario: 'simple_expression',
    retell: 'retell', picture: 'picture_talk', topic: 'topic'
  });
  assert.equal(iseText({ kind: 'sentence', references: ["Consumer psychology can’t be ignored."] }),
    "[content]\nConsumer psychology can't be ignored.");
  assert.equal(iseText({ kind: 'paragraph', references: ['These years has seen “online learning”.'] }),
    '[content]\nThese years has seen "online learning".');
});

test('ISE sends UTF-8 BOM paper text and reports except_info 28676 as rejected speech', async () => {
  const module = { exports: {} };
  const frames = [];
  class FakeWebSocket {
    constructor() { this.handlers = {}; queueMicrotask(() => this.handlers.open?.()); }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    send(frame) {
      frames.push(JSON.parse(frame));
      if (frames.at(-1).data?.status === 2) {
        const xml = '<xml_result><read_sentence><rec_paper><read_sentence total_score="0" except_info="28676" /></rec_paper></read_sentence></xml_result>';
        queueMicrotask(() => this.handlers.message?.({ data: JSON.stringify({ code: 0, data: { status: 2, data: Buffer.from(xml).toString('base64') } }) }));
      }
    }
    close() { queueMicrotask(() => this.handlers.close?.()); }
  }
  const source = readFileSync(require.resolve('../server/services/speaking-assessment'), 'utf8');
  runInNewContext(source, {
    module, Buffer, AbortController, URL, URLSearchParams, Date, setTimeout, clearTimeout,
    require: name => require(name), WebSocket: FakeWebSocket
  });
  await assert.rejects(module.exports.evaluateXfyun(Buffer.alloc(2560, 1), {
    kind: 'sentence', references: ['Consumer psychology can be used to stimulate greater sustainable behavior from customers.']
  }, { appId: 'test-app', key: 'test-key', secret: 'test-secret' }), /乱读或难以识别/);
  assert.equal(frames[0].business.category, 'read_sentence');
  assert.equal(frames[0].business.text, '\uFEFF[content]\nConsumer psychology can be used to stimulate greater sustainable behavior from customers.');
  assert.equal(frames[0].business.rst, 'entirety');
  assert.equal(frames[0].business.plev, '0');
  assert.equal(frames[0].business.auf, 'audio/L16;rate=16000');
  assert.equal(frames[0].business.aue, 'raw');
  assert.deepEqual(frames.slice(1).map(frame => [frame.business.aus, frame.data.status]), [[1, 1], [4, 2]]);
  assert.equal(Buffer.from(frames[1].data.data, 'base64').length, 1280);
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

test('ISE accepts direct scenario rec_paper and uses its documented content as recognition', () => {
  const scenario = '<xml_result><simple_expression><rec_paper total_score="4.5" phone_score="4" content="I would take the train."/></simple_expression></xml_result>';
  const grade = normalizeIse(scenario, 'simple_expression');
  assert.equal(grade.overall, 9);
  assert.equal(grade.pronunciation, 8);
  assert.equal(grade.transcript, 'I would take the train.');
  assert.equal(grade.transcriptSource, 'xfyun');
  const reading = scenario.replaceAll('simple_expression', 'read_sentence');
  assert.equal(normalizeIse(reading).transcript, '');
});

test('ISE nested scenario responses do not expose the rec_paper sentinel as a transcript or unscored words', () => {
  const xml = '<xml_result><simple_expression><rec_paper><rec_paper total_score="4.5" phone_score="4" ' +
    'content="rec_paper"><sentence content="Which day are you planning to visit?">' +
    '<word content="which" beg_pos="2" end_pos="35" dp_message="0" property="1"/>' +
    '<word content="day" beg_pos="35" end_pos="52" dp_message="0" property="1"/>' +
    '</sentence></rec_paper></rec_paper></simple_expression></xml_result>';
  const grade = normalizeIse(xml, 'simple_expression');
  assert.equal(grade.overall, 9);
  assert.equal(grade.transcript, '');
  assert.equal(grade.words.length, 0, 'open response alignments without word scores are not word assessment results');
  const flagged = normalizeIse(xml.replace('dp_message="0" property="1"/>', 'dp_message="16" property="1"/>'), 'simple_expression');
  assert.deepEqual(flagged.words.map(word => [word.text, word.flags.dp_message]), [['which', '16']],
    'actual omission evidence remains available even when an open response has no numeric word score');
});

test('ISE decodes escaped apostrophes and retains scored reading words', () => {
  const xml = '<xml_result><read_sentence><rec_paper><read_sentence total_score="4.2" except_info="0">' +
    '<sentence content="you\'d agree"><word content="you&apos;d" global_index="0" beg_pos="2" end_pos="20" ' +
    'total_score="4.4" dp_message="0"/><word content="agree" global_index="1" beg_pos="20" end_pos="42" ' +
    'total_score="3.6" dp_message="128"/></sentence></read_sentence></rec_paper></read_sentence></xml_result>';
  const grade = normalizeIse(xml, 'read_sentence');
  assert.deepEqual(grade.words.map(({ text, score, startMs, endMs, durationMs, flags }) =>
    ({ text, score, startMs, endMs, durationMs, flags })), [
    { text: "you'd", score: 4.4, startMs: 20, endMs: 200, durationMs: 180, flags: { dp_message: '0' } },
    { text: 'agree', score: 3.6, startMs: 200, endMs: 420, durationMs: 220, flags: { dp_message: '128' } }
  ]);
});

test('ISE reading results preserve native scores and map word, syllable, and phone times', () => {
  const xml = '<xml_result><read_sentence><rec_paper><read_sentence total_score="4.2" accuracy_score="4.0" ' +
    'fluency_score="4.1" integrity_score="4.5" standard_score="4.3" except_info="0" is_rejected="false">' +
    '<sentence content="good morning" index="0"><word content="good" global_index="0" beg_pos="12" end_pos="45" ' +
    'total_score="4.4" dp_message="0" property="1"><syll content="g uh d" beg_pos="12" end_pos="45" ' +
    'syll_score="4.3" serr_msg="0" syll_accent="1"><phone content="g" beg_pos="12" end_pos="20" ' +
    'dp_message="0" gwpp="-0.12"/></syll></word></sentence></read_sentence></rec_paper></read_sentence></xml_result>';
  const grade = normalizeIse(xml);
  assert.equal(grade.overall, 8.4);
  assert.deepEqual(grade.nativeScores, {
    total_score: 4.2, accuracy_score: 4, fluency_score: 4.1, integrity_score: 4.5, standard_score: 4.3
  });
  assert.deepEqual(grade.words[0], {
    text: 'good', index: 0, startMs: 120, endMs: 450, durationMs: 330, score: 4.4,
    scoreMax: 5, nativeScores: { total_score: 4.4 }, flags: { dp_message: '0', property: '1' },
    syllables: [{
      text: 'g uh d', startMs: 120, endMs: 450, durationMs: 330, score: 4.3, scoreMax: 5,
      nativeScores: { syll_score: 4.3 }, flags: { serr_msg: '0', syll_accent: '1' },
      phones: [{ text: 'g', startMs: 120, endMs: 200, durationMs: 80,
        nativeScores: { gwpp: -0.12 }, flags: { dp_message: '0' } }]
    }]
  });
});
