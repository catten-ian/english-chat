'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const file = path.join(__dirname, '../js/app/63-smart-learning-dictation.js');
const app = vm.createContext({});
new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }).runInContext(app);
const compare = (a, b) => structuredClone(app.smartLearningCompareDictation(a, b));

test('逐词忽略大小写、空白及标点，统一英文撇号、连字符、全角字母与组合音标', () => {
  const result = compare('“We’re well‑prepared,” said José.', "  WE'RE\twell-prepared!\nsaid  Jose\u0301  ");
  assert.deepEqual(result, {
    correct: 5, total: 5, substitutions: 0, missing: 0, extra: 0, wordAccuracy: 100, exact: true,
    items: [
      { kind: 'same', expected: 'We’re', actual: "WE'RE" },
      { kind: 'same', expected: 'well', actual: 'well' },
      { kind: 'same', expected: 'prepared', actual: 'prepared' },
      { kind: 'same', expected: 'said', actual: 'said' },
      { kind: 'same', expected: 'José', actual: 'José' }
    ]
  });
  assert.equal(compare('It’s a twenty-four-hour store.', 'ＩＴＳ a twenty four hour store').exact, true);
  assert.equal(compare('I\u00adndeed. We’ll re–enter.', 'indeed, we’ll re enter!').exact, true);
  assert.equal(compare('We need ice cream.', 'We need icecream.').exact, false);
  assert.equal(compare('You can’t leave!', 'You can leave!').exact, false);
});

test('缩写可以省略句点，数字分位逗号免扣，保留影响数值的分隔符', () => {
  assert.equal(compare('The U.S. spent 1,250.50.', 'the US spent 1250.50').exact, true);
  assert.equal(compare('It weighed 3.5 kg.', 'It weighed 35 kg.').exact, false);
  assert.equal(compare('They collected 1,000,000 items.', 'they collected 1000000 items').exact, true);
  assert.equal(compare('Ten bottles.', '10 bottles.').exact, false);
});

test('替换和漏词单独标注，后文重新对齐，保留重复词', () => {
  const result = compare('The birds fly out of sight.', 'Birds fly out in sight.');
  assert.equal(result.correct, 4);
  assert.equal(result.total, 6);
  assert.equal(result.substitutions, 1);
  assert.equal(result.missing, 1);
  assert.equal(result.extra, 0);
  assert.equal(result.wordAccuracy, 67);
  assert.deepEqual(result.items.filter(item => item.kind !== 'same'), [
    { kind: 'missing', expected: 'The', actual: '' },
    { kind: 'replace', expected: 'of', actual: 'in' }
  ]);
  const duplicate = compare('I think that that might work.', 'I think that might work.');
  assert.equal(duplicate.missing, 1);
  assert.equal(duplicate.correct, 5);
  assert.equal(duplicate.items.find(item => item.kind === 'missing').expected, 'that');
});

test('相同编辑距离下保留更多正确词，多写词也纳入错误数', () => {
  const result = compare('We need to leave now.', 'We really need leave now.');
  assert.deepEqual(result.items.map(item => item.kind), ['same', 'extra', 'same', 'missing', 'same', 'same']);
  assert.equal(result.correct, 4);
  assert.equal(result.wordAccuracy, 60);
  assert.equal(result.exact, false);
  assert.equal(compare('red blue', 'blue red').correct, 1);
  const allPlusOne = compare('we can go now', 'we can go now please');
  assert.equal(allPlusOne.correct, 4);
  assert.equal(allPlusOne.extra, 1);
  assert.equal(allPlusOne.wordAccuracy, 75);
  assert.equal(allPlusOne.exact, false);
});

test('拼写相近的词与插入词并存时，将前者配给原词，不改变编辑距离', () => {
  const result = compare('She likes tea.', 'She really like tea.');
  assert.deepEqual(result.items.filter(row => row.kind !== 'same'), [
    { kind: 'extra', expected: '', actual: 'really' },
    { kind: 'replace', expected: 'likes', actual: 'like' }
  ]);
  const reverse = compare('She really likes tea.', 'She like tea.');
  assert.equal(reverse.items.find(row => row.kind === 'replace').expected, 'likes');
  assert.equal(reverse.substitutions, 1);
  assert.equal(reverse.missing, 1);
});

test('空白或损坏输入不产生满分，多写很多词不会产生负分', () => {
  assert.deepEqual(compare(null, undefined), {
    correct: 0, total: 0, substitutions: 0, missing: 0, extra: 0, wordAccuracy: 0, exact: false, items: []
  });
  assert.equal(compare('！', '?!…').exact, false);
  assert.equal(compare({}, 'a').extra, 1);
  assert.equal(compare('I can go.', '  \n').missing, 3);
  assert.equal(compare('I see.', ['I', 'see']).wordAccuracy, 0);
  assert.equal(compare('Hello', 'hello my name is Sam').wordAccuracy, 0);
  assert.equal(compare('Go.', 'Go. 好。').extra, 1);
});

test('长句和不等长作答没有截断，保留两侧插入与中间正确词', () => {
  const core = Array.from({ length: 1500 }, (_, index) => 'w' + index);
  const long = compare(core.join(' '), ['first', ...core, 'last'].join(' '));
  assert.equal(long.total, 1500);
  assert.equal(long.correct, 1500);
  assert.equal(long.exact, false);
  assert.equal(long.extra, 2);
  assert.deepEqual(long.items.filter(item => item.kind === 'extra').map(item => item.actual), ['first', 'last']);
  const short = compare(core.join(' '), 'w870');
  assert.equal(short.correct, 1);
  assert.equal(short.missing, 1499);
  assert.equal(short.items[870].kind, 'same');
  const reverse = compare('w870', core.join(' '));
  assert.equal(reverse.items[870].kind, 'same');
  assert.equal(reverse.extra, 1499);
  assert.equal(reverse.wordAccuracy, 0);
  const mixed = compare(core.join(' '), ['first', ...core.slice(1, 900), ...core.slice(901), 'extra', 'last'].join(' '));
  assert.equal(mixed.total, 1500);
  assert.equal(mixed.correct, 1498);
  assert.equal(mixed.substitutions, 1);
  assert.equal(mixed.missing, 1);
  assert.equal(mixed.extra, 2);
});

// Independent full-matrix oracle for small strings. Compare both the minimum
// edit count and the maximum number of exact matches among optimal paths.
function optimal(a, b) {
  const grid = Array.from({ length: a.length + 1 }, () => []);
  for (let i = 0; i <= a.length; i++) grid[i][0] = [i, 0];
  for (let j = 0; j <= b.length; j++) grid[0][j] = [j, 0];
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const equal = a[i - 1] === b[j - 1];
      const [sub, matches] = grid[i - 1][j - 1];
      const [missing, keptA] = grid[i - 1][j];
      const [extra, keptB] = grid[i][j - 1];
      grid[i][j] = [
        [sub + (equal ? 0 : 1), matches + (equal ? 1 : 0)],
        [missing + 1, keptA],
        [extra + 1, keptB]
      ].sort((a, b) => a[0] - b[0] || b[1] - a[1])[0];
    }
  }
  return grid.at(-1).at(-1);
}

test('穷举两词词表中长度不超过 5 的所有答案对，核实最短路径和两侧词序', () => {
  const samples = Array.from({ length: 63 }, (_, n) => (n + 1).toString(2).slice(1).split('').map(i => i === '1' ? 'yes' : 'no'));
  for (const a of samples) {
    for (const b of samples) {
      const result = compare(a.join(' '), b.join(' '));
      const { substitutions, missing, extra, correct, items } = result;
      assert.deepEqual([substitutions + missing + extra, correct], optimal(a, b), a.join(' ') + ' / ' + b.join(' '));
      assert.deepEqual(items.map(i => i.expected).filter(Boolean), a);
      assert.deepEqual(items.map(i => i.actual).filter(Boolean), b);
      assert.equal(correct + substitutions + missing, a.length);
      assert.equal(correct + substitutions + extra, b.length);
      assert.ok(Number.isInteger(result.wordAccuracy) && result.wordAccuracy >= 0 && result.wordAccuracy <= 100);
    }
  }
});

test('逐词视图保留其他反馈，以文字注明替换方向、漏写和多写，不执行插入内容', () => {
  const { document } = parseHTML('<html><body><article><h4>导师反馈</h4></article></body></html>');
  const host = document.querySelector('article');
  const comparison = compare('The letter was delivered on Friday morning.', 'Letter was delivered last Friday morning too.');
  const box = app.smartLearningRenderDictationComparison(host, Object.freeze(comparison));
  assert.equal(host.querySelector('h4').textContent, '导师反馈');
  assert.equal(host.querySelector('.sl-dict-comparison'), box);
  assert.match(box.querySelector('.sl-dict-summary').textContent, /57%.*5\/7/);
  assert.equal(box.querySelector('.sl-dict-missing ins').textContent, 'The');
  assert.equal(box.querySelector('.sl-dict-replace del').textContent, 'last');
  assert.equal(box.querySelector('.sl-dict-replace ins').textContent, 'on');
  assert.equal(box.querySelector('.sl-dict-extra del').textContent, 'too');
  assert.match(box.querySelector('.sl-dict-words').textContent, /漏写 The .*替换 last → on .*多写 too/);
  const attack = '<img src=x onerror=alert(1)>';
  const other = app.smartLearningRenderDictationComparison(host, {
    ...comparison, items: [{ kind: 'replace', expected: attack, actual: '<script>alert(1)</script>' }]
  });
  assert.equal(other.querySelector('img,script'), null);
  assert.equal(other.querySelector('ins').textContent, attack);
  const empty = app.smartLearningRenderDictationComparison(host, compare('', 'hello'));
  assert.doesNotMatch(empty.textContent, /%|NaN/);
  assert.equal(app.smartLearningRenderDictationComparison(null, comparison), null);
});
