/* ============================================================
   App module: Smart Learning performance references for English tasks.
   Difficulty is proposed before an attempt and is never a certificate.
   ============================================================ */
'use strict';

const SMART_LEARNING_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const SMART_LEARNING_MODALITIES = Object.freeze({
  reading: '阅读理解', listening: '听力理解', writing: '书面表达', speaking: '口头表达',
  interaction: '互动交流', mediation: '中介与转述'
});
// Local examples of tasks at adjacent levels, informed by the Council of
// Europe's CEFR self-assessment grid and Companion Volume (2020). These are
// teaching examples in Chinese, not quotations or an official test scale.
const SMART_LEARNING_ANCHORS = Object.freeze({
  reading: ['从短标牌找出时间或地点', '读简短通知并找到具体要求', '读熟悉话题的文章并梳理事件与理由',
    '对照文中证据区分不同立场', '从结构复杂的长文辨析隐含态度和语体', '综合抽象或高度含蓄的文本，辨别修辞和微妙立场'],
  listening: ['辨认慢速清晰话语中的熟悉信息', '听懂简短日常通知中的要点', '从清晰的熟悉话题叙述中提取主旨及关键细节',
    '跟上较长的讲话并追踪论证关系', '从组织松散的自然语流辨认隐含意思', '听懂快速复杂讨论中的语气、典故与细微立场'],
  writing: ['填写基本信息或写简短问候', '以几句相连的话写日常便条', '连贯叙述经历并说明感受和简要理由',
    '用证据组织清楚的论述并比较方案', '面向特定读者组织复杂论证并灵活调节语体', '以准确自然的风格综合多个来源，表达细微保留'],
  speaking: ['用简单短语介绍自己或身边事物', '用相连短句描述日常活动', '连贯讲述熟悉经历并简述理由',
    '清楚展开观点并权衡利弊', '组织复杂主题并灵活插入细节和结论', '针对听众即兴重组复杂观点，精细表达语气'],
  interaction: ['在对方帮助下交换基本信息', '完成短而常规的交易或询问', '在熟悉情境接续对话并澄清误解',
    '自然参与讨论并回应反对意见', '灵活衔接他人观点、协商和修正表达', '在复杂互动中把握言外之意并巧妙化解困难'],
  mediation: ['转告简短的姓名、数字或地点', '把简单指示转述给同伴', '向他人说明熟悉材料的主要信息',
    '按受众需要整合和转述多条观点', '改述专业材料并保留限制条件与语气', '跨语境调和复杂立场，同时保留细微意义']
});
const SMART_LEARNING_SH_SOURCES = Object.freeze({ mock1: '一模', mock2: '二模', gaokao: '高考', 'spring-gaokao': '春考' });

function smartLearningCefrTargets(spec) {
  const list = Array.isArray(spec) ? spec : [spec];
  const targets = [], seen = new Set();
  for (const target of list.slice(0, 6)) {
    if (!target || !Object.hasOwn(SMART_LEARNING_MODALITIES, target.skill) || seen.has(target.skill) ||
        !SMART_LEARNING_LEVELS.includes(target.level)) continue;
    const criterion = smartLearningCleanText(target.criterion, 160);
    if (!criterion) continue;
    const fieldIds = Array.isArray(target.fieldIds) ? [...new Set(target.fieldIds.filter(id =>
      typeof id === 'string' && /^[a-z0-9_-]{1,48}$/i.test(id)))].slice(0, 24) : [];
    if (target.fieldIds?.length && !fieldIds.length) continue;
    targets.push({ skill: target.skill, level: target.level, criterion, fieldIds });
    seen.add(target.skill);
  }
  return targets;
}

function smartLearningCefrSignals(record, activity, answer) {
  const signals = [];
  if (!activity.cefr || !Array.isArray(record.items) || record.source === 'vocabulary' || activity.source === 'vocabulary') return signals;
  const english = text => typeof text === 'string' && /[a-z]{2,}/i.test(text.replace(/\[\[exam-[^\]]+\]\]/g, ''));
  const spoken = activity.assessment;
  const voiced = spoken?.valid === true && spoken.mode === 'dual' && !(spoken.difference >= 2) &&
    ['scenario', 'topic', 'retell', 'picture'].includes(activity.speech?.kind) && !activity.speech.listenRepeat &&
    english(spoken.transcript) && !smartLearningResponseOmission(spoken.transcript, activity.answer);
  // Reading aloud and repeating a model answer do not test free production.
  if (activity.speech && !voiced) return signals;
  const audio = activity.audio;
  const listening = audio && ['stimulus', 'question'].includes(audio.role) && english(audio.text);
  const heard = activity.audioHeard === true && !activity.transcriptRevealed &&
    (activity.audioUrl || listening && !smartLearningExamIssue({ ...activity, audio: { ...audio, role: 'stimulus' } }));
  const alignment = heard && activity.fields?.length === 1 && (activity.fields[0].kind === 'dictation' ||
    activity.fields[0].kind === 'markWords' && activity.fields[0].compareAudio);
  for (const target of smartLearningCefrTargets(activity.cefr)) {
    // An unbound optional follow-up is not part of the core criterion. It
    // may have its own target, linked by fieldIds, when it was answered.
    const core = !target.fieldIds.length && record.items.some(item => !item.optional);
    const linked = record.items.filter(item => core ? !item.optional :
      !target.fieldIds.length || target.fieldIds.includes(item.id));
    if (!linked.length || target.fieldIds.length && linked.length !== target.fieldIds.length) continue;
    const marked = linked.filter(item => item.answered && (!item.status || ['answered', 'uncertain'].includes(item.status)) &&
      SMART_LEARNING_GRADED.includes(item.verdict));
    if (!marked.length || linked.some(item => !item.optional && !marked.includes(item))) continue;
    const fields = (activity.fields || []).filter(field => marked.some(item => item.id === field.id));
    const writing = !['bank', 'bank_set'].includes(activity.source) &&
      smartLearningIndependentWriting(activity, marked, answer ?? activity.draft, 2);
    // Only count the material attached to the submitted part. In particular,
    // an optional highlighting task cannot supply the passage for a different
    // answer or turn a closed question into an interactive response.
    const passages = [activity.material, ...fields.map(field => field.passage)].filter(Boolean);
    const task = [activity.type, activity.title, activity.prompt, activity.instructions, activity.speech?.prompt,
      ...fields.map(field => field.label)].filter(Boolean).join(' ');
    const exchange = activity.speech?.kind === 'scenario' ||
      /对话|互动|协作|协商|回复|回应|答复|澄清|沟通|讨论|往来|角色扮演|dialogue|interaction|negotiate|reply|respond|discuss|clarify|role[- ]?play|ask (?:for|the|your)/i.test(task);
    const mediation = activity.speech?.kind === 'retell' || ['summary', 'translate'].includes(activity.passageType) ||
      /中介|转述|翻译|复述|概括|译为|译成|概要|mediation|translat|retell|summari[sz]e|paraphrase|relay/i.test(task);
    const hasSource = passages.length || heard || activity.source === 'bank_writing' &&
      (activity.passageType === 'translate' || /^sh-exam:translate:/.test(activity.sourceId || ''));
    const skill = target.skill;
    if (skill === 'writing' && !writing || skill === 'speaking' && !voiced ||
        skill === 'listening' && !heard || skill === 'reading' && !passages.some(english) ||
        skill === 'interaction' && (!exchange || !writing && !voiced) ||
        skill === 'mediation' && (!hasSource || !mediation || !writing && !voiced)) continue;
    const judgement = smartLearningFieldVerdict(marked);
    if (!SMART_LEARNING_GRADED.includes(judgement)) continue;
    signals.push({ ...target, fieldIds: marked.map(item => item.id), verdict: judgement,
      basis: voiced ? 'dual' : alignment ? 'alignment' : marked.every(item => typeof item.correct === 'boolean') ? 'key' : 'rubric',
      medium: voiced ? 'speech' : writing || marked.some(item => item.kind === 'dictation') ? 'text' : 'selection' });
  }
  return signals;
}

function smartLearningPaperReference(record) {
  if (!['bank', 'bank_set', 'bank_writing'].includes(record.source)) return null;
  // The original summary-writing importer used a bare twelve-character ID.
  // Neither a model-supplied paper label nor an arbitrary string is a source.
  const sourceId = record.sourceId || '';
  const legacy = record.source === 'bank_writing' && /^[a-f0-9]{12}$/.test(sourceId);
  const match = /^(sh-exam:([a-z-]+):[\w-]+)(?::q([1-9]\d*)|:part([1-9]\d*))?$/.exec(sourceId);
  if (!legacy && (!match || !Object.hasOwn(SMART_LEARNING_PASSAGE_TYPES, match[2]))) return null;
  const type = legacy ? 'summary' : match[2], id = legacy ? sourceId : match[1];
  const open = ['writing', 'summary', 'translate'].includes(type);
  if (open !== (record.source === 'bank_writing') || !!match?.[3] !== (record.source === 'bank') ||
    match?.[4] && type !== 'listening') return null;
  const row = smartLearningBankRows(type).find(item => item.id === id);
  if (!row?.origin || !Object.hasOwn(SMART_LEARNING_SH_SOURCES, row.sourceType) || row.practiceOnly) return null;
  if (match?.[3] && !row.questions?.[Number(match[3]) - 1]) return null;
  return { row, type, id };
}

function smartLearningQuestionPoints(row, type, number) {
  const questions = row.questions || row.answers;
  if (!Number.isInteger(number) || !Array.isArray(questions) || number < 1 || number > questions.length) return null;
  const explicit = questions[number - 1]?.points;
  if (Number.isFinite(explicit) && explicit > 0 && explicit <= 25) return explicit;
  // Known Shanghai written section values. Listening distributions vary
  // across papers; never infer them from question position or correct rate.
  if (!(row.year >= 2017)) return null;
  if (type === 'reading' && [3, 4].includes(questions.length) || type === 'six-four' && questions.length === 4) return 2;
  if (['grammar', 'eleven-ten'].includes(type) && questions.length === 10 || type === 'cloze' && questions.length === 15) return 1;
  return null;
}

function smartLearningMeasureFramework(record, activity, filtered, profile, answer) {
  if (!smartLearningIsLanguageProfile(profile) || !record.items) return;
  const signals = smartLearningCefrSignals(record, activity, answer);
  if (signals.length) record.cefr = signals;
  const original = smartLearningPaperReference(record);
  if (!original) return;
  const { row, type } = original;
  record.paper = { type, title: row.paperTitle, source: row.sourceType, year: row.year };
  for (const item of record.items) {
    if (typeof item.correct !== 'boolean') continue;
    const points = smartLearningQuestionPoints(row, type, item.questionNumber);
    if (points != null) item.points = points;
  }
}

function smartLearningIndependentPerformance(row) {
  return smartLearningMaterialAttempt(row) === 'independent';
}

function smartLearningShanghaiResults(records) {
  const groups = new Map(), seen = new Set(), sources = new Map();
  const attempts = smartLearningQuestionAttempts(records);
  let omitted = 0, other = 0;
  for (const record of records) {
    const match = smartLearningPaperReference(record);
    if (!match) { if (record.track === 'exam' && !record.excluded) other++; continue; }
    const { row, type, id } = match;
    const byItem = attempts.get(record);
    const group = groups.get(type) || { type, title: SMART_LEARNING_PASSAGE_TYPES[type][0],
      total: 0, correct: 0, points: 0, maxPoints: 0, unweighted: 0, rubric: 0, secure: 0, skipped: 0, papers: new Set(), recordIds: [] };
    const before = group.total + group.rubric + group.skipped;
    for (const item of record.items || []) {
      if (!item.answered || item.status && !['answered', 'uncertain'].includes(item.status)) {
        if (smartLearningIndependentPerformance(record)) group.skipped++;
        continue;
      }
      const key = id + ':' + (item.questionNumber || item.id);
      if (seen.has(key) || byItem.get(item) !== 'independent') continue;
      if (typeof item.correct === 'boolean') {
        const number = item.questionNumber, questions = row.questions || row.answers;
        if (!Number.isInteger(number) || number < 1 || !Array.isArray(questions) || number > questions.length ||
          record.source === 'bank' && record.sourceId !== id + ':q' + number) continue;
        const points = smartLearningQuestionPoints(row, type, item.questionNumber);
        group.total++; group.correct += Number(item.correct);
        if (points != null) { group.maxPoints += points; if (item.correct) group.points += points; }
        else group.unweighted++;
      } else if (record.source === 'bank_writing' && SMART_LEARNING_GRADED.includes(item.verdict)) {
        group.rubric++; group.secure += Number(item.verdict === 'secure');
      } else continue;
      seen.add(key);
    }
    if (group.total + group.rubric + group.skipped === before) { omitted++; continue; }
    group.recordIds.push(record.id);
    group.papers.add(row.paperTitle);
    sources.set(row.paperTitle, row.sourceType);
    groups.set(type, group);
  }
  return { framework: 'shanghai_gaokao', sources: [...sources.keys()], excludedAttempts: omitted, otherPractice: other,
    groups: [...groups.values()].map(g => ({ ...g, papers: [...g.papers], recordIds: g.recordIds.slice(-16) })),
    policy: '仅限上海一模、二模、高考及春考原题。按小题统计首次独立作答，同篇分次作答仅新增首次作答的小题。标明分值的听力和适用现行分值的笔试客观题累计实得分。其余题列出题数，主观题另看反馈，不外推总分。' };
}

function smartLearningCefrResults(records) {
  const skills = new Map(), seen = new Set();
  let unanchored = 0, excludedAttempts = 0;
  for (const record of records) {
    if (!Array.isArray(record.cefr) || !record.cefr.length) { if (!record.excluded && record.track === 'exam') unanchored++; continue; }
    if (!smartLearningIndependentPerformance(record) || record.source === 'vocabulary' ||
        !Array.isArray(record.items) || !record.items.length) { excludedAttempts++; continue; }
    for (const signal of record.cefr) {
      if (!signal || !Object.hasOwn(SMART_LEARNING_MODALITIES, signal.skill) ||
          !SMART_LEARNING_LEVELS.includes(signal.level) || !SMART_LEARNING_GRADED.includes(signal.verdict) ||
          !smartLearningCleanText(signal.criterion, 160) || !Array.isArray(signal.fieldIds) || !signal.fieldIds.length) continue;
      // Compact history still keeps submitted item identifiers and marks.
      // A missing/omitted part or a stale verdict must not imply attainment.
      const marked = record.items.filter(item => item.answered && !item.repeated &&
        (!item.status || ['answered', 'uncertain'].includes(item.status)) && signal.fieldIds.includes(item.id));
      if (marked.length !== signal.fieldIds.length || smartLearningFieldVerdict(marked) !== signal.verdict) continue;
      const key = signal.skill + ':' + (record.evidenceKey || record.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const levels = skills.get(signal.skill) || new Map();
      const bucket = levels.get(signal.level) || { level: signal.level, total: 0, secure: 0, partial: 0, needs_work: 0, examples: [] };
      bucket.total++;
      bucket[signal.verdict]++;
      bucket.examples = [...bucket.examples, { recordId: record.id, criterion: signal.criterion, at: record.at, verdict: signal.verdict,
        medium: signal.medium, basis: signal.basis }].slice(-3);
      levels.set(signal.level, bucket);
      skills.set(signal.skill, levels);
    }
  }
  const groups = Object.entries(SMART_LEARNING_MODALITIES).map(([skill, title]) => {
    const levels = SMART_LEARNING_LEVELS.map(level => skills.get(skill)?.get(level)).filter(Boolean);
    const repeatedSuccess = levels.filter(level => level.secure >= 2 && !level.partial && !level.needs_work);
    const best = repeatedSuccess.at(-1);
    // A successful harder task alongside a missed easier one is worth
    // rechecking even before the second sample at the harder level arrives.
    const conflicting = levels.some((level, i) => (level.partial || level.needs_work) &&
      levels.slice(i).some(higher => higher.secure));
    return { skill, title, levels, total: levels.reduce((n, level) => n + level.total, 0),
      supportedTaskBand: !conflicting && best ? best.level : null, conflicting };
  });
  return { framework: 'cefr', groups, unanchored, excludedAttempts,
    policy: '等级描述任务要求。按技能、独立材料去重。相同难度至少两份不同材料均达标且无较低等级反例才标为重复达标。保留矛盾和样本量。词汇和未分级任务不反推个人等级。' };
}

function smartLearningFrameworkReport(profile) {
  if (!smartLearningIsLanguageProfile(profile)) return;
  const records = smartLearningLog(profile.goal);
  return smartLearningTargetKind(profile) === 'shanghai_gaokao' ? smartLearningShanghaiResults(records) : smartLearningCefrResults(records);
}

function smartLearningFrameworkContext(profile) {
  const report = smartLearningFrameworkReport(profile);
  if (!report) return;
  if (report.framework === 'shanghai_gaokao') return { framework: report.framework,
    basis: '上海一模、二模、高考（含春考）原题。只汇报实测题的正确率、已知分值和主观反馈，勿推算整卷。',
    groups: report.groups.map(({ title, total, correct, points, maxPoints, unweighted, secure, rubric }) =>
      ({ title, total, correct, points, maxPoints, unweighted, secure, rubric })) };
  return { framework: 'cefr', basis: '按技能观察任务表现。可查 language_reference。设计可观察的英语任务时，在 activity.cefr 或 use.cefr 填写技能、任务难度和具体判据，组合题用 fieldIds 对应各项。材料难度与个人水平分开。',
    groups: report.groups.filter(g => g.total).map(({ skill, levels, supportedTaskBand, conflicting }) =>
      ({ skill, levels: levels.map(({ level, total, secure, partial }) => ({ level, total, secure, partial })), supportedTaskBand, conflicting })) };
}

function smartLearningMissionGroundedText(text, profile) {
  if (!text || !smartLearningIsLanguageProfile(profile)) return text;
  // The mission log is a narrative and cannot certify new grades. Preserve
  // statements of goals and uncertainty; measured task levels have their own panel.
  return text.split(/(?<=[。！？\n；;])/).filter(sentence => {
    if (!/(?:\b[abc][12]\b|\d+(?:\.\d+)?\s*\/\s*(?:140|150)|(?:高考|总分|预测|估分).{0,12}\d{2,3}\s*分)/i.test(sentence)) return true;
    return /目标|希望|尚未|无法|不足|不能|未测|自述|自评|待验证|有待核实/.test(sentence);
  }).join('').trim();
}

// Exact surface forms only. A spelling may cover several parts of speech;
// unclear cases stay visible instead of choosing the easiest sense.
function smartLearningTextProfile(args, profile, agent) {
  if (typeof SMART_LEARNING_LEVEL_INDEX === 'undefined') return { error: '分级词表暂不可用。' };
  const passage = args.sourceId && agent?.readPassages?.has(args.sourceId) && agent.passages?.get(args.sourceId);
  if (args.sourceId && (!passage?.material || passage.type === 'listening'))
    return { error: '请先用 read_bank_passage 查看有原文的篇目，再传该篇的 sourceId。' };
  const source = passage ? passage.material : args.text;
  if (typeof source !== 'string' || source.length > 24000) return { error: '请给一段不超过 24000 字符的英文材料。' };
  const tokens = source.replace(/\[\[exam-image:[^\]]+\]\]/g, ' ').replace(/\[\[exam-u:([^\]]+)\]\]/g, '$1')
    .toLowerCase().replace(/’/g, "'").match(/[a-z]+(?:['-][a-z]+)*/g) || [];
  if (!tokens.length) return { error: '这段材料中没有可统计的英文词。' };
  const frequencies = new Map(), groups = {};
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1);
  const tested = new Map();
  if (profile?.goal && typeof smartLearningVocabularySamples === 'function') {
    for (const { entry, record, result } of smartLearningVocabularySamples(smartLearningVocabularyRecords(profile.goal))) {
      if (frequencies.has(entry.word)) tested.set(entry.word, { word: entry.word, pos: entry.pos,
        outcome: result.unknown ? 'unknown' : result.correct ? 'correct' : 'incorrect', at: record.at });
    }
  }
  for (const [word, count] of frequencies) {
    const levels = new Set(smartLearningWordLevels(word).map(row => row.level));
    const key = !levels.size ? 'unlisted' : levels.size > 1 ? 'ambiguous' : [...levels][0];
    const group = groups[key] ||= { tokens: 0, distinct: 0, examples: [] };
    group.tokens += count;
    group.distinct++;
    if (group.examples.length < 6) group.examples.push(word);
  }
  return { source: passage?.id || 'input', count: tokens.length, distinct: frequencies.size, groups,
    overlap: tested.size, samples: [...tested.values()].sort((a, b) => Number(a.outcome === 'correct') - Number(b.outcome === 'correct')).slice(0, 20),
    basis: '按原形拼写精确匹配 CEFR-J 与 Octanove，按出现次数及不同拼写分别统计。跨级多义与未标注分列，不做词形归并。交集仅指本目标首次独立词义辨认，未测词不能当作生词。结合文体、句法和任务来选材，不能据词频或词级判断个人等级。' };
}

function smartLearningReferenceTool(args, profile, agent) {
  const mode = args?.mode || 'performance';
  const skill = args?.skill;
  const level = args?.level;
  if (level && !SMART_LEARNING_LEVELS.includes(level)) return { error: 'level 应为 A1–C2 中的一档。' };
  if (mode === 'performance') {
    const report = smartLearningFrameworkReport(profile);
    if (!report) return { info: '当前尚无英语目标。可按需查 descriptors、words 或 grammar。' };
    const keys = report.framework === 'shanghai_gaokao' ? SMART_LEARNING_PASSAGE_TYPES : SMART_LEARNING_MODALITIES;
    if (skill && !Object.hasOwn(keys, skill)) return { error: '请按当前目标选择题型或语言活动。', supported: Object.keys(keys) };
    const groups = report.groups.filter(g => !skill || g.skill === skill || g.type === skill);
    return { ...report, groups, count: groups.length };
  }
  if (mode === 'descriptors') {
    if (skill && !Object.hasOwn(SMART_LEARNING_MODALITIES, skill)) return { error: '请选择有效的语言活动。', supported: Object.keys(SMART_LEARNING_MODALITIES) };
    const anchors = [];
    for (const [key, title] of Object.entries(SMART_LEARNING_MODALITIES)) {
      if (skill && skill !== key) continue;
      SMART_LEARNING_LEVELS.forEach((band, index) => {
        if (!level || level === band) anchors.push({ skill: key, title, level: band, example: SMART_LEARNING_ANCHORS[key][index] });
      });
    }
    return { count: anchors.length, anchors, guide: '参照欧洲委员会 CEFR 的本地教学示例。任务开始前可用 activity.cefr 或 use.cefr 数组，元素含 skill、level、criterion（具体可观察标准）、fieldIds（组合时关联实际题号）。结合真实目标选择相邻难度验证，成败不直接等于个人等级。' };
  }
  const terms = (Array.isArray(args?.words) ? args.words : []).map(w => smartLearningCleanText(w, 64).toLowerCase()).filter(Boolean).slice(0, 48);
  const offset = Math.max(0, Math.min(30000, parseInt(args?.offset, 10) || 0));
  if (mode === 'grammar') {
    if (typeof SMART_LEARNING_GRAMMAR_INDEX === 'undefined') return { error: '语法参考暂不可用' };
    const rows = SMART_LEARNING_GRAMMAR_INDEX.filter(([pattern, band]) =>
      (!level || band.startsWith(level)) && (!terms.length || terms.some(term => pattern.toLowerCase().includes(term))));
    return { source: 'CEFR-J Grammar Profile 20180315 · 有明确标注的语法项', count: rows.length,
      items: rows.slice(offset, offset + 20).map(([pattern, level, form]) => ({ pattern, level, form })),
      ...(offset + 20 < rows.length ? { nextOffset: offset + 20 } : {}) };
  }
  if (!['words', 'text'].includes(mode)) return { error: '请选择 performance、descriptors、words、text 或 grammar。' };
  const active = smartLearningGetActiveActivity();
  if (active?.source === 'vocabulary' && active.status !== 'feedback')
    return { error: '词义辨认仍在进行，交卷后再核对词义和分级。' };
  if (mode === 'text') return smartLearningTextProfile(args, profile, agent);
  const bank = smartLearningVocabularyBank();
  if (!bank || bank.legacy) return { error: '扩展词库暂不可用' };
  const query = [...new Set(terms)];
  if (!query.length && !level && !args.exam) return { count: bank.items.length, info: '请给出英文词列表 words、level 或考试标签 exam，附加 pos 可按词性过滤。' };
  const words = [], unmatched = [];
  const add = (word, entry) => {
    const levels = smartLearningWordLevels(word, args.pos);
    if (!entry && !levels.length) { if (query.length) unmatched.push(word); return; }
    const tags = smartLearningExamWordTags(entry);
    if (level && !levels.some(item => item.level === level) || args.exam && !tags.includes(args.exam)) return;
    if (args.pos && entry?.pos !== args.pos && !levels.length) return;
    const matching = entry && (!args.pos || entry.pos === args.pos);
    words.push({ word, ...(matching ? { pos: entry.pos, meaning: entry.meaning } : {}),
      ...(entry ? { zipf: entry.zipf, examTags: tags } : {}), levels });
  };
  if (query.length) for (const word of query) add(word, bank.entries.get(bank.version + ':' + word));
  else {
    for (const entry of bank.items) add(entry.word, entry);
    // The graded reference includes expressions and grammatical words that
    // cannot be used for four-way Chinese gloss recognition.
    if (!args.exam && typeof SMART_LEARNING_LEVEL_INDEX !== 'undefined') {
      for (const word of Object.keys(SMART_LEARNING_LEVEL_INDEX))
        if (!bank.entries.has(bank.version + ':' + word)) add(word);
    }
  }
  return { count: words.length, words: words.slice(offset, offset + 24), ...(unmatched.length ? { unmatched } : {}),
    ...(offset + 24 < words.length ? { nextOffset: offset + 24 } : {}),
    guide: '词性 n/v/a/r 对应名词、动词、形容词、副词。CEFR-J A1–B2、Octanove C1–C2 分级按词性原样保留，空数组为无标注。义项示例与等级未逐义对齐。wordfreq 的 Zipf 词频和 ECDICT 的考试标签只用于选材，不等于上海考纲或人的水平。' };
}

function smartLearningRenderFramework(profile, host) {
  const report = smartLearningFrameworkReport(profile);
  if (!report) return;
  const node = smartLearningLine;
  const shanghai = report.framework === 'shanghai_gaokao';
  const section = node('section', 'sl-baseline-section sl-framework', '');
  section.dataset.track = 'exam';
  const header = node('header', 'sl-track-header', '');
  const measured = report.groups.filter(row => row.total || row.rubric);
  header.append(node('h4', '', shanghai ? '做题表现 · 上海高考' : '做题表现 · CEFR'),
    node('span', '', shanghai ? report.sources.length + ' 份原卷' : measured.length + ' / 6 项有记录'));
  section.append(header, node('p', 'sl-muted', shanghai ?
    '只统计一模、二模和高考原题的首次独立作答。已知分值的客观题另计实得分。' :
    'A1–C2 表示导师设计的任务难度。展开查看判据和证据，实际语言能力另列。'));
  if (shanghai && !measured.length) section.append(node('p', 'sl-framework-empty', '还没有独立作答的原题。练习和改编题仍会保留在学习记录中。'));
  for (const group of report.groups) {
    const item = node('details', 'sl-baseline-item', ''), summary = node('summary', '', '');
    const verdict = shanghai ? [
      group.total && '答对 ' + group.correct + '/' + group.total,
      group.maxPoints && group.points + '/' + group.maxPoints + ' 分',
      group.rubric && '达标 ' + group.secure + '/' + group.rubric
    ].filter(Boolean).join(' · ') : group.conflicting ? '表现不一致' : group.supportedTaskBand ?
      group.supportedTaskBand + ' 任务重复达标' : group.total ? group.total + ' 份独立材料' : '待观察';
    summary.append(node('strong', '', group.title), node('span', '', verdict || '待核对'));
    item.append(summary);
    if (shanghai) {
      item.append(node('p', '', group.papers.join('、')));
      if (group.unweighted) item.append(node('p', '', group.unweighted + ' 题缺分值依据，只计答题正确率。'));
      if (group.rubric) item.append(node('p', '', '主观题按导师讲评记录，单独列出。'));
    } else {
      for (const level of group.levels) {
        item.append(node('p', 'sl-framework-band', level.level + ' · 达标 ' + level.secure + '/' + level.total +
          (level.partial ? ' · 部分达标 ' + level.partial : '') + (level.needs_work ? ' · 待练习 ' + level.needs_work : '')));
        for (const example of level.examples) item.append(node('p', 'sl-observation-source',
          [example.at?.slice?.(0, 10), example.criterion, SMART_LEARNING_VERDICTS[example.verdict],
            ({ key: '题库核对', dual: '口语双评', alignment: '本地对齐' })[example.basis] || '导师讲评'].filter(Boolean).join(' · ')));
      }
      if (!group.total) item.append(node('p', '', '尚无带难度和判据的独立作答。'));
      const check = smartLearningButton('让导师观察这项', 'smart-learning-cefr-check', group.skill);
      check.className = 'sl-task-start'; item.append(check);
    }
    section.append(item);
  }
  const rules = node('details', 'sl-framework-policy', '');
  rules.append(node('summary', '', '统计口径'), node('p', '', report.policy),
    node('p', '', '排除的重复、受助或作废记录 ' + report.excludedAttempts + ' 条。' + (shanghai ?
      '另有 ' + report.otherPractice + ' 条其他练习。' : '另有 ' + report.unanchored + ' 条未标难度的做题记录。')));
  section.append(rules);
  host.append(section);
}

registerAction('smart-learning-cefr-check', function () {
  const skill = this.dataset.arg1;
  if (!Object.hasOwn(SMART_LEARNING_MODALITIES, skill)) return;
  void smartLearningSendMessage('请结合已有证据，按 CEFR 观察我的' + SMART_LEARNING_MODALITIES[skill] +
    '。选择适合我目标的任务难度和判据。如果已经有充分证据，先说说你观察到了什么。');
});
