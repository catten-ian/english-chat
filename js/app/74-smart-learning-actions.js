/* ============================================================
   App module: Smart Learning public execution receipts. Only app-defined events can be shown.
   Never render model scratch text, tool arguments, raw results or fetched material.
   ============================================================ */
'use strict';

let smartLearningLiveRun = null;
let smartLearningRunDialog = null;
let smartLearningRunClock = null;

function smartLearningActionPrefs() {
  const value = getSetting('smartLearningActionPrefs', {});
  return { visible: value?.visible !== false, expanded: value?.expanded === true,
    zoom: [85, 100, 115, 130, 145, 160].includes(value?.zoom) ? value.zoom : 100 };
}

function smartLearningActionTime(ms) {
  if (!Number.isFinite(ms) || ms < 100) return '<0.1 秒';
  return ms < 60000 ? (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' 秒'
    : Math.floor(ms / 60000) + ' 分 ' + Math.floor(ms % 60000 / 1000) + ' 秒';
}

function smartLearningActionTitle(name, args = {}) {
  if (name === 'web_search' && typeof smartLearningWebProvider === 'function') {
    return (SMART_LEARNING_SEARCH_NAMES[smartLearningWebProvider()] || '联网') + ' 搜索公开资料';
  }
  const title = ({
    ready: '核对可用的学习工具', model: '安排这一轮教学', review: '结合查阅结果继续安排',
    revise: '根据检查结果调整活动', teach: '核对并准备回复', plan: '编排学习计划',
    material: '阅读资料并设计活动', feedback: '评阅这次作答', score_voice: '用讯飞和驰声评阅录音'
  })[name];
  if (title) return title;
  if (name === 'search_question_bank') {
    const heading = args?.mode === 'regex' ? '用正则表达式检索题库' :
      args?.scope === 'passage' || args?.query || args?.type ? '按篇筛选原题' : '筛选题库';
    const type = typeof SMART_LEARNING_PASSAGE_TYPES !== 'undefined' && Object.hasOwn(SMART_LEARNING_PASSAGE_TYPES, args?.type)
      ? SMART_LEARNING_PASSAGE_TYPES[args.type][0] : '';
    const year = Number.isInteger(args?.year) && args.year >= 1900 && args.year <= 2200 ? args.year + ' 年' : '';
    const fields = { passage: '原文', question: '题干', options: '选项', answer: '答案', paper: '卷名' };
    const scopes = Array.isArray(args?.fields) ? Object.keys(fields).filter(k => args.fields.includes(k)).map(k => fields[k]).join('、') : '';
    return [heading, year, type, scopes].filter(Boolean).join(' · ');
  }
  if (name === 'read_learning_record') return ({ attempt: '核对历史作答', message: '回看对话', work: '查阅旧稿', material: '查阅学习资料' })[args?.kind] || '查阅学习记录';
  return SMART_LEARNING_TOOL_LABELS[name] || '处理教学任务';
}

function smartLearningActionDetail(name, output = {}) {
  if (output.error) return ({
    time_limit: '达到时限', memory_limit: '达到内存上限', output_limit: '输出过长', cancelled: '已停止',
    analysis_budget: '本轮计算次数已用完', input_too_large: '输入过大，可分批计算', invalid_code_length: '程序长度超限',
    analysis_busy: '后台计算繁忙', analysis_unavailable: '当前计算方式未启用', interpreter_unavailable: '解释器暂不可用',
    program_error: '程序需要调整', unsupported_result: '返回格式不支持', rate_limit: '请求过于频繁',
    unavailable: '暂时不可用', timeout: '读取超时', invalid_regex: '表达式有误', no_text: '未取得正文',
    search_unavailable: '搜索暂不可用', page_unavailable: '未取得网页', restricted_url: '仅限公开页面'
  })[output.error] || '未能采用';
  const count = value => Number.isInteger(value) && value >= 0 ? value : 0;
  if (name === 'model' || name === 'review' || name === 'revise') {
    const n = output.toolCalls?.filter?.(item => item?.function?.name !== 'teach')?.length;
    return n ? '请求 ' + n + ' 项操作' : '已拟好回复';
  }
  if (name === 'plan' && output.tasks) return '已编排 ' + count(output.tasks.length) + ' 项任务';
  if (name === 'material' && output.activities) return '已设计 ' + count(output.activities.length) + ' 项活动';
  if (name === 'summarize_learning') return '本机 · ' + count(output.rows) + ' 次作答 · ' + count(output.total) + ' 个分组';
  if (name === 'teaching_guide') return '查看 ' + count(Object.keys(output.guides || {}).length) + ' 项说明';
  if (name === 'language_reference') return '本机 · ' + count(output.count) + ' 项参考';
  if (name === 'teach' && output.assignment) return '编排 ' + count(output.assignment.parts.length) + ' 组任务';
  if (name === 'web_search') return '返回 ' + count(output.results?.length) + ' 条来源';
  if (name === 'extract_webpage') {
    const url = typeof smartLearningWebLink === 'function' && smartLearningWebLink(output.url);
    return (url ? new URL(url).hostname + ' · ' : '') + '读取 ' + count(output.text?.length) + ' 字' + (output.nextOffset ? ' · 还有下文' : '');
  }
  if (name === 'read_bank_passage') return '原文及 ' + count(output.questions?.length) + ' 道题 · 仅查阅';
  if (name === 'teach' && output.activity) {
    const activity = output.activity;
    if (activity.source === 'bank_set') return '准备 ' + count(activity.questionNumbers?.length) + ' 道原题';
    if (activity.widget) return '准备互动练习';
    if (activity.speech) return '准备录音练习';
    if (activity.fields?.length) return '准备 ' + count(activity.fields.length) + ' 项作答';
    return '准备练习';
  }
  if (output.passages) return '匹配 ' + count(output.total) + ' 篇，查看 ' + count(output.passages.length) + ' 篇摘要';
  if (output.candidates) return '找到 ' + count(output.candidates.length) + ' 道候选题';
  if (output.records) return '匹配 ' + count(output.total) + ' 条记录';
  if (output.methods) return '比较 ' + count(output.methods.length) + ' 种练法';
  if (output.host) return (output.host === 'server' ? '服务器' : '浏览器') +
    (Number.isInteger(output.rows) ? ' · ' + count(output.rows) +
      (output.total > output.rows ? '/' + count(output.total) : '') + ' 条输入' : '');
  return ({ remember_learning: '已暂存观察', report_tool_gap: '已记录所需支持',
    prepare_listening: '点播放时才会生成语音' })[name] || '';
}

function smartLearningBeginRun(kind = 'tutor') {
  const run = { start: Date.now(), steps: [], status: 'running', kind, canStop: !['feedback', 'score_voice'].includes(kind) };
  smartLearningLiveRun = run;
  smartLearningRenderActions();
  return run;
}

// Grading can coexist with a new chat request. Cancelling a tutor turn
// must never discard an already submitted answer.
function smartLearningStandaloneAction(kind) {
  const grading = ['feedback', 'score_voice'].includes(kind);
  const run = grading && smartLearningLiveRun?.status === 'running'
    ? { start: Date.now(), steps: [], status: 'running', kind, canStop: false } : smartLearningBeginRun(kind);
  const finish = smartLearningStartStep(run, kind);
  return (status, output = {}) => {
    if (run.status !== 'running') return {};
    if (status === 'done') finish(output);
    return smartLearningEndRun(run, status);
  };
}

function smartLearningStartStep(run, name, args) {
  if (!run || run.status !== 'running' || run.steps.length >= 64) return () => {};
  const step = { title: smartLearningActionTitle(name, args), at: Date.now(), state: 'running' };
  run.steps.push(step);
  smartLearningRenderActions();
  return (output = {}, state = '') => {
    if (run.status !== 'running' || step.state !== 'running') return;
    step.ms = Math.max(0, Date.now() - step.at);
    step.state = state || (output?.error || output?.deferred ? 'issue' : 'done');
    step.detail = smartLearningActionDetail(name, output || {});
    smartLearningRenderActions();
  };
}

function smartLearningEndRun(run, status) {
  if (!run || run.status !== 'running') return {};
  run.status = status;
  run.ms = Math.max(0, Date.now() - run.start);
  for (const step of run.steps) {
    if (step.state !== 'running') continue;
    step.ms = Math.max(0, Date.now() - step.at);
    step.state = status === 'stopped' ? 'stopped' : status === 'failed' ? 'issue' : 'done';
  }
  if (smartLearningLiveRun === run && status !== 'stopped') smartLearningLiveRun = null;
  smartLearningRenderActions();
  return { execution: { ms: run.ms, status, steps: run.steps.map(({ title, detail, state, ms }) => ({ title, detail, state, ms })) } };
}

function smartLearningCloseActions(reset = false) {
  const panel = smartLearningRunDialog;
  smartLearningRunDialog = null;
  if (panel) {
    panel.dialog.close?.();
    panel.dialog.remove();
    if (!reset) (panel.trigger?.isConnected ? panel.trigger : document.getElementById('smartLearningActionsToggle'))?.focus?.({ preventScroll: true });
  }
  if (reset) {
    smartLearningEndRun(smartLearningLiveRun, 'stopped');
    smartLearningLiveRun = null;
    smartLearningRenderActions();
  }
}

function smartLearningActionSummary(run) {
  const status = ({ running: '进行中', done: '完成', failed: '未完成', stopped: '已停止' })[run.status] || '完成';
  return status + ' · ' + run.steps.length + ' 步 · ' + smartLearningActionTime(run.ms ?? Date.now() - run.start);
}

function smartLearningPaintSteps(list, run) {
  const follow = list.scrollTop + list.clientHeight >= list.scrollHeight - 24;
  list.style.fontSize = (smartLearningActionPrefs().zoom * 0.14).toFixed(1) + 'px';
  while (list.children.length > run.steps.length) list.lastElementChild.remove();
  run.steps.forEach((step, i) => {
    const row = list.children[i] || smartLearningLine('li', '', '');
    const state = ['running', 'done', 'issue', 'stopped'].includes(step.state) ? step.state : 'done';
    if (row.dataset.state !== state) {
      row.dataset.state = state;
      const main = smartLearningLine('div', '', '');
      main.append(smartLearningLine('strong', '', smartLearningCleanText(step.title, 60)));
      if (step.detail) main.append(smartLearningLine('small', '', smartLearningCleanText(step.detail, 90)));
      const status = { done: '完成', issue: '未采用', running: '正在执行', stopped: '已停止' }[state];
      const mark = smartLearningLine('span', 'sl-act-dot', { done: '✓', issue: '!', running: '', stopped: '–' }[state]);
      mark.setAttribute('aria-label', status);
      row.replaceChildren(mark, main, smartLearningLine('span', 'sl-act-elapsed', ''));
      if (!list.children[i]) list.append(row);
    }
    const time = smartLearningActionTime(step.ms ?? Date.now() - step.at);
    if (row.lastElementChild.textContent !== time) row.lastElementChild.textContent = time;
  });
  if (follow) list.scrollTop = list.scrollHeight;
}

function smartLearningActionPanel(root, run, history = false) {
  const bar = smartLearningLine('div', 'sl-act-bar', '');
  const stop = smartLearningButton('停止', 'smart-learning-cancel-request');
  stop.hidden = history || !run.canStop || run.status !== 'running';
  const toggle = smartLearningLine('button', 'sl-act-toggle', '');
  toggle.type = 'button';
  const title = smartLearningLine('strong', '', '导师动作');
  const status = smartLearningLine('span', '', '');
  toggle.append(title, status);
  const enlarge = smartLearningLine('button', 'sl-act-full', '放大');
  enlarge.type = 'button';
  enlarge.setAttribute('aria-label', '放大查看导师动作');
  enlarge.addEventListener('click', () => smartLearningOpenActions(run, enlarge));
  bar.append(toggle, enlarge);
  if (!history) bar.append(stop);
  const body = smartLearningLine('div', 'sl-act-body', '');
  const list = smartLearningLine('ol', 'sl-act-list', '');
  list.setAttribute('aria-label', '导师执行步骤');
  body.append(list);
  root.replaceChildren(bar, body);
  const expand = open => {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    if (open) smartLearningPaintSteps(list, run);
  };
  toggle.addEventListener('click', () => {
    const open = body.hidden;
    if (!history) setSetting('smartLearningActionPrefs', { ...smartLearningActionPrefs(), expanded: open });
    expand(open);
  });
  status.textContent = smartLearningActionSummary(run);
  expand(!history && smartLearningActionPrefs().expanded);
  return { run, status, body, list, stop };
}

function smartLearningOpenActions(run, trigger) {
  smartLearningCloseActions();
  const dialog = smartLearningLine('dialog', 'sl-act-dialog', '');
  dialog.setAttribute('aria-label', '导师动作');
  const header = smartLearningLine('div', 'sl-act-top', '');
  header.append(smartLearningLine('strong', '', '导师动作'));
  const close = smartLearningLine('button', '', '关闭');
  close.type = 'button';
  close.addEventListener('click', () => smartLearningCloseActions());
  header.append(close);
  const status = smartLearningLine('div', 'sl-act-info', '');
  const list = smartLearningLine('ol', 'sl-act-list', '');
  list.tabIndex = 0;
  list.setAttribute('aria-label', '导师执行步骤');
  const footer = smartLearningLine('div', 'sl-act-controls', '');
  const stop = smartLearningButton('停止', 'smart-learning-cancel-request');
  const buttons = [];
  for (const [delta, label, desc] of [[-1, '−', '缩小文字'], [0, '', '恢复默认字号'], [1, '+', '放大文字']]) {
    const button = smartLearningLine('button', '', label);
    button.type = 'button';
    button.setAttribute('aria-label', desc);
    button.addEventListener('click', () => {
      const pref = smartLearningActionPrefs();
      const zoom = delta ? Math.max(85, Math.min(160, pref.zoom + delta * 15)) : 100;
      setSetting('smartLearningActionPrefs', { ...pref, zoom });
      smartLearningRenderActions();
      for (const node of document.querySelectorAll('.sl-act-list')) node.style.fontSize = (zoom * 0.14).toFixed(1) + 'px';
    });
    buttons.push(button);
    footer.append(button);
  }
  footer.append(stop);
  dialog.append(header, status, list, footer);
  dialog.addEventListener('cancel', event => { event.preventDefault(); smartLearningCloseActions(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
      smartLearningCloseActions();
  });
  document.body.append(dialog);
  smartLearningRunDialog = { dialog, trigger, run, status, list, buttons, stop };
  dialog.showModal();
  smartLearningRenderActions();
}

function smartLearningRenderActions() {
  const host = document.getElementById('smartLearningActionStream');
  if (!host) return;
  const { visible, zoom } = smartLearningActionPrefs();
  const toggle = document.getElementById('smartLearningActionsToggle');
  toggle?.setAttribute('aria-pressed', String(visible));
  toggle?.setAttribute('title', visible ? '隐藏导师动作' : '显示导师动作');
  const live = visible && smartLearningLiveRun;
  host.hidden = !live;
  if (!live && host._actionView) { host.replaceChildren(); host._actionView = null; }
  if (live) {
    if (host._actionView?.run !== live) host._actionView = smartLearningActionPanel(host, live);
    const { status, body, list, stop } = host._actionView;
    stop.hidden = !live.canStop || live.status !== 'running';
    status.textContent = smartLearningActionSummary(live);
    if (!body.hidden) smartLearningPaintSteps(list, live);
  }
  const panel = smartLearningRunDialog;
  if (panel) {
    panel.status.textContent = smartLearningActionSummary(panel.run);
    panel.stop.hidden = !panel.run.canStop || panel.run.status !== 'running';
    panel.buttons[0].disabled = zoom <= 85;
    panel.buttons[1].textContent = zoom + '%';
    panel.buttons[2].disabled = zoom >= 160;
    smartLearningPaintSteps(panel.list, panel.run);
  }
  if (live?.status === 'running' && !smartLearningRunClock) smartLearningRunClock = setInterval(smartLearningRenderActions, 500);
  else if (live?.status !== 'running' && smartLearningRunClock) {
    clearInterval(smartLearningRunClock);
    smartLearningRunClock = null;
  }
}

function smartLearningActionHistory(row, bubble) {
  if (!Array.isArray(row.execution?.steps) || !row.execution.steps.length) return false;
  if (!smartLearningActionPrefs().visible) return true;
  const root = smartLearningLine('div', 'sl-act-panel sl-act-history', '');
  const view = smartLearningActionPanel(root, row.execution, true);
  if (typeof smartLearningRenderCalculations === 'function') smartLearningRenderCalculations(row, view.body);
  bubble.append(root);
  return true;
}

registerAction('smart-learning-actions-toggle', function () {
  const prefs = smartLearningActionPrefs();
  setSetting('smartLearningActionPrefs', { ...prefs, visible: !prefs.visible });
  smartLearningRenderActions();
  smartLearningRenderTutor();
  smartLearningRefreshPlanActions();
});

function smartLearningRefreshPlanActions() {
  const host = document.getElementById('smartLearningPlanSummary');
  if (!host) return;
  host.querySelector('.sl-act-panel')?.remove();
  const plan = smartLearningGetPlan();
  if (plan?.execution) smartLearningActionHistory(plan, host);
}
