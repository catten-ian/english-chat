/* ============================================================
   App module: Smart Learning local summaries and teaching tool guides.
   ============================================================ */
'use strict';

const SMART_LEARNING_GUIDES = Object.freeze({
  fields: 'activity.fields 最多 10 项，含唯一短 id、kind、label，可标 optional、skill、difficulty（教学预估）。single/multi/scale 用 options，order 给已打乱的 items，match 给 items 与可复用 options。highlight/markWords 在 passage 上划一段/点多个词。insert 填 sentence 和含 [[1]]、[[2]] 的 passage；build 用打乱的 items 拼句，minimum 为最少词块。gaps 例 He wa[[1]] home [[2]] foot.，table 用 columns 与等长 rows；两者空位连续编号 1–16，choices:[null,["on","by"]] 逐空指定，可加 maxWords。layout=steps 可回看，checkpoint=true 至少两项一起交。activity.rubric 是可接受不同答案的标准，answer 交卷后可见。避免要求附带打字重复已能观察到的证据。',
  voice: '需要音频时检查 availableTools。活动配 audio:{role:"stimulus|question|example",text:"英文原稿",maxPlays:1至5}；示范用顶层 demo 仅 example。由学习者点击 ElevenLabs 播放。听写、找错和跟读可用 prepare_listening。找错 markWords 配 compareAudio:true，passage 仅换少量词且词数不变。独立口语 activity.speech:{kind:"sentence|paragraph|scenario|topic|retell",prompt,references:["完整自然的英语示例"]}，朗读首条为原文。listenRepeat 配 stimulus 且 references[0] 与 audio.text 一致。录音与 fields/widget 互斥。仅可信双评能判语音表现。',
  widget: 'activity.widget={title,html,css,script,answerLabel} 为隔离 iframe，不配 fields、speech。html 至多12000字。语义标签、table、label、带 name 的 input(text/number/range/radio/checkbox)、textarea、select/option、button。name/id 限字母开头的40位英数字或 _ -。按钮 name 为组名，value 为答案，data-mode=pick|toggle|append|undo|clear；<output data-for="line"></output> 显示组值。<section data-if="choice=yes">…</section> 条件显示。<div data-board="route" data-mode="path" aria-label="路线"><span data-x="10" data-y="80">起点</span></div> 可改 point 单点，0–100 坐标。script 仅为 JSON 规则数组字符串 [{"on":"b1","show":"p2","hide":"p1"}]，不执行 JS，不用外部链接。评价标准放 rubric。',
  simulation: '当 availableTools.simulation 可用，普通 widget 可搭配活动顶层 simulation:{action:"试算",code:"const n=Number(data.answers.km);return {text:n*2+\' 分钟\',state:{distance:n}}"}。这是受限 QuickJS 函数体，data.answers 是具名答案，data.step 从1开始，data.state 是上次返回的状态。返回 text 至多960字，state 至多2000字。仅输出场景变化，不判分或泄题，最多8步，算辅助。',
  set: 'teach.set={title,purpose,feedback,parts:[{kind:"passage",id:"检索到的篇目id",questionNumbers:[1,2]},{activity:{title,prompt,fields,...}}]}。每项是独立活动或原题，原题省略题号表示全部，勿重复列题，可混合。item 逐题（自动拆开阅读等题库组，共用音频仍按组），group 每部分单独讲评，paper 可回看、全卷交后逐题讲评，delayed 统一交卷后推迟到指定 delayHours（1–720 小时，省略时手动领取）。长组支持跨次完成。需要根据表现临场改变题目可分轮交付。仅说说计划不会创建任务。',
  planning: '跨会话用 mission.kind=survey|study|project。要生成计划用 use:{kind:"plan",reason:"具体教学依据",taskCount:1至10,maxTaskMinutes:1至180}。单活动普通分支用 followUps:[{when:"secure|needs_help|any",activity:{...}}]，每条件一项。情境用 scene:{title,brief,next}，结束附 finish:true,review。已有 task/resume/queue/revise/recall 用 use 指定 kind 和 id。到期迁移在 teach 指定 revisitId 并提供同类目标的新材料。可用 activity.experiment:{target,method,prediction} 对照教法，同目标、不同材料，延时观察。多阶段项目也可持续对话、复查作品。',
  evidence: '观察做题表现、实际使用和其他能力时 track 分别为 exam、language、skill。学习能力来自真实复练配对，不能把计划标签当迁移。diagnosis 用 diagnosticReason、diagnosticDimensions[]，可补 diagnosticMethod、diagnosticImpact。词义辨认用 use.kind=vocabulary 分层抽样，和听懂、会写、会说不同。维度可自定，按作答内容选择。已证实的不用反复测，缺证据无需评低分。',
  analysis: 'summarize_learning 本机按 groupBy 多维分组，空数组汇总。包含活动平均与中位用时，unit=items 分列客观正确率与导师达标。unit=observations 按 track、dimension、evidenceKind(direct/indirect) 查证据，学习能力用 track=learning。dimension 可查部分名称。分组间作答和材料可能重合，选取的独立材料数见结果顶层 independentMaterials。attempt 按材料，questionAttempt 按小题，均可筛选或分组。同篇分次作答时首次独立完成的新原题为 questionAttempt=independent，材料仍为 repeat。run_javascript 写函数体 return 汇总，run_python 仅管理员明确启用，末尾表达式。单表 data 是数组。source=datasets，datasets=["joined","practice"] 可取多表，用 data.joined、data.practice 分表对照。只给完整表，超过总预算请分开查。各表可能有重合材料。records 为本目标未排除活动，字段 id,at,track,type,skill,method,target,difficulty,source,verdict,score,assisted,repeated,attempt,transfer,comparison,days,key,seconds。标记 priorPractice 表示此前在站内普通练习或模拟遇过。items 逐项含 fieldId,kind,correct(布尔或空),status,answered,questionNumber,questionAttempt，有原题分值时附 points，seconds 为本题用时，activitySeconds 为整项时长不可复制累计。observations 另有 dimension,direct,fieldIds。joined 每行一条活动，内含 items 和 observations 数组。可有 behavior（hints,changes,priorAttempts,tutorHelp 等）、paper（source,year）和 cefr（skill,level,verdict）数组。level 为任务档位，不是个人定级。一份 id 可有多项，不增加独立材料。practice 为同账号站内练习和已交全真成绩，含 source,skill,at(UTC日),score,maxScore；专项可有 type,material(本次查询内的材料组号),paper,year,retryOnly,answered,correct。先按分制、来源、订正与否区分；只用 correct/answered 计算已答正确率，无首次独立依据。口语 scorer,scope 分开。vocabulary 为首次独立词义辨认，含 id,version,at,band,correct,unknown，新表可查 zipf,levels,examTags。新旧词表必须按 version 分开统计，不能混算。methods 为教法比较。默认尽量纳入全量记录，offset/limit 可分页。有 nextOffset 必须续算或注明仅限该页。inputJson 自带输入。见 availableTools.analysisBudgets（browser 或 server）的时间、内存、每轮次数、行数及字符限制。只返回必要统计，勿打印原表或整个记录。',
  memory: 'remember_learning 采用本人的长期意愿或多个独立来源。sourceIds 用具体发言/作答 id 或本次明确发言 current。可用 replaces 纠正原笔记，尊重学习者的修改。不要固化临时状态。earlierConversation 出现时可用 sessionSummary 压缩已移出的内容，保留目的、进度、约定与疑点。缺工具可 report_tool_gap 并给替代。',
  bank: 'search_question_bank scope=passage 用 type、year、paper、readingType、query、mode=text|regex、fields、offset、unseen 过滤。read_bank_passage 接 id 可只看不出。teach.use={kind:"passage",id} 全文全题，加 questionNumbers 只出指定题，加 diagnostic:true 做诊断。仅展示原文用 article。单题候选用 kind=preview。改编可用 activity.materialPassageId 带入原文，或普通自创。只在已查到真实 id 时用。整卷音频不可假设已切分。'
});

function smartLearningGuide(args) {
  const names = Array.isArray(args.topics) ? args.topics : [];
  const topics = Array.from(new Set(names.filter(name => typeof name === 'string' &&
    Object.hasOwn(SMART_LEARNING_GUIDES, name)))).slice(0, 6);
  return topics.length ? { guides: Object.fromEntries(topics.map(name => [name, SMART_LEARNING_GUIDES[name]])) } :
    { error: '请选择教学工具说明', topics: Object.keys(SMART_LEARNING_GUIDES) };
}

function smartLearningMaterialAttempt(row) {
  if (row.excluded || row.priorExcluded || row.attemptKind === 'unobserved') return 'unobserved';
  if (row.assisted || row.selfReport === 'guess' || row.attemptKind === 'assisted') return 'assisted';
  if (row.repeated || row.selfReport === 'seen' || row.attemptKind === 'repeat') return 'repeat';
  return !row.attemptKind || row.attemptKind === 'independent' ? 'independent' : 'unobserved';
}

// Inspect retained history before filtering by date or excluding corrections.
// An excluded answer cannot subsequently become an independent first answer.
// Only stable original question numbers permit finer handling than the shared
// text. Two custom activities can use the same field names for different tasks.
function smartLearningQuestionAttempts(records) {
  const attempts = new Map(), seen = new Set(), started = new Set();
  for (const row of records) {
    const material = smartLearningMaterialAttempt(row);
    const byItem = new Map();
    attempts.set(row, byItem);
    const paper = ['bank', 'bank_set'].includes(row.source) &&
      /^(sh-exam:[a-z-]+:[\w-]+)(?::q\d+|:part\d+)?$/.exec(row.sourceId || '')?.[1];
    const continuation = paper && !row.priorPractice && started.has(paper) && material === 'repeat' &&
      row.attemptKind === 'repeat' && row.selfReport !== 'seen';
    for (const item of row.items || []) {
      const answered = item.answered && (!item.status || ['answered', 'uncertain'].includes(item.status));
      const keyed = typeof item.correct === 'boolean';
      const numbered = paper && keyed && Number.isInteger(item.questionNumber) && item.questionNumber > 0;
      const key = numbered && paper + ':q' + item.questionNumber;
      let attempt = material;
      if (!answered || !(keyed || SMART_LEARNING_GRADED.includes(item.verdict))) attempt = 'unobserved';
      else if (material === 'independent' && (item.repeated || key && seen.has(key))) attempt = 'repeat';
      else if (continuation && key && item.repeated === false && !seen.has(key)) attempt = 'independent';
      if (key && answered) {
        seen.add(key);
        if (attempt === 'independent') started.add(paper);
      }
      byItem.set(item, attempt);
    }
  }
  return attempts;
}

function smartLearningMeasureDataset(records, unit) {
  const attempts = (unit === 'items' || unit === 'joined') && smartLearningQuestionAttempts(records);
  const seen = new Set();
  return records.filter(row => {
    if (row.excluded || row.id && seen.has(row.id)) return false;
    if (row.id) seen.add(row.id);
    return true;
  }).flatMap(row => smartLearningMeasureRows(row, unit, attempts));
}

function smartLearningMeasureRows(row, unit, attempts) {
  const pair = row.comparison && !row.comparison.excluded ? row.comparison : null;
  const seconds = ms => Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 100) / 10 : null;
  const base = {
    id: row.id, at: row.at, track: row.track, type: row.questionType || row.type,
    skill: smartLearningCleanText(row.skill, 80), difficulty: row.difficulty, source: row.source,
    method: smartLearningCleanText(row.experiment?.method || row.method, 100), target: row.experiment?.target,
    verdict: row.verdict, score: Number.isFinite(row.score) ? row.score : null,
    attempt: row.attemptKind, assisted: !!row.assisted, repeated: !!row.repeated, incomplete: !!row.incomplete,
    transfer: !!row.transfer, comparison: pair?.kind, priorVerdict: pair?.priorVerdict, days: pair?.days,
    key: row.evidenceKey, seconds: seconds(row.timeSpentMs), ...(row.priorPractice ? { priorPractice: true } : {})
  };
  if (unit === 'records') return [base];
  if (unit === 'observations') return smartLearningObservationIndex(row).map(note => ({
    ...base, score: null, track: note.track, verdict: note.verdict, dimension: note.dimension,
    direct: note.kind === 'direct', evidenceKind: note.kind, fieldIds: note.fieldIds
  }));
  // Older entries without a machine key can still show an activity outcome.
  // A numeric score or rubric verdict is never recast as a boolean key.
  const entries = row.items?.length ? row.items : [{ id: 'activity', kind: 'activity', verdict: row.verdict,
    answered: SMART_LEARNING_GRADED.includes(row.verdict), status: row.verdict === 'uncertain' ? 'uncertain' : 'legacy' }];
  const byItem = (attempts || smartLearningQuestionAttempts([row])).get(row);
  const items = entries.map(item => ({
    ...base, score: null, fieldId: item.id, kind: item.kind, skill: item.skill || base.skill, difficulty: item.difficulty || base.difficulty,
    status: item.status, answered: !!item.answered, verdict: item.verdict,
    correct: item.answered && typeof item.correct === 'boolean' ? item.correct : null,
    questionNumber: item.questionNumber, questionRepeated: item.repeated,
    ...(typeof item.correct === 'boolean' && item.answered && Number.isFinite(item.points) && item.points > 0 ? { points: item.points } : {}),
    questionAttempt: byItem?.get(item) || smartLearningMaterialAttempt(row), changes: item.changes,
    activitySeconds: base.seconds, seconds: seconds(item.timeSpentMs)
  }));
  if (unit !== 'joined') return items;
  // Keep each activity on one row so joins cannot multiply its duration
  // or overweight students who supplied several pieces of evidence.
  const behavior = {};
  for (const key of ['answered', 'omitted', 'hints', 'changes', 'priorAttempts']) {
    const value = row.behavior?.[key];
    if (Number.isSafeInteger(value) && value >= 0) behavior[key] = value;
  }
  if (row.behavior?.tutorHelp === true) behavior.tutorHelp = true;
  const cefr = Array.isArray(row.cefr) ? row.cefr.filter(note => note &&
    Object.hasOwn(SMART_LEARNING_MODALITIES, note.skill) && SMART_LEARNING_LEVELS.includes(note.level) &&
    SMART_LEARNING_GRADED.includes(note.verdict)).slice(0, 6).map(({ skill, level, verdict }) =>
      ({ skill, level, verdict })) : [];
  const original = row.paper && smartLearningPaperReference(row)?.row;
  return [{ ...base, ...(Object.keys(behavior).length ? { behavior } : {}),
    ...(original ? { paper: { source: original.sourceType, year: original.year } } : {}),
    ...(cefr.length ? { cefr } : {}), items: items.map(item => ({
    fieldId: item.fieldId, kind: item.kind, skill: item.skill, difficulty: item.difficulty,
    status: item.status, answered: item.answered, verdict: item.verdict, correct: item.correct,
    questionNumber: item.questionNumber, questionAttempt: item.questionAttempt, changes: item.changes,
    seconds: item.seconds, points: item.points
  })), observations: smartLearningObservationIndex(row).map(note => ({
    track: note.track, dimension: note.dimension, direct: note.kind === 'direct', verdict: note.verdict,
    fieldIds: note.fieldIds
  })) }];
}

const SMART_LEARNING_STATS_KEYS = ['type', 'kind', 'skill', 'difficulty', 'track', 'dimension', 'evidenceKind', 'method', 'target', 'attempt', 'questionAttempt', 'comparison', 'week', 'month', 'source', 'duration'];

function smartLearningStatistics(profile, args = {}, agent) {
  const filters = {};
  for (const name of ['type', 'skill', 'difficulty', 'track', 'method', 'source', 'attempt', 'questionAttempt', 'comparison', 'dimension', 'evidenceKind']) {
    if (args[name] != null && typeof args[name] !== 'string') return { error: 'invalid_filter' };
    if (args[name] && args[name] !== 'all') filters[name] = smartLearningCleanText(args[name], 100);
  }
  if (filters.questionAttempt && !['independent', 'repeat', 'assisted', 'unobserved'].includes(filters.questionAttempt))
    return { error: 'invalid_filter' };
  const axes = ['dimension', 'evidenceKind'];
  const byAxis = axes.some(key => filters[key] || Array.isArray(args.groupBy) && args.groupBy.includes(key));
  const unit = args.unit ?? (byAxis || ['learning', 'language'].includes(filters.track) ? 'observations' : 'items');
  if (!['items', 'observations'].includes(unit) ||
      filters.evidenceKind && !['direct', 'indirect'].includes(filters.evidenceKind)) return { error: 'invalid_filter' };
  const observations = unit === 'observations';
  const groupBy = args.groupBy ?? (observations ? ['track', 'dimension'] : ['type', 'attempt']);
  // Group only observed combinations. There is no Cartesian expansion and
  // extra axes do not require an arbitrary cap on the number of dimensions.
  if (!Array.isArray(groupBy) || new Set(groupBy).size !== groupBy.length ||
      groupBy.some(key => !SMART_LEARNING_STATS_KEYS.includes(key)))
    return { error: '请选择不同的分组字段。', fields: SMART_LEARNING_STATS_KEYS };
  if (observations && (filters.questionAttempt || groupBy.includes('questionAttempt') || groupBy.includes('kind')))
    return { error: '证据可能来自多个分项。按小题首次作答或控件种类统计请用 unit=items。' };
  if (!observations && byAxis) return { error: '按维度或直接、间接证据统计请用 unit=observations。' };
  const time = Date.now();
  const from = args.since ? Date.parse(args.since) : args.days != null ? time - args.days * 86400000 : -Infinity;
  const until = args.until ? Date.parse(args.until) + (/^\d{4}-\d\d-\d\d$/.test(args.until) ? 86399999 : 0) : time;
  const offset = args.offset ?? 0, limit = args.limit ?? 12;
  if (args.days != null && (!Number.isInteger(args.days) || args.days < 1 || args.days > 3650) ||
      !(from <= until) || !Number.isInteger(offset) || offset < 0 || offset > 100000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 24) return { error: 'invalid_range' };
  const source = smartLearningLog(profile.goal);
  const attempts = !observations && smartLearningQuestionAttempts(source);
  const excluded = { corrected: 0, outsidePeriod: 0, unmatched: 0, omitted: 0, ungraded: 0 };
  if (observations) excluded.noEvidence = 0;
  const buckets = new Map(), selected = new Set(), seen = new Set();
  const materialsSeen = new Set(), independentSeen = new Set();
  const counts = () => ({ secure: 0, partial: 0, needs_work: 0, uncertain: 0 });
  const groupValue = (entry, key) => {
    if (key === 'duration') {
      const s = observations ? entry.seconds : entry.activitySeconds;
      return s == null ? '未记录' : s < 60 ? '<1min' : s < 180 ? '1–3min' : s < 600 ? '3–10min' : '≥10min';
    }
    if (key !== 'month' && key !== 'week') return entry[key] || '未标注';
    const date = new Date(entry.at);
    if (!Number.isFinite(date.getTime())) return '未知日期';
    if (key === 'month') return date.toISOString().slice(0, 7);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
  };
  for (const record of source) {
    if (!record.id || seen.has(record.id)) continue;
    seen.add(record.id);
    if (record.excluded) { excluded.corrected++; continue; }
    const at = Date.parse(record.at);
    if ((Number.isFinite(at) ? at < from || at > until : args.since || args.until || args.days)) { excluded.outsidePeriod++; continue; }
    const rows = smartLearningMeasureRows(record, unit, attempts);
    if (observations && !rows.length) excluded.noEvidence++;
    for (const item of rows) {
      if (Object.entries(filters).some(([k, v]) => k === 'skill' || k === 'method' || k === 'dimension'
        ? !String(item[k] || '').toLowerCase().includes(v.toLowerCase()) : item[k] !== v)) { excluded.unmatched++; continue; }
      if (!observations && (!item.answered || item.status === 'unknown')) { excluded.omitted++; continue; }
      const keyed = typeof item.correct === 'boolean';
      const graded = SMART_LEARNING_GRADED.includes(item.verdict);
      if (!observations && !keyed && !graded) { excluded.ungraded++; continue; }
      const key = Object.fromEntries(groupBy.map(name => [name, groupValue(item, name)]));
      const id = JSON.stringify(key);
      let bucket = buckets.get(id);
      if (!bucket) {
        bucket = { key, ids: new Set(), materials: new Set(), first: new Set(), seconds: [],
          ...(observations ? { direct: counts(), indirect: counts() } : {}),
          correct: 0, objective: 0, secure: 0, rubric: 0, timedCorrect: 0, timedObjective: 0,
          weighted: 0, points: 0, maxPoints: 0,
          attemptCounts: { independent: 0, assisted: 0, repeat: 0, unobserved: 0 } };
        buckets.set(id, bucket);
      }
      selected.add(item.id);
      const material = item.key || item.id;
      materialsSeen.add(material);
      // An activity can have indirect evidence first and a directly measured
      // dimension later. Count its material once, independently of note order.
      if (item.attempt === 'independent' && (!observations || item.direct && graded)) {
        bucket.first.add(material);
        independentSeen.add(material);
      }
      if (observations) {
        bucket[item.evidenceKind][graded ? item.verdict : 'uncertain']++;
      } else if (keyed) {
        bucket.objective++;
        bucket.correct += Number(item.correct);
        if (item.points != null) {
          bucket.weighted++;
          bucket.maxPoints += item.points;
          if (item.correct) bucket.points += item.points;
        }
        if (item.activitySeconds != null) { bucket.timedObjective++; bucket.timedCorrect += Number(item.correct); }
      } else { bucket.rubric++; bucket.secure += Number(item.verdict === 'secure'); }
      if (!bucket.ids.has(item.id)) {
        bucket.materials.add(material);
        if (Object.hasOwn(bucket.attemptCounts, item.attempt)) bucket.attemptCounts[item.attempt]++;
        const duration = observations ? item.seconds : item.activitySeconds;
        if (duration != null) bucket.seconds.push(duration);
        bucket.ids.add(item.id);
      }
    }
  }
  const groups = [...buckets.values()].slice(offset, offset + limit).map(bucket => {
    const { key, objective, correct, rubric, secure, ids, materials, first, seconds, attemptCounts, timedCorrect, timedObjective } = bucket;
    const evidence = observations ? { direct: bucket.direct, indirect: bucket.indirect } :
      { objective, correct, accuracy: objective ? Math.round(1000 * correct / objective) / 1000 : null, rubric, secure, timedCorrect, timedObjective,
        ...(bucket.weighted ? { weighted: bucket.weighted, points: bucket.points, maxPoints: bucket.maxPoints } : {}) };
    seconds.sort((a, b) => a - b);
    const mid = Math.floor(seconds.length / 2);
    const median = seconds.length % 2 ? seconds[mid] : seconds.length ? Math.round((seconds[mid - 1] + seconds[mid]) * 10) / 20 : null;
    return { key, activities: ids.size, materials: materials.size, independentMaterials: first.size, attemptCounts, ...evidence,
      timedActivities: seconds.length, medianActivitySeconds: median,
      meanActivitySeconds: seconds.length ? Math.round(seconds.reduce((s, n) => s + n, 0) * 10 / seconds.length) / 10 : null,
      sourceIds: [...ids].slice(-8), moreSources: Math.max(0, ids.size - 8) };
  });
  const query = { ...filters, unit, groupBy, since: Number.isFinite(from) ? new Date(from).toISOString() : undefined,
    until: new Date(until).toISOString(), offset, limit };
  const result = { source: '当前目标的智能学习记录', retained: source.length, selected: selected.size, query, excluded, groups,
    materials: materialsSeen.size, independentMaterials: independentSeen.size, totalGroups: buckets.size,
    basis: (observations ?
      '按观察计数。每次作答同一类别同一维度只留一条，直接证据优先。无评定归待确认。独立材料仅计首次独立且有直接评定的材料。间接线索、重复作答和多维观察均不增加独立样本量。未匹配按观察排除，已纠正、时间外、无可用证据按次排除。' :
      '按已答分项。客观正确率=正确数/有答案的题数，分数只含已知分值的客观题（weighted 题），导师达标另列。材料首次独立按整份材料认定，小题首次独立区分同篇分次作答的新原题。两者均查保留的历史，不随时间筛选重置。已纠正、时间外按次排除，未匹配、未答/不认识、无评定按分项排除。') +
      '时间是活动前台秒数，每组按活动去重。周一为周起点，UTC。难度为现有标签，未校准。不同分组的材料、作答可重叠，不能相加或推断因果。' };
  if (agent) (agent.statistics ||= []).push(result);
  return { host: 'browser', rows: selected.size, total: buckets.size, result,
    ...(offset + limit < buckets.size ? { nextOffset: offset + limit } : {}) };
}

function smartLearningRenderStatistics(snapshot, host) {
  if (!snapshot?.query || !Array.isArray(snapshot.groups)) return;
  const node = smartLearningLine;
  const report = node('details', 'sl-analysis-reading sl-statistics', '');
  report.append(node('summary', '', (snapshot.query.unit === 'observations' ? '核对观察' : '核对分项') +
    ' · ' + snapshot.selected + ' 次作答' + (Number.isInteger(snapshot.independentMaterials) ?
      ' · ' + snapshot.independentMaterials + ' 份独立材料' : '')));
  const names = { independent: '首次独立', repeat: '重做', assisted: '有帮助', unobserved: '未评定',
    exam: '做题表现', skill: '实际能力', language: '语言运用', learning: '学习能力', direct: '直接证据', indirect: '间接线索',
    transfer: '迁移', retention: '延迟保持',
    revision: '修改', retry: '重试', single: '单选', multi: '多选', highlight: '划选', text: '短答',
    long: '长答', vocabulary: '词义辨认', reading: '阅读', listening: '听力', grammar: '语法',
    bank: '题库单题', bank_set: '题库题组', tutor: '导师自创' };
  const label = value => Object.hasOwn(names, value) ? names[value] : String(value || '未标注');
  const paint = data => {
    const area = node('div', 'sl-statistic-rows', '');
    const from = data.query.since, until = data.query.until;
    const date = raw => new Date(raw).toLocaleString();
    area.append(node('p', 'sl-muted', data.source + ' · ' + (from ? date(from) : '保留期起') + ' 至 ' + date(until)));
    if (data.totalGroups > data.groups.length && data.groups.length)
      area.append(node('p', 'sl-muted', '第 ' + (data.query.offset + 1) + ' 到 ' + (data.query.offset + data.groups.length) +
        ' 组，共 ' + data.totalGroups + ' 组。总作答和材料数覆盖全部匹配记录。'));
    if (!data.groups.length) area.append(node('p', 'sl-muted', data.totalGroups ? '这一页没有分组。' : '没有符合条件的记录。'));
    for (const row of data.groups) {
      const item = node('section', 'sl-statistic-row', '');
      item.append(node('strong', '', Object.entries(row.key || {}).map(([field, value]) =>
        (field === 'questionAttempt' ? '小题' : field === 'attempt' ? '材料' : '') + label(value)).join(' · ') || '合计'));
      const line = [row.activities + ' 次作答', row.independentMaterials + ' 份独立材料'];
      if (row.objective) line.push('客观题答对 ' + row.correct + '/' + row.objective);
      if (row.weighted) line.push('已知分值的 ' + row.weighted + ' 题得 ' + row.points + '/' + row.maxPoints + ' 分');
      if (row.rubric) line.push('按标准达标 ' + row.secure + '/' + row.rubric);
      if (row.timedActivities) line.push('平均每次 ' + row.meanActivitySeconds + ' 秒' +
        (row.medianActivitySeconds != null ? '，中位数 ' + row.medianActivitySeconds + ' 秒' : '') +
        '（' + row.timedActivities + ' 次计时）');
      item.append(node('p', '', line.join(' · ')));
      for (const kind of ['direct', 'indirect']) {
        if (!row[kind]) continue;
        const details = Object.entries(row[kind]).filter(([, n]) => n > 0)
          .map(([key, n]) => SMART_LEARNING_VERDICTS[key] + ' ' + n + ' 条');
        if (details.length) item.append(node('p', '', label(kind) + ' · ' + details.join('，')));
      }
      const refs = node('details', 'sl-note-sources', '');
      refs.append(node('summary', '', '来源记录' + (row.moreSources ? ' · 最近 8 次' : '')));
      const log = smartLearningLog();
      for (const id of row.sourceIds || []) {
        const record = log.find(r => r.id === id);
        refs.append(node('p', '', record ? [date(record.at), record.sourceLabel || record.activityTitle || record.type,
          record.excluded ? '现已排除' : label(record.attemptKind)].join(' · ') : '原记录已超出保留范围'));
      }
      item.append(refs);
      area.append(item);
    }
    const e = data.excluded;
    area.append(node('p', 'sl-muted', '排除已纠正 ' + e.corrected + ' 次、时间外 ' + e.outsidePeriod +
      ' 次、筛选不符 ' + e.unmatched + (data.query.unit === 'observations' ?
        ' 条、无可用证据 ' + e.noEvidence + ' 次。' : ' 项、未答或不认识 ' + e.omitted + ' 项、未评定 ' + e.ungraded + ' 项。')));
    area.append(node('p', 'sl-muted', data.basis));
    return area;
  };
  const original = paint(snapshot);
  const inspect = node('details', '', '');
  inspect.append(node('summary', '', '筛选条件与计算口径'), node('pre', '', JSON.stringify(snapshot.query, null, 2)));
  const recalc = node('button', 'sl-task-start', '按原条件重新核对');
  recalc.type = 'button';
  const current = node('div', '', '');
  recalc.addEventListener('click', () => {
    const result = smartLearningStatistics(smartLearningCurrentProfile(), snapshot.query).result;
    if (!result) return;
    current.replaceChildren(node('p', '', '按当前仍保留的记录复算'), paint(result));
    recalc.hidden = true;
  });
  report.append(original, inspect, recalc, current);
  host.append(report);
}
