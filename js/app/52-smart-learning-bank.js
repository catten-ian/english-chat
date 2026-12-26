/* ============================================================
   App module: Smart Learning original Shanghai questions and local grading
   只从随应用发布的试卷中抽题，保留原始材料、选项顺序与题库答案。
   ============================================================ */
'use strict';

const SMART_LEARNING_BANK_DIMENSIONS = Object.freeze({
  reading: '阅读理解', cloze: '词汇与语法运用', listening: '听力理解'
});

function smartLearningBankRows(type) {
  // questionBankEntries also includes generated and learner-authored material.
  const rows = typeof window !== 'undefined' && window.SHANGHAI_PRACTICE_BANK?.[type];
  return Array.isArray(rows) ? rows : [];
}

function smartLearningBankPlainText(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit &&
    !/\[\[|\]\]|\u0000|\ufffd|【答案】|【解析】|参考答案|答案解析|\banswer key\b/i.test(value);
}

function smartLearningBankChoice(question) {
  const options = question?.options;
  return Array.isArray(options) && options.length === 4 &&
    Number.isInteger(question.answer) && question.answer >= 0 && question.answer < 4 &&
    Array.from(options).every(text => smartLearningBankPlainText(text, 300) && !/^[A-D][.．、)]\s+/i.test(text.trim())) &&
    new Set(options.map(text => text.trim().toLowerCase().replace(/\s+/g, ' '))).size === 4;
}

function smartLearningBankInterestScorer(interests) {
  const topics = String(interests || '').split(/[，,、。；;\n]/).filter(value => !/不喜欢|不要|讨厌|避免|排除|\bavoid\b/i.test(value)).join(' ');
  if (!topics.trim()) return () => 0;
  const terms = (topics.toLowerCase().match(/[a-z]{4,}/g) || []).filter(word => !/^(like|love|about|enjoy|with|interested)$/.test(word)).slice(0, 12);
  // Repeated topic words have more weight than a single incidental mention.
  const patterns = [
    [/科技|人工智能|编程|计算机|\bai\b/i, /\b(?:technolog\w*|computer\w*|robot\w*|software|artificial intelligence|AI)\b/],
    [/动物|自然|环保|生态/, /\b(?:animal\w*|wildlife|wild|forest\w*|conservation|climate|environment\w*|species)\b/i],
    [/旅行|旅游|地理/, /\b(?:travel\w*|touris\w*|geograph\w*|destination\w*)\b/i],
    [/体育|运动|健身/, /\b(?:sports?|athlete\w*|fitness|soccer|basketball|swimming|cycling)\b/i],
    [/美食|烹饪|做饭/, /\b(?:cook\w*|recipe\w*|kitchen|restaurant\w*|cuisine)\b/i],
    [/音乐|乐器/, /\b(?:music\w*|piano|violin|guitar|concert\w*)\b/i],
    [/天文|航天|太空/, /\b(?:planet\w*|universe|astronaut\w*|astronom\w*|galax\w*)\b/i]
  ].filter(([keyword]) => keyword.test(topics)).map(([, pattern]) => pattern.source);
  if (terms.length) patterns.push('\\b(?:' + terms.join('|') + ')\\b');
  if (!patterns.length) return () => 0;
  const matcher = new RegExp(patterns.join('|'), 'gi');
  return text => Math.min(3, text.match(matcher)?.length || 0) * 6;
}

function smartLearningBankClozeSentences(material) {
  const contexts = new Map();
  for (const sentence of material.match(/[^.!?\n]+[.!?]*/g) || []) {
    const gaps = [...sentence.matchAll(/\[(\d+)\]/g)];
    // Other blanks in this sentence could be essential to choosing the right answer.
    if (gaps.length === 1 && sentence.length <= 650) contexts.set(Number(gaps[0][1]), sentence.trim());
  }
  return contexts;
}

function smartLearningBankMethod(type, question) {
  if (type === 'listening') return question.passageAudio ? '听力 · 成组材料' : '听力 · 短对话';
  if (type === 'cloze') return '完形 · 语境选词';
  if (/\b(mainly|main idea|best title|purpose|summari[sz]e|central idea)\b/i.test(question.q)) return '阅读 · 主旨与意图';
  if (/\b(infer\w*|implies|implied|imply|suggests?|conclude\w*|attitude|most likely)\b/i.test(question.q)) return '阅读 · 推断';
  return '阅读 · 文本理解';
}

function smartLearningBankStudyStep(method) {
  switch (method) {
    case '阅读 · 主旨与意图': return '用一句话概括每段在说什么，再排除只覆盖一个例子的选项。';
    case '阅读 · 推断': return '圈出支持推断的原句，把原文能证明的部分和自己的猜测分开。';
    case '完形 · 语境选词': return '把两个最接近的选项分别放回原句，比较搭配和上下文的逻辑。';
    case '听力 · 短对话': return '对照原文找到决定答案的那句话，再收起原文重听，留意说话人和转折。';
    case '听力 · 成组材料': return '先对照原文定位关键细节，再收起原文，重听时只记人物、事件和条件。';
    default: return '找到最能支持答案的原句，对比选项有没有偷换人物、时间或范围。';
  }
}

function smartLearningBankHints({ method, question, material, number, sentence }) {
  // Before submission use only the visible stem and material, never the answer or audio script.
  if (method === '听力 · 短对话') return [
    '先扫一遍四个选项，判断它们主要差在人物、时间、地点，还是说话人的态度。',
    '分开记第一位和第二位说话人的意思。听到转折或否定时，检查谁改变了原先的判断。'
  ];
  if (method === '听力 · 成组材料') return [
    '先把各选项不同的关键词找出来，听的时候只记能区分它们的信息。',
    '听提问时先确定是在问整段主旨还是某个细节。再用自己的话回答一次，最后对照选项。'
  ];
  if (method === '完形 · 语境选词') {
    const position = sentence.indexOf('[' + number + ']');
    const start = Math.max(0, position - 95);
    const end = Math.min(sentence.length, position + 110);
    const excerpt = (start ? '…' : '') + sentence.slice(start, end) + (end < sentence.length ? '…' : '');
    return ['先不看选项，试着用中文说出这处空缺的大意，再判断需要什么词性。', '只看这处搭配，逐个代入候选项。\n' + excerpt];
  }
  if (method === '阅读 · 主旨与意图') return [
    '读完每一段，只留一个关键词。看看这些词共同指向什么。',
    '先遮住选项，用一句话说出作者想让读者知道什么，再排除只概括某一段的说法。'
  ];
  const first = method === '阅读 · 推断'
    ? '先区分文中明确说过的事实和从事实推出的结论。哪一步需要额外假设？'
    : '先确定题干问的是谁、哪件事以及什么条件，再回原文找线索。';
  const paragraphs = material.split(/\n\s*\n/);
  const anchors = (question.q.match(/[a-z]{5,}/ig) || []).sort((a, b) => b.length - a.length);
  for (const word of anchors) {
    if (/^(which|according|passage|statement|following|paragraph|description|author|probably|implies|suggests|about|article|would|could|should|example|meaning|learned|inferred|correct)$/i.test(word)) continue;
    const pattern = new RegExp('\\b' + word + '\\b', 'i');
    const matches = paragraphs.filter(paragraph => pattern.test(paragraph));
    if (matches.length === 1 && paragraphs.length > 1) return [first, '从含有题干关键词 “' + word + '” 的那一段读起，连同前后句一起核对选项。'];
  }
  return [first, '把两个最难区分的选项分别改写成一句话，检查原文有没有支持其中的每个条件。'];
}

function smartLearningBankActivity(profile, {
  dimension, minutes, excludeIds = [], kind = 'diagnosis', reason = '', difficulty = '', selectedByTutor = false
} = {}) {
  const target = [profile?.goal, profile?.domain, profile?.outcome].filter(Boolean).join(' ');
  const type = Object.keys(SMART_LEARNING_BANK_DIMENSIONS).find(key => SMART_LEARNING_BANK_DIMENSIONS[key] === dimension);
  const budget = Number(minutes);
  const exam = typeof smartLearningTargetKind === 'function'
    ? smartLearningTargetKind(profile) === 'shanghai_gaokao' : /高考英语|英语高考|shanghai.*gaokao/i.test(target);
  const englishPractice = selectedByTutor && typeof smartLearningIsLanguageProfile === 'function' && smartLearningIsLanguageProfile(profile);
  if (!type || !(exam || englishPractice) || !Number.isFinite(budget) || budget < 2) return null;
  const excluded = new Set(Array.from(excludeIds || [], id => String(id).replace(/^(?:group|source):/, '')));
  const easier = /easy|easier|lower|基础|简单|降低|入门/i.test(difficulty);
  const harder = /hard|challenge|advanced|higher|挑战|提高|进阶|困难/i.test(difficulty);
  const interestScore = smartLearningBankInterestScorer(profile?.interests);
  const focus = String(profile?.requestedFocus || '');
  const preferred = /推断|推理|隐含|言外|infer|impl(?:y|ies)|suggest/i.test(focus) ? '阅读 · 推断'
    : /主旨|大意|标题|意图|main idea|title|purpose/i.test(focus) ? '阅读 · 主旨与意图'
      : /细节|定位|detail/i.test(focus) ? '阅读 · 文本理解' : '';
  const listening = type === 'listening';
  const cloze = type === 'cloze';
  const clipPattern = /^img\/exam-assets\/shanghai-2027-1\/bkres\/\d+\.mp3$/;
  const existingMaterials = new Map();
  let best = null;
  for (const row of smartLearningBankRows(type)) {
    if (typeof row?.id !== 'string' || !row.id.startsWith('sh-exam:' + type + ':') ||
        !row.paperTitle || !row.title || !Array.isArray(row.questions)) continue;
    if (listening) {
      // A full-paper MP3 or the recording of a question alone cannot stand in for the stimulus.
      if (row.id !== window.SHANGHAI_2027_EXAM?.listeningId || row.questions.length !== 20) continue;
    } else {
      // The in-page activity uses plain text and would truncate longer material.
      if (!row.origin || !smartLearningBankPlainText(row.passage, 2800)) continue;
      if (cloze) {
        const gaps = [...row.passage.matchAll(/\[(\d+)\]/g)];
        if (gaps.length !== row.questions.length || gaps.some((gap, i) => Number(gap[1]) !== i + 1)) continue;
      }
    }
    const material = listening ? '' : row.passage.trim();
    const words = material ? material.split(/\s+/).length : 0;
    if (!listening && words < 35) continue;
    let groupId = row.id;
    if (!listening) {
      const normalized = material.toLowerCase().replace(/\s+/g, ' ');
      groupId = existingMaterials.get(normalized) || row.id;
      existingMaterials.set(normalized, groupId);
    }
    if (excluded.has(row.id) || excluded.has(groupId)) continue;
    const contexts = cloze ? smartLearningBankClozeSentences(material) : null;
    const interest = interestScore(material);
    for (const [index, question] of row.questions.entries()) {
      const number = index + 1;
      const sourceId = row.id + ':q' + number;
      if (excluded.has(sourceId) || !smartLearningBankChoice(question)) continue;
      let evidenceGroup = groupId;
      if (listening) {
        if (!clipPattern.test(question.audio) || !smartLearningBankPlainText(question.transcript, 1700) ||
            !smartLearningBankPlainText(question.question, 160)) continue;
        if (index >= 10 ? !clipPattern.test(question.passageAudio) : !!question.passageAudio) continue;
        evidenceGroup += ':' + (question.passageAudio || question.audio).split('/').pop();
        if (excluded.has(evidenceGroup)) continue;
      } else if (!cloze && (!smartLearningBankPlainText(question.q, 1800) ||
          /\b(underlined|highlighted|in bold|italicized|diagram|graph|picture|illustration|figure|chart)\b/i.test(question.q))) continue;
      const promptWords = [question.q || '', ...question.options].join(' ').trim().split(/\s+/).length;
      // Original short clips last 14–21 s; the recorded groups include 145–201 s of material.
      const estimatedMinutes = listening ? (question.passageAudio ? 5 : 2) : 1 + Math.ceil((words + promptWords) / 135);
      if (estimatedMinutes > budget) continue;
      const method = smartLearningBankMethod(type, question);
      // Length and task form guide selection only. They are not calibrated difficulty scores.
      const challenge = method === '阅读 · 推断' || method === '阅读 · 主旨与意图' || !!question.passageAudio;
      const load = Math.abs(words + promptWords - (easier ? 300 : harder ? 480 : 395));
      let rank = (listening ? interestScore(question.transcript) : interest) + (Number(row.year) || 0);
      if (preferred && method === preferred) rank += 200;
      if (listening) rank += challenge === harder ? 50 : 0;
      else {
        rank -= load / 8;
        if (!cloze && (harder || easier)) rank += challenge === harder ? 30 : 0;
        if (cloze && !contexts.has(number)) continue;
      }
      if (!best || rank > best.rank) best = { row, question, number, material, estimatedMinutes, method, sourceId, evidenceGroup, rank, sentence: contexts?.get(number) };
    }
  }
  if (!best) return null;
  const { row, question, number, material, estimatedMinutes, method, sourceId, evidenceGroup } = best;
  const label = listening ? '听力第 ' + number + ' 题' : cloze ? '完形第 ' + number + ' 空' : '篇内第 ' + number + ' 题';
  const options = question.options.map(text => text.trim());
  const correctIndex = question.answer;
  const answer = ['题库答案 · ' + 'ABCD'[correctIndex] + '. ' + options[correctIndex]];
  if (listening) answer.push('听力原文\n' + question.transcript.trim() + '\nQ: ' + question.question.trim());
  if (cloze) answer.push('代回原句\n' + best.sentence.replace('[' + number + ']', () => options[correctIndex]));
  if (smartLearningBankPlainText(question.explanation, 2200 - answer.join('\n\n').length - 2)) answer.push(question.explanation.trim());
  return {
    type: kind === 'diagnosis' ? 'diagnosis' : 'question', title: method,
    source: 'bank', sourceId, evidenceGroup, sourceLabel: row.title + ' · ' + label,
    prompt: listening ? '听完录音，选出最符合所听内容的一项。'
      : cloze ? '文中 [' + number + '] 应填入哪一项？' : question.q.trim(),
    material, estimatedMinutes, options, correctIndex, answer: answer.join('\n\n'),
    hints: kind === 'diagnosis' ? [] : smartLearningBankHints(best),
    instructions: listening ? (question.passageAudio ? '先浏览选项，再依次听材料和提问。' : '先浏览选项，再听对话和提问。')
      : cloze ? '只需选择这个空的答案，其他编号的空不用填写。' : '阅读完整材料，选择一个最佳答案。',
    success: listening ? '听出决定答案的关键信息。' : cloze ? '选项放回原句后，搭配和文意都成立。' : '能用原文证据支持自己的选择。',
    diagnosticDimensions: [dimension], diagnosticMethod: method,
    diagnosticReason: reason || (listening ? '先听一段原声，看看能否从连续语流中抓住关键信息。'
      : cloze ? '用一处独立的空，看看你能否同时顾及词语搭配和前后文。' : '用一篇完整原文，看看你能否根据文本判断选项。'),
    diagnosticImpact: '这是一份局部样本。导师会结合目标和其他记录判断是否需要进一步了解。',
    ...(listening ? { audioUrl: question.audio, passageAudioUrl: question.passageAudio || '' } : {})
  };
}

function smartLearningGradeBankActivity(activity, selectedIndex) {
  if (activity?.source !== 'bank') return null;
  const selected = typeof selectedIndex === 'string' && /^[0-3]$/.test(selectedIndex) ? Number(selectedIndex) : selectedIndex;
  if (!Number.isInteger(selected) || selected < 0 || selected >= 4) return null;
  // Recheck the bundled key and option order when resuming an older saved activity.
  const match = /^(sh-exam:(reading|cloze|listening):[^:]+):q([1-9]\d*)$/.exec(activity.sourceId || '');
  if (!match) return null;
  const [, rowId, type, number] = match;
  const row = smartLearningBankRows(type).find(item => item?.id === rowId);
  const question = row?.questions?.[Number(number) - 1];
  if (!smartLearningBankChoice(question) || question.answer !== activity.correctIndex ||
      !Array.isArray(activity.options) || activity.options.length !== 4 ||
      question.options.some((option, i) => option.trim() !== activity.options[i])) return null;
  const correct = selected === question.answer;
  const dimension = SMART_LEARNING_BANK_DIMENSIONS[type];
  const method = smartLearningBankMethod(type, question);
  const choice = index => 'ABCD'[index] + '. ' + activity.options[index];
  const result = correct ? '本题答对' : '本题答错';
  const observed = (activity.sourceLabel || row.title) + ' · ' + result + '，选择 ' + 'ABCD'[selected] +
    (correct ? '' : '，题库答案为 ' + 'ABCD'[question.answer]) + '。';
  return {
    verdict: correct ? 'secure' : 'needs_work', verdictLabel: result, score: null,
    summary: result + '，你选择了 ' + choice(selected),
    strength: correct ? '你的选择与这道原题的答案一致。' : '',
    correction: correct ? '' : '题库答案为 ' + choice(question.answer),
    evidence: observed, skill: dimension,
    abilityEvidence: [{ dimension, observed, estimate: method + ' · ' + result, confidence: 'low' }],
    nextStep: smartLearningBankStudyStep(method)
  };
}
