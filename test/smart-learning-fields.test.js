'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const sources = ['60-smart-learning-fields.js', '63-smart-learning-dictation.js', '64-smart-learning-exam-fields.js']
  .map(file => new vm.Script(fs.readFileSync(path.join(__dirname, '../js/app', file), 'utf8'), { filename: file }));

const fields = [
  { id: 'stance', kind: 'single', label: '作者的态度', options: ['支持', '保留'] },
  { id: 'proof', kind: 'multi', label: '哪些句子提供了证据', options: ['It worked.', 'Try it.', 'Costs fell.'] },
  { id: 'argument', kind: 'order', label: '重构论证', items: ['得出结论', '提出问题', '给出依据'] },
  { id: 'sort', kind: 'match', label: '将词语分类', items: ['run', 'tree', 'see'], options: ['动词', '名词'] },
  { id: 'confidence', kind: 'scale', label: '有多大把握' },
  { id: 'title', kind: 'text', label: '起个标题', placeholder: '用三个词' },
  { id: 'explanation', kind: 'long', label: '解释推理过程', optional: true }
];

function setup(overrides = {}) {
  const { document, window } = parseHTML('<html><body><section id="smartLearningActivityHost"><article></article></section></body></html>');
  const card = document.querySelector('article'), tasks = new Set();
  const state = {
    activity: { id: 'a1', goalKey: '写作', status: 'active', fields, ...overrides },
    owner: 'one', revision: 0, calls: 0
  };
  const app = vm.createContext({
    document,
    setTimeout(fn) { tasks.add(fn); return fn; },
    clearTimeout(fn) { tasks.delete(fn); },
    smartLearningRequestScope() { return { owner: state.owner, revision: state.revision }; },
    smartLearningScopeCurrent(scope) { return scope.owner === state.owner && scope.revision === state.revision; },
    smartLearningGetActiveActivity() { return structuredClone(state.activity); },
    smartLearningFlushDraft() {
      state.calls++;
      const draft = app.smartLearningReadFields(state.activity);
      state.activity = { ...state.activity, responses: structuredClone(draft.responses), draft: draft.answer };
    }
  });
  for (const source of sources) source.runInContext(app);
  const render = () => app.smartLearningRenderFields(state.activity, card);
  const read = () => structuredClone(app.smartLearningReadFields(state.activity));
  const trigger = (el, type, props = {}) => el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), props));
  const one = selector => card.querySelector(selector);
  const all = selector => Array.from(card.querySelectorAll(selector));
  const runTimers = () => { for (const callback of Array.from(tasks)) callback(); };
  render();
  return { app, state, card, render, read, trigger, one, all, runTimers };
}

test('净化模型字段，丢弃未知动作，限制规模，修复重复和不安全的键名', () => {
  const { app } = setup();
  const normalize = (fields, limit) => structuredClone(app.smartLearningNormalizeFields(fields, limit));
  const raw = [
    null, 'abc', [], { kind: 'script', label: '运行' }, { kind: 'text', label: '  ' },
    { kind: 'single', label: '少选项', options: ['only'] },
    { kind: 'single', label: '错位', options: ['a', {}, 'b'] },
    { kind: 'match', label: '缺左列', options: ['a', 'b'] },
    { kind: 'multi', label: '重复选项', options: ['a', ' a '] },
    { kind: 'text', id: '__proto__', label: '  例子\u0000 ', correctAnswer: 'secret', optional: 'false' },
    { kind: 'scale', id: 'constructor', label: '自评', options: ['陌生', '熟悉'] },
    { kind: 'order', id: 'f1', label: '语序', options: ['I', 'had', 'had', 'enough'] }
  ];
  const valid = normalize(raw);
  assert.deepEqual(valid, [
    { kind: 'text', id: 'f1', label: '例子' },
    { kind: 'scale', id: 'f2', label: '自评', options: ['陌生', '熟悉'] },
    { kind: 'order', id: 'f3', label: '语序', items: ['I', 'had', 'had', 'enough'] }
  ]);
  assert.deepEqual(normalize(valid), valid);
  const vocab = Array.from({ length: 30 }, (_, i) => ({ kind: 'text', label: 'word-' + i }));
  assert.equal(normalize(vocab).length, 10);
  assert.equal(normalize(vocab, 24).length, 24);
  assert.equal(normalize(vocab, 999).length, 24);
  assert.deepEqual(normalize(vocab, 0), []);
  assert.equal(setup({ fields: normalize(vocab, 24) }).all('input').length, 24);
});

test('只渲染纯文本和白名单控件，参考答案及自定义属性不会进界面或作答', () => {
  const attack = '<img src=x onerror=attack()><script>attack()</script>';
  const { card, read, one } = setup({
    answer: 'hidden-key', rubric: ['hidden-rubric'],
    fields: [{ kind: 'single', label: attack, options: [attack, 'B'], answer: 'hidden-field', action: 'execute' }]
  });
  assert.equal(one('img,script,[onerror],[data-action]'), null);
  assert.ok(card.textContent.includes(attack));
  assert.doesNotMatch(card.outerHTML, /hidden-/);
  assert.equal(read().answer, '');
  assert.equal(read().missing, attack);
});

test('分层词义抽样逐词作答，不自动交卷，刷新定位未答，允许全部回看和修改', () => {
  const words = Array.from({ length: 12 }, (_, i) => ({ id: 'f' + (i + 1), kind: 'single', label: 'word' + (i + 1), options: ['甲', '乙', '不认识'] }));
  const { app, state, render, read, one, all, trigger } = setup({ fields: words, source: 'vocabulary', responses: { f1: 0, f3: 1 } });
  const visible = () => all('fieldset').filter(el => !el.hidden).map(el => el.dataset.fieldId);
  assert.deepEqual(visible(), ['f2']);
  assert.equal(one('.slf-steps [aria-current=step]').textContent, '2');
  assert.match(one('.slf-progress').textContent, /已答 2/);
  const answer = one('[data-field-id=f2] input');
  answer.checked = true;
  trigger(answer, 'change');
  assert.deepEqual(visible(), ['f2']);
  assert.equal(state.activity.responses.f2, 0);
  render();
  assert.equal(all('.slf-nav').length, 1);
  assert.deepEqual(visible(), ['f4']);
  all('.slf-steps button')[11].click();
  assert.deepEqual(visible(), ['f12']);
  assert.equal(app.smartLearningFocusMissingField(state.activity), true);
  assert.deepEqual(visible(), ['f4']);
  all('.slf-nav button')[1].click();
  assert.equal(visible().length, 12);
  for (const field of all('fieldset').slice(3)) {
    const choice = field.querySelectorAll('input')[2];
    choice.checked = true;
    trigger(choice, 'change');
  }
  assert.equal(read().missing, '');
  assert.equal(one('.sl-fields').dataset.complete, 'true');
  assert.equal(state.activity.status, 'active');
  all('.slf-steps button')[0].click();
  assert.deepEqual(visible(), ['f1']);
  const choices = all('[data-field-id=f1] input');
  choices[0].checked = false; choices[1].checked = true; trigger(choices[1], 'change');
  assert.equal(read().responses.f1, 1);
  assert.equal(read().responses.f12, 2);
  assert.equal(one('.slf-progress').textContent.includes('已答 12'), true);
});

test('七类问题组合，首项索引 0、复用分类、选填、即时读取与重绘恢复', () => {
  const { app, state, render, read, one, all, trigger, runTimers } = setup();
  assert.deepEqual(read().responses, { stance: null, proof: [], argument: [], sort: [null, null, null], confidence: null, title: '', explanation: '' });
  assert.equal(read().missing, '作者的态度');
  const first = one('[data-kind="single"] input');
  first.checked = true;
  trigger(first, 'input'); trigger(first, 'change'); runTimers();
  assert.equal(state.calls, 1);
  assert.equal(state.activity.responses.stance, 0);
  assert.equal(read().missing, '哪些句子提供了证据');
  const checks = all('input[type=checkbox]');
  checks[0].checked = checks[2].checked = true;
  assert.equal(read().missing, '重构论证');
  one('.slf-confirm').click();
  assert.equal(read().missing, '将词语分类');
  const selects = all('select');
  selects[0].options[1].selected = true;
  trigger(selects[0], 'change');
  assert.deepEqual(state.activity.responses.sort, [0, null, null]);
  assert.match(read().answer, /tree → 未选择/);
  selects[1].options[2].selected = true;
  selects[2].options[1].selected = true;
  assert.equal(read().missing, '有多大把握');
  one('[data-kind=scale] input').checked = true;
  assert.equal(read().missing, '起个标题');
  one('.slf-write').value = '   ';
  assert.equal(read().missing, '起个标题');
  one('.slf-write').value = 'Costs are falling';
  assert.equal(read().missing, '');
  one('textarea').value = '逻辑\n和证据';
  trigger(one('textarea'), 'input');
  assert.equal(read().responses.explanation, '逻辑\n和证据');
  assert.equal(state.calls, 3);
  runTimers();
  assert.equal(state.calls, 4);
  const expected = read();
  assert.deepEqual(expected.responses, {
    stance: 0, proof: [0, 2], argument: [0, 1, 2], sort: [0, 1, 0],
    confidence: 0, title: 'Costs are falling', explanation: '逻辑\n和证据'
  });
  assert.match(expected.answer, /作者的态度\n支持/);
  assert.match(expected.answer, /It worked\.、Costs fell\./);
  assert.match(expected.answer, /run → 动词\ntree → 名词\nsee → 动词/);
  assert.equal(state.activity.draft, expected.answer);
  render(); render();
  assert.equal(all('.sl-fields').length, 1);
  assert.deepEqual(read(), expected);
  assert.equal(one('textarea').value, '逻辑\n和证据');
  one('textarea').value = '';
  trigger(one('textarea'), 'change');
  assert.equal(state.calls, 5);
  assert.equal(state.activity.responses.explanation, '');
  assert.equal(typeof app.registerAction, 'undefined');
});

test('排序可以点按、键盘移动或确认原顺序，保留输入的原始索引', () => {
  const { state, one, all, read, trigger, render } = setup({ fields: [fields[2]] });
  assert.equal(one('.slf-up').disabled, true);
  assert.equal(all('.slf-down').at(-1).disabled, true);
  one('.slf-down').click();
  assert.deepEqual(read().responses.argument, [1, 0, 2]);
  assert.equal(one('.slf-confirm').hidden, true);
  assert.equal(trigger(all('.slf-grip')[1], 'keydown', { key: 'ArrowDown' }), false);
  assert.deepEqual(read().responses.argument, [1, 2, 0]);
  assert.match(read().answer, /1\. 提出问题\n2\. 给出依据\n3\. 得出结论/);
  assert.equal(state.calls, 2);
  render();
  trigger(all('.slf-grip')[2], 'keydown', { key: 'Home' });
  assert.deepEqual(state.activity.responses.argument, [0, 1, 2]);
  trigger(one('.slf-grip'), 'keydown', { key: 'ArrowUp' });
  assert.equal(state.calls, 3);
  trigger(one('.slf-grip'), 'keydown', { key: 'End' });
  trigger(all('.slf-grip')[2], 'keydown', { key: 'ArrowUp' });
  assert.deepEqual(state.activity.responses.argument, [1, 0, 2]);
});

test('提交时才聚焦漏答行，长配对选项可见全文，选填量表能清空', () => {
  const full = 'The figures show a meaningful reduction in the cost of transporting rice.';
  const { app, state, read, trigger, one, all } = setup({
    fields: [
      { kind: 'scale', label: '自评', optional: true },
      { kind: 'match', label: '按论点选择证据', items: ['甲', '乙'], options: [full, 'Other'] }
    ],
    responses: { f2: [0, null] }
  });
  let focus = 0, scrolled = 0;
  const second = all('select')[1];
  second.focus = () => { focus++; };
  second.scrollIntoView = () => { scrolled++; };
  assert.equal(one('.slf-pair-key li').textContent, 'A · ' + full);
  assert.equal(second.options[1].value, '0');
  assert.equal(read().missing, '按论点选择证据');
  assert.equal(focus, 0);
  assert.equal(app.smartLearningFocusMissingField(state.activity), true);
  assert.equal(focus, 1);
  assert.equal(scrolled, 1);
  second.options[2].selected = true;
  assert.equal(app.smartLearningFocusMissingField(state.activity), false);
  one('input').checked = true;
  trigger(one('input'), 'change');
  assert.equal(one('.slf-clear').hidden, false);
  assert.equal(read().responses.f1, 0);
  one('.slf-clear').click();
  assert.equal(one('.slf-clear').hidden, true);
  assert.equal(state.activity.responses.f1, null);
  assert.equal(state.activity.draft, '2. 按论点选择证据\n甲 → ' + full + '\n乙 → Other');
});

test('触摸拖动仅在放手时保存，取消、其他手指和丢失捕获不会提交', () => {
  const { state, one, all, read, trigger } = setup({ fields: [fields[2]] });
  const list = one('.slf-order');
  list.setPointerCapture = id => assert.equal(id, 9);
  all('.slf-row').forEach((row, i) => { row.getBoundingClientRect = () => ({ top: i * 50, height: 50 }); });
  const touch = { pointerId: 9, isPrimary: true, pointerType: 'touch', button: 0 };
  for (const event of ['pointercancel', 'lostpointercapture', 'pointerup']) {
    trigger(one('.slf-grip'), 'pointerdown', touch);
    trigger(list, 'pointermove', { ...touch, clientY: 138 });
    assert.equal(all('.slf-row')[2].classList.contains('is-after'), true);
    trigger(list, 'pointerup', { ...touch, pointerId: 8 });
    assert.deepEqual(read().responses.argument, []);
    trigger(list, event, touch);
    assert.equal(one('.is-dragging,.is-after'), null);
  }
  assert.deepEqual(state.activity.responses.argument, [1, 2, 0]);
  assert.equal(state.calls, 1);
});

test('提交锁定，反馈只回顾实际作答，忽略损坏的答案和 DOM 修改', () => {
  const { state, read, render, one, all, card, trigger } = setup({
    status: 'submitted',
    responses: { stance: 0, proof: [1, 1, 8, null], argument: [2, 2, 0], sort: [1, '0', 10], confidence: false, title: '作品' }
  });
  assert.ok(all('input,textarea,select').every(el => el.disabled));
  assert.equal(one('button'), null);
  one('.slf-write').value = '篡改';
  trigger(one('.slf-write'), 'change');
  const saved = read();
  assert.deepEqual(saved.responses, {
    stance: 0, proof: [1], argument: [], sort: [1, null, null], confidence: null, title: '作品', explanation: ''
  });
  assert.equal(saved.missing, '重构论证');
  state.activity.status = 'feedback';
  render();
  assert.equal(one('input,textarea,button,select'), null);
  assert.match(card.textContent, /支持/);
  assert.doesNotMatch(card.textContent, /保留|篡改|Costs fell/);
  assert.deepEqual(read(), saved);
  assert.equal(state.calls, 0);
});

test('跨活动、跨目标、跨用户及重绘后的旧控件都不能更新其他草稿', () => {
  for (const update of [
    state => { state.activity.id = 'a2'; },
    state => { state.activity.goalKey = '阅读'; },
    state => { state.owner = 'two'; },
    state => { state.revision++; },
    state => { state.activity.status = 'submitted'; },
    state => { state.activity.fields = [{ ...fields[5], label: '新内容' }]; }
  ]) {
    const { state, read, trigger, one, runTimers } = setup({ fields: [fields[5]], responses: { title: '初稿' } });
    const old = one('input');
    old.value = '旧活动中正在输入';
    trigger(old, 'input');
    update(state);
    runTimers();
    trigger(old, 'change');
    assert.equal(state.calls, 0);
    assert.equal(read().responses.title, '初稿');
  }
  const { state, trigger, one, render, runTimers } = setup();
  const old = one('.slf-write');
  trigger(old, 'input');
  render();
  runTimers();
  trigger(old, 'change');
  assert.equal(state.calls, 0);
});

const highlight = { id: 'proof', kind: 'highlight', label: '划出依据', passage: 'One day, one\nchild’s well-kept book. 你好！' };
const mark = { id: 'marks', kind: 'markWords', label: '选出目标词', passage: 'She saw a cat and a dog.' };
const gaps = {
  id: 'g', kind: 'gaps', label: '完成句子', passage: 'They st[[1]] [[2]] the [[3]].',
  choices: [null, ['at', 'in'], null], maxWords: 2
};
const table = {
  id: 't', kind: 'table', label: '补全记录', columns: ['Place', 'When', 'People'],
  rows: [['[[1]]', 'Jan [[2]]', '80'], ['York', 'March', '[[3]] to [[4]]']],
  choices: [['London', 'Bath'], null, null, null], maxWords: 1
};
const insert = { id: 'i', kind: 'insert', label: '选择位置', sentence: 'Then it rained.', passage: 'It was dry. [[1]] It got wet. [[2]]' };
const build = { id: 'b', kind: 'build', label: '组句', items: ['Had', 'he', 'had', 'tea', 'an', 'tea'], minimum: 4 };
const dictation = { id: 'd', kind: 'dictation', label: '写下原句' };

test('七个考试控件可反复净化并保持结构，拒绝破损的编号、选项和表格', () => {
  const { app } = setup();
  const normalize = fields => structuredClone(app.smartLearningNormalizeFields(fields));
  const valid = [highlight, mark, gaps, table, insert, build, dictation];
  const saved = normalize(valid.map(item => ({ ...item, answer: 'hidden', action: 'unsafe' })));
  assert.deepEqual(saved, valid);
  assert.deepEqual(normalize(saved), valid);
  const shared = normalize([{ ...gaps, passage: '[[1]] or [[2]]', choices: undefined, options: ['a', 'b'] }]);
  assert.deepEqual(shared[0].choices, [['a', 'b'], ['a', 'b']]);
  assert.deepEqual(normalize(shared), shared);
  for (const bad of [
    { ...highlight, passage: '!? (' }, { ...mark, passage: 'word '.repeat(1201) },
    { ...insert, passage: '[[1]]' }, { ...insert, sentence: 'a'.repeat(601) },
    { ...build, minimum: 7 }, { ...build, items: ['a', {}] }, { ...build, items: ['a', 'b'.repeat(151)] },
    { ...gaps, choices: [null] }, { ...gaps, choices: [null, ['yes', 'yes'], null] }, { ...gaps, maxWords: 80 },
    ...['[[0]]', '[[1]][[1]]', '[[1]][[03]]', '[[01]]', '[[[1]]]', '[[1]] [[ bad ]]', '[[2]] [[1]]',
      '[[1]] [[3]]', '[[1]] ]]', Array.from({ length: 17 }, (_, i) => '[[' + (i + 1) + ']]').join(' ')].map(passage =>
      ({ ...gaps, passage, choices: undefined })),
    { ...table, columns: ['A', 'B'] }, { ...table, columns: ['A', '[[1]]', 'C'] }, { ...table, rows: [] },
    { ...table, rows: [[null, '', '[[1]]']] }, { ...table, columns: ['A', 'B', 'C'.repeat(81)] },
    { ...table, rows: [['[[1]]', '[[2]]', '[[3]]'], ['[[4]]', 'x'.repeat(401), '']] },
    { ...table, rows: [['[[1]]', '[[2]]', '[[3]]'], ['[[4]]', 'x', ''], ...Array(11).fill(['x', 'y', 'z'])] },
    { ...table, rows: [['[[1]]', '[[2', ']]'], ['[[3]]', '[[4]]', '']] }
  ]) assert.deepEqual(normalize([bad]), [], bad.kind + ': ' + bad.passage);
});

test('篇章选段保留原文换行、词内连字符及重复词位置，触摸两端、键盘和草稿恢复可交替使用', () => {
  const { state, trigger, one, all, read, render } = setup({ fields: [highlight] });
  const word = i => all('.slx-word')[i];
  assert.equal(one('.slx-passage').textContent, highlight.passage);
  assert.deepEqual(all('.slx-word').map(x => x.textContent), ['One', 'day', 'one', 'child’s', 'well-kept', 'book', '你', '好']);
  const tap = i => {
    const event = { pointerType: 'touch', pointerId: 3, button: 0, isPrimary: true };
    trigger(word(i), 'pointerdown', event);
    trigger(word(i), 'pointerup', event);
    word(i).click();
  };
  tap(4); tap(2);
  assert.deepEqual(read().responses.proof, [2, 4]);
  assert.equal(one('.slx-output').textContent, 'one\nchild’s well-kept');
  assert.equal(state.calls, 2);
  const stale = word(5);
  render();
  stale.click();
  assert.equal(state.calls, 2);
  assert.deepEqual(all('[aria-selected=true]').map(x => x.dataset.token), ['2', '3', '4']);
  const area = one('.slx-passage');
  const key = key => assert.equal(trigger(area, 'keydown', { key }), false);
  key('Home'); key(' '); key('ArrowRight'); key('Enter');
  assert.deepEqual(read().responses.proof, [0, 1]);
  key('Escape');
  assert.equal(read().missing, highlight.label);
  key('End');
  trigger(area, 'keydown', { key: 'ArrowLeft', shiftKey: true });
  assert.equal(area.getAttribute('aria-activedescendant'), word(6).id);
  assert.equal(one('.slx-output').textContent, '你好');
  one('.slx-bar button').click();
  assert.deepEqual(state.activity.responses.proof, []);
});

test('共享材料只在同一篇章已经可见时隐藏，下一题、刷新和回看全部保持上下文', () => {
  const { app, card, all, one, state, render } = setup({
    layout: 'steps', fields: [highlight, fields[0]], material: highlight.passage
  });
  const material = app.document.createElement('div');
  material.className = 'sl-activity-material';
  material.textContent = highlight.passage;
  card.prepend(material);
  render();
  assert.equal(material.hidden, true);
  one('.slx-word').click();
  all('.slf-steps button')[1].click();
  assert.equal(material.hidden, false);
  assert.equal(one('[data-kind=highlight]').hidden, true);
  render();
  assert.equal(material.hidden, false);
  all('.slf-nav button')[1].click();
  assert.equal(material.hidden, true);
  assert.equal(one('[data-kind=highlight]').hidden, false);
  all('.slf-nav button')[1].click();
  assert.equal(material.hidden, false);
  state.activity.fields = [highlight, fields[0]];
  material.textContent = 'Different shared passage.';
  render();
  all('.slf-steps button')[0].click();
  assert.equal(material.hidden, false);
});

test('鼠标拖选只在松手时保存，取消和丢失捕获不会替换已有答案，非连续标词可整段加选或移除', () => {
  for (const field of [highlight, mark]) {
    const { state, trigger, one, all, read } = setup({ fields: [field] });
    const words = all('.slx-word');
    const mouse = { pointerType: 'mouse', pointerId: 1, button: 0, buttons: 1, isPrimary: true };
    for (const end of ['pointercancel', 'lostpointercapture', 'pointerup']) {
      trigger(words[3], 'pointerdown', mouse);
      trigger(words[1], 'pointermove', mouse);
      assert.deepEqual(read().responses[field.id], []);
      assert.deepEqual(all('.is-selected').map(x => x.dataset.token), ['1', '2', '3']);
      trigger(words[1], 'pointerup', { ...mouse, pointerId: 2 });
      assert.equal(state.calls, 0);
      trigger(words[1], end, mouse);
    }
    words[1].click(); // Browser-generated click after a completed drag.
    assert.equal(state.calls, 1);
    if (field === highlight) {
      assert.deepEqual(read().responses.proof, [1, 3]);
      assert.equal(one('.slx-output').textContent, 'day, one\nchild’s');
    } else {
      assert.deepEqual(read().responses.marks, [1, 2, 3]);
      words[5].click();
      assert.deepEqual(read().responses.marks, [1, 2, 3, 5]);
      one('.slx-help button').click();
      words[2].click(); words[1].click();
      assert.deepEqual(read().responses.marks, [3, 5]);
      assert.match(read().answer, /cat（第 4 词）.*a（第 6 词）/);
    }
  }
});

test('行内填空在原处补词，选项和自由输入共存，部分作答不显示完成，超过词数定位对应输入框', () => {
  const { app, state, trigger, one, all, render, read, runTimers } = setup({
    fields: [gaps, { ...fields[0], optional: true }], layout: 'steps'
  });
  const [first, select, last] = all('.slx-entry');
  assert.equal(first.parentNode.previousSibling.textContent, 'They st');
  first.value = 'ayed';
  trigger(first, 'input');
  assert.equal(one('.sl-fields').dataset.complete, 'false');
  assert.match(read().missing, /第 2 空/);
  assert.equal(one('.slf-steps button').dataset.done, 'false');
  select.options[1].selected = true;
  trigger(select, 'change');
  last.value = 'my other home';
  trigger(last, 'input');
  runTimers();
  assert.equal(last.getAttribute('aria-invalid'), 'true');
  assert.match(read().missing, /第 3 空最多 2 个词/);
  let focused = false;
  last.focus = () => { focused = true; };
  app.smartLearningFocusMissingField(state.activity);
  assert.ok(focused);
  last.value = 'well-known doctor’s';
  trigger(last, 'input'); runTimers();
  assert.equal(last.getAttribute('aria-invalid'), 'false');
  assert.equal(read().missing, '');
  assert.equal(one('.sl-fields').dataset.complete, 'true');
  assert.deepEqual(state.activity.responses.g, ['ayed', 'at', 'well-known doctor’s']);
  render();
  assert.deepEqual(read().responses.g, state.activity.responses.g);
  state.activity.status = 'feedback';
  render();
  assert.equal(one('.slx-inline').textContent, 'They stayed at the well-known doctor’s.');
  assert.equal(one('.slx-entry'), null);
});

test('表格保持行列、跨行连续编号、可访问列名和真实提交内容，支持空位校验、横向定位和回看', () => {
  const { state, app, one, all, read, render, trigger, card } = setup({ fields: [table] });
  assert.equal(one('.slx-scroll').getAttribute('role'), 'region');
  assert.equal(all('th[scope=col]').length, 3);
  assert.equal(all('tbody tr').length, 2);
  assert.equal(all('td').length, 6);
  assert.equal(all('td')[5].querySelectorAll('input').length, 2);
  const [select, ...inputs] = all('.slx-entry');
  assert.equal(select.getAttribute('aria-label'), '第 1 空 · Place');
  select.options[2].selected = true; trigger(select, 'change');
  const [date, low, high] = inputs;
  date.value = '7'; low.value = '10';
  let scrolled;
  high.scrollIntoView = options => { scrolled = options.inline; };
  assert.ok(app.smartLearningFocusMissingField(state.activity));
  assert.equal(scrolled, 'nearest');
  high.value = '20'; trigger(high, 'change');
  assert.deepEqual(read().responses.t, ['Bath', '7', '10', '20']);
  assert.equal(read().missing, '');
  render();
  assert.equal(one('select').value, 'Bath');
  state.activity.status = 'submitted';
  render();
  assert.ok(all('.slx-entry').every(entry => entry.disabled));
  one('input').value = 'forged'; trigger(one('input'), 'change');
  assert.equal(read().responses.t[1], '7');
  state.activity.status = 'feedback';
  render(); render();
  assert.equal(all('table').length, 1);
  assert.equal(all('td')[5].textContent, '10 to 20');
  assert.doesNotMatch(card.textContent, /London|forged/);
  assert.equal(one('input, select, button'), null);
});

test('组句允许多余和重复词块，插句预览只留在选中位置，清除、换位和反馈不重复', () => {
  const { state, one, all, read, render } = setup({ fields: [build, insert] });
  const pool = all('.slx-bank button');
  for (const i of [0, 1, 2]) pool[i].click();
  assert.equal(read().missing, build.label);
  pool[5].click();
  assert.equal(read().missing, insert.label);
  assert.deepEqual(read().responses.b, [0, 1, 2, 5]);
  all('.slx-built button')[3].click();
  assert.equal(pool[5].disabled, false);
  pool[3].click();
  assert.deepEqual(read().responses.b, [0, 1, 2, 3]);
  const [first, second] = all('.slx-slot');
  first.click(); second.click();
  assert.equal(first.textContent, '1');
  assert.equal(second.textContent, insert.sentence);
  assert.equal(read().responses.i, 2);
  second.click(); assert.equal(read().responses.i, null);
  first.click();
  render();
  assert.equal(read().missing, '');
  assert.match(read().answer, /Had he had tea/);
  assert.equal(one('.slx-slot').getAttribute('aria-pressed'), 'true');
  state.activity.status = 'feedback';
  render(); render();
  assert.equal(all('.slx-reviewed[data-empty=false]').length, 1);
  assert.equal(one('.slx-inline').textContent, 'It was dry. Then it rained. It got wet. 〔2〕');
  assert.equal(one('button'), null);
});

test('听写原稿不会进入作答页，关掉自动拼写，交卷后逐词核对，反复重绘只保留一份对照', () => {
  const audio = { role: 'stimulus', text: 'We are going home today.' };
  const { state, app, trigger, one, all, card, read, render, runTimers } = setup({ fields: [dictation], audio });
  const input = one('textarea');
  assert.equal(input.getAttribute('spellcheck'), 'false');
  for (const attr of ['autocorrect', 'autocapitalize', 'autocomplete']) assert.equal(input.getAttribute(attr), 'off');
  assert.ok(!card.outerHTML.includes(audio.text));
  input.value = 'We were going home.';
  trigger(input, 'input'); runTimers();
  assert.equal(state.activity.responses.d, input.value);
  assert.equal(app.smartLearningListeningResult(state.activity), null);
  state.activity.audioHeard = true;
  const verdict = app.smartLearningListeningResult(state.activity);
  assert.equal(verdict.verdict, 'partial');
  assert.equal(verdict.score, null);
  assert.deepEqual(Array.from(verdict.listeningExample.issues, row => row.kind), ['replace', 'missing']);
  state.activity.status = 'submitted';
  render();
  assert.ok(one('textarea').disabled);
  assert.equal(one('.sl-dict-comparison'), null);
  assert.ok(!card.outerHTML.includes(audio.text));
  state.activity.status = 'feedback';
  state.activity.feedback = { fieldFeedback: [{ id: 'd', verdict: 'partial', comment: '留意动词。' }] };
  render(); render();
  assert.equal(all('.sl-dict-comparison').length, 1);
  assert.equal(one('.sl-dict-replace del').textContent, 'were');
  assert.equal(one('.sl-dict-replace ins').textContent, 'are');
  assert.equal(one('.sl-dict-missing ins').textContent, 'today');
  assert.equal(all('.slf-comment').length, 1);
  assert.equal(read().responses.d, input.value);
  assert.equal(one('input, textarea, select, button'), null);
  state.activity.responses.d = 'WE ARE GOING HOME TODAY';
  assert.equal(app.smartLearningListeningResult(state.activity).verdict, 'secure');
  state.activity.transcriptRevealed = true;
  assert.equal(app.smartLearningListeningResult(state.activity).abilityEvidence.length, 0);
});

test('听写、跟读与标错检查可见题干、诊断说明、提示、插句、表格和嵌套选项，不把私有参考答案当成泄露', () => {
  const { app } = setup();
  const script = 'We chose the red book.';
  const leak = '例句 WE CHOSE   THE RED BOOK!';
  const audio = { role: 'stimulus', text: script };
  const base = { audio, fields: [dictation], answer: script, rubric: [script] };
  const issue = extra => app.smartLearningExamIssue({ ...base, ...extra });
  assert.equal(issue({}), '');
  assert.ok(issue({ audio: { role: 'example', text: script } }));
  assert.ok(issue({ fields: [dictation, dictation] }));
  assert.ok(issue({ audio: { role: 'stimulus', text: 'a'.repeat(1601) } }));
  for (const prop of ['title', 'material', 'prompt', 'instructions', 'success', 'diagnosticReason', 'diagnosticImpact',
    'diagnosticMethod', 'diagnosticDimensions', 'hints']) {
    assert.match(issue({ [prop]: ['hints', 'diagnosticDimensions'].includes(prop) ? [leak] : leak }), /隐藏/, prop);
  }
  for (const field of [{ ...insert, sentence: leak }, { ...highlight, passage: leak }, { ...build, items: ['a', leak] },
    { ...gaps, choices: [null, ['x', leak], null] }, { ...table, columns: ['a', leak] }, { ...table, rows: [[leak, '[[1]]']] },
    { ...fields[0], options: ['a', leak] }, { ...fields[5], placeholder: leak }]) {
    assert.match(issue({ fields: [dictation, field] }), /隐藏/, field.kind);
    assert.match(issue({ fields: [field] }), /隐藏/, field.kind);
  }
  assert.match(issue({ fields: [{ ...table, rows: [['We chose', 'the red book', '[[1]]']] }] }), /隐藏/);
  assert.equal(issue({ audio: { ...audio, text: 'Go.' }, prompt: 'Your goal' }), '');
  const repeat = { audio, speech: { listenRepeat: true, references: [script] } };
  assert.equal(app.smartLearningExamIssue(repeat), '');
  assert.ok(app.smartLearningExamIssue({ ...repeat, hints: [leak] }));
  assert.ok(app.smartLearningExamIssue({ audio }, repeat));
  assert.ok(app.smartLearningExamIssue({ ...repeat, speech: { listenRepeat: true, references: ['different'] } }));
});

test('听音找错按实际词位区分命中、漏选与误选，无效文本、普通标词和混合练习不套用单题评分', () => {
  const field = { ...mark, compareAudio: true };
  const audio = { role: 'stimulus', text: 'She saw a mouse and a bird.' };
  const { app, state, all, render } = setup({ fields: [field], audio, audioHeard: true });
  assert.equal(app.smartLearningExamIssue(state.activity), '');
  assert.ok(app.smartLearningExamIssue({ ...state.activity, audio: { ...audio, text: mark.passage } }));
  assert.ok(app.smartLearningExamIssue({ ...state.activity, audio: { ...audio, text: 'She saw a mouse.' } }));
  const grade = extra => app.smartLearningListeningResult({ ...state.activity, ...extra });
  const words = all('.slx-word');
  words[3].click(); words[5].click();
  const result = grade({});
  assert.equal(result.verdict, 'partial');
  assert.match(result.correction, /第 4 词 cat → mouse/);
  assert.match(result.correction, /漏选 第 7 词 dog → bird/);
  assert.match(result.correction, /误选第 6 词 a/);
  words[5].click(); words[6].click();
  assert.equal(grade({}).verdict, 'secure');
  assert.equal(grade({ fields: [mark] }), null);
  assert.equal(grade({ fields: [field, highlight] }), null);
  assert.equal(grade({ audioHeard: false }), null);
  assert.equal(grade({ responses: { marks: [999, -1, '3'] } }), null);
  state.activity.status = 'feedback';
  render(); render();
  assert.deepEqual(all('.is-selected').map(item => item.textContent), ['cat', 'dog']);
  assert.equal(all('.slx-passage').length, 1);
  assert.equal(all('.slx-tool').length, 0);
});

test('非法旧作答不越界，选填可不答但填写后仍受词数与组词下限约束，所有候选句均按纯文本显示', () => {
  const payload = '<img src=x onerror=alert(123)> This sentence is very long.';
  const { one, all, app, read, card, trigger, state } = setup({
    fields: [highlight, mark, { ...gaps, optional: true }, { ...build, optional: true }, insert,
      { ...gaps, id: 'long', passage: 'This [[1]] here.', choices: [['short', payload]] }],
    responses: { proof: [1, 0], marks: [3, '3', 5, 3, -1], g: [null, 'no', {}], b: [99], i: -1 }
  });
  assert.deepEqual(read().responses, { proof: [], marks: [3, 5], g: ['', '', ''], b: [], i: null, long: [''] });
  const saved = app.smartLearningNormalizeFields(state.activity.fields);
  assert.equal(app.smartLearningFieldMissing(saved[2], ['', '', '']), false);
  assert.equal(app.smartLearningFieldMissing(saved[2], ['I am here', '', '']), true);
  assert.equal(app.smartLearningFieldMissing(saved[3], []), false);
  assert.equal(app.smartLearningFieldMissing(saved[3], [0]), true);
  assert.equal(one('img, script, [onerror]'), null);
  const option = all('select')[1];
  option.options[2].selected = true; trigger(option, 'change');
  assert.equal(one('.slx-preview').textContent, payload);
  assert.equal(read().responses.long[0], payload);
  assert.ok(card.textContent.includes(payload));
  assert.equal(one('img, script, [onerror]'), null);
});
