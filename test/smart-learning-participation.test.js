'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const { makeTutorHarness } = require('./learning-harness');

const goal = '上海高考英语达到 135 分';
const passage = 'Costs fell last year. This year they rose again.';
const fields = [
  { id: 'choice', kind: 'single', label: '去年成本怎样变化？', options: ['下降', '上升'], skill: '事实核对', difficulty: '基础' },
  { id: 'proof', kind: 'highlight', label: '划出原文依据', passage, skill: '信息定位' },
  { id: 'extra', kind: 'long', label: '为什么另一项不符合？', optional: true }
];
const clone = value => structuredClone(value);

function setup(extra = {}) {
  const { context: app, values } = makeTutorHarness();
  const { document, window } = parseHTML('<html><body><section id="smartLearningActivityHost"><article></article></section></body></html>');
  const card = document.querySelector('article');
  app.document = document;
  values.set('smartLearningProfile', { goal });
  values.set('smartLearningActiveActivity', clone({
    id: 'reading-1', goalKey: goal, status: 'active', source: 'tutor', prompt: '根据原文作答。', fields,
    responses: {}, material: passage, ...extra
  }));
  const active = () => values.get('smartLearningActiveActivity');
  const render = () => {
    card.replaceChildren();
    if (active().fields?.length) app.smartLearningRenderFields(active(), card);
    app.smartLearningRenderParticipation(active(), card);
  };
  const find = selector => card.querySelector(selector);
  const all = selector => Array.from(card.querySelectorAll(selector));
  const trigger = (el, type, metadata = {}) => el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), metadata));
  const choose = index => {
    const inputs = all('[data-field-id=choice] input');
    inputs.forEach((item, i) => { item.checked = i === index; });
    trigger(inputs[index], 'change');
  };
  const highlight = () => { all('.slx-word')[0].click(); all('.slx-word')[3].click(); };
  const read = () => clone(app.smartLearningReadFields(active()));
  const participation = () => clone(app.smartLearningParticipation(active()));
  render();
  return { app, values, active, render, find, all, trigger, choose, highlight, read, participation };
}

test('an optional explanation is never needed to grade the completed selection and highlight', () => {
  const { app, choose, highlight, read, active, participation, render, find } = setup({ layout: 'steps' });
  choose(0);
  highlight();
  assert.equal(read().missing, '');
  assert.match(read().answer, /下降[\s\S]*Costs fell last year/);
  const request = app.smartLearningHandleInputRequest('我懒得打字。');
  assert.equal(request.mode, 'low_input');
  assert.equal(request.submit, true);
  assert.equal(request.reason, 'declined');
  assert.deepEqual(participation().statuses, { choice: 'answered', proof: 'answered', extra: 'declined' });
  assert.deepEqual(participation().answered.map(field => field.id), ['choice', 'proof']);
  assert.equal(participation().answered[1].skill, '信息定位');
  assert.equal(participation().answered[0].difficulty, '基础');
  assert.doesNotMatch(read().answer + active().draft, /另一项|打字|作答|不便/);
  assert.equal(active().status, 'active');
  assert.match(find('.slf-progress').textContent, /已答 2 · 跳过 1/);
  render();
  assert.equal(find('[data-field-id=extra]').dataset.omitted, 'true');
  assert.match(find('.slf-steps [data-skipped=true]').getAttribute('aria-label'), /第 3 题，已跳过/);
  assert.equal(app.smartLearningFocusMissingField(active()), false);
});

test('a wait request or follow-up goes to the tutor, a plain refusal closes only the answered fields', async () => {
  for (const [message, expected] of [
    ['我懒得打字，其他选项就不想解释了', 'feedback'],
    ["I don't want to type.", 'feedback'],
    ['我不想写解释，先别急着提交。', 'tutor'],
    ['我不想写解释，等我检查完再交。', 'tutor'],
    ['我不想解释，还没有做完！', 'tutor'],
    ['我不想写解释，为什么 B 是错的？', 'tutor'],
    ['我懒得打字，帮我讲讲第二项', 'tutor'],
    ['我懒得打字，讲一下 B 选项', 'tutor'],
    ['我不想写解释，先缓一缓', 'tutor'],
    ['我不想写解释，直接提交', 'feedback'],
    ['我不想写解释，可以直接提交吗', 'tutor'],
    ["I don't want to explain, but don't submit yet.", 'tutor']
  ]) {
    const { context: app, values } = makeTutorHarness();
    values.set('smartLearningProfile', { goal });
    const task = app.smartLearningNormalizeActivity({
      prompt: '选择并划出原文依据。', material: passage, fields, title: '寻找依据'
    });
    task.responses = { choice: 0, proof: [0, 3] };
    values.set('smartLearningActiveActivity', task);
    const requests = [];
    app.callAPI = async (_, options) => {
      requests.push(options);
      return JSON.stringify(options.learningAction === 'tutor' ? { reply: '先保留你的作答。' } : {
        verdict: 'secure', summary: '找到了依据。',
        fieldFeedback: ['choice', 'proof'].map(id => ({ id, verdict: 'secure', comment: '准确。' }))
      });
    };
    await app.smartLearningSendMessage(message);
    const current = app.smartLearningGetActiveActivity();
    assert.deepEqual(requests.map(request => request.learningAction), [expected], message);
    assert.equal(current.status, expected === 'tutor' ? 'active' : 'feedback', message);
    assert.equal(current.participation.extra, 'declined');
    assert.equal(current.responses.choice, 0);
    assert.deepEqual(clone(current.responses.proof), [0, 3]);
    if (expected === 'tutor') {
      assert.equal(requests[0].learningContext.currentMessage, message);
      assert.equal(app.smartLearningLog(goal).length, 0);
    } else {
      assert.deepEqual(clone(requests[0].learningContext.activity.fields.map(field => field.id)), ['choice', 'proof']);
      assert.equal(current.feedback.verdict, 'secure');
    }
  }
});

test('skip and undo work on a typed draft, pending edits, restored sessions and the review screen', () => {
  const { app, choose, highlight, find, trigger, read, active, render, participation } = setup();
  choose(0); highlight();
  const input = find('textarea');
  input.value = 'UNSENT DRAFT';
  trigger(input, 'input');
  const skip = () => find('[data-field-id=extra] .slf-skip').click();
  skip();
  assert.equal(read().responses.extra, 'UNSENT DRAFT');
  assert.ok(!active().draft.includes('UNSENT DRAFT'));
  assert.equal(participation().statuses.extra, 'skipped');
  render();
  skip();
  assert.equal(participation().statuses.extra, 'answered');
  assert.ok(active().draft.includes('UNSENT DRAFT'));
  skip();
  active().status = 'submitted';
  render();
  assert.ok(!find('textarea'));
  assert.equal(find('[data-field-id=extra] .slf-unobserved').textContent, '已跳过 · 未计入评价');
  active().status = 'feedback';
  active().feedback = { fieldFeedback: [{ id: 'extra', verdict: 'needs_work', comment: 'UNTRUSTED FEEDBACK' }] };
  render();
  assert.doesNotMatch(find('.sl-fields').textContent, /UNSENT|UNTRUSTED/);
  assert.equal(app.smartLearningParticipation(active()).answered.length, 2);
});

test('explicitly skipping a required item can submit other answers, never silently drops half a response', () => {
  const required = fields.map(field => ({ ...field, optional: false }));
  const { app, active, choose, highlight, read, find, participation } = setup({ fields: required });
  const submitted = [];
  app.smartLearningSubmitActivity = () => submitted.push(read());
  choose(0); highlight();
  assert.ok(read().missing);
  assert.equal(find('.slf-submit-answered').hidden, false);
  find('.slf-submit-answered').click();
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].missing, '');
  assert.equal(participation().statuses.extra, 'skipped');
  assert.equal(active().responses.choice, 0);

  const partial = setup({
    fields: [fields[0], { kind: 'match', id: 'pair', items: ['a', 'b'], options: ['A', 'B'], label: '配对' }],
    responses: { choice: 0, pair: [1, null] }
  });
  assert.equal(partial.find('.slf-submit-answered').hidden, true);
  assert.equal(partial.app.smartLearningHandleInputRequest('先交已答项').submit, false);
  assert.equal(partial.read().missing, '配对');
  partial.find('[data-field-id=pair] .slf-skip').click();
  assert.equal(partial.read().missing, '');
  assert.doesNotMatch(partial.read().answer, /配对|未选择/);
});

test('self-reporting uncertainty with an answer is distinct from no answer, refusal and input problems', () => {
  const { choose, read, find, participation, active, trigger } = setup();
  const mark = (id, reason) => {
    const toggle = find('[data-field-id=' + id + '] [aria-controls]');
    toggle.click();
    trigger(find('[data-field-id=' + id + '] [data-mark=' + reason + ']'), 'click');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  };
  choose(0);
  mark('choice', 'uncertain');
  assert.match(read().answer, /下降/);
  assert.equal(participation().statuses.choice, 'uncertain');
  assert.equal(participation().answered.length, 1);
  mark('proof', 'uncertain');
  assert.equal(participation().answered.length, 1);
  assert.equal(read().missing, '');
  mark('proof', 'unknown');
  mark('extra', 'inconvenient');
  assert.deepEqual(participation().statuses, { choice: 'uncertain', proof: 'unknown', extra: 'inconvenient' });
  assert.equal(active().fieldBehavior, undefined);
  assert.ok(find('[data-field-id=proof] .slf-reference').textContent.includes('Costs fell'));
  assert.ok(!read().answer.includes('Costs fell'));
});

test('a reviewer cannot downgrade actual answers for an omitted explanation or assign evidence to it', () => {
  const { app, active } = setup({ responses: { choice: 0, proof: [0, 3] }, participation: { extra: 'declined' } });
  const feedback = {
    verdict: 'needs_work', score: 20, summary: '因为没有写解释判错', correction: '补写理由', nextStep: '反复打字',
    revisit: { target: '打字' },
    fieldFeedback: [
      { id: 'choice', verdict: 'secure', comment: '选出了下降。' },
      { id: 'proof', verdict: 'secure', comment: '找到了支持句。' },
      { id: 'extra', verdict: 'needs_work', comment: '没有写解释。' }
    ],
    abilityEvidence: [
      { fieldIds: ['proof'], dimension: '信息定位', verdict: 'secure', observed: '定位正确' },
      { fieldIds: ['extra'], dimension: '书面表达', verdict: 'needs_work', observed: '没有写解释' }
    ]
  };
  const safe = app.smartLearningReviewParticipation(active(), feedback);
  assert.equal(safe.verdict, 'secure');
  assert.equal(safe.score, null);
  assert.deepEqual(clone(safe.fieldFeedback.map(item => item.id)), ['choice', 'proof']);
  assert.deepEqual(clone(safe.abilityEvidence.map(item => item.dimension)), ['信息定位']);
  assert.equal(safe.revisit, undefined);
  assert.doesNotMatch(JSON.stringify(safe), /解释|打字|补写|书面表达/);
  const mixed = clone(feedback);
  mixed.fieldFeedback[1].verdict = 'needs_work';
  assert.equal(app.smartLearningReviewParticipation(active(), mixed).verdict, 'partial');
  assert.equal(app.smartLearningReviewParticipation(active(), { ...feedback, fieldFeedback: [] }).verdict, 'uncertain');
  assert.equal(app.smartLearningReviewParticipation({ ...active(), responses: {} }, feedback).verdict, 'uncertain');
});

test('explicit mode requests avoid treating quotes, translations, examples or answer text as commands', () => {
  const { app, active, choose, highlight, trigger, find } = setup();
  choose(0); highlight();
  for (const text of ['如何翻译“我懒得打字”？', '我不是不想打字。', '请解释我为什么选错了', '打字测试的标准是什么？', 'I can type now.', '这句话“我不想打字”是什么意思？'])
    assert.equal(app.smartLearningHandleInputRequest(text), null, text);
  const limited = app.smartLearningHandleInputRequest('今天不太方便打字，不要提交');
  assert.equal(limited.mode, 'low_input');
  assert.equal(limited.submit, false);
  assert.equal(active().participation.extra, 'inconvenient');
  assert.equal(app.smartLearningHandleInputRequest('改用语音作答').mode, 'voice');
  assert.equal(app.smartLearningHandleInputRequest('我只能打字').mode, 'text');
  find('[data-field-id=extra] .slf-skip').click();
  const input = find('textarea');
  input.value = 'I do not want to type.';
  trigger(input, 'change');
  assert.equal(active().responses.extra, input.value);
  assert.equal(app.smartLearningHandleInputRequest('我不想打字').submit, false);
  assert.equal(active().participation.extra, undefined);
});

test('changing input method is scoped to the live activity and preserves the current work', () => {
  const { app, values, active, render, find, choose } = setup();
  const alternatives = [];
  app.smartLearningRequestAlternative = (activity, reason) => alternatives.push([activity.responses.choice, reason]);
  choose(0);
  const stale = find('.slf-replace');
  const staleSkip = find('.slf-skip');
  render();
  stale.click(); staleSkip.click();
  assert.deepEqual(alternatives, []);
  assert.equal(active().participation, undefined);
  find('.slf-replace').click();
  assert.deepEqual(alternatives, [[0, 'inconvenient']]);
  values.set('smartLearningProfile', { goal: '另一个目标' });
  find('.slf-skip').click(); find('.slf-replace').click();
  assert.equal(alternatives.length, 1);
  assert.equal(active().participation, undefined);
});

test('edits count changed decisions, never keystrokes, extending an initial highlight or marking a question', () => {
  const { active, choose, highlight, trigger, find, render } = setup();
  choose(0);
  choose(0);
  highlight();
  assert.equal(active().fieldBehavior, undefined);
  choose(1);
  const input = find('textarea');
  input.value = 'draft';
  trigger(input, 'change');
  input.value = 'revised';
  trigger(input, 'input');
  assert.deepEqual(clone(active().fieldBehavior), { choice: { changes: 1 } });
  trigger(input, 'change');
  assert.deepEqual(clone(active().fieldBehavior), { choice: { changes: 1 }, extra: { changes: 1 } });
  render();
  choose(0);
  assert.equal(active().fieldBehavior.choice.changes, 2);
});

test('original papers and vocabulary use their own grading rules, even with a spurious skip mark', () => {
  for (const source of ['bank_set', 'vocabulary']) {
    const { app, find, active, read } = setup({ source, fields: [fields[0]], participation: { choice: 'skipped' } });
    assert.equal(read().missing, fields[0].label);
    assert.equal(find('.slf-participation'), null);
    assert.equal(app.smartLearningHandleInputRequest('跳过这题').submit, false);
    const result = { verdict: 'secure', score: 100 };
    assert.equal(app.smartLearningReviewParticipation(active(), result), result);
  }
});

test('sentence tiles support keyboard and pointer reordering with duplicate words, including cancelled drags', () => {
  const spec = { id: 'phrase', kind: 'build', label: '重组', items: ['Had', 'he', 'had', 'tea', 'tea'], minimum: 3 };
  const { trigger, read, find, all, active } = setup({ fields: [spec] });
  const bank = all('.slx-bank button');
  for (const i of [0, 1, 2, 4]) bank[i].click();
  const tokens = () => all('.slx-built button');
  trigger(tokens()[0], 'keydown', { key: 'End' });
  assert.deepEqual(read().responses.phrase, [1, 2, 4, 0]);
  const pool = find('.slx-built');
  pool.setPointerCapture = () => {};
  tokens().forEach((el, i) => { el.getBoundingClientRect = () => ({ left: i * 50, right: i * 50 + 44, top: 0, bottom: 40 }); });
  const pointer = { pointerId: 9, button: 0, isPrimary: true, clientX: 20, clientY: 10 };
  for (const type of ['pointercancel', 'lostpointercapture', 'pointerup']) {
    trigger(tokens()[3], 'pointerdown', pointer);
    trigger(pool, 'pointermove', pointer);
    assert.ok(tokens()[0].classList.contains('is-target'));
    trigger(pool, 'pointerup', { ...pointer, pointerId: 8 });
    assert.deepEqual(read().responses.phrase, [1, 2, 4, 0]);
    trigger(pool, type, pointer);
  }
  assert.deepEqual(read().responses.phrase, [0, 1, 2, 4]);
  assert.equal(active().fieldBehavior.phrase.changes, 2);
  tokens()[3].click();
  assert.deepEqual(read().responses.phrase, [0, 1, 2]);
});

test('general preferences, a request to wait and primary writing tasks never cause automatic submission', () => {
  for (const message of ['我以后不想打字。', '别直接提交。', '以后尽量少打字', '这题我不确定', '我可以跳过附加题吗？']) {
    const { app, choose, highlight, active } = setup();
    choose(0); highlight();
    assert.ok(!app.smartLearningHandleInputRequest(message)?.submit, message);
    assert.equal(active().participation, undefined, message);
  }
  const writing = setup({ type: 'writing', fields: [
    fields[0], { id: 'main', kind: 'long', label: '写一篇英文邮件' }, fields[2]
  ] });
  writing.choose(0);
  assert.equal(writing.app.smartLearningHandleInputRequest('我不想解释其他选项').submit, false);
  assert.equal(writing.active().participation.extra, 'declined');
  assert.equal(writing.active().participation.main, undefined);
  assert.equal(writing.read().missing, '写一篇英文邮件');
  const deferred = setup({ setId: 'set', responses: { choice: 0, proof: [0, 3] } });
  assert.equal(deferred.app.smartLearningHandleInputRequest('懒得打字').submit, false);
  assert.equal(deferred.find('.slf-replace'), null);
});

test('partial grading submits only completed fields and stores no negative writing evidence after declining', async () => {
  const { context: app, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal });
  const task = app.smartLearningNormalizeActivity({
    prompt: '阅读后选择并划出原文证据。', material: passage, fields, title: '寻找依据'
  }, { goalKey: goal, source: 'tutor' });
  task.responses = { choice: 0, proof: [0, 3], extra: 'private draft' };
  task.participation = { extra: 'declined' };
  values.set('smartLearningActiveActivity', task);
  let sent;
  app.callAPI = async (_, opts) => {
    sent = opts.learningContext;
    return JSON.stringify({ verdict: 'needs_work', score: 20, summary: '未提供书面解释', nextStep: '重做写作',
      fieldFeedback: [
        { id: 'choice', verdict: 'secure', comment: '选择正确。' },
        { id: 'proof', verdict: 'secure', comment: '划出的文字准确。' },
        { id: 'extra', verdict: 'needs_work', comment: '没有写说明。' }
      ],
      abilityEvidence: [{ fieldIds: ['extra'], track: 'language', dimension: '书面表达', observed: '没有写解释。', verdict: 'needs_work' }]
    });
  };
  await app.smartLearningSubmitActivity();
  assert.deepEqual(clone(sent.activity.fields.map(field => field.id)), ['choice', 'proof']);
  assert.equal(sent.participation.extra, 'declined');
  assert.ok(!JSON.stringify(sent).includes('private draft'));
  const latest = app.smartLearningGetActiveActivity();
  assert.equal(latest.status, 'feedback');
  assert.equal(latest.feedback.verdict, 'secure');
  const record = app.smartLearningLog(goal)[0];
  assert.equal(record.verdict, 'secure');
  assert.equal(record.behavior.answered, 2);
  assert.equal(record.items.find(item => item.id === 'extra').verdict, null);
  assert.ok(!record.observations.some(item => item.dimension === '书面表达'));
  assert.ok(record.observations.some(item => item.track === 'exam' && item.verdict === 'secure'));
  assert.ok(record.observations.some(item => item.track === 'language' && item.verdict === 'secure'));
  app.smartLearningRetryActivity();
  assert.equal(app.smartLearningGetActiveActivity().participation, undefined);
});
