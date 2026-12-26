/* ============================================================
   App module: Smart Learning tutor and adaptive learning workspace
   智能学习：按目标、证据与当下时间持续安排、完成并复盘学习活动。
   ============================================================ */
'use strict';

const SMART_LEARNING_TYPE_LABELS = Object.freeze({
  diagnosis: '水平诊断', explain: '理解讲解', recall: '主动回想', practice: '针对练习',
  application: '实际应用', transfer: '迁移应用', project: '项目推进', reflection: '复盘反思',
  reading: '精读', listening: '听力', speaking: '口语', translation: '翻译',
  writing: '作文', vocabulary: '词汇复习', conversation: '对话'
});
const SMART_LEARNING_ACTIVITY_LABELS = Object.freeze({
  practice: '练习', dictation: '听音默写', highlight: '原文划线', interactive: '互动练习',
  diagnosis: '水平诊断', question: '问题练习', recall: '主动回想', cloze: '遮挡回忆',
  teach_back: '讲给导师听', speaking: '口头表达', listening: '听辨练习', translation: '翻译实践',
  reading: '精读分析', writing: '写作实践', roleplay: '情境演练', reflection: '学习复盘',
  application: '实际应用', case_study: '案例分析', sort_compare: '分类比较', sequence: '步骤重建',
  project_step: '项目推进', explain_back: '回想讲解'
});
const SMART_LEARNING_TIME_CHOICES = Object.freeze([5, 10, 15, 20, 30, 45]);
let smartLearningBusy = false;
let smartLearningTutorBusy = false;

const SMART_LEARNING_RECALL_INTERVALS = Object.freeze({ again: 10, hard: 60, good: 24 * 60, easy: 4 * 24 * 60 });

function smartLearningCleanText(value, maxLength = 500) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, maxLength);
}

function smartLearningMigratePresetOutcome(profile) {
  if (!profile || typeof profile !== 'object') return profile || {};
  const legacy = /^以 (120|130|140)\/150 为目标。先做覆盖高考英语主要题型的基线诊断，再依据当前可用题库与可观察表现安排训练。单次模拟分只作参考，阶段达成需看多次、不同题型的稳定表现。$/;
  const match = legacy.exec(String(profile.outcome || ''));
  if (!match || profile.goal !== '上海高考英语达到 ' + match[1] + '/150 分') return profile;
  const migrated = {
    ...profile,
    outcome: `以 ${match[1]}/150 为目标。根据当前证据和题型覆盖安排训练。导师会在能力缺口会改变后续安排时建议短诊断，也可以从正常练习中顺带观察。单次模拟分只作参考，阶段达成需看多次、不同题型的稳定表现。`
  };
  setSetting('smartLearningProfile', migrated);
  return migrated;
}

function smartLearningCurrentProfile() {
  const saved = smartLearningMigratePresetOutcome(getSetting('smartLearningProfile', {}));
  return {
    goal: smartLearningCleanText(saved?.goal, 1200),
    outcome: smartLearningCleanText(saved?.outcome, 700),
    horizon: smartLearningCleanText(saved?.horizon, 120),
    domain: smartLearningCleanText(saved?.domain, 160),
    focusSkills: smartLearningDimensionList(saved?.focusSkills, 6),
    startingPoint: smartLearningCleanText(saved?.startingPoint, 700),
    level: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(saved?.level) ? saved.level : '',
    style: smartLearningCleanText(saved?.style, 700),
    agreements: smartLearningCleanText(saved?.agreements, 2400),
    interests: smartLearningCleanText(saved?.interests, 700),
    constraints: smartLearningCleanText(saved?.constraints, 700)
  };
}

function smartLearningReadProfileForm() {
  const getValue = id => document.getElementById(id)?.value || '';
  const form = {
    goal: smartLearningCleanText(getValue('smartLearningGoal'), 1200),
    outcome: smartLearningCleanText(getValue('smartLearningOutcome'), 700),
    horizon: smartLearningCleanText(getValue('smartLearningHorizon'), 120),
    domain: smartLearningCleanText(getValue('smartLearningDomain'), 160),
    focusSkills: smartLearningDimensionList(getValue('smartLearningFocusSkills'), 6),
    startingPoint: smartLearningCleanText(getValue('smartLearningStartingPoint'), 700),
    level: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(getValue('smartLearningLevel')) ? getValue('smartLearningLevel') : '',
    style: smartLearningCleanText(getValue('smartLearningStyle'), 700),
    agreements: smartLearningCleanText(getValue('smartLearningAgreements'), 2400),
    interests: smartLearningCleanText(getValue('smartLearningInterests'), 700),
    constraints: smartLearningCleanText(getValue('smartLearningConstraints'), 700)
  };
  const current = smartLearningCurrentProfile();
  if (form.goal && current.goal && current.goal !== form.goal) {
    const saved = smartLearningStoredList('smartLearningArchivedPlans').find(row => row.goal === form.goal)?.profile;
    for (const key of Object.keys(form)) {
      if (key !== 'goal' && JSON.stringify(form[key]) === JSON.stringify(current[key])) {
        form[key] = saved?.[key] || (key === 'focusSkills' ? [] : '');
      }
    }
  }
  return form;
}

function smartLearningIsEnglishGoal(profile) {
  const target = [profile?.goal, profile?.domain].filter(Boolean).join(' ');
  if (/英语|英文|中译英|英译中|四六级|雅思|托福|\b(?:english|ielts|toefl|cet[- ]?[46])\b/i.test(target)) return true;
  if (/法语|德语|日语|日文|韩语|韩文|俄语|西班牙语|葡萄牙语|汉语|语文|中文|意大利语|阿拉伯语|french|german|japanese|spanish|korean|italian|chinese|russian|arabic|portuguese/i.test(target)) return false;
  return /cefr|欧洲语言共同参考框架|口语|听力|阅读理解|词汇量|vocabulary size/i.test(target);
}

function smartLearningUpdateProfile(nextProfile) {
  const next = { ...nextProfile, goal: smartLearningCleanText(nextProfile?.goal, 1200) };
  const previous = smartLearningCurrentProfile();
  if (!next.goal) return previous;
  if (previous.goal !== next.goal) smartLearningSwitchGoal(previous, next);
  setSetting('smartLearningProfile', next);
  return next;
}

function smartLearningGetPlan() {
  const saved = getSetting('smartLearningPlan', null);
  const goal = smartLearningCurrentProfile().goal;
  return saved && Array.isArray(saved.tasks) && (saved.goal || '') === goal ? saved : null;
}

function smartLearningTutorRows(goal = '') {
  const rows = getSetting('smartLearningTutor', []);
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => row && (row.goalKey || '') === goal).slice(-40);
}

function smartLearningRecallRows() {
  const rows = getSetting('smartLearningRecallCards', []);
  return Array.isArray(rows) ? rows.slice(0, 120) : [];
}

function smartLearningEvents() {
  const rows = getSetting('smartLearningEvents', []);
  return Array.isArray(rows) ? rows : [];
}

function smartLearningGetActiveActivity() {
  const activity = getSetting('smartLearningActiveActivity', null);
  return activity?.id && smartLearningActivityMatchesGoal(activity, smartLearningCurrentProfile().goal) ? activity : null;
}

function smartLearningSetActiveActivity(activity) {
  if (activity && !smartLearningActivityMatchesGoal(activity, smartLearningCurrentProfile().goal)) return null;
  if (activity) smartLearningReadingTutor = false;
  if (activity?.status === 'active') smartLearningMarkStepStarted(activity);
  setSetting('smartLearningActiveActivity', activity || null);
  smartLearningTrackSession(activity);
  smartLearningRenderActivity(activity);
  smartLearningRenderTutor();
  smartLearningRenderNowSummary();
  if (typeof smartLearningRenderSet === 'function') smartLearningRenderSet();
  return activity;
}

function smartLearningNormalizeActivity(activity, options = {}) {
  if (!activity || typeof activity !== 'object') return null;
  const bank = options.source === 'bank' && activity.source === 'bank';
  const trusted = bank || options.restore;
  const source = options.source || 'tutor';
  const requestedType = typeof activity.type === 'string' ? smartLearningCleanText(activity.type, 48) : '';
  const type = requestedType && !/[<>{}]/.test(requestedType) && !Object.hasOwn(Object.prototype, requestedType) ? requestedType : 'question';
  const vocabulary = options.source === 'vocabulary' && Array.isArray(activity.vocabulary);
  const voice = !bank && !vocabulary && typeof smartLearningVoiceSpec === 'function' ? smartLearningVoiceSpec(activity) : {};
  const fields = !bank && !voice.speech && Array.isArray(activity.fields) && typeof smartLearningNormalizeFields === 'function'
    ? smartLearningNormalizeFields(activity.fields.map(field => field && !field.passage && ['highlight', 'markWords'].includes(field.kind)
      ? { ...field, passage: activity.material } : field), vocabulary ? 24 : 10) : [];
  const widget = !bank && !vocabulary && !voice.speech && !fields.length && activity.widget && typeof smartLearningWidgetSpec === 'function'
    ? smartLearningWidgetSpec(activity.widget) : null;
  const simulation = widget && typeof smartLearningSimulationSpec === 'function' && smartLearningSimulationSpec(activity.simulation);
  const limit = activity.timeLimitSeconds;
  const experiment = !trusted && typeof smartLearningExperimentSpec === 'function' && smartLearningExperimentSpec(activity.experiment);
  const cefr = !vocabulary && activity.cefr && typeof smartLearningCefrTargets === 'function'
    ? smartLearningCefrTargets(activity.cefr) : [];
  const track = smartLearningTrackFor({ source, fields, widget, speech: voice.speech, track: activity.track }, options.profile || smartLearningCurrentProfile());
  const prompt = smartLearningCleanText(activity.prompt || activity.question || activity.task, 1800);
  if (!prompt) return null;
  const checkpoint = !bank && !vocabulary && activity.checkpoint === true && fields.length > 1;
  const hints = !checkpoint && Array.isArray(activity.hints)
    ? activity.hints.map(item => smartLearningCleanText(item, 300)).filter(Boolean).slice(0, 5) : [];
  const rubric = Array.isArray(activity.rubric)
    ? activity.rubric.map(item => smartLearningCleanText(item, 260)).filter(Boolean).slice(0, 6) : [];
  return {
    id: (trusted && smartLearningCleanText(activity.id, 100)) || 'sla-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    type,
    title: smartLearningCleanText(activity.title, 100) || SMART_LEARNING_ACTIVITY_LABELS[type] || type,
    track, ...voice, ...(experiment ? { experiment } : {}), ...(cefr.length ? { cefr } : {}),
    ...(widget ? { widget } : {}), ...(simulation ? { simulation } : {}),
    ...(Number.isInteger(limit) && limit >= 10 && limit <= 3600 ? { timeLimitSeconds: limit } : {}),
    ...(fields.length ? { fields, responses: {}, ...(activity.layout === 'steps' || checkpoint ? { layout: 'steps' } : {}) } : {}),
    ...(checkpoint ? { checkpoint: true } : {}),
    ...(vocabulary ? { vocabulary: activity.vocabulary, sourceLabel: smartLearningCleanText(activity.sourceLabel, 120) } : {}),
    prompt,
    instructions: smartLearningCleanText(activity.instructions, 1300),
    material: smartLearningCleanText(activity.material, 2800),
    answer: smartLearningCleanText(activity.answer || activity.referenceAnswer, options.cardId ? 8000 : bank ? 4200 : 2200),
    success: smartLearningCleanText(activity.success || activity.successCriteria, 700),
    hints,
    rubric,
    estimatedMinutes: Math.max(1, Math.min(180, Math.ceil(Number(activity.estimatedMinutes || activity.minutes) || Math.min(8, smartLearningAvailableMinutes())))),
    status: options.status || 'active', hintsShown: 0, draft: '', attempts: [],
    createdAt: new Date().toISOString(), source,
    sourceId: (bank && activity.sourceId) || options.sourceId || null,
    ...(bank ? {
      evidenceGroup: activity.evidenceGroup, sourceLabel: activity.sourceLabel,
      options: activity.options, correctIndex: activity.correctIndex, selectedIndex: null,
      audioUrl: activity.audioUrl || '', passageAudioUrl: activity.passageAudioUrl || ''
    } : {}),
    taskId: options.taskId || null,
    goalKey: smartLearningCleanText(options.goalKey ?? smartLearningCurrentProfile().goal, 1200),
    diagnosticImpact: smartLearningCleanText(activity.diagnosticImpact, 400),
    diagnosticReason: smartLearningCleanText(activity.diagnosticReason, 500),
    ...(typeof activity.difficulty === 'string' && activity.difficulty.trim() ? { difficulty: smartLearningCleanText(activity.difficulty, 40) } : {}),
    diagnosticDimensions: voice.speech && type === 'diagnosis' && track !== 'skill'
      ? [track === 'exam' ? '口语表达' : ['sentence', 'paragraph'].includes(voice.speech.kind) ? '发音与流利度' : '口头表达']
      : smartLearningDimensionList(activity.diagnosticDimensions, 8),
    diagnosticMethod: smartLearningCleanText(activity.diagnosticMethod, 120),
    cardId: options.cardId || null,
    planStage: smartLearningCleanText(options.planStage, 100),
    milestoneId: smartLearningCleanText(options.milestoneId, 80)
  };
}

function smartLearningDueRecallCards(limit = 8) {
  const now = Date.now();
  const goal = smartLearningCurrentProfile().goal;
  return smartLearningRecallRows().filter(card => ((card.goal || '') === goal) && (!card.dueAt || Number(card.dueAt) <= now))
    .sort((left, right) => Number(left.dueAt || 0) - Number(right.dueAt || 0))
    .slice(0, Math.max(0, Math.min(12, limit)))
    .map(card => ({ id: card.id, cue: card.cue, answer: card.answer, skill: card.skill, hints: card.hints, sourceMessageId: card.sourceMessageId, reviewCount: card.reviewCount || 0, lastRating: card.lastRating || '' }));
}



function smartLearningActivityMatchesGoal(activity, goal) {
  const activityGoal = smartLearningCleanText(activity?.goalKey || activity?.pausedForGoal, 1200);
  return activityGoal === smartLearningCleanText(goal, 1200);
}


function smartLearningRecordEvent(type, payload = {}) {
  const rows = smartLearningEvents();
  rows.push({ id: 'sle-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type, at: new Date().toISOString(), ...payload, goalKey: payload.goalKey || smartLearningCurrentProfile().goal || '' });
  setSetting('smartLearningEvents', rows.slice(-120));
}

function smartLearningEvidenceSummary(profile = smartLearningCurrentProfile()) {
  return typeof smartLearningPriorLearning === 'function' ? smartLearningPriorLearning(profile) : null;
}

function smartLearningSetStatus(message, tone = '') {
  const status = document.getElementById('smartLearningPlanStatus');
  if (!status) return;
  status.textContent = message;
  status.dataset.tone = tone;
}

function smartLearningTutorMessage(role, text, meta = {}) {
  const message = { id: 'slm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), role, text: smartLearningCleanText(text, 8000), at: new Date().toISOString(), ...meta, goalKey: meta.goalKey || smartLearningCurrentProfile().goal || '' };
  const stored = getSetting('smartLearningTutor', []);
  const rows = Array.isArray(stored) ? stored : [];
  rows.push(message);
  setSetting('smartLearningTutor', rows.slice(-160));
  return message;
}

function smartLearningRenderTutor() {
  if (typeof smartLearningRenderActions === 'function') smartLearningRenderActions();
  if (typeof smartLearningRenderWebOptions === 'function') smartLearningRenderWebOptions();
  const host = document.getElementById('smartLearningChat');
  if (!host) return;
  if (typeof smartLearningStopDemo === 'function') smartLearningStopDemo();
  const profile = smartLearningCurrentProfile();
  const rows = smartLearningTutorRows(profile.goal);
  const latest = rows.findLast(row => row.role === 'user' && !row.shortcut);
  const active = smartLearningGetActiveActivity();
  const hiddenId = active?.cardId && active.status !== 'feedback'
    ? smartLearningRecallRows().find(card => card.id === active.cardId)?.sourceMessageId : null;
  host.replaceChildren();
  if (!rows.length) {
    if (!smartLearningCurrentProfile().goal) {
      const empty = smartLearningLine('div', 'sl-chat-empty', '想学会什么？你可以直接说目标，或选一个常用目标开始。');
      host.append(empty);
    }
  } else rows.forEach(row => {
    const bubble = document.createElement('div');
    bubble.className = 'sl-chat-message ' + (row.role === 'user' ? 'user' : 'tutor');
    const label = document.createElement('span');
    label.className = 'sl-chat-label';
    label.textContent = row.role === 'user' ? '你' : '导师';
    bubble.append(label);
    smartLearningRenderBubble(row, bubble, active, hiddenId);
    if (profile.goal && row === latest && row.text.length >= 8 && row.text.length <= 2400) {
      const exists = profile.agreements.split('\n\n').includes(row.text);
      const pin = smartLearningButton(exists ? '已记住 · 编辑' : '记到长期约定', 'smart-learning-pin-instruction', row.id);
      pin.className = 'sl-pin';
      pin.title = '把这条原话保存在当前目标的偏好里，以后导师都会读到';
      bubble.append(pin);
    }
    host.append(bubble);
  });
  const last = host.lastElementChild;
  host.scrollTop = last && last.offsetHeight > host.clientHeight
    ? Math.max(0, host.scrollHeight - last.offsetHeight) : host.scrollHeight;
  smartLearningRenderScene();
  if (typeof smartLearningRenderBook === 'function') smartLearningRenderBook();
}

function smartLearningRecallCardsFromResponse(response, sourceMessageId) {
  const points = Array.isArray(response?.teach_points) ? response.teach_points : [];
  const existing = smartLearningRecallRows();
  const seen = new Set(existing.filter(card => (card.goal || '') === smartLearningCurrentProfile().goal).map(card => String(card.cue || '').toLowerCase()));
  const additions = [];
  points.slice(0, 5).forEach((point, index) => {
    if (!point || typeof point !== 'object') return;
    const cue = smartLearningCleanText(point.cue || point.claim, 240);
    const answer = smartLearningCleanText(point.answer || point.claim, 900);
    if (!cue || !answer || seen.has(cue.toLowerCase())) return;
    seen.add(cue.toLowerCase());
    additions.push({
      id: 'slr-' + Date.now().toString(36) + '-' + index.toString(36) + Math.random().toString(36).slice(2, 6),
      cue, answer, skill: smartLearningCleanText(point.skill, 50) || '主动回忆',
      goal: smartLearningCurrentProfile().goal,
      sourceMessageId, hints: Array.isArray(point.hints) ? point.hints.map(item => smartLearningCleanText(item, 140)).filter(Boolean).slice(0, 3) : [],
      difficulty: smartLearningCleanText(point.difficulty, 30) || 'normal', status: 'new', dueAt: Date.now(), createdAt: new Date().toISOString(), source: '导师讲解'
    });
  });
  if (additions.length) {
    setSetting('smartLearningRecallCards', [...additions, ...existing].slice(0, 120));
    smartLearningRecordEvent('recall_cards_created', { count: additions.length, sourceMessageId });
  }
}

function smartLearningRenderRecall() {
  const host = document.getElementById('smartLearningRecall');
  const count = document.getElementById('smartLearningRecallCount');
  if (!host) return;
  const goal = smartLearningCurrentProfile().goal;
  const rows = smartLearningRecallRows().filter(card => (card.goal || '') === goal);
  const due = rows.filter(card => !card.dueAt || Number(card.dueAt) <= Date.now());
  const revisits = smartLearningPendingRevisits(goal);
  const section = host.closest?.('.sl-integrated-practice');
  if (section) section.hidden = !rows.length && !revisits.length;
  if (count) count.textContent = [due.length ? due.length + ' 张待回想' : rows.length ? rows.length + ' 张回想卡' : '',
    revisits.length ? revisits.length + ' 项换境练习' : ''].filter(Boolean).join(' · ');
  host.replaceChildren();
  smartLearningRenderRevisits(host, revisits);
  if (!rows.length) return;
  const selected = [...due.slice(0, 3), ...rows.filter(card => Number(card.dueAt) > Date.now()).slice(0, Math.max(0, 3 - due.length))];
  selected.forEach(card => {
    const item = document.createElement('article');
    item.className = 'sl-recall-item';
    const cue = document.createElement('strong'); cue.textContent = smartLearningCleanText(card.cue, 240); item.append(cue);
    const meta = document.createElement('span');
    meta.textContent = (card.skill || '主动回想') + (Number(card.dueAt) <= Date.now() ? ' · 现在可以回想' : ' · ' + new Date(Number(card.dueAt)).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' 再复习');
    item.append(meta);
    if (Number(card.dueAt) <= Date.now()) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'sl-task-start'; button.dataset.action = 'smart-learning-start-recall'; button.dataset.arg1 = card.id;
      button.textContent = '在这里回想 ↗'; item.append(button);
    }
    host.append(item);
  });
}

function smartLearningRecallHint(cardId) {
  const active = smartLearningGetActiveActivity();
  if (!active || active.cardId !== cardId) return;
  active.hintsShown = Math.min((active.hints || []).length, Number(active.hintsShown || 0) + 1);
  smartLearningSetActiveActivity(active);
  smartLearningRecordEvent('recall_hint', { cardId, hintIndex: active.hintsShown });
}

function smartLearningRateRecall(cardId, rating) {
  if (!SMART_LEARNING_RECALL_INTERVALS[rating]) return;
  const rows = smartLearningRecallRows();
  const card = rows.find(item => item.id === cardId && (item.goal || '') === smartLearningCurrentProfile().goal);
  if (!card) return;
  const previous = Number(card.intervalMinutes) || 0;
  const interval = rating === 'again' ? SMART_LEARNING_RECALL_INTERVALS.again
    : rating === 'hard' ? Math.max(60, previous ? Math.round(previous * 1.35) : SMART_LEARNING_RECALL_INTERVALS.hard)
      : rating === 'good' ? Math.max(24 * 60, previous ? Math.round(previous * 2) : SMART_LEARNING_RECALL_INTERVALS.good)
        : Math.max(4 * 24 * 60, previous ? Math.round(previous * 2.8) : SMART_LEARNING_RECALL_INTERVALS.easy);
  card.status = rating; card.lastRating = rating; card.lastReviewedAt = new Date().toISOString(); card.dueAt = Date.now() + interval * 60000;
  card.intervalMinutes = interval;
  card.reviewCount = Number(card.reviewCount || 0) + 1;
  setSetting('smartLearningRecallCards', rows);
  smartLearningRecordEvent('recall_rated', { cardId, rating, intervalMinutes: interval });
  const active = smartLearningGetActiveActivity();
  if (active?.cardId === cardId) smartLearningSetActiveActivity(null);
  renderSmartLearningBoard();
  toastMsg(rating === 'again' ? '稍后会再次出现这条内容' : '已根据这次回想安排复习时间');
  if (active?.cardId === cardId && active.status === 'feedback') void smartLearningArrangePractice({ afterFeedback: true });
}

function smartLearningSetMinutes(value, persist = true) {
  const parsed = Number(value);
  const minutes = Number.isFinite(parsed) ? Math.max(1, Math.min(180, Math.round(parsed))) : 15;
  const input = document.getElementById('smartLearningMinutes');
  if (input) input.value = String(minutes);
  document.querySelectorAll('.sl-time-option').forEach(button => {
    button.classList.toggle('active', Number(button.dataset.arg1) === minutes);
    button.setAttribute('aria-pressed', Number(button.dataset.arg1) === minutes ? 'true' : 'false');
  });
  const changedBudget = persist && smartLearningConditions.minutes != null;
  if (persist) delete smartLearningConditions.minutes;
  if (persist && (changedBudget || minutes !== getSetting('smartLearningTime', 15) || smartLearningRemainingMinutes() === 0)) {
    if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
    setSetting('smartLearningTime', minutes); smartLearningResetBudget(minutes);
  }
  smartLearningRenderNowSummary();
  return minutes;
}

function smartLearningAvailableMinutes() {
  const value = Number(document.getElementById('smartLearningMinutes')?.value || smartLearningConditions.minutes || getSetting('smartLearningTime', 15));
  return Number.isFinite(value) ? Math.max(1, Math.min(180, Math.round(value))) : 15;
}

function smartLearningTaskState(task) {
  return ['started', 'done', 'review', 'skipped'].includes(task?.status) ? task.status : 'todo';
}

function smartLearningRenderNowSummary() {
  const summary = document.getElementById('smartLearningNowSummary');
  if (!summary) return;
  const minutes = smartLearningAvailableMinutes();
  const active = smartLearningGetActiveActivity();
  const start = document.getElementById('smartLearningStartNow');
  if (start) start.textContent = active?.status === 'offered' ? '查看建议' : active ? '回到当前任务' : '现在开始 ↗';
  if (active && smartLearningActivityMatchesGoal(active, smartLearningCurrentProfile().goal) && ['offered', 'active', 'submitted', 'feedback'].includes(active.status)) {
    if (active.status === 'offered') {
      summary.textContent = '导师建议先做「' + smartLearningCleanText(active.title, 90) + '」。你可以现在开始、稍后再做或先跳过。';
      return;
    }
    summary.textContent = active.status === 'feedback' ? '刚完成一轮反馈。可以复盘这次表现，再继续下一步。' : '正在学习 · ' + smartLearningCleanText(active.title || active.prompt, 90);
    return;
  }
  const scene = smartLearningScene();
  if (scene) {
    summary.textContent = '继续「' + scene.title + '」 · 已回应 ' + scene.replies + ' 次';
    if (start) start.textContent = '继续演练 ↗';
    return;
  }
  const plan = smartLearningGetPlan();
  if (!plan) {
    summary.textContent = smartLearningCurrentProfile().goal ? '按目标和上次的进度，安排这 ' + minutes + ' 分钟。' : '直接聊聊，或让导师帮你梳理目标。';
    return;
  }
  const openTasks = plan.tasks.filter(task => !['done', 'skipped'].includes(smartLearningTaskState(task)));
  const task = smartLearningFittingTask(smartLearningCurrentProfile(), minutes);
  if (task) summary.textContent = minutes + ' 分钟适合继续「' + smartLearningCleanText(task.title, 90) + '」。';
  else if (openTasks.length) summary.textContent = '结合你现在的条件和 ' + minutes + ' 分钟时间，重新安排这次学习。';
  else summary.textContent = '当前任务池已完成。安排这段时间会生成下一段适合目标的任务。';
}

function smartLearningRenderTask(task, index, plan) {
  const article = document.createElement('article');
  const status = smartLearningTaskState(task);
  article.className = 'sl-task' + (status === 'done' ? ' is-done' : status === 'review' ? ' is-review' : '');

  const order = document.createElement('span');
  order.className = 'sl-task-index';
  order.textContent = status === 'done' ? '✓' : String(index + 1).padStart(2, '0');
  order.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'sl-task-body';
  const title = document.createElement('h4');
  title.className = 'sl-task-title';
  title.textContent = smartLearningCleanText(task.title, 90) || '继续学习目标';
  const meta = document.createElement('div');
  meta.className = 'sl-task-meta';
  const type = document.createElement('span');
  type.textContent = Object.hasOwn(SMART_LEARNING_TYPE_LABELS, task.type) ? SMART_LEARNING_TYPE_LABELS[task.type] : smartLearningCleanText(task.type, 48) || '专项学习';
  const duration = document.createElement('span');
  duration.textContent = Math.max(1, Math.min(180, Number(task.minutes) || 15)) + ' 分钟';
  const state = document.createElement('span');
  state.className = 'sl-task-status';
  state.textContent = status === 'done' ? '已完成' : status === 'review' ? '需要巩固' : status === 'started' ? '进行中' : status === 'skipped' ? '已跳过' : '待开始';
  meta.append(type, duration, state);
  body.append(title, meta);
  for (const [label, content] of [['目标', task.objective], ['本次讲解', task.lesson], ['练习动作', task.practice], ['完成标准', task.success]]) {
    if (smartLearningIsDiagnosticTask(task) && label !== '目标') continue;
    const text = smartLearningCleanText(content, 700);
    if (!text) continue;
    const line = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = label + ' · ';
    line.append(strong, document.createTextNode(text));
    body.append(line);
  }

  const actions = document.createElement('div');
  actions.className = 'sl-task-actions';
  if (status !== 'done' && status !== 'skipped') {
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'sl-task-start';
    start.dataset.action = 'smart-learning-start-task';
    start.dataset.arg1 = task.id;
    const deferred = smartLearningIsDiagnosticTask(task) && smartLearningDiagnosticReview(smartLearningCurrentProfile()).deferred;
    start.disabled = deferred;
    start.textContent = deferred ? '已延后诊断' : smartLearningIsDiagnosticTask(task) ? '查看诊断建议' : status === 'started' ? '继续这一项 ↗' : '开始这一项 ↗';
    actions.append(start);
  }
  body.append(actions);
  article.append(order, body);
  article.dataset.taskId = task.id;
  return article;
}

function smartLearningRenderMilestones(plan) {
  const host = document.getElementById('smartLearningMilestones');
  if (!host) return;
  host.replaceChildren();
  const milestones = Array.isArray(plan?.milestones) ? plan.milestones.slice(0, 8) : [];
  if (!milestones.length) return;
  const heading = document.createElement('div'); heading.className = 'sl-milestone-heading'; heading.textContent = '达成路径 · 用表现证据确认进步'; host.append(heading);
  const list = document.createElement('ol'); list.className = 'sl-milestone-steps';
  milestones.forEach((milestone, index) => {
    const item = document.createElement('li');
    const state = smartLearningCleanText(milestone.status, 20);
    item.className = state === 'met' ? 'is-met' : '';
    const number = document.createElement('span'); number.className = 'sl-milestone-number'; number.textContent = state === 'met' ? '✓' : String(index + 1);
    const body = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = smartLearningCleanText(milestone.title, 120);
    const proof = document.createElement('span'); proof.textContent = smartLearningCleanText(milestone.evidence || milestone.success, 220);
    body.append(title, proof); item.append(number, body); list.append(item);
  });
  host.append(list);
}

function smartLearningRenderProgress() {
  const host = document.getElementById('smartLearningProgress');
  if (!host) return;
  const count = document.getElementById('smartLearningProgressCount');
  host.hidden = !getSetting('smartLearningProgressOpen', false);
  document.getElementById('smartLearningProgressToggle')?.setAttribute('aria-expanded', String(!host.hidden));
  const profile = smartLearningCurrentProfile();
  const evidence = smartLearningLog(profile.goal).slice(-10).reverse();
  const baseline = smartLearningBaselineFor(profile);
  const review = smartLearningDiagnosticReview(profile);
  host.replaceChildren();
  if (count) {
    const total = smartLearningLog(profile.goal).filter(item => !item.excluded).length;
    count.textContent = total ? total + ' 条学习记录' : '等待首次练习';
  }
  if (smartLearningIsLanguageProfile(profile)) {
    if (typeof smartLearningRenderFramework === 'function') smartLearningRenderFramework(profile, host);
    else smartLearningProgressSection(profile, 'exam', baseline, host);
    smartLearningProgressSection(profile, 'language', baseline, host);
    host.append(smartLearningLine('p', 'sl-observation-key', '已观察项数只反映覆盖情况，不用于推算高考总分或认证 CEFR 等级。'));
  } else smartLearningProgressSection(profile, 'skill', baseline, host);
  if (typeof smartLearningRenderLearningEvidence === 'function') smartLearningRenderLearningEvidence(profile, host);
  if (review.deferred) host.append(smartLearningLine('p', 'sl-observation-key', '已暂缓主动诊断，随时可以自己发起。'));
  if (!evidence.length) return;
  const works = smartLearningWorks(profile.goal);
  const history = document.createElement('details'); history.className = 'sl-evidence-log';
  history.append(smartLearningLine('summary', '', '最近 ' + evidence.length + ' 条学习记录'));
  for (const row of evidence) {
    const item = document.createElement('article'); item.className = 'sl-evidence-item';
    const head = document.createElement('div'); head.className = 'sl-evidence-head';
    const date = Date.parse(row.at || '');
    head.append(smartLearningLine('strong', '', smartLearningCleanText(row.skill || row.activityTitle || '学习表现', 100)),
      smartLearningLine('time', '', Number.isFinite(date) ? new Date(date).toLocaleDateString() : ''));
    item.append(head, smartLearningLine('p', '', smartLearningCleanText(row.summary || row.feedback, 340)));
    if (row.assisted) item.append(smartLearningLine('p', '', row.assisted + ' · 仅作练习记录'));
    if (row.nextStep && !row.excluded) item.append(smartLearningLine('span', 'sl-evidence-next', '接下来 · ' + smartLearningCleanText(row.nextStep, 220)));
    const work = works.find(entry => entry.id === row.id);
    if (work) {
      const actions = smartLearningLine('div', 'sl-message-actions', '');
      actions.append(smartLearningButton(work.activity.speech ? '回听与反馈' : '回看作答', 'smart-learning-view-work', row.id));
      if (smartLearningCanRevise(work.activity)) actions.append(smartLearningButton('接着改', 'smart-learning-revise-work', row.id));
      item.append(actions);
    }
    if (row.activityId) item.append(smartLearningCorrectionControls(row, true));
    history.append(item);
  }
  host.append(history);
}

function renderSmartLearningBoard() {
  smartLearningFlushDraft();
  const profile = smartLearningCurrentProfile();
  smartLearningRenderTutor();
  smartLearningRenderRecall();
  const fields = {
    smartLearningGoal: profile.goal,
    smartLearningOutcome: profile.outcome,
    smartLearningHorizon: profile.horizon,
    smartLearningDomain: profile.domain,
    smartLearningFocusSkills: profile.focusSkills.join('、'),
    smartLearningStartingPoint: profile.startingPoint,
    smartLearningLevel: profile.level,
    smartLearningStyle: profile.style,
    smartLearningAgreements: profile.agreements,
    smartLearningInterests: profile.interests,
    smartLearningConstraints: profile.constraints
  };
  for (const [id, value] of Object.entries(fields)) {
    const field = document.getElementById(id);
    const changed = smartLearningRenderedProfile && field?.value !== smartLearningRenderedProfile[id];
    if (field && !changed && document.activeElement !== field) field.value = value;
  }
  smartLearningRenderedProfile = fields;
  smartLearningRenderGoals();
  if (typeof smartLearningRenderAnalysisOptions === 'function') smartLearningRenderAnalysisOptions();
  if (typeof apiFetch === 'function') void smartLearningCheckTools();
  if (typeof smartLearningRenderPracticeChoices === 'function') smartLearningRenderPracticeChoices();
  const presets = document.getElementById('smartLearningGoalTemplates');
  if (presets && presets.dataset.goal !== profile.goal) { presets.open = !profile.goal; presets.dataset.goal = profile.goal; }
  const englishFields = document.getElementById('smartLearningEnglishLevelFields');
  if (englishFields) englishFields.hidden = !smartLearningIsEnglishGoal(profile);
  const levelNote = document.getElementById('smartLearningLevelNote');
  if (levelNote) levelNote.hidden = !smartLearningIsEnglishGoal(profile);
  const customFields = document.getElementById('smartLearningFocusFields');
  if (customFields) customFields.hidden = false;
  document.querySelectorAll('.sl-goal-presets button').forEach(button => {
    const [kind, value] = button.dataset.arg1.split('-');
    const goal = kind === 'cefr' ? '英语综合能力达到 CEFR ' + value.toUpperCase() : '上海高考英语达到 ' + value + '/150 分';
    button.setAttribute('aria-pressed', String(goal === profile.goal));
  });
  const goalSummary = document.getElementById('smartLearningGoalSummary');
  if (goalSummary) goalSummary.textContent = profile.goal || '告诉导师你想学什么，或选择一个常用目标。';
  smartLearningSetMinutes(smartLearningConditions.minutes || getSetting('smartLearningTime', 15), false);
  smartLearningRenderMission();
  if (typeof smartLearningRenderSet === 'function') smartLearningRenderSet();
  const active = smartLearningGetActiveActivity();
  smartLearningRenderActivity(active);
  smartLearningTrackSession(active);
  smartLearningRenderProgress();
  smartLearningRenderSources();
  const plan = smartLearningGetPlan();
  const taskHost = document.getElementById('smartLearningTasks');
  const count = document.getElementById('smartLearningTaskCount');
  const summary = document.getElementById('smartLearningPlanSummary');
  if (taskHost) taskHost.replaceChildren();
  if (!plan) {
    smartLearningRenderMilestones(null);
    if (count) count.textContent = '尚未生成';
    if (summary) summary.textContent = '从一个具体目标开始。计划会围绕你的时间、兴趣和偏好拆成可执行的小任务，不要求每天按固定时刻打卡。';
    smartLearningSetStatus(profile.goal ? '目标已保存，可以直接开始' : '从一次对话开始');
    smartLearningRenderPath();
    smartLearningRenderNowSummary();
    return;
  }
  const unfinished = plan.tasks.filter(task => !['done', 'skipped'].includes(smartLearningTaskState(task))).length;
  if (count) count.textContent = unfinished + ' 项待继续 · 共 ' + plan.tasks.length + ' 项';
  if (summary) summary.textContent = smartLearningCleanText(plan.summary, 700) || '计划已生成，按当前时间继续即可。';
  if (typeof smartLearningRefreshPlanActions === 'function') smartLearningRefreshPlanActions();
  smartLearningRenderMilestones(plan);
  smartLearningRenderPath();
  if (taskHost) {
    plan.tasks.forEach((task, index) => taskHost.append(smartLearningRenderTask(task, index, plan)));
    if (!plan.tasks.length) {
      const empty = document.createElement('div');
      empty.className = 'sl-task-empty';
      empty.textContent = '任务池还没有内容。更新目标或偏好后重新生成计划。';
      taskHost.append(empty);
    }
  }
  const created = Date.parse(plan.updatedAt || plan.createdAt || '');
  smartLearningSetStatus(Number.isFinite(created) ? '已更新 · ' + new Date(created).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '计划已就绪', 'ready');
  smartLearningRenderNowSummary();
}

function smartLearningSaveProfile(showToast = true) {
  const profile = smartLearningReadProfileForm();
  if (!profile.goal) {
    document.getElementById('smartLearningGoal')?.focus();
    smartLearningSetStatus('先写一个目标，我才能安排学习路径', 'warning');
    if (showToast) toastMsg('先写下你想达成的目标');
    return null;
  }
  if (smartLearningBusy || smartLearningTutorBusy) smartLearningCancelRequests();
  smartLearningRenderedProfile = null;
  smartLearningUpdateProfile(profile);
  renderSmartLearningBoard();
  smartLearningSetStatus('目标与偏好已保存');
  if (showToast) toastMsg('目标与偏好已保存');
  return profile;
}

function smartLearningParseModelPlan(raw, requestedCount, maxMinutes) {
  const source = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = source.indexOf('{');
  const last = source.lastIndexOf('}');
  if (first < 0 || last <= first) throw new Error('模型没有返回可读取的计划 JSON');
  let parsed;
  try { parsed = JSON.parse(source.slice(first, last + 1)); }
  catch (_) { throw new Error('计划格式暂时无法读取，请重试生成'); }
  const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
  const maxCount = Math.max(1, Math.min(10, Number(requestedCount) || 7));
  const normalized = tasks.slice(0, maxCount).map((task, index) => {
    if (!task || typeof task !== 'object') return null;
    const typeCandidate = task.activity?.type === 'diagnosis' || task.type === 'diagnosis' ? 'diagnosis'
      : smartLearningCleanText(task.type || task.kind || task.activity?.type, 48) || 'practice';
    const title = smartLearningCleanText(task.title, 90);
    if (!title) return null;
    const numericMinutes = Number(task.minutes);
    const minutes = Number.isFinite(numericMinutes)
      ? Math.max(1, Math.min(180, Math.round(numericMinutes), Math.max(1, Number(maxMinutes) || 180)))
      : Math.max(1, Math.min(15, Number(maxMinutes) || 15));
    const activityInput = task.activity && typeof task.activity === 'object' ? { ...task.activity } : {
      type: typeCandidate, fields: task.fields, checkpoint: task.checkpoint, layout: task.layout, audio: task.audio, speech: task.speech, track: task.track,
      title: task.activityTitle || title,
      prompt: task.prompt || task.practice,
      instructions: task.instructions || task.objective,
      material: task.material,
      answer: task.referenceAnswer || task.answer,
      success: task.success || task.successCriteria,
      hints: task.hints,
      rubric: task.rubric,
      estimatedMinutes: minutes
    };
    if (typeCandidate === 'diagnosis') {
      activityInput.type = 'diagnosis';
      activityInput.diagnosticReason = activityInput.diagnosticReason || task.objective || task.success;
      activityInput.diagnosticDimensions = activityInput.diagnosticDimensions || task.diagnosticDimensions;
      activityInput.diagnosticImpact = activityInput.diagnosticImpact || task.diagnosticImpact;
      activityInput.diagnosticMethod = activityInput.diagnosticMethod || task.diagnosticMethod;
      activityInput.diagnosticReason = task.diagnosticReason || activityInput.diagnosticReason;
    }
    const normalized = smartLearningNormalizeActivity({ ...activityInput, estimatedMinutes: minutes }, { source: 'plan' });
    const profile = smartLearningCurrentProfile();
    if (normalized && profile.goal && !smartLearningUsableActivity(activityInput, normalized, profile, minutes)) return null;
    return {
      id: 'sl-' + Date.now().toString(36) + '-' + index.toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      type: typeCandidate,
      stage: smartLearningCleanText(task.stage, 60),
      milestoneId: smartLearningCleanText(task.milestoneId, 80),
      title,
      minutes,
      objective: smartLearningCleanText(task.objective || task.purpose, 500),
      lesson: smartLearningCleanText(task.lesson || task.explanation, 1000),
      practice: smartLearningCleanText(task.practice || task.prompt, 1400),
      success: smartLearningCleanText(task.success || task.successCriteria, 500),
      activity: normalized,
      status: 'todo'
    };
  }).filter(Boolean);
  if (!normalized.length) throw new Error('计划里没有可用的练习任务，请调整目标后重试');
  const milestones = Array.isArray(parsed.milestones) ? parsed.milestones.slice(0, 8).map((item, index) => ({
    id: smartLearningCleanText(item?.id, 80) || 'slm-' + index + '-' + Math.random().toString(36).slice(2, 6),
    title: smartLearningCleanText(item?.title, 120),
    evidence: smartLearningCleanText(item?.evidence || item?.success, 240),
    status: 'todo'
  })).filter(item => item.title) : [];
  return { summary: smartLearningCleanText(parsed.summary, 700), milestones, tasks: normalized };
}

function smartLearningTutorContext(profile, message, options = {}) {
  const plan = smartLearningGetPlan();
  const recall = smartLearningRecallRows().filter(card => (card.goal || '') === profile.goal).slice(0, 8).map(card => ({ cue: card.cue, skill: card.skill, status: card.status, due: card.dueAt }));
  const conversation = smartLearningVisibleHistory(profile.goal);
  if (conversation.at(-1)?.role === 'user' && conversation.at(-1)?.text === message) conversation.pop();
  const active = smartLearningGetActiveActivity();
  const minutes = options.minutes ?? smartLearningRemainingMinutes();
  const diagnosticReview = smartLearningDiagnosticReview(profile, Date.now(), options.automatic ? '' : message, options.track || smartLearningDefaultTrack(profile));
  const mission = smartLearningMissionContext(profile);
  const skipDiagnostic = !options.explicit && (diagnosticReview.deferred ||
    mission?.kind === 'survey' && mission.phase === 'paused');
  if (options.explicit) { diagnosticReview.deferred = false; diagnosticReview.requestedByLearner = true; diagnosticReview.candidate = true; }
  const materials = smartLearningSources().filter(item => item.id === getSetting('smartLearningSelectedSourceId', ''));
  const scene = smartLearningSceneContext(profile);
  const sessionConditions = smartLearningSessionConditions();
  // The turn that recorded a refusal may have gone straight to grading.
  // Carry its input preference, never its permission to submit, into tutoring.
  const inputRequest = options.inputRequest || (sessionConditions.lowInput ? {
    mode: 'low_input', note: '这次学习尽量不用键盘。优先点选、划选、排序等方式。多空填词也要打字。确需观察书面输出时再安排必要的输入，允许暂跳。'
  } : undefined);
  return {
    profile, currentMessage: message, availableMinutes: minutes, automatic: !!options.automatic,
    requestedField: options.requestedField, event: options.event, inputRequest,
    mission,
    assessment: typeof smartLearningFrameworkContext === 'function' ? smartLearningFrameworkContext(profile) : undefined,
    observations: typeof smartLearningObservationSummary === 'function' ? smartLearningObservationSummary(profile) : undefined,
    assignment: typeof smartLearningSetContext === 'function' ? smartLearningSetContext(profile) : undefined,
    instruction: options.instruction || '', revisitId: options.revisitId || undefined, diagnosticFocus: options.diagnosticFocus || '', requestedTrack: options.track || '',
    skipDiagnostic, diagnosticReview, reviews: smartLearningReviews(profile), vocabulary: smartLearningVocabularyReport(profile),
    availableTools: { ...smartLearningResourceMenu(profile, minutes, skipDiagnostic),
      ...(typeof smartLearningWebMenu === 'function' ? { web: smartLearningWebMenu(profile, message) } : {}) },
    nextStep: options.step || smartLearningPendingStep(profile), path: smartLearningPath(profile),
    scene, sessionConditions,
    ...smartLearningNotebookContext(profile, conversation, scene),
    activeActivity: smartLearningCurrentTaskContext(active), recentWork: smartLearningWorkContext(profile),
    plan: plan ? { summary: plan.summary, milestones: plan.milestones || [], tasks: plan.tasks.map(task => ({ id: task.id, type: task.type, stage: task.stage, title: task.title, minutes: task.minutes, status: task.status, objective: task.objective, success: task.success })) } : null,
    recallCards: recall,
    selectedMaterials: materials.slice(0, 1).map(item => ({ id: item.id, title: item.title, content: smartLearningCleanText(item.content, 9000) })),
    evidence: smartLearningEvidenceSummary(profile),
    recentEvents: smartLearningEvents().filter(event => event.goalKey === profile.goal).slice(-8).map(event => ({ type: event.type, at: event.at, result: event.result, title: event.title, rating: event.rating })),
    outcomeEvidence: smartLearningRecentTutorEvidence(profile), capabilityBaseline: smartLearningBaselineSummary(profile)
  };
}

function smartLearningTutorResponse(raw) {
  const source = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = source.indexOf('{');
  const last = source.lastIndexOf('}');
  if (first < 0 || last <= first) return { reply: smartLearningCleanText(raw, 8000), activity: null, teach_points: [], profileUpdate: {} };
  try {
    const parsed = JSON.parse(source.slice(first, last + 1));
    const reply = smartLearningCleanText(parsed.reply || parsed.message || '', 8000);
    if (!reply && !parsed.lookup) return { reply: '', activity: null, teach_points: [], profileUpdate: {} };
    const activity = smartLearningNormalizeActivity(parsed.activity, { source: 'tutor' });
    const profileUpdate = {};
    if (parsed.profileUpdate && typeof parsed.profileUpdate === 'object') {
      const focusSkills = smartLearningDimensionList(parsed.profileUpdate.focusSkills, 6);
      if (focusSkills.length) profileUpdate.focusSkills = focusSkills;
      for (const key of ['goal', 'outcome', 'domain', 'startingPoint', 'horizon', 'style', 'interests', 'constraints']) {
        const value = smartLearningCleanText(parsed.profileUpdate[key], key === 'goal' ? 1200 : 700);
        if (value) profileUpdate[key] = value;
      }
    }
    return { reply, activity, rawActivity: parsed.activity, use: parsed.use, mission: parsed.mission, set: parsed.set, citations: parsed.citations, path: parsed.path, revisitId: parsed.revisitId,
      lookup: parsed.lookup, scene: parsed.scene, followUps: parsed.followUps, sessionSummary: parsed.sessionSummary, demo: parsed.demo, support: parsed.support === true,
      need: smartLearningCleanText(parsed.need, 300), teach_points: Array.isArray(parsed.teach_points) ? parsed.teach_points : [], profileUpdate };
  } catch (_) {
    return { reply: smartLearningCleanText(raw, 8000), activity: null, teach_points: [], profileUpdate: {} };
  }
}

