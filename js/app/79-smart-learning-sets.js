/* ============================================================
   App module: Smart Learning assignments across activities and sessions.
   Collect answers separately from grading. Only an explicit hand-in releases
   a whole paper, and completed parts are never graded twice on recovery.
   ============================================================ */
'use strict';

const SMART_LEARNING_FEEDBACK = Object.freeze({ item: '逐题讲评', group: '逐组讲评', paper: '整卷讲评', delayed: '延迟讲评' });
const smartLearningActiveGrades = new Set();
const smartLearningSetCombined = set => set?.feedback === 'paper' || set?.feedback === 'delayed';

function smartLearningSetResolve(raw, profile, context, options) {
  const fail = problem => ({ problem });
  if (!profile.goal || !raw || !Object.hasOwn(SMART_LEARNING_FEEDBACK, raw.feedback) ||
      !Array.isArray(raw.parts) || !raw.parts.length || raw.parts.length > 36)
    return fail('请指定目标、反馈方式和 1–36 个独立部分。更长的项目可以分阶段安排。');
  if (raw.delayHours != null && (!Number.isInteger(raw.delayHours) || raw.delayHours < 1 || raw.delayHours > 720))
    return fail('延迟反馈可选 delayHours 为 1 至 720 的整数。');
  const set = {
    id: 'slset-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), goal: profile.goal,
    title: smartLearningCleanText(raw.title, 100) || '综合练习', purpose: smartLearningCleanText(raw.purpose, 240),
    feedback: raw.feedback, delayHours: raw.delayHours || 0, parts: [], phase: 'active', index: 0,
    createdAt: new Date().toISOString()
  };
  const seen = new Set();
  const extended = { ...context, availableMinutes: 180 };
  const excludeIds = [...(options.excludeIds || [])];
  const add = (a, title, group) => {
    const activity = { ...a, setId: set.id, setFeedback: set.feedback, setIndex: set.parts.length };
    if (smartLearningSetCombined(set)) {
      activity.hints = [];
      delete activity.followUps;
    }
    set.parts.push({ title: smartLearningCleanText(title || a.title, 95), state: 'todo', group, activity });
  };
  for (const [index, part] of raw.parts.entries()) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return fail('任务中每部分需有题库选择或自创活动。');
    const use = part.use || part;
    const spec = part.activity;
    if (spec && (part.use || part.id && part.kind !== 'custom') ||
      !spec && !['passage', 'preview', 'bank'].includes(use.kind)) return fail('每部分只选一项原题或自创活动。');
    const result = spec ? { activity: smartLearningCreateTutorActivity(spec, profile, options) } :
      smartLearningResolveUse(use, profile, extended, { ...options, excludeIds });
    const a = result.activity;
    if (!a || !a.id || !smartLearningActivityMatchesGoal(a, profile.goal)) return fail(result.problem || '第 ' + (index + 1) + ' 部分无效。');
    const issue = smartLearningCheckActivity(a, profile, extended, options.explicit, spec);
    if (issue) return fail('第 ' + (index + 1) + ' 部分需要调整。' + issue);
    const keys = a.passageId ? a.questionNumbers.map(n => a.passageId + ':q' + n) : [a.sourceId || a.id];
    if (keys.some(id => seen.has(id))) return fail('同一道原题在本任务中重复，请删除重复部分。');
    keys.forEach(id => seen.add(id));
    excludeIds.push(a.sourceId, a.evidenceGroup);
    if (raw.feedback === 'item' && a.source === 'bank_set' && !a.audioUrl && a.questionNumbers.length > 1) {
      const item = options.agent.passages.get(a.passageId);
      for (const n of a.questionNumbers) {
        const cefr = a.cefr?.filter(target => !target.fieldIds.length || target.fieldIds.includes('q' + n))
          .map(target => ({ ...target, fieldIds: ['q' + n] }));
        const single = smartLearningNewOriginal(item, smartLearningPassageSelection(item, [n]), { ...use, cefr }, profile);
        if (!single) return fail('原题无法拆分，请按组讲评。');
        add(single, part.title ? part.title + ' · ' + n : single.title, index);
      }
    } else add(a, part.title, index);
  }
  if (set.parts.length > 96) return fail('请拆成多次任务或用逐组讲评。');
  if (set.parts[0].activity.estimatedMinutes > context.availableMinutes && !context.availableMinutes)
    return fail('当前没有可用时间，可以先保留项目计划。');
  set.minutes = raw.parts.reduce((sum, _, i) => {
    const a = set.parts.find(part => part.group === i).activity;
    if (a.passageId && set.feedback === 'item') return sum + smartLearningPassageMinutes(
      options.agent.passages.get(a.passageId), set.parts.filter(part => part.group === i).length);
    return sum + a.estimatedMinutes;
  }, 0);
  return { assignment: set };
}

function smartLearningSets(profile = smartLearningCurrentProfile()) {
  return smartLearningStoredList('smartLearningSets').filter(set => set.goal === profile.goal &&
    Array.isArray(set.parts) && set.parts.length && set.parts.every(part => part?.activity?.setId === set.id));
}

function smartLearningFindSet(id) {
  return smartLearningSets().find(set => set.id === id);
}

function smartLearningSetResumeIndex(set) {
  return set.parts[set.index]?.state === 'todo' ? set.index : set.parts.findIndex(part => part.state === 'todo');
}

function smartLearningShowSet(id) {
  const host = document.getElementById('smartLearningSet');
  const box = Array.from(host?.querySelectorAll?.('details') || []).find(node => node.dataset.setId === id);
  if (box) box.open = true;
  (box?.querySelector?.('.sl-message-actions') || box || host)?.scrollIntoView?.({ block: 'nearest' });
}

// Original papers drop the regenerated fields when stored, but keep the
// selected question numbers. Count the same response slots before and after
// a reload, including the fields of a tutor-created group.
function smartLearningSetPartSize(part) {
  return part.activity.questionNumbers?.length || part.activity.fields?.length || 1;
}

function smartLearningSetContext(profile) {
  const sets = smartLearningSets(profile);
  if (!sets.length) return;
  const active = smartLearningGetActiveActivity();
  return sets.slice(0, 6).map(set => ({
    id: set.id, title: set.title, purpose: set.purpose, feedback: set.feedback, phase: set.phase,
    count: set.parts.length, current: active?.setId === set.id ? active.setIndex + 1 : null,
    graded: set.parts.filter(part => part.state === 'graded').length,
    pending: set.parts.filter(part => part.state === 'todo').length,
    skipped: set.parts.filter(part => part.state === 'skipped').map(part => part.reason),
    skippedItems: set.parts.reduce((sum, part) => sum + (part.state === 'skipped' ? smartLearningSetPartSize(part) :
      part.state === 'graded' ? part.activity.feedback?.omitted?.length || 0 : 0), 0),
    dueAt: set.dueAt, ...(['done', 'active', 'paused'].includes(set.phase) ? {
      results: smartLearningSetScores(set).filter(row => row.graded || row.skipped || row.excluded).slice(-12)
    } : {})
  }));
}

function smartLearningSetSave(set) {
  if (set.goal !== smartLearningCurrentProfile().goal) return;
  const all = smartLearningStoredList('smartLearningSets').filter(row => row.id !== set.id);
  let archived = 0;
  const rows = [{ ...set, updatedAt: new Date().toISOString() }, ...all];
  // Never evict an unfinished hand-in. Compress repeated catalogue material.
  const keep = rows.filter(row => row.phase !== 'done' || ++archived <= 8);
  setSetting('smartLearningSets', keep.map(row => row.id !== set.id ? row : { ...row, parts: row.parts.map(part => {
    const a = part.activity;
    if (a.source !== 'bank_set' || !a.fields?.length) return part;
    const { material, fields, ...activity } = a;
    return { ...part, activity: { ...activity, catalogueDigest: smartLearningEvidenceDigest(JSON.stringify([material, fields])) } };
  }) }));
}

function smartLearningUnpackPart(part) {
  const a = { ...part.activity };
  if (a.source !== 'bank_set' || !a.catalogueDigest) return a;
  const item = smartLearningCurrentPassage(a.passageId, a.passageType);
  const selected = smartLearningPassageSelection(item, a.questionNumbers);
  if (!selected) return null;
  const material = a.passageType === 'listening' ? '' : item.material;
  const fields = smartLearningOriginalFields(item, selected);
  return fields && a.catalogueDigest === smartLearningEvidenceDigest(JSON.stringify([material, fields]))
    ? { ...a, fields, material } : null;
}

function smartLearningPauseSet(active) {
  const set = smartLearningFindSet(active.setId);
  if (!set || set.parts[active.setIndex]?.activity.id !== active.id || set.phase === 'done') return;
  if (!set.submittedAt) {
    const part = set.parts[active.setIndex];
    part.activity = { ...active };
    set.index = active.setIndex;
    set.phase = 'paused';
  } else if (set.phase === 'grading') set.phase = 'interrupted';
  smartLearningSetSave(set);
}

function smartLearningOpenPart(id, index, launch) {
  const set = launch || smartLearningFindSet(id);
  const part = set?.parts[index];
  if (!part || set.goal !== smartLearningCurrentProfile().goal || smartLearningActiveGrades.has(id)) return false;
  const reviewed = part.state === 'graded';
  if (set.submittedAt && (!reviewed || set.phase !== 'done')) return false;
  const active = smartLearningGetActiveActivity();
  if (active?.status === 'submitted' || active?.id === part.activity.id && !launch) return false;
  const next = smartLearningUnpackPart(part);
  if (!next) { toastMsg('题库材料有变化，已保留作答，无法按旧稿复原这部分。'); return false; }
  if (!reviewed && !smartLearningResourcesFit(next, smartLearningVoiceAvailability(smartLearningCurrentProfile()))) {
    toastMsg('当前条件不适合这一部分。可以先做其他部分，或稍后继续。'); return false;
  }
  if (active) {
    smartLearningFlushDraft();
    const previous = smartLearningGetActiveActivity();
    if (previous.setId === id) {
      if (!set.submittedAt && set.parts[previous.setIndex].state !== 'graded')
        set.parts[previous.setIndex].activity = { ...previous };
      smartLearningLeaveView();
    } else smartLearningPauseActivity(true);
  }
  set.index = index;
  if (!reviewed) {
    set.phase = 'active';
    part.state = 'todo'; delete part.reason;
    next.status = next.status === 'submitted' ? 'submitted' : 'active';
  }
  smartLearningSetSave(set);
  smartLearningSetActiveActivity(next);
  smartLearningShowActivity();
  return true;
}

function smartLearningStartSet(set) {
  if (!set?.parts?.length || set.goal !== smartLearningCurrentProfile().goal || smartLearningFindSet(set.id)) return;
  smartLearningSetSave(set);
  smartLearningRecordEvent('set_started', { title: set.title, setId: set.id, parts: set.parts.length });
  if (set.minutes > smartLearningRemainingMinutes()) {
    set.phase = 'paused';
    smartLearningSetSave(set);
    renderSmartLearningBoard();
    smartLearningShowSet(set.id);
    return;
  }
  smartLearningOpenPart(set.id, 0, set);
}

function smartLearningSetSkip(activity, reason) {
  const set = smartLearningFindSet(activity.setId);
  const part = set?.parts[activity.setIndex];
  if (!part || part.activity.id !== activity.id || set.submittedAt || part.state !== 'todo') return false;
  smartLearningFlushDraft();
  part.activity = { ...smartLearningGetActiveActivity() };
  part.state = 'skipped'; part.reason = reason;
  smartLearningRecordOmission(activity, reason);
  smartLearningAdvanceSet(set);
  return true;
}

function smartLearningSetCollect(activity, answer) {
  const set = smartLearningFindSet(activity.setId);
  const part = set?.parts[activity.setIndex];
  if (!part || part.activity.id !== activity.id || set.submittedAt || part.state !== 'todo') return true;
  if (!smartLearningSetCombined(set)) return false;
  smartLearningStoreTime(activity);
  part.activity = { ...activity, draft: answer || '', status: 'active' };
  part.state = 'saved';
  smartLearningAdvanceSet(set);
  return true;
}

function smartLearningSetGraded(activity) {
  const set = smartLearningFindSet(activity.setId);
  const part = set?.parts[activity.setIndex];
  if (!part || part.activity.id !== activity.id || part.state === 'graded') return;
  part.activity = { ...activity };
  part.state = 'graded';
  smartLearningSetSave(set);
}

function smartLearningAdvanceSet(set) {
  const active = smartLearningGetActiveActivity();
  if (active && active.setId !== set.id) return false;
  const index = set.parts.findIndex(part => part.state === 'todo');
  if (active) smartLearningLeaveView();
  setSetting('smartLearningActiveActivity', null);
  if (index !== -1) {
    set.index = index;
    set.phase = 'paused';
    smartLearningSetSave(set);
    if (smartLearningRemainingMinutes() >= set.parts[index].activity.estimatedMinutes && smartLearningOpenPart(set.id, index)) return true;
    toastMsg('已保存任务进度，下一部分可稍后继续。');
  } else if (smartLearningSetCombined(set) && set.parts.some(part => part.state === 'saved')) {
    set.phase = 'review';
    smartLearningSetSave(set);
  } else smartLearningCompleteSet(set);
  renderSmartLearningBoard();
  smartLearningShowSet(set.id);
  return true;
}

function smartLearningSetScores(set) {
  const log = new Map(smartLearningLog(set.goal).map(row => [row.id, row]));
  const result = new Map();
  for (const part of set.parts) {
    const a = part.activity;
    const row = result.get(part.group) || { title: a.sourceLabel || part.title, graded: 0, skipped: 0, correct: 0, keyed: 0, secure: 0, rubric: 0 };
    if (part.state === 'skipped') row.skipped += smartLearningSetPartSize(part);
    if (part.state === 'graded') {
      const record = log.get(a.recordId);
      if (record?.excluded || a.excluded) { row.excluded = (row.excluded || 0) + 1; result.set(part.group, row); continue; }
      row.graded++;
      // Catalogue fields are compacted when a set is saved. Its local grade
      // still identifies the exact questions once the evidence log rotates.
      if (!record?.items && a.source === 'bank_set' && Array.isArray(a.feedback?.reviews)) {
        const { reviews, points, omitted } = a.feedback;
        row.keyed += reviews.length;
        row.correct += reviews.filter(item => item.ok).length;
        row.skipped += omitted?.length || 0;
        if (points) {
          row.earned = (row.earned || 0) + points.earned;
          row.outOf = (row.outOf || 0) + points.outOf;
        }
        result.set(part.group, row);
        continue;
      }
      for (const item of record?.items || smartLearningEvidenceItems(a, a.feedback || {})) {
        if (!item.answered) { row.skipped++; continue; }
        if (typeof item.correct === 'boolean') {
          row.keyed++; row.correct += Number(item.correct);
          if (Number.isFinite(item.points)) {
            row.earned = (row.earned || 0) + (item.correct ? item.points : 0);
            row.outOf = (row.outOf || 0) + item.points;
          }
        }
        else if (SMART_LEARNING_GRADED.includes(item.verdict)) { row.rubric++; row.secure += Number(item.verdict === 'secure'); }
      }
    }
    result.set(part.group, row);
  }
  return [...result.values()];
}

function smartLearningSetCorrection(record) {
  if (!record.setId) return;
  const set = smartLearningFindSet(record.setId);
  const part = set?.parts.find(part => part.activity.recordId === record.id);
  if (!part) return;
  part.activity.excluded = record.excluded;
  smartLearningSetSave(set);
}

function smartLearningCompleteSet(set) {
  set.phase = 'done';
  set.finishedAt = new Date().toISOString();
  smartLearningSetSave(set);
  smartLearningRecordEvent('set_finished', { title: set.title, setId: set.id, result: set.feedback });
}

function smartLearningSetCoversActivity(activity) {
  const set = smartLearningFindSet(activity.setId);
  return !!(set?.submittedAt && set.phase !== 'done');
}

async function smartLearningHandIn(id) {
  const set = smartLearningFindSet(id);
  const active = smartLearningGetActiveActivity();
  if (!set || !smartLearningSetCombined(set) || !['waiting', 'review', 'grading', 'interrupted'].includes(set.phase) ||
      smartLearningTutorBusy || smartLearningBusy || smartLearningActiveGrades.has(id) ||
      active && (active.setId !== id || !set.submittedAt) || set.parts.some(part => part.state === 'todo')) return false;
  if (!set.submittedAt) {
    set.submittedAt = new Date().toISOString();
    if (set.feedback === 'delayed') {
      set.phase = 'waiting';
      set.dueAt = Date.now() + set.delayHours * 3600000;
      smartLearningSetSave(set);
      renderSmartLearningBoard();
      return true;
    }
  }
  if (set.dueAt > Date.now()) { toastMsg('已交卷，约定时间到后可领取讲评。'); return false; }
  const scope = smartLearningRequestScope();
  set.phase = 'grading';
  delete set.error;
  smartLearningSetSave(set);
  smartLearningActiveGrades.add(id);
  try {
    for (const [index, part] of set.parts.entries()) {
      if (part.state !== 'saved') continue;
      const activity = smartLearningUnpackPart(part);
      if (!activity) { set.error = '原题已发生变化，已保留交卷内容。'; break; }
      const current = () => smartLearningScopeCurrent(scope) && smartLearningGetActiveActivity()?.id === activity.id &&
        smartLearningFindSet(id)?.phase === 'grading';
      smartLearningSetActiveActivity(activity);
      if (activity.speech) {
        const load = smartLearningRenderVoice(activity, document.createElement('div'));
        await load;
        if (!current()) return false;
        if (!smartLearningHasRecording(activity)) { set.error = '请在录音设备上继续领取讲评。'; break; }
      }
      await smartLearningSubmitActivity({ gradingSet: true });
      if (!current()) return false;
      const graded = smartLearningGetActiveActivity();
      if (graded.status !== 'feedback') { set.error = graded.evaluationError || '该部分还不能核对，作答已保存。'; break; }
      part.activity = graded; part.state = 'graded';
      set.index = index;
      smartLearningSetSave(set);
    }
  } catch (_) {
    set.error = '讲评中断。再次领取时会从尚未完成的部分继续。';
  } finally {
    smartLearningActiveGrades.delete(id);
    if (smartLearningScopeCurrent(scope) && smartLearningFindSet(id)?.phase === 'grading') {
      if (smartLearningGetActiveActivity()?.setId === id) setSetting('smartLearningActiveActivity', null);
      if (set.parts.some(part => part.state === 'saved')) {
        set.phase = 'interrupted'; smartLearningSetSave(set);
      } else smartLearningCompleteSet(set);
      renderSmartLearningBoard();
    }
  }
  return set.phase === 'done';
}

function smartLearningSetControls(activity, card) {
  const set = smartLearningFindSet(activity.setId);
  if (!set) return;
  const submit = card.querySelector?.('[data-action="smart-learning-activity-submit"]');
  if (submit && activity.status === 'active' && smartLearningSetCombined(set)) {
    submit.textContent = set.parts.some((part, index) => index !== activity.setIndex && part.state === 'todo')
      ? '保存，继续下一组' : '保存，检查整卷';
  }
  const next = card.querySelector?.('[data-action="smart-learning-activity-continue"]');
  if (next) next.textContent = set.phase === 'done' ? '回到讲评总览' :
    set.parts.some(p => p.state === 'todo') ? '继续下一部分' : '查看整组表现';
}

function smartLearningRenderSet() {
  const host = document.getElementById('smartLearningSet');
  if (!host) return;
  const sets = smartLearningSets();
  const active = smartLearningGetActiveActivity();
  const opened = new Set(Array.from(host.querySelectorAll?.('details[open]') || [], box => box.dataset.setId));
  host.replaceChildren(); host.hidden = !sets.length;
  if (host.hidden) return;
  const button = smartLearningButton, node = smartLearningLine;
  const current = sets.find(s => s.id === active?.setId);
  const list = current ? [current, ...sets.filter(s => s !== current)] : sets;
  const visible = list.filter((s, i) => i < 2 || s.phase !== 'done');
  for (const set of visible) {
    const on = active?.setId === set.id;
    const done = set.phase === 'done', locked = smartLearningActiveGrades.has(set.id);
    const collected = set.parts.filter(p => p.state !== 'todo').length;
    const marked = set.parts.filter(p => p.state === 'graded').length;
    const box = node('details', 'sl-set', '');
    box.dataset.setId = set.id;
    box.open = opened.has(set.id) || (!active && set === visible[0]) || locked;
    const header = node('summary', '', '');
    const state = done ? '已完成' : locked ? '讲评中' :
      ({ paused: '已暂停', waiting: '待讲评', review: '待交卷', grading: '继续讲评', interrupted: '已保存' })[set.phase] || '进行中';
    header.append(node('span', '', state), node('strong', '', set.title),
      node('span', 'sl-set-count', (locked ? marked : collected) + ' / ' + set.parts.length));
    const info = node('p', 'sl-muted', [SMART_LEARNING_FEEDBACK[set.feedback], '约 ' + set.minutes + ' 分钟',
      set.purpose, set.minutes > smartLearningRemainingMinutes() && !done ? '可分多次完成' : ''].filter(Boolean).join(' · '));
    const nav = node('div', 'sl-set-grid', '');
    nav.setAttribute('aria-label', '组内导航');
    for (const [index, part] of set.parts.entries()) {
      const label = part.state === 'skipped' ? SMART_LEARNING_OMISSIONS[part.reason] || '未答' :
        part.state === 'saved' ? '已保存' : part.state === 'graded' ? '已讲评' : on && index === active.setIndex ? '当前' : '待做';
      const item = button('', 'smart-learning-set-open', set.id, String(index));
      item.append(node('span', '', String(index + 1)), node('span', '', part.title), node('small', '', label));
      if (on && index === active.setIndex) item.setAttribute('aria-current', 'step');
      item.disabled = locked || !!set.submittedAt && !done || done && part.state !== 'graded' ||
        active?.status === 'submitted' || on && index === active.setIndex;
      nav.append(item);
    }
    box.append(header, info, nav);
    if (set.error) box.append(node('p', 'sl-warning', set.error));
    if (done || !smartLearningSetCombined(set) && marked) {
      const scores = smartLearningSetScores(set);
      for (const score of scores) {
        if (!(score.keyed || score.rubric || score.skipped || score.excluded)) continue;
        const line = [score.keyed && '答对 ' + score.correct + '/' + score.keyed, score.rubric && '达标 ' + score.secure + '/' + score.rubric,
          score.outOf && '已知分值 ' + score.earned + '/' + score.outOf + ' 分',
          score.skipped && '未评 ' + score.skipped, score.excluded && '已排除 ' + score.excluded].filter(Boolean);
        box.append(node('p', 'sl-set-score', score.title + ' · ' + line.join(' · ')));
      }
    }
    const controls = node('div', 'sl-message-actions', '');
    if (done) {
      controls.append(button('跟导师复盘', 'smart-learning-set-discuss', set.id));
    } else if (locked) {
      const status = node('p', 'sl-muted', '已评 ' + marked + ' 部分，完成后一起显示。');
      status.setAttribute('role', 'status');
      controls.append(status);
    } else if (set.phase === 'review' || set.submittedAt) {
      if (set.dueAt > Date.now()) {
        box.append(node('p', 'sl-muted', '已交卷。' + new Date(set.dueAt).toLocaleString() + ' 后可查看讲评。'));
      } else if (set.phase === 'review') {
        box.append(node('p', 'sl-muted', '可以点上面的部分回看和修改，交卷后锁定作答。未作答部分不计成绩。'));
      }
      const title = set.submittedAt ? set.phase === 'waiting' ? '领取讲评' : '继续讲评' :
        set.feedback === 'delayed' ? '整卷提交，稍后讲评' : '整卷提交并讲评';
      const hand = button(title, 'smart-learning-set-hand', set.id);
      hand.className = 'sl-primary';
      hand.disabled = !!active && !on;
      controls.append(hand);
      if (hand.disabled) box.append(node('p', 'sl-muted', '请先暂停或完成当前活动。'));
    } else if (!on) {
      const pending = smartLearningSetResumeIndex(set);
      if (pending !== -1) {
        controls.append(button(collected ? '继续任务' : '开始作答', 'smart-learning-set-open', set.id, String(pending)));
      } else controls.append(button('查看整组表现', 'smart-learning-set-finish', set.id));
    }
    if (controls.childNodes?.length || controls.children?.length) box.append(controls);
    host.append(box);
  }
}

registerAction('smart-learning-set-open', function () {
  if (!smartLearningTutorBusy && !smartLearningBusy) smartLearningOpenPart(this.dataset.arg1, Number(this.dataset.arg2));
});
registerAction('smart-learning-set-hand', function () { void smartLearningHandIn(this.dataset.arg1); });
registerAction('smart-learning-set-finish', function () {
  const set = smartLearningFindSet(this.dataset.arg1);
  if (set && !smartLearningSetCombined(set) && !set.parts.some(part => part.state === 'todo') && !smartLearningGetActiveActivity())
    smartLearningAdvanceSet(set);
});
registerAction('smart-learning-set-discuss', function () {
  const set = smartLearningFindSet(this.dataset.arg1);
  if (!set || set.phase !== 'done' || smartLearningTutorBusy || smartLearningBusy) return;
  if (smartLearningGetActiveActivity()?.setId === set.id) smartLearningSetActiveActivity(null);
  void smartLearningSendMessage('请复盘「' + set.title + '」并结合整体目标安排后续。', {
    shortcut: true, event: 'review_set', instruction: '以已评的各部分记录为依据，未作答、被排除的部分不做能力判断。'
  });
});
