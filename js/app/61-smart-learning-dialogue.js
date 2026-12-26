/* ============================================================
   App module: Smart Learning open dialogue and session preferences
   连续教学允许只在对话中推进。只有真实发言能成为复盘依据。
   ============================================================ */
'use strict';

let smartLearningConditions = { quiet: false, noMic: false, lowInput: false };

function smartLearningSessionConditions() {
  return { textOnly: smartLearningConditions.quiet, cannotSpeak: smartLearningConditions.noMic || smartLearningConditions.quiet,
    ...(smartLearningConditions.lowInput ? { lowInput: true } : {}) };
}

function smartLearningRenderConditions() {
  if (typeof smartLearningRenderPracticeChoices === 'function') smartLearningRenderPracticeChoices();
  const conditions = smartLearningSessionConditions();
  for (const control of document.querySelectorAll('[data-action="smart-learning-condition"]')) {
    const quiet = control.dataset.arg1 === 'quiet';
    control.setAttribute('aria-pressed', String(quiet ? conditions.textOnly : control.dataset.arg1 === 'lowInput' ? !!conditions.lowInput : conditions.cannotSpeak));
    control.disabled = control.dataset.arg1 === 'noMic' && conditions.textOnly;
  }
}

registerAction('smart-learning-condition', function () {
  const key = this.dataset.arg1;
  if (!Object.hasOwn(smartLearningConditions, key)) return;
  if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
  smartLearningConditions[key] = !smartLearningConditions[key];
  smartLearningRenderConditions();
  const limits = smartLearningSessionConditions();
  const active = smartLearningGetActiveActivity();
  if (limits.textOnly) {
    smartLearningStopAudio();
    if (typeof smartLearningStopDemo === 'function') smartLearningStopDemo();
  }
  if (active?.status === 'active' &&
      (limits.cannotSpeak && active.speech || limits.textOnly && (active.audio || active.audioUrl))) {
    smartLearningPauseActivity();
    toastMsg('已保留当前任务。点「现在开始」按新条件继续。');
  } else toastMsg('本次安排已调整，结束学习后会恢复。');
});

function smartLearningClearConditions() {
  smartLearningConditions = { quiet: false, noMic: false, lowInput: false };
  smartLearningRenderConditions();
}

function smartLearningScene(profile = smartLearningCurrentProfile()) {
  return smartLearningStoredList('smartLearningDialogues').find(scene => scene.goal === profile.goal) || null;
}

function smartLearningSceneContext(profile) {
  const scene = smartLearningScene(profile);
  if (!scene) return null;
  return {
    title: scene.title, brief: scene.brief, next: scene.next, opening: scene.opening, replies: scene.replies,
    firstExchange: scene.firstExchange, selectedLearnerQuotes: scene.quotes, updated: scene.at
  };
}

// Preserve the learner's original instructions and several early turns in a
// long interaction. Budget by characters so a lengthy answer cannot crowd out
// the whole remaining context. A current user message is sent separately.
function smartLearningConversationExcerpt(rows, scene, includeOpener = true) {
  const items = [];
  let left = scene ? 18000 : 12500;
  const limit = scene ? 28 : 14;
  for (const row of rows.slice(-limit).reverse()) {
    if (left <= 0) break;
    const text = smartLearningCleanText(row.text, Math.min(left, items.length ? 1300 : 3500));
    if (text) items.unshift({ id: row.id, role: row.role, text, at: row.at });
    left -= text.length;
  }
  if (includeOpener && !scene && rows.length > items.length) {
    const opener = rows.find(row => row.role === 'user');
    if (opener && !items.some(item => item.at === opener.at)) {
      items.unshift({ id: opener.id, role: opener.role, text: smartLearningCleanText(opener.text, 1100), at: opener.at });
    }
  }
  return items;
}

function smartLearningSaveScene(profile, scene) {
  const others = smartLearningStoredList('smartLearningDialogues').filter(item => item.goal !== profile.goal);
  setSetting('smartLearningDialogues', scene ? [scene, ...others].slice(0, 13) : others);
}

function smartLearningUpdateScene(profile, data, user, tutor, options = {}) {
  if (!profile.goal) return;
  const old = smartLearningScene(profile);
  const clean = (value, limit) => typeof value === 'string' ? smartLearningCleanText(value, limit) : '';
  if (!old && (!data || !clean(data.title, 70) || !clean(data.brief, 1200) || data.finish)) return;
  const opening = !old;
  const scene = old || {
    goal: profile.goal, id: 'dialogue-' + tutor.id, title: clean(data.title, 70),
    opening: clean(user?.text, 1400), firstExchange: clean(tutor.text, 850), replies: 0, quotes: []
  };
  scene.at = tutor.at;
  for (const [field, size] of [['brief', 1200], ['next', 360]]) {
    const value = clean(data?.[field], size);
    if (value) scene[field] = value;
  }
  // Never store a model paraphrase as a learner quote. In particular, the
  // starter request, quick actions and automatic prompts aren't attempts.
  if (!opening && user?.role === 'user' && !options.shortcut && !options.automatic && !options.sessionChange && !options.inputRequest && user.text) {
    scene.replies++;
    const quote = clean(user.text, 450);
    if (quote) {
      const quotes = [...(scene.quotes || []), quote];
      scene.quotes = quotes.length > 9 ? [quotes[0], ...quotes.slice(-8)] : quotes;
    }
  }
  if (data?.finish === true || options.finishScene) {
    if (scene.quotes.length && (data?.review || options.finishScene)) {
      const review = clean(data?.review, 650) || clean(tutor.text, 650);
      const activity = {
        id: scene.id, type: '对话复盘', title: scene.title, source: 'dialogue',
        goalKey: profile.goal, track: smartLearningIsLanguageProfile(profile) ? 'language' : 'skill',
        prompt: scene.opening || scene.title, diagnosticMethod: '连续对话'
      };
      const record = smartLearningRecordEvidence(activity, {
        verdict: 'formative', score: null, skill: scene.title, summary: review,
        evidence: scene.quotes.at(-1), nextStep: clean(data?.next, 300), abilityEvidence: []
      }, scene.quotes.at(-1));
      const history = smartLearningStoredList('smartLearningTutor');
      const reviewed = history.find(row => row.id === tutor.id);
      if (reviewed && record) {
        reviewed.recordId = record.id;
        setSetting('smartLearningTutor', history);
      }
    }
    smartLearningSaveScene(profile, null);
    smartLearningRenderProgress();
    return;
  }
  smartLearningSaveScene(profile, scene);
}

function smartLearningRenderScene() {
  const host = document.getElementById('smartLearningScene');
  if (!host) return;
  const scene = smartLearningScene();
  host.replaceChildren();
  host.hidden = !scene;
  if (!scene) return;
  const title = smartLearningLine('strong', '', scene.title);
  const details = smartLearningLine('details', '', '');
  const summary = smartLearningLine('summary', '', '');
  summary.append(title, smartLearningLine('span', '', scene.replies ? '已回应 ' + scene.replies + ' 次' : '进行中'));
  details.append(summary);
  if (scene.opening) details.append(smartLearningLine('p', '', '开场约定 · ' + scene.opening));
  if (scene.next) details.append(smartLearningLine('p', '', '下一步 · ' + scene.next));
  host.append(details);
  if (scene.replies) host.append(smartLearningButton('结束并复盘', 'smart-learning-scene-review'));
  host.append(smartLearningButton('退出情境', 'smart-learning-scene-end'));
}

registerAction('smart-learning-scene-review', function () {
  if (!smartLearningScene()?.replies || smartLearningTutorBusy || smartLearningBusy) return;
  void smartLearningSendMessage('结束当前情境并一起复盘。', {
    automatic: true, finishScene: true, practiceOnly: true,
    instruction: '本次结束情境。结合学习者的真实原话，给一个具体改进和下次可验证的行动，不再提问或另出活动。'
  });
});

registerAction('smart-learning-scene-end', function () {
  if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
  smartLearningSaveScene(smartLearningCurrentProfile(), null);
  smartLearningRenderScene();
  smartLearningTutorMessage('tutor', '这段演练已结束。接下来可以换个情境，或继续其他学习内容。', { sceneEnded: true });
  smartLearningRenderTutor();
});

// Only learner-authored words can be pinned. A model reply can neither
// overwrite the learner's instructions nor mark itself as a lasting preference.
registerAction('smart-learning-pin-instruction', function () {
  const profile = smartLearningCurrentProfile();
  const row = smartLearningTutorRows(profile.goal).find(item => item.id === this.dataset.arg1 && item.role === 'user' && !item.shortcut);
  if (!row?.text || !profile.goal || row.text.length > 2400) return;
  const field = document.getElementById('smartLearningAgreements');
  const goal = document.getElementById('smartLearningGoal');
  if (goal && goal.value.trim() !== profile.goal) {
    toastMsg('正在编辑其他目标，先保存或切回原目标再记住这条约定。');
    return;
  }
  const current = field?.value.trim() ?? profile.agreements;
  const exists = current.split('\n\n').includes(row.text);
  const text = [current, row.text].filter(Boolean).join('\n\n');
  if (exists || text.length > 2400 || current !== profile.agreements) {
    const editor = document.getElementById('smartLearningPreferences');
    if (editor) editor.open = true;
    if (!exists && text.length <= 2400 && field) field.value = text;
    field?.focus();
    if (!exists) toastMsg(text.length > 2400 ? '约定较长，精简后再保存。' : '已加到编辑框，请一起保存偏好。');
    return;
  }
  smartLearningUpdateProfile({ ...profile, agreements: text });
  if (field) field.value = text;
  if (smartLearningRenderedProfile) smartLearningRenderedProfile.smartLearningAgreements = text;
  smartLearningRenderTutor();
  toastMsg('已记到当前目标的长期约定，可以在偏好中编辑。');
});

registerAction('smart-learning-new-goal', function () {
  const field = document.getElementById('smartLearningGoal');
  if (!field) return;
  for (const id of Object.keys(smartLearningRenderedProfile || {})) {
    const input = document.getElementById(id);
    if (input) input.value = '';
  }
  const custom = document.getElementById('smartLearningFocusFields');
  if (custom) custom.hidden = false;
  const presets = document.getElementById('smartLearningGoalTemplates');
  if (presets) presets.open = true;
  field.focus();
  smartLearningSetStatus('写下新目标并保存，原来的目标和进度可以随时切回。');
});
