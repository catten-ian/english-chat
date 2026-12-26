/* ============================================================
   App module: Smart Learning dictation
   Word alignment and local feedback for a completed dictation.
   ============================================================ */
'use strict';

function smartLearningDictationWords(value) {
  if (typeof value !== 'string') return [];
  // Keep the spoken units in a hyphenated phrase separate. Retain internal
  // apostrophes for display, but ignore them when comparing contractions.
  const text = value.normalize('NFKC').replace(/[\u00ad\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/\b(?:[a-z]\.)+[a-z]\.?(?![\p{L}\p{N}])/giu, initials => initials.replace(/\./g, ''))
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const tokens = text.match(/\d+(?:\.\d+)+(?![\p{L}\p{N}])|[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['‘’ʼ][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu) || [];
  return tokens.map(word => ({ word, key: word.replace(/['‘’ʼ]/g, '').toLowerCase() }));
}

function smartLearningCompareDictation(reference, response) {
  const expected = smartLearningDictationWords(reference);
  const actual = smartLearningDictationWords(response);
  const result = {
    correct: 0, total: expected.length, substitutions: 0, missing: 0, extra: 0,
    wordAccuracy: 0, exact: false, items: []
  };
  function add(kind, a, b) {
    result.items.push({ kind, expected: a?.word || '', actual: b?.word || '' });
    result[kind === 'same' ? 'correct' : kind === 'replace' ? 'substitutions' : kind]++;
  }

  // A single edit costs more than every possible match bonus combined.
  // Among equally short edit scripts keep the most unchanged words, e.g.
  // a skipped word followed by an extra one rather than two replacements.
  const unit = Math.min(expected.length, actual.length) + 1;
  function costs(a, n, b, m, step) {
    const row = new Float64Array(m + 1);
    const min = Math.min;
    for (let j = 1; j <= m; j++) row[j] = j * unit;
    for (let i = 0; i < n; i++) {
      const key = expected[a + i * step].key;
      let diagonal = row[0];
      row[0] += unit;
      for (let j = 1; j <= m; j++) {
        const above = row[j];
        row[j] = key === actual[b + (j - 1) * step].key
          ? diagonal - 1 : min(diagonal, above, row[j - 1]) + unit;
        diagonal = above;
      }
    }
    return row;
  }
  // Hirschberg reconstruction keeps temporary storage linear, even for a
  // long pasted answer. Release both cost rows before descending further.
  function split(a, n, b, m, half) {
    const left = costs(a, half, b, m, 1);
    const right = costs(a + n - 1, n - half, b + m - 1, m, -1);
    let best = Infinity, index = 0;
    for (let j = 0; j <= m; j++) {
      const score = left[j] + right[m - j];
      if (score < best || (score === best && Math.abs(half - j) < Math.abs(half - index))) {
        best = score;
        index = j;
      }
    }
    return index;
  }
  // If the shorter sequence appears intact, the length difference already
  // proves the minimum number of edits. A linear scan can recover them all.
  function onlyGaps(a, endA, b, endB, moreActual) {
    while (a < endA && b < endB) {
      if (expected[a].key === actual[b].key) { a++; b++; }
      else if (moreActual) b++;
      else a++;
    }
    return moreActual ? a === endA : b === endB;
  }
  // If several replacements would have identical edit cost, pair a likely
  // misspelling with the original word instead of an unrelated adjacent word.
  // This affects only the explanation, never the score.
  function overlap(left, right) {
    const min = Math.min(left.length, right.length);
    let start = 0, end = 0;
    while (start < min && left[start] === right[start]) start++;
    while (end < min - start && left[left.length - end - 1] === right[right.length - end - 1]) end++;
    return (start + end) / (left.length + right.length);
  }
  function align(a, endA, b, endB) {
    while (a < endA && b < endB && expected[a].key === actual[b].key) {
      add('same', expected[a++], actual[b++]);
    }
    const tail = endA;
    while (a < endA && b < endB && expected[endA - 1].key === actual[endB - 1].key) {
      endA--;
      endB--;
    }
    const n = endA - a, m = endB - b;
    if (n !== m && onlyGaps(a, endA, b, endB, m > n)) {
      while (a < endA || b < endB) {
        if (a < endA && b < endB && expected[a].key === actual[b].key) add('same', expected[a++], actual[b++]);
        else if (m > n) add('extra', null, actual[b++]);
        else add('missing', expected[a++]);
      }
    } else if (n === 1 || m === 1) {
      let best = 0, offset = 0;
      for (let i = 0; i < Math.max(n, m); i++) {
        const score = overlap(expected[n === 1 ? a : a + i].key, actual[m === 1 ? b : b + i].key);
        if (score > best) { best = score; offset = i; }
      }
      for (let i = 0; i < offset; i++) {
        if (m > n) add('extra', null, actual[b++]);
        else add('missing', expected[a++]);
      }
      add('replace', expected[a++], actual[b++]);
      while (a < endA) add('missing', expected[a++]);
      while (b < endB) add('extra', null, actual[b++]);
    } else if (n && m) {
      const half = Math.floor(n / 2), cut = split(a, n, b, m, half);
      align(a, a + half, b, b + cut);
      align(a + half, endA, b + cut, endB);
    }
    while (endA < tail) add('same', expected[endA++], actual[endB++]);
  }
  align(0, expected.length, 0, actual.length);
  if (result.total) {
    const errors = result.substitutions + result.missing + result.extra;
    result.exact = errors === 0;
    result.wordAccuracy = Math.max(0, Math.round(100 * (result.total - errors) / result.total));
  }
  return result;
}

function smartLearningRenderDictationComparison(container, comparison) {
  const doc = container?.ownerDocument;
  if (!doc || !Array.isArray(comparison?.items)) return null;
  function node(tag, className, text) {
    const el = doc.createElement(tag);
    el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  }
  const box = node('section', 'sl-dict-comparison');
  box.setAttribute('aria-label', '听写逐词核对');
  const { total, correct, substitutions, missing, extra, wordAccuracy, items } = comparison;
  if (!total) {
    box.append(node('p', 'sl-dict-note', '没有可核对的原文，暂不计算听写准确率。'));
  } else {
    box.append(node('strong', 'sl-dict-summary', '听写准确率 ' + wordAccuracy + '% · 匹配 ' + correct + '/' + total + ' 词'));
    box.append(node('p', 'sl-dict-note', '替换 ' + substitutions + ' · 漏写 ' + missing + ' · 多写 ' + extra +
      '。每处差异计一次，按原文词数折算，忽略大小写和标点。'));
    const words = node('div', 'sl-dict-words');
    for (const { kind, expected, actual } of items) {
      if (!['same', 'replace', 'missing', 'extra'].includes(kind)) continue;
      const token = node('span', 'sl-dict-token sl-dict-' + kind);
      if (kind === 'same') {
        token.textContent = expected;
      } else {
        const label = kind === 'replace' ? '替换' : kind === 'missing' ? '漏写' : '多写';
        token.append(node('span', 'sl-dict-label', label + ' '));
        if (kind !== 'missing') token.append(node('del', 'sl-dict-actual', actual));
        if (kind === 'replace') token.append(doc.createTextNode(' → '));
        if (kind !== 'extra') token.append(node('ins', 'sl-dict-expected', expected));
      }
      if (words.lastChild) words.append(doc.createTextNode(' '));
      words.append(token);
    }
    box.append(words);
  }
  container.append(box);
  return box;
}
