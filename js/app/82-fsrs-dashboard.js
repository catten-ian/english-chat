/* ============================================================
   AI 英语对话教练 — FSRS 学习分组与统计面板
   App module: fsrs-dashboard
   分组是视图过滤器，不会移动卡片，也不会改变 FSRS 排程。
   一个卡片可以同时属于多个标签/来源分组。 */

let fsrsDashboardState = { cards: [], dueCards: [], groups: [], selected: [] };

function fsrsCardTags(card) {
  const tags = Array.isArray(card && card.tags) ? card.tags : [];
  return [...new Set(tags.map(tag => String(tag || '').trim()).filter(Boolean))];
}

function fsrsCardDeck(card) {
  return String(card && (card.deck_name || card.deckName || card.deck || '') || '').trim();
}

function fsrsCardSourceText(card) {
  const fields = card && card.fields && typeof card.fields === 'object' ? card.fields : {};
  return [card && card.source, card && card.source_kind, card && card.sourceKind,
    card && card.origin, card && card.model_name, card && card.modelName,
    fields.Source, fields.source, fields.来源].map(value => String(value || '')).join(' ').toLowerCase();
}

function fsrsCardMatchesGroup(card, groupId) {
  if (!groupId || groupId === 'all') return true;
  const tags = fsrsCardTags(card).map(tag => tag.toLowerCase());
  const deck = fsrsCardDeck(card).toLowerCase();
  const source = fsrsCardSourceText(card);
  if (groupId === 'vocabulary') return tags.includes('vocabulary') || /(?:^|::)词汇(?:$|::)/.test(deck) || /vocab|生词/.test(source);
  if (groupId === 'smart-learning') return tags.some(tag => /^(?:smart-learning|ai-tutor|learning-task|smart_learning)$/.test(tag)) || /smart learning|ai tutor|智能学习|学习任务/.test(source);
  if (groupId === 'weak-point') return tags.includes('weak-point') || tags.some(tag => tag.startsWith('wp_')) || /(?:^|::)薄弱点(?:$|::)/.test(deck);
  if (groupId === 'correction') return tags.includes('correction') || /(?:^|::)纠错(?:$|::)/.test(deck);
  if (groupId === 'extension') return tags.includes('extension') || /(?:^|::)拓展(?:$|::)/.test(deck);
  if (groupId.startsWith('tag:')) return tags.includes(groupId.slice(4).toLowerCase());
  return false;
}

function fsrsFilterCards(cards, groupIds) {
  const ids = Array.isArray(groupIds) ? groupIds.filter(id => id && id !== 'all') : [];
  if (!ids.length) return Array.isArray(cards) ? cards : [];
  return (Array.isArray(cards) ? cards : []).filter(card => ids.some(id => fsrsCardMatchesGroup(card, id)));
}

function fsrsBuildGroups(cards, dueCards) {
  const all = Array.isArray(cards) ? cards : [];
  const due = Array.isArray(dueCards) ? dueCards : [];
  const builtins = [
    ['vocabulary', '生词本', '📚'],
    ['smart-learning', 'AI 导师任务', '✨'],
    ['weak-point', '薄弱点', '🎯'],
    ['correction', '纠错', '🛠️'],
    ['extension', '拓展', '🧩']
  ];
  const groups = builtins.map(([id, label, icon]) => ({
    id, label, icon,
    total: all.filter(card => fsrsCardMatchesGroup(card, id)).length,
    due: due.filter(card => fsrsCardMatchesGroup(card, id)).length
  })).filter(group => group.total || group.due);
  const counts = new Map();
  for (const card of all) {
    for (const tag of fsrsCardTags(card)) {
      const lower = tag.toLowerCase();
      if (!lower || lower === 'vocabulary' || lower === 'weak-point' || lower === 'correction' || lower === 'extension' || /^(?:ai-tutor|smart-learning|learning-task|wp_)/.test(lower)) continue;
      const item = counts.get(lower) || { label: tag, total: 0, due: 0 };
      item.total++;
      counts.set(lower, item);
    }
  }
  [...counts.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).slice(0, 24)
    .forEach(([tag, item]) => groups.push({ id: 'tag:' + tag, label: '#' + item.label, icon: '🏷️', total: item.total,
      due: due.filter(card => fsrsCardMatchesGroup(card, 'tag:' + tag)).length }));
  return [{ id: 'all', label: '全部卡片', icon: '◉', total: all.length, due: due.length }, ...groups];
}

function fsrsCardState(card) {
  const state = String(card && (card.state_name || card.state || '') || '').toLowerCase();
  if (state === 'new' || card && (card.queue === 0 || card.type === 0)) return 'new';
  if (state === 'learning' || state === 'relearning' || state === 'learn' || card && [1, 3, 4].includes(card.queue)) return 'learn';
  return 'review';
}

function fsrsSameDay(value, now = new Date()) {
  if (!value) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toDateString() === now.toDateString();
}

function fsrsNumber(card, keys) {
  for (const key of keys) {
    const value = Number(card && card[key]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function fsrsStats(cards, dueCards) {
  const all = Array.isArray(cards) ? cards : [];
  const due = Array.isArray(dueCards) ? dueCards : [];
  const counts = all.reduce((result, card) => {
    result[fsrsCardState(card)]++;
    return result;
  }, { new: 0, learn: 0, review: 0 });
  const reps = all.reduce((sum, card) => sum + fsrsNumber(card, ['reps', 'reviews', 'review_count']), 0);
  const lapses = all.reduce((sum, card) => sum + fsrsNumber(card, ['lapses', 'lapse_count']), 0);
  const intervals = all.map(card => fsrsNumber(card, ['scheduled_days', 'interval', 'interval_days'])).filter(value => value > 0);
  const stabilities = all.map(card => fsrsNumber(card, ['stability', 'stability_days'])).filter(value => value > 0);
  const difficulties = all.map(card => fsrsNumber(card, ['difficulty'])).filter(value => value > 0);
  const today = all.filter(card => fsrsSameDay(card.last_review || card.last_reviewed_at || card.last_review_at)).length;
  const mature = all.filter(card => fsrsNumber(card, ['scheduled_days', 'interval', 'interval_days']) >= 21).length;
  const retention = reps > 0 ? Math.round(Math.max(0, reps - lapses) / reps * 100) : null;
  const estimatedSeconds = due.reduce((sum, card) => sum + (fsrsCardState(card) === 'new' ? 45 : fsrsCardState(card) === 'learn' ? 30 : 22), 0);
  return {
    total: all.length, due: due.length, today, mature, young: Math.max(0, all.length - mature),
    new: counts.new, learn: counts.learn, review: counts.review, reps, lapses, retention,
    avgInterval: intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0,
    avgStability: stabilities.length ? stabilities.reduce((a, b) => a + b, 0) / stabilities.length : 0,
    avgDifficulty: difficulties.length ? difficulties.reduce((a, b) => a + b, 0) / difficulties.length : 0,
    estimatedMinutes: Math.max(0, Math.ceil(estimatedSeconds / 60))
  };
}

function fsrsStatCard(label, value, detail, tone) {
  return `<div class="fsrs-stat-card${tone ? ' ' + tone : ''}"><span>${esc(label)}</span><strong>${esc(String(value))}</strong><small>${esc(detail || '')}</small></div>`;
}

function fsrsGroupButton(group, selected) {
  const active = group.id === 'all' ? !selected.length : selected.includes(group.id);
  return `<button type="button" class="fsrs-group-chip${active ? ' is-active' : ''}" data-action="fsrs-toggle-group" data-argc="1" data-arg1="${esc(group.id)}" aria-pressed="${active}"><span>${group.icon}</span><b>${esc(group.label)}</b><small>${group.due} 待学 · ${group.total} 张</small></button>`;
}

function fsrsSelectedGroups() {
  return Array.isArray(fsrsDashboardState.selected) ? fsrsDashboardState.selected : [];
}

function fsrsPersistSelectedGroups(groups) {
  fsrsDashboardState.selected = [...new Set((Array.isArray(groups) ? groups : []).filter(id => id && id !== 'all'))];
  try { if (typeof setSetting === 'function') setSetting('fsrsStudyGroups', fsrsDashboardState.selected); } catch (_) {}
}

function fsrsToggleGroup(groupId) {
  const current = fsrsSelectedGroups();
  if (groupId === 'all') fsrsPersistSelectedGroups([]);
  else fsrsPersistSelectedGroups(current.includes(groupId) ? current.filter(id => id !== groupId) : [...current, groupId]);
  renderFsrsDashboard(fsrsDashboardState.cards, fsrsDashboardState.dueCards, fsrsDashboardState.meta);
}

function fsrsStartSelectedReview() {
  const selected = fsrsSelectedGroups();
  if (!selected.length) return startWebReview();
  startWebReview(2000, selected);
}

function fsrsStartGroupReview(groupId) {
  if (!groupId || groupId === 'all') return startWebReview();
  startWebReview(2000, [groupId]);
}

function fsrsMetricValue(value, suffix) {
  return value ? (Number.isInteger(value) ? value : value.toFixed(1)) + suffix : '—';
}

function fsrsDetailHtml(stats) {
  return `<details class="fsrs-stats-details"><summary>查看完整统计</summary><div class="fsrs-detail-grid">
    <span>总卡片<strong>${stats.total}</strong></span><span>新卡<strong>${stats.new}</strong></span><span>学习中<strong>${stats.learn}</strong></span><span>复习<strong>${stats.review}</strong></span>
    <span>成熟卡<strong>${stats.mature}</strong></span><span>年轻卡<strong>${stats.young}</strong></span><span>复习次数<strong>${stats.reps || '—'}</strong></span><span>遗忘次数<strong>${stats.lapses || '—'}</strong></span>
    <span>平均间隔<strong>${fsrsMetricValue(stats.avgInterval, ' 天')}</strong></span><span>平均稳定性<strong>${fsrsMetricValue(stats.avgStability, ' 天')}</strong></span><span>平均难度<strong>${fsrsMetricValue(stats.avgDifficulty, '')}</strong></span><span>今日已复习<strong>${stats.today}</strong></span>
  </div></details>`;
}

function renderFsrsDashboard(cards, dueCards, meta) {
  const box = document.getElementById('pmAnkiDeck');
  if (!box) return;
  const all = Array.isArray(cards) ? cards : [];
  const due = Array.isArray(dueCards) ? dueCards : [];
  const saved = (() => { try { return typeof getSetting === 'function' ? getSetting('fsrsStudyGroups', []) : []; } catch (_) { return []; } })();
  const groups = fsrsBuildGroups(all, due);
  const valid = new Set(groups.map(group => group.id));
  const selected = [...new Set((Array.isArray(saved) ? saved : []).filter(id => valid.has(id) && id !== 'all'))];
  fsrsDashboardState = { cards: all, dueCards: due, groups, selected, meta: meta || {} };
  const filteredAll = fsrsFilterCards(all, selected);
  const filteredDue = fsrsFilterCards(due, selected);
  const stats = fsrsStats(filteredAll, filteredDue);
  const activeLabel = selected.length ? groups.filter(group => selected.includes(group.id)).map(group => group.label).join(' + ') : '全部卡片';
  const groupHtml = groups.map(group => fsrsGroupButton(group, selected)).join('');
  box.innerHTML = `<div class="fsrs-dashboard">
    <div class="pm-deck-head"><span class="pm-deck-title">🧠 网页 FSRS</span><span class="pm-deck-meta">${stats.total} 张 · ${esc(meta?.schedulerLabel || '调度器')}</span></div>
    <div class="fsrs-stat-grid">
      ${fsrsStatCard('今日待学', stats.due, stats.estimatedMinutes ? '预计约 ' + stats.estimatedMinutes + ' 分钟' : '队列为空', 'due')}
      ${fsrsStatCard('今日已复习', stats.today, '按最近复习时间统计', 'today')}
      ${fsrsStatCard('成熟卡', stats.mature, '间隔 ≥ 21 天', 'mature')}
      ${fsrsStatCard('留存率', stats.retention === null ? '—' : stats.retention + '%', stats.reps ? '基于复习次数与遗忘次数' : '累计复习后显示', 'retention')}
    </div>
    <div class="fsrs-queue-line"><span>待新学 <b>${stats.new}</b></span><span>学习中 <b>${stats.learn}</b></span><span>待复习 <b>${stats.review}</b></span><span>当前范围 <b>${esc(activeLabel)}</b></span></div>
    ${fsrsDetailHtml(stats)}
    <div class="fsrs-group-panel"><div class="fsrs-group-heading"><div><strong>按内容选择学习范围</strong><small>分组按标签与来源推导，卡片可以同时出现在多个分组</small></div><button type="button" class="a-btn small" data-action="fsrs-start-selected-review">▶ 开始当前范围</button></div><div class="fsrs-group-list">${groupHtml || '<span class="fsrs-empty">暂无可分组卡片</span>'}</div></div>
    <div class="fsrs-actions"><button class="a-btn primary" data-action="start-web-review">✅ 全部开始复习</button><button class="a-btn ghost" data-action="anki-sync">🔄 同步统计</button></div>
  </div>`;
}

