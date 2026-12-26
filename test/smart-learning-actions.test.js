'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { makeTutorHarness } = require('./learning-harness');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const bank = { window: {} };
for (const file of ['shanghai-practice-bank', 'shanghai-2027-exam']) {
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../js/' + file + '.js'), 'utf8'), bank);
}
const profile = { goal: '上海高考英语达到 135 分' };

function panel() {
  const { context: app, values } = makeTutorHarness();
  const { document, window } = parseHTML(html);
  const create = document.createElement.bind(document);
  const ai = document.getElementById('smartLearningArea');
  assert.ok(ai);
  const find = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  document.createElement = (name, opts) => {
    const el = create(name, opts);
    if (name === 'dialog') {
      el.showModal = () => { el.open = true; };
      el.close = () => { el.open = false; };
    }
    return el;
  };
  // Linkedom select.value has a getter only, unlike a browser select.
  for (const select of all('#smartLearningWebProvider, #smartLearningAnalysisOptions select'))
    Object.defineProperty(select, 'value', { value: select.value || '', writable: true });
  const timers = new Set();
  app.setInterval = fn => { timers.add(fn); return fn; };
  app.clearInterval = fn => timers.delete(fn);
  app.document = document;
  app.window = bank.window;
  app.esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const source = fs.readFileSync(path.join(__dirname, '../js/app/39-question-banks.js'), 'utf8');
  vm.runInContext(source.slice(source.indexOf('const EXAM_IMAGE_MARKER'), source.indexOf('async function importedExamImageUrls')), app);
  values.set('smartLearningProfile', profile);
  for (const eventName of ['click', 'change']) document.addEventListener(eventName, event => {
    const target = event.target.closest('[data-action]');
    const handler = target && app.actions[target.dataset.action];
    if (handler) handler.call(target, event);
  });
  return { app, values, document, window, find, all, timers };
}

test('live execution panel can be opened while working, resized, closed and revisited from the reply', () => {
  const { app, find, all, timers, window, document } = panel();
  const run = app.smartLearningBeginRun();
  const done = app.smartLearningStartStep(run, 'model');
  const pending = '#smartLearningActionStream ';
  assert.equal(timers.size, 1);
  assert.ok(find(pending + '.sl-act-body').hidden);
  find(pending + '.sl-act-toggle').click();
  assert.equal(find(pending + '.sl-act-toggle').getAttribute('aria-expanded'), 'true');
  assert.ok(find(pending + '[data-state=running]'));
  done({ toolCalls: [{ function: { name: 'search_question_bank', arguments: 'hidden' } }] });
  const step = app.smartLearningStartStep(run, 'search_question_bank', { mode: 'regex', type: 'reading', fields: ['passage'], query: 'NEVER_SHOW' });
  assert.equal(all(pending + 'li').length, 2);
  assert.match(find(pending + 'ol').textContent, /正则表达式.*阅读理解.*原文/);
  find(pending + '.sl-act-full').click();
  assert.ok(find('dialog.sl-act-dialog').open);
  for (let i = 0; i < 5; i++) find('dialog [aria-label="放大文字"]').click();
  assert.equal(find('dialog [aria-label="放大文字"]').disabled, true);
  assert.equal(find('dialog [aria-label="恢复默认字号"]').textContent, '160%');
  assert.equal(find('dialog ol').style.fontSize, '22.4px');
  step({ passages: [{ material: 'NEVER_SHOW' }], total: 42 });
  assert.ok(!find('dialog').textContent.includes('NEVER_SHOW'));
  assert.match(find('dialog').textContent, /匹配 42 篇/);
  const receipt = app.smartLearningEndRun(run, 'done');
  assert.equal(timers.size, 0);
  assert.ok(find('#smartLearningActionStream').hidden);
  assert.ok(find('dialog [data-action="smart-learning-cancel-request"]').hidden);
  assert.equal(all('dialog [data-state=done]').length, 2);
  find('dialog').dispatchEvent(new window.Event('cancel', { cancelable: true }));
  assert.ok(!find('dialog.sl-act-dialog'));
  const bubble = document.createElement('div');
  document.body.append(bubble);
  app.smartLearningRenderTrace({ id: 'sample', ...receipt }, bubble);
  assert.ok(bubble.querySelector('.sl-act-body').hidden);
  bubble.querySelector('.sl-act-toggle').click();
  assert.equal(bubble.querySelectorAll('li').length, 2);
  bubble.querySelector('.sl-act-full').click();
  find('dialog [aria-label="恢复默认字号"]').click();
  assert.equal(app.smartLearningActionPrefs().zoom, 100);
  find('dialog .sl-act-top button').click();
  assert.ok(!find('dialog.sl-act-dialog'));
});

test('a live run can be hidden and restored, and stop/late completion cannot change a stopped step', () => {
  const { app, find, timers, values } = panel();
  const run = app.smartLearningBeginRun();
  const done = app.smartLearningStartStep(run, 'extract_webpage');
  const toggle = find('#smartLearningActionsToggle');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(timers.size, 0);
  assert.ok(find('#smartLearningActionStream').hidden);
  toggle.click();
  assert.ok(!find('#smartLearningActionStream').hidden);
  find('#smartLearningActionStream .sl-act-full').click();
  find('dialog [data-action="smart-learning-cancel-request"]').click();
  done({ text: 'Do not show' });
  assert.equal(run.status, 'stopped');
  assert.equal(run.steps[0].state, 'stopped');
  assert.equal(timers.size, 0);
  assert.match(find('dialog').textContent, /已停止/);
  assert.ok(!values.get('smartLearningEvidenceLog'));
  app.smartLearningHandleAccountChange();
  assert.ok(find('#smartLearningActionStream').hidden);
  assert.equal(find('dialog.sl-act-dialog'), null);
});

test('web citations are real anchors with distinct read states, never raw HTML or unknown links', () => {
  const { app, find, document, window, all } = panel();
  app.smartLearningRenderWebOptions();
  const select = find('#smartLearningWebProvider');
  select.value = 'brave';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(find('#smartLearningWebSummary').textContent, 'Brave');
  const checkbox = find('#smartLearningWebEnabled');
  checkbox.checked = false;
  checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(select.disabled, true);
  assert.equal(find('#smartLearningWebSummary').textContent, '已关闭');
  const row = { citations: [{ title: '<i>Good</i>', url: 'https://www.w3.org/', read: true }, { title: 'blank', url: 'file://a' },
    { title: 'Introduction', url: 'https://developer.mozilla.org/en-US/', read: false }] };
  app.smartLearningRenderCitations(row, document.body);
  assert.equal(all('.sl-web-citations a').length, 2);
  assert.equal(find('.sl-web-citations a').getAttribute('rel'), 'noopener noreferrer nofollow');
  assert.equal(find('.sl-web-citations i'), null);
  assert.match(find('.sl-web-citations').textContent, /已读取正文.*仅搜索摘要/);
});

test('the paper reader keeps original images, non-consecutive question labels and choices until marking', () => {
  const { app, find, all, values, document, window } = panel();
  const item = app.smartLearningPassages('reading').find(row => row.questions.some(q => q.options[0].includes('exam-image')));
  const imageQuestion = item.questions.find(q => q.options[0].includes('exam-image'));
  const other = item.questions.find(q => Math.abs(q.number - imageQuestion.number) > 1);
  const task = app.smartLearningNewOriginal(item, [imageQuestion, other], {}, profile);
  values.set('smartLearningActiveActivity', task);
  const card = document.createElement('article');
  find('#smartLearningActivityHost').append(card);
  app.smartLearningRenderFields(task, card);
  assert.deepEqual(all('.slf-steps button').map(b => b.textContent), [imageQuestion, other].map(q => String(q.number)));
  assert.ok(all('.slf-choice img').length >= 4);
  assert.ok(!card.textContent.includes('exam-image:') && !card.textContent.includes('题库答案'));
  const option = all('input[type=radio]').find(node => node.closest('.slf-choice'));
  option.checked = true;
  option.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(app.smartLearningReadFields(task).responses['q' + imageQuestion.number], 0);
  card.querySelector('.slf-nav .sl-primary').click();
  assert.equal(card.querySelector('.slf-item:not([hidden])').dataset.fieldId, 'q' + other.number);
});

test('blank markers navigate to the requested slot and retain the student choice', () => {
  const { app, find, all, values, document } = panel();
  const item = app.smartLearningPassages('eleven-ten')[0];
  const activity = app.smartLearningNewOriginal(item, item.questions, {}, profile);
  values.set('smartLearningActiveActivity', activity);
  const card = document.createElement('article'), material = document.createElement('div');
  card.className = 'sl-activity-card';
  material.className = 'sl-activity-material';
  find('#smartLearningActivityHost').append(card);
  card.append(material);
  app.smartLearningPaperMaterial(activity, material);
  app.smartLearningRenderFields(activity, card);
  assert.equal(all('.sl-paper-slot').length, 10);
  find('.sl-paper-slot[data-slot="7"]').click();
  assert.equal(find('.slf-item:not([hidden])').dataset.fieldId, 'q7');
  assert.equal(find('.sl-paper-slot[aria-current=step]').dataset.slot, '7');
});

test('a tutor exercise shows only the optional credit the tutor wrote, including when reusing a complete text', () => {
  const { app, find, all, values } = panel();
  const item = app.smartLearningPassages('reading').find(row => row.material.length > 2800 && !row.material.includes('[[exam-'));
  const agent = app.smartLearningAgentState();
  agent.passages.set(item.id, item);
  const prompt = '概括文中的因果关系。';
  const credit = '练习借鉴了' + item.paper + '的阅读思路。';
  for (const instructions of ['', credit]) {
    const exercise = app.smartLearningCreateTutorActivity({ materialPassageId: item.id, instructions, prompt }, profile, { agent });
    values.set('smartLearningActiveActivity', exercise);
    app.smartLearningRenderActivity(exercise);
    const card = find('#smartLearningActivityHost .sl-activity-card');
    assert.equal(card.querySelector('.sl-source-label'), null);
    assert.equal(card.querySelector('.sl-activity-material').textContent, item.material);
    assert.equal(card.querySelector('.sl-activity-instructions')?.textContent || '', instructions);
    assert.equal(all('#smartLearningActivityHost .sl-activity-instructions').length, instructions ? 1 : 0);
    assert.equal(card.textContent.includes(item.paper), !!instructions);
    assert.ok(!card.textContent.includes(item.questions[0].stem));
  }
});

test('grading and planning use the action viewer, and stopping a new chat leaves submitted grading alone', () => {
  const { app, find, timers } = panel();
  const graded = app.smartLearningStandaloneAction('feedback');
  assert.ok(find('#smartLearningActionStream [data-action="smart-learning-cancel-request"]').hidden);
  const tutor = app.smartLearningBeginRun();
  app.smartLearningStartStep(tutor, 'model');
  app.smartLearningCancelRequests();
  assert.equal(tutor.status, 'stopped');
  const result = graded('done');
  assert.equal(result.execution.steps[0].title, '评阅这次作答');
  assert.equal(result.execution.status, 'done');
  const planned = app.smartLearningStandaloneAction('plan');
  const receipt = planned('done', { tasks: [{}, {}, {}] });
  assert.equal(receipt.execution.steps[0].detail, '已编排 3 项任务');
  assert.equal(timers.size, 0);
});
