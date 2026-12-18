/* Offline editorial sets. Each gap is keyed to the original wording and paragraph. */
'use strict';

const BETA_READING_BANK = (() => {
  const bank = Object.create(null);
  const define = (title, cloze, grammar, sentences, extras, comprehension) => {
    const anchor = ([paragraph, quote]) => ({ paragraph, quote });
    const rotate = (correct, distractors, index) => {
      const answer = (index * 3 + 1) % (distractors.length + 1);
      const options = [...distractors];
      options.splice(answer, 0, correct);
      return { options, answer };
    };
    const options = [sentences[2][1], extras[0], sentences[4][1], sentences[0][1], extras[1], sentences[3][1], sentences[1][1]];
    bank[title] = [
      ...cloze.map(([paragraph, quote, distractors, explanation], index) =>
        ({ type: 'cloze', anchor: { paragraph, quote }, ...rotate(quote, distractors, index), explanation })),
      ...grammar.map(([paragraph, quote, hint, explanation]) =>
        ({ type: 'grammar', anchor: { paragraph, quote }, answer: quote, hint, explanation })),
      { type: 'seven', gaps: sentences.map(anchor), options, answer: sentences.map(([, sentence]) => options.indexOf(sentence)),
        explanation: '用段落主旨、前后句的指代以及例证与结论之间的关系判断。' },
      ...comprehension.map(([q, correct, distractors, evidence, explanation], index) =>
        ({ type: 'reading', q, ...rotate(correct, distractors, index + 1), evidence, explanation }))
    ];
  };
  define('How Cities Learn to Adapt', [
    [0, 'absorb', ['assign', 'exclude', 'standardize'], '后文强调城市吸收多种要素，产生非预期变化。'],
    [0, 'refuge', ['boundary', 'obstacle', 'landmark'], '热浪期间公园提供乘凉避难处。'],
    [1, 'reach', ['finance', 'authorize', 'design'], '设施有效取决于居民实际上能否到达使用。'],
    [2, 'observation', ['enforcement', 'forecasting', 'negotiation'], '后面通过访谈和传感器观察实际情况。'],
    [3, 'embarrassment', ['achievement', 'compromise', 'exception'], '与 hidden 呼应的是可能令人难堪的失败。'],
    [4, 'infrastructure', ['representation', 'legislation', 'administration'], '段落将社会机构和有形基础设施并列。'],
    [5, 'vulnerable', ['influential', 'independent', 'long-standing'], '韧性特别关照在灾害中容易受伤害的居民。'],
    [6, 'sightlines', ['timetables', 'boundaries', 'detours'], '路口最需要保护交通参与者的视线。'],
    [6, 'tradeoffs', ['instructions', 'forecasts', 'exceptions'], '前文几个群体的需求彼此牵制，需要权衡。'],
    [7, 'reinforce', ['conceal', 'reverse', 'measure'], '平均分配看似公平，却会加剧而非改变已有不平等。'],
    [7, 'exposure', ['resistance', 'response', 'access'], '按危险暴露程度和应对资源评估需要。'],
    [8, 'watering', ['reporting', 'signposting', 'campaigning'], '证据应指导直接影响树木存活的维护。'],
    [9, 'maintenance', ['consultation', 'demolition', 'inauguration'], '建筑拨款不一定覆盖建成后多年的维护。'],
    [9, 'estimate', ['defer', 'recover', 'dismiss'], '规划时要提前估算后续费用。'],
    [10, 'conceal', ['predict', 'resolve', 'reproduce'], '图纸可能掩盖实际出行中才见到的问题。'],
    [11, 'institutional memory', ['public mandate', 'financial leverage', 'technical consensus'], '后面解释后来者可回查经验，体现制度记忆。'],
    [11, 'overlooked', ['consulted', 'represented', 'reimbursed'], '回顾哪些群体先前被遗漏。'],
    [11, 'headlines', ['budgets', 'records', 'simulations'], 'left the headlines 指新闻关注结束。'],
    [12, 'confidence', ['efficiency', 'accessibility', 'visibility'], '让咨询流于形式会削弱公众信任。'],
    [12, 'transparency', ['uniformity', 'urgency', 'autonomy'], '公开进展和失败体现透明。']
  ], [
    [0, 'redesigned', 'redesign', '过去分词作后置定语，与 street 为被动关系。'],
    [1, 'whether', '', '介词 on 后接表示“是否”的宾语从句。'],
    [2, 'earlier', 'early', '后有 than，使用比较级。'],
    [3, 'while', '', '连接两个对照分句，突出收益和成本出现时间的差异。'],
    [4, 'has already been built', 'build', '信任在危机前已建立，用现在完成时的被动。'],
    [6, 'damaging', 'damage', 'about 的宾语是 roots damaging pavements 这一动名词结构。'],
    [8, 'Counting', 'count', '动名词短语作主语，谓语为 is。'],
    [9, 'before', '', '先估算长期成本，再庆祝投资。'],
    [11, 'Neither', '', '指专家与居民两类知识里的任意一类都不充分。'],
    [10, 'carrying', 'carry', '现在分词主动修饰 people。']
  ], [
    [1, 'None of these measures works alone.'],
    [3, 'Communities need ways to measure progress, publish results, and correct mistakes.'],
    [5, 'It does not promise that disruption can be eliminated.'],
    [8, 'A city could track shade at different times, compare summer temperatures, and ask residents how they use the street.'],
    [12, 'Officials who publish both progress and failure give residents a reason to continue participating.']
  ], [
    'These measures are chiefly useful once each neighborhood has obtained an identical share of the budget.',
    'In practice, the easiest way to judge such work is to compare the dates of the opening ceremonies.'
  ], [
    ['Why does the author contrast what sensors reveal with what a map cannot explain?',
      'To distinguish measuring patterns from understanding the reasons behind behavior.',
      ['To suggest that interviews can replace all measurement on small projects.', 'To argue that sensors should only be used after a redesign has failed.', 'To explain why officials and residents cannot use the same evidence.'],
      'a map cannot explain why a parent avoids a crossing', '对比说明记录现象和解释行为原因是两件事。'],
    ['Which outcome would the author treat as the strongest evidence that a tree scheme is working?',
      'Previously exposed pedestrians actually experience cooler journeys.',
      ['Districts receive an identical number of newly planted trees.', 'A larger share of the construction budget is spent on trees.', 'The scheme attracts more public attention than its pilot did.'],
      'it does not show whether they survived or whether pedestrians actually feel cooler', '作者比起种树数量更重视居民的实际乘凉收益。'],
    ['What concern connects the fountain example with the discussion of institutional memory?',
      'A project can lose the benefit of past work unless someone carries its lessons and duties forward.',
      ['Several departments should independently set technical standards for every project.', 'Once a facility fails, its earlier planning decisions are of little practical value.', 'Long-term decisions are best left to the team that funded the original project.'],
      'everyone can assume that someone else will repair a broken fountain', '例子强调责任和经验不能在交接中丢失。'],
    ['What distinction explains why the example of a bench matters?',
      'Meeting a formal accessibility condition does not guarantee a usable everyday space.',
      ['Designing for the elderly usually makes the same facility unsuitable for families.', 'A technically flawed object may still be useful if residents understand its purpose.', 'Residents judge streets mainly by whether they can stop and rest.'],
      'technically accessible but unpleasant to use', '技术上可达与体验上可用有区别。'],
    ['Which approach best reflects the author’s view of uncertainty?',
      'Tell residents what remains unknown and give them a role in revising the decision.',
      ['Wait until expert predictions agree before informing residents about risks.', 'Publish only validated outcomes so public confidence is protected from reversals.', 'Let each neighborhood decide which technical risks are relevant to it.'],
      'what is known, what is being tested, and how a decision can be revised', '明确不确定性和纠正渠道有助于合作。']
  ]);
  define('The Quiet Value of Repair', [
    [0, 'chore', ['investment', 'demonstration', 'transaction'], '家务杂事与后文的公共价值构成转折。'],
    [0, 'demand', ['provision', 'capacity', 'substitute'], '延长物品寿命会减少购买新材料的需求。'],
    [1, 'preserves', ['centralizes', 'conceals', 'questions'], '手艺传承使知识得到保存。'],
    [1, 'magic', ['instruction', 'design', 'evidence'], '不是魔法，而是可以理解的具体设计决定。'],
    [2, 'sealed', ['portable', 'assembled', 'labeled'], '上下文是厂商封闭组件造成维修困难。'],
    [2, 'compatible', ['competitive', 'identical', 'consistent'], '要让创新与责任兼容。'],
    [3, 'dimension', ['exception', 'barrier', 'priority'], '新段展开维修的社会层面。'],
    [3, 'exchange', ['assessment', 'display', 'division'], '多人分享不同能力，区别于单向购买。'],
    [4, 'ownership', ['cooperation', 'manufacturing', 'confidence'], '接下来讨论拥有者与物品更长久的关系。'],
    [5, 'diagnosis', ['assembly', 'replacement', 'maintenance'], '这一段强调先找到故障原因。'],
    [5, 'assumption', ['measurement', 'symptom', 'conclusion'], '指出所见现象与未经验证的假设不同。'],
    [6, 'insulation', ['ownership', 'temperature', 'appearance'], '电气绝缘不明会令维修不安全。'],
    [6, 'insufficient', ['controversial', 'irrelevant', 'inconsistent'], '知道何时工具和信息不够是良好判断的一部分。'],
    [7, 'assemble', ['repair', 'inspect', 'recycle'], '封装常降低装配成本，却可能抬高维修成本。'],
    [7, 'durability', ['complexity', 'availability', 'portability'], '能维修带来更长的产品使用寿命。'],
    [8, 'subsidize', ['evaluate', 'authorize', 'supervise'], '前文说人工和运输太贵，志愿者不应填补所有成本。'],
    [9, 'wear', ['weight', 'material', 'balance'], '观察刹车调整，有助于辨认零部件磨损。'],
    [10, 'deliberate', ['predictable', 'urgent', 'technical'], '后面的双问邀请仔细斟酌更换是否真有好处。'],
    [11, 'threshold', ['incentive', 'demand', 'deadline'], '借工具等机制降低参与门槛。'],
    [12, 'hazard', ['expense', 'delay', 'compromise'], '用心诊断避免安全隐患扩大，与段末安全判断呼应。']
  ], [
    [7, 'than', '', 'cheaper 与 than 构成比较结构。'],
    [1, 'passing', 'pass', 'are 后的现在分词构成进行时。'],
    [2, 'by', '', 'by doing 表示通过何种方式。'],
    [3, 'while', '', '两人角色形成对照和互补。'],
    [4, 'should be left', 'leave', '不安全的工作应留给专业人员，主语承受动作。'],
    [6, 'which', '', 'which tasks 是 explain 中带名词的间接疑问。'],
    [7, 'held', 'hold', '过去分词作后置定语，表示箱体由螺钉固定。'],
    [8, 'nor', '', '前面是否定句，nor 引出否定并列及倒装。'],
    [9, 'being adjusted', 'adjust', 'watch + 宾语 + being done，看到刹车正在被调整。'],
    [10, 'although', '', '补丁可见与衣服依然有价值之间存在让步。']
  ], [
    [0, 'The decision may appear small, but repeated across a neighborhood it can change what shops sell and what manufacturers design.'],
    [5, 'Replacing parts at random wastes money and may create new dangers.'],
    [8, 'Cleaning a filter or tightening a loose screw may prevent an expensive failure later.'],
    [10, 'This does not require everyone to reject new products.'],
    [11, 'That memory prevents every new learner from repeating the same experiment and makes practical knowledge easier to pass on.']
  ], [
    'These losses can be avoided most reliably when every household owns a complete set of professional tools.',
    'For this reason, local businesses usually advertise only products that have already been restored.'
  ], [
    ['Why does the author distinguish an observation from an assumption?',
      'Finding a fault requires testing an explanation against clues, rather than treating it as established.',
      ['Knowing what caused earlier faults lets repairers dispense with tests on similar objects.', 'Untrained repairers should collect observations and leave every decision to professionals.', 'A more powerful tool can correct most mistakes caused by a poor diagnosis.'],
      'Volunteers begin by asking when the problem appeared and what happened immediately before it.', '先收集时间和事件线索，再验证原因。'],
    ['Why would the author welcome labels about spare parts?',
      'They would make the long-term implications of a purchase easier for customers to weigh.',
      ['They would make comparing initial prices less important than comparing brands.', 'They would solve the labour-cost problem by reducing the time taken to supply parts.', 'They would establish a minimum lifespan for products using sealed cases.'],
      'could make these hidden differences easier to compare', '标注把日常很难看见的长期成本显性化。'],
    ['Which decision best fits the passage’s account of a responsible workshop?',
      'Explain the risk and refer a damaged battery to a suitably equipped specialist.',
      ['Let learners start with a low-cost electrical item even when its insulation is uncertain.', 'Try basic fixes whenever expert repair would cost more than a replacement.', 'Keep unsuccessful diagnoses informal so volunteers will continue taking part.'],
      'are not suitable opportunities for casual experimentation', '段落将受损电池列为不宜随意尝试维修的对象。'],
    ['What role does visible mending play in the author’s argument?',
      'It illustrates how an apparent imperfection can carry evidence of use and care.',
      ['It shows that customers prefer repaired clothes when new garments are expensive.', 'It provides an example of workshops replacing the services of designers.', 'It suggests that manufacturers could remove the need for ordinary repairs by redesigning clothing.'],
      'turning damage into a record of use', '补丁保留使用痕迹，重新定义价值。'],
    ['What would count as success even if a workshop repairs few objects?',
      'Participants learn to diagnose problems and pass on reliable knowledge to others.',
      ['Participants begin to rely exclusively on the workshop for routine maintenance.', 'The workshop accumulates a wider range of tools than a local repair business.', 'The workshop persuades members to value old objects regardless of their safety.'],
      'a community better able to investigate problems, share knowledge, and decide what deserves continued care', '文章把社区解决问题和共享知识的能力视为更长期的成效。']
  ]);
  return bank;
})();

