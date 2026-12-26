/* ============================================================
   AI 英语对话教练 — 首页与六大模块切换、作答草稿
   由 js/app.js 拆分而来（原 5622-5800 行）。
   注意：这些脚本按 index.html 中的顺序加载，顺序不可调整
   （存在顶层 IIFE / 事件绑定 / const 声明的执行顺序依赖）。
============================================================ */
// ---- 状态 ----
let currentMode = 'chat'; // chat | reading | practice | writing | game | smart-learning
let trSource = 'bank';    // bank | ai
let chSource = 'bank';    // bank | ai
let currentTranslation = null;
let trOnlyNew = false;
let trFeedbackItems = [];
let trFeedbackPage = 0;
let trSubmissionSeq = 0;
let trHistoryExpanded = false;
// 学习中心（practice）当前子页：review | overview | cost
let currentPracticeTab = 'review';

// ---- 首页 / 模式切换 ----
// A mode switch must work even when the browser cannot cache its last tab.
function rememberStudyView(key, value) {
  try { localStorage.setItem(key, value); } catch (_) {}
}

function showHome() {
  if (currentMode === 'smart-learning' && typeof smartLearningLeaveView === 'function') smartLearningLeaveView();
  if (typeof stopChatVoiceInput === 'function') stopChatVoiceInput();
  if (typeof stopChatSpeech === 'function') stopChatSpeech();
  if (typeof stopListeningPlayer === 'function') stopListeningPlayer();
  if (typeof stopSpeakingPractice === 'function') stopSpeakingPractice();
  if (typeof AudioManager !== 'undefined') AudioManager.stopSpeech();
  rememberStudyView('ai_en_mode', 'home');
  if (document.body) document.body.classList.add('home-open');
  document.getElementById('homePage').style.display = 'flex';
  document.getElementById('sidePanel').style.display = '';
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('mainArea').querySelectorAll('.module-area, .chat-area').forEach(el => el.style.display = 'none');
  document.getElementById('newConvBtn').style.display = '';
  document.getElementById('difficultyCtl').style.display = '';
  document.getElementById('homeUser').textContent = currentUser() || '';
  if (typeof renderBetaToday === 'function' && betaPracticeEnabled()) renderBetaToday();
}

let currentGameTab = 'charade';
let gameTabsObserver = null;

function ensureGameTabSelect() {
  if (typeof document?.querySelector !== 'function') return null;
  const tabs = document.querySelector('.game-tabs');
  if (!tabs) return null;
  const select = tabs.querySelector('#gameTabSelect');
  if (!select) return null;
  const buttons = [...tabs.querySelectorAll('.game-tab')].filter(button =>
    !button.hidden && button.style.display !== 'none' && button.dataset.game);
  const current = select.value;
  select.replaceChildren(...buttons.map(button => {
    const option = document.createElement('option');
    option.value = button.dataset.game;
    option.textContent = button.textContent.trim();
    option.selected = button.dataset.game === currentGameTab;
    return option;
  }));
  if (buttons.some(button => button.dataset.game === currentGameTab)) select.value = currentGameTab;
  return select;
}

function updateGameTabOverflow() {
  if (typeof document?.querySelector !== 'function') return;
  const tabs = document.querySelector('.game-tabs');
  const select = ensureGameTabSelect();
  if (!tabs || !select) return;
  // Measure the full button row before hiding it, so the fallback never
  // oscillates by measuring its own select element.
  tabs.classList.remove('game-tabs-overflow');
  const overflow = tabs.scrollWidth > tabs.clientWidth + 1;
  tabs.classList.toggle('game-tabs-overflow', overflow);
  select.parentElement.hidden = !overflow;
  if (overflow && [...select.options].some(option => option.value === currentGameTab)) {
    select.value = currentGameTab;
  }
}

function observeGameTabs() {
  if (typeof document?.querySelector !== 'function') return;
  const tabs = document.querySelector('.game-tabs');
  if (!tabs || tabs.__gameTabsObserverAttached) return;
  if (typeof window !== 'undefined') window.addEventListener('resize', updateGameTabOverflow, { passive: true });
  if (typeof ResizeObserver === 'function') {
    gameTabsObserver = new ResizeObserver(updateGameTabOverflow);
    gameTabsObserver.observe(tabs);
  }
  if (typeof MutationObserver === 'function') {
    new MutationObserver(updateGameTabOverflow).observe(tabs, { childList: true });
  }
  tabs.__gameTabsObserverAttached = true;
  updateGameTabOverflow();
}

function isBetaSummaryEnabled() {
  try {
    const url = new URL(location.href);
    return ['beta', 'dev'].includes((url.searchParams.get('version') || '').replace(/\/$/, '')) ||
      /^\/english-(beta|dev)\//.test(url.pathname);
  } catch (_) { return false; }
}
// 在 Game 中心内切换子游戏（Charade / Cloze / Wordle）
function switchGameTab(game) {
  observeGameTabs();
  const gameTabs = ['charade', 'cloze', 'wordle', 'reading', 'cloze-practice', 'grammar-practice', 'six-four', 'listening', 'speaking', 'translation', 'super-reading', 'lie-detector', 'emergency-command', 'teach-human'];
  if (isBetaSummaryEnabled()) gameTabs.push('summary');
  if (typeof betaPracticeEnabled === 'function' && betaPracticeEnabled()) gameTabs.push('paper');
  if (!gameTabs.includes(game)) game = 'charade';
  if (currentMode === 'game' && currentGameTab === 'translation' && game !== 'translation') saveAnswerDraft('translation');
  if (game !== currentGameTab && currentMode === 'game') resetAnalysisForMode('game');
  if (game !== 'listening' && typeof stopListeningPlayer === 'function') stopListeningPlayer();
  if (game !== 'speaking' && typeof stopSpeakingPractice === 'function') stopSpeakingPractice();
  currentGameTab = game;
  rememberStudyView('ai_en_game_tab', game);
  const tabs = document.querySelectorAll('.game-tab');
  tabs.forEach(t => t.classList.toggle('active', t.dataset.game === game));
  const tabSelect = document.getElementById('gameTabSelect');
  if (tabSelect) tabSelect.value = game;
  const panelId = game === 'super-reading' ? 'gameReadingArea'
    : game === 'paper' ? 'betaPaperArea'
    : game === 'translation' ? 'translateArea'
    : ['reading', 'cloze-practice', 'grammar-practice', 'six-four', 'listening', 'speaking'].includes(game) ? 'questionGameArea'
    : game === 'summary' ? 'gameSummaryArea' : game === 'world' ? 'worldGameArea' : game + 'Area';
  document.querySelectorAll('.game-module').forEach(el => { el.style.display = 'none'; });
  const activePanel = document.getElementById(panelId);
  if (activePanel) activePanel.style.display = 'flex';
  if (game === 'charade' && !chState) charadeNext();
  if (game === 'cloze') {
    const selected = getSetting('questionGameElevenTenSelection', '');
    if (!clState || (selected && clState.id !== selected)) clozeNext();
    if (typeof renderElevenTenBankControls === 'function') renderElevenTenBankControls();
  }
  if (game === 'wordle' && !wlState) wlGenerate();
  if (['reading', 'cloze-practice', 'grammar-practice'].includes(game) && typeof startFocusedReadingGame === 'function') startFocusedReadingGame(game);
  if (['six-four', 'listening', 'speaking'].includes(game) && typeof renderQuestionGame === 'function') renderQuestionGame(game);
  if (game === 'super-reading' && typeof readingPracticeNew === 'function' && !gameReadingCurrent) {
    if (typeof readingPracticeRestoreSettings === 'function') readingPracticeRestoreSettings();
    if (typeof betaPracticeEnabled === 'function' && betaPracticeEnabled()) {
      betaReadingPreparedSelect();
      if (!betaReadingArticle && document.getElementById('grSource')?.value === 'current') readingPracticeNew();
    } else readingPracticeNew();
  }
  if (game === 'summary' && typeof summaryPracticeInit === 'function') summaryPracticeInit();
  if (game === 'translation') {
    if (typeof initTranslationPractice === 'function') initTranslationPractice();
    if (typeof renderTranslateHistory === 'function') renderTranslateHistory();
    if (typeof restoreAnswerDraft === 'function') restoreAnswerDraft('translation');
    if (typeof renderTranslationFeedbackPager === 'function') renderTranslationFeedbackPager(false);
  }
  if (game === 'paper') renderBetaPaper();
  updateGameTabOverflow();
  if (typeof restoreGamePracticeFeedback === 'function') restoreGamePracticeFeedback(game);
  if (game === 'charade' && chState?.guessResult) {
    showCharadeDetailedFeedback(chState.guessResult.obj, chState.guessResult.correct, false);
  }
}

/* 在「学习中心」内切换子页。
   review = 复习与 Anki；overview = 学习者模型仪表盘；cost = 成本与隐私。
   各子页数据都是懒加载：切到才渲染，避免进模块就打三份请求。 */
const PRACTICE_TABS = ['review', 'overview', 'cost'];
function switchPracticeTab(tab, force) {
  if (!PRACTICE_TABS.includes(tab)) tab = 'review';
  if (currentPracticeTab === tab && !force) return;
  currentPracticeTab = tab;
  rememberStudyView('ai_en_practice_tab', tab);
  document.querySelectorAll('.pm-tab').forEach(t => {
    const on = t.dataset.ptab === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const paneIds = { overview: 'pmPaneOverview', review: 'pmPaneReview', cost: 'pmPaneCost' };
  for (const [k, id] of Object.entries(paneIds)) {
    const el = document.getElementById(id);
    if (el) el.style.display = k === tab ? '' : 'none';
  }
  renderPracticeTab(tab);
}

/* 渲染指定子页（也用于「刷新」按钮） */
function renderPracticeTab(tab) {
  if (tab === 'overview') {
    if (typeof renderProgressDashboard === 'function') renderProgressDashboard();
  } else if (tab === 'review') {
    if (typeof renderPracticeStats === 'function') renderPracticeStats();
    if (typeof renderAnkiTaskCenter === 'function') renderAnkiTaskCenter();
  } else if (tab === 'cost') {
    if (typeof renderCostCenter === 'function') renderCostCenter();
  }
}

function refreshPracticeTab() {
  renderPracticeTab(currentPracticeTab);
  toastMsg('🔄 已刷新');
}

function isTranslationPracticeActive() {
  return currentMode === 'game' && currentGameTab === 'translation';
}

function switchMode(mode, force) {
  // Keep old saved links and internal callers working while translation now
  // lives inside the unified practice center.
  if (mode === 'translation') {
    currentGameTab = 'translation';
    if (currentMode === 'game' && document.getElementById('gameArea')?.style.display !== 'none') {
      switchGameTab('translation');
    } else {
      switchMode('game', true);
    }
    return;
  }
  const home = document.getElementById('homePage');
  const onHome = home && home.style.display !== 'none';
  if (currentMode === mode && !force && !onHome) return;
  if (mode !== 'chat' && typeof stopChatVoiceInput === 'function') stopChatVoiceInput();
  if (mode !== 'chat' && typeof stopChatSpeech === 'function') stopChatSpeech();
  if (mode !== 'game' && typeof stopListeningPlayer === 'function') stopListeningPlayer();
  if (mode !== 'game' && typeof stopSpeakingPractice === 'function') stopSpeakingPractice();
  // 自动保存当前模式的作答草稿（不弹窗）
  if (currentMode === 'writing') saveAnswerDraft('writing');
  else if (isTranslationPracticeActive()) saveAnswerDraft('translation');
  else if (currentMode === 'charade' || (currentMode === 'game' && currentGameTab === 'charade')) saveAnswerDraft('charade');
  if (currentMode === 'smart-learning' && mode !== currentMode && typeof smartLearningLeaveView === 'function') smartLearningLeaveView();
  currentMode = mode;
  if (document.body) document.body.classList.remove('home-open');
  rememberStudyView('ai_en_mode', mode);
  // 切换模块时停止正在播放的朗读（TTS），并恢复被压低的背景音乐
  if (typeof AudioManager !== 'undefined') AudioManager.stopSpeech();
  if (mode === 'game') rememberStudyView('ai_en_game_tab', currentGameTab || 'charade');
  document.getElementById('homePage').style.display = 'none';
  document.getElementById('sidePanel').style.display = '';
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  if (typeof closeDrawers === 'function') closeDrawers();
  if (typeof closeMobileMore === 'function') closeMobileMore();
  document.getElementById('mainArea').querySelectorAll('.module-area, .chat-area').forEach(el => el.style.display = 'none');
  const areaId = mode === 'game' ? 'gameArea' : mode === 'smart-learning' ? 'smartLearningArea' : mode + 'Area';
  const area = document.getElementById(areaId);
  if (area) { area.style.display = 'flex'; }

  // 控制仅 Chat 模式显示的元素
  document.getElementById('newConvBtn').style.display = mode === 'chat' ? '' : 'none';
  document.getElementById('difficultyCtl').style.display = mode === 'chat' ? '' : 'none';

  // 模块初始化
  // A Game subpage may restore its own feedback during initialization.
  if (mode === 'game') resetAnalysisForMode(mode);
  // practice 现在是「学习中心」：进入时只渲染当前子页（懒加载）
  if (mode === 'practice') { switchPracticeTab(currentPracticeTab || 'review', true); }
  if (mode === 'writing') { renderTopicSuggest(); }
  if (mode === 'translation') { initTranslationPractice(); renderTranslateHistory(); }
  if (mode === 'game') { switchGameTab(currentGameTab || 'charade'); }
  if (mode === 'reading') { ensureReadingLoaded(); }
  if (mode === 'smart-learning' && typeof renderSmartLearningBoard === 'function') renderSmartLearningBoard();

  // 恢复该模式的作答草稿（含已评分的标注状态）
  if (mode === 'writing') {
    restoreAnswerDraft('writing');
    if (typeof restoreWritingBankSelection === 'function') restoreWritingBankSelection();
    if (typeof renderBetaWritingVersions === 'function') renderBetaWritingVersions();
  }
  else if (mode === 'charade' || (mode === 'game' && currentGameTab === 'charade')) restoreAnswerDraft('charade');

  // 右侧反馈面板按模式重置，避免残留上一个模式的内容
  if (mode !== 'game') resetAnalysisForMode(mode);
  if (mode === 'writing' && typeof renderWritingGradeAttempt === 'function') renderWritingGradeAttempt();
  if (mode === 'translation' && typeof renderTranslationFeedbackPager === 'function') renderTranslationFeedbackPager(false);
}

function hasUnsavedDraft() {
  try {
    if (currentMode === 'writing') {
      const v = document.getElementById('wText').value || '';
      const overlay = document.getElementById('wAnnOverlay');
      const graded = overlay && overlay.classList.contains('visible');
      return v.trim().length > 0 && !graded;
    }
    if (isTranslationPracticeActive()) {
      const v = document.getElementById('trInput').value || '';
      const overlay = document.getElementById('trAnnOverlay');
      const graded = overlay && overlay.classList.contains('visible');
      return v.trim().length > 0 && !graded;
    }
    if (currentMode === 'charade' || (currentMode === 'game' && currentGameTab === 'charade')) {
      const v = document.getElementById('chDesc').value || '';
      return v.trim().length > 0;
    }
  } catch (e) {}
  return false;
}

/* ---------- 作答草稿自动保存 / 恢复 ---------- */
const DRAFT_KEYS = { writing: 'ai_en_draft_writing', translation: 'ai_en_draft_translation', charade: 'ai_en_draft_charade' };

function saveAnswerDraft(mode) {
  const key = DRAFT_KEYS[mode];
  if (!key) return;
  let data = null;
  if (mode === 'writing') {
    const text = document.getElementById('wText')?.value || '';
    const overlay = document.getElementById('wAnnOverlay');
    const segments = (overlay && overlay.classList.contains('visible') && overlay.dataset.segments) ? overlay.dataset.segments : null;
    if (text.trim() && !writingAnswerTopic) writingAnswerTopic = selectedWritingTopic();
    if (writingAnswerTopic) {
      const { topic, examType } = writingAnswerTopic;
      const bankId = typeof findImportedWritingPrompt === 'function' ? findImportedWritingPrompt(topic)?.id : undefined;
      data = { text, topic, segments, bankId, examType };
    }
  } else if (mode === 'translation') {
    const text = document.getElementById('trInput')?.value || '';
    const overlay = document.getElementById('trAnnOverlay');
    const segments = (overlay && overlay.classList.contains('visible') && overlay.dataset.segments) ? overlay.dataset.segments : null;
    if (currentTranslation) data = { text, segments, question: currentTranslation };
  } else if (mode === 'charade') {
    const text = document.getElementById('chDesc')?.value || '';
    if (text && text.trim()) data = { text };
  }
  try {
    if (data) localStorage.setItem(key, JSON.stringify(data));
    else localStorage.removeItem(key);
  } catch (e) {}
}

function restoreAnswerDraft(mode) {
  let raw = null;
  try { raw = localStorage.getItem(DRAFT_KEYS[mode]); } catch (e) {}
  if (!raw) return;
  let d = null;
  try { d = JSON.parse(raw); } catch (e) { return; }
  if (mode === 'writing') {
    if (writingAnswerTopic) return;
    const ta = document.getElementById('wText');
    const tp = document.getElementById('wTopicInput');
    const exam = document.getElementById('wExamType');
    const topic = typeof restoreImportedWritingPrompt === 'function'
      ? restoreImportedWritingPrompt(d.topic, d.bankId) : d.topic;
    if (d.examType && exam) exam.value = d.examType;
    if (tp) tp.value = topic || '';
    writingAnswerTopic = selectedWritingTopic();
    if (ta) {
      ta.value = d.text || '';
      ta.dispatchEvent?.(new Event('writing-restored'));
      updateAnswerPadding(ta);
      updateWordCount();
    }
    updateTopicDisplay(topic || '');
    if (d.segments) { try { renderSegments(JSON.parse(d.segments), 'w'); } catch (e) {} }
  } else if (mode === 'translation') {
    if (!d.question || d.question.zh !== currentTranslation?.zh ||
        d.question._catKey !== currentTranslation._catKey || d.question._catIdx !== currentTranslation._catIdx) return;
    const ta = document.getElementById('trInput');
    if (ta) {
      if (d.text) ta.value = d.text;
      updateAnswerPadding(ta);
    }
    if (d.segments) { try { renderSegments(JSON.parse(d.segments), 'tr'); } catch (e) {} }
  } else if (mode === 'charade') {
    const ta = document.getElementById('chDesc');
    if (ta && d.text) ta.value = d.text;
  }
}

function clearAnswerDraft(mode) {
  try { localStorage.removeItem(DRAFT_KEYS[mode]); } catch (e) {}
}

/* ---------- 右侧反馈面板：按模式重置（避免残留上一模式内容） ---------- */
function resetAnalysisForMode(mode) {
  const content = document.getElementById('analysisContent');
  const section = document.getElementById('analysisSection');
  if (!content) return;
  const h3 = section ? section.querySelector('h3') : null;
  if (h3) h3.remove();
  const placeholders = {
    chat: '开始对话后，这里会显示你的回答评分与改进建议',
    writing: '提交作文后，这里会显示评分反馈与作答内联标注',
    translation: '提交翻译后，这里会显示评分反馈与作答内联标注',
    game: '游戏过程中，这里会显示评分反馈',
    reading: '阅读模式下，可使用「🔤 词典翻译」划词查询',
    practice: '学习中心的内容都在主区域，这里不展示'
  };
  content.innerHTML = '<div class="empty" style="padding:24px 0">' + esc(placeholders[mode] || '') + '</div>';
  content.style.fontSize = '';
  content.style.lineHeight = '';
  switchRightTab('feedback');
}


