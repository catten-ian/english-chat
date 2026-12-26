/* ============================================================
   App module: Smart Learning tools for planning and reading past work
   每次查阅限于当前学习目标的有效作品和本地原题。结果不自动记分。
   ============================================================ */
'use strict';

// Keep space for a lookup or one correction without truncating a user's
// current message, selected source, answer or the task under evaluation.
function smartLearningFitContext(context, rounds) {
  const compact = { ...context };
  // The route also caps the complete UTF-8 request, including tool results.
  // Reserve space for the envelope and avoid splitting a code point or a turn.
  const bytes = text => typeof TextEncoder === 'function' ? new TextEncoder().encode(text).byteLength :
    text.length + (text.match(/[^\x00-\x7f]/g) || []).length * 2;
  const room = 380 * 1024 - (rounds?.length ? bytes(JSON.stringify(rounds)) : 0);
  const size = () => {
    const text = JSON.stringify(compact);
    return text.length > 108000 || text.length * 3 <= room || bytes(text) <= room ? text.length : Infinity;
  };
  if (size() <= 108000) return compact;
  for (const key of ['recentEvents', 'earlierConversation', 'recallCards', 'recentWork', 'evidence', 'reviews', 'recentEvidence', 'outcomeEvidence', 'plan',
    'conversationHistory', 'capabilityBaseline', 'previousFeedback', 'previousDraft']) {
    if (compact[key] === undefined) continue;
    // A summary can advance only past a complete, contiguous segment.
    if (key !== 'earlierConversation' && Array.isArray(compact[key])) {
      compact[key] = compact[key].slice(-2);
      if (size() <= 108000) break;
    }
    delete compact[key];
    if (size() <= 108000) break;
  }
  if (size() > 108000 && compact.activeActivity?.fields) {
    compact.activeActivity = { ...compact.activeActivity, fields: compact.activeActivity.fields.map(({ id, label, kind }) => ({ id, label, kind })) };
  }
  if (size() > 108000) throw new Error('learning_context_too_large');
  return compact;
}

function smartLearningResourcesFit(activity, voice) {
  if (!activity) return true;
  if (activity.speech && !voice.speech || activity.audio && !voice.audio) return false;
  if (activity.audioUrl && smartLearningSessionConditions().textOnly) return false;
  if (activity.type === 'speaking' && !activity.speech) return false;
  if (activity.type === 'listening' && !activity.audioUrl && !activity.audio) return false;
  return true;
}

function smartLearningUsableActivity(raw, normalized, profile, minutes, noDiagnosis = false) {
  if (!normalized) return false;
  const voice = smartLearningVoiceAvailability(profile);
  const context = { availableMinutes: minutes, skipDiagnostic: noDiagnosis, availableTools: voice, reviews: {} };
  return !smartLearningCheckActivity(normalized, profile, context, false, raw);
}

function smartLearningLookupMenu(profile) {
  const describe = item => ({ id: item.id, title: item.title || item.activityTitle, at: item.at });
  const work = smartLearningWorks(profile.goal).slice(-8).map(describe);
  const attempt = smartLearningLog(profile.goal).filter(row => !row.excluded && row.example && row.id).slice(-8).map(describe);
  return { work, attempt };
}

function smartLearningReadAttempt(record) {
  if (!record || record.excluded) return null;
  const summary = { title: record.activityTitle, track: record.track, feedback: record.summary, assisted: record.assisted,
    observed: record.evidence, example: record.example };
  if (record.source === 'bank_set') return { ...summary, ...smartLearningOriginalAttempt(record) };
  if (record.source !== 'bank') return summary;
  const match = /^(sh-exam:(reading|cloze|listening):[^:]+):q([1-9]\d*)$/.exec(record.sourceId || '');
  if (!match) return summary;
  const row = smartLearningBankRows(match[2]).find(item => item?.id === match[1]);
  const question = row?.questions?.[Number(match[3]) - 1];
  if (!question || !smartLearningBankChoice(question) || question.options[question.answer].trim() !== record.example.correct) return summary;
  return { ...summary, source: record.sourceLabel, material: smartLearningCleanText(row.passage || question.transcript, 3000),
    prompt: question.q || question.question || record.example.question, options: question.options };
}

function smartLearningLookup(lookup, profile, context, options) {
  const menu = context.availableTools;
  const kind = lookup?.kind;
  const missing = { unavailable: true, message: '没有可用的记录。请用已有信息继续，不假设任何结果。' };
  if (kind === 'preview' && menu.bank.includes(lookup.dimension)) {
    const topic = typeof lookup.topic === 'string' ? smartLearningCleanText(lookup.topic, 120) : '';
    const target = { ...profile, interests: [topic, profile.interests].filter(Boolean).join('、'),
      requestedFocus: [topic, context.currentMessage].join(' ') };
    const activity = smartLearningRequestBank(target, lookup.dimension, context.availableMinutes, false, '',
      smartLearningCleanText(lookup.difficulty, 40), options.excludeIds || []);
    if (!activity) return missing;
    options.preview = activity;
    const { title, sourceLabel, prompt, material, estimatedMinutes, options: choices, answer } = activity;
    return { kind, title, sourceLabel, prompt, material, estimatedMinutes, choices, answerForTutorOnly: answer };
  }
  if (!['work', 'attempt'].includes(kind) || !menu.lookup[kind].some(item => item.id === lookup.id)) return missing;
  if (kind === 'attempt') {
    const record = smartLearningLog(profile.goal).find(item => item.id === lookup.id);
    const entry = smartLearningReadAttempt(record);
    return entry ? { kind, ...entry } : missing;
  }
  const activity = smartLearningWorks(profile.goal).find(row => row.id === lookup.id)?.activity;
  if (!activity) return missing;
  return { kind, title: activity.title, prompt: activity.prompt, material: activity.material,
    answer: smartLearningCleanText(activity.assessment?.transcript || activity.draft, 9000),
    feedback: smartLearningCleanText(activity.feedback?.summary, 1000),
    correction: smartLearningCleanText(activity.feedback?.correction, 800) };
}

function smartLearningApplyPlan(profile, generated) {
  if (smartLearningDiagnosticReview(profile).deferred) generated.tasks = generated.tasks.filter(item => !smartLearningIsDiagnosticTask(item));
  if (!generated.tasks.length) throw new Error('暂未提供当前可用的任务');
  const old = smartLearningGetPlan();
  const sameGoal = old && String(old.goal || '').trim() === profile.goal.trim();
  const active = smartLearningGetActiveActivity();
  const open = [active, ...smartLearningStoredList('smartLearningPausedActivities'), ...smartLearningStoredList('smartLearningActivityQueue')]
    .filter(item => item?.taskId && smartLearningActivityMatchesGoal(item, profile.goal) && !item.feedback);
  const referenced = new Set(open.map(item => item.taskId));
  const previous = sameGoal ? old.tasks : [];
  const history = previous.filter(task => ['done', 'skipped'].includes(smartLearningTaskState(task))).slice(-12);
  const pending = previous.filter(task => ['started', 'review'].includes(smartLearningTaskState(task)) ||
    smartLearningTaskState(task) === 'todo' && referenced.has(task.id));
  const oldMilestones = sameGoal && Array.isArray(old?.milestones) ? old.milestones : [];
  // Models frequently start every new plan at "m1". An unfinished task must
  // keep citing the original criterion when the new m1 means something else.
  const milestones = oldMilestones.filter(item => pending.some(task => task.milestoneId === item.id));
  const renamed = new Map();
  for (const item of generated.milestones) {
    const matching = oldMilestones.find(row => row.id === item.id && row.title === item.title && row.evidence === item.evidence);
    if (matching && milestones.includes(matching)) continue;
    let id = item.id;
    if (milestones.some(row => row.id === id)) {
      let index = 1;
      do { id = 'slm-new-' + index++; } while (milestones.some(row => row.id === id) || generated.milestones.some(row => row.id === id));
      renamed.set(item.id, id);
    }
    milestones.push(matching?.status === 'met' ? { ...matching, ...item, id, status: 'met' } : { ...item, id });
  }
  const tasks = [...history, ...pending];
  for (const task of generated.tasks) {
    if (!tasks.some(row => row.id === task.id))
      tasks.push(renamed.has(task.milestoneId) ? { ...task, milestoneId: renamed.get(task.milestoneId) } : task);
  }
  const plan = {
    version: 2,
    goal: profile.goal,
    summary: generated.summary,
    ...(generated.execution ? { execution: generated.execution } : {}),
    milestones,
    tasks,
    createdAt: old?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    activeTaskId: open.includes(active) && tasks.some(task => task.id === active.taskId) ? active.taskId : null
  };
  setSetting('smartLearningPlan', plan);
  return plan;
}

// Avoid spending a second model call for an ill-formed plan if some valid
// tasks are already available. Invalid audio/field contracts are never shown.
function smartLearningSafeTasks(plan, profile) {
  const deferred = smartLearningDiagnosticReview(profile).deferred;
  plan.tasks = plan.tasks.filter(task => task.activity && smartLearningUsableActivity(task.activity, task.activity, profile, task.minutes, deferred));
  if (!plan.tasks.length || plan.tasks.every(smartLearningIsDiagnosticTask)) throw new Error('no_ready_plan_tasks');
  return plan;
}

// A delayed transfer check refers to an observed response, not to an inferred
// level. It becomes available on the next visit after its due time. There is no
// background model call, notification or penalty for coming back later.
function smartLearningRevisitSpec(raw) {
  if (!raw || typeof raw.target !== 'string' || typeof raw.why !== 'string' ||
      !Number.isInteger(raw.afterDays) || raw.afterDays < 1 || raw.afterDays > 90) return null;
  const clean = typeof smartLearningObservationText === 'function' && smartLearningIsLanguageProfile(smartLearningCurrentProfile())
    ? smartLearningObservationText : smartLearningCleanText;
  const target = clean(raw.target, 110), why = clean(raw.why, 220);
  return target && why ? { target, why, afterDays: raw.afterDays } : null;
}

function smartLearningRevisits(goal = smartLearningCurrentProfile().goal) {
  if (!goal) return [];
  return smartLearningStoredList('smartLearningRevisits').filter(item =>
    item.goal === goal && item.id && item.target && Number.isFinite(item.dueAt));
}

function smartLearningPendingRevisits(goal, now = Date.now()) {
  const active = smartLearningGetActiveActivity();
  const inProgress = new Set([active, ...smartLearningStoredList('smartLearningPausedActivities')]
    .filter(activity => activity && activity.goalKey === goal && !activity.feedback).map(item => item.revisitId));
  const byTarget = new Map();
  for (const item of smartLearningRevisits(goal)) {
    if (item.excluded || item.dismissed || (item.resultId && !item.resultExcluded) || inProgress.has(item.id)) continue;
    const key = item.track + '|' + item.target;
    if (!byTarget.has(key)) byTarget.set(key, { ...item, due: now >= item.dueAt });
  }
  return [...byTarget.values()].sort((a, b) => a.dueAt - b.dueAt);
}

function smartLearningRevisitMenu(profile) {
  return smartLearningPendingRevisits(profile.goal).filter(row => row.due).slice(0, 8).map(item => ({
    id: item.id, target: item.target, why: item.why, track: item.track, priorTask: item.priorTask,
    ...(item.priorProof && !item.priorProof.standalone ? { dimension: item.priorProof.dimension } : {}),
    earlierObservation: item.observation, lastTriedAt: item.at
  }));
}

function smartLearningRecordRevisit(record, activity, request) {
  if (!record?.goalKey || record.goalKey !== smartLearningCurrentProfile().goal) return;
  const spec = smartLearningRevisitSpec(request);
  if (!spec && !activity.revisitId) return;
  const all = smartLearningStoredList('smartLearningRevisits');
  const old = all.find(item => item.goal === record.goalKey && item.id === activity.revisitId);
  let changed = false;
  // A prompt, an excluded attempt or the old passage can't verify transfer.
  if (old && record.transfer && record.comparison?.kind === 'transfer' && record.comparison.priorId === old.id &&
      record.comparison.target === old.target && !record.comparison.excluded &&
      !old.excluded && !old.dismissed && (!old.resultId || old.resultExcluded) && old.dueAt <= Date.now() &&
      !record.excluded && !record.assisted && old.track === record.track && old.priorKey !== record.evidenceKey &&
      ['secure', 'partial', 'needs_work'].includes(record.comparison.verdict)) {
    old.resultId = record.id;
    old.resultExcluded = false;
    old.result = record.comparison.verdict;
    changed = true;
  }
  const priorProof = spec && !record.cardId && smartLearningRevisitProof(record, spec.target);
  if (priorProof) {
    const duplicate = all.some(item => item.goal === record.goalKey && !item.excluded && !item.dismissed && !item.resultId &&
      item.track === record.track && (item.target === spec.target || item.priorKey === record.evidenceKey));
    if (!duplicate) {
      all.unshift({
        ...spec, priorProof, id: record.id, goal: record.goalKey, at: record.at, dueAt: Date.now() + spec.afterDays * 86400000,
        ...(record.milestoneId ? { milestoneId: record.milestoneId, milestoneTitle: record.milestoneTitle,
          milestoneEvidence: record.milestoneEvidence } : {}),
        ...(record.experiment ? { experiment: record.experiment } : {}),
        track: record.track, priorKey: record.evidenceKey, priorTask: smartLearningCleanText(record.activityTitle, 110),
        observation: smartLearningCleanText(record.evidence || record.summary, 240)
      });
      changed = true;
    }
  }
  if (changed) setSetting('smartLearningRevisits', all.slice(0, 96));
}

function smartLearningCorrectRevisit(record) {
  const all = smartLearningStoredList('smartLearningRevisits');
  let changed = false;
  for (const item of all) {
    if (item.goal !== record.goalKey) continue;
    if (item.id === record.id) { item.excluded = !!record.excluded; changed = true; }
    if (item.resultId === record.id) { item.resultExcluded = !!record.excluded; changed = true; }
  }
  if (changed) setSetting('smartLearningRevisits', all);
}

function smartLearningBindRevisit(activity, id, context, profile) {
  const source = smartLearningRevisits(profile.goal).find(item => item.id === id);
  if (!activity || !source || source.excluded || source.dismissed || source.dueAt > Date.now() ||
      source.resultId && !source.resultExcluded || !context.availableTools.revisit?.some(item => item.id === id))
    return '请选择到期的真实复练，设计一项新活动。';
  if (activity.track !== source.track || activity.type === 'diagnosis' || activity.source === 'vocabulary' ||
      smartLearningEvidenceKey(activity) === source.priorKey) return '请保持原来的观察类别，换一份材料独立应用，不重复原题或发起诊断。';
  const dimensions = smartLearningDiagnosticScope(activity, profile);
  if (source.priorProof && !source.priorProof.standalone && dimensions.length && !dimensions.includes(source.priorProof.dimension))
    return '请用新材料复核原来的具体能力「' + source.target + '」，并按对应分项给出观察。';
  activity.revisitId = source.id;
  activity.revisitTarget = source.target;
  if (source.experiment) activity.experiment = source.experiment;
  return '';
}

function smartLearningRenderRevisits(host, items) {
  for (const row of items.slice(0, 4)) {
    const item = smartLearningLine('article', 'sl-recall-item sl-revisit', '');
    const time = new Date(row.dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const note = smartLearningLine('span', '', (row.due ? '现在可以练' : time + ' 起') + ' · ' + smartLearningTrackTitle(row.track));
    item.append(smartLearningLine('strong', '', row.target), note);
    const detail = smartLearningLine('details', '', '');
    detail.append(smartLearningLine('summary', '', '为什么再练'), smartLearningLine('p', '', row.why),
      smartLearningButton('取消这次安排', 'smart-learning-dismiss-revisit', row.id));
    item.append(detail);
    if (row.due) {
      const start = smartLearningButton('换个情境练 ↗', 'smart-learning-start-revisit', row.id);
      start.className = 'sl-task-start';
      item.append(start);
    }
    host.append(item);
  }
}

registerAction('smart-learning-start-revisit', function () {
  if (smartLearningBusy || smartLearningTutorBusy) return;
  const profile = smartLearningCurrentProfile();
  const item = smartLearningRevisitMenu(profile).find(row => row.id === this.dataset.arg1);
  if (!item) { toastMsg('这项安排已更新，请查看学习计划。'); return; }
  if (!smartLearningRemainingMinutes()) { toastMsg('可以延长 5 分钟后再开始。'); return; }
  if (smartLearningGetActiveActivity()?.status === 'submitted') { smartLearningShowActivity(); return; }
  void smartLearningSendMessage('用不同材料重新练习「' + item.target + '」。', {
    revisitId: item.id, automatic: true, replace: true, practiceOnly: true,
    instruction: '学习者选择了到期的换境练习。结合指定的 revisitId，在相同 track 用新材料检验这个具体能力。不要提前教答案。'
  });
});

registerAction('smart-learning-dismiss-revisit', function () {
  const goal = smartLearningCurrentProfile().goal;
  const all = smartLearningStoredList('smartLearningRevisits');
  const row = all.find(item => item.id === this.dataset.arg1 && item.goal === goal);
  if (!row) return;
  if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
  row.dismissed = true;
  setSetting('smartLearningRevisits', all);
  smartLearningRenderRecall();
  toastMsg('已取消这次安排，原来的学习记录仍然保留。');
});
