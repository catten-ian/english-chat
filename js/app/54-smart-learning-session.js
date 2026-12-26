/* ============================================================
   App module: Smart Learning session and activity controls
   本次可用时间、题库作答与反馈后的下一步。
   ============================================================ */
'use strict';

let smartLearningGoalRevision = 0;
let smartLearningPlanningRevision = 0;
let smartLearningReadingTutor = false;
let smartLearningPracticeClock = null;
let smartLearningAudio = null;

function smartLearningOwner() {
  return typeof currentUser === 'function' ? currentUser() : '';
}

function smartLearningRequestScope(planning = false) {
  return { owner: smartLearningOwner(), goal: smartLearningCurrentProfile().goal, revision: smartLearningGoalRevision,
    ...(planning ? { planning: smartLearningPlanningRevision } : {}) };
}

function smartLearningScopeCurrent(scope) {
  return (scope.planning === undefined || scope.planning === smartLearningPlanningRevision)
    && scope.owner === smartLearningOwner() && scope.revision === smartLearningGoalRevision && scope.goal === smartLearningCurrentProfile().goal
    && (typeof smartLearningVoiceOwnerMatches !== 'function' || smartLearningVoiceOwnerMatches());
}

function smartLearningShowActivity() {
  const host = document.getElementById('smartLearningActivityHost');
  const focus = host?.querySelector?.('.sl-activity-feedback, .sl-activity-pending');
  (focus || host)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

// Active work time is local to this visit. Switching views, waiting for an API,
// accepting an offer and pausing must never spend the learner's time budget.
function smartLearningRemainingMinutes(now = Date.now()) {
  const clock = smartLearningPracticeClock;
  if (!clock || !smartLearningScopeCurrent(clock.scope)) return smartLearningAvailableMinutes();
  const elapsed = clock.elapsed + (clock.from ? Math.max(0, now - clock.from) : 0);
  return Math.max(0, Math.ceil((clock.budget - elapsed) / 60000));
}

function smartLearningRenderSession() {
  const host = document.getElementById('smartLearningSession');
  if (!host) return;
  host.hidden = !smartLearningPracticeClock;
  if (host.hidden) return;
  const remaining = smartLearningRemainingMinutes();
  const label = document.getElementById('smartLearningSessionTime');
  if (label) label.textContent = remaining ? '本次还剩约 ' + remaining + ' 分钟' : '时间到了，可以写完再停';
}

function smartLearningTrackSession(activity, now = Date.now()) {
  if (typeof smartLearningTimeTick === 'function') {
    if (smartLearningStopwatch) smartLearningStopwatch.away = activity?.status === 'away';
    smartLearningTimeTick(now);
  }
  const reading = !activity && smartLearningReadingTutor && !smartLearningTutorBusy && !smartLearningBusy;
  const waiting = typeof smartLearningWaitingForAudio === 'function' && smartLearningWaitingForAudio(activity);
  const running = (activity?.status === 'active' || reading) && !waiting && !smartLearningTutorBusy && !smartLearningBusy && !document.hidden &&
    (typeof currentMode === 'undefined' || currentMode === 'smart-learning') && !document.body?.classList?.contains('home-open');
  if (smartLearningPracticeClock && !smartLearningScopeCurrent(smartLearningPracticeClock.scope)) smartLearningClearClock();
  if (running && !smartLearningPracticeClock) {
    smartLearningPracticeClock = { scope: smartLearningRequestScope(), budget: smartLearningAvailableMinutes() * 60000, from: null, elapsed: 0 };
  }
  const clock = smartLearningPracticeClock;
  if (clock) {
    if (!running && clock.from) clock.elapsed += Math.max(0, now - clock.from);
    clock.from = running ? clock.from || now : null;
    if (running && !clock.timer && typeof setInterval === 'function') clock.timer = setInterval(smartLearningRenderSession, 15000);
    if (!running && clock.timer) { clearInterval(clock.timer); clock.timer = null; }
  }
  smartLearningRenderSession();
}

function smartLearningResetBudget(minutes) {
  const clock = smartLearningPracticeClock;
  if (!clock) return;
  clock.elapsed = 0; clock.budget = minutes * 60000;
  if (clock.from) clock.from = Date.now();
  smartLearningRenderSession();
}

function smartLearningClearClock() {
  if (smartLearningPracticeClock?.timer) clearInterval(smartLearningPracticeClock.timer);
  smartLearningPracticeClock = null;
  smartLearningRenderSession();
}

function smartLearningEndSession() {
  smartLearningReadingTutor = false;
  smartLearningClearConditions();
  smartLearningCancelRequests(true);
  if (typeof smartLearningStopDemo === 'function') smartLearningStopDemo();
  if (typeof smartLearningStopVoice === 'function') smartLearningStopVoice({ leave: true });
  smartLearningClearClock();
  smartLearningStopAudio();
}

function smartLearningFlushDraft() {
  if (typeof smartLearningFlushWidget === 'function') smartLearningFlushWidget();
  if (typeof smartLearningStoreTime === 'function') smartLearningStoreTime(smartLearningGetActiveActivity());
  clearTimeout(smartLearningDraftSaveTimer);
  const active = smartLearningGetActiveActivity();
  if (active?.status === 'active' && active.fields?.length) {
    const { responses, answer } = smartLearningReadFields(active);
    if (JSON.stringify(responses) !== JSON.stringify(active.responses)) {
      active.responses = responses;
      active.draft = answer.slice(0, 24000);
      setSetting('smartLearningActiveActivity', active);
    }
    return;
  }
  const input = document.getElementById('smartLearningActivityAnswer');
  if (active?.widget || active?.status !== 'active' || !input || input.dataset?.activityId !== active.id) return;
  if (active.draft !== input.value) {
    active.draft = input.value.slice(0, 5000);
    setSetting('smartLearningActiveActivity', active);
  }
}

function smartLearningLeaveView() {
  if (typeof smartLearningStopSimulation === 'function') smartLearningStopSimulation();
  smartLearningFlushDraft();
  if (typeof smartLearningStopDemo === 'function') smartLearningStopDemo();
  if (typeof smartLearningStopVoice === 'function') smartLearningStopVoice({ leave: true });
  smartLearningTrackSession({ status: 'away' });
  smartLearningStopAudio();
}

function smartLearningFinishSession() {
  const activity = smartLearningGetActiveActivity();
  if (activity?.status === 'feedback') {
    if (activity.cardId || activity.setId) smartLearningPauseActivity(true);
    else setSetting('smartLearningActiveActivity', null);
  } else if (activity) smartLearningPauseActivity(true);
  const step = smartLearningPendingStep();
  smartLearningEndSession();
  renderSmartLearningBoard();
  smartLearningSetStatus(step ? '本次已保存，下次' + step.title : '进度已保存，随时可以继续', 'ready');
}

registerAction('smart-learning-extend', function () {
  const clock = smartLearningPracticeClock;
  if (!clock) return;
  clock.budget += (5 - Math.min(0, (clock.budget - clock.elapsed - (clock.from ? Date.now() - clock.from : 0)) / 60000)) * 60000;
  smartLearningRenderSession();
});
registerAction('smart-learning-finish', function () { smartLearningFinishSession(); });
registerAction('smart-learning-view-plan', function () {
  document.getElementById('smartLearningPlanHeading')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
});
registerAction('smart-learning-toggle-progress', function () {
  setSetting('smartLearningProgressOpen', !getSetting('smartLearningProgressOpen', false));
  smartLearningRenderProgress();
});
registerAction('smart-learning-view-progress', function () {
  setSetting('smartLearningProgressOpen', true);
  smartLearningRenderProgress();
  document.getElementById('smartLearningProgressHeading')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
});
registerAction('smart-learning-view-materials', function () {
  document.getElementById('smartLearningSourcesHeading')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
});
registerAction('smart-learning-edit-goal', function () {
  document.getElementById('smartLearningGoal')?.focus();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    smartLearningLeaveView();
    if (typeof flushSettingSync === 'function') flushSettingSync();
  }
  else if (typeof currentMode !== 'undefined' && currentMode === 'smart-learning') {
    const activity = smartLearningGetActiveActivity();
    if (activity?.speech || activity?.audio) smartLearningRenderActivity(activity);
    smartLearningTrackSession(activity);
  }
});
if (typeof window !== 'undefined') window.addEventListener?.('pagehide', () => {
  smartLearningLeaveView();
  if (typeof flushSettingSync === 'function') flushSettingSync();
});

function smartLearningButton(text, action, id, value) {
  const button = document.createElement('button');
  button.type = 'button'; button.textContent = text; button.dataset.action = action;
  if (id !== undefined) button.dataset.arg1 = id;
  if (value !== undefined) button.dataset.arg2 = value;
  return button;
}

function smartLearningLine(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function smartLearningStopAudio() {
  const state = smartLearningAudio;
  if (!state) return;
  smartLearningAudio = null;
  state.player.pause();
  state.player.onended = state.player.ontimeupdate = state.player.onerror = null;
  state.button.textContent = '播放原音';
  state.meter.value = 0;
}

function smartLearningRenderBank(activity, card) {
  if (activity.audioUrl) {
    const audio = document.createElement('div'); audio.className = 'sl-bank-audio';
    const play = smartLearningButton('播放原音', 'smart-learning-audio', activity.id);
    const meter = document.createElement('progress'); meter.max = 1; meter.value = 0;
    meter.setAttribute('aria-label', '听力播放进度');
    const info = smartLearningLine('span', 'sl-audio-state', activity.audioHeard ? '已听完' : activity.fullAudio ? '整卷原音' : activity.passageAudioUrl || activity.audioPlaylist?.length > 1 ? '材料和提问' : '对话和提问');
    audio.append(play, meter, info); card.append(audio);
  }
  if (activity.source === 'bank_set') return;
  const choices = document.createElement('fieldset');
  choices.className = 'sl-bank-options';
  choices.append(smartLearningLine('legend', 'sl-choice-label', '选择一个答案'));
  activity.options.forEach((text, index) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'smartLearningOption'; radio.value = String(index);
    radio.checked = activity.selectedIndex === index;
    radio.disabled = activity.status !== 'active';
    radio.dataset.action = 'smart-learning-select-answer'; radio.dataset.arg1 = activity.id;
    label.append(radio, smartLearningLine('span', 'sl-letter', 'ABCD'[index]), smartLearningLine('span', 'sl-option-text', text));
    if (activity.status === 'feedback') {
      if (index === activity.correctIndex) label.className = 'is-correct';
      else if (index === activity.selectedIndex) label.className = 'is-incorrect';
    }
    choices.append(label);
  });
  card.append(choices);
}

registerAction('smart-learning-select-answer', function (event) {
  if (event.type !== 'change') return;
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.id !== this.dataset.arg1 || activity.status !== 'active' || !this.checked || !/^[0-3]$/.test(this.value)) return;
  activity.selectedIndex = Number(this.value);
  setSetting('smartLearningActiveActivity', activity);
});

registerAction('smart-learning-audio', function () {
  const activity = smartLearningGetActiveActivity();
  if (!activity || !['bank', 'bank_set'].includes(activity.source) || activity.id !== this.dataset.arg1) return;
  let urls = [activity.passageAudioUrl, activity.audioUrl].filter(Boolean);
  if (activity.source === 'bank_set') {
    const item = smartLearningCurrentPassage(activity.passageId, 'listening');
    const selected = smartLearningPassageSelection(item, activity.questionNumbers);
    if (!selected) return;
    urls = smartLearningOriginalAudio(item, selected);
    if (!urls.length || JSON.stringify(urls) !== JSON.stringify(activity.audioPlaylist)) return;
  } else if (!urls.length || !urls.every(url => /^img\/exam-assets\/shanghai-2027-1\/bkres\/\d+\.mp3$/.test(url))) return;
  if (typeof smartLearningStopDemo === 'function') smartLearningStopDemo();
  const bar = this.closest('.sl-bank-audio');
  const info = bar.querySelector('.sl-audio-state');
  const meter = bar.querySelector('progress');
  const failure = state => {
    if (smartLearningAudio !== state) return;
    smartLearningStopAudio();
    info.textContent = '播放失败，请重试';
  };
  if (smartLearningAudio?.button === this) {
    const state = smartLearningAudio;
    if (state.player.paused) {
      this.textContent = '暂停';
      state.player.play().catch(() => failure(state));
    } else { state.player.pause(); this.textContent = '继续播放'; }
    return;
  }
  smartLearningStopAudio();
  const scope = smartLearningRequestScope();
  const play = index => {
    const player = new Audio(urls[index]);
    const state = { button: this, player, meter };
    smartLearningAudio = state;
    this.textContent = '暂停';
    info.textContent = activity.fullAudio ? '整卷原音' : urls.length === 1 ? '听对话' : index === 0 ? '听材料' :
      activity.questionNumbers ? '第 ' + activity.questionNumbers[index - 1] + ' 题' : '听提问';
    player.ontimeupdate = () => { if (player.duration) meter.value = player.currentTime / player.duration; };
    player.onerror = () => failure(state);
    player.onplaying = () => {
      if (smartLearningAudio !== state || !smartLearningScopeCurrent(scope) || typeof smartLearningTimedAudioStarted !== 'function') return;
      const current = smartLearningGetActiveActivity();
      if (current?.id === activity.id) smartLearningTimedAudioStarted(current);
    };
    player.onended = () => {
      if (smartLearningAudio !== state) return;
      smartLearningStopAudio();
      const latest = smartLearningGetActiveActivity();
      if (latest?.id !== activity.id || !smartLearningScopeCurrent(scope)) return;
      if (index + 1 < urls.length) return play(index + 1);
      latest.audioHeard = true;
      setSetting('smartLearningActiveActivity', latest);
      this.textContent = '重听原音'; info.textContent = '已听完'; meter.value = 1;
    };
    player.play().catch(() => failure(state));
  };
  play(0);
});

function smartLearningCorrectionControls(record, compact = false) {
  const node = document.createElement('div'); node.className = 'sl-correction-controls';
  if (record.excluded) {
    node.append(smartLearningLine('span', '', '已排除 · ' + record.excluded),
      smartLearningButton('撤销', 'smart-learning-correct-observation', record.id, 'restore'));
  } else {
    if (!compact) node.append(smartLearningLine('span', '', '这次表现有偏差？'));
    for (const [reason, text] of [['guess', '猜对了'], ['seen', '我见过这题'], ['mistaken', '导师误判']]) {
      if (reason === 'guess' && record.verdict !== 'secure') continue;
      node.append(smartLearningButton(text, 'smart-learning-correct-observation', record.id, reason));
    }
  }
  return node;
}

function smartLearningFeedbackDetails(activity, feedback) {
  const record = smartLearningLog().find(row => row.id === activity.recordId);
  if (!record) return;
  if (record.assisted) feedback.append(smartLearningLine('p', 'sl-assisted', record.assisted + ' · 这次只记作练习，不计入独立表现。'));
  if (activity.type === 'diagnosis' && !record.excluded && !record.assisted) {
    if (!record.dimensions.length || ['uncertain', 'formative'].includes(record.verdict)) {
      feedback.append(smartLearningLine('p', 'sl-assisted', '这次证据不够，暂不更新水平判断。'));
    } else if (activity.source !== 'vocabulary') {
      for (const row of activity.feedback.abilityEvidence || []) {
        feedback.append(smartLearningLine('p', 'sl-observation', row.dimension + ' · ' + row.observed));
      }
    }
  }
  feedback.append(smartLearningCorrectionControls(record));
  if (!activity.cardId && activity.nextTeachingStep) {
    const step = activity.nextTeachingStep;
    const next = document.createElement('div'); next.className = 'sl-next-step';
    next.append(smartLearningLine('strong', '', '接下来 · ' + step.title), smartLearningLine('p', '', step.why));
    feedback.append(next);
  }
}

function smartLearningDiagnosticCard(activity, card) {
  const diagnostic = document.createElement('div'); diagnostic.className = 'sl-diagnostic-note';
  diagnostic.append(smartLearningLine('div', 'sl-dimensions', (activity.diagnosticDimensions || []).join(' · ')));
  if (activity.status === 'offered') {
    diagnostic.append(smartLearningLine('p', '', activity.diagnosticReason),
      smartLearningLine('p', '', smartLearningDiagnosticImpact(activity)));
    card.append(diagnostic);
    const actions = document.createElement('div'); actions.className = 'sl-activity-actions sl-diagnostic-offer-actions';
    const start = smartLearningButton('开始这次短诊断', 'smart-learning-diagnostic-start'); start.className = 'sl-primary';
    actions.append(start, smartLearningButton('稍后再做', 'smart-learning-diagnostic-defer'),
      smartLearningButton('这次先练习', 'smart-learning-diagnostic-skip'));
    card.append(actions, smartLearningLine('p', 'sl-offer-footnote', '只用来安排接下来的学习，不换算考试总分或认证等级。'));
    return true;
  }
  if (activity.source !== 'vocabulary') card.append(diagnostic);
  return false;
}

function smartLearningFocusFromText(text) {
  if (/词汇量|vocabulary size/i.test(text)) return '词汇量';
  if (/翻译|中译英|translation/i.test(text)) return '翻译';
  if (/概要|summary/i.test(text)) return '概要写作';
  if (/作文|写作|writing/i.test(text)) return '书面表达';
  if (/口语|朗读|speaking/i.test(text)) return '口语表达';
  if (/听力|听辨|听懂|listening/i.test(text)) return '听力理解';
  if (/完形|词汇|语法|cloze|grammar/i.test(text)) return '词汇与语法运用';
  if (/阅读|精读|读懂|reading/i.test(text)) return '阅读理解';
  return '';
}

function smartLearningIsDiagnosticTask(task) {
  return task?.type === 'diagnosis' || task?.activity?.type === 'diagnosis';
}

function smartLearningFittingTask(profile, minutes, allowOffer = true) {
  const review = smartLearningDiagnosticReview(profile);
  return smartLearningGetPlan()?.tasks.find(task => !['done', 'skipped'].includes(task.status)
    && Number(task.minutes) <= minutes && smartLearningResourcesFit(task.activity, smartLearningVoiceAvailability(profile))
    && (!smartLearningIsDiagnosticTask(task) || (allowOffer && review.candidate && task.status !== 'review')));
}


function smartLearningChooseProfile() {
  const form = smartLearningReadProfileForm();
  const current = smartLearningCurrentProfile();
  if (!form.goal || JSON.stringify(form) === JSON.stringify(current)) return current;
  smartLearningUpdateProfile(form);
  renderSmartLearningBoard();
  return smartLearningCurrentProfile();
}

async function smartLearningRequestDiagnostic(focus = '', track = '') {
  if (smartLearningBusy || smartLearningTutorBusy) return;
  const profile = smartLearningChooseProfile();
  const current = smartLearningGetActiveActivity();
  if (current?.status === 'submitted') { smartLearningShowActivity(); return; }
  if (current?.type === 'diagnosis' && ['offered', 'active'].includes(current.status)
    && (!track || current.track === track) && (!focus || current.diagnosticDimensions?.includes(focus))) { smartLearningShowActivity(); return; }
  const minutes = smartLearningRemainingMinutes();
  if (!minutes) { smartLearningRenderSession(); toastMsg('本次时间已用完，可以延长 5 分钟或先结束'); return; }
  if (!profile.goal) {
    const input = document.getElementById('smartLearningMessage');
    if (input && !input.value.trim()) input.value = '帮我诊断一下我的水平，我想学的是';
    input?.focus();
    toastMsg('先告诉导师想学什么，或选一个常用目标');
    return;
  }
  const request = !focus && !track ? '请先全面了解我目前的水平，据此安排接下来的学习。' : '请帮我诊断一下' + (track ? smartLearningTrackTitle(track) + '中的' : '') + (focus || '当前') + '水平。';
  const review = { ...smartLearningDiagnosticReview(profile, Date.now(), request, track || smartLearningDefaultTrack(profile)),
    deferred: false, requestedByLearner: true, candidate: true };
  const local = focus === '词汇量' ? smartLearningVocabularyPick(profile, minutes)
    : focus && track === 'exam' ? smartLearningRequestBank(profile, focus, minutes, true) : null;
  if (local && smartLearningPresentOffer(local, profile, review)) {
    smartLearningTutorMessage('tutor', local.diagnosticReason);
    smartLearningRenderTutor();
    return;
  }
  await smartLearningSendMessage(request, { minutes, diagnosticFocus: focus, track, explicit: true, shortcut: true,
    survey: !focus && !track, instruction: focus || track ? '按选定的分项了解学习者。' : '' });
}

function smartLearningBeginPractice(activity, intro = '') {
  const current = smartLearningGetActiveActivity();
  if (!activity || !smartLearningActivityMatchesGoal(activity, smartLearningCurrentProfile().goal)) return;
  if (current?.status === 'submitted' && smartLearningEvaluationInFlight.has(current.id)) { smartLearningShowActivity(); return; }
  if (current && current.id !== activity.id) smartLearningPauseActivity(true);
  if (intro) { smartLearningTutorMessage('tutor', intro); smartLearningRenderTutor(); }
  smartLearningSetActiveActivity(activity);
  smartLearningShowActivity();
}

async function smartLearningArrangePractice({ excludeIds = [], afterFeedback = false } = {}) {
  if (smartLearningBusy || smartLearningTutorBusy) return;
  const profile = smartLearningChooseProfile();
  const active = smartLearningGetActiveActivity();
  if (active && !(active.setId && smartLearningSetCoversActivity(active))) { smartLearningShowActivity(); return; }
  const minutes = smartLearningRemainingMinutes();
  // A reload during grading can leave a deliberately hidden activity. Take
  // the learner back to the paper controls, never to an empty activity host.
  const paper = active ? smartLearningFindSet(active.setId) : !afterFeedback && smartLearningSets(profile).find(set =>
    ['review', 'active', 'paused', 'grading', 'interrupted'].includes(set.phase) ||
    set.phase === 'waiting' && set.dueAt <= Date.now());
  if (paper) {
    if (!paper.submittedAt && ['paused', 'active'].includes(paper.phase)) {
      const next = smartLearningSetResumeIndex(paper);
      if (next !== -1) {
        if (!minutes || paper.parts[next].activity.estimatedMinutes > minutes)
          toastMsg('本次剩余时间较短，可以调整时长或自行选择要做的部分。');
        else if (smartLearningOpenPart(paper.id, next)) return;
      }
    }
    smartLearningRenderSet();
    smartLearningShowSet(paper.id);
    return;
  }
  if (!minutes) { smartLearningFinishSession(); return; }
  const step = smartLearningPendingStep(profile);
  const mission = smartLearningMissionLive(profile);
  const event = afterFeedback ? 'continue_after_activity' : 'start_or_resume';
  const request = !profile.goal && !mission ? '帮助明确学习目标。' :
    mission ? '继续当前整体任务。请结合新证据和待了解的问题，自主决定下一步。' : '按现有目标和进度继续。';
  await smartLearningSendMessage(request, { automatic: true, minutes, excludeIds, step, event });
}

registerAction('smart-learning-request-diagnostic', function () { void smartLearningRequestDiagnostic(this.dataset.arg1 || '', this.dataset.arg2 || ''); });
