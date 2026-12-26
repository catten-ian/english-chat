/* ============================================================
   AI 英语对话教练 — 统一异步任务状态与侧栏摘要
   App module: cross-cutting async task registry.

   任务状态只保存可恢复的元数据，不保存 prompt、回复或音频内容。
   Anki 旧队列仍是权威来源；这里把它映射成同一套视图，避免破坏已有队列契约。
============================================================ */
'use strict';

const ASYNC_TASK_KEY = 'ai_en_async_tasks';
const ASYNC_TASK_MAX = 120;
const ASYNC_TASK_TIMEOUT_MS = 15 * 60 * 1000;
const asyncTaskOwners = new Map();

function asyncTaskStorageKey() {
  const owner = typeof currentUser === 'function' ? currentUser() : null;
  return owner ? ASYNC_TASK_KEY + ':user:' + encodeURIComponent(owner) : ASYNC_TASK_KEY + ':visitor';
}

function asyncTaskRead(storageKey = asyncTaskStorageKey()) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(stored)) return [];
    const rows = stored.filter(row => row && typeof row === 'object' && row.id);
    const now = Date.now();
    let changed = false;
    rows.forEach(row => {
      // 页面被关闭或网络中断时没有 finally 可执行，避免永久显示“处理中”。
      if (row && row.status === 'running' && now - Number(row.updatedAt || row.startedAt || 0) > ASYNC_TASK_TIMEOUT_MS) {
        row.status = 'timeout';
        row.stage = '已超时';
        row.error = row.error || '任务超过 15 分钟没有进展';
        row.finishedAt = now;
        row.updatedAt = now;
        changed = true;
      }
    });
    if (changed) asyncTaskWrite(rows, storageKey);
    return rows;
  } catch (_) { return []; }
}

function asyncTaskWrite(rows, storageKey = asyncTaskStorageKey()) {
  const list = Array.isArray(rows) ? rows.slice(-ASYNC_TASK_MAX) : [];
  try { localStorage.setItem(storageKey, JSON.stringify(list)); } catch (_) {}
  return list;
}

function asyncTaskId() {
  return 'task_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function asyncTaskNotify() {
  try { window.dispatchEvent(new Event('async-tasks-changed')); } catch (_) {}
}

function registerAsyncTask(meta) {
  const now = Date.now();
  const input = meta || {};
  const task = {
    id: input.id || asyncTaskId(),
    type: String(input.type || 'async'),
    label: String(input.label || input.type || '后台任务'),
    status: input.status || 'running',
    progress: Math.max(0, Math.min(100, Number(input.progress) || 0)),
    stage: String(input.stage || '处理中'),
    error: input.error ? String(input.error).slice(0, 500) : null,
    createdAt: Number(input.createdAt) || now,
    startedAt: Number(input.startedAt) || now,
    updatedAt: now,
    finishedAt: null,
    detail: input.detail ? String(input.detail).slice(0, 160) : ''
  };
  const storageKey = asyncTaskStorageKey();
  const rows = asyncTaskRead(storageKey).filter(row => row.id !== task.id);
  rows.push(task);
  asyncTaskWrite(rows, storageKey);
  asyncTaskOwners.set(task.id, storageKey);
  asyncTaskNotify();
  return task.id;
}

function updateAsyncTask(id, patch) {
  if (!id) return null;
  const storageKey = asyncTaskOwners.get(id) || asyncTaskStorageKey();
  const rows = asyncTaskRead(storageKey);
  const task = rows.find(row => row.id === id);
  if (!task) { asyncTaskOwners.delete(id); return null; }
  Object.assign(task, patch || {});
  if (task.progress !== undefined) task.progress = Math.max(0, Math.min(100, Number(task.progress) || 0));
  task.updatedAt = Date.now();
  asyncTaskWrite(rows, storageKey);
  if (task.finishedAt) asyncTaskOwners.delete(id);
  if (storageKey === asyncTaskStorageKey()) asyncTaskNotify();
  return task;
}

function completeAsyncTask(id, detail) {
  return updateAsyncTask(id, { status: 'done', progress: 100, stage: '已完成', detail: detail || '', finishedAt: Date.now(), error: null, indeterminate: false });
}

function failAsyncTask(id, error, status) {
  const text = error && error.message ? error.message : String(error || '任务失败');
  const nextStatus = status || (error?.code === 'STREAM_TIMEOUT' || error?.name === 'TimeoutError' ? 'timeout' : error?.name === 'AbortError' ? 'cancelled' : 'failed');
  const stage = { timeout: '已超时', cancelled: '已取消' }[nextStatus] || '失败';
  return updateAsyncTask(id, { status: nextStatus, stage, indeterminate: false, error: nextStatus === 'cancelled' ? null : text.slice(0, 500), finishedAt: Date.now() });
}

function finishSpeakingScoreTask(id, grade) {
  const engines = Object.keys(grade.scores || {}).length;
  const detail = engines + ' 个评分引擎已返回成绩';
  if (grade.mode !== 'dual' || engines === 2) return completeAsyncTask(id, detail);
  return updateAsyncTask(id, { status: 'partial', progress: 100, stage: '部分完成', detail,
    error: '另一引擎未返回成绩，可进入口语反馈查看', finishedAt: Date.now(), indeterminate: false });
}

async function withAsyncTask(meta, work) {
  const id = registerAsyncTask(meta);
  try {
    const result = await work(id);
    completeAsyncTask(id);
    return result;
  } catch (error) {
    failAsyncTask(id, error);
    throw error;
  }
}

function trackAsyncTask(meta, work) {
  return typeof withAsyncTask === 'function' ? withAsyncTask(meta, work) : work();
}

function asyncTaskAnkiRows() {
  if (typeof getAnkiTasks !== 'function') return [];
  if (typeof currentUser === 'function' && (!currentUser() || currentUser() !== localStorage.getItem('ai_en_cache_owner'))) return [];
  return getAnkiTasks().map(task => {
    const progress = Number.isFinite(Number(task.progress)) ? Math.max(0, Math.min(100, Number(task.progress)))
      : task.status === 'done' ? 100 : task.status === 'running' ? 55 : task.status === 'failed' || task.status === 'dead' ? 100 : 12;
    const stage = task.stage || (task.status === 'pending' ? '排队中' : task.status === 'running' ? '推送中' : task.status === 'done' ? '已完成' : '失败，可重试');
    return { ...task, id: 'anki:' + task.id, source: 'anki', type: 'anki', label: task.label || task.kind || 'Anki 同步', progress, stage, updatedAt: task.updatedAt || task.createdAt || 0 };
  });
}

function unifiedAsyncTaskRows(recentlyCreated = false) {
  const rows = [...asyncTaskRead(), ...asyncTaskAnkiRows()];
  const timestamp = task => recentlyCreated
    ? Number(task.createdAt || task.startedAt || task.updatedAt || 0)
    : Number(task.updatedAt || task.createdAt || 0);
  return rows.sort((a, b) => timestamp(b) - timestamp(a));
}

function asyncTaskCounts(rows) {
  const counts = { active: 0, failed: 0, done: 0, total: rows.length };
  rows.forEach(row => {
    if (row.status === 'running' || row.status === 'pending') counts.active++;
    else if (['failed', 'dead', 'timeout', 'partial'].includes(row.status)) counts.failed++;
    else if (row.status === 'done') counts.done++;
  });
  return counts;
}

function asyncTaskStatusText(task) {
  if (task.status === 'pending') return '排队中';
  if (task.status === 'running') return '处理中';
  if (task.status === 'done') return '已完成';
  if (task.status === 'partial') return '部分完成';
  if (task.status === 'cancelled') return '已取消';
  if (task.status === 'timeout') return '已超时';
  if (task.status === 'dead') return '失败';
  return '失败';
}

function asyncTaskTypeText(type) {
  return ({ anki: '卡片', chat: '对话', grading: '评分', translation: '翻译', dictionary: '词典', audio: '音频', speech: '口语', image: '图片', import: '导入', backup: '备份', websearch: '搜索', ai: 'AI' })[type] || '后台';
}

function renderAsyncTaskRows(rows, emptyMessage) {
  return rows.length ? rows.map(task => {
    const progress = Math.max(0, Math.min(100, Number(task.progress) || 0));
    const retry = task.source === 'anki' && ['failed', 'dead'].includes(task.status)
      ? '<button class="async-task-retry" data-action="anki-task-retry" data-arg1="' + esc(String(task.id).slice(5)) + '" title="重试任务">重试</button>' : '';
    const error = task.error ? '<span class="async-task-error" title="' + esc(task.error) + '">!</span>' : '';
    return '<div class="async-task-row ' + esc(task.status || '') + '" title="' + esc(task.detail || task.error || task.stage || '') + '">' +
      '<div class="async-task-row-head"><span class="async-task-kind">' + esc(asyncTaskTypeText(task.type)) + '</span><span class="async-task-label">' + esc(task.label) + '</span><span class="async-task-stage">' + esc(task.stage || asyncTaskStatusText(task)) + '</span>' + error + retry + '</div>' +
      '<div class="async-task-track' + (task.indeterminate && task.status === 'running' ? ' is-indeterminate' : '') + '"><i style="width:' + progress + '%"></i></div>' +
      '<div class="async-task-row-foot"><span>' + esc(asyncTaskStatusText(task)) + '</span>' + (task.indeterminate && task.status === 'running' ? '' : '<span>' + progress + '%</span>') + '</div></div>';
  }).join('') : '<div class="async-task-empty">' + esc(emptyMessage || 'AI 请求、评分、翻译、音频和导入会在这里显示进度。') + '</div>';
}

function renderAsyncTaskSidebar() {
  const el = document.getElementById('asyncTaskSidebar');
  if (!el) return;
  const betaWorkspace = el.dataset?.betaWorkspace === 'true';
  const allRows = unifiedAsyncTaskRows(betaWorkspace);
  const counts = asyncTaskCounts(allRows);
  if (betaWorkspace) {
    el.dispatchEvent(new CustomEvent('beta-workspace-tasks', { detail: { rows: allRows, counts } }));
    return;
  }
  const rows = allRows.slice(0, 8);
  const headline = counts.active ? '进行中 ' + counts.active : counts.failed ? '失败 ' + counts.failed : counts.done ? '最近完成 ' + counts.done : '暂无后台任务';
  const desktop = renderAsyncTaskRows(rows);
  const active = allRows.find(task => task.status === 'running' || task.status === 'pending');
  const mobileText = active ? active.label + ' · ' + (active.stage || asyncTaskStatusText(active)) : headline;
  el.innerHTML = '<section class="async-task-section" aria-live="polite"><div class="async-task-heading"><span>后台任务</span><b>' + esc(headline) + '</b></div><div class="async-task-desktop">' + desktop + '</div><div class="async-task-mobile">' + (counts.active ? '<span class="async-task-mobile-count">' + counts.active + '</span>' : '') + '<span class="async-task-mobile-label" title="' + esc(mobileText) + '">' + esc(mobileText) + '</span>' + (counts.active && counts.failed ? '<em>失败 ' + counts.failed + '</em>' : '') + '</div></section>';
}

function asyncTaskRenderOnSidebar() {
  renderAsyncTaskSidebar();
  if (typeof renderAnkiTaskCenter === 'function' && document.getElementById('ankiTaskCenter')) renderAnkiTaskCenter();
}

window.addEventListener('async-tasks-changed', renderAsyncTaskSidebar);
window.addEventListener('app-auth-changed', renderAsyncTaskSidebar);
window.addEventListener('storage', event => {
  if (event.key === asyncTaskStorageKey() || event.key === 'ai_en_anki_tasks' || event.key === 'ai_en_cache_owner') renderAsyncTaskSidebar();
});
setTimeout(renderAsyncTaskSidebar, 0);
