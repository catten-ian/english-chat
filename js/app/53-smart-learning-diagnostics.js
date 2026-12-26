/* ============================================================
   App module: Smart Learning diagnostics and learning evidence
   诊断意愿、可观察的能力、独立作答与后续教学决策。
   ============================================================ */
'use strict';

function smartLearningTargetKind(profile) {
  const target = [profile?.goal, profile?.domain, profile?.outcome].filter(Boolean).join(' ');
  if (/上海(?:英语)?高考英语|上海英语高考|高考英语|英语高考|上海.{0,8}(?:英语.{0,5}[一二]模|[一二]模.{0,5}英语)|shanghai.*gaokao/i.test(target)) return 'shanghai_gaokao';
  if (smartLearningIsEnglishGoal(profile)) return 'cefr';
  return 'custom';
}

// The primary track describes the task. Each observation has its own track
// and source. Grouping by task must never discard independent observations.
function smartLearningIsLanguageProfile(profile) {
  return smartLearningTargetKind(profile) !== 'custom' || smartLearningIsEnglishGoal(profile);
}

function smartLearningDefaultTrack(profile) {
  return smartLearningTargetKind(profile) === 'shanghai_gaokao' ? 'exam'
    : smartLearningIsLanguageProfile(profile) ? 'language' : 'skill';
}

function smartLearningTrackFor(activity, profile = smartLearningCurrentProfile()) {
  if (!smartLearningIsLanguageProfile(profile)) return 'skill';
  if (activity?.source === 'vocabulary') return 'language';
  if (activity?.source === 'bank' || activity?.source === 'bank_set' || activity?.source === 'bank_writing' || activity?.track === 'exam') return 'exam';
  // Supplied options describe a test format. Evidence of comprehension or
  // independent writing is assessed per submitted field below.
  if (activity?.widget && !smartLearningWidgetHasWriting(activity, !activity.status || activity.status === 'offered')) return 'exam';
  if (!activity?.speech && activity?.fields?.length &&
      !activity.fields.some(field => ['text', 'long'].includes(field.kind) && !field.optional)) return 'exam';
  if (activity?.track === 'language') return 'language';
  return smartLearningDefaultTrack(profile);
}

function smartLearningTargetDimensions(profile, track = smartLearningDefaultTrack(profile)) {
  if (track === 'learning') return [];
  if (track === 'exam') return [
    '阅读理解', '听力理解', '词汇与语法运用', '翻译', '概要写作', '书面表达', '口语表达'
  ];
  if (track === 'language') return [...new Set([
    '词汇量', '词汇运用', '语言准确性', '阅读理解', '听力理解', '口头表达', '发音与流利度', '书面表达', '互动与协作', '中介与转述',
    ...smartLearningDimensionList(profile?.focusSkills, 6)
  ])];
  return smartLearningDimensionList(profile?.focusSkills, 6);
}

function smartLearningTrackTitle(track) {
  return track === 'learning' ? '学习能力' : track === 'language' ? '英语能力' : track === 'exam' ? '做题表现' : '实际能力';
}

function smartLearningVocabularyReport(profile) {
  if (!smartLearningIsLanguageProfile(profile) || typeof smartLearningVocabularySummary !== 'function') return null;
  const records = smartLearningVocabularyRecords(profile.goal);
  const current = smartLearningVocabularySummary(records);
  if (SMART_LEARNING_VOCABULARY_VERSION === SMART_LEARNING_VOCABULARY_LEGACY) return current;
  const old = smartLearningVocabularySummary(records, SMART_LEARNING_VOCABULARY_LEGACY);
  if (!old) return current;
  if (!current) return { ...old, legacy: true, label: '旧表 · ' + old.label,
    detail: old.detail + ' 已保留原始结果，继续抽样将使用扩展词库，单独估算。' };
  return { ...current, previous: old,
    detail: current.detail + ' 另保留旧表的 ' + old.total + ' 个样本，未混入新估计。' };
}

function smartLearningDimensionList(input, limit = 2) {
  const names = Array.isArray(input) ? input : String(input || '').split(/[、,，\n]/);
  return [...new Set(names.filter(name => typeof name === 'string').map(name => smartLearningCleanText(name, 80)).filter(Boolean))].slice(0, limit);
}

function smartLearningDimensionKey(value) {
  return smartLearningCleanText(value, 100).toLowerCase().replace(/[\s·、，,。:：]/g, '');
}

// Use exact aliases. A generic "理解" must never count as both reading and listening.
function smartLearningCanonicalDimension(value, profile, track = smartLearningDefaultTrack(profile)) {
  const name = smartLearningCleanText(value, 80);
  const key = smartLearningDimensionKey(name);
  if (!key) return '';
  const allowed = smartLearningTargetDimensions(profile, track);
  const exact = allowed.find(item => smartLearningDimensionKey(item) === key);
  if (exact || track === 'skill' || track === 'learning') return exact || name;
  const aliases = [
    [/^(词汇量估计|接受性词汇量|vocabularysize)$/, '词汇量'],
    [/^(词义辨析|词义辨认|词汇辨认|wordrecognition)$/, track === 'language' ? '词义辨认' : '词汇与语法运用'],
    [/^(主动词汇|主动用词|词汇|vocabulary|lexicalrange)$/, track === 'language' ? '词汇运用' : '词汇与语法运用'],
    [/^(语法|语法准确性|grammar|accuracy)$/, track === 'language' ? '语言准确性' : '词汇与语法运用'],
    [/^(朗读|发音|发音流利度|流利度|语音语调|pronunciation|fluency)$/, track === 'language' ? '发音与流利度' : '口语表达'],
    [/^(阅读|阅读理解能力|文本理解|复杂文本推理|阅读推断|阅读推理|reading|readingcomprehension)$/, '阅读理解'],
    [/^(听力|听辨|听力理解能力|listening|listeningcomprehension)$/, '听力理解'],
    [/^(写作|作文|书面表达能力|英语写作|writing|writtenproduction)$/, '书面表达'],
    [/^(语法|词汇|词汇语法|词汇与语法|语法填空|完形填空|grammar|vocabulary)$/, '词汇与语法运用'],
    [/^(概要|概要写作能力|summary|summarywriting)$/, '概要写作'],
    [/^(中译英|translation)$/, '翻译'],
    [/^(口语|口头表达|口语表达|speaking|spokenproduction)$/, allowed.includes('口头表达') ? '口头表达' : '口语表达'],
    [/^(互动|协作|书面互动|interaction)$/, '互动与协作'],
    [/^(中介|转述|mediation)$/, '中介与转述']
  ];
  const alias = aliases.find(([pattern]) => pattern.test(key))?.[1];
  return alias && allowed.includes(alias) ? alias : name;
}

function smartLearningDiagnosticIntent(message) {
  const text = String(message || '').trim().toLowerCase();
  if (!text) return '';
  if (/(?:不要|不想|不用|不必|别|不做|跳过|以后再|先不|暂不|无需|拒绝|不需要).{0,12}(?:诊断|评估|测试|摸底|测评|测一下|测水平|水平测|测了)|(?:诊断|摸底|水平测试).{0,5}(?:先不|以后再|下次|跳过|稍后)|(?:skip|no|don't|do not).{0,12}(?:test|assess|diagnos)/i.test(text)) return 'decline';
  if (typeof smartLearningBroadRequest === 'function' && smartLearningBroadRequest(text) && !/不(?:用|想|要|必).{0,5}(?:了解|摸清|认识)/.test(text)) return 'request';
  if (/^(?:水平)?(?:诊断|摸底|测测|测一下|水平测试|测评)(?:一下|我的水平|吧|我)?[。！!？?]*$|(?:帮我|给我|请|想|能否|可以|需要|先|做一[个次]|我来|来个|来一次).{0,10}(?:诊断|摸底|测测|测一测|测一下|水平测评|水平测试|能力测试|评估.{0,6}水平)|(?:我.{0,6}什么水平|我的.{0,6}水平如何|判断.{0,6}水平|测测我|测一下我|诊断一下|做个摸底|高考.{0,6}估分)|(?:assess|test|diagnose|evaluate) (?:my (?:level|english|proficiency|skills)|me\b)|placement test/i.test(text)) return 'request';
  return '';
}

function smartLearningSnoozes(now = Date.now()) {
  const saved = getSetting('smartLearningDiagnosticSnooze', null);
  const rows = Array.isArray(saved) ? saved : saved ? [saved] : [];
  return rows.filter(item => item && Number(item.until) > now);
}

function smartLearningDeferDiagnostics(goalKey, outcome, minutes) {
  const rows = smartLearningSnoozes().filter(row => row.goalKey !== goalKey);
  const until = Date.now() + Math.max(0, minutes) * 60000;
  if (minutes > 0) rows.unshift({ goalKey, outcome, until, at: new Date().toISOString() });
  setSetting('smartLearningDiagnosticSnooze', rows.slice(0, 16));
  return until;
}

function smartLearningBaselineFor(profile) {
  const baseline = getSetting('smartLearningBaseline', null);
  return profile.goal && baseline?.goal === profile.goal && Array.isArray(baseline.dimensions) ? baseline : null;
}

function smartLearningValidObservations(dimension) {
  const seen = new Set();
  return (Array.isArray(dimension?.observations) ? dimension.observations : []).filter(row => {
    if (!row || row.excluded || row.priorExcluded || row.assisted || row.repeated || row.kind === 'indirect' ||
        !['secure', 'partial', 'needs_work'].includes(row.verdict)) return false;
    const key = row.evidenceKey || row.activityId;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function smartLearningConflicting(rows) {
  const recent = rows.slice(-3).map(item => item.verdict);
  return recent.includes('secure') && recent.includes('needs_work');
}

function smartLearningDiagnosticReview(profile, now = Date.now(), message = '', track = smartLearningDefaultTrack(profile)) {
  const goal = smartLearningCleanText(profile?.goal, 1200);
  const baseline = smartLearningBaselineFor(profile);
  const expectedDimensions = smartLearningTargetDimensions(profile, track);
  const dimensions = (baseline?.dimensions || []).filter(d => d?.name && (d.track || smartLearningDefaultTrack(profile)) === track);
  const observedNames = [];
  const staleDimensions = [], conflictingDimensions = [], thinDimensions = [], indirectDimensions = [];
  const vocabulary = track === 'language' && smartLearningVocabularyReport(profile);
  for (const dimension of dimensions) {
    const name = smartLearningCanonicalDimension(dimension.name, profile, track);
    if (track === 'language' && name === '词汇量') continue; // Only the stratified estimator can support this.
    const observations = smartLearningValidObservations(dimension);
    if (!observations.length) {
      if (dimension.observations?.some(row => !row.excluded && !row.priorExcluded && row.kind === 'indirect')) indirectDimensions.push(name);
      continue;
    }
    if (!observedNames.includes(name)) observedNames.push(name);
    const latestAt = Date.parse(observations.at(-1)?.at || baseline.updatedAt || '');
    if (Number.isFinite(latestAt) && now - latestAt > 60 * 86400000) staleDimensions.push(name);
    if (smartLearningConflicting(observations)) conflictingDimensions.push(name);
    if (new Set(observations.map(row => row.evidenceKey || row.activityId).filter(Boolean)).size < 2) thinDimensions.push(name);
  }
  if (Number.isFinite(vocabulary?.estimate)) observedNames.push('词汇量');
  const missingDimensions = expectedDimensions.filter(name => !observedNames.includes(name));
  const intent = smartLearningDiagnosticIntent(message);
  const requestedByLearner = intent === 'request';
  const snooze = smartLearningSnoozes(now).find(item => item.goalKey === goal);
  const deferred = !requestedByLearner && (!!snooze || intent === 'decline');
  const signals = [];
  if (conflictingDimensions.length) signals.push('在不同任务中表现不一致的能力有' + conflictingDimensions.slice(0, 3).join('、'));
  if (staleDimensions.length) signals.push(staleDimensions.slice(0, 3).join('、') + '的最近观察已超过 60 天');
  if (vocabulary?.remaining) signals.push('本表词义辨认还缺 ' + vocabulary.remaining + ' 个分层样本');
  if (!observedNames.length && goal && track !== 'learning') signals.push('还没有这个目标的独立作答记录');
  else if (missingDimensions.length) signals.push('还没有观察到' + missingDimensions.slice(0, 4).join('、'));
  if (thinDimensions.length) signals.push(thinDimensions.slice(0, 3).join('、') + '只观察过一次');
  return {
    requestedByLearner, candidate: track !== 'learning' && (requestedByLearner || (!deferred && !!goal && signals.length > 0)),
    deferred, deferredUntil: snooze?.until || null, reason: signals.join('。'),
    track, expectedDimensions, observedDimensions: observedNames.slice(0, 36), missingDimensions,
    indirectDimensions: indirectDimensions.slice(0, 10),
    staleDimensions: staleDimensions.slice(0, 6), conflictingDimensions: conflictingDimensions.slice(0, 6),
    thinDimensions: thinDimensions.slice(0, 6), targetKind: smartLearningTargetKind(profile),
    disclaimer: '学习定位用的阶段性证据，不是正式等级认证或考试总分预测'
  };
}

// Only points that the activity can actually observe are eligible for the ability record.
function smartLearningCanObserve(name, activity, planning = false, track = activity.track) {
  if (!name || /总分预测|综合等级|等级认证|智商|智力水平|学习天赋|^(?:cefr\s*)?[a-c][12]$/i.test(name)) return false;
  // Longitudinal evidence is produced only when two real records are linked.
  if (track === 'learning' || /^(?:学习能力|延迟保持|长期保持|方法迁移|迁移能力|知识保持|提示依赖|学习习惯|学习效率|长期记忆)$/i.test(name)) return false;
  const readingAloud = ['sentence', 'paragraph'].includes(activity.speech?.kind);
  if (readingAloud && !(track === 'exam' && name === '口语表达') &&
      !/发音|音准|语音语调|流利度|pronunciation|fluency/i.test(name)) return false;
  if (/词汇量|vocabulary\s*size/i.test(name)) return activity.source === 'vocabulary' && !!activity.vocabulary?.length;
  if (/听力|听辨|听懂|听音|听写|听觉|listening/i.test(name)) {
    return !!(activity.audioUrl || (activity.audio?.text && ['stimulus', 'question'].includes(activity.audio.role)))
      && (planning || !!activity.audioHeard) && !activity.transcriptRevealed;
  }
  if (/口头|口语|朗读|发音|音准|语音语调|流利度|pronunciation|spoken|speaking|fluency/i.test(name)) {
    return !!activity.speech && (planning || activity.assessment?.valid === true && activity.assessment.mode === 'dual');
  }
  return true;
}

function smartLearningDiagnosticScope(activity, profile) {
  const track = smartLearningTrackFor(activity, profile);
  const names = smartLearningDimensionList(activity?.diagnosticDimensions, 8).map(name => smartLearningCanonicalDimension(name, profile, track));
  return smartLearningDimensionList(names.filter(Boolean), 8);
}

function smartLearningFilterAbilityEvidence(activity, evaluation, profile = smartLearningCurrentProfile(),
    answer = activity?.draft ?? activity?.attempts?.at(-1)?.answer) {
  const diagnosis = activity?.type === 'diagnosis';
  const primary = smartLearningTrackFor(activity, profile);
  const declared = smartLearningDiagnosticScope(activity, profile);
  const bank = ['bank', 'bank_set', 'vocabulary'].includes(activity.source);
  const entries = Array.isArray(evaluation.abilityEvidence) ? evaluation.abilityEvidence.slice(0, 8) : [];
  if (!entries.length && !evaluation.evidenceRejected && !diagnosis && !bank && evaluation.verdict !== 'formative' &&
      evaluation.skill && evaluation.evidence)
    entries.push({ dimension: evaluation.skill, observed: evaluation.evidence, confidence: 'low' });
  const samples = typeof smartLearningEvidenceItems === 'function' ? smartLearningEvidenceItems(activity, evaluation, answer) : [];
  const byDimension = new Map();
  const language = smartLearningIsLanguageProfile(profile);
  const clean = language && typeof smartLearningObservationText === 'function' ? smartLearningObservationText : smartLearningCleanText;
  if (samples.length && samples.every(item => !item.answered)) {
    return { ...evaluation, verdict: 'uncertain', verdictLabel: '未评价', score: null, abilityEvidence: [],
      ...(!activity.fields?.length ? { responseOmission: samples[0].status } : {}),
      summary: '没有可评价的作答。', strength: '', correction: '', evidence: '', nextStep: '', revisit: undefined };
  }
  const push = (entry, local = false) => {
    if (typeof entry?.dimension !== 'string' || typeof entry.observed !== 'string' || !entry.observed.trim()) return;
    const track = entry.track || primary;
    if (!(language ? ['exam', 'language'] : ['skill']).includes(track)) return;
    const observed = clean(entry.observed, 300);
    if (!observed) return;
    const dimension = smartLearningCanonicalDimension(clean(entry.dimension, 80), profile, track);
    if (!smartLearningCanObserve(dimension, activity, false, track)) return;
    if (entry.fieldIds != null && (!Array.isArray(entry.fieldIds) || entry.fieldIds.length > 24)) return;
    const fieldIds = [...new Set([...(entry.fieldIds || []), ...(entry.fieldId ? [entry.fieldId] : [])])];
    const linked = fieldIds.map(id => samples.find(item => item.id === id));
    if (linked.some(item => !item || !item.answered)) return;
    // A diagnostic needs a stated purpose. Further observations must identify
    // what was actually answered. Bank answer keys can only grade their own task.
    if (diagnosis && !declared.length) return;
    if (!local && bank && (track !== primary || !declared.includes(dimension))) return;
    if (activity.source === 'bank_writing' && track === 'exam' && !declared.includes(dimension)) return;
    if (!local && diagnosis && !declared.includes(dimension) && !linked.length) return;
    const verdict = ['secure', 'partial', 'needs_work', 'uncertain', 'formative'].includes(entry.verdict)
      ? entry.verdict : evaluation.verdict || 'partial';
    const claim = { dimension, track, kind: entry.kind === 'indirect' ? 'indirect' : 'direct', fieldIds, verdict };
    if (typeof smartLearningGroundObservation === 'function' &&
        !smartLearningGroundObservation(claim, linked, samples, activity, evaluation, local, answer)) return;
    const key = track + ':' + smartLearningDimensionKey(dimension);
    const prior = byDimension.get(key);
    if (prior && (prior.kind === 'direct' || claim.kind !== 'direct')) return;
    const estimate = clean(entry.estimate, 130);
    byDimension.set(key, {
      ...claim, observed,
      estimate: claim.kind === 'indirect' || /(?:总分|估分|认证|综合等级|(?:达到|等级|相当于|cefr)\s*(?:cefr\s*)?[a-c][12]|\d+\s*\/\s*150)/i.test(estimate) ? '' : estimate,
      // Model confidence is not a statistical confidence level.
      confidence: 'low'
    });
  };
  for (const entry of entries) push(entry);
  if (language && typeof smartLearningExtraSignals === 'function')
    for (const signal of smartLearningExtraSignals(activity, evaluation, samples)) push(signal, true);
  const abilityEvidence = [...byDimension.values()].sort((a, b) =>
    Number(b.track === primary) - Number(a.track === primary)).slice(0, 8);
  const result = { ...evaluation, score: diagnosis ? null : evaluation.score, abilityEvidence };
  // The submission path and the log both filter. A rejected structured claim
  // must not be recreated from the general skill label on the second pass.
  if (entries.length && !abilityEvidence.length) {
    result.evidenceRejected = true;
    result.revisit = undefined;
  }
  if (language && !bank && !activity.speech) {
    for (const [key, limit] of [['skill', 120], ['evidence', 500], ['summary', 1400]]) {
      if (typeof result[key] === 'string') result[key] = clean(result[key], limit);
    }
    if (evaluation.summary && !result.summary) result.summary = '已记录本次作答。';
  }
  return result;
}

// Small stable grouping key. Storing full passages in every observation bloats settings and prompts.
function smartLearningEvidenceDigest(value) {
  const text = String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  let hash = 0, second = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0;
    second = (Math.imul(second, 131) + text.charCodeAt(i)) >>> 0;
  }
  return text.length + '-' + hash.toString(36) + '-' + second.toString(36);
}

function smartLearningEvidenceKey(activity) {
  if (activity.evidenceGroup) return 'group:' + activity.evidenceGroup;
  if (activity.sourceId) return 'source:' + activity.sourceId;
  if (activity.cardId) return 'card:' + activity.cardId;
  const content = activity.fields?.map(field => field.passage || field.rows?.flat().join(' ')).filter(Boolean).join('\n');
  const uniquePrompt = !activity.material && !content && activity.fields?.length
    ? JSON.stringify([activity.prompt, ...activity.fields.map(field => [field.label, field.items, field.options?.slice().sort()])])
    : activity.prompt;
  const readAloud = ['sentence', 'paragraph'].includes(activity.speech?.kind) && activity.speech.references?.[0];
  const body = activity.audio?.text || activity.material || content || readAloud || activity.speech?.prompt || activity.widget?.html || uniquePrompt;
  if (!body) return 'activity:' + activity.id;
  // Retain the existing key so older records can still be grouped.
  return 'text:' + smartLearningEvidenceDigest(body).split('-').slice(0, 2).join('-');
}

function smartLearningSupportUsed(activity) {
  if (activity.selfReport === 'guess') return '自报猜测';
  if (activity.hintsShown > 0 || activity.tutorHelp) return '使用了提示';
  if (activity.transcriptRevealed) return '看过原文';
  if (activity.simulationRun?.steps?.length) return '使用了互动推演';
  if (activity.revisionOf) return '修改前稿';
  if (activity.selfReport === 'seen') return '以前见过';
  if (activity.attempts?.some((attempt, i) => i < activity.attempts.length - 1 && attempt?.status === 'evaluated')) return '同题重试';
  return '';
}

function smartLearningRefreshDimension(dimension) {
  const rows = smartLearningValidObservations(dimension);
  const latest = rows.at(-1);
  const count = new Set(rows.map(row => row.evidenceKey || row.activityId).filter(Boolean)).size;
  const methods = new Set(rows.map(row => row.method).filter(Boolean));
  dimension.sampleCount = count;
  dimension.observed = latest?.observed || '';
  dimension.estimate = latest?.estimate || '';
  dimension.lastObservedAt = latest?.at || null;
  dimension.confidenceLabel = !count ? '等待独立作答' : smartLearningConflicting(rows) ? '表现不一致 · 待复核'
    : count < 2 ? '初步观察' : methods.size > 1 ? '不同形式复核' : '多题面观察';
}

function smartLearningRecordBaseline(activity, evaluation, recordId = '', record = null) {
  const profile = smartLearningCurrentProfile();
  if (!profile.goal || (activity.goalKey && activity.goalKey !== profile.goal)) return;
  const observations = record ? record.observations : smartLearningFilterAbilityEvidence(activity, evaluation, profile).abilityEvidence;
  if (!observations?.length) return;
  const baseline = smartLearningBaselineFor(profile) || { goal: profile.goal, dimensions: [] };
  const evidenceKey = smartLearningEvidenceKey(activity);
  if (typeof smartLearningExposureKeys === 'function') {
    const seen = Array.isArray(baseline.exposures) ? baseline.exposures : [];
    const fresh = smartLearningExposureKeys(activity);
    baseline.exposures = [...seen.filter(key => !fresh.includes(key)), ...fresh].slice(-1800);
  }
  const at = record?.at || new Date().toISOString();
  for (const observation of observations) {
    const track = observation.track || smartLearningTrackFor(activity, profile);
    let dimension = baseline.dimensions.find(item => (item?.track || smartLearningDefaultTrack(profile)) === track
      && smartLearningCanonicalDimension(item?.name, profile, track) === observation.dimension);
    if (!dimension) { dimension = { name: observation.dimension, observations: [] }; baseline.dimensions.push(dimension); }
    const priorRows = Array.isArray(dimension.observations) ? dimension.observations : [];
    const same = row => row.activityId === activity.id || row.evidenceKey === evidenceKey;
    // A valid delayed retention comparison does not count as a new language
    // sample. It contributes one paired observation to the learning track.
    const longitudinal = track === 'learning' && observation.kind === 'direct' && observation.priorId;
    const repeated = !!record?.repeated && !longitudinal;
    const assisted = record ? record.assisted : smartLearningSupportUsed(activity);
    const guarded = repeated || assisted || observation.kind === 'indirect' ||
      ['uncertain', 'formative'].includes(observation.verdict);
    if (repeated && priorRows.some(same) || guarded && smartLearningValidObservations(dimension).some(same)) continue;
    const row = {
      observed: observation.observed, estimate: observation.estimate, kind: observation.kind || 'direct',
      at, recordId, assisted, repeated, activityId: activity.id,
      ...(observation.priorId ? { priorId: observation.priorId } : {}),
      source: activity.source || 'tutor', sourceLabel: smartLearningCleanText(activity.sourceLabel || activity.title, 120),
      evidenceKey, method: activity.diagnosticMethod || activity.type, verdict: observation.verdict || 'partial'
    };
    dimension.name = observation.dimension;
    dimension.track = track;
    // A run of prompted or indirect work must not age out the independent
    // evidence. Preserve chronological order and allow later corrections.
    const rows = [...priorRows.filter(item => !same(item)), row];
    const independent = smartLearningValidObservations({ observations: rows });
    const corrected = rows.filter(item => item.excluded || item.priorExcluded);
    const other = rows.filter(item => !independent.includes(item) && !corrected.includes(item));
    const retained = [...corrected, ...independent].slice(-8);
    const keep = new Set([...retained, ...other.slice(-3)]);
    dimension.observations = rows.filter(item => keep.has(item));
    smartLearningRefreshDimension(dimension);
  }
  baseline.dimensions.sort((a, b) => String(a.observations?.at(-1)?.at || '').localeCompare(String(b.observations?.at(-1)?.at || '')));
  if (baseline.dimensions.length > 36) {
    const independent = baseline.dimensions.filter(item => smartLearningValidObservations(item).length);
    const other = baseline.dimensions.filter(item => !independent.includes(item));
    const corrected = item => item.observations?.some(row => row.excluded || row.priorExcluded);
    const keep = new Set([...other.filter(item => !corrected(item)), ...other.filter(corrected), ...independent].slice(-36));
    baseline.dimensions = baseline.dimensions.filter(item => keep.has(item));
  }
  baseline.updatedAt = at;
  baseline.targetLabel = profile.outcome || profile.domain;
  setSetting('smartLearningBaseline', baseline);
  smartLearningRecordEvent('baseline_updated', { activityId: activity.id, dimensions: observations.map(item => item.dimension) });
}

function smartLearningBaselineSummary(profile) {
  const baseline = smartLearningBaselineFor(profile);
  if (!baseline) return null;
  return {
    goal: profile.goal, updatedAt: baseline.updatedAt,
    dimensions: baseline.dimensions.filter(item => item?.name && item.name !== '词汇量' && smartLearningValidObservations(item).length).slice(-16).map(item => ({
      name: item.name, track: item.track || smartLearningDefaultTrack(profile), sampleCount: smartLearningValidObservations(item).length,
      confidenceLabel: item.confidenceLabel,
      observations: smartLearningValidObservations(item).slice(-2).map(({ recordId, at, method, observed, verdict }) =>
        ({ recordId, at, method, observed: smartLearningCleanText(observed, 140), verdict }))
    }))
  };
}

function smartLearningLog(goal = smartLearningCurrentProfile().goal) {
  const rows = getSetting('smartLearningEvidenceLog', []);
  const matching = Array.isArray(rows) ? rows.filter(row => row && row.goalKey === goal) : [];
  return typeof smartLearningCompatibleLog === 'function' ? smartLearningCompatibleLog(matching, goal) : matching;
}

function smartLearningTeachingDecision(record, profile = smartLearningCurrentProfile()) {
  const mission = smartLearningMissionLive(profile);
  if (mission) return { mode: 'mission', title: mission.kind === 'survey' ? '继续了解我的水平' : '继续当前任务',
    why: mission.next || mission.objective, goalKey: profile.goal };
  if (!record || record.excluded || record.nextStarted || record.cardId) return null;
  const path = smartLearningPath(profile);
  if (!path?.next) return null;
  return { mode: 'continue', title: '继续跟随导师', why: path.next, goalKey: profile.goal };
}

function smartLearningPendingStep(profile = smartLearningCurrentProfile()) {
  return smartLearningTeachingDecision(smartLearningLog(profile.goal).at(-1), profile);
}

function smartLearningMarkStepStarted(activity) {
  const rows = getSetting('smartLearningEvidenceLog', []);
  if (!Array.isArray(rows)) return;
  const last = rows.findLast(row => row?.goalKey === activity.goalKey);
  if (!last || last.nextStarted || last.activityId === activity.id) return;
  last.nextStarted = activity.id;
  setSetting('smartLearningEvidenceLog', rows);
}

function smartLearningExampleForTutor(activity, filtered, answer) {
  if (filtered.listeningExample) return filtered.listeningExample;
  if (activity.source === 'vocabulary') {
    const words = filtered.vocabularyReview || [];
    return { missed: words.filter(row => !row.correct).slice(0, 6).map(row => ({
      word: row.word, meaning: row.correctAnswer, mistakenFor: row.unknown ? '' : row.selected
    })), recognized: words.filter(row => row.correct).map(row => row.word).slice(0, 6) };
  }
  if (activity.source === 'bank_set') return { type: activity.passageType, questionNumbers: activity.questionNumbers,
    ...(filtered.omitted?.length ? { omitted: filtered.omitted } : {}),
    results: (filtered.reviews || []).map(row => ({ number: row.number, chosen: smartLearningCleanText(row.chosen, 120), ok: row.ok })) };
  if (activity.source === 'bank') return {
    question: smartLearningCleanText(activity.prompt, 300),
    chosen: activity.options?.[activity.selectedIndex], correct: activity.options?.[activity.correctIndex],
    context: smartLearningCleanText(activity.answer, 650)
  };
  if (activity.cardId) return { cue: activity.prompt, recalled: smartLearningCleanText(answer, 380), target: smartLearningCleanText(activity.answer, 360) };
  if (activity.speech && activity.assessment?.valid) return {
    prompt: smartLearningCleanText(activity.prompt, 320), trouble: activity.assessment.clips?.slice(0, 6).map(item => item.text)
  };
}

function smartLearningRecordEvidence(activity, evaluation, answer) {
  const profile = smartLearningCurrentProfile();
  if (activity.goalKey && activity.goalKey !== profile.goal) return;
  const filtered = smartLearningFilterAbilityEvidence(activity, evaluation, profile, answer);
  const rows = getSetting('smartLearningEvidenceLog', []);
  const log = Array.isArray(rows) ? rows : [];
  const plan = smartLearningGetPlan();
  const milestone = plan?.tasks?.some(item => item.id === activity.taskId && item.milestoneId === activity.milestoneId)
    && plan.milestones?.find(item => item.id === activity.milestoneId);
  const record = {
    id: 'slevidence-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    at: new Date().toISOString(), goalKey: profile.goal, activityId: activity.id, type: activity.type,
    activityTitle: activity.title, skill: filtered.abilityEvidence[0]?.dimension || filtered.skill || activity.planStage || SMART_LEARNING_ACTIVITY_LABELS[activity.type],
    dimensions: [...new Set(filtered.abilityEvidence.map(row => row.dimension))], track: smartLearningTrackFor(activity, profile),
    selfReport: activity.selfReport || '', method: activity.diagnosticMethod || activity.type,
    ...(activity.experiment ? { experiment: activity.experiment } : {}),
    ...(activity.source === 'vocabulary' ? { vocabularyResults: filtered.vocabularyResults } : {}),
    example: smartLearningExampleForTutor(activity, filtered, answer),
    ...(activity.speech && activity.assessment?.valid ? { speech: {
      kind: activity.speech.kind, transcript: smartLearningCleanText(activity.assessment.transcript, 600),
      overall: activity.assessment.overall, difference: activity.assessment.difference, dimensions: activity.assessment.dimensions
    } } : {}),
    ...(activity.timeLimitSeconds ? { timeLimitSeconds: activity.timeLimitSeconds } : {}),
    ...(Number.isFinite(activity.timeSpentMs) && activity.timeSpentMs >= 0 ? { timeSpentMs: activity.timeSpentMs } : {}),
    verdict: filtered.verdict, score: filtered.score, summary: filtered.summary,
    evidence: filtered.evidence || smartLearningCleanText(answer, 220), nextStep: filtered.nextStep,
    source: activity.source, sourceLabel: activity.sourceLabel || '', sourceId: activity.sourceId || '',
    ...(activity.setId ? { setId: activity.setId, setIndex: activity.setIndex } : {}),
    evidenceKey: smartLearningEvidenceKey(activity), assisted: smartLearningSupportUsed(activity),
    taskId: activity.taskId || null, cardId: activity.cardId || null,
    milestoneId: milestone?.id || null, milestoneTitle: milestone?.title || '', milestoneEvidence: milestone?.evidence || '',
    transfer: false
  };
  if (typeof smartLearningMeasureAttempt === 'function') smartLearningMeasureAttempt(record, activity, filtered, profile);
  if (typeof smartLearningMeasureFramework === 'function') smartLearningMeasureFramework(record, activity, filtered, profile, answer);
  log.push(record);
  if (record.source === 'vocabulary') smartLearningRememberVocabulary(record);
  setSetting('smartLearningEvidenceLog', typeof smartLearningEvidenceWindow === 'function' ? smartLearningEvidenceWindow(log) : log.slice(-80));
  smartLearningUpdateMilestoneEvidence(record, log);
  if (record.observations?.length || filtered.abilityEvidence.length) smartLearningRecordBaseline(activity, filtered, record.id,
    record.observations ? record : null);
  if (record.transfer || !activity.revisitId && filtered.revisit && !record.repeated && !record.incomplete &&
      record.attemptKind !== 'unobserved') smartLearningRecordRevisit(record, activity, filtered.revisit);
  return record;
}

function smartLearningUpdateMilestoneEvidence(record, log) {
  const plan = smartLearningGetPlan();
  if (!plan || !record.milestoneId || plan.goal !== record.goalKey) return;
  const milestone = plan.milestones?.find(item => item.id === record.milestoneId && item.title === record.milestoneTitle && item.evidence === record.milestoneEvidence);
  if (!milestone) return;
  const eligible = log.filter(row => row.goalKey === plan.goal && row.milestoneId === milestone.id && row.milestoneTitle === milestone.title
    && row.milestoneEvidence === milestone.evidence && row.type !== 'diagnosis' && row.verdict === 'secure' && !row.excluded &&
    !row.assisted && !row.repeated && !row.incomplete);
  // Two successes in a broad milestone need to concern the same target.
  // A secure activity can still contain a partial or incorrect target part.
  let matching = [];
  for (const follow of eligible) {
    const pair = follow.comparison;
    if (!follow.transfer || pair?.kind !== 'transfer' || pair.excluded || pair.verdict !== 'secure' || !pair.priorId) continue;
    const source = smartLearningRevisits(plan.goal).find(item => item.id === pair.priorId);
    if (source?.excluded || source?.dismissed || source?.resultExcluded && source.resultId === follow.id) continue;
    const target = pair.target || source?.target;
    const prior = log.find(item => item.goalKey === plan.goal && item.id === pair.priorId);
    let first = source?.priorProof || smartLearningRevisitProof(prior, target);
    // After the revisit leaves the queue, compact records still carry the
    // verified pair as well as the graded dimension, but no raw observation.
    if (!first && prior?.compact && pair.dimension && !pair.standalone) {
      const archived = smartLearningRevisitProof(prior, pair.dimension);
      if (archived?.dimension === pair.dimension && archived.verdict === pair.priorVerdict)
        first = { dimension: pair.dimension, verdict: pair.priorVerdict };
    }
    if (!target || !first || first.standalone || prior?.excluded || (pair.dimension && first.dimension !== pair.dimension)) continue;
    const supported = eligible.filter(item => {
      if (item.track !== follow.track) return false;
      if (item.id === pair.priorId) return first.verdict === 'secure';
      if (item.compact && item === follow && pair.dimension === first.dimension)
        return smartLearningRevisitProof(item, pair.dimension)?.verdict === 'secure';
      return smartLearningRevisitProof(item, target, first)?.verdict === 'secure';
    });
    if (supported.includes(follow) && new Set(supported.map(item => item.evidenceKey).filter(Boolean)).size >= 2) {
      matching = supported;
      break;
    }
  }
  const independent = new Set(matching.map(row => row.evidenceKey).filter(Boolean)).size;
  const met = independent >= 2;
  const changed = met !== (milestone.status === 'met');
  const evidenceIds = met ? matching.map(item => item.id) : [];
  if (!met && (!milestone.evidenceIds || !changed)) return;
  if (!changed && JSON.stringify(evidenceIds) === JSON.stringify(milestone.evidenceIds)) return;
  milestone.status = met ? 'met' : 'todo';
  milestone.metAt = met ? milestone.metAt || new Date().toISOString() : null;
  milestone.evidenceIds = evidenceIds;
  plan.updatedAt = new Date().toISOString();
  setSetting('smartLearningPlan', plan);
  if (changed) smartLearningRecordEvent(met ? 'milestone_met' : 'milestone_reopened', { milestoneId: milestone.id, evidenceCount: independent });
}

function smartLearningCorrectObservation(recordId, reason) {
  const labels = { guess: '猜对了', seen: '我见过这题', mistaken: '导师误判', restore: '' };
  if (!Object.hasOwn(labels, reason)) return;
  const profile = smartLearningCurrentProfile();
  const rows = getSetting('smartLearningEvidenceLog', []);
  const record = Array.isArray(rows) && rows.find(item => item?.id === recordId && item.goalKey === profile.goal);
  if (!record) return;
  if (record.excluded === labels[reason]) return;
  if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
  record.excluded = labels[reason];
  if (typeof smartLearningPropagateExclusion === 'function') smartLearningPropagateExclusion(rows, record);
  if (typeof smartLearningSetCorrection === 'function') smartLearningSetCorrection(record);
  smartLearningCorrectRevisit(record);
  setSetting('smartLearningEvidenceLog', rows);
  if (typeof smartLearningInvalidateSources === 'function') smartLearningInvalidateSources(record);
  smartLearningInvalidateMission(record);
  if (record.source === 'vocabulary') smartLearningRememberVocabulary(record);
  if (record.excluded) {
    const paths = smartLearningStoredList('smartLearningPaths');
    setSetting('smartLearningPaths', paths.filter(path => path.goal !== profile.goal || Date.parse(path.at) < Date.parse(record.at)));
    smartLearningSuggested = null;
  }
  const baseline = smartLearningBaselineFor(profile);
  if (baseline) {
    for (const dimension of baseline.dimensions) {
      for (const item of dimension.observations || []) {
        if (item.recordId === recordId) item.excluded = record.excluded;
        if (item.priorId === recordId) item.priorExcluded = !!record.excluded;
      }
      smartLearningRefreshDimension(dimension);
    }
    setSetting('smartLearningBaseline', baseline);
  }
  const plan = smartLearningGetPlan();
  const task = plan?.tasks.find(item => item.id === record.taskId);
  if (task && record.verdict === 'secure' && rows.findLast(item => item?.goalKey === profile.goal && item.taskId === task.id)?.id === record.id) {
    task.status = record.excluded || record.assisted || record.repeated || record.incomplete ? 'review' : 'done';
    task.finishedAt = task.status === 'done' ? record.at : null;
    setSetting('smartLearningPlan', plan);
  }
  smartLearningUpdateMilestoneEvidence(record, rows);
  for (const linked of rows) {
    if (linked?.goalKey === profile.goal && linked.comparison?.priorId === record.id) smartLearningUpdateMilestoneEvidence(linked, rows);
  }
  const active = smartLearningGetActiveActivity();
  if (active?.recordId === recordId) {
    active.excluded = record.excluded;
    active.nextTeachingStep = smartLearningTeachingDecision(record, profile);
    setSetting('smartLearningActiveActivity', active);
  }
  smartLearningRecordEvent('observation_corrected', { recordId, reason });
  renderSmartLearningBoard();
  toastMsg(record.excluded ? '已保留原记录，后续判断不再采用这次作答' : '已恢复这条表现记录');
}

registerAction('smart-learning-correct-observation', function () { smartLearningCorrectObservation(this.dataset.arg1, this.dataset.arg2); });

function smartLearningBankPick(profile, dimension, minutes, kind, reason, difficulty, extraExcluded = []) {
  if (!smartLearningIsLanguageProfile(profile) || typeof smartLearningBankActivity !== 'function') return null;
  const constraints = [profile.constraints, profile.interests].join(' ');
  if (dimension === '听力理解' && /不方便听|不能听|静音|无声|没带耳机|不听|不做听力|文字练习/.test(constraints)) return null;
  if (/不要.{0,4}(?:题库|真题)|不做.{0,4}(?:真题|题库)|只用.{0,4}(?:资料|材料)/.test(constraints)) return null;
  const previous = smartLearningLog(profile.goal).flatMap(row => [row.sourceId, row.evidenceKey]).filter(Boolean);
  const practiced = typeof smartLearningPracticeExposures === 'function' ? smartLearningPracticeExposures(profile) :
    typeof gamePracticeHistory === 'function' ? gamePracticeHistory().map(item => item.exerciseId).filter(Boolean) : [];
  const raw = smartLearningBankActivity(profile, {
    dimension, minutes, kind, reason, difficulty, selectedByTutor: true, excludeIds: [...previous, ...practiced, ...extraExcluded]
  });
  return raw && smartLearningNormalizeActivity(raw, { source: 'bank', profile, goalKey: profile.goal, status: kind === 'diagnosis' ? 'offered' : 'active' });
}

function smartLearningDiagnosticImpact(activity) {
  return activity.diagnosticImpact || '这次作答只反映当前任务的表现。导师会结合其他记录，判断还需要了解什么。';
}

// An offer is a choice, including when it came from an existing plan or a queue.

function smartLearningProgressSection(profile, track, baseline, host) {
  const review = smartLearningDiagnosticReview(profile, Date.now(), '', track);
  const dimensions = (baseline?.dimensions || []).filter(row => (row.track || smartLearningDefaultTrack(profile)) === track);
  const names = [...new Set([...review.expectedDimensions, ...dimensions.map(row => smartLearningCanonicalDimension(row.name, profile, track))])];
  const covered = names.filter(name => review.observedDimensions.includes(name)).length;
  const section = smartLearningLine('section', 'sl-baseline-section', '');
  section.dataset.track = track;
  const header = smartLearningLine('header', 'sl-track-header', '');
  header.append(smartLearningLine('h4', '', smartLearningTrackTitle(track)));
  if (names.length) header.append(smartLearningLine('span', '', covered + ' / ' + names.length + ' 项已观察'));
  section.append(header);
  const description = track === 'language'
    ? '同一份作答可以提供不同线索。仅计入有直接依据的独立表现，词义辨认和主动运用分开看。'
    : track === 'exam' ? '按题型查看作答表现。选择与划线等不同部分分别保留依据。'
      : '依据你实际完成的任务调整下一步。你可以在偏好中设定重点能力。';
  section.append(smartLearningLine('p', 'sl-muted', description));
  if (names.length) {
    const progress = document.createElement('progress'); progress.max = names.length; progress.value = covered;
    progress.setAttribute('aria-label', smartLearningTrackTitle(track) + '已观察项数，非掌握进度');
    section.append(progress);
  }
  for (const name of names) {
    const dimension = dimensions.find(item => smartLearningCanonicalDimension(item?.name, profile, track) === name);
    const rows = smartLearningValidObservations(dimension);
    const latest = rows.at(-1);
    const supporting = dimension?.observations?.findLast(row => !row.excluded && !row.priorExcluded &&
      (row.kind === 'indirect' || row.assisted || row.repeated));
    const supportLabel = supporting?.assisted || (supporting?.repeated ? '重复作答' : '间接线索');
    const vocab = name === '词汇量' && track === 'language';
    const report = vocab ? smartLearningVocabularyReport(profile) : null;
    const sampled = report?.bands?.reduce((sum, band) => sum + band.total, 0) || 0;
    const item = document.createElement('details'); item.className = 'sl-baseline-item';
    const heading = document.createElement('summary');
    const status = vocab ? (sampled ? report.label : '开始抽样')
      : review.conflictingDimensions.includes(name) ? '待复核' : review.staleDimensions.includes(name) ? '记录较早'
        : latest ? rows.length + ' 次独立观察' : supporting ? supportLabel : '未观察';
    heading.append(smartLearningLine('strong', '', name), smartLearningLine('span', '', status));
    item.classList.toggle('is-observed', vocab ? Number.isFinite(report?.estimate) : !!latest); item.append(heading);
    if (vocab) {
      const size = typeof SMART_LEARNING_LEXICON !== 'undefined' ? SMART_LEARNING_LEXICON.length * 4 :
        typeof SMART_LEARNING_VOCABULARY_DATA !== 'undefined' ? SMART_LEARNING_VOCABULARY_DATA.length * 4 : 0;
      item.append(smartLearningLine('p', '', report?.detail || (size ? '从 ' + size.toLocaleString('zh-CN') + ' 个英文词分层抽样，观察词义辨认。查词记录和生词本不计入估计。' : '词表暂不可用。')));
      if (sampled) {
        const list = smartLearningLine('div', 'sl-band-list', '');
        for (const band of report.bands) list.append(smartLearningLine('span', '', band.name + ' · ' + band.correct + '/' + band.total));
        item.append(list);
        if (report.previous) {
          const previous = smartLearningLine('details', 'sl-previous-sample', '');
          previous.append(smartLearningLine('summary', '', '查看旧词表结果 · ' + report.previous.total + ' 词'),
            smartLearningLine('strong', '', report.previous.label), smartLearningLine('p', '', report.previous.detail));
          item.append(previous);
        }
      }
    } else if (latest) {
      for (const row of rows.slice(-3).reverse()) {
        const date = Date.parse(row.at);
        const context = [Number.isFinite(date) ? new Date(date).toLocaleDateString() : '', row.sourceLabel || SMART_LEARNING_ACTIVITY_LABELS[row.method] || row.method].filter(Boolean);
        item.append(smartLearningLine('p', 'sl-observation-source', context.join(' · ')), smartLearningLine('p', '', row.observed));
      }
      if (latest.estimate && !review.conflictingDimensions.includes(name)) item.append(smartLearningLine('p', 'sl-baseline-estimate', '最近表现 · ' + latest.estimate));
    } else {
      item.append(smartLearningLine('p', '', '还缺少独立作答。随时可以测一测，也可以在平时练习中积累。'));
    }
    if (supporting && !vocab) item.append(smartLearningLine('p', 'sl-indirect',
      supportLabel + ' · ' + supporting.observed + ' 仅用于后续核对。'));
    const button = smartLearningButton(vocab ? sampled ? '继续抽样' : '测测词汇量' : latest ? '用新任务复核' : '测一测这项',
      'smart-learning-request-diagnostic', name, track);
    button.className = 'sl-task-start'; item.append(button);
    section.append(item);
  }
  host.append(section);
}

function smartLearningReviews(profile) {
  const tracks = smartLearningIsLanguageProfile(profile) ? ['language', 'exam', 'learning'] : ['skill', 'learning'];
  return Object.fromEntries(tracks.map(track => [track, smartLearningDiagnosticReview(profile, Date.now(), '', track)]));
}

function smartLearningPrepareOffer(activity, profile, review) {
  if (!activity || activity.type !== 'diagnosis' || review.deferred || !profile.goal) return null;
  const dimensions = smartLearningDiagnosticScope(activity, profile);
  if (!dimensions.length || !activity.diagnosticReason || !activity.prompt) return null;
  if (dimensions.some(name => !smartLearningCanObserve(name, activity, true))) return null;
  return {
    ...activity, goalKey: profile.goal, status: 'offered', diagnosticOffer: true,
    diagnosticDimensions: dimensions, diagnosticImpact: smartLearningDiagnosticImpact({ ...activity, diagnosticDimensions: dimensions })
  };
}

function smartLearningPresentOffer(activity, profile, review) {
  const offered = smartLearningPrepareOffer(activity, profile, review);
  if (!offered) return false;
  const existing = smartLearningGetActiveActivity();
  if (existing && existing.id !== offered.id && existing.status !== 'offered') smartLearningPauseActivity(true);
  smartLearningSetActiveActivity(offered);
  smartLearningRecordEvent('diagnostic_offered', { activityId: offered.id, dimensions: offered.diagnosticDimensions });
  smartLearningShowActivity();
  return true;
}
