/* ============================================================
   App module: Smart Learning notebook and teaching experiments
   Original messages and graded work stay separate from compact summaries
   and tentative observations. A note never counts as an assessment.
   ============================================================ */
'use strict';

const SMART_LEARNING_CATEGORIES = Object.freeze({
  preference: '学习偏好', interest: '兴趣', reasoning: '思考习惯', mistake: '常见卡点', method: '有效练法'
});

function smartLearningBook(goal) {
  const saved = smartLearningStoredList('smartLearningNotebook').find(row => row.goal === goal);
  const valid = list => Array.isArray(list) ? list.filter(row => row && row.id) : [];
  return { goal, notes: valid(saved?.notes), gaps: valid(saved?.gaps), summary: saved?.summary || null,
    muted: !!saved?.muted, blocked: valid(saved?.blocked), summaryThrough: saved?.summaryThrough || '' };
}

function smartLearningSaveBook(book) {
  if (book.goal !== smartLearningCurrentProfile().goal) return;
  const others = smartLearningStoredList('smartLearningNotebook').filter(item => item.goal !== book.goal);
  book.notes = book.notes.slice(-24);
  book.gaps = book.gaps.slice(-10);
  book.blocked = book.blocked.slice(-40);
  setSetting('smartLearningNotebook', [book, ...others].slice(0, 14));
}

function smartLearningHiddenRecall(goal) {
  const active = smartLearningGetActiveActivity();
  if (!active?.cardId || active.status === 'feedback' || !smartLearningActivityMatchesGoal(active, goal)) return null;
  const source = smartLearningRecallRows().find(card => card.id === active.cardId && (card.goal || '') === goal);
  return { cardId: active.cardId, sourceId: source?.sourceMessageId };
}

function smartLearningVisibleHistory(goal) {
  const hidden = smartLearningHiddenRecall(goal);
  const excluded = new Set(smartLearningLog(goal).filter(row => row.excluded || hidden && row.cardId === hidden.cardId).map(row => row.id));
  return smartLearningStoredList('smartLearningTutor').filter(row => (row.goalKey || '') === goal &&
    (!hidden?.sourceId || row.id !== hidden.sourceId) && !row.notice && !row.excluded && !row.hiddenFromTutor && !excluded.has(row.recordId));
}

function smartLearningNotebookContext(profile, history, scene) {
  const book = smartLearningBook(profile.goal);
  const pendingSupport = book.gaps.filter(item => !item.done).slice(-4).map(({ capability, purpose }) => ({ capability, purpose }));
  if (book.muted || !profile.goal) return { notebook: { disabled: true, pendingSupport },
    conversationHistory: smartLearningConversationExcerpt(history, scene) };
  const notes = book.notes.filter(row => !row.disabled && !row.invalidated).map(({ id, category, note, edited, at }) =>
    ({ id, category, note, edited, at })).slice(-16);
  const hidden = smartLearningHiddenRecall(profile.goal);
  const hiddenSummary = hidden && (book.summary?.sourceIds?.includes(hidden.sourceId) ||
    smartLearningLog(profile.goal).some(row => row.cardId === hidden.cardId && book.summary?.recordIds?.includes(row.id)));
  const summary = book.summary && !book.summary.disabled && !book.summary.invalidated && !hiddenSummary ? book.summary : null;
  const notebook = { notes, summary: summary?.note, pendingSupport };
  // Keep recent messages verbatim. The first retained row depends on the text
  // budget as well as the turn limit, especially during role-play.
  const recent = smartLearningConversationExcerpt(history, scene, false);
  const boundary = Math.max(0, history.length - recent.length);
  const cursor = summary?.lastId || book.summaryThrough;
  const last = cursor ? history.findIndex(row => row.id === cursor) : -1;
  const prior = history.slice(last + 1, boundary).filter(row => row.id && row.text);
  if (prior.length < 4 || book.summary?.disabled || book.summary?.edited) {
    return { notebook, conversationHistory: !book.summary && !cursor ? smartLearningConversationExcerpt(history, scene) : recent };
  }
  const older = prior.slice(0, 16);
  return { notebook, conversationHistory: recent, earlierConversation: older.map(row => ({
    id: row.id, role: row.role, text: smartLearningCleanText(row.text, 590), at: row.at
  })) };
}

function smartLearningNoteText(value, limit = 340) {
  if (typeof value !== 'string') return '';
  const text = smartLearningCleanText(value, limit);
  if (/密码|身份证|密钥|访问令牌|api[ _-]?key|password|authorization:|bearer\s+\S+|https?:\/\/|<\/?[a-z][^>]*>/i.test(text)) return '';
  return text;
}

// When one message contains two time horizons, a lasting marker in a
// different clause must not turn today's constraints into a permanent note.
function smartLearningLastingPreference(text, value) {
  const source = String(text || '').normalize('NFKC');
  const lasting = /长期|平时|今后|以后|一向|通常|平常|一直|每次|习惯|usually|always|generally|from now on|in general/i;
  const temporary = /今天|暂时|这次|这会儿|这一轮|此刻|现在|临时|今晚|本次|今日|today|tonight|for now|this (?:session|time|round)|at the moment|right now/i;
  if (!temporary.test(source) && !smartLearningTemporaryRequest(source)) return true;
  if (!lasting.test(source)) return false;
  const compact = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const candidate = compact(value);
  if (!candidate) return false;
  const clauses = source.split(/[，,。.!！?？;；\n]|但是|不过|但|而且|而|\b(?:but|however)\b/i);
  return clauses.some(part => lasting.test(part) && !temporary.test(part) && compact(part).includes(candidate));
}

function smartLearningStageObservation(args, profile, context, options) {
  const book = smartLearningBook(profile.goal);
  if (book.muted || !profile.goal || context.notebook?.disabled) return { error: '当前目标未启用导师记忆。' };
  const note = smartLearningNoteText(args.note);
  const category = args.category;
  const previous = args.replaces && book.notes.find(row => row.id === args.replaces);
  if (!Object.hasOwn(SMART_LEARNING_CATEGORIES, category) || !note || !Array.isArray(args.sourceIds) ||
      (args.replaces && (!previous || previous.edited || previous.disabled || previous.invalidated))) return { error: '不能记录这条观察，原有记忆保持不变。' };
  if (options.agent.notes.length >= 3) return { error: '本轮已经有足够的新观察。' };
  const messages = smartLearningVisibleHistory(profile.goal);
  const log = smartLearningLog(profile.goal);
  const ids = [...new Set(args.sourceIds.map(id => id === 'current' ? options.messageId : id))].slice(0, 6);
  const sources = [], samples = new Set();
  for (const id of ids) {
    if (!id || typeof id !== 'string') continue;
    const message = messages.find(row => row.id === id && row.role === 'user' && !row.shortcut);
    const record = log.find(row => row.id === id && !row.excluded && !row.assisted && !row.repeated && !row.incomplete);
    if (message) {
      if (!smartLearningLastingPreference(message.text, note)) continue;
      sources.push({ id, kind: 'message', at: message.at, title: '我的发言' });
    } else if (record && ['secure', 'partial', 'needs_work'].includes(record.verdict)) {
      samples.add(record.evidenceKey || record.activityId || record.id);
      sources.push({ id, kind: 'attempt', at: record.at, title: smartLearningCleanText(record.activityTitle || record.skill, 90) });
    }
  }
  const direct = ['preference', 'interest'].includes(category) && sources.some(row => row.kind === 'message');
  if (ids.length !== sources.length || !sources.length || !direct && samples.size < 2)
    return { error: '请用学习者明确说过的长期偏好，或至少两份不同材料上的独立作答。' };
  if (book.blocked.some(item => item.category === category && ids.every(id => item.ids.includes(id))) ||
      [...book.notes, ...options.agent.notes].some(item => item.note === note || item.category === category &&
        (item.edited || item.disabled) && item.sources?.some(source => ids.includes(source.id)))) return { error: '已记录或已由学习者纠正，不重复采用。' };
  options.agent.notes.push({ category, note, sources, replaces: previous?.id });
  return { staged: true, message: '完成这一轮教学后可在导师记忆中查看和修正。' };
}

function smartLearningStageGap(args, agent) {
  const gap = {};
  for (const key of ['capability', 'purpose', 'request', 'alternative']) {
    gap[key] = smartLearningNoteText(args[key], key === 'capability' ? 100 : 360);
    if (!gap[key] && (key !== 'request' || args[key])) return { error: '请仅提出所缺的教学能力和可执行的替代练法，不索取密钥或私人资料。' };
  }
  if (!agent.gaps.some(row => row.capability === gap.capability) && agent.gaps.length < 3) agent.gaps.push(gap);
  return { staged: true, message: '需求将展示给学习者，未安装或联系外部服务。请用目前能用的工具继续教学。' };
}

function smartLearningCommitNotebook(profile, response, context, options, tutorMessage) {
  const book = smartLearningBook(profile.goal);
  const now = tutorMessage.at;
  const uid = prefix => prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let changed = false;
  for (const item of options.agent.gaps) {
    if (book.gaps.some(row => !row.done && row.capability === item.capability)) continue;
    book.gaps.push({ ...item, id: uid('support'), at: now, source: tutorMessage.id });
    changed = true;
  }
  if (!book.muted && profile.goal && profile.goal === context.profile.goal) {
    for (const entry of options.agent.notes) {
      const previous = book.notes.find(item => item.id === entry.replaces);
      if (previous?.edited || previous?.disabled || previous?.invalidated) continue;
      const next = { ...entry, id: previous?.id || uid('note'), at: now };
      book.notes = [...book.notes.filter(row => row.id !== next.id), next];
      changed = true;
    }
    const note = smartLearningNoteText(response.sessionSummary, 1500);
    const earlier = smartLearningFitContext(context, options.agent.compatibility ? undefined : options.agent.rounds).earlierConversation;
    if (note && earlier?.length && !book.summary?.disabled && !book.summary?.edited &&
        !['offered', 'active', 'submitted'].includes(context.activeActivity?.status)) {
      const previous = book.summary?.invalidated ? null : book.summary;
      const ids = new Set(earlier.map(row => row.id));
      const records = smartLearningVisibleHistory(profile.goal).filter(row => ids.has(row.id) && row.recordId).map(row => row.recordId);
      book.summary = { id: 'summary', at: now, note, lastId: earlier.at(-1).id,
        sourceIds: [...(previous?.sourceIds || []), ...ids].slice(-160),
        recordIds: [...new Set([...(previous?.recordIds || []), ...records])].slice(-100) };
      changed = true;
    }
  }
  if (changed) smartLearningSaveBook(book);
}

// Exclusion must outlive the short evidence log. Persist it wherever a work
// sample or summary could otherwise be reintroduced after another goal grows.
function smartLearningInvalidateSources(record) {
  const id = record.id;
  const ids = new Set([id]);
  for (const key of ['smartLearningTutor', 'smartLearningWorks', 'smartLearningPausedActivities']) {
    let changed = false;
    const rows = smartLearningStoredList(key).map(row => {
      if (row.goalKey !== record.goalKey || !(row.recordId === id || key === 'smartLearningWorks' && row.id === id)) return row;
      ids.add(row.id);
      changed = true;
      return { ...row, excluded: record.excluded || '' };
    });
    if (changed) setSetting(key, rows);
  }
  const book = smartLearningBook(record.goalKey);
  const summary = book.summary;
  // A source can age out of the evidence list while the note is retained.
  // Restoring another source must not re-enable a still-excluded one.
  const update = item => {
    const invalid = new Set(item.excludedSources || []);
    if (record.excluded) invalid.add(id);
    else invalid.delete(id);
    item.excludedSources = [...invalid];
    item.invalidated = !!invalid.size;
  };
  if (summary && (summary.sourceIds?.some(value => ids.has(value)) || summary.recordIds?.includes(id))) update(summary);
  for (const note of book.notes) {
    if (note.sources?.some(row => ids.has(row.id))) update(note);
  }
  if (book.notes.length || summary) smartLearningSaveBook(book);
}

function smartLearningExperimentSpec(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const target = smartLearningNoteText(raw.target, 100);
  const method = smartLearningNoteText(raw.method, 100);
  return !target || !method ? null : { target, method, prediction: smartLearningNoteText(raw.prediction, 220) };
}

function smartLearningMethodReport(goal, args = {}) {
  const groups = new Map();
  const seen = new Set();
  const target = smartLearningCleanText(args.target, 100).toLowerCase();
  for (const row of smartLearningLog(goal)) {
    if (row.excluded || (args.track && row.track !== args.track)) continue;
    const trial = row.experiment;
    if (!trial || (target && !trial.target.toLowerCase().includes(target))) continue;
    const key = JSON.stringify([row.track, trial.target, trial.method]);
    const stats = groups.get(key) || { track: row.track, target: trial.target, method: trial.method, prediction: trial.prediction,
      independent: 0, secure: 0, assisted: 0, transfer: 0, transferSecure: 0, sourceIds: [] };
    groups.set(key, stats);
    if (row.assisted) { stats.assisted++; continue; }
    if (!['secure', 'partial', 'needs_work'].includes(row.verdict)) continue;
    const example = row.track + '/' + trial.target + '/' + (row.evidenceKey || row.id);
    if (seen.has(example)) continue;
    seen.add(example);
    stats.independent++;
    if (row.verdict === 'secure') stats.secure++;
    if (row.transfer) {
      stats.transfer++;
      if (row.verdict === 'secure') stats.transferSecure++;
    }
    stats.sourceIds.push(row.id);
    if (stats.sourceIds.length > 6) stats.sourceIds.shift();
  }
  return { methods: [...groups.values()].slice(-16), caveat: '按同一目标和分项比较。独立作答按不同材料去重，辅助次数另列。样本、题材和难度有差异，不能断言因果。' };
}

function smartLearningRenderNotes(book, body) {
  const node = smartLearningLine;
  const header = node('div', 'sl-message-actions', '');
  header.append(smartLearningButton(book.muted ? '启用导师记忆' : '暂停导师记忆', 'smart-learning-book', 'mute'));
  body.append(node('p', 'sl-muted', book.muted ? '已暂停提炼和使用下方笔记。对话、目标约定和练习记录仍会用于教学。'
    : '这些观察只用于当前目标，可查看依据、修改或停用。不会计入水平。'), header);
  const messages = smartLearningStoredList('smartLearningTutor').filter(row => row.goalKey === book.goal);
  const records = smartLearningLog(book.goal);
  for (const item of [book.summary, ...book.notes.slice().reverse()].filter(Boolean)) {
    const card = node('article', 'sl-book-item', '');
    const title = item.id === 'summary' ? '较早对话摘要' : SMART_LEARNING_CATEGORIES[item.category] || '观察';
    const state = item.invalidated ? '依据已排除' : item.disabled ? '已停用' : item.edited ? '我已修正' : '';
    card.append(node('strong', '', [title, state].filter(Boolean).join(' · ')), node('p', '', item.note));
    if (item.id === 'summary' && item.edited) card.append(node('p', 'sl-muted', '已固定你的修正。移除后，导师只会从后续对话提炼新摘要。'));
    const sources = item.sources || item.sourceIds?.map(id => ({ id, kind: 'message' })) || [];
    if (sources.length) {
      const list = node('details', 'sl-note-sources', '');
      list.append(node('summary', '', '查看依据 · ' + sources.length + ' 条'));
      for (const ref of sources) {
        const original = ref.kind === 'message' ? messages.find(row => row.id === ref.id) : records.find(row => row.id === ref.id);
        const content = !original ? '原记录已超出保留范围' : original.excluded ? '记录已排除' :
          (original.role === 'user' ? '我 · ' : original.role === 'tutor' ? '导师 · ' : '') +
          smartLearningCleanText(original.text || original.summary || original.evidence, 380);
        list.append(node('p', '', content));
      }
      card.append(list);
    }
    const actions = node('div', 'sl-message-actions', '');
    if (!item.invalidated) {
      actions.append(smartLearningButton('修正', 'smart-learning-book', 'edit', item.id),
        smartLearningButton(item.disabled ? '恢复使用' : '停用', 'smart-learning-book', 'toggle', item.id));
    }
    actions.append(smartLearningButton('移除', 'smart-learning-book', 'remove', item.id));
    card.append(actions);
    body.append(card);
  }
}

function smartLearningRenderBook() {
  const host = document.getElementById('smartLearningNotebook');
  if (!host) return;
  const goal = smartLearningCurrentProfile().goal;
  const book = smartLearningBook(goal);
  const count = document.getElementById('smartLearningNoteCount');
  const active = book.notes.filter(item => !item.disabled && !item.invalidated).length;
  if (count) count.textContent = book.muted ? '已暂停' : (active ? active + ' 条观察' : '随学习更新');
  const editor = host.querySelector('textarea');
  if (!editor || host.dataset.goal !== goal) {
    host.replaceChildren();
    host.dataset.goal = goal;
    if (goal) smartLearningRenderNotes(book, host);
    else host.append(smartLearningLine('p', 'sl-muted', '设定目标后，可在这里管理导师对你的长期观察。'));
  }
  const methods = document.getElementById('smartLearningMethods');
  if (methods) {
    const report = smartLearningMethodReport(goal);
    methods.replaceChildren();
    if (!report.methods.length) methods.append(smartLearningLine('p', 'sl-muted', '导师可以为同一技能尝试多种练法。完成后，这里会分别记录独立作答、辅助练习和换情境应用。'));
    for (const row of report.methods) {
      const item = smartLearningLine('article', 'sl-book-item', '');
      const track = { exam: '做题', language: '实际运用', skill: '目标技能' }[row.track];
      item.append(smartLearningLine('strong', '', track + ' · ' + row.target), smartLearningLine('p', '', row.method),
        smartLearningLine('p', 'sl-muted', '独立达成 ' + row.secure + ' / ' + row.independent + ' · 使用辅助 ' + row.assisted +
          ' 次' + (row.transfer ? ' · 换情境达成 ' + row.transferSecure + ' / ' + row.transfer : '')));
      if (row.prediction) item.append(smartLearningLine('p', 'sl-muted', '待检验 · ' + row.prediction));
      methods.append(item);
    }
    if (report.methods.length) methods.append(smartLearningLine('p', 'sl-muted', report.caveat));
  }
  const gaps = document.getElementById('smartLearningGaps');
  if (!gaps) return;
  gaps.replaceChildren();
  const pending = book.gaps.filter(item => !item.done).length;
  document.getElementById('smartLearningGapCount').textContent = pending ? pending + ' 项待处理' : '';
  if (!book.gaps.length) gaps.append(smartLearningLine('p', 'sl-muted', '需要额外材料或工具时，导师会说明用途和目前可用的替代练法。需求只保存在你的学习记录中。'));
  for (const row of book.gaps.slice().reverse()) {
    const item = smartLearningLine('article', 'sl-book-item', '');
    item.append(smartLearningLine('strong', '', (row.done ? '已处理 · ' : '') + row.capability), smartLearningLine('p', '', row.purpose));
    if (row.request) item.append(smartLearningLine('p', '', '可以补充 · ' + row.request));
    item.append(smartLearningLine('p', '', '现在可做 · ' + row.alternative));
    const menu = smartLearningLine('div', 'sl-message-actions', '');
    if (!row.done) menu.append(smartLearningButton('补充信息', 'smart-learning-book', 'provide', row.id),
      smartLearningButton('用替代练法', 'smart-learning-book', 'alternative', row.id));
    menu.append(smartLearningButton(row.done ? '重新打开' : '标为已处理', 'smart-learning-book', 'resolve', row.id));
    item.append(menu);
    gaps.append(item);
  }
}

function smartLearningShowBook(id) {
  const panel = document.getElementById(id);
  if (!panel) return;
  panel.open = true;
  panel.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

registerAction('smart-learning-book', function () {
  const op = this.dataset.arg1, id = this.dataset.arg2;
  if (op === 'open' || op === 'gaps') return smartLearningShowBook(op === 'open' ? 'smartLearningBookPanel' : 'smartLearningGapPanel');
  const book = smartLearningBook(smartLearningCurrentProfile().goal);
  const item = id === 'summary' ? book.summary : book.notes.find(row => row.id === id);
  const gap = book.gaps.find(row => row.id === id);
  const host = document.getElementById('smartLearningNotebook');
  if (op === 'edit' && item && !item.invalidated) {
    const menu = this.parentElement;
    const text = smartLearningLine('textarea', 'sl-note-editor', '');
    text.value = item.note; text.maxLength = id === 'summary' ? 1500 : 340; text.rows = 4;
    text.setAttribute('aria-label', '修正导师记忆');
    menu.replaceChildren(text, smartLearningButton('保存修正', 'smart-learning-book', 'save', id),
      smartLearningButton('取消', 'smart-learning-book', 'cancel', id));
    text.focus(); return;
  }
  if (op === 'provide' && gap) {
    const input = document.getElementById('smartLearningMessage');
    if (input) {
      if (!input.value.trim()) input.value = '关于「' + gap.capability + '」，我可以补充';
      input.focus(); input.scrollIntoView?.({ block: 'center' });
    }
    return;
  }
  if (op === 'alternative' && gap) {
    smartLearningSendMessage('我现在先用这个替代练法。' + gap.alternative, { shortcut: true, practiceOnly: true }); return;
  }
  if (op === 'resolve' && gap) gap.done = !gap.done;
  else if (op === 'mute') book.muted = !book.muted;
  else if (op === 'save' && item) {
    const note = smartLearningNoteText(this.parentElement.querySelector('textarea')?.value, id === 'summary' ? 1500 : 340);
    if (!note) { toastMsg('请填写有效的学习信息，避免写入密钥或身份资料'); return; }
    item.note = note; item.edited = true;
  } else if (op === 'toggle' && item) item.disabled = !item.disabled;
  else if (op === 'remove' && item) {
    if (id === 'summary') {
      book.summaryThrough = item.lastId || '';
      book.summary = null;
    }
    else {
      book.notes = book.notes.filter(row => row !== item);
      book.blocked.push({ id, category: item.category, ids: item.sources.map(source => source.id) });
    }
  } else if (op !== 'cancel') return;
  if (op !== 'cancel') {
    if (smartLearningTutorBusy || smartLearningBusy) smartLearningCancelRequests();
    smartLearningSaveBook(book);
  }
  host?.replaceChildren();
  smartLearningRenderBook();
});

function smartLearningRenderTrace(row, bubble) {
  const handled = typeof smartLearningActionHistory === 'function' && smartLearningActionHistory(row, bubble);
  if (!handled && (typeof smartLearningActionPrefs !== 'function' || smartLearningActionPrefs().visible) && Array.isArray(row.toolTrace) && row.toolTrace.length) {
    const details = smartLearningLine('details', 'sl-trace', '');
    details.append(smartLearningLine('summary', '', '导师使用的工具 · ' + row.toolTrace.length));
    const list = smartLearningLine('ol', '', '');
    for (const step of row.toolTrace) list.append(smartLearningLine('li', '', step));
    details.append(list);
    if (typeof smartLearningRenderCalculations === 'function') smartLearningRenderCalculations(row, details);
    bubble.append(details);
  }
  if (row.memoryCount || row.gapCount) {
    const menu = smartLearningLine('div', 'sl-message-actions', '');
    if (row.memoryCount) menu.append(smartLearningButton('查看导师记忆', 'smart-learning-book', 'open'));
    if (row.gapCount) menu.append(smartLearningButton('查看工具需求与替代练法', 'smart-learning-book', 'gaps'));
    bubble.append(menu);
  }
}
