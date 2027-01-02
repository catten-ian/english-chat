/* ============================================================
   AI 英语对话教练 — DOMContentLoaded 初始化、登录引导、定时备份
   由 js/app.js 拆分而来（原 8024-8251 行）。
   注意：这些脚本按 index.html 中的顺序加载，顺序不可调整
   （存在顶层 IIFE / 事件绑定 / const 声明的执行顺序依赖）。
   ============================================================ */

/* ============================================================
   全局事件委托（data-action）
   ------------------------------------------------------------
   启用严格 CSP（script-src 'self'）后，HTML 里的 inline onclick
   会被浏览器直接拒绝。本应用在 JS 里动态生成大量带操作按钮的
   HTML，无法逐个 addEventListener，因此统一采用「data-action +
   全局委托」：
     <button data-action="send-message">…
   document 上的 click/change/input 委托捕获后查表分发。
   静态 HTML（index.html）中的按钮同样改用 data-action，与动态
   内容共用一套机制。
   - 参数：data-arg1 / data-arg2 / data-arg3 … + data-argc 声明个数
   - 委托只处理「最内层」带 data-action 的祖先，处理完即返回，
     等价于原内层 onclick 里 event.stopPropagation() 挡住外层 onclick
   ============================================================ */
const ACTION_HANDLERS = {};
function registerAction(name, fn) {
  if (ACTION_HANDLERS[name]) throw new Error('duplicate action: ' + name);
  ACTION_HANDLERS[name] = fn;
}

function initActionDelegation() {
  function resolve(e) {
    const t = e.target;
    if (!t || !t.closest) return null;
    const el = t.closest('[data-action]');
    if (!el) return null;
    const fn = ACTION_HANDLERS[el.getAttribute('data-action')];
    if (!fn) return null;
    return { el, fn };
  }
  function collectArgs(el) {
    const argc = parseInt(el.getAttribute('data-argc') || '0', 10);
    const args = [];
    for (let i = 1; i <= argc; i++) args.push(el.getAttribute('data-arg' + i));
    return args;
  }
  document.addEventListener('click', function (e) {
    const hit = resolve(e);
    if (!hit) return;
    const args = collectArgs(hit.el);
    // this = 触发元素（与 handler 内部 this.closest(...) 的旧用法兼容）
    hit.fn.apply(hit.el, [e].concat(args));
  });
  document.addEventListener('change', function (e) {
    const hit = resolve(e);
    if (!hit) return;
    hit.fn.call(hit.el, e);
  });
  document.addEventListener('input', function (e) {
    const hit = resolve(e);
    if (!hit) return;
    hit.fn.call(hit.el, e);
  });
}

/* 通用「关闭最近弹层」动作（原 this.closest('.modal-overlay').remove() 的集中版） */
registerAction('close-overlay', function (e) {
  const ov = this.closest('.modal-overlay');
  if (ov) ov.remove();
});
/* 通用「关闭最近系统错误提示」 */
registerAction('dismiss-error', function (e) {
  const el = this.closest('.system-error');
  if (el) el.remove();
});
/* 系统错误条「重试」：data-arg1 为旧 opts.retry 函数名（字符串） */
registerAction('retry-error', function () {
  const name = this.getAttribute('data-arg1');
  const el = this.closest('.system-error');
  if (el) el.remove();
  if (name === 'resendFromLastUserMsg') resendFromLastUserMsg();
  else if (name === 'resendLastUserText') resendLastUserText();
});

/* ============================================================
   action 注册表：静态 index.html 按钮 + 动态生成 HTML 的按钮。
   参数通过 data-arg1..N + data-argc 传递；这里统一转换为旧函数签名。
   ============================================================ */
registerAction('go-home', function () { showHome(); });
registerAction('switch-mode', function () { switchMode(this.getAttribute('data-mode')); });
registerAction('toggle-anki', function () { toggleAnki(); });
registerAction('toggle-auto-read', function () { toggleAutoRead(); });
registerAction('toggle-music', function () { toggleMusic(); });
registerAction('prompt-new-conv', function () { promptNewConversation(); });
registerAction('open-settings', function () { openSettings(); });
registerAction('submit-feedback', function () { return submitFeedback(); });
registerAction('preview-tts', function () { return previewDefaultVoice(this); });
registerAction('edit-reading', function () { editReadingArticle(); });
registerAction('open-feedback', function () { openFeedbackForm(); });
registerAction('tr-question-mode-changed', function (e) { if (e.type === 'change') trSaveQuestionMode(this.value); });
registerAction('tr-score-filter-toggled', function (e) { if (e.type === 'click') trSaveQuestionFilters(); });
registerAction('tr-filter-changed', function (e) { if (e.type === 'change') trSaveQuestionFilters(); });
registerAction('export-debug', function () { exportDebug(); });
registerAction('logout-app', function () { logoutUser(); }); // 原首页 bug：调用了不存在的 logout()
registerAction('sidebar-new-conv', function () { sidebarNewConversation(); });
registerAction('toggle-sidebar', function () { toggleSidebar(); });
registerAction('close-drawers', function () { closeDrawers(); });
registerAction('send-message', function () { sendMessage(); });
registerAction('stop-sending', function () { stopSending(); });
registerAction('toggle-hl', function () { toggleHighlightMode(); });
registerAction('toggle-notes', function () { toggleNotesPanel(); });
registerAction('reading-tts', function () { readingTts(); });
registerAction('open-reading-picker', function () { openReadingPicker(); });
registerAction('open-recite', function () { openReciteInMain(); });
registerAction('open-reading-practice', function () { void openReadingPractice('typing', this); });
window.addEventListener?.('app-auth-changed', () => {
  if (typeof closeReadingPractice === 'function') closeReadingPractice();
});
registerAction('reset-reading-picker', function () { resetReadingPicker(); });
registerAction('start-reading-paste', function () { startReadingFromPaste(); });
registerAction('start-web-review', function () { startWebReview(undefined, this.dataset.reviewMode || 'full'); });
registerAction('browse-review-cards', function () { openReviewBrowser(); });
registerAction('open-review-options', function () { openReviewBrowser(true); });
registerAction('enable-native-scheduler', async function () {
  const status = document.getElementById('nativeSchedulerStatus');
  try {
    await enableNativeSchedulerMode();
    if (status) status.textContent = '已启用（本地 FSRS）';
    if (typeof renderAnkiSidebar === 'function') renderAnkiSidebar();
    if (typeof renderPracticeAnkiDeck === 'function') renderPracticeAnkiDeck();
    toastMsg('✅ 已切换到本地网页调度器');
  } catch (e) {
    if (status) status.textContent = '不可用';
    toastMsg('本地调度器不可用：' + (e.message || e));
  }
});
registerAction('disable-native-scheduler', function () {
  if (typeof disableNativeSchedulerMode === 'function') disableNativeSchedulerMode();
  else clearNativeSchedulerAdapter();
  const status = document.getElementById('nativeSchedulerStatus');
  if (status) status.textContent = '未启用';
  if (typeof renderAnkiSidebar === 'function') renderAnkiSidebar();
  if (typeof renderPracticeAnkiDeck === 'function') renderPracticeAnkiDeck();
  toastMsg('已恢复 AnkiConnect 模式');
});

registerAction('push-all-anki', function () { pushAllToAnki(); });
registerAction('start-writing', function () { startWriting(); });
registerAction('edit-writing-topic', function () { editWritingTopic(); });
registerAction('custom-writing-topic', function () { editCustomWritingTopic(); });
registerAction('toggle-writing-topic', function () { setWritingTopicOpen(!writingTopicOpen); });
registerAction('resize-writing-topic', function (e) {
  if (e.type !== 'input' && e.type !== 'change') return;
  document.getElementById('wWorkspace').style.setProperty('--writing-topic-width', this.value + '%');
});
registerAction('clear-writing', function () { clearWriting(); });
registerAction('clear-topic-image', function () { clearTopicImage(); });
registerAction('submit-writing', function () { submitWriting(); });
registerAction('translate-source', function () { translateSource(this.getAttribute('data-arg1')); });
registerAction('tr-category-changed', function (e) { if (e.type === 'change') trCategoryChanged(); });
registerAction('toggle-tr-only-new', function () {
  trOnlyNew = !!this.checked;
  setSetting('trOnlyNew', trOnlyNew);
  setSetting('trQuestionMode', trOnlyNew ? 'new' : 'all');
  currentTranslation = null;
  nextTranslate();
});
registerAction('export-tr-bank', function () { exportTrBank(); });
registerAction('next-translate', function () { nextTranslate(); });
registerAction('submit-translate', function () { submitTranslate(); });
registerAction('show-translate-answer', function () { showTranslateAnswer(); });
registerAction('toggle-tr-history', function () { toggleTranslateHistory(); });
registerAction('switch-game-tab', function () { switchGameTab(this.getAttribute('data-game')); });
registerAction('switch-game-select', function (event) {
  if (event.type === 'change') switchGameTab(this.value);
});
registerAction('reading-practice-new', function () { readingPracticeNew(); });
registerAction('reading-practice-submit', function () { readingPracticeSubmit(); });
registerAction('reading-practice-export', function () { readingPracticePrint(); });
registerAction('reading-practice-export-word', function () { readingPracticeExportWord(); });
registerAction('reading-practice-export-image', function () { readingPracticeExportImage(); });
registerAction('reading-add-word', function () { readingPracticeAddWord(this.getAttribute('data-arg1')); });
// 学习中心子页切换（15-modes.js）
registerAction('switch-practice-tab', function () { switchPracticeTab(this.getAttribute('data-ptab')); });
registerAction('practice-refresh', function () { refreshPracticeTab(); });
registerAction('charade-source', function () { charadeSource(this.getAttribute('data-arg1')); });
registerAction('charade-next', function () { charadeNext(); });
registerAction('charade-reveal', function () { charadeReveal(); });
registerAction('submit-charade', function () { submitCharade(); });
registerAction('charade-hint', function () { charadeShowHint(); });
registerAction('cloze-source', function () { clozeSource(this.getAttribute('data-arg1')); });
registerAction('cloze-next', function () {
  if (typeof nextElevenTenBankItem === 'function') nextElevenTenBankItem();
  else clozeNext();
});
registerAction('submit-cloze', function () { submitCloze(); });
registerAction('cloze-answers', function () { clozeShowAnswers(); });
registerAction('wordle-source', function () { wordleSource(this.getAttribute('data-arg1')); });
registerAction('wordle-new', function () { wordleNew(); });
registerAction('panel-mode', function () { setFeedbackPanelMode(this.getAttribute('data-arg1')); });
registerAction('switch-right-tab', function () { switchRightTab(this.getAttribute('data-tab')); });
registerAction('switch-feedback-tab', function () { switchFeedbackTab(this.getAttribute('data-ftab')); });
registerAction('query-dict', function () { queryDict(); });
registerAction('bank-render', function (event) { if (event.type === 'change') renderQuestionBankMode(); });
/* 题库搜索框：input + change 都会触发委托，每个字符都重建 ~400 条 HTML。
   这里做 150ms 防抖，并在题库面板不可见时直接跳过（作答后 trUpdateQuestionStat 也会调用）。 */
let _bankSearchTimer = null;
registerAction('bank-search', function (event) {
  if (event.isComposing) return;
  clearTimeout(_bankSearchTimer);
  _bankSearchTimer = setTimeout(function () {
    const pane = document.getElementById('tab-gaokao');
    if (pane && pane.style.display === 'none') return;
    const type = document.getElementById('bankModeSel')?.value || 'translate';
    if (type === 'translate') renderTrBankPanel();
    else if (type === 'gaokao') renderGaokaoList();
    else renderGenericQuestionBank(type);
  }, 150);
});
registerAction('toggle-mobile-panel', function () { toggleMobilePanel(); });
registerAction('add-from-tip', function () { addFromTip(); });
registerAction('note-from-tip', function () { readingTipAddNote(tipSelected); hideTip(); });
registerAction('translate-selection', function () { translateTipSelection(); });
registerAction('hide-tip', function () { hideTip(); });
registerAction('close-topic-modal', function () { closeTopicModal(); });
// 文件上传（change 委托）：原 inline onchange="fn(event)"
registerAction('topic-image', function (e) { handleTopicImageUpload(e); });
registerAction('import-tr-bank', function (e) { importTrBank(e); });

/* ---- 动态 HTML 中的按钮动作 ---- */
// 消息区（05-chat-view.js）
registerAction('speak-text', function () { speakText(this); });
registerAction('translate-ai-msg', function () { translateAiMessage(this.getAttribute('data-arg1'), this); });
registerAction('select-feedback', function () { selectFeedback(this.getAttribute('data-arg1')); });
registerAction('edit-message', function () { editMessage(this.getAttribute('data-arg1')); });
registerAction('delete-message', function () { deleteMessage(this.getAttribute('data-arg1')); });
registerAction('switch-variant', function () { switchVariant(this.getAttribute('data-arg1'), +this.getAttribute('data-arg2')); });
registerAction('retry-analysis', function () { retryAnalysis(this.getAttribute('data-arg1')); });
registerAction('remove-word', function () { removeWord(+this.getAttribute('data-arg1')); });
registerAction('delete-weak-point', function () { deleteWeakPoint(this.getAttribute('data-arg1')); });
// Anki（06-anki.js）
registerAction('anki-sync', async function () {
  await syncAnkiReviewData();
  renderAnkiSidebar();
  if (document.getElementById('pmAnkiDeck')) renderPracticeStats();
});
registerAction('web-review-show-answer', function () { webReviewShowAnswer(); });
registerAction('close-web-review', function () { closeWebReview(); });
registerAction('web-review-answer', function () { webReviewAnswer(+this.getAttribute('data-arg1')); });
registerAction('web-review-catchup', function () { webReviewCatchUp(); });
// Anki 任务中心（21-anki-tasks.js）
registerAction('anki-queue-run', function () { processAnkiQueue({ manual: true, includeFailed: true }); });
registerAction('anki-queue-retry-all', function () { retryAllFailedAnkiTasks(); });
registerAction('anki-queue-clear-done', function () { clearFinishedAnkiTasks(); });
registerAction('anki-task-retry', function () { retryAnkiTask(this.getAttribute('data-arg1')); });
registerAction('anki-task-delete', function () { deleteAnkiTask(this.getAttribute('data-arg1')); });
// 成本与隐私中心（23-cost.js）
registerAction('cost-range', function () { setCostRange(this.getAttribute('data-arg1')); });
registerAction('progress-trend-range', function () { setTranslationTrendRange(this.getAttribute('data-arg1')); });
registerAction('cost-set-price', function () { setCostPrice(this.getAttribute('data-arg1'), this.value); });
registerAction('cost-clear-usage', function () { clearUsageRecords(); });
// 服务与密钥（12-settings.js）
registerAction('keys-rotate', function () { rotateKey(this.getAttribute('data-arg1')); });
registerAction('keys-test', function () { testKeyConn(this.getAttribute('data-arg1')); });
registerAction('keys-edit-base', function () { toggleBaseEditor(); });
registerAction('keys-save-base', function () { saveMinimaxBase(); });
// 对话/版本树（07-chat-actions.js）
registerAction('save-edit', function () { saveEdit(this.getAttribute('data-arg1')); });
registerAction('cancel-edit', function () { cancelEdit(this.getAttribute('data-arg1')); });
registerAction('pick-topic', function () { pickTopic(this.getAttribute('data-arg1')); });
registerAction('resume-conv', function () { resumeConversation(this.getAttribute('data-arg1')); });
registerAction('delete-conv', function () { deleteConv(this.getAttribute('data-arg1')); });
// 划词/词典（08-selection.js / 10-dictionary.js）
registerAction('quick-add-anki', function () { quickAddToAnki(this.getAttribute('data-arg1'), this.getAttribute('data-arg2')); });
registerAction('quick-add-vocab', function () { quickAddVocab(this.getAttribute('data-arg1'), this.getAttribute('data-arg2')); });
registerAction('clear-dict-history', function () { clearDictHistory(); });
registerAction('restore-dict-history', function () { restoreDictHistory(+this.getAttribute('data-arg1')); });
// 高考题库（09-gaokao.js）
registerAction('open-gaokao-exam', function () { openGaokaoExam(this.getAttribute('data-arg1')); });
registerAction('back-gaokao-list', function () { backToGaokaoList(); });
registerAction('gaokao-push-all', function () { gaokaoPushAll(this.getAttribute('data-arg1')); });
registerAction('gaokao-mark-opened', function () { gaokaoMarkOpened(); });
registerAction('gaokao-push-one', function () { gaokaoPushOne(+this.getAttribute('data-arg1')); });
// 设置（12-settings.js）
registerAction('settings-select-char', function () { settingsSelectCharacter(this.getAttribute('data-arg1')); });
registerAction('delete-strategist-instruction', function () { deleteStrategistInstruction(+this.getAttribute('data-arg1')); });
registerAction('click-avatar-file', function () { const f = document.getElementById('avatarFile'); if (f) f.click(); });
registerAction('change-password', function () { changePassword(); });
registerAction('prompt-new-character', function () { promptNewCharacter(); });
registerAction('music-prev', function () { musicPrev(); });
registerAction('settings-music-toggle', function () { settingsMusicToggle(); });
registerAction('music-next', function () { musicNext(); });
registerAction('music-cycle-mode', function () { cycleMusicMode(); });
registerAction('music-set-filter', function (event) { if (event.type === 'change') musicSetFilter(this.value); });
registerAction('music-set-source', function (event) { if (event.type === 'change') musicSources.choose(this.value); });
registerAction('settings-music-sources', function () {
  hideMusicPopover();
  openSettings('music');
});
registerAction('music-favorite', function () { musicToggleTrackPreference('favorites'); });
registerAction('music-hide', function () { musicToggleTrackPreference('hidden'); });
registerAction('music-restore-hidden', function () { musicRestoreHidden(); });
registerAction('music-seek', function () { musicSeekTo(this.value); });
registerAction('send-strategist-instruction', function () { sendStrategistInstruction(); });
registerAction('check-anki-connect', function () { checkAnkiConnect(); });
registerAction('reconnect-anki-connect', function () { reconnectAnkiConnect(); });
registerAction('backup-now', function () { backupNow(); });
registerAction('logout-user', function () { logoutUser(); });
registerAction('save-settings', function () { saveSettings(); });
registerAction('save-new-character', function () { saveNewCharacter(); });
registerAction('choose-slash-command', function () { chooseSlashCommand(this.getAttribute('data-arg1'), this.getAttribute('data-target-input') || 'userInput'); });
registerAction('upload-avatar', function () { uploadAvatar(this); });
registerAction('settings-music-select', function (event) { if (event.type === 'change') settingsMusicSelect(this.value); });
registerAction('set-music-vol', function () { setMusicVol(this.value); });
registerAction('set-tts-duck-ratio', function () {
  const v = Math.max(0, Math.min(100, parseInt(this.value, 10) || 0));
  setSetting('ttsDuckRatio', v);
  const lab = document.getElementById('setTtsDuckRatioValue');
  if (lab) lab.textContent = v === 0 ? '暂停' : v + '%';
});
// 阅读（16-reading.js）
registerAction('start-reading-preset', function () { startReadingFromPreset(this.getAttribute('data-arg1')); });
registerAction('start-reading-history', function () { startReadingFromHistory(this.getAttribute('data-arg1')); });
registerAction('delete-reading-note', function () { deleteReadingNote(this.getAttribute('data-arg1')); });
// 练习/题库面板（17-practice.js）
registerAction('pick-writing-topic', function () { pickWritingTopic(this.getAttribute('data-arg1')); });
registerAction('ann-back-edit', function () { annBackToEdit(this.getAttribute('data-arg1')); });
registerAction('tr-select-question', function () { trSelectQuestion(this.getAttribute('data-arg1'), +this.getAttribute('data-arg2')); });
registerAction('clear-tr-history', function () { clearTranslateHistory(); });
registerAction('expand-tr-record', function () { expandTrRecord(+this.getAttribute('data-arg1')); });
// Translation feedback pager and retry controls are delegated from 17-practice.js.
registerAction('tr-feedback-prev', function () { navigateTranslationFeedback(-1); });
registerAction('tr-feedback-next', function () { navigateTranslationFeedback(1); });
registerAction('retry-tr-grade', function () { retryTranslationGrade(this.getAttribute('data-arg1')); });
// 游戏（18-games.js）
registerAction('charade-improve', function () { charadeImprove(); });
registerAction('charade-skip', function () { charadeSkip(); });
registerAction('cloze-pick', function () { clPickCandidate(this, this.getAttribute('data-arg1')); });
registerAction('wl-key', function () { wlKey(this.getAttribute('data-arg1')); });
registerAction('language-game-start', function () { languageGameStart(this.getAttribute('data-arg1')); });
registerAction('language-game-send', function () { languageGameSend(this.getAttribute('data-arg1')); });
registerAction('language-game-finish', function () { languageGameFinish(this.getAttribute('data-arg1')); });
registerAction('language-game-mode', function () { languageGameSetMode(this.getAttribute('data-arg1'), this.getAttribute('data-arg2')); });
registerAction('language-game-accuse', function () { languageGameAccuse(this.getAttribute('data-arg1')); });
registerAction('language-game-voice-listen', function () { languageGameVoiceListen(this.getAttribute('data-arg1')); });

/* ============================================================
   顶栏「更多」面板含普通命令与 CEFR 滑块，按 DOM 顺序访问。
   ============================================================ */
function closeMobileMore() {
  const menu = document.getElementById('mobileMoreMenu');
  if (!menu?.classList.contains('open')) return;
  const trigger = document.querySelector('[aria-controls="mobileMoreMenu"]');
  menu.classList.remove('open');
  trigger?.setAttribute('aria-expanded', 'false');
}
function toggleMobileMore() {
  const menu = document.getElementById('mobileMoreMenu');
  if (!menu) return;
  if (menu.classList.contains('open')) { closeMobileMore(); return; }
  const user = document.getElementById('mmmUser');
  if (user) user.textContent = currentUser() || '';
  menu.classList.add('open');
  document.querySelector('[aria-controls="mobileMoreMenu"]')?.setAttribute('aria-expanded', 'true');
}
function initMobileMore() {
  const menu = document.getElementById('mobileMoreMenu');
  const trigger = document.querySelector('[aria-controls="mobileMoreMenu"]');
  if (!menu || !trigger) return;
  menu.addEventListener('click', function (e) {
    if (!e.target.closest('.mmm-item')) return;
    trigger.focus({ preventScroll: true });
    closeMobileMore();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !menu.classList.contains('open')) return;
    if (e.target !== trigger && !menu.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    trigger.focus({ preventScroll: true });
    closeMobileMore();
  });
  document.addEventListener('focusin', function (e) {
    if (e.target !== trigger && !menu.contains(e.target)) closeMobileMore();
  });
  document.addEventListener('click', function (e) {
    if (menu.contains(e.target) || trigger.contains(e.target)) return;
    closeMobileMore();
  });
}
registerAction('toggle-mobile-more', function (e) { e.stopPropagation(); toggleMobileMore(); });

/* ============================================================
   模态框可访问性：焦点圈定（focus trap）+ Escape 关闭 + 关闭后焦点恢复
   - 动态弹窗都走 .modal-overlay（append 到 body），用 MutationObserver 自动增强
   - 静态 #topicModal 通过 display 切换显隐，监听其 style 变化
   - 可点击的 div/span（带 data-action 的非原生交互元素）补 tabindex/role，
     并支持 Enter / Space 触发（全局 keydown 委托，原生 button/a/input 不重复处理）
   ============================================================ */
const A11Y_FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
function a11yFocusables(container) {
  return [...container.querySelectorAll(A11Y_FOCUSABLE)].filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
}
function trapModal(container, onClose) {
  if (!container || container.__a11yTrap) return null;
  container.__a11yTrap = true;
  if (!container.getAttribute('role')) container.setAttribute('role', 'dialog');
  if (!container.hasAttribute('aria-modal')) container.setAttribute('aria-modal', 'true');
  if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
  const prevFocus = document.activeElement;
  let released = false;
  const close = onClose || function () { if (container.remove) container.remove(); };
  requestAnimationFrame(() => {
    if (released) return;
    const f = a11yFocusables(container);
    try { (f[0] || container).focus(); } catch (e) {}
  });
  function onKey(e) {
    if (released) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const f = a11yFocusables(container);
      if (!f.length) { e.preventDefault(); try { container.focus(); } catch (x) {} return; }
      const first = f[0], last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !container.contains(active))) { e.preventDefault(); try { last.focus(); } catch (x) {} }
      else if (!e.shiftKey && active === last) { e.preventDefault(); try { first.focus(); } catch (x) {} }
    }
  }
  container.addEventListener('keydown', onKey);
  const removalObs = new MutationObserver(() => { if (!document.contains(container)) release(); });
  removalObs.observe(document.body, { childList: true, subtree: true });
  function release() {
    if (released) return;
    released = true;
    container.removeEventListener('keydown', onKey);
    removalObs.disconnect();
    if (prevFocus && document.contains(prevFocus) && typeof prevFocus.focus === 'function') {
      try { prevFocus.focus(); } catch (e) {}
    }
  }
  return { release };
}
function initModalA11y() {
  const mo = new MutationObserver(muts => {
    muts.forEach(m => m.addedNodes.forEach(n => {
      if (n.nodeType !== 1) return;
      if (n.classList && n.classList.contains('modal-overlay')) trapModal(n);
      if (n.querySelectorAll) n.querySelectorAll('.modal-overlay').forEach(o => trapModal(o));
    }));
  });
  mo.observe(document.body, { childList: true, subtree: true });
  // 静态话题弹窗：display 切换显隐
  const topic = document.getElementById('topicModal');
  if (topic) {
    let ctrl = null;
    new MutationObserver(() => {
      const visible = getComputedStyle(topic).display !== 'none';
      if (visible && !ctrl) ctrl = trapModal(topic, () => { if (typeof closeTopicModal === 'function') closeTopicModal(); });
      else if (!visible && ctrl) { ctrl.release(); ctrl = null; }
    }).observe(topic, { attributes: true, attributeFilter: ['style', 'class'] });
  }
}
function initInteractiveA11y() {
  const NATIVE = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION']);
  function enhance(root) {
    if (!root || root.nodeType !== 1) return;
    const list = root.matches && root.matches('[data-action]') ? [root] : [];
    root.querySelectorAll && list.push(...root.querySelectorAll('[data-action]'));
    list.forEach(el => {
      if (NATIVE.has(el.tagName)) return;
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      if (!el.getAttribute('role')) el.setAttribute('role', 'button');
    });
  }
  const mo = new MutationObserver(muts => {
    muts.forEach(m => m.addedNodes.forEach(n => enhance(n)));
  });
  mo.observe(document.body, { childList: true, subtree: true });
  enhance(document.body);
  // Enter / Space 激活非原生 data-action 元素（原生 button/a/input 浏览器已自行派发 click）
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const t = e.target;
    if (!t || t.nodeType !== 1 || NATIVE.has(t.tagName)) return;
    const el = t.closest && t.closest('[data-action]');
    if (!el || NATIVE.has(el.tagName)) return;
    e.preventDefault();
    el.click();
  });
}

/* ============================================================
   同步状态指示器（顶栏 #syncIndicator）
   读取 storage.js 的 syncStatus：已同步 / 保存中 / 失败可点击重试 / 离线。
   轮询刷新 + online/offline 事件；失败或离线路径下点击会触发重传。
   ============================================================ */
function initSyncIndicator() {
  const el = document.getElementById('syncIndicator');
  if (!el) return;
  function fmt(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function render() {
    if (typeof isAuthed === 'function' && !isAuthed()) { el.style.display = 'none'; return; }
    el.style.display = '';
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    let cls, txt, tip;
    if (!online) {
      cls = 'offline'; txt = '⚠️ 离线 · 暂存本地';
      tip = '网络已断开，数据先存在浏览器本地，恢复联网后点击或等待自动重传';
    } else if (syncStatus.pending > 0) {
      cls = 'saving'; txt = '<span class="sync-dot">⏳</span> 保存中…';
      tip = '正在同步到服务器 SQLite 数据库';
    } else if (syncStatus.failedKeys.size > 0) {
      cls = 'error'; txt = '⚠️ 同步失败 · 点击重试';
      tip = '未同步项：' + [...syncStatus.failedKeys].join(', ') +
            (syncStatus.lastError ? '（' + syncStatus.lastError + '）' : '');
    } else if (syncStatus.lastSavedAt) {
      cls = 'synced'; txt = '✓ 已同步 ' + fmt(syncStatus.lastSavedAt);
      tip = '聊天记录自动从服务器更新 · 点击立即同步本地缓存';
    } else {
      cls = 'idle'; txt = '💾 本地存储';
      tip = '登录后数据将同步到服务器';
    }
    if (el.dataset.cls !== cls) { el.dataset.cls = cls; el.className = 'sync-ind ' + cls; }
    if (el.innerHTML !== txt) el.innerHTML = txt;
    el.title = tip;
  }
  el.addEventListener('click', async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toastMsg('当前离线，网络恢复后会自动重试');
      return;
    }
    const r = await flushLocalToServer();
    await pullConversations();
    if (!r || r.offline || r.skipped) { render(); return; }
    if (r.flushed === r.total && syncStatus.failedKeys.size === 0) toastMsg('✅ 本地数据已同步到服务器');
    else toastMsg('同步完成 ' + r.flushed + '/' + r.total + '，仍有 ' + syncStatus.failedKeys.size + ' 项失败');
    render();
  });
  window.addEventListener('online', () => { render(); flushLocalToServer().then(pullConversations).then(render); });
  window.addEventListener('offline', render);
  setInterval(render, 800);
  setInterval(pullConversations, 30000);
  render();
}

// Mobile soft keyboards resize the visual viewport without reliably moving
// fixed/sticky controls. Keep the app height in sync and scroll the active
// editor into the visible portion of the page.
function initMobileViewport() {
  if (!window.visualViewport) return;
  const vv = window.visualViewport;
  const root = document.documentElement;
  let blurTimer = null;
  // Some mobile browsers resize both innerHeight and visualViewport when the
  // keyboard opens. Keep the largest recent viewport as the layout baseline;
  // comparing against the current innerHeight alone misses that case.
  let viewportBaseline = Math.max(window.innerHeight || 0, vv.height || 0);
  function sync() {
    root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    const activeEditor = document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
    if (!activeEditor && vv.height > viewportBaseline * 0.9) viewportBaseline = vv.height;
    const keyboard = activeEditor && vv.height < viewportBaseline * 0.82;
    document.body.classList.toggle('keyboard-open', keyboard);
    if (keyboard && activeEditor) {
      window.requestAnimationFrame(() => document.activeElement.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    }
  }
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  document.addEventListener('focusin', e => {
    if (!/^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
    viewportBaseline = Math.max(viewportBaseline, window.innerHeight || 0, vv.height || 0);
    clearTimeout(blurTimer);
    window.setTimeout(() => e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }), 120);
    sync();
  });
  document.addEventListener('focusout', () => {
    clearTimeout(blurTimer);
    blurTimer = window.setTimeout(sync, 180);
  });
  sync();
}

document.addEventListener('DOMContentLoaded', function() {
  initActionDelegation();
  initModalA11y();
  initInteractiveA11y();
  initSyncIndicator();
  initMobileMore();
  initMobileViewport();
  document.getElementById('difficulty').addEventListener('input', updateDifficulty);
  // 作文题目图片拖拽：dragover/drop 不是 click/change/input，需静态绑定。
  // 绑在整个 Writing 区——题目区（#wTopicDisplay）未确认题目前是隐藏的，
  // 绑父容器保证隐藏时也能把图片拖到写作区任意位置。
  const writingArea = document.getElementById('writingArea');
  if (writingArea) {
    writingArea.addEventListener('dragover', function (e) { e.preventDefault(); });
    writingArea.addEventListener('drop', function (e) { e.preventDefault(); handleTopicImageDrop(e); });
  }
  musicInit();
  // Restore only after the auth UI exists; the adapter health request uses the
  // current bearer token and must not run during script evaluation.
  if (typeof restoreNativeSchedulerMode === 'function') restoreNativeSchedulerMode().then(function (enabled) {
    const status = document.getElementById('nativeSchedulerStatus');
    if (enabled) {
      if (status) status.textContent = '已启用（本地 FSRS）';
      if (typeof renderAnkiSidebar === 'function') renderAnkiSidebar().catch(() => {});
      if (typeof renderPracticeAnkiDeck === 'function') renderPracticeAnkiDeck().catch(() => {});
    }
  });

  // Init resize handles
initResize('sidebarResize', 'sidebar', 'sidebarW', 180, 500, true);
initResize('panelResize', 'sidePanel', 'panelW', 280, 720, true);

  const loginOverlay = document.getElementById('loginOverlay');
  const loginBtn = document.getElementById('loginBtn');
  const registerBtn = document.getElementById('registerBtn');
  const authModeBtn = document.getElementById('authModeBtn');
  const loginMsg = document.getElementById('loginMsg');
  const loginUser = document.getElementById('loginUser');
  const loginPass = document.getElementById('loginPass');
  const registerPass2 = document.getElementById('registerPass2');
  const registerPassLabel = document.querySelector('label[for="registerPass2"]');
  const registerProof = document.getElementById('registerProof');
  const userBadge = document.getElementById('userBadge');
  let registerMode = false;
  let registerChallenge = null;

  function setLoginVisible(visible) {
    loginOverlay.style.display = visible ? 'flex' : 'none';
    for (const region of document.querySelectorAll('body > :is(.header, .home-page, .layout, .bottom-nav)')) {
      region.inert = visible;
    }
  }

  function setRegisterMode(enabled) {
    registerMode = enabled;
    loginBtn.style.display = enabled ? 'none' : '';
    registerBtn.style.display = enabled ? '' : 'none';
    registerPass2.style.display = enabled ? '' : 'none';
    if (registerPassLabel) registerPassLabel.hidden = !enabled;
    loginPass.autocomplete = enabled ? 'new-password' : 'current-password';
    authModeBtn.textContent = enabled ? '已有账户？登录' : '没有账户？注册';
    loginMsg.textContent = '';
    if (enabled) {
      registerProof.style.display = '';
      registerProof.textContent = '正在获取人机校验…';
      apiRegisterChallenge().then(function(c) { registerChallenge = c; registerProof.textContent = '人机校验已准备'; }).catch(function(e) { registerProof.textContent = e.message || '人机校验获取失败'; });
    } else { registerChallenge = null; registerProof.style.display = 'none'; }
  }

  async function solveRegisterProof(challenge) {
    if (!challenge || !window.crypto || !window.crypto.subtle) throw new Error('当前浏览器不支持人机校验');
    const encoder = new TextEncoder();
    for (let nonce = 0; nonce <= 1000000000; nonce++) {
      const raw = await crypto.subtle.digest('SHA-256', encoder.encode(challenge.salt + ':' + nonce));
      const bytes = new Uint8Array(raw);
      let hex = '';
      for (const b of bytes) hex += b.toString(16).padStart(2, '0');
      if (hex.startsWith('0'.repeat(challenge.difficulty))) return nonce;
    }
    throw new Error('人机校验失败，请重试');
  }

  async function doLogin() {
    const u = loginUser.value.trim();
    const p = loginPass.value;
    if (!u || !p) { loginMsg.textContent = '请输入用户名和密码'; return; }
    loginBtn.disabled = true;
    loginMsg.textContent = '登录中...';
    try {
      await apiLogin(u, p);
      // 换账户时先清掉上一个账户的本地缓存，避免串号（loadUserData 内部也会再确认一次）
      ensureCacheOwner(currentUser());
      if (typeof restoreNativeSchedulerMode === 'function') restoreNativeSchedulerMode().then(function (enabled) {
        if (enabled) {
          if (typeof renderAnkiSidebar === 'function') renderAnkiSidebar().catch(() => {});
          if (typeof renderPracticeAnkiDeck === 'function') renderPracticeAnkiDeck().catch(() => {});
        }
      });
      loginMsg.textContent = '';
      if (userBadge) userBadge.textContent = currentUser();
      setLoginVisible(false);
      bootApp();
    } catch (e) {
      loginMsg.textContent = e.message || '登录失败';
    } finally {
      loginBtn.disabled = false;
    }
  }
  async function doRegister() {
    const u = loginUser.value.trim();
    const p = loginPass.value;
    if (!u || !p || !registerPass2.value) { loginMsg.textContent = '请输入用户名、密码和确认密码'; return; }
    if (p !== registerPass2.value) { loginMsg.textContent = '两次密码不一致'; return; }
    if (!registerChallenge) { loginMsg.textContent = '人机校验尚未准备好'; return; }
    registerBtn.disabled = true; loginMsg.textContent = '正在完成人机校验…';
    try {
      const nonce = await solveRegisterProof(registerChallenge);
      loginMsg.textContent = '注册中…';
      await apiRegister(u, p, registerChallenge.id, nonce);
      ensureCacheOwner(currentUser());
      if (userBadge) userBadge.textContent = currentUser();
      setLoginVisible(false);
      bootApp();
    } catch (e) { loginMsg.textContent = e.message || '注册失败'; registerChallenge = null; }
    finally { registerBtn.disabled = false; }
  }
  if (loginBtn) loginBtn.addEventListener('click', doLogin);
  if (registerBtn) registerBtn.addEventListener('click', doRegister);
  if (authModeBtn) authModeBtn.addEventListener('click', function() { setRegisterMode(!registerMode); });
  if (loginPass) loginPass.addEventListener('keydown', function(e) { if (e.key === 'Enter') registerMode ? doRegister() : doLogin(); });
  if (loginUser) loginUser.addEventListener('keydown', function(e) { if (e.key === 'Enter') { loginPass.focus(); } });

  // 应用主体初始化（登录成功后才执行）
  function bootApp() {
    loadUserData().then(function() {
      // Load persisted settings
      ankiAutoAdd = getSetting('ankiAutoAdd', false);
      autoReadAloud = getSetting('autoRead', false);
      streamChatEnabled = getSetting('streamChat', true);
      strategistEnabled = getSetting('strategistEnabled', true);
      executorEnabled = getSetting('executorEnabled', true);
      activeCharacterId = getSetting('activeCharacter', 'alex');
      const savedAvatar = getSetting('avatar', '');
      if (savedAvatar) {
        const badge = document.getElementById('userBadge');
        if (badge) badge.style.backgroundImage = 'url("' + savedAvatar.replace(/"/g, '') + '")';
      }
      const ankiBtn = document.getElementById('ankiToggle');
      const autoBtn = document.getElementById('autoReadToggle');
      if (ankiBtn) ankiBtn.classList.toggle('active', ankiAutoAdd);
      if (autoBtn) autoBtn.classList.toggle('active', autoReadAloud);
      if (typeof renderChatVoiceControls === 'function') renderChatVoiceControls();

      const input = document.getElementById('userInput');
       // Handle outside clicks before delegated actions can open a drawer or replace the clicked node.
       document.addEventListener('click', function(e) {
         if (!e.target.closest('#sidePanel, .side-panel-toggle, .beta-desk-quill, .beta-desk-index')) {
           if (isMobile() && document.getElementById('sidePanel')?.classList.contains('open')) setFeedbackPanelMode('collapsed');
         }
         if (!e.target.closest('#sidebar, #sidebarToggle, #mobileSidebarToggle, .beta-desk-ledger')) {
           if (isMobile() && sidebarOpen) { sidebarOpen = false; document.getElementById('sidebar')?.classList.remove('open'); }
         }
       }, true);
      bindSlashMenuInput('userInput');
input.addEventListener('keydown', function(e) {
        if (e.defaultPrevented || e.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault(); sendMessage();
        }
      });
      input.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 120) + 'px';
      });

      // Dict input: Enter to send on desktop, newline on mobile
      const dictInput = document.getElementById('dictInput');
      if (dictInput) {
        const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        bindSlashMenuInput('dictInput');
        dictInput.addEventListener('keydown', function(e) {
          if (e.defaultPrevented || e.isComposing) return;
          if (e.key === 'Enter') {
            if (!isMobile && !e.shiftKey) { e.preventDefault(); queryDict(); }
          }
        });
      }

      // Translation input: Enter to submit, Shift+Enter for newline
      const trInput = document.getElementById('trInput');
      if (trInput) {
        trInput.addEventListener('input', () => saveAnswerDraft('translation'));
        trInput.addEventListener('keydown', function(e) {
          if (e.defaultPrevented || e.isComposing || e.repeat) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submitTranslate();
          }
        });
      }

      // Writing textarea: word count update
      const wText = document.getElementById('wText');
      if (wText) wText.addEventListener('input', updateWordCount);
      document.getElementById('wExamType')?.addEventListener('change', updateWordCount);
      document.getElementById('wTopicInput')?.addEventListener('input', updateWordCount);

      // The same explicit actions as chat and reading.
      function handlePanelSelection(e) {
        const selection = window.getSelection();
        const selected = selection.toString().trim();
        if (!selected || selected.length > 200) return;
        if (e.target.closest('input, textarea, button, select')) return;
        const range = selection.getRangeAt(0);
        if (!e.currentTarget.contains(range.commonAncestorContainer)) return;
        const context = range.startContainer.parentElement?.innerText || selected;
        showSelectionActions(range.getBoundingClientRect(), selected, '\n\nContext:\n' + context.slice(0,1500), context);
      }
      document.getElementById('sidePanel').addEventListener('mouseup', handlePanelSelection);
      document.getElementById('sidePanel').addEventListener('touchend', handlePanelSelection);

      renderVocab();
      renderWeak();
      // Anki 任务中心：登录后先渲染一次，并尝试补发上次遗留的排队任务
      if (typeof renderAnkiTaskCenter === 'function') renderAnkiTaskCenter();
      if (typeof processAnkiQueue === 'function' && authToken) processAnkiQueue().catch(() => {});
      // 学习中心：若上次停留在复习/成本子页，登录后立即渲染对应内容
      if (currentMode === 'practice' && typeof switchPracticeTab === 'function') switchPracticeTab(currentPracticeTab || 'review', true);

      const currentId = getCurrentConvId();
      const convs = getAllConversations();
      if (currentId && convs[currentId]) {
        resumeConversation(currentId);
      } else {
        const ids = Object.keys(convs);
        if (ids.length) {
          resumeConversation(ids[0]);
        } else {
          // 有首页 -> 不自动弹话题选择，让用户从首页进 Chat 后再选
          // 但仍创建一个默认对话以便后续使用。
          // 注意：conversation 必须是版本树「数组」；对话记录本身由 createConversation 写入 convs map，
          // 否则 saveConversation() 会因 convs[id] 不存在而静默丢弃，且 getActivePath() 会对对象报错。
          conversation = [];
          createConversation('新对话', 'free');
        }
      }
      renderSidebar();
      // 侧栏初始展开偏好（大屏默认展开 + 记住用户选择）
      applySidebarPreference();
      // 页面加载：渲染 Anki 侧边栏 + 拉取复习数据（静默失败不影响使用）
      if (ankiAutoAdd && authToken) {
        renderAnkiSidebar().catch(() => {});
        if (getSetting('ankiAutoSync', true) !== false) syncAnkiReviewData().catch(() => {});
      } else {
        renderAnkiSidebar().catch(() => {});
      }
      // 登录成功后恢复上次模式，而不是总是回首页
      document.getElementById('homeUser').textContent = currentUser() || '';
      // 应用作答字体设置
      applyAnswerFontSettings();
      applyReadingPreferences();
      // 作答框初始边缘留白
      ['wText', 'trInput', 'chDesc'].forEach(id => {
        const ta = document.getElementById(id);
        if (ta) {
          updateAnswerPadding(ta);
          ta.addEventListener('input', function() { updateAnswerPadding(this); });
        }
      });
      const savedGameTab = localStorage.getItem('ai_en_game_tab');
      if (savedGameTab && ['charade', 'cloze', 'wordle', 'reading', 'cloze-practice', 'grammar-practice', 'six-four', 'listening', 'speaking', 'translation', 'super-reading', 'lie-detector', 'emergency-command', 'teach-human'].includes(savedGameTab)) currentGameTab = savedGameTab;
      if (savedGameTab === 'summary' && typeof isBetaSummaryEnabled === 'function' && isBetaSummaryEnabled()) currentGameTab = 'summary';
      if (savedGameTab === 'paper' && typeof betaPracticeEnabled === 'function' && betaPracticeEnabled()) currentGameTab = 'paper';
      const savedPracticeTab = localStorage.getItem('ai_en_practice_tab');
      if (savedPracticeTab && ['overview', 'review', 'cost'].includes(savedPracticeTab)) currentPracticeTab = savedPracticeTab;
      const savedMode = localStorage.getItem('ai_en_mode');
      const validModes = ['chat', 'reading', 'practice', 'writing', 'translation', 'game', 'smart-learning'];
      const reportId = typeof speakingReportRoute === 'function' ? speakingReportRoute() : '';
      if (reportId || location.hash === '#speaking') {
        currentGameTab = 'speaking';
        switchMode('game', true);
        if (reportId) void openSpeakingReport(reportId);
      } else if (savedMode && validModes.includes(savedMode)) {
        switchMode(savedMode, true);
      } else {
        showHome();
      }
    });
  }

  // 启动：token 有效则直接进入，否则显示登录
  (function tryBoot() {
    if (isAuthed()) {
      apiMe().then(function(me) {
        if (me && me.username) {
          if (userBadge) userBadge.textContent = me.username;
          // token 恢复时服务端用户名是权威值：若与本地缓存归属不一致，先清缓存
           ensureCacheOwner(me.username);
           setLoginVisible(false);
           bootApp();
           if (typeof restoreNativeSchedulerMode === 'function') restoreNativeSchedulerMode().then(function (enabled) {
             if (enabled) {
               if (typeof renderAnkiSidebar === 'function') renderAnkiSidebar().catch(() => {});
               if (typeof renderPracticeAnkiDeck === 'function') renderPracticeAnkiDeck().catch(() => {});
             }
           });
        } else {
          logoutLocal();
          setLoginVisible(true);
        }
      }).catch(function() {
        logoutLocal();
        setLoginVisible(true);
      });
    } else {
      setLoginVisible(true);
    }
  })();

  // Periodic auto-backup every 2 minutes；保留层级由多时间节点策略控制
  // 只在已登录时启动：未登录也跑会每 2 分钟发一次没有 Authorization 头的 /api/backup
  startAutoBackup();
});

let _autoBackupTimer = null;
function startAutoBackup() {
  if (_autoBackupTimer) return;
  _autoBackupTimer = setInterval(function() {
    if (!isAuthed()) return;   // 会话失效/登出后停止打服务端
    localStorageBackup();
    try { fetch((BACKEND_URL || '') + '/api/backup', { method: 'POST', headers: { ...authHeaders() } }).catch(() => {}); } catch(e) {}
  }, 120000);
}


let nativeSchedulerMode = false;
let nativeSchedulerAdapter = null;
const NATIVE_SCHEDULER_MODE_KEY = 'ai_en_native_scheduler_mode';
function setNativeSchedulerAdapter(adapter) {
  if (!adapter || typeof adapter.dueCards !== 'function' || typeof adapter.answer !== 'function') {
    nativeSchedulerAdapter = null;
    nativeSchedulerMode = false;
    return false;
  }
  nativeSchedulerAdapter = adapter;
  nativeSchedulerMode = true;
  return true;
}
function clearNativeSchedulerAdapter() {
  nativeSchedulerAdapter = null;
  nativeSchedulerMode = false;
  try { localStorage.removeItem(NATIVE_SCHEDULER_MODE_KEY); } catch (_) {}
}
function disableNativeSchedulerMode() {
  clearNativeSchedulerAdapter();
  try { localStorage.setItem(NATIVE_SCHEDULER_MODE_KEY, '0'); } catch (_) {}
}
function isNativeSchedulerMode() {
  return nativeSchedulerMode && !!nativeSchedulerAdapter;
}
function nativeSchedulerApiPath(path) {
  const prefix = typeof BACKEND_URL === 'string' ? BACKEND_URL : '';
  return prefix + path;
}
function createAuthenticatedNativeSchedulerAdapter() {
  const request = async (path, payload, method) => {
    const response = await fetch(nativeSchedulerApiPath(path), {
      method: method || 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: payload === undefined ? undefined : JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || data.error || ('HTTP ' + response.status));
      error.status = response.status;
      error.code = data.error || 'native_scheduler_error';
      throw error;
    }
    return data;
  };
  return {
    createNote: payload => request('/api/native-anki/notes', payload || {}),
    dueCards: payload => request('/api/native-anki/cards/due', payload || {}),
    allCards: payload => request('/api/native-anki/cards/all', payload || {}),
    recordLearning: payload => request('/api/native-anki/learning/events', payload),
    paceEstimate: payload => request('/api/native-anki/pace', payload || {}),
    crossScenarioMastery: payload => request('/api/native-anki/mastery', payload || {}),
    browseCards: payload => request('/api/native-anki/cards/browse', payload || {}),
    updateCard: payload => request('/api/native-anki/cards/update', payload || {}),
    suspendCard: payload => request('/api/native-anki/cards/suspend', payload),
    deckOptions: payload => request('/api/native-anki/deck-options/get', payload),
    saveDeckOptions: payload => request('/api/native-anki/deck-options/save', payload),
    optimizeDeckOptions: payload => request('/api/native-anki/deck-options/optimize', payload),
    preview: payload => request('/api/native-anki/cards/preview', payload || {}),
    answer: (cardId, payload) => request('/api/native-anki/cards/' + encodeURIComponent(cardId) + '/answer', payload || {})
  };
}
function nativeSchedulerNotePayload(note) {
  const fields = note && note.fields && typeof note.fields === 'object' ? note.fields : {};
  const tags = Array.isArray(note && note.tags) ? [...note.tags] : [];
  if (typeof currentMode !== 'undefined' && currentMode === 'smart-learning' && !tags.includes('smart-learning')) tags.push('smart-learning');
  return {
    deck: note && (note.deckName || note.deck) || '',
    model: note && (note.modelName || note.model) || 'Basic',
    fields,
    tags
  };
}
async function syncNativeSchedulerReviewData() {
  if (!isNativeSchedulerMode()) return;
  const user = currentUser();
  const adapter = nativeSchedulerAdapter;
  const options = { deck_name: ankiWeakDeck(), limit: 200 };
  const response = typeof adapter.allCards === 'function'
    ? await adapter.allCards(options)
    : await adapter.dueCards(options);
  if (adapter !== nativeSchedulerAdapter) return;
  const cards = Array.isArray(response && response.data) ? [...response.data] : [];
  while (adapter.allCards && cards.length && cards.length < response.total) {
    const page = await adapter.allCards({...options,offset:cards.length});
    if (adapter !== nativeSchedulerAdapter || user !== currentUser()) return;
    if (!page?.data?.length) break;
    cards.push(...page.data);
  }
  applyWeakReviewCards(cards, { user, source: 'fsrs', syncedAt: new Date().toISOString() });
}
async function nativeSchedulerCreateNotes(notes) {
  if (!isNativeSchedulerMode()) throw new Error('native scheduler mode is disabled');
  const adapter = nativeSchedulerAdapter, owner = currentUser();
  const created = [], skipped = [], order = new Array(Array.isArray(notes) ? notes.length : 0).fill(null);
  for (const [index, note] of (Array.isArray(notes) ? notes : []).entries()) {
    if (owner !== currentUser() || adapter !== nativeSchedulerAdapter) throw new Error('账户已切换，已停止同步');
    try {
      const result = await adapter.createNote(nativeSchedulerNotePayload(note));
      const card = result && result.data;
      if (card?.id && !card.duplicate) { created.push(card.id); order[index] = card.id; } else skipped.push(note);
    } catch (_) { skipped.push(note); }
  }
  if (owner !== currentUser() || adapter !== nativeSchedulerAdapter) throw new Error('账户已切换，已停止同步');
  return { added: created.length, skipped: skipped.length, noteIds: created, order };
}
async function nativeSchedulerCreateQuizNotes(notes) {
  return nativeSchedulerCreateNotes(notes);
}
async function enableNativeSchedulerMode() {
  const adapter = createAuthenticatedNativeSchedulerAdapter();
  await fetch(nativeSchedulerApiPath('/api/native-anki/health'), { headers: authHeaders() }).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.reason || data.error || '本地调度服务不可用');
    return data;
  });
  const enabled = setNativeSchedulerAdapter(adapter);
  if (enabled) {
    try { localStorage.setItem(NATIVE_SCHEDULER_MODE_KEY, '1'); } catch (_) {}
  }
  return enabled;
}
async function restoreNativeSchedulerMode() {
  if (!prefersNativeSchedulerMode()) return false;
  const previous = nativeSchedulerAdapter;
  try {
    return await enableNativeSchedulerMode();
  } catch (_) {
    if (nativeSchedulerAdapter !== previous) return isNativeSchedulerMode();
    nativeSchedulerAdapter = null;
    nativeSchedulerMode = false;
    return false;
  }
}
async function nativeSchedulerDueCards(payload) {
  if (!isNativeSchedulerMode()) throw new Error('native scheduler mode is disabled');
  return nativeSchedulerAdapter.dueCards(payload || {});
}
async function nativeSchedulerAllCards(payload) {
  if (!isNativeSchedulerMode() || typeof nativeSchedulerAdapter.allCards !== 'function') throw new Error('native scheduler mode is disabled');
  return nativeSchedulerAdapter.allCards(payload || {});
}
async function nativeSchedulerPreview(payload) {
  if (!isNativeSchedulerMode() || typeof nativeSchedulerAdapter.preview !== 'function') throw new Error('native scheduler mode is disabled');
  return nativeSchedulerAdapter.preview(payload || {});
}
async function nativeSchedulerAnswer(cardId, payload) {
  if (!isNativeSchedulerMode()) throw new Error('native scheduler mode is disabled');
  const user = currentUser();
  const result = await nativeSchedulerAdapter.answer(cardId, payload || {});
  const { card, review } = result?.data || {};
  if (card) {
    try {
      applyWeakReviewCards([{ ...card, last_review_at: card.last_review_at || review?.reviewed_at }], { user, source: 'fsrs' });
    } catch (e) { dbg('FSRS_WEAK_REVIEW_CACHE', e.message); }
  }
  return result;
}


