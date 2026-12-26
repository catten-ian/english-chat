'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { makeTutorHarness } = require('./learning-harness');

test('计划解析允许跨领域活动并保留里程碑与作答契约', () => {
  const { context } = makeTutorHarness();
  const plan = context.smartLearningParseModelPlan(JSON.stringify({
    summary: '先诊断，再把概念迁移到实际案例。',
    milestones: [{ id: 'm1', title: '能解释实验设计', evidence: '能说明变量与偏差如何影响结论。' }],
    tasks: [{
      type: 'application', stage: 'transfer', milestoneId: 'm1', title: '用新案例解释混杂变量', minutes: 12,
      objective: '将统计概念用于一个不同情境。', practice: '判断给定研究是否受混杂因素影响。',
      activity: { type: 'case_study', prompt: '找出这个观察研究无法支持因果结论的原因。', material: '研究者只比较了自愿参加者与未参加者。', answer: '参与选择本身可能与结果相关。', hints: ['先想想参与者如何进入两组。'], rubric: ['因果识别', '说明替代解释'] }
    }]
  }), 4, 20);
  assert.equal(plan.tasks[0].type, 'application');
  assert.equal(plan.tasks[0].milestoneId, 'm1');
  assert.equal(plan.tasks[0].activity.type, 'case_study');
  assert.match(plan.tasks[0].activity.material, /自愿参加者/);
  assert.equal(plan.milestones[0].evidence, '能说明变量与偏差如何影响结论。');
});

test('导师上下文包含近期对话但不会重复当前消息', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '临床统计汇报', domain: '临床统计' });
  values.set('smartLearningTutor', [
    { role: 'user', text: '我要准备临床统计汇报', at: '2026-12-20', goalKey: '临床统计汇报' },
    { role: 'tutor', text: '先看研究设计与结论边界。', at: '2026-12-20', goalKey: '临床统计汇报' },
    { role: 'user', text: '这次先练这个研究案例', at: '2026-12-21', goalKey: '临床统计汇报' }
  ]);
  const result = context.smartLearningTutorContext({ goal: '临床统计汇报', domain: '临床统计' }, '这次先练这个研究案例');
  assert.equal(result.conversationHistory.length, 2);
  assert.equal(result.conversationHistory.at(-1).text, '先看研究设计与结论边界。');
  assert.equal(result.currentMessage, '这次先练这个研究案例');
});

test('计划任务在智能学习工作台内启动并保存可恢复的活动状态', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningPlan', { goal: '学习天体物理', tasks: [{
    id: 'task-1', title: '解释恒星光谱', type: 'practice', minutes: 10, status: 'todo',
    activity: { type: 'teach_back', prompt: '用自己的话解释恒星光谱如何揭示元素组成。', answer: '不同元素的电子跃迁对应特定谱线。', estimatedMinutes: 8 }
  }] });
  assert.equal(context.smartLearningGetPlan(), null, '未选择该目标时不要带入另一份计划');
  values.set('smartLearningProfile', { goal: '学习天体物理' });
  context.smartLearningStartTask('task-1');
  const active = values.get('smartLearningActiveActivity');
  assert.equal(active.taskId, 'task-1');
  assert.equal(active.type, 'teach_back');
  assert.equal(active.status, 'active');
  assert.equal(values.get('smartLearningPlan').tasks[0].status, 'started');
});

test('回想活动作答前隐藏答案，反馈解析容许合理答案而不强行产生分数', () => {
  const { context } = makeTutorHarness();
  const activity = context.smartLearningNormalizeActivity({ type: 'recall', prompt: '解释概念。', answer: '核心原理。' });
  assert.equal(activity.status, 'active');
  const host = { children: [], replaceChildren() { this.children = []; }, append(...items) { this.children.push(...items); }, classList: { add() {}, remove() {} } };
  const createElement = tag => ({ tag, children: [], dataset: {}, append(...items) { this.children.push(...items); }, setAttribute() {}, classList: { add() {}, remove() {} } });
  context.document.getElementById = id => id === 'smartLearningActivityHost' ? host : null;
  context.document.createElement = createElement;
  context.document.createTextNode = text => ({ textContent: text, children: [] });
  context.smartLearningRenderActivity(activity);
  const renderedText = node => [node.textContent || '', ...(node.children || []).map(renderedText)].join(' ');
  assert.doesNotMatch(renderedText(host), /核心原理/);
  const evaluated = context.smartLearningParseActivityEvaluation(JSON.stringify({
    verdict: 'uncertain', score: null, summary: '你的例子合理，但目前还看不出是否能区分相关和因果。',
    strength: '指出了选择偏差。', nextStep: '再分析一个自愿参加的研究样例。'
  }));
  assert.equal(evaluated.verdict, 'uncertain');
  assert.equal(evaluated.score, null);
  assert.match(evaluated.summary, /相关和因果/);
});

test('回想评分按初次基准与后续间隔递进，不使用固定四档同间隔', () => {
  const { context, values } = makeTutorHarness();
  const dayAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
  values.set('smartLearningRecallCards', [{ id: 'card-1', cue: '说明工作记忆限制', answer: '保持与操作信息的容量有限。', dueAt: dayAgo }]);
  context.smartLearningRateRecall('card-1', 'good');
  const [first] = values.get('smartLearningRecallCards');
  assert.equal(first.intervalMinutes, 24 * 60);
  first.dueAt = dayAgo;
  values.set('smartLearningRecallCards', [first]);
  context.smartLearningRateRecall('card-1', 'good');
  const [second] = values.get('smartLearningRecallCards');
  assert.equal(second.intervalMinutes, 48 * 60);
});

test('常见目标模板覆盖上海高考和 CEFR，目标变更会隔离旧计划与诊断基线', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '准备自然科学演讲', outcome: '能讲十分钟', domain: '科学' });
  values.set('smartLearningPlan', { goal: '准备自然科学演讲', tasks: [{ id: 'old', title: '模拟', status: 'done' }], milestones: [] });
  values.set('smartLearningBaseline', { goal: '准备自然科学演讲', dimensions: [{ name: '口头表达', sampleCount: 2 }] });
  assert.equal(context.smartLearningApplyGoalPreset('cefr-c1'), true);
  assert.equal(values.get('smartLearningProfile').goal, '英语综合能力达到 CEFR C1');
  assert.equal(values.get('smartLearningPlan'), null);
  assert.equal(values.get('smartLearningBaseline'), null);
  assert.equal(values.get('smartLearningArchivedPlans')[0].goal, '准备自然科学演讲');
  assert.equal(values.get('smartLearningArchivedBaselines')[0].goal, '准备自然科学演讲');
  context.smartLearningUpdateProfile({ goal: '准备自然科学演讲', domain: '科学' });
  assert.equal(values.get('smartLearningBaseline').goal, '准备自然科学演讲');
  assert.equal(context.smartLearningApplyGoalPreset('shanghai-130'), true);
  assert.match(values.get('smartLearningProfile').outcome, /130\/150/);
});

test('旧上海高考模板只迁移精确匹配的强制诊断文案，不改用户自写目标', () => {
  const { context, values } = makeTutorHarness();
  const legacyOutcome = '以 140/150 为目标。先做覆盖高考英语主要题型的基线诊断，再依据当前可用题库与可观察表现安排训练。单次模拟分只作参考，阶段达成需看多次、不同题型的稳定表现。';
  values.set('smartLearningProfile', { goal: '上海高考英语达到 140/150 分', outcome: legacyOutcome, domain: '上海高考英语' });
  assert.match(context.smartLearningCurrentProfile().outcome, /能力缺口会改变后续安排时建议短诊断/);
  assert.doesNotMatch(values.get('smartLearningProfile').outcome, /先做覆盖高考英语主要题型的基线诊断/);

  const customOutcome = '每周先进行一次完整摸底，再按我的要求安排。';
  values.set('smartLearningProfile', { goal: '自定义目标', outcome: customOutcome });
  assert.equal(context.smartLearningCurrentProfile().outcome, customOutcome);
  assert.equal(values.get('smartLearningProfile').outcome, customOutcome);
});

test('提供真实的题库工具而不预选题目，非英语目标不混入英语题库或词汇诊断', () => {
  const { context } = makeTutorHarness();
  const bank = {
    reading: [{ id: 'r1', category: 'C 类', title: '研究方法', paragraphs: ['Researchers compare two groups.'] }],
    translate: [{ id: 't1', paperTitle: '秋季考试', origin: '上海', prompt: '这一发现需要进一步验证。', ref: 'This finding requires further verification.' }]
  };
  context.window = { SHANGHAI_PRACTICE_BANK: bank };
  const profile = { goal: '上海高考英语达到 130/150 分', outcome: '', domain: '上海高考英语' };
  const tools = context.smartLearningResourceMenu(profile, 15);
  assert.deepEqual(Array.from(tools.bank), ['翻译', '阅读理解']);
  assert.equal(JSON.stringify(tools).includes('verification'), false);
  const req = { availableTools: tools, availableMinutes: 15, currentMessage: '看看题库翻译' };
  const item = context.smartLearningLookup({ kind: 'preview', dimension: '翻译' }, profile, req, {});
  assert.equal(item.prompt, bank.translate[0].prompt);
  assert.equal(item.answerForTutorOnly, bank.translate[0].ref);
  assert.deepEqual(Array.from(context.smartLearningResourceMenu({ goal: 'CEFR 英语 C1' }, 2).bank), ['翻译']);
  for (const goal of ['学习临床研究设计', '日语口语', '法语达到 CEFR B2', '高考语文阅读理解']) {
    const other = context.smartLearningResourceMenu({ goal }, 15);
    assert.deepEqual(Array.from(other.bank), []);
    assert.equal(other.vocabulary, false);
    assert.equal(context.smartLearningDefaultTrack({ goal }), 'skill');
  }
});

test('资料活动序列按本次时间截断且保持来源标识', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningTime', 5);
  const parsed = context.smartLearningParseSourceActivities(JSON.stringify({ activities: [
    { type: 'recall', prompt: '回想定义', estimatedMinutes: 3 },
    { type: 'application', prompt: '应用定义', estimatedMinutes: 3 },
    { type: 'reflection', prompt: '复盘应用', estimatedMinutes: 3 }
  ] }), 'source-1');
  assert.equal(parsed.activities.length, 2);
  assert.equal(parsed.activities.reduce((sum, item) => sum + item.estimatedMinutes, 0), 5);
  assert.ok(parsed.activities.every(item => item.sourceId === 'source-1'));
});

test('诊断只记录明确观察到的维度，不制造整套考试总分', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '英语综合能力达到 CEFR C1', domain: '英语' });
  context.smartLearningRecordBaseline({ id: 'd1', type: 'diagnosis', diagnosticDimensions: ['复杂文本推理'] }, {
    abilityEvidence: [{ dimension: '复杂文本推理', observed: '能找出论点，但混淆证据和解释。', estimate: '需再观察', confidence: 'low' }]
  });
  const baseline = values.get('smartLearningBaseline');
  assert.equal(baseline.dimensions.length, 1);
  assert.equal(baseline.dimensions[0].sampleCount, 1);
  assert.equal(baseline.dimensions[0].confidenceLabel, '初步观察');
  assert.equal(baseline.totalScore, undefined);
});

test('诊断评价不能把卡片未指定的能力维度塞进基线', () => {
  const { context } = makeTutorHarness();
  const activity = { type: 'diagnosis', diagnosticDimensions: ['阅读理解'] };
  const filtered = context.smartLearningFilterAbilityEvidence(activity, {
    abilityEvidence: [
      { dimension: '阅读理解', observed: '能归纳主张。', estimate: '初步', confidence: 'medium' },
      { dimension: '口头表达', observed: '表达清楚。', estimate: '初步', confidence: 'medium' }
    ]
  });
  assert.deepEqual(Array.from(filtered.abilityEvidence, item => item.dimension), ['阅读理解']);
});

test('诊断可声明多个不同维度，缺少明确维度时不使用 skill 回退写入基线', () => {
  const { context, values } = makeTutorHarness();
  const activity = context.smartLearningNormalizeActivity({
    type: 'diagnosis', prompt: '完成短任务。',
    diagnosticDimensions: ['阅读理解', '阅读理解', '推理', '口头表达']
  });
  assert.deepEqual(Array.from(activity.diagnosticDimensions), ['阅读理解', '推理', '口头表达']);
  assert.equal(context.smartLearningCanObserve('口头表达', activity), false);
  const unscoped = { id: 'unscoped-diagnostic', type: 'diagnosis', prompt: '完成短任务。', diagnosticDimensions: [] };
  const filtered = context.smartLearningFilterAbilityEvidence(unscoped, {
    verdict: 'secure', skill: '阅读理解', evidence: '能定位主张。',
    abilityEvidence: [{ dimension: '阅读理解', observed: '能定位主张。', estimate: '初步', confidence: 'medium' }]
  });
  assert.equal(filtered.abilityEvidence.length, 0);
  values.set('smartLearningProfile', { goal: '上海高考英语达到 140/150 分', domain: '上海高考英语' });
  context.smartLearningRecordEvidence(unscoped, filtered, '能定位主张。');
  assert.equal(values.get('smartLearningBaseline'), undefined);
});

test('水平诊断线索按 CEFR 与上海高考目标分开列维度，模型仍可决定是否诊断', () => {
  const { context, values } = makeTutorHarness();
  const cefr = context.smartLearningDiagnosticReview({ goal: '英语综合能力达到 CEFR C1', domain: '英语' });
  assert.equal(cefr.targetKind, 'cefr');
  assert.ok(cefr.expectedDimensions.includes('互动与协作'));
  assert.equal(cefr.candidate, true);
  values.set('smartLearningProfile', { goal: 'Improve English reading', domain: 'English' });
  const turn = context.smartLearningTutorContext(values.get('smartLearningProfile'), '从现在开始');
  assert.equal(turn.diagnosticReview.candidate, true);
  assert.equal(Object.hasOwn(turn, 'localSuggestion'), false);
  assert.equal(turn.availableTools.dialogue, true);
  const shanghai = context.smartLearningDiagnosticReview({ goal: '上海高考英语达到 130/150 分', domain: '上海高考英语' });
  assert.equal(shanghai.targetKind, 'shanghai_gaokao');
  assert.ok(shanghai.expectedDimensions.includes('概要写作'));
  assert.match(shanghai.disclaimer, /不是.*总分预测/);
});

test('重复评价同一个活动或相同题面不会虚增独立诊断样本，冲突表现会保留为待复核', () => {
  const { context, values } = makeTutorHarness();
  const goal = '英语综合能力达到 CEFR C1';
  values.set('smartLearningProfile', { goal, domain: '英语' });
  const activity = { id: 'same-diagnostic', type: 'diagnosis', diagnosticDimensions: ['阅读理解'], goalKey: goal, prompt: '说明这段材料的论点和证据。', material: 'A research passage.' };
  context.smartLearningRecordBaseline(activity, {
    verdict: 'partial', abilityEvidence: [{ dimension: '阅读理解', observed: '找到主张，证据解释不完整。', estimate: '初步', confidence: 'low' }]
  });
  context.smartLearningRecordBaseline(activity, {
    verdict: 'secure', abilityEvidence: [{ dimension: '阅读理解', observed: '能区分主张与支持证据。', estimate: '初步', confidence: 'medium' }]
  });
  let dimension = values.get('smartLearningBaseline').dimensions[0];
  assert.equal(dimension.sampleCount, 1);
  assert.equal(dimension.observations.length, 1);

  context.smartLearningRecordBaseline({ ...activity, id: 'different-context', prompt: '比较另一段材料中的主张和证据。', material: 'A different research passage.' }, {
    verdict: 'needs_work', abilityEvidence: [{ dimension: '阅读理解', observed: '再次混淆证据与解释。', estimate: '需再观察', confidence: 'medium' }]
  });
  dimension = values.get('smartLearningBaseline').dimensions[0];
  assert.equal(dimension.sampleCount, 2);
  assert.equal(dimension.confidenceLabel, '表现不一致 · 待复核');
});

test('导师诊断建议可延后或跳过，不阻塞正常学习', () => {
  const { context, values } = makeTutorHarness();
  const goal = '英语综合能力达到 CEFR B2';
  values.set('smartLearningProfile', { goal, domain: '英语' });
  values.set('smartLearningActiveActivity', {
    id: 'offered-d1', type: 'diagnosis', status: 'offered', goalKey: goal,
    prompt: '读一段短文并解释作者结论。', diagnosticDimensions: ['阅读理解']
  });
  context.smartLearningCloseDiagnosticOffer(14 * 24 * 60, 'skipped');
  assert.equal(values.get('smartLearningActiveActivity'), null);
  const review = context.smartLearningDiagnosticReview(values.get('smartLearningProfile'));
  assert.equal(review.deferred, true);
  assert.equal(review.candidate, false);
  const explicit = context.smartLearningDiagnosticReview(values.get('smartLearningProfile'), Date.now(), '请帮我诊断一下 CEFR 水平');
  assert.equal(explicit.requestedByLearner, true);
  assert.equal(explicit.candidate, true);
});

test('导师提出诊断时卡片展示原因、维度和可选操作', () => {
  const { context } = makeTutorHarness();
  const host = { children: [], replaceChildren() { this.children = []; }, append(...items) { this.children.push(...items); }, classList: { add() {}, remove() {} } };
  context.document.getElementById = id => id === 'smartLearningActivityHost' ? host : null;
  context.document.createElement = tag => ({ tag, children: [], dataset: {}, classList: { add() {}, remove() {} }, append(...items) { this.children.push(...items); }, setAttribute() {} });
  context.document.createTextNode = text => ({ textContent: text, children: [] });
  context.smartLearningRenderActivity({
    id: 'offered-diagnostic', type: 'diagnosis', status: 'offered', prompt: '读短文并解释主要结论。',
    diagnosticReason: '目标能力目前缺少证据。', diagnosticDimensions: ['阅读理解'], estimatedMinutes: 4
  });
  const walk = node => [node, ...(node.children || []).flatMap(walk)];
  const nodes = walk(host);
  const actionNames = nodes.filter(node => node.dataset?.action).map(node => node.dataset.action);
  assert.ok(actionNames.includes('smart-learning-diagnostic-start'));
  assert.ok(actionNames.includes('smart-learning-diagnostic-defer'));
  assert.ok(actionNames.includes('smart-learning-diagnostic-skip'));
  assert.match(nodes.map(node => node.textContent || '').join(' '), /目标能力目前缺少证据/);
  assert.match(nodes.map(node => node.textContent || '').join(' '), /阅读理解/);
});

test('普通练习的明确表现也能补充水平证据', () => {
  const { context, values } = makeTutorHarness();
  const goal = '学习临床研究设计';
  values.set('smartLearningProfile', { goal, domain: '医学' });
  context.smartLearningRecordEvidence({ id: 'practice-1', type: 'case_study', title: '辨别研究偏差', prompt: '指出自愿参加造成的偏差。', goalKey: goal }, {
    verdict: 'partial', skill: '因果推理', summary: '找到选择偏差。', evidence: '说明参与本身可能与结果相关。',
    abilityEvidence: [{ dimension: '因果推理', observed: '指出自愿参加的选择偏差。', estimate: '初步', confidence: 'medium' }]
  }, '参与本身可能与结果相关。');
  const baseline = values.get('smartLearningBaseline');
  assert.equal(baseline.goal, goal);
  assert.equal(baseline.dimensions[0].name, '因果推理');
  assert.equal(baseline.dimensions[0].sampleCount, 1);
});

test('计划里的 diagnosis 类型不会被嵌套的普通题型覆盖', () => {
  const { context } = makeTutorHarness();
  const plan = context.smartLearningParseModelPlan(JSON.stringify({ tasks: [{
    type: 'diagnosis', title: '短诊断', minutes: 5, objective: '观察阅读推理能力。',
    activity: { type: 'question', prompt: '读短文并概括作者观点。', diagnosticDimensions: ['阅读理解'] }
  }] }), 2, 15);
  assert.equal(plan.tasks[0].activity.type, 'diagnosis');
  assert.equal(plan.tasks[0].activity.diagnosticReason, '观察阅读推理能力。');
});

test('改目标后不会继续旧目标暂停活动', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '目标 A', domain: 'A' });
  values.set('smartLearningActiveActivity', { id: 'activity-a', type: 'question', status: 'active', goalKey: '目标 A', prompt: '旧活动' });
  context.smartLearningUpdateProfile({ goal: '目标 B', domain: 'B' });
  assert.equal(values.get('smartLearningActiveActivity'), null);
  const menu = context.smartLearningResourceMenu(values.get('smartLearningProfile'), 15);
  assert.equal(menu.resume.length, 0);
  assert.equal(context.smartLearningActivityMatchesGoal(values.get('smartLearningPausedActivities')[0], '目标 B'), false);
});

test('没有目标标签的旧活动不会自动混入当前目标', () => {
  const { context } = makeTutorHarness();
  assert.equal(context.smartLearningActivityMatchesGoal({ id: 'legacy', prompt: '确定学习目标' }, '上海高考英语达到 140/150 分'), false);
  assert.equal(context.smartLearningActivityMatchesGoal({ id: 'legacy', prompt: '确定学习目标' }, ''), true);
  assert.equal(context.smartLearningActivityMatchesGoal({ id: 'scoped', goalKey: '目标 A' }, '目标 B'), false);
  assert.equal(context.smartLearningActivityMatchesGoal({ id: 'scoped', goalKey: '目标 A' }, '目标 A'), true);
});

test('导师对话按学习目标分区，切换回来仍可恢复原目标上下文', () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '目标 A', domain: '领域 A' });
  context.smartLearningTutorMessage('user', '目标 A 的细节');
  context.smartLearningUpdateProfile({ goal: '目标 B', domain: '领域 B' });
  context.smartLearningTutorMessage('user', '目标 B 的细节');
  const bContext = context.smartLearningTutorContext(values.get('smartLearningProfile'), '继续目标 B');
  assert.equal(bContext.conversationHistory.some(row => row.text === '目标 A 的细节'), false);
  assert.ok(bContext.conversationHistory.some(row => row.text === '目标 B 的细节'));
  const aRows = context.smartLearningTutorRows('目标 A');
  assert.ok(aRows.some(row => row.text === '目标 A 的细节'));
});

test('目标切换期间完成的旧诊断不会写入新目标基线或抢回活动槽', async () => {
  const { context, values } = makeTutorHarness();
  const goalA = '英语阅读起点诊断';
  values.set('smartLearningProfile', { goal: goalA, domain: '英语' });
  values.set('smartLearningActiveActivity', {
    id: 'late-diagnostic', type: 'diagnosis', status: 'active', goalKey: goalA,
    prompt: '解释作者的主张。', diagnosticDimensions: ['阅读理解']
  });
  context.document.getElementById = id => id === 'smartLearningActivityAnswer' ? { value: '作者认为应该进一步研究，因为证据有限。', focus() {} } : null;
  let resolveCall;
  context.callAPI = () => new Promise(resolve => { resolveCall = resolve; });
  const pending = context.smartLearningSubmitActivity();
  await new Promise(resolve => setTimeout(resolve, 0));
  context.smartLearningUpdateProfile({ goal: '目标 B', domain: '统计学' });
  resolveCall(JSON.stringify({ verdict: 'secure', skill: '阅读理解', summary: '能解释论点', evidence: '指出证据边界', abilityEvidence: [{ dimension: '阅读理解', observed: '能解释论点', estimate: '初步', confidence: 'high' }] }));
  await pending;
  assert.equal(values.get('smartLearningBaseline'), null);
  assert.equal(values.get('smartLearningActiveActivity'), null);
  assert.ok(values.get('smartLearningPausedActivities').some(item => item.id === 'late-diagnostic' && item.goalKey === goalA));
});

test('同一活动的反馈请求单飞，避免并发重复评价', async () => {
  const { context, values } = makeTutorHarness();
  const goal = '学习论证写作';
  values.set('smartLearningProfile', { goal, domain: '写作' });
  values.set('smartLearningActiveActivity', { id: 'single-flight', type: 'writing', status: 'active', goalKey: goal, prompt: '写出一个反方观点。' });
  context.document.getElementById = id => id === 'smartLearningActivityAnswer' ? { value: '有人可能认为证据不足。', focus() {} } : null;
  let resolveCall; let callCount = 0;
  context.callAPI = () => { callCount++; return new Promise(resolve => { resolveCall = resolve; }); };
  const first = context.smartLearningSubmitActivity();
  await new Promise(resolve => setTimeout(resolve, 0));
  await context.smartLearningSubmitActivity();
  assert.equal(callCount, 1);
  resolveCall(JSON.stringify({ verdict: 'partial', summary: '提出了反方观点。', evidence: '给出相关理由。', abilityEvidence: [{ dimension: '论证写作', observed: '提出反方观点。', estimate: '初步', confidence: 'low' }] }));
  await first;
  assert.equal(values.get('smartLearningActiveActivity').status, 'feedback');
});

test('刷新后遗留的 submitted 作答可以重新请求评价', async () => {
  const { context, values } = makeTutorHarness();
  const goal = '学习数据解释';
  values.set('smartLearningProfile', { goal, domain: '统计' });
  values.set('smartLearningActiveActivity', { id: 'interrupted-evaluation', type: 'question', status: 'submitted', goalKey: goal, prompt: '解释这个趋势。', draft: '样本量不足以确认因果。' });
  context.document.getElementById = id => id === 'smartLearningActivityAnswer' ? { value: '样本量不足以确认因果。', focus() {} } : null;
  let callCount = 0;
  context.callAPI = async () => { callCount++; return JSON.stringify({ verdict: 'formative', summary: '指出了因果边界。' }); };
  await context.smartLearningSubmitActivity();
  assert.equal(callCount, 1);
  assert.equal(values.get('smartLearningActiveActivity').status, 'feedback');
});

test('长期约定仅使用学习者原话，跨长对话保留，换目标和快捷按钮不会混入', async () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '英语谈判' });
  const learner = context.smartLearningTutorMessage('user', '请让我先说，结束后再纠正，不要打断。');
  const reply = context.smartLearningTutorMessage('tutor', '不应自动记住的内容');
  const pin = row => context.actions['smart-learning-pin-instruction'].call({ dataset: { arg1: row.id } });
  pin(reply);
  assert.equal(context.smartLearningCurrentProfile().agreements, '');
  pin(learner); pin(learner);
  const shortcut = context.smartLearningTutorMessage('user', '快捷提示', { shortcut: true });
  pin(shortcut);
  for (let i = 0; i < 47; i++) context.smartLearningTutorMessage(i % 2 ? 'user' : 'tutor', '讨论 ' + i);
  const next = () => context.smartLearningTutorContext(context.smartLearningCurrentProfile(), '继续');
  assert.equal(next().profile.agreements, learner.text);
  context.smartLearningUpdateProfile({ goal: '天体物理' });
  assert.equal(next().profile.agreements, '');
  context.smartLearningRestoreGoal('英语谈判');
  assert.equal(next().profile.agreements, learner.text);
});

test('长情境保留初始约定与真实原话，自动继续和快捷操作不增加回应次数，结束只记形成性反馈', async () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '英语采购谈判' });
  const profile = context.smartLearningCurrentProfile();
  const user = text => context.smartLearningTutorMessage('user', text);
  const reply = text => context.smartLearningTutorMessage('tutor', text);
  context.smartLearningUpdateScene(profile, { title: '折扣谈判', brief: '我是供应商，预算372美元', next: '讨论报价' }, user('你当供应商，我采购。'), reply('How many units?'));
  const calls = [];
  context.callAPI = async (_, options) => {
    calls.push(options.learningContext);
    return JSON.stringify({ reply: 'What quantity do you need?', scene: { next: '讨论规格' } });
  };
  values.set('smartLearningPausedActivities', [{ id: 'other', goalKey: profile.goal, title: '昨日一道题', estimatedMinutes: 1, status: 'paused' }]);
  const before = context.smartLearningTutorRows(profile.goal).length;
  await context.smartLearningStartNow();
  assert.equal(calls[0].automatic, true);
  assert.equal(calls[0].scene.opening, '你当供应商，我采购。');
  assert.equal(calls[0].availableTools.resume[0].id, 'other');
  assert.equal(context.smartLearningGetActiveActivity(), null);
  assert.equal(context.smartLearningTutorRows(profile.goal).length, before + 1);
  await context.smartLearningSendMessage('请举例', { shortcut: true });
  assert.equal(context.smartLearningScene().replies, 0);
  for (let i = 1; i <= 13; i++) {
    context.smartLearningUpdateScene(profile, { quotes: ['模型虚构句子'] }, user('Offer ' + i), reply('Is delivery included?'));
  }
  assert.equal(context.smartLearningSceneContext(profile).replies, 13);
  const quotes = context.smartLearningSceneContext(profile).selectedLearnerQuotes;
  assert.equal(quotes[0], 'Offer 1');
  assert.equal(quotes.at(-1), 'Offer 13');
  assert.equal(quotes.includes('模型虚构句子'), false);
  context.smartLearningUpdateScene(profile, { finish: true, review: '报价有依据，补上数量会更清楚。' }, null, reply('一起来复盘'), { automatic: true });
  assert.equal(context.smartLearningScene(), null);
  const record = context.smartLearningLog().at(-1);
  assert.equal(record.verdict, 'formative');
  assert.equal(record.evidence, 'Offer 13');
  assert.equal(context.smartLearningBaselineFor(profile), null);
});

test('暂停任务不会绕过当前学习条件，素材与录音能力可以独立禁用', () => {
  const { context, values } = makeTutorHarness();
  const profile = { goal: '上海高考英语' };
  values.set('smartLearningProfile', profile);
  const speaking = { id: 's1', type: 'speaking', prompt: '用英语回答。', goalKey: profile.goal, speech: { kind: 'topic' }, estimatedMinutes: 1 };
  const listening = { id: 'l1', type: 'question', prompt: '听后回答。', goalKey: profile.goal, audioUrl: 'audio.mp3', estimatedMinutes: 1 };
  const text = { id: 't1', type: 'question', prompt: '概括', goalKey: profile.goal, estimatedMinutes: 1 };
  values.set('smartLearningPausedActivities', [speaking, listening, text]);
  values.set('smartLearningActivityQueue', [speaking, listening, text]);
  const select = arg1 => context.actions['smart-learning-condition'].call({ dataset: { arg1 } });
  select('noMic');
  const menu = () => context.smartLearningResourceMenu(profile, 5);
  assert.equal(menu().speech, false);
  assert.deepEqual(Array.from(menu().resume, item => item.id), ['l1', 't1']);
  context.smartLearningResumeActivity('s1');
  assert.equal(context.smartLearningGetActiveActivity(), null);
  select('quiet');
  assert.equal(menu().audio, false);
  assert.deepEqual(Array.from(menu().queue, item => item.id), ['t1']);
  assert.equal(context.smartLearningStartQueuedActivity(5, true, 'l1'), false);
  assert.equal(context.smartLearningStartQueuedActivity(5), true);
  assert.equal(context.smartLearningGetActiveActivity().id, 't1');
  assert.equal(values.get('smartLearningActivityQueue').length, 2);
  context.smartLearningFinishSession();
  assert.equal(menu().speech, true);
  assert.equal(menu().audio, true);
});

test('作答中的停止按钮只取消导师请求，反馈照常完成，旧回复不会占用新活动', async () => {
  const { context, values } = makeTutorHarness();
  const profile = { goal: '学习采访' };
  values.set('smartLearningProfile', profile);
  const activity = context.smartLearningNormalizeActivity({ prompt: '设计一个追问。' });
  activity.draft = '你能给一个例子吗？';
  context.smartLearningSetActiveActivity(activity);
  const pending = {};
  context.callAPI = (_, opts) => new Promise(resolve => { pending[opts.learningAction] = { signal: opts.signal, resolve }; });
  const grade = context.smartLearningSubmitActivity();
  const chat = context.smartLearningSendMessage('为什么要追问？');
  assert.equal(pending.tutor.signal.aborted, false);
  context.actions['smart-learning-cancel-request']();
  assert.equal(pending.tutor.signal.aborted, true);
  assert.equal(pending.feedback.signal.aborted, false);
  pending.tutor.resolve('{"reply":"过期消息"}');
  pending.feedback.resolve('{"verdict":"formative","summary":"例子能帮助核实。"}');
  await Promise.all([chat, grade]);
  assert.equal(context.smartLearningGetActiveActivity().status, 'feedback');
  assert.equal(context.smartLearningLog().length, 1);
  assert.equal(context.smartLearningTutorRows(profile.goal).some(item => item.text === '过期消息'), false);
});

test('等待导师期间不消耗可用时间，切换账号后迟到的回复与界面字段均不可见', async () => {
  const { context, values } = makeTutorHarness();
  let account = 'one', finish;
  context.currentUser = () => account;
  values.set('smartLearningProfile', { goal: '英语发音' });
  context.smartLearningSetActiveActivity(context.smartLearningNormalizeActivity({ prompt: '写下一句英文。' }));
  assert.ok(vm.runInContext('smartLearningPracticeClock.from', context));
  context.callAPI = () => new Promise(resolve => { finish = resolve; });
  const chat = context.smartLearningSendMessage('可以提示一下吗？');
  assert.equal(vm.runInContext('smartLearningPracticeClock.from', context), null);
  const field = { value: '上一位学习者的目标' };
  const panel = { text: '旧消息', replaceChildren() { this.text = ''; } };
  context.document.getElementById = id => id === 'smartLearningGoal' ? field : id === 'smartLearningChat' ? panel : null;
  vm.runInContext('smartLearningRenderedProfile = {smartLearningGoal:"英语发音"}', context);
  account = 'two'; context.smartLearningHandleAccountChange();
  values.clear();
  values.set('smartLearningProfile', { goal: '英语发音' });
  finish('{"reply":"迟到的内容","activity":{"prompt":"上一账号的题目"}}');
  await chat;
  assert.equal(context.smartLearningTutorRows('英语发音').length, 0);
  assert.equal(context.smartLearningGetActiveActivity(), null);
  assert.equal(field.value, '');
  assert.equal(panel.text, '');
  assert.equal(vm.runInContext('smartLearningPracticeClock', context), null);
});

test('阶段测验可逐题续做，交卷后按 id 讲评，订正和撤销不会冲高初次水平', async () => {
  const { context, values } = makeTutorHarness();
  values.set('smartLearningProfile', { goal: '用英语确认交期' });
  const fields = [{ id: 'brief', label: '复述', kind: 'long' }, { id: 'question', label: '澄清', kind: 'text' }];
  const activity = context.smartLearningNormalizeActivity({
    type: '客户来信', prompt: '用英语完成两项任务', material: 'Please deliver the order by Friday.',
    track: 'language', hints: ['提示不可见'], checkpoint: true, fields
  });
  assert.equal(activity.layout, 'steps');
  assert.equal(activity.hints.length, 0);
  activity.responses.brief = 'The order is due on Friday.';
  context.smartLearningSetActiveActivity(activity);
  context.smartLearningPauseActivity();
  context.smartLearningResumeActivity(activity.id);
  const continued = context.smartLearningGetActiveActivity();
  assert.equal(continued.responses.brief, activity.responses.brief);
  assert.equal(context.smartLearningReadFields(continued).missing, '澄清');
  continued.responses.question = 'Would a partial shipment be acceptable?';
  context.smartLearningSetActiveActivity(continued);
  let calls = 0;
  context.callAPI = async (_, { learningContext: payload, learningAction }) => {
    calls++;
    assert.equal(learningAction, 'feedback');
    assert.equal(payload.activity.checkpoint, true);
    assert.ok(payload.learnerAnswer.includes(continued.responses.question));
    return JSON.stringify({ verdict: 'partial', summary: '理解正确，可询问具体时段。', correction: '补充时间。',
      abilityEvidence: [{ dimension: '书面表达', observed: '能澄清交付需求。' }],
      fieldFeedback: [
        { id: 'question', verdict: 'secure', comment: '能澄清部分交付的可行性。' },
        { id: 'invalid', comment: '多余的讲评' },
        { id: 'brief', verdict: 'partial', comment: '缺少时间段。' },
        { id: 'brief', comment: '重复的点评' }
      ] });
  };
  await context.smartLearningSubmitActivity();
  const graded = context.smartLearningGetActiveActivity();
  assert.equal(calls, 1);
  assert.equal(graded.status, 'feedback');
  assert.deepEqual(Array.from(graded.feedback.fieldFeedback, row => row.id), ['brief', 'question']);
  context.smartLearningReviseWork(graded.recordId);
  const edit = context.smartLearningGetActiveActivity();
  assert.equal(edit.type, '测验订正');
  assert.equal(edit.checkpoint, undefined);
  assert.equal(context.smartLearningSupportUsed(edit), '修改前稿');
  assert.equal(edit.responses.question, continued.responses.question);
  edit.responses.question = 'When will you be available?';
  context.smartLearningSetActiveActivity(edit);
  const undo = () => context.actions['smart-learning-revert-draft'].call({ dataset: { arg1: edit.id } });
  undo();
  assert.equal(context.smartLearningGetActiveActivity().responses.question, continued.responses.question);
  undo();
  assert.equal(context.smartLearningGetActiveActivity().responses.question, 'When will you be available?');
  context.smartLearningCorrectObservation(graded.recordId, 'mistaken');
  const profile = context.smartLearningCurrentProfile();
  assert.equal(context.smartLearningWorkContext(profile).length, 0);
  assert.equal(context.smartLearningLookupMenu(profile).work.length, 0);
  context.smartLearningCorrectObservation(graded.recordId, 'restore');
  assert.equal(context.smartLearningWorkContext(profile).length, 1);
});

test('延迟应用只在到期后提供，换材料独立作答后关闭，误判和撤销会同步反映', () => {
  const { context, values } = makeTutorHarness();
  const profile = { goal: '用英语确认交期' };
  values.set('smartLearningProfile', profile);
  const activity = context.smartLearningNormalizeActivity({ type: '邮件', prompt: '澄清客户的交期要求', track: 'language' });
  const result = { verdict: 'partial', summary: '漏了交期', evidence: '未说明对方预期时间', abilityEvidence: [],
    revisit: { target: '变更约定前先澄清限制', why: '上次漏了交期', afterDays: 3 } };
  const prior = context.smartLearningRecordEvidence(activity, result, 'I will deliver.');
  const queue = () => context.smartLearningPendingRevisits(profile.goal);
  assert.equal(queue()[0].due, false);
  assert.equal(context.smartLearningRevisitMenu(profile).length, 0);
  assert.equal(context.smartLearningPendingRevisits('目标二').length, 0);
  assert.equal(context.smartLearningRevisitSpec({ target: '伪造', afterDays: -1 }), null);
  values.get('smartLearningRevisits')[0].dueAt = Date.now() - 10;
  const contextForTutor = context.smartLearningTutorContext(profile, '继续学习');
  assert.equal(contextForTutor.availableTools.revisit[0].id, prior.id);
  assert.ok(context.smartLearningBindRevisit(activity, prior.id, contextForTutor, profile));
  const next = context.smartLearningNormalizeActivity({ type: '约时间', prompt: '请先明确对方能参加会议的时间。', track: 'language' });
  assert.equal(context.smartLearningBindRevisit(next, prior.id, contextForTutor, profile), '');
  const check = { verdict: 'secure', summary: '已澄清', abilityEvidence: [] };
  context.smartLearningRecordEvidence({ ...next, hintsShown: 1 }, check, 'When can you attend?');
  assert.equal(queue().length, 1);
  const retry = context.smartLearningRecordEvidence(next, check, 'What would be the earliest possible time for you?');
  assert.equal(retry.repeated, true);
  assert.equal(retry.transfer, false);
  assert.equal(queue().length, 1);
  const changed = context.smartLearningNormalizeActivity({ type: '出差', prompt: '向同事确认布展之前的交付截止时间。', track: 'language' });
  assert.equal(context.smartLearningBindRevisit(changed, prior.id, contextForTutor, profile), '');
  const fresh = context.smartLearningRecordEvidence(changed, check, 'When does the stand need to be ready?');
  assert.equal(fresh.transfer, true);
  assert.equal(queue().length, 0);
  context.smartLearningCorrectObservation(fresh.id, 'seen');
  assert.equal(queue().length, 1);
  context.smartLearningCorrectObservation(prior.id, 'mistaken');
  assert.equal(queue().length, 0);
  context.smartLearningCorrectObservation(prior.id, 'restore');
  assert.equal(queue().length, 1);
  context.smartLearningCorrectObservation(fresh.id, 'restore');
  assert.equal(queue().length, 0);
});

test('同名能力分别累计，纯选择或配对不构成真实英语产出证据', () => {
  const { context, values } = makeTutorHarness();
  const profile = { goal: '英语综合能力达到 CEFR C1' };
  values.set('smartLearningProfile', profile);
  const a = context.smartLearningNormalizeActivity({ type: '阅读', prompt: '阅读邮件并复述', track: 'language' });
  const b = context.smartLearningNormalizeActivity({ type: '真假辨认', prompt: '根据原文判断', track: 'language',
    fields: [{ kind: 'single', label: '作者支持吗', options: ['是', '否'] }, { kind: 'long', label: '其他想法', optional: true }] });
  assert.equal(a.track, 'language');
  assert.equal(b.track, 'exam');
  const result = { verdict: 'secure', summary: '理解正确', abilityEvidence: [{ dimension: '阅读理解', observed: '看出了观点。' }] };
  context.smartLearningRecordEvidence(a, result, '作者赞成。');
  b.responses = { [b.fields[0].id]: 0 };
  context.smartLearningRecordEvidence(b, { ...result, fieldFeedback: [{ id: b.fields[0].id, verdict: 'secure' }] }, '是');
  const baseline = context.smartLearningBaselineSummary(profile);
  assert.deepEqual(Array.from(baseline.dimensions, d => [d.track, d.name, d.sampleCount]), [['language', '阅读理解', 1], ['exam', '阅读理解', 1]]);
  for (const dimension of ['发音与流利度', '口头表达', '听力理解', '词汇量']) {
    const ev = context.smartLearningFilterAbilityEvidence(a, { ...result, abilityEvidence: [{ dimension, observed: '无关推断' }] });
    assert.equal(ev.abilityEvidence.length, 0, dimension);
  }
});

test('查阅只接受当前目标的记录和已核对的原题，等待查阅期间切换目标不会安排旧题', async () => {
  const { context, values } = makeTutorHarness();
  const goal = '上海英语高考';
  values.set('smartLearningProfile', { goal });
  context.window = { SHANGHAI_PRACTICE_BANK: { translate: [
    { id: 't1', paperTitle: '秋季考试', origin: '上海', prompt: '他是我的朋友。', ref: 'He is my friend.' }
  ] } };
  const seen = [];
  context.callAPI = async (_, options) => {
    seen.push(options.learningContext);
    return JSON.stringify(seen.length === 1 ? { lookup: { kind: 'preview', dimension: '翻译' } } :
      { reply: '请直接做下面这道原题。', use: { kind: 'preview' } });
  };
  await context.smartLearningSendMessage('实际查阅一道翻译原题再给我。');
  const preview = context.smartLearningGetActiveActivity();
  assert.equal(seen.length, 2);
  assert.equal(preview.source, 'bank_writing');
  assert.equal(preview.prompt, seen[1].lookupResult.prompt);
  assert.equal(preview.answer, seen[1].lookupResult.answerForTutorOnly);
  const profile = context.smartLearningCurrentProfile();
  values.set('smartLearningWorks', [{ id: 'old', goalKey: '另一目标', activity: { prompt: '旧题' } }]);
  const ask = context.smartLearningTutorContext(profile, '查看作品');
  assert.equal(context.smartLearningLookup({ kind: 'work', id: 'old' }, profile, ask, {}).unavailable, true);
  let resolve;
  context.callAPI = () => new Promise(done => { resolve = done; });
  const turn = context.smartLearningSendMessage('再换一道');
  context.smartLearningUpdateProfile({ goal: '学习写作' });
  resolve('{"lookup":{"kind":"preview","dimension":"翻译"}}');
  await turn;
  assert.equal(context.smartLearningGetActiveActivity(), null);
  assert.equal(context.smartLearningTutorRows('学习写作').length, 0);
});

test('超长历史缩减时保留本次指令、完整材料和作答，不改写原始存储', () => {
  const { context } = makeTutorHarness();
  const input = { currentMessage: '本次任务', profile: { goal: '自学' }, learnerAnswer: '原'.repeat(14000),
    selectedMaterials: [{ content: '甲'.repeat(9000) }], conversationHistory: Array(10).fill({ text: '长'.repeat(10000) }) };
  const compact = context.smartLearningFitContext(input);
  assert.ok(JSON.stringify(compact).length < 110000);
  assert.equal(compact.currentMessage, input.currentMessage);
  assert.equal(compact.learnerAnswer, input.learnerAnswer);
  assert.equal(compact.selectedMaterials[0].content.length, 9000);
  assert.equal(input.conversationHistory.length, 10);
});

