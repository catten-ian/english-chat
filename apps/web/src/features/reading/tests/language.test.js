'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { detectReadingLanguage } = require('../services/language.mjs')

test('reading language detection retains existing English and Chinese majority behavior', () => {
  assert.equal(detectReadingLanguage('English article about reading.'), 'en')
  assert.equal(detectReadingLanguage('中文阅读练习'), 'zh')
  assert.equal(detectReadingLanguage('Hi 你好呀'), 'zh')
  assert.equal(detectReadingLanguage(''), 'zh')
})
