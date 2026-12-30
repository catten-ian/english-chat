/* ============================================================
   App module: Beta exam practice and resumable attempts.
============================================================ */
'use strict';

function betaPracticeEnabled() {
  const url = new URL(location.href);
  return url.searchParams.get('version') !== 'old' && !/^\/english-old(?:\/|$)/.test(url.pathname);
}

const BETA_DRAFT_KEY = 'betaPracticeDrafts';
let betaPracticeRequest = null;

function betaPracticeDrafts() {
  const drafts = getSetting(BETA_DRAFT_KEY, []);
  return Array.isArray(drafts) ? drafts : [];
}

function betaLatestAttempts(type) {
  const latest = new Map();
  const history = gamePracticeHistory().filter(row => row.type === type);
  for (const row of history) {
    if (row.type === type && !latest.has(row.exerciseId) && !row.retryOnly) latest.set(row.exerciseId, row);
  }
  return latest;
}

function betaOutstandingMistakes(record) {
  if (!record) return [];
  const resolved = new Map();
  for (const newer of gamePracticeHistory()) {
    if (newer.id === record.id) break;
    if (newer.type !== record.type || newer.exerciseId !== record.exerciseId || !newer.retryOnly) continue;
    for (const row of newer.rows) if (!resolved.has(row.number)) resolved.set(row.number, row.correct);
  }
  return (record.rows || []).filter(row => !row.correct && !resolved.get(row.number));
}

function betaPracticeTools(type) {
  if (!betaPracticeEnabled() || !['reading', 'six-four', 'listening', 'grammar', 'cloze'].includes(type)) return '';
  return '<div class="beta-practice-tools">' +
    [['resume', '继续上次'], ['mistakes', '只做错题'], ['low', '重做低分题']].map(([mode, text]) =>
      '<button type="button" class="dict-btn" data-action="beta-practice-start" data-arg1="' + type +
      '" data-arg2="' + mode + '">' + text + '</button>').join('') + '</div>';
}

function betaStartPractice(type, mode, exerciseId, maxMistakes) {
  const bank = new Map(questionBankEntries(type).map(item => [item.id, item]));
  const latest = betaLatestAttempts(type);
  const record = [...latest.values()].find(row => (!exerciseId || row.exerciseId === exerciseId) && bank.has(row.exerciseId) &&
    (mode === 'mistakes' ? betaOutstandingMistakes(row).length : row.score < row.maxScore * 0.6));
  const draft = betaPracticeDrafts().find(row => row.type === type && (!exerciseId || row.id === exerciseId) && bank.has(row.id));
  const id = mode === 'resume' ? draft?.id : record?.exerciseId;
  if (!id) {
    toastMsg({ resume: '这个题型暂无未完成的草稿', mistakes: '这个题型暂无可重做的错题', low: '这个题型暂无低于 60% 的记录' }[mode]);
    return;
  }
  const mistakes = mode === 'mistakes' ? betaOutstandingMistakes(record).slice(0, maxMistakes ?? Infinity) : null;
  betaPracticeRequest = { type, id, mode, record, mistakes };
  switchMode('game');
  selectQuestionGameBankItem(type, bank.get(id));
}

function betaPracticeControls(container, type, index) {
  if (type === 'six-four') return [...container.querySelectorAll('[data-six-gap="' + (index + 1) + '"]')];
  const name = (type === 'listening' ? 'listen-' : 'focused-answer-') + index;
  return [...container.querySelectorAll('[name="' + name + '"]')];
}

function bindBetaPracticeAttempt(container, session, type, exercise, count) {
  if ((!betaPracticeEnabled() && type !== 'listening') || !exercise.id) return;
  const { id } = exercise;
  const request = betaPracticeRequest?.type === type && betaPracticeRequest.id === id ? betaPracticeRequest : null;
  if (request) betaPracticeRequest = null;
  const existing = betaPracticeDrafts().find(row => row.type === type && row.id === id);
  const retry = request?.mode === 'mistakes' ? request.record : null;
  const previous = request?.mode === 'low' || retry ? null : existing;
  const included = retry ? new Set(request.mistakes.map(row => row.number)) : null;
  const skip = new Set(retry ? retry.rows.filter(row => !included.has(row.number)).map(row => row.number - 1) : previous?.skip || []);
  const controls = Array.from({ length: count }, (_, index) => betaPracticeControls(container, type, index));
  const retryOnly = Boolean(retry || previous?.retryOnly);
  const attempt = { id, type, skip, retryOnly };
  session.betaAttempt = attempt;
  if (type === 'listening') {
    const flags = retry ? retry.rows.filter(row => row.flagged).map(row => row.number - 1) : previous?.flagged;
    session.flagged = new Set(Array.isArray(flags) ? flags.filter(index => Number.isInteger(index) && index >= 0 && index < count && !skip.has(index)) : []);
  }
  const panel = container.querySelector('[data-beta-bank]');
  const initial = request?.mode === 'low' ? null : previous?.values;
  controls.forEach((nodes, index) => {
    const savedSlots = Array.isArray(initial?.[index]) ? initial[index] : [initial?.[index] || ''];
    for (const [slot, node] of nodes.entries()) {
      if (initial?.[index] != null) {
        if (node.type === 'radio') node.checked = node.value === initial[index];
        else node.value = savedSlots[slot] || '';
      }
      if (skip.has(index)) {
        node.disabled = true;
        const block = node.closest('fieldset') || node.closest('.reading-inline-control,.qg-gap');
        if (block) {
          block.hidden = true;
          if (block.tagName !== 'FIELDSET' && !block.nextElementSibling?.matches('[data-beta-completed-gap]')) {
            const context = retry?.rows.find(row => row.number === index + 1)?.expected || previous?.context?.[index];
            const completed = document.createElement('span');
            completed.dataset.betaCompletedGap = '';
            completed.textContent = type === 'six-four' ? (context || '').replace(/^[A-Z]\.\s*/, '') : context || '';
            block.after(completed);
          }
        }
      }
    }
  });
  const hasAnswer = value => Array.isArray(value) ? value.some(part => part.trim()) : !!value?.trim();
  const save = updated => {
    const values = controls.map(nodes => {
      if (nodes[0]?.type === 'radio') return nodes.find(node => node.checked)?.value || '';
      const slots = nodes.map(node => node.value.slice(0, 500));
      return slots.length > 1 ? slots : slots[0] || '';
    });
    if (panel) {
      panel.querySelector('summary').textContent = [exercise.paperTitle || exercise.category || exercise.title,
        '已答 ' + values.filter((value, index) => hasAnswer(value) && !skip.has(index)).length + '/' + (count - skip.size),
        retryOnly ? '只做错题' : '选题'].filter(Boolean).join(' · ');
      if (updated) panel.open = false;
    }
    if (!updated) return;
    const context = retry ? Object.fromEntries(retry.rows.filter(row => skip.has(row.number - 1)).map(row => [row.number - 1, row.expected])) : previous?.context;
    const rest = betaPracticeDrafts().filter(row => row.type !== type || row.id !== id);
    const flagged = type === 'listening' ? [...session.flagged] : undefined;
    setSetting(BETA_DRAFT_KEY, [{ id, type, values, skip: [...skip], retryOnly, context, flagged }, ...rest].slice(0, 20));
  };
  attempt.saveDraft = () => save(true);
  controls.flat().forEach(control => control.addEventListener(control.type === 'text' ? 'input' : 'change', () => save(true)));
  save(false);
  if ((initial?.some(hasAnswer) || request) && panel) panel.open = false;
  if (request?.mode === 'low' || retry) save(true);
  if (type === 'reading' || type === 'six-four') bindBetaPracticeMobileTools(container, type);
}

function completeBetaPracticeAttempt(attempt) {
  const drafts = betaPracticeDrafts();
  const remaining = drafts.filter(row => row.type !== attempt.type || row.id !== attempt.id);
  if (remaining.length !== drafts.length) setSetting(BETA_DRAFT_KEY, remaining);
}

function bindBetaPracticeMobileTools(container, type) {
  const content = type === 'reading' ? container.querySelector('.qg-passage') : container.querySelector('.qg-option-list');
  if (!content) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dict-btn beta-mobile-reference';
  button.textContent = type === 'reading' ? '查看原文' : '查看选项';
  button.dataset.action = 'beta-practice-reference';
  container.querySelector('.qg-head')?.after(button);
  button.referenceContent = content;
}

registerAction('beta-practice-start', function (event) {
  if (event.type === 'click') betaStartPractice(this.dataset.arg1, this.dataset.arg2, this.dataset.arg3, this.dataset.limit ? Number(this.dataset.limit) : undefined);
});
registerAction('beta-practice-reference', function (event) {
  if (event.type !== 'click' || !this.referenceContent) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'beta-reference-drawer';
  const close = document.createElement('button');
  close.className = 'dict-btn';
  close.type = 'button';
  close.textContent = '返回作答';
  close.addEventListener('click', () => dialog.close());
  const copy = this.referenceContent.cloneNode(true);
  copy.removeAttribute('id');
  dialog.append(close, copy);
  dialog.addEventListener('close', () => { dialog.remove(); if (this.isConnected) this.focus({ preventScroll: true }); });
  document.body.append(dialog);
  dialog.showModal();
});

function submitBetaHomeTutor(event) {
  event.preventDefault();
  const input = event.currentTarget.elements.namedItem('prompt');
  const prompt = input.value.trim();
  if (!prompt) { input.focus(); return; }
  switchMode('smart-learning');
  const composer = document.getElementById('smartLearningMessage');
  composer.value = prompt;
  composer.focus();
  input.value = '';
  smartLearningSendMessage();
}

function initBetaPracticeNavigation() {
  if (!betaPracticeEnabled()) return;
  document.body.classList.add('beta-practice-ui');
  const labels = { chat: '对话', game: '练习', practice: '复习', reading: '精读', 'smart-learning': '智能学习', writing: '作文' };
  document.querySelectorAll('.mode-btn[data-mode],.home-card[data-mode]').forEach(button => {
    const label = labels[button.dataset.mode];
    if (!label) return;
    const child = button.querySelector('.bn-label,.home-name');
    if (child) child.textContent = label;
    else {
      const icon = document.createElement('span');
      icon.className = 'fluent-nav-emoji';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = button.textContent.split(' ')[0] + ' ';
      button.replaceChildren(icon, label);
    }
  });
  const bottom = document.querySelector('.bottom-nav');
  for (const mode of ['game', 'chat', 'practice', 'smart-learning']) {
    const button = bottom?.querySelector('[data-mode="' + mode + '"]');
    if (button) button.parentElement.prepend(button);
  }
  const tabs = document.querySelector('.game-tabs');
  if (tabs) {
    const group = label => {
      const section = document.createElement('div');
      section.className = 'beta-tab-group';
      section.setAttribute('role', 'group');
      section.setAttribute('aria-label', label);
      const heading = document.createElement('span');
      heading.textContent = label;
      section.append(heading);
      return section;
    };
    const exam = group('考试练习');
    const games = group('语言游戏');
    tabs.querySelectorAll('[data-game]').forEach(tab => {
      (['charade', 'wordle', 'world', 'lie-detector', 'emergency-command', 'teach-human'].includes(tab.dataset.game) ? games : exam).append(tab);
    });
    exam.insertAdjacentHTML('beforeend', '<button type="button" class="game-tab" data-game="paper" data-action="switch-game-tab">整卷模拟</button>');
    tabs.append(exam, games);
    const section = document.createElement('section');
    section.id = 'betaPaperArea';
    section.className = 'game-module question-game-area beta-paper-area';
    section.style.display = 'none';
    document.getElementById('gameArea').append(section);
    if (!localStorage.getItem('ai_en_game_tab')) currentGameTab = 'reading';
  }
  const current = document.getElementById('grSource')?.querySelector('[value="article"]');
  if (current) current.hidden = false;
  const controls = document.querySelector('.super-reading-controls');
  if (controls) {
    const settings = document.createElement('details');
    settings.id = 'grSettings';
    settings.open = true;
    settings.className = 'beta-bank-picker';
    settings.innerHTML = '<summary id="grSettingsSummary">选择文章来源和题型</summary>';
    controls.before(settings);
    settings.append(controls, document.querySelector('[data-action="reading-practice-new"]'));
    const source = document.getElementById('grSource');
    source.dataset.action = 'beta-reading-source';
    betaReadingPreparedSelect();
    const exportButtons = document.querySelector('.super-reading-export');
    const more = document.createElement('details');
    more.className = 'beta-reading-more';
    more.innerHTML = '<summary>更多</summary>';
    exportButtons.before(more);
    more.append(exportButtons);
  }
  const home = document.querySelector('#homePage .home-grid');
  if (home) {
    const homeInner = home.closest('.home-inner');
    homeInner.classList.add('beta-home-priorities');
    const today = document.createElement('section');
    today.id = 'betaToday';
    today.className = 'beta-today';
    home.before(today);
    const exam = home.querySelector('#beta-full-exam-home');
    if (exam) home.after(exam);
    home.setAttribute('role', 'navigation');
    home.setAttribute('aria-label', '学习功能');
    const dashboard = document.getElementById('fluentHomeTemplate')?.content.cloneNode(true);
    if (dashboard) {
      dashboard.querySelector('form').addEventListener('submit', submitBetaHomeTutor);
      home.after(dashboard);
    }
  }
}

document.addEventListener('DOMContentLoaded', initBetaPracticeNavigation);
