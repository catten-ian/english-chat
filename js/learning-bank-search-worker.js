'use strict';

// A fresh worker for each pattern. The parent owns the deadline and can
// terminate a pathological expression even when the regexp engine is busy.
function learningBankPattern({ query, flags, texts }) {
  if (typeof query !== 'string' || !query.trim() || query.length > 256 || !Array.isArray(texts))
    return { error: 'invalid_regex', message: '正则需要 1–256 个字符。' };
  const literal = /^\/((?:\\.|[^/])*)\/([a-z]*)$/isu.exec(query);
  if (literal && flags !== undefined && flags !== literal[2])
    return { error: 'invalid_regex', message: '请只指定一组正则标志。' };
  const options = literal ? literal[2] : flags ?? 'iu';
  if (typeof options !== 'string' || /[^imsu]/.test(options) || new Set(options).size !== options.length || literal && !literal[1])
    return { error: 'invalid_regex', message: '请填写有效表达式，标志只支持不重复的 i、m、s、u。' };
  try {
    const pattern = new RegExp(literal ? literal[1] : query, options);
    return { hits: texts.map(value => pattern.test(value)) };
  } catch (_) {
    return { error: 'invalid_regex', message: '表达式无效，可以简化正则或改用普通关键词。' };
  }
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = event => self.postMessage(learningBankPattern(event.data));
}
if (typeof module !== 'undefined') module.exports = { learningBankPattern };
