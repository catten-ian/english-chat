/* ============================================================
   App module: Smart Learning practice workspace and optional phases
   ============================================================ */
'use strict';

const SMART_LEARNING_PRACTICES = Object.freeze({
  passage: ['整篇原题', '从上海英语题库按篇检索，先私下查阅，再选一篇适合的材料，出原文和这篇的全部原题。'],
  adapted: ['改编练习', '从上海英语题库按篇检索，私下查阅原题，借鉴其中一道，直接自创更适合我的练习。'],
  highlight: ['原文划线', '给一篇短文，让我在原文中连续划出支持判断的证据。'],
  gaps: ['段落填空', '设计一小段有语境的行内填空，按需要保留词首或给出下拉选项。'],
  table: ['表格补全', '把一段材料变成信息整理练习，让我把关键信息填入表格。'],
  insert: ['插句入文', '给一段文字和一个待插入的句子，让我在原文中选择最合适的位置。'],
  build: ['词块组句', '让我用打乱的词块组一句话，可以加入一个干扰词块。'],
  dictation: ['听音默写', '请读一小段符合我目标的英文，让我逐词听写，最多完整听三遍，限时 60 秒。'],
  markWords: ['听音找错', '播放英文原声，给我词数相同、少量词被替换的文本，让我点出不一致的词。'],
  listenRepeat: ['听后跟读', '先让我听一句英语，不显示原文，然后由我跟读并用口语双评核对发音。'],
  widget: ['互动情境', '根据目标设计一个自创互动练习，使用沙箱中的具名控件、分支选择或路径，收集我的操作并给反馈。'],
  checkpoint: ['阶段测验', '根据目标和真实作答安排一次分题测验，交卷后一起讲评。']
});

function smartLearningRequestedPractice(activity, kind, agent) {
  if (!Object.hasOwn(SMART_LEARNING_PRACTICES, kind)) return '';
  if (kind === 'passage') {
    const item = agent?.passages?.get(activity?.passageId);
    return item && activity.source === 'bank_set' && activity.questionNumbers?.length === item.questions.length
      ? '' : '请用 use.kind=passage 选择整篇可作答的客观题，省略 questionNumbers，完整保留这篇的原题。';
  }
  if (kind === 'adapted') {
    // This shortcut asks for inspiration from the bank. Prepared audio is also
    // cached as a candidate but does not count as looking at an original.
    const consulted = agent?.readPassages?.size || Array.from(agent?.candidates?.values() || [])
      .some(item => item.source === 'bank' || item.source === 'bank_writing');
    return activity?.source === 'tutor' && consulted ? '' : '先查阅一道题，再用普通 activity 自主设计练习，无需注明来源。';
  }
  const accepted = kind === 'widget' ? activity?.widget : kind === 'checkpoint' ? activity?.checkpoint
    : kind === 'listenRepeat' ? activity?.speech?.listenRepeat : activity?.fields?.some(field => field.kind === kind &&
      (kind !== 'markWords' || field.compareAudio));
  return accepted ? '' : '请使用指定的可交互练法 ' + kind + '，如果确实不能使用，请说明缺少的条件并提供替代选项。';
}

function smartLearningRenderPracticeChoices() {
  const host = document.getElementById('smartLearningPracticeChoices');
  if (!host) return;
  const voice = smartLearningVoiceAvailability(smartLearningCurrentProfile());
  host.replaceChildren();
  for (const [kind, [name]] of Object.entries(SMART_LEARNING_PRACTICES)) {
    if (['passage', 'adapted'].includes(kind) && (typeof smartLearningPassageMenu !== 'function' ||
        !smartLearningPassageMenu(smartLearningCurrentProfile()))) continue;
    const button = smartLearningButton(name, 'smart-learning-practice-kind', kind);
    const audio = ['dictation', 'markWords', 'listenRepeat'].includes(kind);
    if (audio && !voice.audio || kind === 'listenRepeat' && !voice.speech) {
      button.disabled = true;
      button.title = '当前条件不支持听音或开口，请检查本次学习设置';
    }
    host.append(button);
  }
}

registerAction('smart-learning-practice-kind', function () {
  const kind = this.dataset.arg1;
  if (!Object.hasOwn(SMART_LEARNING_PRACTICES, kind) || smartLearningTutorBusy || smartLearningBusy) return;
  const [, request] = SMART_LEARNING_PRACTICES[kind];
  const input = document.getElementById('smartLearningMessage');
  const extra = input?.value?.trim();
  const text = request + (extra ? '\n补充要求 · ' + extra : '');
  if (extra && text.length > 6000) { toastMsg('请缩短补充要求后再试'); return; }
  if (extra) input.value = '';
  void smartLearningSendMessage(text, { requestedField: kind, shortcut: true, practiceOnly: true,
    instruction: '按用户选定的交互设计，优先完成这次指定的练法。' });
});

function smartLearningPhaseSpec(activity, raw, profile, context, options = {}) {
  if (!Array.isArray(raw) || !raw.length) return '';
  if (!activity || raw.length > 3 || activity.type === 'diagnosis') return '后续阶段仅用于普通练习，最多三项。';
  const phases = [];
  for (const item of raw) {
    if (!['secure', 'needs_help', 'any'].includes(item?.when) || phases.some(row => row.when === item.when)) return '各个后续条件不能重复。';
    const next = typeof smartLearningCreateTutorActivity === 'function' ? smartLearningCreateTutorActivity(item.activity, profile, options)
      : smartLearningNormalizeActivity(item.activity, { source: 'tutor', profile, goalKey: profile.goal });
    if (!next || next.type === 'diagnosis') return '后续请使用能独立完成的普通活动。';
    const issue = smartLearningCheckActivity(next, profile, { ...context, skipDiagnostic: true }, false, item.activity);
    if (issue) return issue;
    phases.push({ when: item.when, activity: next });
  }
  activity.followUps = phases;
  return '';
}

function smartLearningNextPhase(activity) {
  if (activity?.status !== 'feedback' || activity.excluded || !activity.followUps?.length) return null;
  const verdict = activity.feedback?.verdict;
  const condition = verdict === 'secure' && !smartLearningSupportUsed(activity) ? 'secure' :
    ['partial', 'needs_work', 'secure'].includes(verdict) ? 'needs_help' : '';
  const next = (activity.followUps.find(row => row.when === condition) || activity.followUps.find(row => row.when === 'any'))?.activity;
  if (!next || !smartLearningActivityMatchesGoal(next, smartLearningCurrentProfile().goal) ||
      !smartLearningResourcesFit(next, smartLearningVoiceAvailability(smartLearningCurrentProfile()))) return null;
  // The planned follow-up predates any input preference stated mid-task.
  // Return control to the tutor so it can adapt to the changed conditions.
  if (smartLearningSessionConditions().lowInput && smartLearningRequiredEntries(next)) return null;
  return next;
}

// The scratchpad stays in this tab. It is never included in evaluation,
// synced settings, general model requests or the activity's answer.
function smartLearningScratchKey(activity) {
  return 'sl-scratch:' + JSON.stringify([smartLearningOwner(), typeof BACKEND_URL === 'string' ? BACKEND_URL : '',
    typeof _queryVersion === 'string' ? _queryVersion : '', activity.goalKey, activity.id]);
}

function smartLearningScratch(activity, card) {
  if (!activity || activity.status !== 'active' || !activity.id || activity.source === 'vocabulary' || activity.cardId) return;
  if (!(activity.audio || activity.audioUrl || activity.checkpoint || activity.fields?.length || activity.material?.length > 350)) return;
  const key = smartLearningScratchKey(activity);
  const details = smartLearningLine('details', 'sl-scratch', '');
  const head = smartLearningLine('summary', '', '随手记');
  const input = document.createElement('textarea');
  input.setAttribute('aria-label', '随手记');
  input.rows = 3; input.maxLength = 2400; input.placeholder = '写下关键词、思路或草稿…';
  const help = smartLearningLine('p', 'sl-muted', '只保留在当前标签页，交卷后清除，不提交给导师。');
  try { input.value = sessionStorage.getItem(key) || ''; } catch (_) {}
  const count = () => { head.textContent = input.value ? '随手记 · ' + input.value.length + ' 字' : '随手记'; };
  count();
  input.addEventListener('input', () => {
    count();
    try { sessionStorage.setItem(key, input.value); }
    catch (_) { help.textContent = '浏览器空间不足，这份草稿只能留在当前页面。'; }
  });
  details.append(head, input, help);
  card.append(details);
}

let smartLearningStopwatch = null;
function smartLearningTimeUsed(timer, now = Date.now()) {
  return timer.elapsed + (timer.from == null ? 0 : Math.max(0, now - timer.from));
}

function smartLearningStoreTime(activity, now = Date.now()) {
  const timer = smartLearningStopwatch;
  if (!timer || !activity || timer.id !== activity.id || !smartLearningScopeCurrent(timer.scope)) return;
  const elapsed = smartLearningTimeUsed(timer, now);
  timer.elapsed = elapsed;
  timer.from = timer.from == null ? null : now;
  if (elapsed === Number(activity.timeSpentMs || 0)) return;
  activity.timeSpentMs = elapsed;
  if (activity.status === 'active') setSetting('smartLearningActiveActivity', activity);
}

function smartLearningStopTimer() {
  if (smartLearningStopwatch?.interval) clearInterval(smartLearningStopwatch.interval);
  smartLearningStopwatch = null;
}

// Listening starts when the browser actually plays the first sound. A replay
// or pausing the player never resets the time available to answer.
function smartLearningWaitingForAudio(activity) {
  return !!(activity && !activity.audioStarted && !activity.audioHeard &&
    (activity.audioUrl || (activity.audio && activity.audio.role !== 'example')));
}

function smartLearningTimedAudioStarted(activity, now = Date.now()) {
  if (!smartLearningWaitingForAudio(activity) || activity.status !== 'active' ||
      activity.id !== smartLearningGetActiveActivity()?.id) return;
  activity.audioStarted = true;
  setSetting('smartLearningActiveActivity', activity);
  smartLearningTrackSession(activity, now);
}

function smartLearningTimeTick(now = Date.now()) {
  const timer = smartLearningStopwatch;
  if (!timer) return;
  const latest = smartLearningGetActiveActivity();
  if (latest?.id !== timer.id || latest.status !== 'active' || !smartLearningScopeCurrent(timer.scope)) return smartLearningStopTimer();
  const waiting = smartLearningWaitingForAudio(latest);
  const running = !timer.away && !waiting && !document.hidden && !smartLearningTutorBusy && !smartLearningBusy &&
    (typeof currentMode === 'undefined' || currentMode === 'smart-learning') && !document.body?.classList?.contains('home-open');
  if (running && timer.from == null) timer.from = now;
  else if (!running && timer.from != null) { smartLearningStoreTime(latest, now); timer.from = null; }
  if (!timer.el) return;
  const seconds = Math.ceil((timer.limit * 1000 - smartLearningTimeUsed(timer, now)) / 1000);
  const label = waiting ? '限时 ' + timer.limit + ' 秒 · 首次播放时开始计时' :
    seconds > 0 ? '限时练习 · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '已到时 · 可以继续作答，会标记超时';
  if (timer.el.textContent !== label) timer.el.textContent = label;
  timer.el.classList.toggle('over', seconds <= 0);
}

function smartLearningRenderWorkspace(activity, card) {
  smartLearningScratch(activity, card);
  // Untimed exercises record foreground duration on existing session events.
  // No hidden interval, artificial time limit or ticking UI for those tasks.
  const el = activity.timeLimitSeconds ? smartLearningLine('p', 'sl-stopwatch', '') : null;
  if (activity.status === 'active') {
    el?.setAttribute('role', 'timer');
    smartLearningStopwatch = { id: activity.id, limit: activity.timeLimitSeconds, scope: smartLearningRequestScope(),
      from: null, elapsed: Number(activity.timeSpentMs) || 0, el };
    smartLearningTimeTick();
    if (el && smartLearningStopwatch && typeof setInterval === 'function') smartLearningStopwatch.interval = setInterval(smartLearningTimeTick, 350);
  } else if (el) {
    const seconds = Math.ceil((activity.timeSpentMs || 0) / 1000);
    el.textContent = '作答 ' + seconds + ' 秒 · 限时 ' + activity.timeLimitSeconds + ' 秒' + (seconds > activity.timeLimitSeconds ? ' · 超时' : '');
  }
  if (el) card.prepend(el);
}

function smartLearningPrepareListening(args, profile, context, options) {
  const mode = args.mode;
  if (!context.availableTools.audio || mode === 'listenRepeat' && !context.availableTools.speech) return { error: '当前环境不支持所选听音或口语活动。' };
  if (!['dictation', 'markWords', 'listenRepeat'].includes(mode) || typeof args.text !== 'string' || !/[a-z]{2}/i.test(args.text))
    return { error: '请选择有效的英文练习文本与模式。' };
  const repeat = mode === 'listenRepeat', mismatch = mode === 'markWords';
  const prompt = repeat ? '听完后，尽量按原句跟读。' : mismatch ? '点出屏幕上与原声不一致的词。' : '逐词写下你听到的英语。';
  const raw = {
    type: repeat ? 'speaking' : 'listening', title: args.title || SMART_LEARNING_PRACTICES[mode][0], prompt,
    audio: { role: 'stimulus', text: args.text, maxPlays: args.maxPlays ?? (mode === 'dictation' ? 3 : 1) },
    ...(repeat ? { speech: { kind: 'sentence', prompt, listenRepeat: true, references: [args.text] } } : {
      fields: [{ id: 'listening', kind: mode, label: mismatch ? '找出不同的词' : '听写内容',
        ...(mismatch ? { passage: args.display, compareAudio: true } : {}) }]
    }),
    estimatedMinutes: Math.max(1, Math.ceil((args.timeLimitSeconds || 60) / 60)), timeLimitSeconds: args.timeLimitSeconds,
    track: repeat ? 'language' : 'exam', diagnosticDimensions: [repeat ? '发音与流利度' : '听力理解']
  };
  const activity = smartLearningNormalizeActivity(raw, { profile, source: 'tutor', goalKey: profile.goal });
  const issue = !activity || smartLearningCheckActivity(activity, profile, context, false, raw);
  if (issue) return { error: issue === true ? '材料无效。' : issue };
  const id = 'listening-' + (options.agent.candidates.size + 1);
  options.agent.candidates.set(id, activity);
  return { id, mode, title: activity.title, maxPlays: activity.audio.maxPlays, timeLimitSeconds: activity.timeLimitSeconds,
    message: '练习已备好。用 teach.use={kind:"preview",id:"' + id + '"} 交给学生操作，回复中不要附原稿。' };
}
