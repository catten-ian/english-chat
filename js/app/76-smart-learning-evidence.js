/* ============================================================
   App module: Smart Learning evidence from submitted work and follow-ups.
   Separate the medium, marked answers, limited inferences and later checks.
   ============================================================ */
'use strict';

const SMART_LEARNING_GRADED = ['secure', 'partial', 'needs_work'];
const SMART_LEARNING_VERDICTS = { secure: '达标', partial: '部分达标', needs_work: '待练习', uncertain: '待确认', formative: '仅反馈' };
const SMART_LEARNING_PARTICIPATION_LABELS = {
  unknown: '自报不会', uncertain: '自报不确定', skipped: '跳过', declined: '不愿作答', inconvenient: '操作不便', omitted: '未答'
};

// One submission may support several searches. Never expand it into multiple
// attempts, or resurface a comparison if its earlier source was withdrawn.
function smartLearningObservationIndex(row) {
  if (!row || row.excluded || !Array.isArray(row.observations)) return [];
  const axes = new Map();
  for (const note of row.observations) {
    if (!note || note.excluded || note.priorExcluded || note.priorId && row.comparison?.excluded ||
        !['exam', 'language', 'skill', 'learning'].includes(note.track)) continue;
    const dimension = smartLearningCleanText(note.dimension, 80);
    if (!dimension) continue;
    const key = note.track + ':' + dimension;
    const kind = note.kind === 'direct' ? 'direct' : 'indirect';
    if (axes.has(key) && (kind !== 'direct' || axes.get(key).kind === 'direct')) continue;
    axes.set(key, { track: note.track, dimension, kind, verdict: note.verdict,
      ...(note.observed ? { observed: smartLearningCleanText(note.observed, 210) } : {}),
      ...(Array.isArray(note.fieldIds) ? { fieldIds: note.fieldIds.slice(0, 24) } : {}) });
  }
  return [...axes.values()];
}

// Keep a precise observation even when an adjacent sentence extrapolates it
// to a CEFR level or whole-paper score. Item counts and rubric marks are local.
function smartLearningObservationText(value, limit) {
  const text = smartLearningCleanText(value, limit);
  const overclaim = /(?:\bcefr(?:-j)?\s*[:：]?\s*[a-c][12]|(?:^|[^a-z0-9])[a-c][12](?:[+-])?(?![a-z0-9])|总分(?:预测|估计|估算)?|估分|等级认证|综合等级|(?:高考|整卷|全卷|预估|预测|预计|估计).{0,8}\d{2,3}(?:\.\d+)?\s*分|\d+(?:\.\d+)?\s*[\/／]\s*(?:140|150)(?!\d)|(?:overall|predicted|estimated)\s+(?:level|score))/i;
  return text.split(/(?<=[。！？!?；;\n])|(?<=\.)\s+/).filter(part => !overclaim.test(part.normalize('NFKC'))).join('').trim();
}

function smartLearningResponseOmission(value, reference) {
  if (typeof value !== 'string') return '';
  const clean = text => text.normalize('NFKC').trim().toLowerCase().replace(/[。.!！?？…\s]+$/g, '');
  const text = clean(value);
  if (!text) return 'omitted';
  if (typeof reference === 'string' && text === clean(reference)) return '';
  if (/^(?:我)?(?:不知道|不会(?:做|写|答)?|不懂|没想好|没思路|不认识|不知道怎么(?:做|写|答))$|^(?:i (?:do not|don['’]?t) know|idk|no idea)$/i.test(text)) return 'unknown';
  if (/^(?:我)?(?:暂时|先)?(?:不想|不愿意?|拒绝|不方便|不)(?:写|答|回答|作答|打字|解释|做)(?:了|这道题|这题)?$|^(?:跳过|略过|不答了|未作答|skip|no comment|i (?:decline|prefer not to answer))$/i.test(text)) return 'declined';
  return '';
}

// One item per actual response slot, even for skipped slots. Only local keys
// produce a binary correctness flag. A rubric judgment remains a verdict.
function smartLearningEvidenceItems(activity, result, answer = activity.draft ?? activity.attempts?.at(-1)?.answer) {
  const fields = Array.isArray(activity.fields) ? activity.fields : [];
  const original = activity.source === 'bank_set';
  const single = activity.source === 'bank';
  const vocabulary = activity.source === 'vocabulary';
  const participation = fields.length && !original && !vocabulary && typeof smartLearningParticipation === 'function'
    ? smartLearningParticipation(activity) : null;
  const answeredIds = new Set(participation?.answered?.map(field => field.id));
  const items = fields.length ? fields : [{ id: 'response', kind: single ? 'single' : activity.speech ? 'speech' :
    activity.widget ? 'widget' : 'text' }];
  return items.map((field, index) => {
    const { id, kind } = field;
    const number = original ? activity.questionNumbers?.[index] : single ? Number(activity.sourceId?.split(':q').pop()) : null;
    const marked = original && result.reviews?.find(item => item.number === number);
    const word = vocabulary && result.vocabularyResults?.[index];
    const note = result.fieldFeedback?.find(item => item.id === id);
    let explicit = original ? result.omitted?.find(item => item.number === number)?.reason || smartLearningParticipationMark(activity, field) :
      single || vocabulary ? '' : participation?.statuses?.[id] || activity.participation?.[id];
    if (!original && !vocabulary && ['text', 'long'].includes(kind) && (!explicit || explicit === 'answered' || explicit === 'uncertain')) {
      const response = fields.length ? activity.responses?.[id] : answer;
      explicit = (!fields.length && result.responseOmission) || smartLearningResponseOmission(response, activity.answer) || explicit;
    }
    if (kind === 'widget' && !explicit && smartLearningWidgetHasWriting(activity, false)) {
      // Only omit the whole widget when there is no other submitted part.
      const values = activity.widgetState?.manual != null ? [activity.widgetState.manual] :
        Object.values(smartLearningWidgetInputs(activity) || {});
      if (values.length === 1) explicit = smartLearningResponseOmission(values[0], activity.answer);
    }
    let answered = !fields.length || !!word || !!marked || answeredIds.has(id);
    if (!answered && !original && !participation && typeof smartLearningFieldValue === 'function')
      answered = !!smartLearningFieldAnswer(field, smartLearningFieldValue(field, activity.responses?.[id]));
    if (['skipped', 'inconvenient', 'declined', 'unknown', 'omitted'].includes(explicit)) answered = false;
    const status = word?.unknown ? 'unknown' : explicit || (answered ? 'answered' : 'omitted');
    const correct = word ? word.correct : marked ? marked.ok : single && SMART_LEARNING_GRADED.includes(result.verdict)
      ? result.verdict === 'secure' : undefined;
    const verdict = !answered ? null : typeof correct === 'boolean' ? correct ? 'secure' : 'needs_work'
      : note?.verdict || (items.length === 1 ? result.verdict : null);
    const data = activity.fieldBehavior?.[id];
    const skill = smartLearningCleanText(field.skill || (activity.diagnosticDimensions?.length === 1 && activity.diagnosticDimensions[0]) || '', 80);
    const difficulty = smartLearningCleanText(field.difficulty || activity.difficulty, 40);
    return {
      id, kind, status, answered, optional: !!field.optional, verdict,
      ...(Number.isInteger(number) && number > 0 ? { questionNumber: number } : {}),
      ...(typeof correct === 'boolean' && answered ? { correct } : {}),
      ...(skill ? { skill } : {}), ...(difficulty ? { difficulty } : {}),
      ...(Number.isSafeInteger(data?.changes) && data.changes >= 0 ? { changes: data.changes } : {}),
      ...(Number.isSafeInteger(data?.timeSpentMs) && data.timeSpentMs >= 0 ? { timeSpentMs: data.timeSpentMs } : {})
    };
  });
}

function smartLearningFieldVerdict(items) {
  const graded = items.filter(item => SMART_LEARNING_GRADED.includes(item.verdict));
  if (!graded.length || graded.length < items.length) return 'uncertain';
  return graded.every(item => item.verdict === 'secure') ? 'secure' :
    graded.every(item => item.verdict === 'needs_work') ? 'needs_work' : 'partial';
}

function smartLearningIndependentWriting(activity, items, answer, minimum = 1) {
  const accepts = text => {
    if (typeof text !== 'string' || smartLearningResponseOmission(text, activity.answer)) return false;
    const count = (text.match(/[a-z]+(?:['’-][a-z]+)*/gi) || []).length;
    return count >= minimum || (count > 0 && typeof activity.answer === 'string' &&
      text.trim().toLowerCase() === activity.answer.trim().toLowerCase());
  };
  if (activity.widget) return smartLearningWidgetHasWriting(activity, false, accepts);
  if (activity.speech || activity.source === 'bank') return false;
  return items.some(item => {
    if (!item.answered || !['text', 'long'].includes(item.kind)) return false;
    const text = activity.fields?.length ? activity.responses?.[item.id] : answer;
    return accepts(text);
  });
}

// Scope an observation to its evidence. A wrong extension cannot erase a
// correct choice. Conversely a blank extension provides no writing sample.
function smartLearningGroundObservation(claim, linked, samples, activity, result, local, answer) {
  const { track, dimension } = claim;
  const items = linked.length ? linked : samples.filter(item => item.answered);
  if (!items.length) return false;
  if (activity.source === 'vocabulary' && dimension !== '词汇量') return false;
  if (linked.length && !local) {
    const measured = smartLearningFieldVerdict(linked);
    if (!SMART_LEARNING_GRADED.includes(measured)) claim.kind = 'indirect';
    else if (SMART_LEARNING_GRADED.includes(claim.verdict)) claim.verdict = measured;
  }
  if (activity.fields?.length && !linked.length && items.length < samples.length &&
      !['bank_set', 'vocabulary'].includes(activity.source)) {
    // Do not apply the verdict for an answered choice to an unrelated blank.
    // A lone graded part is attributable only if its task identifies the skill.
    const item = items[0];
    const reading = track === 'exam' && dimension === '阅读理解' && ['single', 'multi'].includes(item.kind) &&
      /阅读|原文|reading|passage/i.test([activity.type, activity.prompt, activity.title].join(' '));
    if (items.length !== 1 || (!reading && smartLearningDimensionKey(item.skill) !== smartLearningDimensionKey(dimension)) ||
        !SMART_LEARNING_GRADED.includes(item.verdict) || item.verdict !== claim.verdict) return false;
    claim.fieldIds = [item.id];
  }
  const speaking = activity.speech && !['sentence', 'paragraph'].includes(activity.speech.kind) &&
    activity.assessment?.valid === true && activity.assessment.mode === 'dual';
  const productive = /书面表达|写作|作文|翻译|中译英|主动用词|词汇运用|表达流畅|writtenproduction|active vocabulary|writing|translation/i.test(dimension);
  const sentence = /书面表达|写作|作文|表达流畅|writtenproduction|writing|语言准确性|互动与协作|中介与转述/i.test(dimension);
  if (track !== 'skill' && (productive || track === 'language' && sentence) &&
      !(speaking && (!productive || /词汇|vocabulary/i.test(dimension))) &&
      !smartLearningIndependentWriting(activity, items, answer, sentence ? 2 : 1)) return false;
  if (track !== 'language' || local) return true;
  if (activity.source === 'vocabulary') return true;
  const task = [activity.type, activity.title, activity.prompt, ...items.map(item => item.skill),
    ...(activity.fields || []).filter(field => items.some(item => item.id === field.id)).map(field => field.label)].join(' ');
  const sourceText = activity.material || items.some(item => activity.fields?.find(field => field.id === item.id)?.passage);
  if (dimension === '阅读理解' && !sourceText && !/阅读|原文|文本(?:理解|推理)|reading|passage/i.test(task)) return false;
  if (dimension === '互动与协作' && activity.speech?.kind !== 'scenario' &&
      !/对话|互动|协作|协商|回复|回应|答复|澄清|沟通|讨论|邮件|dialogue|negotiate|reply|respond|discuss|clarify/i.test(task)) return false;
  if (dimension === '中介与转述' && !sourceText && !activity.audioHeard &&
      !/中介|转述|翻译|复述|概括|译为|译成|mediation|translate|retell|summari[sz]e/i.test(task)) return false;
  const closed = activity.source === 'bank' || activity.widget && !smartLearningIndependentWriting(activity, items, answer) ||
    activity.fields?.length && items.every(item => !['text', 'long'].includes(item.kind));
  if (closed && !items.some(item => item.kind === 'highlight' && SMART_LEARNING_GRADED.includes(item.verdict))) claim.kind = 'indirect';
  if (closed && /语言准确性|互动与协作|中介与转述/.test(dimension)) return false;
  if (/听力理解|听懂|听力推理/.test(dimension) &&
      items.every(item => item.kind === 'dictation' || item.kind === 'markWords')) claim.kind = 'indirect';
  return true;
}

function smartLearningExtraSignals(activity, result, items) {
  if (activity.source === 'vocabulary') return [];
  const signals = [];
  const answered = items.filter(item => item.answered && SMART_LEARNING_GRADED.includes(item.verdict));
  const add = (track, dimension, kind, group, observed) => {
    if (!group.length) return;
    signals.push({ track, dimension, kind, observed, verdict: smartLearningFieldVerdict(group), fieldIds: group.map(item => item.id) });
  };
  // A marked span demonstrates locating information only in that passage.
  // Never copy the text or attach a reading-level estimate to the observation.
  const highlights = answered.filter(item => item.kind === 'highlight' &&
    /[a-z]{2}/i.test(activity.fields.find(field => field.id === item.id)?.passage || activity.material || ''));
  const choices = answered.filter(item => ['single', 'multi'].includes(item.kind));
  if (highlights.length) {
    const count = highlights.filter(item => item.verdict === 'secure').length;
    add('language', '信息定位', 'direct', highlights, '在本篇划选依据，' + count + ' / ' + highlights.length + ' 处符合要求。');
    if (choices.length) {
      const right = choices.filter(item => item.verdict === 'secure').length;
      add('exam', '阅读理解', 'direct', choices, '阅读选择 ' + right + ' / ' + choices.length + ' 道符合要求。');
      add('language', '阅读理解', 'indirect', [...choices, ...highlights], '同一篇材料上的选择与定位，需在新材料中核实理解。');
    }
  }
  const source = activity.passageType || activity.sourceId?.match(/^sh-exam:([^:]+)/)?.[1];
  if (['bank', 'bank_set'].includes(activity.source) && ['reading', 'listening', 'six-four'].includes(source)) {
    const name = source === 'listening' ? '听力理解' : '阅读理解';
    add('language', name, 'indirect', choices, '根据本材料的选项作答。题型熟悉度或猜测也可能影响表现。');
  }
  const sounds = answered.filter(item => item.kind === 'dictation' || item.kind === 'markWords' &&
    activity.fields.find(field => field.id === item.id)?.compareAudio);
  if (sounds.length && activity.audioHeard && !activity.transcriptRevealed)
    add('language', '听音辨词', 'direct', sounds, '核对了听到的词与书面作答，' + SMART_LEARNING_VERDICTS[smartLearningFieldVerdict(sounds)] + '。');
  return signals;
}

// One material is a single independent exposure, including when a long bank
// text is imported into a new activity or a different subset is requested.
function smartLearningExposureKeys(activity) {
  const ids = [smartLearningEvidenceKey(activity)];
  const text = activity.material || activity.audio?.text || activity.fields?.find(field => field.passage)?.passage;
  if (text && text.trim().length >= 40) ids.push('body:' + smartLearningEvidenceDigest(text));
  return ids.map(value => smartLearningEvidenceDigest(value));
}

function smartLearningSeenMaterial(activity, profile = smartLearningCurrentProfile()) {
  const baseline = smartLearningBaselineFor(profile);
  const keys = smartLearningExposureKeys(activity);
  if (keys.some(key => baseline?.exposures?.includes(key))) return true;
  const key = smartLearningEvidenceKey(activity);
  return smartLearningLog(profile.goal).some(row => row.activityId === activity.id || row.evidenceKey === key) ||
    !!baseline?.dimensions?.some(d => d.observations?.some(row => row.evidenceKey === key));
}

// A revisit target is often narrower than its dimension (e.g. finding
// supporting evidence vs. summarising a passage). Look for the target in
// the scored part, never in instructions, plans or the revisit label alone.
function smartLearningRevisitAnchors(target, text, dimension) {
  const key = smartLearningDimensionKey(target);
  const axis = smartLearningDimensionKey(dimension);
  if (key && key === axis) return [axis];
  const detail = axis ? key.replace(axis, '') : key;
  const note = smartLearningDimensionKey(text);
  if (!detail || !note) return [];
  const words = String(target).toLowerCase().match(/[a-z]{4,}/g) || [];
  const pairs = Array.from(detail.matchAll(/(?=([\u3400-\u9fff]{2}))/g), match => match[1]);
  const terms = [...new Set([...words, ...pairs])].filter(term =>
    !/^(?:练习|学习|应用|使用|正确|完成|材料|作答|能力|表达|语言|阅读|理解|写作|新的|场景|方法|问题|task|using|answer|write|read|text|practice|correct|correctly|from|with|your|this|that|about|passage)$/.test(term));
  return terms.length ? terms.filter(term => note.includes(term)).slice(0, 12) : note.includes(detail) ? [detail] : [];
}

function smartLearningRevisitProof(record, target, expected = null) {
  if (!record || !target || record.excluded || record.assisted || record.repeated || record.incomplete ||
      !SMART_LEARNING_GRADED.includes(record.verdict)) return null;
  const notes = record.observations || [];
  for (const note of notes) {
    if (note.track !== record.track || note.kind !== 'direct' || !note.dimension || note.priorExcluded ||
        !SMART_LEARNING_GRADED.includes(note.verdict) || expected && expected.dimension !== note.dimension) continue;
    const linked = (note.fieldIds || []).map(id => record.items?.find(item => item.id === id));
    if (linked.some(item => !item?.answered || !SMART_LEARNING_GRADED.includes(item.verdict))) continue;
    const anchors = smartLearningRevisitAnchors(target, [note.observed, ...linked.map(item => item.skill)].join(' '), note.dimension);
    // "定位时间" and "解释依据" each share a word with "定位依据",
    // but do not establish that the same subskill was tested twice.
    if (anchors.length && (!expected?.anchors?.length || anchors.some(term => expected.anchors.includes(term))))
      return { dimension: note.dimension, verdict: note.verdict, anchors };
  }
  // Older open-response evaluations could supply only a single graded
  // response and a targeted comment. A bound follow-up must itself address
  // that target. Do not use this fallback on an indirect or multi-part task.
  const item = record.items?.[0];
  if (notes.length || record.items?.length !== 1 || item?.id !== 'response' || item.kind !== 'text' || !item.answered ||
      !SMART_LEARNING_GRADED.includes(item.verdict) || !record.summary) return null;
  if (expected && (!expected.standalone || !smartLearningRevisitAnchors(target, record.summary, '').length)) return null;
  return { dimension: target, verdict: item.verdict, standalone: true };
}

function smartLearningAttemptComparison(record, activity, previous, source) {
  if (record.incomplete || !SMART_LEARNING_GRADED.includes(record.verdict)) return null;
  const prior = source || previous;
  if (!prior || prior.excluded || !prior.id) return null;
  const elapsed = Date.parse(record.at) - Date.parse(prior.at);
  const days = Number.isFinite(elapsed) && elapsed >= 0 ? Math.floor(elapsed / 86400000) : null;
  let kind;
  if (source) {
    if (record.attemptKind !== 'independent' || source.dismissed || source.track !== record.track ||
        source.resultId && !source.resultExcluded || !(source.dueAt <= Date.now()) ||
        !source.priorKey || source.priorKey === record.evidenceKey || previous?.excluded || previous?.assisted || previous?.repeated ||
        previous?.incomplete || previous && previous.evidenceKey !== source.priorKey) return null;
    const first = source.priorProof || smartLearningRevisitProof(previous, source.target);
    if (!first?.dimension || !SMART_LEARNING_GRADED.includes(first.verdict) ||
        (activity.revisitTarget || first.standalone) && activity.revisitTarget !== source.target) return null;
    const next = smartLearningRevisitProof(record, source.target, first);
    if (!next) return null;
    return { kind: 'transfer', priorId: prior.id, days, target: source.target, dimension: next.dimension,
      priorVerdict: first.verdict, verdict: next.verdict, ...(next.standalone ? { standalone: true } : {}) };
  } else if (activity.revisionOf === prior.id) kind = 'revision';
  else if (prior.taskSignature === record.taskSignature || activity.cardId && prior.cardId === activity.cardId) {
    // Delayed retention compares the same target after at least one day.
    // The second observation is never a new independent language sample.
    kind = days >= 1 && !prior.assisted && !prior.incomplete && prior.verdict === 'secure' && !record.assisted ? 'retention' : 'retry';
  }
  if (!kind || !SMART_LEARNING_GRADED.includes(prior.verdict)) return null;
  return { kind, priorId: prior.id, days, priorVerdict: prior.verdict, verdict: record.verdict };
}

function smartLearningMeasureAttempt(record, activity, filtered, profile) {
  const history = smartLearningLog(profile.goal);
  // The filter checked the submitted free response, which may differ from
  // an earlier draft. Only carry its omission status into the measurement.
  const items = smartLearningEvidenceItems(activity, filtered, null);
  const states = {};
  let changes = null;
  const practiceKey = activity.evidenceGroup || activity.passageId;
  if (practiceKey && smartLearningPracticeExposures(profile).has(practiceKey)) record.priorPractice = true;
  const hasPrior = record.priorPractice || smartLearningSeenMaterial(activity, profile);
  const previous = history.findLast(row => row.evidenceKey === record.evidenceKey);
  const repeated = hasPrior || activity.selfReport === 'seen' || record.assisted === '同题重试' || !!activity.revisionOf;
  if (['同题重试', '以前见过'].includes(record.assisted)) record.assisted = '';
  const answered = items.filter(item => item.answered).length;
  const observations = filtered.abilityEvidence.map(({ track, kind, dimension, fieldIds, verdict, observed }) =>
    ({ track, kind, dimension, fieldIds, verdict, observed: smartLearningCleanText(observed, 210) }));
  const observed = !!answered && (SMART_LEARNING_GRADED.includes(record.verdict) ||
    observations.some(row => SMART_LEARNING_GRADED.includes(row.verdict)) ||
    items.some(item => SMART_LEARNING_GRADED.includes(item.verdict)));
  const incomplete = items.some(item => !item.answered && !item.optional);
  const attemptKind = !observed ? 'unobserved' : record.assisted ? 'assisted' : repeated ? 'repeat' : 'independent';
  const taskSignature = smartLearningEvidenceDigest(JSON.stringify([record.evidenceKey, activity.prompt,
    activity.questionNumbers, activity.fields?.map(field => [field.kind, field.label])]));
  for (const item of items) {
    states[item.status] = (states[item.status] || 0) + 1;
    if (item.changes != null) changes = (changes || 0) + item.changes;
    const match = observations.find(row => row.fieldIds.includes(item.id));
    if (match && !item.skill) item.skill = match.dimension;
    if (item.questionNumber != null) {
      item.repeated = history.some(row => row.evidenceKey === record.evidenceKey &&
        row.items?.some(old => old.questionNumber === item.questionNumber && old.answered));
    } else if (previous?.taskSignature === taskSignature) item.repeated = !!previous.items?.some(old => old.id === item.id && old.answered);
  }
  const behavior = { answered, omitted: items.length - answered, states,
    hints: Math.max(0, Number(activity.hintsShown) || 0), priorAttempts: history.filter(row => row.evidenceKey === record.evidenceKey).length,
    ...(activity.tutorHelp ? { tutorHelp: true } : {}), ...(changes === null ? {} : { changes }) };
  const questionType = activity.passageType || activity.sourceId?.match(/^sh-exam:([^:]+)/)?.[1] ||
    (activity.source === 'vocabulary' ? 'vocabulary' : activity.speech?.kind || (activity.fields?.length === 1 ? items[0].kind : activity.type));
  Object.assign(record, { items, behavior, attemptKind, observations, repeated, incomplete, questionType, taskSignature });
  if (activity.difficulty) record.difficulty = smartLearningCleanText(activity.difficulty, 40);
  const source = activity.revisitId && smartLearningRevisits(profile.goal).find(row => row.id === activity.revisitId);
  if (activity.revisitId && (!source || filtered.evidenceRejected)) return;
  const priorId = activity.revisionOf || activity.revisitId;
  const prior = priorId ? history.find(row => row.id === priorId) : previous;
  const comparison = smartLearningAttemptComparison(record, activity, prior, source);
  if (!comparison) return;
  record.comparison = comparison;
  record.transfer = comparison.kind === 'transfer';
  const milestone = prior || source;
  if (record.transfer && !record.milestoneId && milestone?.milestoneId) {
    const current = smartLearningGetPlan()?.milestones?.find(item => item.id === milestone.milestoneId &&
      item.title === milestone.milestoneTitle && item.evidence === milestone.milestoneEvidence);
    if (current) Object.assign(record, { milestoneId: current.id, milestoneTitle: current.title, milestoneEvidence: current.evidence });
  }
  const names = { transfer: '换情境应用', retention: '延迟保持', retry: '同题重试', revision: '根据反馈修改' };
  const elapsed = comparison.days == null ? '' : comparison.days ? '间隔 ' + comparison.days + ' 天，' : '不足一天，';
  const earlier = SMART_LEARNING_VERDICTS[comparison.priorVerdict] || '结果未知';
  const now = SMART_LEARNING_VERDICTS[comparison.verdict];
  observations.push({ track: 'learning', dimension: names[comparison.kind], fieldIds: [], verdict: comparison.verdict,
    kind: record.transfer || comparison.kind === 'retention' ? 'direct' : 'indirect', priorId: comparison.priorId,
    observed: (comparison.target ? comparison.target + ' · ' : '') + elapsed + '上次' + earlier + '，本次' + now + '。' });
}

function smartLearningPropagateExclusion(rows, changed) {
  for (const row of rows) {
    if (row?.goalKey !== changed.goalKey || row.comparison?.priorId !== changed.id) continue;
    row.comparison.excluded = !!changed.excluded;
    row.transfer = !changed.excluded && row.comparison.kind === 'transfer';
    for (const observation of row.observations || [])
      if (observation.priorId === changed.id) observation.priorExcluded = !!changed.excluded;
  }
}

// Retain recent submissions in detail and compact older entries for bounded
// comparison. No passages, answers, audio or generated programs in the archive.
function smartLearningEvidenceWindow(rows) {
  const recent = rows.slice(-80);
  const compact = rows.slice(-240, -80).map(row => {
    if (row.compact) return row;
    const { example, speech, evidence, nextStep, vocabularyResults, ...base } = row;
    return { ...base, compact: true,
      summary: smartLearningCleanText(row.summary, 100),
      observations: row.observations?.map(({ observed, ...item }) => item) };
  });
  return compact.concat(recent);
}

// A legacy "transfer" flag on a project/checkpoint described intent only.
// Upgrade it only if the archived revisit identifies a real second attempt.
function smartLearningCompatibleLog(rows, goal) {
  const seen = new Set();
  let rechecks;
  return rows.map(row => {
    const repeated = !!row.evidenceKey && seen.has(row.evidenceKey);
    if (row.evidenceKey) seen.add(row.evidenceKey);
    if (row.attemptKind) return row;
    const kind = !SMART_LEARNING_GRADED.includes(row.verdict) ? 'unobserved' :
      row.assisted ? 'assisted' : repeated ? 'repeat' : 'independent';
    if (row.transfer && !row.comparison?.priorId) {
      rechecks ||= smartLearningRevisits(goal);
      const source = rechecks.find(item => item.resultId === row.id && !item.excluded && !item.resultExcluded &&
        item.priorKey && item.priorKey !== row.evidenceKey && item.track === row.track && item.dueAt <= Date.parse(row.at));
      const first = source && (source.priorProof || smartLearningRevisitProof(rows.find(item => item.id === source.id), source.target));
      const transfer = !!first && kind === 'independent' && !!smartLearningRevisitProof(row, source.target, first);
      return { ...row, attemptKind: kind, repeated, transfer, unverifiedTransfer: !transfer };
    }
    return { ...row, repeated, attemptKind: kind };
  });
}

function smartLearningObservationSummary(profile = smartLearningCurrentProfile()) {
  const records = smartLearningLog(profile.goal).filter(row => !row.excluded);
  const independent = new Set();
  const behavior = { reported: 0, prompted: 0, states: {}, changes: 0, trackedEdits: 0 };
  const attempts = { independent: 0, assisted: 0, repeat: 0, unobserved: 0 };
  const comparisons = [];
  for (const row of records) {
    if (Object.hasOwn(attempts, row.attemptKind)) attempts[row.attemptKind]++;
    if (row.attemptKind === 'independent') independent.add(row.evidenceKey || row.activityId || row.id);
    if (row.comparison && !row.comparison.excluded) comparisons.push({ id: row.id, ...row.comparison });
    const details = row.behavior;
    if (!details) continue;
    behavior.reported++;
    if (details.hints || details.tutorHelp) behavior.prompted++;
    if (Number.isInteger(details.changes)) {
      behavior.trackedEdits++;
      behavior.changes += details.changes;
    }
    for (const [state, n] of Object.entries(details.states || {})) {
      if ((state === 'answered' || Object.hasOwn(SMART_LEARNING_PARTICIPATION_LABELS, state)) &&
          Number.isInteger(n) && n >= 0) behavior.states[state] = (behavior.states[state] || 0) + n;
    }
  }
  return { total: records.length, independentMaterials: independent.size, attempts, behavior, comparisons: comparisons.slice(-4) };
}

function smartLearningRenderLearningEvidence(profile, host) {
  const baseline = smartLearningBaselineFor(profile);
  const { total, independentMaterials, behavior } = smartLearningObservationSummary(profile);
  const dimensions = (baseline?.dimensions || []).filter(d => d.track === 'learning' &&
    d.observations?.some(item => !item.excluded && !item.priorExcluded));
  const section = smartLearningLine('section', 'sl-baseline-section sl-learning-change', '');
  section.dataset.track = 'learning';
  section.append(smartLearningLine('h4', '', '学习能力'));
  if (!dimensions.length) section.append(smartLearningLine('p', 'sl-muted', '有前后两次可比较的作答时，这里会显示修改、延迟回想和换情境应用的表现。'));
  for (const dimension of dimensions) {
    const details = smartLearningLine('details', 'sl-baseline-item', '');
    const latest = dimension.observations.filter(row => !row.excluded && !row.priorExcluded).slice(-3).reverse();
    const count = smartLearningValidObservations(dimension).length;
    const header = smartLearningLine('summary', '', '');
    header.append(smartLearningLine('strong', '', dimension.name), smartLearningLine('span', '', count ? count + ' 组对照' : '练习过程'));
    details.classList.toggle('is-observed', count > 0);
    details.append(header);
    for (const row of latest) {
      const when = Date.parse(row.at);
      const label = [Number.isFinite(when) ? new Date(when).toLocaleDateString() : '', row.sourceLabel, row.assisted].filter(Boolean);
      details.append(smartLearningLine('p', 'sl-observation-source', label.join(' · ')), smartLearningLine('p', '', row.observed));
    }
    section.append(details);
  }
  host.append(section);
  if (!total) return;
  const panel = smartLearningLine('details', 'sl-behavior', '');
  const summary = smartLearningLine('summary', '', '学习行为');
  summary.append(smartLearningLine('span', '', '近 ' + total + ' 次记录'));
  panel.append(summary, smartLearningLine('p', '', '独立作答覆盖 ' + independentMaterials + ' 份不同材料。同一份材料支持多个观察时只算一次。'));
  if (behavior.reported) {
    const cells = smartLearningLine('dl', '', '');
    const add = (label, n) => {
      const pair = smartLearningLine('div', '', '');
      pair.append(smartLearningLine('dt', '', label), smartLearningLine('dd', '', String(n)));
      cells.append(pair);
    };
    add('使用提示的活动', behavior.prompted + ' / ' + behavior.reported);
    if (behavior.trackedEdits) add('改答次数', behavior.changes);
    for (const [key, label] of Object.entries(SMART_LEARNING_PARTICIPATION_LABELS)) {
      if (behavior.states[key]) add(label + '的项数', behavior.states[key]);
    }
    panel.append(cells, smartLearningLine('p', '', '仅统计有记录的操作。跳过和操作不便均保留原意，不扣分。'));
  }
  host.append(panel);
}
