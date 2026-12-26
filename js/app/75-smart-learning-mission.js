/* ============================================================
   App module: Smart Learning ongoing assignments and session intent
   A user request survives retries, changes of goal and short visits. An
   activity contributes evidence. The tutor decides what to do with it.
   ============================================================ */
'use strict';

const SMART_LEARNING_MISSION_KINDS = Object.freeze({ survey: '整体诊断', project: '连续项目', study: '学习任务' });
const SMART_LEARNING_OMISSIONS = Object.freeze({
  skipped: '跳过', declined: '不想作答', inconvenient: '暂时不方便', unknown: '暂时不会', uncertain: '没有把握', alternative: '希望换个方式'
});

function smartLearningMission(profile = smartLearningCurrentProfile()) {
  const mission = smartLearningStoredList('smartLearningMissions').find(row => row.goal === profile.goal);
  return mission && Object.hasOwn(SMART_LEARNING_MISSION_KINDS, mission.kind) ? mission : null;
}

function smartLearningSaveMission(mission) {
  if (!mission || mission.goal !== smartLearningCurrentProfile().goal) return;
  const previous = smartLearningMission();
  const now = new Date().toISOString();
  if (previous && previous.id !== mission.id) {
    // Keep a bounded, non-recursive history in the already synced goal entry.
    // Only the current assignment is passed to the tutor.
    const { history, ...snapshot } = previous;
    mission = { ...mission, history: [{ ...snapshot, archivedAt: now }, ...(Array.isArray(history) ? history : [])].slice(0, 6) };
  }
  const other = smartLearningStoredList('smartLearningMissions').filter(item => item.goal !== mission.goal && item.id !== mission.id);
  setSetting('smartLearningMissions', [{ ...mission, updatedAt: now }, ...other].slice(0, 16));
  smartLearningRenderMission();
}

function smartLearningNewMissionId() {
  return 'mission-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function smartLearningMissionChange(text) {
  const request = String(text || '').normalize('NFKC').replace(/[“「『"].*?[”」』"]/gs, ' ').trim();
  if (/^(?:请|帮我|如何|怎么|把|请帮我)*(?:翻译|译成|译为)|假如|如果|for example|translate /i.test(request)) return false;
  return request.split(/[，,。.!！?？;；\n]/).some(part => {
    if (/(?:不想|不要|不用|无需|别|暂不|不必|不再|don't|do not).{0,6}(?:改|换|调整|重|切换|change|switch|start)/i.test(part)) return false;
    if (/(?:当前|这项|这个)?任务的?(?:时间|时长|格式|输入|作答|答题|难度|题型|方式)|(?:从头|重新)开始.{0,6}(?:这道题|这篇|这一题|这次练习)/.test(part)) return false;
    return /重新开始|从头开始|重新摸底|(?:切换|调整|更换|更改|改变|重设)(?:一下)?(?:当前|我的|原来|这个|整体|长期|学习)?的?(?:任务|目标|项目|方向)/.test(part) ||
      /(?:换(?:一|另)?[个项]?新?|开始(?:一[个项])?新)的?(?:任务|目标|项目|方向)|(?:任务|目标|项目|方向)(?:请|要)?(?:改为|改成|换成|切换到)/.test(part) ||
      /(?:改为|改成|换成|换到|转为|切换到|转去|改做)(?:先|去|做|准备|开始)?(?:写|学|练|读|备考|制作|研究|设计|诊断|测评)/.test(part) ||
      /(?:change|switch|replace|restart) (?:the |my |this |our |current )*(?:task|goal|project|assignment)|start (?:a )?new (?:task|goal|project)/i.test(part);
  });
}

// A hint for the very first turn, never a list of required tests. The tutor
// may also open a mission directly, e.g. for interviews in other languages.
function smartLearningBroadRequest(text) {
  return /(?:先|开始前|全面|整体|系统|好好|综合|深入|充分).{0,10}(?:了解|认识|摸清|熟悉|摸底|评估|诊断|测评|测一测|测试).{0,6}(?:我|水平|能力|基础|情况)|(?:摸清|了解|认识|评估|诊断|测测).{0,6}(?:我的?|当前).{0,5}(?:整体|综合|全面|各方面|各项|底子|英语水平)|(?:摸底|诊断|了解|测试).{0,14}(?:再|之后|然后).{0,12}(?:计划|规划|安排|学习)|(?:get to know me|assess my overall|comprehensive (?:assessment|diagnosis)|placement test)/i.test(text);
}

function smartLearningMissionStart(profile, text, options) {
  if (options.automatic || options.declined || options.diagnosticFocus || !options.survey) return;
  const current = smartLearningMission(profile);
  const request = smartLearningCleanText(text, 1200);
  const existing = current?.kind === 'survey' && current.phase !== 'complete' && !smartLearningMissionChange(text);
  if (!existing) options.startedMissionId = smartLearningNewMissionId();
  smartLearningSaveMission(existing ? { ...current, phase: 'active', clarification: request } : {
    id: options.startedMissionId, goal: profile.goal, kind: 'survey', phase: 'active', request,
    objective: '了解当前水平，确定学习起点', startedAt: new Date().toISOString()
  });
}

function smartLearningMissionContext(profile) {
  const mission = smartLearningMission(profile);
  if (!mission) return;
  const { goal, history, ...brief } = mission;
  const rows = smartLearningLog(profile.goal).filter(row => row.at >= mission.startedAt && !row.excluded);
  const counts = new Map(), independent = new Set();
  for (const row of rows) {
    const axes = smartLearningObservationIndex(row);
    // Legacy logs have a primary classification but no per-axis observations.
    if (!Array.isArray(row.observations)) axes.push({ track: row.track, kind: 'direct', verdict: row.verdict,
      dimension: row.skill || row.activityTitle || row.type });
    for (const note of axes) {
      if (!note.track || !note.dimension) continue;
      const axis = note.track + ' · ' + note.dimension;
      const current = counts.get(axis) || { axis, attempts: 0, indirect: 0, independent: new Set() };
      current.attempts++;
      if (note.kind === 'indirect') current.indirect++;
      else if (smartLearningMaterialAttempt(row) === 'independent' && SMART_LEARNING_GRADED.includes(note.verdict)) {
        const key = row.evidenceKey || row.activityId || row.id;
        if (key) { current.independent.add(key); independent.add(key); }
      }
      counts.delete(axis);
      counts.set(axis, current);
    }
  }
  return { ...brief, independentMaterials: independent.size, coverage: [...counts.values()].slice(-18).map(item => ({
    axis: item.axis, attempts: item.attempts, indirect: item.indirect, independentMaterials: item.independent.size
  })), recentRecordIds: rows.slice(-8).map(row => row.id), deferred: mission.kind === 'survey' &&
    smartLearningSnoozes().some(row => row.goalKey === profile.goal) };
}

function smartLearningMissionLive(profile) {
  const mission = smartLearningMission(profile);
  if (mission?.phase !== 'active') return null;
  if (mission.kind === 'survey' && smartLearningSnoozes().some(row => row.goalKey === profile.goal)) return null;
  return mission;
}

function smartLearningMissionCommit(profile, response, context, options) {
  const patch = response.mission;
  const previous = smartLearningMission(profile) || (!context.profile.goal && smartLearningMission(context.profile));
  if (!profile.goal || (!previous && !(patch?.objective && patch?.kind))) return;
  const opening = previous && previous.id === options.startedMissionId;
  const switching = previous && !opening && !context.automatic && !options.automatic &&
    smartLearningNoteText(patch?.objective, 260) && smartLearningMissionChange(context.currentMessage);
  const preserve = previous && previous.phase !== 'complete' && !switching;
  if (previous?.phase === 'paused' && !options.explicit && !switching || previous?.phase === 'complete' &&
      (context.automatic || !patch?.objective || patch.phase !== 'active' && !switching)) return;
  let valid = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const kind = Object.hasOwn(SMART_LEARNING_MISSION_KINDS, valid.kind) ? valid.kind : previous?.kind || 'study';
  if (preserve && kind !== previous.kind) valid = {};
  const base = previous && preserve ? previous : {
    id: smartLearningNewMissionId(), goal: profile.goal, phase: 'active', kind,
    request: context.automatic ? profile.goal : smartLearningCleanText(context.currentMessage, 1200), startedAt: new Date().toISOString()
  };
  const mission = { ...base, goal: profile.goal };
  // The learner's original contract stays visible through compaction. A
  // model's progress note is provisional and cannot rewrite its source.
  let decision = '';
  for (const key of ['objective', 'purpose', 'known', 'uncertainty', 'next', 'finishWhen', 'decision']) {
    if (typeof valid[key] !== 'string') continue;
    if (preserve && !opening && key === 'objective') continue;
    let val = smartLearningNoteText(valid[key], key === 'known' ? 480 : 260);
    if (val && (key === 'known' || key === 'decision') && typeof smartLearningMissionGroundedText === 'function')
      val = smartLearningMissionGroundedText(val, profile);
    if (key === 'decision') decision = val;
    if (val) mission[key] = val;
    else if (!valid[key].trim() && key !== 'objective') delete mission[key];
  }
  if (Array.isArray(valid.open)) mission.open = [...new Set(valid.open.map(value => smartLearningNoteText(value, 90)).filter(Boolean))].slice(0, 12);
  if (!mission.objective) return;
  if (valid.phase === 'complete' && decision && (mission.kind !== 'survey' || !context.skipDiagnostic)) {
    mission.phase = 'complete';
    mission.finishedAt = new Date().toISOString();
  }
  if (!preserve || !previous || Object.keys(valid).length || !context.profile.goal) {
    const records = smartLearningLog(profile.goal).filter(r => !r.excluded);
    mission.evidenceIds = [...new Set([...(mission.evidenceIds || []), ...records.filter(row => row.at >= mission.startedAt).slice(-7).map(row => row.id),
      ...(Array.isArray(valid.evidenceIds) ? valid.evidenceIds.filter(id => records.some(r => r.id === id)) : [])])].slice(-64);
    if (context.profile.goal !== profile.goal && !context.profile.goal) {
      setSetting('smartLearningMissions', smartLearningStoredList('smartLearningMissions').filter(m => m.goal));
    }
    smartLearningSaveMission(mission);
  }
}

function smartLearningInvalidateMission(record) {
  const mission = smartLearningMission();
  if (!mission || !record.excluded) return;
  let changed = false;
  for (const item of [mission, ...(Array.isArray(mission.history) ? mission.history : [])]) {
    if (!item.evidenceIds?.includes(record.id)) continue;
    for (const key of ['known', 'decision', 'next', 'finishedAt']) delete item[key];
    item.uncertainty = '部分作答已被排除，需依据仍然有效的记录重新判断。';
    if (item.phase === 'complete') item.phase = 'active';
    changed = true;
  }
  if (changed) smartLearningSaveMission(mission);
}

function smartLearningRenderMission() {
  const host = document.getElementById('smartLearningMission');
  if (!host) return;
  const mission = smartLearningMission();
  const expanded = host.querySelector('details')?.open;
  host.hidden = !mission;
  host.replaceChildren();
  if (!mission) return;
  const box = smartLearningLine('details', 'sl-aim', '');
  box.open = !!expanded;
  const paused = mission.phase === 'paused', completed = mission.phase === 'complete';
  const summary = smartLearningLine('summary', '', '');
  const tag = completed ? '阶段小结' : paused ? '已暂停' : !smartLearningMissionLive(smartLearningCurrentProfile()) ? '已暂缓' : SMART_LEARNING_MISSION_KINDS[mission.kind];
  summary.append(smartLearningLine('span', '', tag), smartLearningLine('strong', '', mission.objective));
  box.append(summary);
  const add = (label, value) => {
    if (!value) return;
    const row = smartLearningLine('div', 'sl-aim-line', '');
    row.append(smartLearningLine('strong', '', label), smartLearningLine('span', '', value));
    box.append(row);
  };
  add('我的要求', mission.request);
  if (mission.clarification !== mission.request) add('补充', mission.clarification);
  add('当前目的', mission.purpose);
  add('已有线索', mission.known);
  add('待了解', mission.open?.join('、'));
  add('尚不确定', mission.uncertainty);
  add('判断依据', mission.finishWhen);
  add('当前结论', mission.decision);
  add('下一步', mission.next);
  const controls = smartLearningLine('div', 'sl-message-actions', '');
  if (!completed) controls.append(smartLearningButton(paused ? '恢复任务' : '暂停任务', 'smart-learning-mission-state', mission.id, paused ? 'active' : 'paused'));
  controls.append(smartLearningButton(completed ? '再了解一些' : '调整任务', 'smart-learning-mission-edit', mission.id));
  if (!completed) controls.append(smartLearningButton('结束任务', 'smart-learning-mission-state', mission.id, 'complete'));
  box.append(controls);
  if (Array.isArray(mission.history) && mission.history.length) {
    const past = smartLearningLine('details', 'sl-aim-history', '');
    past.append(smartLearningLine('summary', '', '之前的任务 · ' + mission.history.length));
    for (const item of mission.history) {
      past.append(smartLearningLine('strong', '', item.objective), smartLearningLine('p', '', item.request));
      if (item.decision || item.uncertainty) past.append(smartLearningLine('p', 'sl-muted', item.decision || item.uncertainty));
    }
    box.append(past);
  }
  host.append(box);
}

registerAction('smart-learning-mission-state', function () {
  const mission = smartLearningMission();
  if (!mission || this.dataset.arg1 !== mission.id) return;
  if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
  const phase = this.dataset.arg2;
  if (!['active', 'paused', 'complete'].includes(phase)) return;
  if (phase !== 'active' && ['offered', 'active'].includes(smartLearningGetActiveActivity()?.status)) smartLearningPauseActivity(true);
  if (phase === 'active' && mission.kind === 'survey') smartLearningDeferDiagnostics(mission.goal, 'resumed', 0);
  smartLearningSaveMission({ ...mission, phase, ...(phase === 'complete' ? { decision: '已按你的选择结束，已有记录保留。' } : {}) });
  renderSmartLearningBoard();
});

registerAction('smart-learning-mission-edit', function () {
  const mission = smartLearningMission(), input = document.getElementById('smartLearningMessage');
  if (!mission || mission.id !== this.dataset.arg1 || !input) return;
  if (!input.value.trim()) input.value = mission.phase === 'complete' ? '请接着了解我的' : '请调整当前任务，';
  input.focus();
});

function smartLearningTemporaryRequest(text) {
  return /今天|暂时|这次|这会儿|这一轮|此刻|现在|临时|今晚|在车上|在地铁|不方便|懒得|没法|不想(?:打字|写|解释|开口)|仅本次|today|for now|this session|at the moment/i.test(text);
}

function smartLearningSessionInput(text, request) {
  text = text.normalize('NFKC').replace(/[“「『"].*?[”」』"]/gs, ' ').trim();
  if (!text || /^(?:请|帮我|如何|怎么|把|请帮我)*(?:翻译|译成|译为)|这句话|假如|如果|for example|how do you say|translate /i.test(text)) return false;
  if (request?.mode === 'low_input' || /(?:尽量少|减少|不要|不想|懒得|不方便|没法|不便|别让.{0,3})(?:再)?(?:打字|输入)|少打字|少写一点|less typing/i.test(text)) smartLearningConditions.lowInput = true;
  if (/可以(?:正常)?打字了|恢复(?:正常)?输入|可以多写了|取消少打字/.test(text)) smartLearningConditions.lowInput = false;
  if (/只能看文字|只用文字|不要音频|不方便听|不能听|不能放音|没有耳机|不要播放|没带耳机|不能听音|no audio|text only/i.test(text)) smartLearningConditions.quiet = true;
  if (/不方便(?:说话|开口|录音)|不能(?:说话|开口|录音)|没(?:有|带)麦|不能出声|no mic/i.test(text)) smartLearningConditions.noMic = true;
  if (/可以(?:听音|听了|听录音|放音|播放音频|做听力)|恢复听力/.test(text)) smartLearningConditions.quiet = false;
  if (/可以(?:录音|开口|说话)了|恢复录音/.test(text)) smartLearningConditions.noMic = smartLearningConditions.quiet = false;
  const match = /(?:现在|今天|这次|还有|只剩下?|只[有能]|还剩下?|改成|改为|缩短到|延长到|我有|我能学|only have|i have)[^\d，。！？,\n]{0,5}(\d{1,3})\s*(?:分钟|mins?\b|minutes?\b)/i.exec(text);
  const minutes = match && Number(match[1]);
  if (minutes > 0 && minutes <= 180) {
    smartLearningConditions.minutes = minutes;
    smartLearningSetMinutes(minutes, false);
    smartLearningResetBudget(minutes);
  }
  smartLearningRenderConditions();
  return !!request || !!minutes || smartLearningTemporaryRequest(text) && /开口|打字|解释|录音|文字|播放|少写|耳机|听音|没法/.test(text);
}

function smartLearningRecordOmission(activity, reason) {
  if (!activity || !Object.hasOwn(SMART_LEARNING_OMISSIONS, reason)) return;
  smartLearningRecordEvent('not_attempted', { activityId: activity.id, result: reason,
    title: smartLearningCleanText(activity.title, 110), at: new Date().toISOString() });
  if (activity.taskId) {
    const plan = smartLearningGetPlan();
    const task = plan?.tasks.find(item => item.id === activity.taskId);
    if (task) {
      task.status = 'skipped';
      if (plan.activeTaskId === task.id) plan.activeTaskId = null;
      setSetting('smartLearningPlan', plan);
    }
  }
}

function smartLearningSkipActivity(activity, reason) {
  if (!activity || activity.status !== 'active' || activity.id !== smartLearningGetActiveActivity()?.id ||
      smartLearningTutorBusy || smartLearningBusy || !Object.hasOwn(SMART_LEARNING_OMISSIONS, reason)) return false;
  if (activity.setId && typeof smartLearningSetSkip === 'function') return smartLearningSetSkip(activity, reason);
  smartLearningRecordOmission(activity, reason);
  smartLearningLeaveView();
  setSetting('smartLearningActiveActivity', null);
  renderSmartLearningBoard();
  toastMsg(SMART_LEARNING_OMISSIONS[reason] + ' · 未作答部分不计成绩');
  return true;
}

function smartLearningRequestAlternative(activity, reason = 'alternative') {
  if (!activity || activity.id !== smartLearningGetActiveActivity()?.id || smartLearningTutorBusy || smartLearningBusy) return;
  if (reason === 'inconvenient' || reason === 'declined') smartLearningConditions.lowInput = true;
  smartLearningPauseActivity(true);
  renderSmartLearningBoard();
  const note = SMART_LEARNING_OMISSIONS[reason] || '换个方式';
  return smartLearningSendMessage('请求换一种作答方式。', { automatic: true, inputRequest: { reason, note },
    instruction: '已暂停「' + smartLearningCleanText(activity.title, 90) + '」。原因是' + note + '。尽量降低输入成本，保留真正需要验证的目标。' });
}

function smartLearningRenderSkip(activity, actions) {
  const box = smartLearningLine('details', 'sl-omit', '');
  box.append(smartLearningLine('summary', '', '跳过或换方式'));
  const list = smartLearningLine('div', 'sl-message-actions', '');
  for (const [code, label] of Object.entries(SMART_LEARNING_OMISSIONS)) {
    if (code === 'alternative' && activity.setId) continue;
    list.append(smartLearningButton(label, 'smart-learning-omit', activity.id, code));
  }
  box.append(list);
  actions.append(box);
}

registerAction('smart-learning-omit', function () {
  const activity = smartLearningGetActiveActivity();
  if (activity?.id !== this.dataset.arg1) return;
  const reason = this.dataset.arg2;
  if (reason === 'alternative') return smartLearningRequestAlternative(activity, reason);
  if (smartLearningSkipActivity(activity, reason) === true && !activity.setId) void smartLearningArrangePractice({ afterFeedback: true });
});
