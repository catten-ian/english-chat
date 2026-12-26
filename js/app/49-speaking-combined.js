/* ============================================================
   App module: Combined listening and speaking practice persistence.
============================================================ */
'use strict';

const SPEAKING_COMBINED_KEY = 'speakingCombinedSession';

function speakingInterruptionStart(view) {
  if (!view || view.interruptionStartedAt) return;
  view.interruptionStartedAt = Date.now();
}

function speakingInterruptionEnd(view) {
  if (!view?.interruptionStartedAt) return;
  const endedAt = Date.now();
  const startedAt = view.interruptionStartedAt;
  view.interruptions = Array.isArray(view.interruptions) ? view.interruptions : [];
  view.interruptions.push({ startedAt, endedAt, duration: Math.max(0, endedAt - startedAt) });
  view.interruptionStartedAt = null;
}

function speakingInterruptionSummary(view) {
  const rows = Array.isArray(view?.interruptions) ? view.interruptions : [];
  const active = view?.interruptionStartedAt ? Date.now() - view.interruptionStartedAt : 0;
  const total = rows.reduce((sum, row) => sum + Number(row.duration || (row.endedAt - row.startedAt) || 0), 0) + active;
  return rows.length + (active ? 1 : 0) + ' 次 · 共 ' + Math.round(total / 60000 * 10) / 10 + ' 分钟';
}

function speakingCombinedRows(view) {
  const saved = view.combined.recordings || [];
  const current = (view.answers || []).map(answer => answer.row?.id).filter(Boolean);
  return [...new Set([...saved, ...current])];
}

function saveSpeakingCombinedSession(view, exit = false) {
  if (!view?.combined || view.owner !== currentUser()) return;
  if (exit) {
    speakingInterruptionEnd(view);
    view.combined.lastExitAt = Date.now();
  }
  const session = view.combined;
  const selected = session.listeningSession?.root
    ? session.listeningSession.exercise.questions.map((_, index) => session.listeningSession.root.querySelector('input[name="listen-' + index + '"]:checked')?.value ?? null)
    : session.listeningChoices || [];
  const record = {
    id: session.id || betaRevisionId(), owner: view.owner, timestamp: session.timestamp || Date.now(),
    lastExitAt: session.lastExitAt || null, stage: session.stage || 'setup',
    listeningId: session.listeningId, speakingId: session.speakingId,
    listeningChoices: selected, listeningReview: session.listeningReview || null,
    speakingIndex: view.index || 0, recordings: speakingCombinedRows(view),
    unlimited: Boolean(session.unlimited), interruptions: session.interruptions || []
  };
  session.id = record.id;
  session.listeningChoices = selected;
  session.recordings = record.recordings;
  session.interruptions = record.interruptions;
  setSetting(SPEAKING_COMBINED_KEY, record);
}

function loadSpeakingCombinedSession() {
  const row = getSetting(SPEAKING_COMBINED_KEY, null);
  return row?.owner === currentUser() ? row : null;
}

function speakingReportLink(id, label = '查看答题报告') {
  if (!id) return '';
  return '<a class="dict-btn" href="#speaking-report/' + encodeURIComponent(id) + '">' + esc(label) + '</a>';
}

function speakingExamHistoryMarkup() {
  const runs = betaRevisionRows('speakingExamRuns');
  if (!runs.length) return '';
  return '<details class="beta-revision-list"><summary>整套模拟记录 · ' + runs.length + '</summary>' +
    runs.map(run => '<div class="qg-record-row"><span>' + esc(new Date(run.timestamp).toLocaleString()) +
      ' · 已录音 ' + (run.recordings || []).length + ' 题</span>' + speakingReportLink(run.id) +
      '<button type="button" class="dict-btn" data-action="speaking-exam-history" data-arg1="' + esc(run.id) +
      '">回听与评分</button></div>').join('') + '</details>';
}

function speakingFullExamHistoryMarkup() {
  const runs = betaRevisionRows('fullSpeakingExamRuns');
  if (!runs.length) return '';
  return '<details class="beta-revision-list"><summary>全真模拟答题报告 · ' + runs.length + '</summary>' +
    runs.map(run => {
      const href = new URL(location.href);
      href.hash = 'speaking-report/' + encodeURIComponent(run.id);
      const label = new Date(run.timestamp).toLocaleString() + (run.complete ? ' · 已交卷' : run.checkpoint ? ' · 已保存进度' : ' · 中途结束') +
        (run.mode === 'listening' ? ' · 听力专项' : ' · 口语 ' + (run.recordings || []).length + ' 题');
      return '<a class="dict-btn" href="' + esc(href.href) + '">' + esc(label) + ' · 查看报告</a>';
    }).join('') + '</details>';
}

let speakingReportView = null;

function speakingReportRoute() {
  return /^#speaking-report\/([A-Za-z0-9_-]{8,100})$/.exec(location.hash)?.[1] || '';
}

function closeSpeakingReport() {
  if (!speakingReportView) return;
  speakingReportView.controller.abort();
  speakingReportView.mounted?.dispose();
  speakingReportView = null;
}

async function openSpeakingReport(runId) {
  const content = document.getElementById('questionGameContent');
  if (!content || !isAuthed()) return;
  if (speakingReportView?.runId === runId) return;
  stopSpeakingPractice();
  closeSpeakingReport();
  const controller = new AbortController();
  const view = { runId, controller, mounted: null };
  speakingReportView = view;
  const loading = document.createElement('p');
  loading.setAttribute('role', 'status');
  loading.textContent = '正在读取答题报告…';
  content.replaceChildren(loading);
  const returnToPractice = () => {
    const url = new URL(location.href);
    url.hash = 'speaking';
    history.replaceState(history.state, '', url);
    renderSpeakingGame(content);
  };

  try {
    const response = await fetch('speaking-review.html', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const template = new DOMParser().parseFromString(await response.text(), 'text/html')
      .querySelector('[data-speaking-report="standalone"]');
    if (!template) throw new Error('缺少报告模板');
    if (speakingReportView !== view || !content.isConnected) return;
    const surface = document.importNode(template, true);
    surface.dataset.speakingReport = 'embedded';
    content.replaceChildren(surface);
    content.closest('#questionGameArea')?.scrollTo(0, 0);
    view.mounted = mountSpeakingReport(surface, {
      runId, embedded: true, onBack: returnToPractice, track: trackAsyncTask,
      onRunChange(id) {
        view.runId = id;
        const url = new URL(location.href);
        url.hash = 'speaking-report/' + id;
        history.replaceState(history.state, '', url);
      },
      onLookup(word, rect, context) {
        const count = word.split(/\s+/).length;
        const sentence = count > 4 || /[,!?;:。！？\u4e00-\u9fff]/.test(word);
        tipSelected = word;
        showTip(rect, word);
        void translateSelection(word, sentence, count > 1 && !sentence, '\n\n试卷语境：' + context);
      },
      onVocabChange: renderVocab,
      openVocab() {
        setFeedbackPanelMode('expanded');
        switchRightTab('feedback');
        switchFeedbackTab('vocab');
      },
      openDictionary() {
        setFeedbackPanelMode('expanded');
        switchRightTab('dict');
      }
    });
  } catch (error) {
    if (controller.signal.aborted || speakingReportView !== view) return;
    loading.textContent = '答题报告载入失败。请返回练习后重试。';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'dict-btn';
    back.textContent = '返回口语练习';
    back.addEventListener('click', returnToPractice);
    content.replaceChildren(loading, back);
  }
}

window.addEventListener('hashchange', () => {
  if (!isAuthed() || document.getElementById('loginOverlay')?.style.display === 'flex') return;
  const runId = speakingReportRoute();
  if (!runId && location.hash !== '#speaking' && !speakingReportView) return;
  currentGameTab = 'speaking';
  switchMode('game', true);
  if (runId) void openSpeakingReport(runId);
});

function saveSpeakingExamRun(view) {
  const recordings = view.answers.filter(answer => answer.row.audio).map(answer => answer.row.id);
  if (!view.run || view.owner !== currentUser()) return;
  if (view.interruptionStartedAt && !view.busy) speakingInterruptionEnd(view);
  view.run.interruptions = view.interruptions || [];
  view.run.interruptionCount = view.run.interruptions.length;
  view.run.interruptedMs = view.run.interruptions.reduce((sum, item) => sum + Number(item.duration || 0), 0);
  view.run.lastExitAt = view.lastExitAt || null;
  const runs = betaRevisionRows('speakingExamRuns').filter(run => run.id !== view.run.id);
  setSetting('speakingExamRuns', [{ ...view.run, recordings }, ...runs].slice(0, 5));
}

async function restoreSpeakingExamRun(view, id) {
  if (view.busy) return;
  const run = betaRevisionRows('speakingExamRuns').find(item => item.id === id);
  if (!run) return;
  const saved = new Map(betaSpeakingRows().map(row => [row.id, row]));
  const recordingIds = run.recordings || [];
  const taskIds = new Set(recordingIds.map(recordId => saved.get(recordId)?.exerciseId).filter(Boolean));
  const groups = questionBankEntries('speaking');
  const papers = speakingPaperGroups(groups);
  const matchingPaper = papers.find(paper => paper.id === run.paperId) ||
    papers.find(paper => paper.groups.some(group => speakingTasks(group).some(task => taskIds.has(task.id))));
  const tasks = matchingPaper ? speakingPaperTasks(groups, matchingPaper.id) : view.paper;
  view.busy = true;
  try {
    const answers = await Promise.all(recordingIds.map(async recordId => {
      const row = saved.get(recordId);
      const task = tasks.find(item => item.id === row?.exerciseId);
      if (!task) return null;
      const blob = await loadSpeakingRecording(view, row);
      return { task, row, blob };
    }));
    if (!speakingViewActive(view)) return;
    view.run = run;
    view.paper = tasks;
    view.paperId = matchingPaper?.id || run.paperId || view.paperId;
    view.interruptions = run.interruptions || [];
    view.lastExitAt = run.lastExitAt || null;
    view.answer = null;
    view.answers = answers.filter(Boolean);
    view.scorer = 'dual';
    renderSpeakingExamReview(view);
  } finally { view.busy = false; updateSpeakingReview(view); }
}

function combinedListeningEntries() {
  return questionBankEntries('listening').filter(item => !item.practiceOnly);
}

function restoreCombinedSetup(view, combinedSaved, groups, paperGroups, selectedPaper) {
  const listeningEntries = combinedListeningEntries();
  const selectedListening = combinedSaved?.listeningId || getSetting('questionGameListeningSelection', '');
  const listeningId = listeningEntries.find(item => item.id === selectedListening)?.id || listeningEntries[0]?.id;
  const combinedPaper = paperGroups.find(item => item.id === combinedSaved?.speakingId) ||
    paperGroups.find(item => item.groups.some(group => group.id === combinedSaved?.speakingId)) || selectedPaper;
  const speakingId = combinedPaper?.id;
  view.combined = {
    id: combinedSaved?.id || betaRevisionId(), timestamp: combinedSaved?.timestamp || Date.now(),
    lastExitAt: combinedSaved?.lastExitAt || null, stage: combinedSaved?.stage || 'setup',
    listeningId, speakingId, listeningChoices: combinedSaved?.listeningChoices || [],
    listeningReview: combinedSaved?.listeningReview || null, unlimited: Boolean(combinedSaved?.unlimited),
    recordings: Array.isArray(combinedSaved?.recordings) ? combinedSaved.recordings.slice() : [],
    interruptions: combinedSaved?.interruptions || []
  };
  view.interruptions = view.combined.interruptions;
  view.tasks = speakingId ? speakingPaperTasks(groups, speakingId) : [];
  const legacyGroup = groups.find(group => group.id === combinedSaved?.speakingId);
  const legacyTasks = legacyGroup ? speakingTasks(legacyGroup) : [];
  const savedIndex = combinedSaved?.speakingIndex || 0;
  const legacyIndex = legacyTasks.length ? view.tasks.findIndex(task => task.id === legacyTasks[savedIndex]?.id) : -1;
  view.index = Math.min(legacyIndex < 0 ? savedIndex : legacyIndex, Math.max(0, view.tasks.length - 1));
  view.task = view.tasks[view.index];
}

function speakingCombinedPicker(view, listeningEntries, speakingEntries) {
  const editable = view.combined.stage === 'setup';
  const papers = speakingPaperGroups(speakingEntries).filter(paper => speakingPaperTasks(speakingEntries, paper.id).length);
  const optionMarkup = (entries, selectedId) => entries.map(item => '<option value="' + esc(item.id) + '"' +
    (item.id === selectedId ? ' selected' : '') + '>' + esc(item.title || item.id) + '</option>').join('');
  return '<details class="beta-bank-picker qg-speaking-combined-picker" data-combined-picker' + (editable ? ' open' : '') + '><summary>选择整套练习题目</summary>' +
    '<div class="qg-combined-picker-grid"><label>听力题库<select data-action="speaking-combined-listening"' + (editable ? '' : ' disabled') + '>' +
    optionMarkup(listeningEntries, view.combined.listeningId) + '</select></label>' +
    '<label>口语整套试卷<select data-action="speaking-combined-speaking"' + (editable && papers.length ? '' : ' disabled') + '>' + optionMarkup(papers, view.combined.speakingId) +
    '</select></label></div></details>';
}

function renderCombinedSpeakingSetup(view, panel, saved) {
  const listeningEntries = combinedListeningEntries();
  const speakingEntries = questionBankEntries('speaking');
  const savedLabel = saved?.stage && saved.stage !== 'setup'
    ? '<p class="qg-combined-resume" role="status">上次练习停在' + (saved.stage === 'speaking' ? '口语' : '听力') +
      '阶段 · 已录音 ' + (saved.recordings?.length || 0) + ' 题' + (saved.lastExitAt ? ' · ' + esc(new Date(saved.lastExitAt).toLocaleString()) + ' 退出' : '') + '</p>' : '';
  panel.innerHTML = '<article class="qg-speaking-combined-card"><h3>听力＋口语整套练习</h3>' +
    '<p>先完成听力，再按题序完成口语。不限时模式会保存每一步，随时退出后可继续。</p>' +
    speakingCombinedPicker(view, listeningEntries, speakingEntries) + savedLabel + (saved?.stage === 'review' ? speakingReportLink(saved.id) : '') +
    '<div class="qg-record-row qg-combined-options"><label><input type="checkbox" data-action="speaking-combined-unlimited" data-speaking-unlimited' +
    (view.combined.unlimited ? ' checked' : '') + '> 不限时（可暂停、退出后继续）</label>' +
    '<button type="button" class="send-btn" data-action="speaking-combined-start"' + (view.tasks.length ? '' : ' disabled') + '>' + (saved?.stage && saved.stage !== 'setup' ? '继续上次练习' : '开始整套练习') + '</button>' +
    (saved?.stage && saved.stage !== 'setup' ? '<button type="button" class="dict-btn" data-action="speaking-combined-new">重新开始</button>' : '') + '</div></article>' +
    '<details class="beta-revision-list"><summary>整套练习记录</summary><p>退出时会自动保存听力答案、口语录音和中断统计。</p></details>';
}

function combinedListeningChoices(view) {
  const session = view.combined?.listeningSession;
  return session?.root ? session.exercise.questions.map((_, index) => session.root.querySelector('input[name="listen-' + index + '"]:checked')?.value ?? null) : (view.combined?.listeningChoices || []);
}

function renderCombinedListening(view) {
  const panel = view.root.querySelector('[data-speaking-panel]');
  const exercise = combinedListeningEntries().find(item => item.id === view.combined.listeningId);
  if (!exercise) { panel.innerHTML = '<p class="qg-error">当前没有可用听力题库。</p>'; return; }
  view.combined.stage = 'listening';
  panel.innerHTML = '<div class="qg-combined-stage-head"><div><h3>第一部分 · 听力</h3><p>提交听力后自动进入口语；答案会实时保存。</p></div><button type="button" class="dict-btn" data-action="speaking-combined-exit">退出并保存</button></div><div data-combined-listening-root></div>';
  const root = panel.querySelector('[data-combined-listening-root]');
  renderListeningExercise(root, exercise);
  const session = typeof listeningSession !== 'undefined' ? listeningSession : null;
  if (!session) return;
  view.combined.listeningSession = session;
  session.onSubmit = () => {
    view.combined.listeningReview = session.review;
    view.combined.listeningChoices = combinedListeningChoices(view);
    view.combined.listeningSession = null;
    saveSpeakingCombinedSession(view);
    stopListeningPlayer();
    renderCombinedSpeaking(view);
  };
  const choices = view.combined.listeningChoices || [];
  choices.forEach((choice, index) => {
    if (choice == null) return;
    const input = root.querySelector('input[name="listen-' + index + '"][value="' + choice + '"]');
    if (input) input.checked = true;
  });
}

function renderCombinedSpeaking(view) {
  const panel = view.root.querySelector('[data-speaking-panel]');
  view.combined.stage = 'speaking';
  const task = view.tasks[view.index];
  view.task = task;
  view.onAnswerStored = answer => {
    const existing = view.answers.findIndex(item => item.task.id === answer.task.id);
    if (existing >= 0) {
      const previousId = view.answers[existing].row.id;
      view.combined.recordings = (view.combined.recordings || []).filter(id => id !== previousId);
      view.answers.splice(existing, 1, answer);
    } else view.answers.push(answer);
    saveSpeakingCombinedSession(view);
  };
  panel.innerHTML = '<div class="qg-combined-stage-head"><div><h3>第二部分 · 口语</h3><p>第 ' + (view.index + 1) + ' / ' + view.tasks.length + ' 题</p></div><button type="button" class="dict-btn" data-action="speaking-combined-exit">退出并保存</button></div>' +
    speakingCombinedPicker(view, combinedListeningEntries(), questionBankEntries('speaking')) +
    '<div class="qg-record-row qg-combined-options"><label><input type="checkbox" data-action="speaking-combined-unlimited" data-speaking-unlimited' + (view.combined.unlimited ? ' checked' : '') + '> 不限时</label>' +
    '<button type="button" class="dict-btn" data-action="speaking-exam-pause">暂停</button>' +
    '<button type="button" class="dict-btn" data-action="speaking-combined-back"' + (view.index < 1 ? ' disabled' : '') + '>上一题</button>' +
    '<button type="button" class="dict-btn" data-action="speaking-combined-next">' + (view.index + 1 < view.tasks.length ? '下一题' : '完成口语') + '</button></div>' +
    speakingScorerMarkup(view) + speakingPromptMarkup(task, false) +
    '<div class="qg-record-row"><button type="button" class="dict-btn" data-action="speaking-record-answer"' + (task.needsAudio && !task.audio.length ? ' disabled' : '') + '>开始录音</button>' +
    '<button type="button" class="send-btn" data-action="speaking-grade-answer" disabled>评分</button></div>' + speakingCaptureMarkup(task) +
    '<label class="qg-speaking-upload">使用已有录音 <input type="file" aria-label="使用已有录音" accept="audio/*,.webm,.m4a" data-action="speaking-upload"></label>' +
    '<details class="beta-revision-list" data-speaking-versions></details><p role="status" data-speaking-status></p>' + speakingPlayerMarkup(view) + '<div id="qgFeedback" class="qg-feedback"></div>';
  renderSpeakingVersions(view);
  const latest = speakingVersions(task).find(row => row.audio || row.grade);
  if (latest) void restoreSpeakingAnswer(view, latest);
  saveSpeakingCombinedSession(view);
}

function finishCombinedPractice(view) {
  speakingInterruptionEnd(view);
  view.combined.stage = 'review';
  view.combined.lastExitAt = Date.now();
  saveSpeakingCombinedSession(view, true);
  const panel = view.root.querySelector('[data-speaking-panel]');
  panel.innerHTML = '<article class="qg-speaking-combined-card"><h3>整套练习完成</h3><p>听力已提交，口语已保存 ' + view.answers.length + '/' + view.tasks.length + ' 题。</p>' +
    '<p class="qg-combined-meta">中断 ' + speakingInterruptionSummary(view) + '</p>' + speakingReportLink(view.combined.id) +
    '<button type="button" class="send-btn" data-action="speaking-mode" data-arg1="combined">返回整套练习</button></article>';
}

async function restoreCombinedAnswers(view) {
  const ids = view.combined.recordings || [];
  if (!ids.length) return;
  const rows = new Map(betaSpeakingRows().map(row => [row.id, row]));
  const restored = await Promise.all(ids.map(async id => {
    const row = rows.get(id);
    const task = view.tasks.find(item => item.id === row?.exerciseId);
    if (!row || !task) return null;
    const blob = await loadSpeakingRecording(view, row);
    return { row, task, blob };
  }));
  if (!speakingViewActive(view)) return;
  view.answers = restored.filter(Boolean);
}

async function startCombinedPractice(view, fresh = false) {
  if (!view?.combined || view.busy || !view.tasks.length) return;
  if (fresh) {
    view.answers = [];
    view.index = 0;
    view.combined.id = betaRevisionId();
    view.combined.timestamp = Date.now();
    view.combined.stage = 'setup';
    view.combined.listeningChoices = [];
    view.combined.listeningReview = null;
    view.combined.recordings = [];
    view.combined.interruptions = view.interruptions = [];
    view.interruptionStartedAt = null;
    view.combined.lastExitAt = null;
    setSetting(SPEAKING_COMBINED_KEY, null);
  }
  view.combined.unlimited = Boolean(view.root.querySelector('[data-speaking-unlimited]')?.checked ?? view.combined.unlimited);
  view.busy = true;
  view.controller = new AbortController();
  try {
    if (view.combined.stage === 'speaking' || view.combined.stage === 'review') await restoreCombinedAnswers(view);
    if (!speakingViewActive(view)) return;
    if (view.combined.stage === 'speaking') renderCombinedSpeaking(view);
    else if (view.combined.stage === 'review') finishCombinedPractice(view);
    else renderCombinedListening(view);
    saveSpeakingCombinedSession(view);
  } finally { view.busy = false; }
}
