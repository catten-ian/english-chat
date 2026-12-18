'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

test('world-game selection translation only exposes final answer text', async () => {
  const { extractTranslationText } = await import('../game/src/translation-response.ts');

  assert.equal(extractTranslationText({
    choices: [{ message: { content: '<think>private reasoning</think> 开关卡住了（短语）' } }],
  }), '开关卡住了（短语）');
  assert.equal(extractTranslationText({
    choices: [{ message: { content: '开关卡住了<think>private reasoning without a closing tag' } }],
  }), '开关卡住了');
  assert.equal(extractTranslationText({
    choices: [{ message: { content: '<think>private reasoning only' } }],
  }), '');
  assert.equal(extractTranslationText({
    choices: [{ message: { reasoning_content: 'private reasoning', content: [
      { type: 'reasoning', text: 'private reasoning' },
      { type: 'text', text: '开关卡住了（短语）' },
    ] } }],
  }), '开关卡住了（短语）');
});
