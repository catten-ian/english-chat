/* ============================================================
   App module: Smart Learning continuity and work samples
   按目标恢复资料、计划和作品，在导师工作区继续修改或回想。
   ============================================================ */
'use strict';

let smartLearningSuggested = null;
let smartLearningRenderedProfile = null;

function smartLearningStoredList(key) {
  const value = getSetting(key, []);
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

// Keep a small working set in the normal synced settings. Text only. Do not
// duplicate passage bodies, audio or completed activities in plan archives.
function smartLearningTrimArchive(rows, count, size) {
  let used = 0;
  return rows.slice(0, count).map(row => {
    const chars = JSON.stringify(row).length;
    if (used + chars <= size) { used += chars; return row; }
    const { plan, queue, ...info } = row;
    return info;
  });
}

function smartLearningSwitchGoal(previous, next) {
  smartLearningFlushDraft();
  const queue = smartLearningStoredList('smartLearningActivityQueue').filter(item => smartLearningActivityMatchesGoal(item, previous.goal));
  const selectedId = getSetting('smartLearningSelectedSourceId', '');
  const oldPlan = smartLearningGetPlan();
  const archive = smartLearningStoredList('smartLearningArchivedPlans');
  const target = archive.find(item => item.goal === next.goal);
  const previousActivities = smartLearningStoredList('smartLearningSources');
  if (previousActivities.some(item => !item.goalKey)) {
    setSetting('smartLearningSources', previousActivities.map(item => !item.goalKey ? { ...item, goalKey: previous.goal || next.goal } : item));
  }
  const tutorRows = smartLearningStoredList('smartLearningTutor');
  setSetting('smartLearningTutor', tutorRows.map(row => row.goalKey ? row : { ...row, goalKey: previous.goal || next.goal }));
  if (!previous.goal && next.goal) {
    const cards = smartLearningRecallRows();
    if (cards.some(card => !card.goal)) setSetting('smartLearningRecallCards', cards.map(card => card.goal ? card : { ...card, goal: next.goal }));
  }
  const archivedRows = archive.filter(row => row.goal !== previous.goal && row.goal !== next.goal);
  const archivedBaseline = smartLearningStoredList('smartLearningArchivedBaselines');
  const restored = archivedBaseline.find(row => row.goal === next.goal);
  const baselines = archivedBaseline.filter(row => row.goal !== previous.goal && row.goal !== next.goal);
  if (previous.goal) {
    const tasks = oldPlan?.tasks || [];
    const plan = oldPlan && { ...oldPlan, tasks: tasks.map(task => smartLearningTaskState(task) === 'done'
      ? { id: task.id, title: task.title, type: task.type, status: 'done', minutes: task.minutes } : task) };
    archivedRows.unshift({
      goal: previous.goal, profile: previous, archivedAt: new Date().toISOString(),
      completed: tasks.filter(task => task.status === 'done').length, total: tasks.length, plan,
      summary: oldPlan?.summary || '', selectedId, queue: queue.slice(0, 24)
    });
    const baseline = smartLearningBaselineFor(previous);
    if (baseline) baselines.unshift({ ...baseline, archivedAt: new Date().toISOString() });
  }
  smartLearningSuggested = null;
  smartLearningPauseActivity(true);
  if (!previous.goal && next.goal) {
    const paused = smartLearningStoredList('smartLearningPausedActivities');
    if (paused.some(row => row.goalKey === '')) setSetting('smartLearningPausedActivities', paused.map(row =>
      row.goalKey === '' ? { ...row, goalKey: next.goal } : row));
  }
  // Giving the current visit its first goal changes the request scope, but
  // does not end the visit. Keep both the input constraints and time spent.
  const adopting = !previous.goal && !!next.goal;
  const conditions = adopting && { ...smartLearningConditions };
  const clock = adopting && smartLearningPracticeClock && smartLearningScopeCurrent(smartLearningPracticeClock.scope)
    ? { budget: smartLearningPracticeClock.budget, elapsed: smartLearningPracticeClock.elapsed +
      (smartLearningPracticeClock.from ? Math.max(0, Date.now() - smartLearningPracticeClock.from) : 0) } : null;
  smartLearningEndSession();
  if (adopting) {
    smartLearningConditions = conditions;
    smartLearningRenderConditions();
    if (clock) smartLearningPracticeClock = { ...clock, from: null, scope: { ...smartLearningRequestScope(), goal: next.goal } };
  }
  setSetting('smartLearningArchivedBaselines', baselines.slice(0, 8));
  setSetting('smartLearningBaseline', restored || null);
  setSetting('smartLearningArchivedPlans', smartLearningTrimArchive(archivedRows, 12, 185000));
  setSetting('smartLearningPlan', target?.plan?.goal === next.goal ? target.plan : null);
  const selected = target?.selectedId || (!previous.goal && selectedId);
  setSetting('smartLearningSelectedSourceId', selected && previousActivities.some(item => item.id === selected) ? selected : '');
  setSetting('smartLearningActivityQueue', !previous.goal && queue.length
    ? queue.map(item => ({ ...item, goalKey: next.goal }))
    : (target?.queue || []).filter(item => smartLearningActivityMatchesGoal(item, next.goal)));
  if (previous.goal) {
    for (const id of ['smartLearningMessage', 'smartLearningSourceText', 'smartLearningSourceTitle']) {
      const input = document.getElementById(id);
      if (input) input.value = '';
    }
  }
  if (previous.goal) smartLearningRecordEvent('goal_changed', { from: previous.goal, to: next.goal });
  smartLearningRenderedProfile = null;
}

function smartLearningRestoreGoal(goal) {
  const saved = smartLearningStoredList('smartLearningArchivedPlans').find(row => row.goal === goal);
  if (!saved?.profile) return;
  smartLearningUpdateProfile(saved.profile);
  renderSmartLearningBoard();
  document.getElementById('smartLearningTutorHeading')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

function smartLearningRenderGoals() {
  const host = document.getElementById('smartLearningOtherGoals');
  if (!host) return;
  const rows = smartLearningStoredList('smartLearningArchivedPlans').filter(row => row.profile?.goal);
  host.replaceChildren();
  host.hidden = !rows.length;
  if (!rows.length) return;
  host.append(smartLearningLine('summary', '', '继续其他目标 · ' + rows.length));
  for (const row of rows) host.append(smartLearningButton(row.goal, 'smart-learning-restore-goal', row.goal));
}

registerAction('smart-learning-restore-goal', function () { smartLearningRestoreGoal(this.dataset.arg1); });

function smartLearningPath(profile = smartLearningCurrentProfile()) {
  return smartLearningStoredList('smartLearningPaths').find(item => item.goal === profile.goal) || null;
}

function smartLearningUpdatePath(profile, data) {
  if (!profile.goal || !data || typeof data !== 'object') return;
  const old = smartLearningPath(profile);
  const next = { goal: profile.goal, at: new Date().toISOString() };
  for (const key of ['direction', 'next', 'proof']) {
    const value = typeof data[key] === 'string' ? smartLearningCleanText(data[key], 300) : '';
    next[key] = value || old?.[key] || '';
  }
  if (!next.direction && !next.next) return;
  const rows = smartLearningStoredList('smartLearningPaths').filter(item => item.goal !== profile.goal);
  setSetting('smartLearningPaths', [next, ...rows].slice(0, 12));
}

function smartLearningRenderPath() {
  const host = document.getElementById('smartLearningPath');
  if (!host) return;
  const path = smartLearningPath();
  host.replaceChildren(); host.hidden = !path;
  if (!path) return;
  for (const [key, label] of [['direction', '当前重点'], ['proof', '怎么验证'], ['next', '接下来']]) {
    if (!path[key]) continue;
    const p = smartLearningLine('p', '', '');
    p.append(smartLearningLine('strong', '', label), document.createTextNode(path[key]));
    host.append(p);
  }
  host.append(smartLearningButton('调整安排', 'smart-learning-adjust-path'));
  if (!smartLearningGetPlan()) {
    const summary = document.getElementById('smartLearningPlanSummary');
    if (summary) summary.textContent = '';
    const count = document.getElementById('smartLearningTaskCount');
    if (count) count.textContent = '随表现调整';
  }
}

registerAction('smart-learning-adjust-path', function () {
  const input = document.getElementById('smartLearningMessage');
  if (input && !input.value.trim()) input.value = '接下来我希望调整一下安排，';
  input?.focus();
});

function smartLearningWorks(goal = smartLearningCurrentProfile().goal) {
  const excluded = new Set(smartLearningLog(goal).filter(row => row.excluded).map(row => row.id));
  return smartLearningStoredList('smartLearningWorks').filter(item => item.goalKey === goal && !item.excluded && !excluded.has(item.id) &&
    item.activity?.feedback && (!item.activity.status || item.activity.status === 'feedback'));
}

function smartLearningCanRevise(activity) {
  const editable = !activity?.fields?.length || activity.fields.some(field => ['text', 'long'].includes(field.kind));
  return !!activity?.draft && !activity.widget && !activity.speech && editable && !activity.cardId &&
    !['bank', 'bank_set', 'vocabulary'].includes(activity.source) && activity.type !== 'diagnosis' && activity.type !== 'recall';
}

function smartLearningSaveWork(activity) {
  if (!activity.recordId || activity.source === 'bank_set' || !(smartLearningCanRevise(activity) || activity.speech || activity.fields?.length && activity.source !== 'vocabulary')) return;
  const { previousDraft, previousFeedback, previousResponses, undoDraft, ...saved } = activity;
  // Versions point to one another by id. No recursive snapshots.
  const item = {
    id: activity.recordId, goalKey: activity.goalKey, title: activity.title, at: new Date().toISOString(),
    activity: { ...saved, attempts: (saved.attempts || []).slice(-1) }
  };
  const rows = [...smartLearningStoredList('smartLearningWorks').filter(row => row.id !== item.id), item];
  let count = 0;
  const retained = [], expired = [];
  for (const row of rows.reverse()) {
    count += JSON.stringify(row).length;
    if ((count <= 140000 && retained.length < 12) || !retained.length) retained.unshift(row);
    else if (row.activity?.voiceRecordingId && typeof smartLearningReleaseFinishedVoice === 'function') expired.push(row.activity);
  }
  setSetting('smartLearningWorks', retained);
  for (const old of expired) void smartLearningReleaseFinishedVoice(old);
}

// Stored responses may include a draft retained for undo after a field was
// skipped. Reconstruct only what actually went into the submitted answer.
function smartLearningWorkAnswer(activity, limit) {
  const answer = activity.fields?.length && activity.responses
    ? smartLearningReadFields({ ...activity, status: 'feedback' }).answer
    : activity.assessment?.transcript || activity.draft;
  return smartLearningCleanText(answer, limit);
}

function smartLearningFieldReview(activity, limit = 480) {
  if (!activity?.feedback || activity.status && activity.status !== 'feedback' || !activity.fields?.length) return {};
  const { answered } = smartLearningParticipation(activity);
  const fieldFeedback = smartLearningFieldFeedback(activity.feedback.fieldFeedback, answered);
  const fieldAnswers = answered.map(field => ({
    id: field.id, kind: field.kind, label: smartLearningCleanText(field.label, 180),
    answer: smartLearningCleanText(smartLearningFieldAnswer(field, smartLearningFieldValue(field, activity.responses?.[field.id])), limit)
  }));
  return { fieldAnswers, fieldFeedback };
}

function smartLearningWorkContext(profile) {
  return smartLearningWorks(profile.goal).slice(-2).map(item => {
    const activity = item.activity;
    return { id: item.id, at: item.at, title: item.title, type: activity.type,
      task: smartLearningCleanText(activity.prompt, 480), response: smartLearningWorkAnswer(activity, 1400),
      ...smartLearningFieldReview(activity, 180),
      correction: smartLearningCleanText(activity.feedback?.correction, 480), next: smartLearningCleanText(activity.feedback?.nextStep, 320) };
  });
}

function smartLearningCurrentTaskContext(active) {
  if (!active || active.excluded || (active.recordId && smartLearningLog().some(row => row.id === active.recordId && row.excluded))) return null;
  const { title, type, status, prompt, material, success, instructions, draft, options, selectedIndex } = active;
  if (status === 'offered') return { title, type, status, dimensions: active.diagnosticDimensions };
  const fields = active.fields?.length ? smartLearningNormalizeFields(active.fields, 24) : undefined;
  const review = status === 'feedback' ? smartLearningFieldReview(active) : {};
  const incomplete = fields && review.fieldAnswers?.length !== fields.length;
  return {
    title, type, status, prompt, material, success, instructions, options, selectedIndex, fields,
    checkpoint: active.checkpoint || !!active.setId && ['paper', 'delayed'].includes(active.setFeedback),
    ...(active.passageId ? { passageId: active.passageId, questionNumbers: active.questionNumbers, source: active.sourceLabel } : {}),
    widget: active.widget ? smartLearningWidgetBrief(active.widget) : undefined,
    simulation: active.simulation ? smartLearningSimulationHistory(active) : undefined,
    draft: fields ? smartLearningWorkAnswer(active, 5000) : smartLearningCleanText(draft, 5000), hintsUsed: active.hintsShown,
    lastAttempt: status === 'feedback' && !fields ? smartLearningCleanText(active.attempts?.at(-1)?.answer, 1200) : undefined,
    feedback: status === 'feedback' ? { summary: active.feedback?.summary, correction: active.feedback?.correction,
      ...review, reference: incomplete ? undefined : active.speech?.references?.[0] || active.answer, transcript: active.assessment?.transcript,
      ...(active.source === 'bank_set' ? { review: active.feedback?.reviews } : {}),
      problemWords: active.assessment?.clips?.map(clip => clip.text), audioScript: active.audio?.text } : null
  };
}

function smartLearningRenderRevision(activity, card) {
  if (!activity.previousDraft) return;
  const details = document.createElement('details'); details.className = 'sl-revision';
  details.append(smartLearningLine('summary', '', '对照上一稿和修改建议'), smartLearningLine('p', '', activity.previousDraft));
  if (activity.previousFeedback) details.append(smartLearningLine('p', 'sl-observation', activity.previousFeedback));
  if (activity.status === 'active') details.append(smartLearningButton(activity.undoDraft ? '撤销恢复' : '恢复上一稿', 'smart-learning-revert-draft', activity.id));
  card.append(details);
}

function smartLearningReviseWork(id) {
  const saved = smartLearningWorks().find(item => item.id === id)?.activity;
  if (!smartLearningCanRevise(saved)) return;
  const task = smartLearningGetPlan()?.tasks.find(item => item.id === saved.taskId);
  const next = smartLearningNormalizeActivity(saved, { source: 'revision', sourceId: saved.sourceId,
    taskId: task?.id, milestoneId: task?.milestoneId, planStage: task?.stage });
  if (!next) return;
  if (saved.fields) { next.responses = { ...saved.responses }; next.previousResponses = { ...saved.responses }; }
  if (saved.checkpoint) {
    delete next.checkpoint;
    next.type = '测验订正';
    next.instructions = '对照反馈，修改需要改进的部分。保留初次表现，这次订正不新增独立样本。';
  }
  Object.assign(next, { revisionOf: id, draft: saved.draft, previousDraft: saved.draft,
    previousFeedback: saved.feedback?.correction || saved.feedback?.nextStep || '', audioHeard: !!saved.audioHeard });
  smartLearningBeginPractice(next);
  (document.getElementById('smartLearningActivityAnswer') || document.querySelector('#smartLearningActivityHost .slf-write'))?.focus();
}

registerAction('smart-learning-revise-work', function () { smartLearningReviseWork(this.dataset.arg1); });
registerAction('smart-learning-view-work', function () {
  const saved = smartLearningWorks().find(item => item.id === this.dataset.arg1)?.activity;
  if (saved) smartLearningBeginPractice({ ...saved, status: 'feedback' });
});
registerAction('smart-learning-revert-draft', function () {
  smartLearningFlushDraft();
  const active = smartLearningGetActiveActivity();
  if (active?.id !== this.dataset.arg1 || !active.previousDraft || active.status !== 'active') return;
  const previous = active.undoDraft;
  active.undoDraft = previous ? null : { text: active.draft, responses: active.responses };
  active.draft = previous ? previous.text : active.previousDraft;
  if (active.fields) active.responses = previous ? previous.responses : active.previousResponses;
  smartLearningSetActiveActivity(active);
  const details = document.querySelector('.sl-revision');
  if (details) details.open = true;
});

function smartLearningSuggestChange(activity, resource, messageId) {
  smartLearningSuggested = { activity, resource, messageId, scope: smartLearningRequestScope(), previousId: smartLearningGetActiveActivity()?.id };
}

registerAction('smart-learning-accept-switch', function () {
  const suggestion = smartLearningSuggested;
  if (!suggestion || this.dataset.arg1 !== suggestion.messageId || !smartLearningScopeCurrent(suggestion.scope)
    || suggestion.previousId !== smartLearningGetActiveActivity()?.id || smartLearningGetActiveActivity()?.status !== 'active') return;
  smartLearningSuggested = null;
  if (suggestion.resource) smartLearningLaunchResource(suggestion.resource);
  else if (suggestion.activity?.type === 'diagnosis') smartLearningPresentOffer(suggestion.activity, smartLearningCurrentProfile(), smartLearningDiagnosticReview(smartLearningCurrentProfile()));
  else if (suggestion.activity) smartLearningBeginPractice(suggestion.activity);
  smartLearningRenderTutor();
});

function smartLearningMessageToRecall(messageId, excerpt = '') {
  const profile = smartLearningCurrentProfile();
  const row = smartLearningTutorRows(profile.goal).find(item => item.id === messageId && item.role === 'tutor' && !item.notice);
  if (!row || smartLearningGetActiveActivity()?.status === 'submitted') return;
  const plain = smartLearningTutorPlain(row.text);
  const normalize = value => value.replace(/\s+/g, ' ').trim();
  const selected = excerpt && normalize(plain).includes(normalize(excerpt));
  const answer = smartLearningCleanText(selected ? excerpt : plain, 8000);
  if (!answer) return;
  const cards = smartLearningRecallRows();
  let card = cards.find(item => item.sourceMessageId === row.id && item.goal === profile.goal && item.answer === answer);
  if (!card) {
    const number = smartLearningTutorRows(profile.goal).filter(item => item.role === 'tutor' && !item.notice).findIndex(item => item.id === row.id) + 1;
    const cue = (excerpt ? '回想选中的这段' : '回想导师的讲解') + '，用自己的话梳理关键点，再举一个自己的例子。';
    card = {
      id: 'slr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), cue, wholeMessage: !excerpt,
      answer, sourceMessageId: row.id, createdAt: new Date().toISOString(), dueAt: Date.now(), goal: profile.goal,
      skill: '第 ' + number + ' 段讲解' + (excerpt ? ' · 选段' : ''), source: '导师讲解', hints: []
    };
    setSetting('smartLearningRecallCards', [card, ...cards].slice(0, 120));
  }
  smartLearningStartRecall(card.id);
  smartLearningRenderRecall();
}

function smartLearningRecallExcerpt(button) {
  const body = button.closest?.('.sl-chat-message')?.querySelector?.('.sl-chat-text');
  const selection = typeof window !== 'undefined' && window.getSelection?.();
  if (body && selection?.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode)) {
    return smartLearningCleanText(selection.toString(), 8000);
  }
  return '';
}

registerAction('smart-learning-recall-message', function () {
  const part = this._recallSelection || smartLearningRecallExcerpt(this);
  delete this._recallSelection;
  smartLearningMessageToRecall(this.dataset.arg1, part);
});

registerAction('smart-learning-pick-excerpt', function () {
  const card = this.closest('.sl-chat-message');
  const body = card.querySelector('.sl-chat-text');
  const row = smartLearningTutorRows(smartLearningCurrentProfile().goal).find(item => item.id === this.dataset.arg1);
  if (!row || !body || row.role !== 'tutor') return;
  const old = card.querySelector('.sl-excerpts');
  if (old) { old.remove(); body.hidden = false; this.textContent = '选段回想'; return; }
  const text = smartLearningTutorPlain(row.text);
  const group = smartLearningLine('div', 'sl-excerpts', '');
  group.append(smartLearningLine('small', '', '选择想要遮住的段落'));
  let parts = text.split(/\n+/g).map(text => text.trim()).filter(Boolean);
  if (parts.length < 2) parts = text.split(/(?<=[。！？.!?])\s*/u).map(text => text.trim()).filter(Boolean);
  for (const part of parts) {
    const option = smartLearningLine('button', '', part);
    option.type = 'button';
    option.addEventListener('click', () => smartLearningMessageToRecall(row.id, part));
    group.append(option);
  }
  this.textContent = '取消选段';
  body.hidden = true; body.after(group);
  group.scrollIntoView?.({ block: 'nearest' });
});

// Rich tutor replies use a small text-only subset. Tables are ordinary HTML
// elements built with text nodes, with a plain tab-separated form for recall.
function smartLearningTutorBlocks(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const cells = s => s?.trim().replace(/^\||\|$/g, '').split('|').map(item => item.trim()) || [];
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('|') && lines[i + 1]?.includes('|')) {
      const heads = cells(line), bars = cells(lines[i + 1]);
      if (heads.length >= 2 && heads.length <= 12 && heads.length === bars.length && bars.every(s => /^:?-{2,}:?$/.test(s))) {
        const rows = [heads];
        i++;
        while (lines[i + 1]?.includes('|')) {
          const row = cells(lines[i + 1]);
          if (row.length !== heads.length) break;
          rows.push(row); i++;
        }
        blocks.push({ type: 'table', rows });
        continue;
      }
    }
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    blocks.push({ type: heading ? 'heading' : 'line', text: heading?.[1] || line });
  }
  return blocks;
}

function smartLearningTutorPlain(text) {
  return smartLearningTutorBlocks(text).map(block => block.type === 'table'
    ? block.rows.map(row => row.join('\t')).join('\n') : block.text).join('\n').replace(/\*\*([^*\n]+)\*\*/g, '$1');
}

function smartLearningTutorText(body, text) {
  const inline = (target, value) => value.split(/\*\*([^*\n]+)\*\*/g).forEach((part, i) => {
    if (part) target.append(i % 2 ? smartLearningLine('strong', '', part) : document.createTextNode(part));
  });
  body.replaceChildren();
  const blocks = smartLearningTutorBlocks(text);
  blocks.forEach((block, index) => {
    const previous = blocks[index - 1];
    if (index && previous.type === 'line' && block.type === 'line') body.append(document.createTextNode('\n'));
    if (block.type === 'line') return inline(body, block.text);
    if (block.type === 'heading') {
      const title = smartLearningLine('h5', 'sl-lesson-heading', '');
      inline(title, block.text); body.append(title); return;
    }
    const wrap = smartLearningLine('div', 'sl-lesson-scroll', '');
    const table = document.createElement('table');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', '导师对照表');
    const head = document.createElement('thead'), content = document.createElement('tbody');
    block.rows.forEach((row, i) => {
      const tr = document.createElement('tr');
      for (const value of row) {
        const cell = document.createElement(i ? 'td' : 'th');
        if (!i) cell.scope = 'col';
        inline(cell, value); tr.append(cell);
      }
      (i ? content : head).append(tr);
    });
    table.append(head, content); wrap.append(table); body.append(wrap);
  });
}

function smartLearningRenderBubble(row, bubble, active, hiddenId) {
  const hidden = hiddenId === row.id;
  const body = smartLearningLine('div', 'sl-chat-text', hidden ? '讲解已遮住，提交回想后可对照原文。' : row.text);
  if (!hidden && row.role === 'tutor' && typeof row.text === 'string' && /(\*\*|^#{1,4} |[|])/m.test(row.text))
    smartLearningTutorText(body, row.text);
  bubble.append(body);
  if (!hidden && row.citations && typeof smartLearningRenderCitations === 'function') smartLearningRenderCitations(row, bubble);
  if (!hidden && row.article && typeof smartLearningShowArticle === 'function') smartLearningShowArticle(row, bubble);
  if (!hidden && row.demo && typeof smartLearningRenderDemo === 'function' && !(active?.type === 'diagnosis' && active.status !== 'feedback')) {
    smartLearningRenderDemo(row, bubble);
  }
  if (!hidden && row.need) bubble.append(smartLearningLine('p', 'sl-tutor-need', '需要你补充 · ' + row.need));
  if (row.role !== 'tutor' || hidden) return;
  if (row.notice) {
    if (typeof smartLearningActionHistory === 'function') smartLearningActionHistory(row, bubble);
    return;
  }
  if (typeof smartLearningRenderTrace === 'function') smartLearningRenderTrace(row, bubble);
  const menu = smartLearningLine('div', 'sl-message-actions', '');
  if (row.text.length >= 24 && row.activityType !== 'diagnosis' && !row.activityFeedbackFor) {
    const recall = smartLearningButton('遮住回想', 'smart-learning-recall-message', row.id);
    recall.title = '选中一段文字再点这里，就能只回想选段。直接点可回想整段。';
    recall.addEventListener('pointerdown', () => { recall._recallSelection = smartLearningRecallExcerpt(recall); });
    menu.append(recall);
    if (row.text.length >= 120) {
      const select = smartLearningButton('选段回想', 'smart-learning-pick-excerpt', row.id);
      menu.append(select);
    }
  }
  if (smartLearningSuggested?.messageId === row.id && smartLearningSuggested.previousId === active?.id && active?.status === 'active') {
    menu.append(smartLearningButton('保存当前进度，切换活动', 'smart-learning-accept-switch', row.id));
  }
  if (menu.childNodes.length) bubble.append(menu);
}

function smartLearningHandleAccountChange() {
  if (typeof smartLearningClearCalculations === 'function') smartLearningClearCalculations();
  if (typeof smartLearningStopSimulation === 'function') smartLearningStopSimulation();
  if (typeof smartLearningStopTimer === 'function') smartLearningStopTimer();
  if (typeof smartLearningDisposeWidget === 'function') smartLearningDisposeWidget();
  clearTimeout(smartLearningDraftSaveTimer);
  const inputs = Object.keys(smartLearningRenderedProfile || {});
  smartLearningToolStatus = smartLearningToolCheck = smartLearningSuggested = smartLearningRenderedProfile = null;
  smartLearningEndSession();
  if (typeof smartLearningRenderAnalysisOptions === 'function') smartLearningRenderAnalysisOptions();
  for (const id of ['smartLearningChat', 'smartLearningActivityHost', 'smartLearningScene', 'smartLearningOtherGoals',
    'smartLearningSourcesList', 'smartLearningTasks', 'smartLearningProgress', 'smartLearningRecall', 'smartLearningPath',
    'smartLearningNotebook', 'smartLearningGaps', 'smartLearningMethods', 'smartLearningGoalSummary', 'smartLearningMilestones', 'smartLearningPlanSummary', 'smartLearningNowSummary']) {
    document.getElementById(id)?.replaceChildren?.();
  }
  for (const key of [...inputs, 'smartLearningSourceTitle', 'smartLearningSourceText', 'smartLearningMessage', 'smartLearningActivityAnswer']) {
    const field = document.getElementById(key);
    if (field) field.value = '';
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('app-auth-changed', smartLearningHandleAccountChange);
  window.addEventListener?.('storage', event => {
    if (event.key === 'ai_en_cache_owner' && event.newValue !== smartLearningOwner()) smartLearningHandleAccountChange();
  });
}
