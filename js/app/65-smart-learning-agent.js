/* ============================================================
   App module: Smart Learning native teaching tools
   Tool results are scoped to this goal. Only the final, validated lesson
   can change the page or commit staged observations.
   ============================================================ */
'use strict';

const SMART_LEARNING_TOOL_LABELS = Object.freeze({
  teaching_guide: '查阅教学工具说明', summarize_learning: '核对学习数据', language_reference: '核对语言测评依据',
  prepare_listening: '编排听力材料',
  web_search: '搜索公开资料', extract_webpage: '读取网页正文',
  run_javascript: 'JavaScript 分析', run_python: 'Python 分析',
  search_learning_records: '查学习记录', read_learning_record: '读原始记录',
  search_question_bank: '筛选题库', read_bank_passage: '查阅原文和原题', compare_methods: '比较练法',
  remember_learning: '整理观察', report_tool_gap: '记录工具需求', teach: '安排教学'
});

function smartLearningAgentState() {
  return { rounds: [], ids: new Set(), candidates: new Map(), passages: new Map(), readPassages: new Map(),
    sources: new Map(), webSearches: 0, webReads: 0, trace: [], notes: [], gaps: [], queries: new Map(), calls: 0 };
}

function smartLearningRecordIndex(profile, context) {
  const goal = profile.goal;
  const log = smartLearningLog(goal);
  const hidden = smartLearningHiddenRecall(goal);
  const excluded = new Set(log.filter(row => row.excluded || hidden && row.cardId === hidden.cardId).map(row => row.id));
  const entries = [];
  const add = (kind, row, title, detail, track) => {
    if (!row.id || row.excluded || row.hiddenFromTutor || row.notice || row.id === hidden?.sourceId ||
        excluded.has(row.id) || excluded.has(row.recordId)) return;
    const observations = kind === 'attempt' ? smartLearningObservationIndex(row) : [];
    const axes = observations.map(note => note.dimension);
    const tracks = [...new Set([track, ...observations.map(note => note.track)].filter(Boolean))];
    entries.push({ kind, id: row.id, title: smartLearningCleanText(title, 140), track, at: row.at || row.createdAt || '',
      ...(axes.length ? { tracks, dimensions: [...new Set(axes)] } : {}),
      snippet: smartLearningCleanText(detail, 250), row,
      text: [title, detail, row.skill, row.type, row.method, ...axes, ...observations.map(note => note.observed)].filter(Boolean).join(' ') });
  };
  for (const row of log) add('attempt', row, row.activityTitle || row.skill || row.type, [row.summary, row.evidence].join(' '), row.track);
  for (const row of smartLearningWorks(goal)) add('work', row, row.title, smartLearningWorkAnswer(row.activity, 7500), row.activity.track);
  const history = typeof smartLearningVisibleHistory === 'function' ? smartLearningVisibleHistory(goal) :
    smartLearningStoredList('smartLearningTutor').filter(row => (row.goalKey || '') === goal);
  for (const row of history) {
    if (row === history.at(-1) && row.role === 'user' && row.text === context.currentMessage) continue;
    add('message', row, row.role === 'user' ? '我的发言' : '导师讲解', row.text);
  }
  for (const row of smartLearningSources()) add('material', row, row.title, row.content);
  return entries.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function smartLearningSearchHistory(args, profile, context) {
  const query = smartLearningCleanText(args.query, 160).toLowerCase().split(/[\s、，,]+/u).filter(Boolean);
  const offset = Math.min(500, Math.max(0, parseInt(args.offset, 10) || 0));
  const matches = smartLearningRecordIndex(profile, context).filter(entry =>
    (!args.kind || args.kind === 'all' || args.kind === entry.kind) &&
    (!args.track || entry.track === args.track || entry.tracks?.includes(args.track)) &&
    (!query.length || query.some(word => entry.text.toLowerCase().includes(word))));
  return { total: matches.length, records: matches.slice(offset, offset + 8).map(({ row, text, ...item }) => item),
    ...(matches.length > offset + 8 ? { nextOffset: offset + 8 } : {}) };
}

function smartLearningReadRecord(args, profile, context) {
  const item = smartLearningRecordIndex(profile, context).find(entry => entry.kind === args.kind && entry.id === args.id);
  if (!item) return { error: '记录不存在、已排除或不在当前目标中。' };
  const { row, kind, id, title, track, at } = item;
  const base = { kind, id, title, track, at };
  if (kind === 'message') return { ...base, role: row.role, text: smartLearningCleanText(row.text, 8000) };
  if (kind === 'material') return { ...base, content: smartLearningCleanText(row.content, 9000) };
  if (kind === 'attempt') {
    const work = smartLearningWorks(profile.goal).find(entry => entry.id === id)?.activity;
    const attempt = smartLearningReadAttempt(row);
    if (row.source === 'bank_set' && Array.isArray(row.example?.results)) {
      const marked = row.example.results.filter(item => item.chosen && typeof item.ok === 'boolean');
      attempt.fieldAnswers = marked.map(item => ({ id: 'q' + item.number, answer: item.chosen }));
      attempt.fieldFeedback = marked.map(item => ({ id: 'q' + item.number, verdict: item.ok ? 'secure' : 'needs_work',
        comment: item.ok ? '答对了' : '与题库答案不符' }));
    }
    return { ...base, ...attempt, method: row.method, observations: smartLearningObservationIndex(row),
      attemptKind: row.attemptKind, ...(row.comparison && !row.comparison.excluded ? { comparison: row.comparison } : {}),
      ...(work ? { prompt: work.prompt, answer: smartLearningWorkAnswer(work, 7500), ...smartLearningFieldReview(work) } : {}),
      verdict: row.verdict, nextStep: row.nextStep, transfer: row.transfer };
  }
  const work = row.activity;
  return { ...base, prompt: work.prompt, material: smartLearningCleanText(work.material, 2800),
    answer: smartLearningWorkAnswer(work, 7500), ...smartLearningFieldReview(work),
    feedback: smartLearningCleanText(work.feedback?.summary, 1200), correction: smartLearningCleanText(work.feedback?.correction, 900) };
}

function smartLearningFindCandidates(args, profile, context, options) {
  const cached = options.agent.candidates;
  const candidates = [];
  const count = Math.max(1, Math.min(4, parseInt(args.count, 10) || 2));
  const excludeIds = [...(options.excludeIds || [])];
  for (const activity of cached.values()) excludeIds.push(activity.sourceId, activity.evidenceGroup);
  for (let i = 0; i < count; i++) {
    const opts = { excludeIds: excludeIds.filter(Boolean) };
    const result = smartLearningLookup({ ...args, kind: 'preview' }, profile, context, opts);
    const activity = opts.preview;
    if (!activity || !activity.sourceId || excludeIds.includes(activity.sourceId)) break;
    const id = 'candidate-' + (cached.size + 1);
    const candidate = { ...result, id, sourceId: activity.sourceId, method: activity.diagnosticMethod,
      answerForTutorOnly: smartLearningCleanText(result.answerForTutorOnly, 1200) };
    if (candidates.length && JSON.stringify([...candidates, candidate]).length > 14500) break;
    if (typeof smartLearningPreviewPassage === 'function') candidate.passageId = smartLearningPreviewPassage(activity, options.agent);
    candidates.push(candidate);
    cached.set(id, activity);
    excludeIds.push(activity.sourceId, activity.evidenceGroup);
  }
  return { candidates, ...(!candidates.length ? { unavailable: '这个方向暂时没有其他适合当前时长的原题，可改用自创任务。' } : {}) };
}

function smartLearningAgentTool(name, args, profile, context, options) {
  switch (name) {
    case 'teaching_guide': return smartLearningGuide(args);
    case 'language_reference': return smartLearningReferenceTool(args, profile, options.agent);
    case 'summarize_learning': return smartLearningStatistics(profile, args, options.agent);
    case 'web_search': case 'extract_webpage': return smartLearningWebTool(name, args, profile, context, options);
    case 'search_learning_records': return smartLearningSearchHistory(args, profile, context);
    case 'read_learning_record': return smartLearningReadRecord(args, profile, context);
    case 'search_question_bank': return typeof smartLearningPassageIntent === 'function' && smartLearningPassageIntent(args)
      ? smartLearningSearchPassages(args, profile, context, options) : smartLearningFindCandidates(args, profile, context, options);
    case 'read_bank_passage': return smartLearningReadPassage(args, context, options);
    case 'prepare_listening': return smartLearningPrepareListening(args, profile, context, options);
    case 'run_javascript': case 'run_python': return smartLearningCalculate(name, args, profile, context, options);
    case 'compare_methods': return smartLearningMethodReport(profile.goal, args);
    case 'remember_learning': return smartLearningStageObservation(args, profile, context, options);
    case 'report_tool_gap': return smartLearningStageGap(args, options.agent);
    case 'teach': return { deferred: '请先核对本组查阅结果，再单独调用 teach。' };
    default: return { error: '没有此项学习工具。' };
  }
}

function smartLearningToolTrace(name, result) {
  const label = SMART_LEARNING_TOOL_LABELS[name];
  if (!label || name === 'teach') return '';
  if (result.error) return label + ' · ' + ({ time_limit: '超时', memory_limit: '达到内存上限', output_limit: '输出过长', cancelled: '已停止' }[result.error] || '未采用');
  if (result.host) return label + ' · ' + (result.host === 'server' ? '服务器' : '浏览器') +
    (Number.isInteger(result.rows) ? ' · ' + result.rows + ' 条输入' : '');
  if (name === 'web_search') return label + ' · ' + result.results.length + ' 条';
  if (name === 'summarize_learning') return label + ' · ' + result.rows + ' 次记录';
  if (name === 'extract_webpage') return label + ' · ' + result.text.length + ' 字';
  if (result.passages) return label + ' · 匹配 ' + result.total + ' 篇';
  if (name === 'read_bank_passage') return label + ' · ' + (result.questions?.length || 0) + ' 题';
  if (result.candidates) return label + ' · ' + result.candidates.length + ' 道';
  if (result.records) return label + ' · 找到 ' + result.total + ' 条';
  if (result.methods) return label + ' · ' + result.methods.length + ' 种';
  return label;
}

async function smartLearningNativeTurn(calls, profile, context, options, isCurrent = () => true) {
  const agent = options.agent;
  if (!Array.isArray(calls) || !calls.length || calls.length > 12) throw new Error('invalid_tool_calls');
  const batch = [];
  // A standalone final action never enters the replay transcript. Providers
  // may reuse its ID after a deferral or correction. Replayed IDs stay unique.
  const deliver = calls.length === 1 && calls[0]?.function?.name === 'teach';
  const prepared = calls.map(call => {
    const name = call?.function?.name;
    const raw = call?.function?.arguments;
    if (!Object.hasOwn(SMART_LEARNING_TOOL_LABELS, name) || call.type !== 'function' ||
      typeof call.id !== 'string' || !/^[\w.:-]{1,180}$/.test(call.id) || !deliver && agent.ids.has(call.id)
      || typeof raw !== 'string' || raw.length > 60000) throw new Error('invalid_tool_call');
    if (!deliver) agent.ids.add(call.id);
    let args;
    try { args = JSON.parse(raw); } catch (_) {}
    return { id: call.id, name, args: args && typeof args === 'object' && !Array.isArray(args) ? args : null, raw };
  });
  // Even a staged write may be rejected. Report every result, including the
  // deferred teach, before allowing the tutor to claim that anything was saved.
  if (deliver) return prepared[0].args ? prepared[0].raw : '{}';
  const roundLimit = learningToolRoundLimit(agent.rounds);
  if (agent.rounds.length >= roundLimit || agent.calls + prepared.length > 32) throw new Error('learning_tool_budget');
  for (const { id, name, args, raw } of prepared) {
    if (!isCurrent()) throw new Error('expired');
    const signature = name + JSON.stringify(args);
    const repeats = (agent.queries.get(signature) || 0) + 1;
    agent.queries.set(signature, repeats);
    const finished = typeof smartLearningStartStep === 'function' ? smartLearningStartStep(agent.run, name, args) : () => {};
    let output;
    if (raw.length > 24000 || JSON.stringify([agent.rounds, batch, raw]).length > 82000) {
      batch.push({ id, name, arguments: '{}', output: { error: '本次材料已接近上限，请根据已有信息完成教学。' } });
      finished(batch.at(-1).output);
      continue;
    }
    if (!args) output = { error: '参数需要是完整的 JSON 对象，请修正后继续。' };
    else if (repeats > (name === 'search_question_bank' ? 3 : 1)) output = { error: '已经查过这些条件，请根据已有结果决定，或换一组条件。' };
    else output = await smartLearningAgentTool(name, args, profile, context, options);
    if (!isCurrent()) throw new Error('expired');
    const trace = smartLearningToolTrace(name, output);
    if (trace) agent.trace.push(trace);
    // Keep tool calls and their results paired even when a subsequent response
    // must be small. Never truncate into an invalid JSON or partial answer.
    const entry = { id, name, arguments: raw, output };
    if (JSON.stringify([agent.rounds, batch, entry]).length > 82500) entry.output = { error: '资料较多，请用已有信息完成这一轮。' };
    finished(entry.output);
    batch.push(entry);
  }
  agent.calls += batch.length;
  if (agent.calls > 32 || JSON.stringify([...agent.rounds, batch]).length > 85000) throw new Error('learning_tool_budget');
  agent.rounds.push(batch);
  return null;
}

async function smartLearningRunAgent(profile, context, options, isCurrent) {
  const agent = options.agent;
  while (isCurrent()) {
    let raw;
    const finish = typeof smartLearningStartStep === 'function' ? smartLearningStartStep(agent.run,
      context.correction ? 'revise' : agent.rounds.length ? 'review' : 'model') : () => {};
    try {
      raw = await smartLearningCall('tutor', context, agent.compatibility ? undefined : agent.rounds.slice());
      finish(raw);
    } catch (error) {
      finish({ error: 'unavailable' });
      // A custom provider may explicitly reject function calling. Only retry
      // this well-defined failure, never a quota, cancellation or network error.
      if (agent.rounds.length || agent.compatibility || !isCurrent() ||
          !/API error (400|422):.*(?:tool_choice|tools|function.call)/i.test(String(error?.message))) throw error;
      agent.compatibility = true;
      agent.trace.push('当前模型不支持函数调用，已用兼容模式');
      continue;
    }
    if (!isCurrent()) return '';
    if (!raw?.toolCalls) return raw;
    const final = await smartLearningNativeTurn(raw.toolCalls, profile, context, options, isCurrent);
    if (final !== null) return final;
    smartLearningWaitingText('导师正在整理资料 · 第 ' + (agent.rounds.length + 1) + ' 轮…');
  }
  return '';
}
