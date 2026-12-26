/* ============================================================
   App module: Smart Learning tutor tools and dispatch
   导师自由安排教学，页面负责核对可用资源、操作范围和实际结果。
   ============================================================ */
'use strict';

let smartLearningToolStatus = null;
let smartLearningToolCheck = null;
const smartLearningRequests = new Map();

async function smartLearningCheckTools() {
  if (typeof apiFetch !== 'function' || typeof authHeaders !== 'function') return;
  if (smartLearningToolStatus && Date.now() - smartLearningToolStatus.at < 180000) return;
  if (smartLearningToolCheck) return smartLearningToolCheck;
  const scope = smartLearningRequestScope();
  const check = apiFetch('/api/learning', { headers: authHeaders(),
    ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(4500) } : {}) })
    .then(res => res.ok ? res.json() : null).then(data => {
      if (data && smartLearningScopeCurrent(scope)) {
        smartLearningToolStatus = { at: Date.now(), audio: data.audio === true, speech: data.speech === true,
          backendAnalysis: data.backendAnalysis === true, python: data.python === true };
        if (typeof smartLearningRenderAnalysisOptions === 'function') smartLearningRenderAnalysisOptions();
        if (typeof smartLearningRenderPracticeChoices === 'function') smartLearningRenderPracticeChoices();
      }
    }).catch(() => {}).finally(() => { if (smartLearningToolCheck === check) smartLearningToolCheck = null; });
  smartLearningToolCheck = check;
  return check;
}

function smartLearningCancelRequests(endSession = false) {
  if (typeof smartLearningCloseActions === 'function') {
    if (endSession) smartLearningCloseActions(true);
    else if (smartLearningLiveRun?.canStop) smartLearningEndRun(smartLearningLiveRun, 'stopped');
  }
  smartLearningPlanningRevision++;
  if (endSession) {
    smartLearningGoalRevision++;
    smartLearningEvaluationInFlight.clear();
  }
  for (const [request, action] of smartLearningRequests) {
    if (!endSession && action === 'feedback') continue;
    request.abort();
    smartLearningRequests.delete(request);
  }
  smartLearningBusy = false;
  smartLearningTutorBusy = false;
  smartLearningRenderBusy(!endSession);
}

function smartLearningWaitingText(message) {
  const status = document.querySelector('#smartLearningWaiting span');
  if (status) status.textContent = message;
}

function smartLearningRenderBusy(refresh = true) {
  const busy = smartLearningTutorBusy || smartLearningBusy;
  const send = document.querySelector('[data-action="smart-learning-send"]');
  const start = document.getElementById('smartLearningStartNow');
  if (send) {
    send.disabled = busy;
    send.textContent = smartLearningTutorBusy ? '思考中…' : '发送 ↗';
    send.setAttribute?.('aria-label', smartLearningTutorBusy ? '思考中' : '发送');
  }
  if (start) { start.disabled = busy; if (busy) start.textContent = '正在安排…'; else if (refresh) smartLearningRenderNowSummary(); }
  const notice = document.getElementById('smartLearningWaiting');
  if (notice) notice.hidden = !busy;
  if (refresh) smartLearningTrackSession(smartLearningGetActiveActivity());
  if (!busy) {
    const plan = document.querySelector('[data-action="smart-learning-generate-plan"]');
    if (plan?.disabled) { plan.disabled = false; plan.textContent = '生成 / 更新计划'; }
  }
}

registerAction('smart-learning-cancel-request', function () {
  smartLearningCancelRequests();
  toastMsg('已停止，原来的进度已保留');
  smartLearningSetStatus('已停止本次请求，之前的学习进度还在。');
});

async function smartLearningCall(action, context, learningToolRounds) {
  const names = { tutor: '智能学习导师', feedback: '评价这次作答', material: '从资料设计活动', plan: '安排学习计划' };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  if (controller) smartLearningRequests.set(controller, action);
  const scope = smartLearningRequestScope(action !== 'feedback');
  try {
    const raw = await callAPI([], {
      learningAction: action, learningToolRounds, learningContext: smartLearningFitContext(context, learningToolRounds), taskType: 'smart-learning-' + action, taskLabel: names[action], signal: controller?.signal
    });
    if (!smartLearningScopeCurrent(scope) || controller?.signal.aborted) throw new Error('expired');
    return raw;
  } finally {
    if (controller) smartLearningRequests.delete(controller);
  }
}

function smartLearningFailure(error, action = '导师请求') {
  const message = String(error?.message || error);
  if (/daily|gift_quota|daily_limit/i.test(message)) return '今天的模型额度已用完。已保存的练习、回想和本地原题仍可使用。';
  if (/429|rate_limit/i.test(message)) return '当前请求较多或额度已用完，可以稍后重试。';
  if (/learning_context_too_large|API error 413/.test(message)) return '这一轮的材料和作答过长。进度已保留，可以缩短材料或分段练习。';
  if (/learning_tool_budget/.test(message)) return '这一轮查阅的材料较多，已暂停以保留剩余额度。可以缩小范围继续。';
  if (/401/.test(message)) return '登录已过期，请重新登录。';
  if (/provider_not_configured/.test(message)) return '教学模型还没有配置，已保存的内容仍可继续。';
  return action + '暂时没有完成，进度已保留。';
}

function smartLearningVoiceAvailability(profile) {
  const conditions = [profile.interests, profile.constraints].join(' ');
  const limits = smartLearningSessionConditions();
  const audio = !/不能听|不能放音|不要音频|静音|不方便听|没带耳机|只用文字/.test(conditions);
  const speech = !/不开麦|不录音|不要录音|不方便开口|不能说话|只用文字/.test(conditions);
  return {
    audio: !limits.textOnly && audio && smartLearningToolStatus?.audio !== false && typeof smartLearningVoiceSpec === 'function',
    speech: !limits.cannotSpeak && speech && smartLearningToolStatus?.speech !== false && typeof smartLearningVoiceSpec === 'function'
  };
}

function smartLearningResourceMenu(profile, minutes, skipDiagnostic = false) {
  const voice = smartLearningVoiceAvailability(profile);
  const goal = profile.goal;
  const analysis = typeof smartLearningAnalysisOptions === 'function' ? smartLearningAnalysisOptions() : undefined;
  const sameGoal = item => item && smartLearningActivityMatchesGoal(item, goal);
  const eligible = item => sameGoal(item) && (!skipDiagnostic || item.type !== 'diagnosis') &&
    (item.estimatedMinutes || 1) <= minutes && smartLearningResourcesFit(item, voice);
  const input = activity => smartLearningSessionConditions().lowInput && activity
    ? { typedResponses: smartLearningRequiredEntries(activity) } : {};
  const describe = item => ({ id: item.id, title: item.title, type: item.type, minutes: item.estimatedMinutes, ...input(item) });
  const available = {
    ...voice,
    fields: ['text', 'long', 'single', 'multi', 'order', 'match', 'scale', 'highlight', 'markWords', 'gaps', 'table', 'insert', 'build', 'dictation'], layouts: ['together', 'steps'],
    analysis, analysisBudgets: analysis && smartLearningAnalysisBudgets(analysis),
    widget: typeof smartLearningWidgetSpec === 'function', timed: true, followUps: true,
    sets: ['item', 'group', 'paper', 'delayed'],
    simulation: typeof smartLearningCanSimulate === 'function' && smartLearningCanSimulate(),
    languageReference: typeof smartLearningReferenceTool === 'function' && (!goal || smartLearningIsLanguageProfile(profile)),
    vocabulary: !skipDiagnostic && smartLearningIsLanguageProfile(profile) && typeof smartLearningVocabularyActivity === 'function',
    bank: [], task: [], recall: [], queue: [], resume: [], revise: [], revisit: smartLearningRevisitMenu(profile),
    lookup: smartLearningLookupMenu(profile), plan: !!profile.goal, dialogue: true
  };
  if (smartLearningIsLanguageProfile(profile) && !/不要.{0,4}(题库|真题)|不做.{0,4}(真题|题库)|只用.{0,4}(资料|材料)/.test(profile.constraints || '')) {
    const types = [['translate', '翻译', 2], ['reading', '阅读理解', 3], ['cloze', '词汇与语法运用', 3],
      ['listening', '听力理解', 2], ['summary', '概要写作', 10], ['writing', '书面表达', 18]];
    available.bankSource = '上海英语原题。客观题按题库核对，语言能力需相应证据。';
    available.bank = types.filter(([type, , min]) => min <= minutes && smartLearningBankRows(type).length &&
      (type !== 'listening' || !smartLearningSessionConditions().textOnly &&
        !/不方便听|静音|没带耳机|不听|不做听力|文字练习|不能听|只用文字/.test(profile.constraints + ' ' + profile.interests)))
      .map(([, name]) => name);
  }
  if (typeof smartLearningPassageMenu === 'function') available.passages = smartLearningPassageMenu(profile);
  const paused = getSetting('smartLearningPausedActivities', []);
  const queue = getSetting('smartLearningActivityQueue', []);
  available.resume = Array.isArray(paused) ? paused.filter(eligible).map(describe).slice(0, 4) : [];
  available.queue = Array.isArray(queue) ? queue.filter(eligible).map(describe).slice(0, 4) : [];
  available.task = (smartLearningGetPlan()?.tasks || []).filter(task => !['done', 'skipped', 'review'].includes(task.status)
    && (!skipDiagnostic || !smartLearningIsDiagnosticTask(task)) && task.minutes <= minutes && smartLearningResourcesFit(task.activity, voice))
    .map(({ id, title, minutes, type, activity }) => ({ id, title, minutes, type, ...input(activity) }));
  available.recall = smartLearningDueRecallCards(5).map(({ id, cue, skill, lastRating }) => ({ id, cue, skill, lastRating }));
  available.revise = smartLearningWorks(goal).filter(item => smartLearningCanRevise(item.activity)).map(({ id, title, at }) => ({ id, title, at })).slice(-3);
  return available;
}

// These sources have open-ended answers. Their feedback is always labeled as
// tutor feedback, even if the original paper supplies a reference answer.
function smartLearningOpenBank(profile, dimension, minutes, diagnosis, reason, excludeIds) {
  const config = {
    '翻译': ['translate', 'translation', 2, '将原句译成英文，使用题目括号中的提示词。', '语义完整，结构正确，表达自然。'],
    '概要写作': ['summary', 'writing', 10, '阅读材料，用自己的话完成英语概要。', '保留关键论点和逻辑关系，符合字数和改写要求。'],
    '书面表达': ['writing', 'writing', 18, '按照题目要求完成一篇英语作文。', '回应写作情境、读者和所有要求，组织清晰，表达准确。']
  };
  if (!Object.hasOwn(config, dimension) || !smartLearningIsLanguageProfile(profile)) return null;
  const [type, kind, duration, instruction, success] = config[dimension];
  if (duration > minutes) return null;
  const excluded = new Set([...excludeIds, ...smartLearningLog(profile.goal).map(item => item.sourceId)]);
  const interest = smartLearningBankInterestScorer(profile.interests);
  const rows = smartLearningBankRows(type).filter(item => item.id && !excluded.has(item.id) && item.paperTitle && item.origin &&
    smartLearningBankPlainText(type === 'summary' ? item.passage : item.prompt, type === 'summary' ? 2800 : 1800) &&
    (type !== 'translate' || smartLearningBankPlainText(item.ref, 1800)) &&
    (type !== 'writing' || !/下图|如图|图表|漫画|插图|下表|图片|图示|海报如下|所示/.test(item.prompt)));
  rows.sort((a, b) => interest(b.passage || b.prompt) - interest(a.passage || a.prompt));
  const row = rows[0];
  if (!row) return null;
  const normalized = smartLearningNormalizeActivity({
    type: diagnosis ? 'diagnosis' : kind, track: 'exam', title: dimension + ' · 原题',
    prompt: type === 'summary' ? row.taskPrompt || '请写出不超过 60 词的英文概要。' : row.prompt,
    material: type === 'summary' ? (typeof smartLearningPassageBody === 'function' ? smartLearningPassageBody(row, type) : row.passage) : '', instructions: instruction, success,
    answer: row.ref || row.referenceSummary || row.reference || '', estimatedMinutes: duration,
    rubric: [success, '认可传达相同意思的合理表达。'], diagnosticDimensions: [dimension],
    diagnosticMethod: dimension + ' · 原题', diagnosticReason: reason || '看看你能独立完成哪些部分，再确定最有用的练习。'
  }, { source: 'bank_writing', sourceId: row.id, goalKey: profile.goal, profile });
  if (!normalized) return null;
  normalized.sourceLabel = row.paperTitle + ' · ' + dimension + ' · 导师反馈';
  return normalized;
}

function smartLearningRequestBank(profile, dimension, minutes, diagnostic = false, reason = '', difficulty = '', excludeIds = []) {
  if (!smartLearningResourceMenu(profile, minutes).bank.includes(dimension)) return null;
  return smartLearningBankPick(profile, dimension, minutes, diagnostic ? 'diagnosis' : 'question', reason, difficulty, excludeIds)
    || smartLearningOpenBank(profile, dimension, minutes, diagnostic, reason, excludeIds);
}

function smartLearningVocabularyPick(profile, minutes) {
  if (!smartLearningIsLanguageProfile(profile) || typeof smartLearningVocabularyActivity !== 'function') return null;
  const excludeIds = smartLearningVocabularyRecords(profile.goal).flatMap(row => row.vocabularyResults?.map(entry => entry.id) || []);
  const raw = smartLearningVocabularyActivity(profile, { minutes, excludeIds });
  if (!raw) return null;
  const activity = smartLearningNormalizeActivity({ ...raw, track: 'language' }, { source: 'vocabulary', sourceId: raw.sourceId, profile, goalKey: profile.goal });
  return activity?.fields?.length === raw.vocabulary?.length && activity.fields.length ? activity : null;
}

function smartLearningResolveUse(use, profile, context, options) {
  if (!use || typeof use !== 'object') return {};
  const { availableTools, availableMinutes } = context;
  const withTarget = activity => {
    const targets = use.cefr && activity.source !== 'vocabulary' && typeof smartLearningCefrTargets === 'function'
      ? smartLearningCefrTargets(use.cefr) : [];
    return { activity: targets.length ? { ...activity, cefr: targets } : activity };
  };
  let activity;
  if (['passage', 'article'].includes(use.kind)) return smartLearningResolvePassage(use, profile, context, options);
  if (use.kind === 'plan' && availableTools.plan) return { plan: true };
  if (use.kind === 'preview') {
    const candidates = options.agent?.candidates;
    const preview = use.id ? candidates?.get(use.id) :
      candidates?.size === 1 ? candidates.values().next().value : options.preview;
    if (!preview) return { problem: '必须选择本轮实际查到的一个候选 id，或直接自行设计。' };
    return withTarget(use.diagnostic === true ? { ...preview, type: 'diagnosis', hints: [] } : preview);
  }
  if (use.kind === 'bank' && availableTools.bank.includes(use.dimension)) {
    const topic = typeof use.topic === 'string' ? smartLearningCleanText(use.topic, 120) : '';
    const target = { ...profile, interests: [topic, profile.interests].filter(Boolean).join('、'),
      requestedFocus: [topic, context.currentMessage].join(' ') };
    activity = smartLearningRequestBank(target, use.dimension, availableMinutes, use.diagnostic === true,
      smartLearningCleanText(use.reason, 500), smartLearningCleanText(use.difficulty, 40), options.excludeIds || []);
  } else if (use.kind === 'vocabulary' && availableTools.vocabulary) {
    activity = smartLearningVocabularyPick(profile, availableMinutes);
  } else if (['task', 'queue', 'resume', 'revise', 'recall'].includes(use.kind) &&
      availableTools[use.kind].some(row => row.id === use.id)) {
    return { resource: { kind: use.kind, id: use.id } };
  }
  return activity ? withTarget(activity) : { problem: '该资源当前不可用或没有符合时长的新题。请自行设计活动，不要声称来自题库。' };
}

function smartLearningLaunchResource(resource) {
  const { kind, id } = resource;
  if (kind === 'assignment') smartLearningStartSet(resource.assignment);
  else if (kind === 'task') smartLearningStartTask(id);
  else if (kind === 'queue') smartLearningStartQueuedActivity(smartLearningRemainingMinutes(), true, id);
  else if (kind === 'resume') smartLearningResumeActivity(id);
  else if (kind === 'revise') smartLearningReviseWork(id);
  else if (kind === 'recall') smartLearningStartRecall(id);
}

function smartLearningAvailableFallback(profile, options, explicit = false) {
  const minutes = smartLearningRemainingMinutes();
  if (!minutes || smartLearningGetActiveActivity() || !profile.goal) return false;
  const menu = smartLearningResourceMenu(profile, minutes, !explicit);
  if (!explicit) {
    for (const kind of ['queue', 'recall', 'task', 'resume']) {
      const item = menu[kind].find(row => row.type !== 'diagnosis' && !smartLearningIsDiagnosticTask(row));
      if (item) { smartLearningLaunchResource({ kind, id: item.id }); return true; }
    }
  }
  const focus = options.diagnosticFocus || smartLearningFocusFromText(profile.goal);
  if (options.track === 'language' && explicit && focus !== '词汇量') return false;
  if (smartLearningTargetKind(profile) !== 'shanghai_gaokao' && focus !== '词汇量' && options.track !== 'exam') return false;
  const step = smartLearningPendingStep(profile);
  const names = focus ? [focus] : [...new Set([step?.dimension, ...menu.bank])];
  for (const name of names) {
    if (!name) continue;
    const activity = name === '词汇量' && explicit ? smartLearningVocabularyPick(profile, minutes)
      : smartLearningRequestBank(profile, name, minutes, explicit, '', '', options.excludeIds || []);
    if (!activity) continue;
    if (explicit) return smartLearningPresentOffer(activity, profile, smartLearningDiagnosticReview(profile, Date.now(), '请诊断一下'));
    smartLearningBeginPractice(activity);
    return true;
  }
  return false;
}

function smartLearningRecentTutorEvidence(profile) {
  const log = smartLearningLog(profile.goal);
  const active = smartLearningGetActiveActivity();
  const hiddenCard = active?.status !== 'feedback' && active?.cardId;
  return log.filter(row => !row.excluded && (!hiddenCard || row.cardId !== hiddenCard)).slice(-7).map(row => ({
    id: row.id, at: row.at, track: row.track, activity: row.activityTitle || row.type, method: row.method, skill: row.skill, experiment: row.experiment,
    source: row.sourceLabel || row.source, verdict: row.verdict, assisted: row.assisted, selfReport: row.selfReport,
    attemptKind: row.attemptKind, repeated: row.repeated, incomplete: row.incomplete, cefr: row.cefr, paper: row.paper,
    participation: row.items?.map(({ id, status, verdict }) => ({ id, status, verdict })), comparison: row.comparison,
    summary: smartLearningCleanText(row.summary, 360), nextStep: smartLearningCleanText(row.nextStep, 260),
    evidence: smartLearningCleanText(row.evidence, 260), speech: row.speech, example: row.example
  }));
}

function smartLearningCheckActivity(activity, profile, context, explicit, raw) {
  if (!activity) return '';
  if (activity.estimatedMinutes > context.availableMinutes) return '请缩短活动，让学习者能在剩余时间完成。';
  if (raw?.widget && !activity.widget) return '自创互动请使用有 name 的控件和安全 HTML，不和 fields、speech 同时使用。请修正或改用普通控件。';
  if (raw?.simulation && (!activity.simulation || !activity.widget || activity.type === 'diagnosis' ||
      typeof smartLearningCanSimulate !== 'function' || !smartLearningCanSimulate()))
    return '互动推演只适用于支持本机 JavaScript 的普通 widget 练习。请检查 simulation.code，或换用静态互动。';
  if (raw?.timeLimitSeconds != null && !activity.timeLimitSeconds) return 'timeLimitSeconds 需要是 10–3600 秒的整数。';
  if (raw?.checkpoint === true && !activity.checkpoint) return '分题交卷需要至少两个有效作答字段。';
  if ((raw?.audio && !activity.audio) || (raw?.speech && !activity.speech) ||
      (raw?.fields?.length && raw.fields.length !== activity.fields?.length)) return '修正缺失的语音参数或作答控件。也可以自行设计等效活动。';
  if (activity.audio && !context.availableTools.audio || activity.speech && !context.availableTools.speech ||
      activity.audioUrl && smartLearningSessionConditions().textOnly) {
    return '当前语音工具或学习环境不支持这一项。可先说明还需要什么，或改成能完成的活动。';
  }
  const examIssue = typeof smartLearningExamIssue === 'function' && smartLearningExamIssue(activity, raw);
  if (examIssue) return examIssue;
  if (activity.type === 'listening' && !activity.audioUrl && (!activity.audio || activity.audio.role === 'example')) return '听力练习需要实际可播放的听力材料。';
  if (activity.type === 'speaking' && !activity.speech) return '口语练习需要实际录音与英文参考表达。书面构思请用其他名称。';
  if (activity.type !== 'diagnosis') return '';
  if (context.skipDiagnostic) return '已选择暂缓诊断，本轮不要再测。';
  if (activity.speech && activity.audio?.role === 'example') return '独立诊断前不要提供参考示范。';
  if (context.diagnosticFocus && !smartLearningDiagnosticScope(activity, profile).includes(context.diagnosticFocus)) {
    return '本次需要观察的具体分项为' + context.diagnosticFocus + '，请用能直接观察它的活动。';
  }
  if (context.requestedTrack && context.requestedTrack !== activity.track) return '请遵守学习者选择的分项类别。';
  if (!explicit && !context.reviews[activity.track]?.candidate && !activity.diagnosticReason) return '请直接开始教学，或说明为什么需要诊断。';
  if (!smartLearningPrepareOffer(activity, profile, { deferred: false })) return '请填写诊断原因和可由本次作答直接观察的分项。听力需要完整音频，朗读只能观察发音与流利度，词汇量用分层抽样。';
  return '';
}

function smartLearningNextProfile(profile, response, text, automatic) {
  const proposed = { ...profile };
  for (const [field, value] of Object.entries(response.profileUpdate || {})) {
    if (!value || (field === 'goal' && (profile.goal || automatic))) continue;
    if (['style', 'interests', 'constraints', 'startingPoint'].includes(field) &&
        (automatic || (typeof smartLearningLastingPreference === 'function' ? !smartLearningLastingPreference(text, value) :
          smartLearningTemporaryRequest(text) && !/以后|长期|一向|平时|一直|通常|今后|平常|usually|always/i.test(text)))) continue;
    if (field === 'focusSkills' && profile.focusSkills?.length) continue;
    if (field === 'focusSkills' || !profile[field] || (!automatic && text.includes(value) && ['style', 'interests', 'constraints', 'horizon'].includes(field))) proposed[field] = value;
  }
  // A first-turn project can arrive as a mission with an activity, even when
  // teach omits the duplicate profileUpdate. Keep the learner's own wording
  // as the goal key so the activity, answers and subsequent sessions agree.
  if (!proposed.goal && !automatic && text && response.mission?.objective &&
      ['survey', 'study', 'project'].includes(response.mission.kind) &&
      (response.rawActivity || response.set || response.use)) {
    proposed.goal = smartLearningCleanText(text, 1200);
  }
  return proposed;
}

// A passage contains several answer slots. Only enforce a clearly requested
// single original on this turn. The model still chooses the passage and item.
function smartLearningOriginalCountIssue(text, selected, automatic) {
  if (automatic || selected.activity?.source !== 'bank_set' || selected.activity.questionNumbers?.length <= 1) return '';
  const request = String(text || '').normalize('NFKC');
  if (/每篇|各[出选挑给来]?一|(?:别|不要|不止|不用).{0,5}[一1][道题]|(?:[两二三四五六七八九十]+|[2-9]|\d{2,})[篇道]|全[部套篇]|整[套篇卷]|所有[原试小]?题|[一1][篇套组份]|one (?:passage|set)/i.test(request)) return '';
  return /(?:一|1)[道个](?:[^\s，,。.!！？?、]{0,12})题|只(?:给我|来|出|要|挑|做)?一题|\b(?:a single|one)\s+(?:reading\s+)?(?:question|item)\b/i.test(request)
    ? '学习者本轮明确只要一道题。请保留完整阅读材料，用 use.questionNumbers 选择其中一道原题，或用单题 preview。' : '';
}

async function smartLearningRequestTeaching(profile, text, context, options, isCurrent) {
  options.agent = smartLearningAgentState();
  options.agent.run = options.run;
  let issue = '';
  let corrected = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await smartLearningRunAgent(profile, context, options, isCurrent);
    if (!isCurrent()) return null;
    const response = smartLearningTutorResponse(raw);
    const checked = typeof smartLearningStartStep === 'function' ? smartLearningStartStep(options.run, 'teach') : () => {};
    const proposed = smartLearningNextProfile(profile, response, text, options.automatic);
    if (response.lookup && !context.lookupResult && !corrected) {
      context.lookupResult = smartLearningLookup(response.lookup, profile, context, options);
      checked(context.lookupResult);
      smartLearningWaitingText('导师正在核对材料和学习记录…');
      continue;
    }
    const selected = response.set ? smartLearningSetResolve(response.set, proposed, context, options)
      : smartLearningResolveUse(response.use, proposed, context, options);
    let activity = selected.activity;
    if (!activity && !response.use && response.rawActivity) activity = typeof smartLearningCreateTutorActivity === 'function'
      ? smartLearningCreateTutorActivity(response.rawActivity, proposed, options)
      : smartLearningNormalizeActivity(response.rawActivity, { source: 'tutor', goalKey: proposed.goal, profile: proposed });
    const resource = selected.assignment ? { kind: 'assignment', assignment: selected.assignment } : selected.resource;
    issue = selected.problem || smartLearningOriginalCountIssue(text, selected, options.automatic);
    // Reconsider a high-input automatic recommendation once. This is advice,
    // not a ban on writing tasks or on a paper the learner asked to take.
    if (!issue && !corrected && context.automatic && context.sessionConditions?.lowInput &&
        smartLearningRequiredEntries(activity) > 1) {
      issue = '本次希望少打字。这个活动需要多处键盘作答。请考虑能观察相同目标的低输入方式。确需这项书面产出时可保留并说明原因。';
    }
    if (!response.reply || /^[\[{]/.test(response.reply)) issue = '请返回可解析的完整 JSON，reply 只写教学内容。';
    else if (activity?.type === 'diagnosis' && !proposed.goal) issue = '尚无目标。若已明确，请用 profileUpdate.goal 记录后布置任务，否则先询问目标。';
    else if (!activity && response.rawActivity?.materialPassageId) issue = '导入完整原文请用本轮查到的可展示篇目 id，也可省略 materialPassageId 直接自创。';
    else if (response.rawActivity && !response.use && !activity && proposed.goal) issue = '请提供完整的可执行活动，含 prompt。';
    else if (!issue) issue = smartLearningCheckActivity(activity, proposed, context, options.explicit, selected.activity ? null : response.rawActivity);
    if (!issue && activity?.audio?.role === 'stimulus') {
      const line = s => String(s || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');
      const visible = [response.reply, response.path?.next, response.path?.direction, response.need, ...activity.hints, activity.diagnosticReason].join(' ');
      if (line(activity.audio.text) && line(visible).includes(line(activity.audio.text))) issue = '请在交卷前隐藏听力原稿，别在讲解、对话或提示中展示。';
    }
    if (!issue && !response.need && !options.agent.gaps.length && options.requestedField) issue = smartLearningRequestedPractice(activity, options.requestedField, options.agent);
    if (!issue && response.followUps) issue = smartLearningPhaseSpec(activity, response.followUps, proposed, context, options);
    const revisitId = options.revisitId || response.revisitId;
    if (!issue && revisitId && !(response.need && !activity)) issue = smartLearningBindRevisit(activity, revisitId, context, proposed);
    if (!issue && options.explicit && !options.survey && proposed.goal && !context.skipDiagnostic && !response.need &&
        activity?.type !== 'diagnosis' && !selected.assignment?.parts.some(part => part.activity.type === 'diagnosis')) {
      issue = '请用 type=diagnosis 提出一项学习者请求的定向诊断，或说明缺少什么具体条件。';
    }
    if (!issue && context.availableTools.audio && !activity && !selected.plan && !resource && !response.demo &&
        /(?:sound\s*插件|安装.{0,6}插件|添加.{0,6}插件)/i.test(response.reply)) {
      issue = options.requestedField || /听写|默写|找错|跟读|dictation/i.test(text)
        ? '请只选择适合的英文练习原文和规则，使用 prepare_listening，由学习者自行点网页上的 ElevenLabs 播放器。'
        : '本站有独立朗读按钮。请仅用 demo.text 选出需要展示给学习者的英文原句，不需要你生成音频。';
    }
    if (!issue && options.taskId && !activity && !response.need) issue = '请提供一项具体活动来完成学习者选择的这项练习。';
    if ([response.use, response.rawActivity, response.set].filter(Boolean).length > 1)
      issue = '请只选择 use、activity、set 中的一种，将组合任务放入 set.parts。';
    if (response.lookup) issue = '已提供可用的查阅结果，本次直接教学，不再请求查阅。';
    if (options.finishScene && (activity || resource || selected.plan)) issue = '结束后只需要复盘本次真实发言，不再开始新任务。';
    if (!issue) {
      const demo = !activity && !resource && !selected.plan && context.availableTools.audio && response.demo?.role === 'example'
        ? smartLearningVoiceSpec({ audio: response.demo }).audio : undefined;
      if (selected.plan) {
        smartLearningWaitingText('导师正在制定可随时开始的学习计划…');
        checked();
        const planned = typeof smartLearningStartStep === 'function' ? smartLearningStartStep(options.run, 'plan') : () => {};
        const plan = await smartLearningRequestTasks(proposed, Math.max(1, Math.min(10, Number(response.use.taskCount) || 5)),
          Math.max(1, Math.min(180, Number(response.use.maxTaskMinutes) || Math.max(context.availableMinutes, 20))), text, {
            mission: { ...context.mission, ...response.mission }, planRationale: response.use.reason || response.path?.direction,
            calculations: options.agent.calculations?.slice(-3).map(({ purpose, result }) => ({ purpose, result }))
          });
        planned();
        if (!isCurrent()) return null;
        return { ...response, demo, proposed, plan };
      }
      checked({ activity, assignment: selected.assignment });
      return { ...response, demo, proposed, activity, resource, article: selected.article };
    }
    checked({ error: 'invalid_activity' });
    if (corrected) break;
    corrected = true;
    context.correction = issue;
    context.rejectedAction = { type: response.rawActivity?.type, title: response.rawActivity?.title,
      prompt: smartLearningCleanText(response.rawActivity?.prompt, 400), use: response.use,
      parts: response.set?.parts?.slice?.(0, 20)?.map?.(item => ({ id: item?.id, kind: item?.kind, title: item?.title })),
      fields: response.rawActivity?.fields?.slice?.(0, 12)?.map?.(field => ({ id: field?.id, kind: field?.kind })) };
  }
  throw new Error('invalid_teaching_action');
}

async function smartLearningSendMessage(textOverride = '', options = {}) {
  if (smartLearningTutorBusy || smartLearningBusy) return;
  if (smartLearningActiveGrades.size) { toastMsg('正在核对整组作答，请稍后继续。'); return; }
  const input = document.getElementById('smartLearningMessage');
  const text = smartLearningCleanText(textOverride || input?.value, 6000);
  if (!text) { input?.focus(); return; }
  smartLearningFlushDraft();
  const profile = smartLearningChooseProfile();
  const scope = smartLearningRequestScope(true);
  const intent = options.automatic ? '' : smartLearningDiagnosticIntent(text);
  const survey = !!options.survey || intent === 'request' && smartLearningBroadRequest(text);
  options = { ...options, survey, declined: intent === 'decline', explicit: !!options.explicit || intent === 'request' };
  if (!options.automatic) {
    options.inputRequest = smartLearningHandleInputRequest(text) || options.inputRequest;
    const changed = smartLearningSessionInput(text, options.inputRequest);
    const active = smartLearningGetActiveActivity();
    if (changed && active?.status === 'active' && !options.inputRequest?.submit) {
      const limits = smartLearningSessionConditions();
      if (limits.cannotSpeak && active.speech || limits.textOnly && (active.audio || active.audioUrl)) smartLearningPauseActivity(true);
    }
  }
  if (options.explicit && !options.declined) smartLearningDeferDiagnostics(profile.goal, 'requested', 0);
  smartLearningMissionStart(profile, text, options);
  if (intent === 'decline') {
    if (smartLearningGetActiveActivity()?.status === 'offered') smartLearningCloseDiagnosticOffer(1440, 'skipped');
    else smartLearningDeferDiagnostics(profile.goal, 'declined', 1440);
  }
  const previous = smartLearningGetActiveActivity();
  const previousId = previous?.id;
  const previousStatus = previous?.status;
  const isCurrent = () => {
    const active = smartLearningGetActiveActivity();
    return smartLearningScopeCurrent(scope) && active?.id === previousId && active?.status === previousStatus;
  };
  if (!textOverride && input) input.value = '';
  const userMessage = options.automatic ? null : smartLearningTutorMessage('user', text, { shortcut: !!options.shortcut });
  smartLearningRenderTutor();
  if (options.inputRequest?.submit && previous?.status === 'active') {
    await smartLearningSubmitActivity();
    return;
  }
  smartLearningTutorBusy = true;
  smartLearningWaitingText(options.automatic ? '导师正在安排下一步…' : '导师正在思考…');
  smartLearningRenderBusy();
  let committed = false;
  if (typeof smartLearningBeginRun === 'function') options.run = smartLearningBeginRun();
  const ready = options.run ? smartLearningStartStep(options.run, 'ready') : () => {};
  const finishRun = status => options.run ? smartLearningEndRun(options.run, status) : {};
  try {
    if (typeof apiFetch === 'function') await smartLearningCheckTools();
    if (!isCurrent()) return;
    ready();
    options.messageId = userMessage?.id;
    const context = smartLearningTutorContext(profile, text, options);
    const response = await smartLearningRequestTeaching(profile, text, context, options, isCurrent);
    if (!response || !isCurrent()) return;
    const { proposed, resource } = response;
    const changed = profile.goal !== proposed.goal;
    const actions = finishRun('done');
    // Committing the first goal invalidates the previous request scope.
    if (JSON.stringify(profile) !== JSON.stringify(proposed)) smartLearningUpdateProfile(proposed);
    committed = true;
    smartLearningMissionCommit(proposed, response, context, options);
    let activity = response.activity;
    const offer = activity?.type === 'diagnosis';
    const incoming = !!(activity || resource);
    const pending = previousStatus === 'submitted';
    const preserve = pending || (previousStatus === 'active' && !changed && !options.replace && !options.explicit && !options.taskId);
    const citations = typeof smartLearningCitations === 'function' ? smartLearningCitations(response.citations, options.agent) : [];
    const tutorMessage = smartLearningTutorMessage('tutor', response.reply, {
      ...(citations.length ? { citations } : {}),
      sourceUserMessageId: userMessage?.id, activityType: activity?.type || '', need: response.need,
      ...actions, ...(response.article ? { ...response.article, article: true } : activity?.passageId ? {
        passageId: activity.passageId, passageType: activity.passageType, passageLabel: activity.sourceLabel
      } : {}),
      memoryCount: options.agent.notes.length, gapCount: options.agent.gaps.length,
      ...(options.agent.statistics?.length ? { statistics: options.agent.statistics.at(-1) } : {}),
      ...(options.agent.trace.length ? { toolTrace: options.agent.trace.slice(0, 32) } : {}),
      ...(!offer && !pending && response.demo ? { demo: response.demo } : {})
    });
    if (typeof smartLearningHoldCalculations === 'function') smartLearningHoldCalculations(tutorMessage, options.agent);
    if (typeof smartLearningCommitNotebook === 'function') smartLearningCommitNotebook(proposed, response, context, options, tutorMessage);
    if (!offer && !pending) smartLearningRecallCardsFromResponse(response, tutorMessage.id);
    smartLearningUpdateScene(proposed, response.scene, userMessage, tutorMessage, options);
    if (response.plan) smartLearningApplyPlan(proposed, response.plan);
    smartLearningUpdatePath(proposed, response.path);
    smartLearningRecordEvent('tutor_turn', { sourceMessageId: tutorMessage.id, activityType: activity?.type || resource?.kind || 'none' });
    if (preserve && incoming && !pending) {
      smartLearningSuggestChange(activity, resource, tutorMessage.id);
    } else if (!preserve && resource) {
      smartLearningLaunchResource(resource);
    } else if (!preserve && activity) {
      if (options.taskId) {
        const plan = smartLearningGetPlan();
        const task = plan?.tasks.find(item => item.id === options.taskId && !['done', 'skipped'].includes(item.status));
        if (task) {
          Object.assign(activity, { taskId: task.id, milestoneId: task.milestoneId || '', planStage: task.stage || '' });
          task.activity = activity;
          if (!offer) { task.status = 'started'; plan.activeTaskId = task.id; }
          plan.updatedAt = new Date().toISOString(); setSetting('smartLearningPlan', plan);
        }
      }
      if (offer) smartLearningPresentOffer(activity, proposed, context.diagnosticReview);
      else smartLearningBeginPractice(activity);
    }
    if (preserve && !pending && !incoming) {
      smartLearningFlushDraft();
      const active = smartLearningGetActiveActivity();
      if (active?.id === previousId && active.status === 'active' &&
          (response.support || /提示|怎么做|怎么答|给我.*思路|答案|帮我改|hint|help me|give me a clue/i.test(text))) {
        active.tutorHelp = true;
        setSetting('smartLearningActiveActivity', active);
      }
    }
    if (!response.plan && (preserve || !incoming && !changed && JSON.stringify(profile) === JSON.stringify(proposed))) {
      smartLearningRenderTutor(); smartLearningRenderRecall(); smartLearningRenderPath();
    } else renderSmartLearningBoard();
    if (!incoming && !previous && proposed.goal) {
      smartLearningReadingTutor = true;
      if (changed) smartLearningTrackSession(null);
    }
    if (incoming && !preserve) smartLearningShowActivity();
    else if (response.plan) document.getElementById('smartLearningPlanHeading')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    else document.getElementById('smartLearningChat')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  } catch (error) {
    if (committed) {
      console.error('智能学习界面更新失败', error?.name);
      toastMsg('这一步未能完整显示，已保存的内容可刷新后查看。');
      return;
    }
    if (!isCurrent()) return;
    const fallback = !options.revisitId && !smartLearningMissionLive(profile) &&
      (options.automatic || options.explicit) && smartLearningAvailableFallback(profile, options, options.explicit);
    const issue = smartLearningFailure(error);
    smartLearningTutorMessage('tutor', issue + (fallback ? ' 先用当前可用的学习材料继续。' : ''), { notice: true, ...finishRun('failed') });
    smartLearningRecordEvent('tutor_error', { status: String(error?.message || '').match(/\b[45]\d{2}\b/)?.[0] || 'unavailable' });
    smartLearningRenderTutor();
    if (fallback) smartLearningShowActivity();
  } finally {
    finishRun('stopped');
    if (smartLearningScopeCurrent(scope)) { smartLearningTutorBusy = false; smartLearningRenderBusy(); }
  }
}
