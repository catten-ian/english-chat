/* ============================================================
   App module: Shanghai written exam simulation and home practice.
============================================================ */
'use strict';

const BETA_PAPER_TYPES = {
  listening: '听力', grammar: '语法填空', 'eleven-ten': '十一选十', cloze: '完形',
  reading: '阅读理解', 'six-four': '六选四', summary: '概要写作', translate: '翻译', writing: '作文'
};
const BETA_PAPER_KEY = 'betaPaperSession';
let betaPaperCache;
let betaPaperTimer = null;
let betaTodayRequest = 0;

function betaPaperChoices(q) {
  return q?.options?.length === 4 && q.options.every(option => option?.trim()) &&
    new Set(q.options.map(option => option.trim())).size === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4;
}

function betaPaperBank(bank) {
  const groups = new Map();
  for (const type of Object.keys(BETA_PAPER_TYPES)) {
    for (const item of bank[type] || []) {
      if (!item.paperTitle) continue;
      if (!groups.has(item.paperTitle)) groups.set(item.paperTitle, { title: item.paperTitle, year: item.year, types: {} });
      const types = groups.get(item.paperTitle).types;
      (types[type] ||= []).push(item);
    }
  }
  const blanked = (item, count) => Boolean(item?.passage) && item.questions?.length === count &&
    Array.from({ length: count }, (_, index) => '[' + (index + 1) + ']').every(gap => item.passage.split(gap).length === 2);
  const clean = str => typeof str === 'string' && !!str.trim();
  for (const paper of groups.values()) {
    const items = paper.types;
    const one = type => items[type]?.length === 1 ? items[type][0] : null;
    const source = one('grammar')?.origin || one('writing')?.origin;
    const grammar = one('grammar'), eleven = one('eleven-ten'), cloze = one('cloze'), six = one('six-four');
    const listening = one('listening'), summary = one('summary'), writing = one('writing');
    const reading = items.reading || [], translations = items.translate || [];
    const checks = {
      listening: listening?.hasRecording && /^img\/listening\/exams\/[a-f0-9]+\.mp3$/.test(listening.audioFile) &&
        listening.questions?.length === 20 && listening.questions.every(betaPaperChoices),
      grammar: blanked(grammar, 10) && grammar.questions.every(q => clean(q.answer)),
      'eleven-ten': blanked(eleven, 10) && eleven.options?.length === 11 && new Set(eleven.options).size === 11 &&
        eleven.questions.every(q => eleven.options.includes(q.answer)),
      cloze: blanked(cloze, 15) && cloze.questions.every(betaPaperChoices),
      reading: reading.length === 3 && ['A', 'B', 'C'].every(kind => reading.some(item => item.readingType === kind)) &&
        reading.reduce((n, item) => n + (item.questions?.length || 0), 0) === 11 &&
        reading.every(item => clean(item.passage) && item.questions?.every(q => clean(q.q) && betaPaperChoices(q))),
      'six-four': clean(six?.passage) && [1, 2, 3, 4].every(n => six.passage.split('[' + n + ']').length === 2) &&
        six.options?.length === 6 && six.options.every(clean) && six.answers?.length === 4 && new Set(six.answers).size === 4 &&
        six.answers.every(i => Number.isInteger(i) && i >= 0 && i < 6),
      summary: clean(summary?.passage) && clean(summary.referenceSummary),
      translate: translations.length === 4 && translations.every(item => clean(item.prompt) && clean(item.ref)),
      writing: clean(writing?.prompt) && clean(writing.reference)
    };
    paper.missing = Object.entries(checks).filter(([, good]) => !good).map(([type]) => BETA_PAPER_TYPES[type]);
    if (Object.entries(items).some(([type, rows]) => type !== 'listening' && rows.some(row => row.origin !== source))) {
      paper.missing.push('同名试卷来源冲突');
    }
  }
  return [...groups.values()].sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, 'zh'));
}

function betaPapers() {
  return betaPaperCache ||= betaPaperBank(window.SHANGHAI_PRACTICE_BANK || {});
}

function betaPaperSections(paper) {
  const sections = [];
  let number = 0;
  const make = (row, index, extras) => ({ ...row, ...extras, number: ++number, index });
  for (const [type, label] of Object.entries(BETA_PAPER_TYPES)) {
    const items = paper.types[type].slice();
    if (type === 'reading') items.sort((a, b) => a.readingType.localeCompare(b.readingType));
    if (type === 'translate') {
      sections.push({ label, questions: items.map((row, index) => make(row, index, { kind: 'long', prompt: row.prompt, answer: row.ref, points: [3, 3, 4, 5][index] })) });
      continue;
    }
    for (const item of items) {
      let questions;
      if (type === 'summary' || type === 'writing') {
        questions = [make(item, 0, { kind: 'long', prompt: item.taskPrompt || item.prompt, answer: item.referenceSummary || item.reference, points: type === 'summary' ? 10 : 25 })];
      } else if (type === 'six-four') {
        questions = item.answers.map((answer, index) => make({ answer }, index, { kind: 'inline-select', options: item.options, points: 2 }));
      } else {
        questions = item.questions.map((row, index) => make(row, index, {
          kind: { grammar: 'inline-text', 'eleven-ten': 'inline-select', cloze: 'inline-select' }[type] || 'choice',
          prompt: row.q || row.question, options: row.options || item.options,
          answer: type === 'eleven-ten' ? item.options.indexOf(row.answer) : row.answer,
          points: type === 'listening' && Number.isFinite(row.points) && row.points > 0 ? row.points :
            type === 'reading' || (type === 'listening' && index >= 15) ? 2 : 1
        }));
      }
      sections.push({ label: label + (item.readingType ? ' ' + item.readingType : ''),
        passage: item.passage, audio: item.audioFile,
        transcript: type === 'listening' ? listeningAudioText(item) : undefined, questions });
    }
  }
  return sections;
}

function betaPaperGrade(sections, answers) {
  return sections.flatMap(section => section.questions.map(q => {
    const response = (answers[q.number] || '').trim();
    const correct = q.kind === 'long' ? null : response !== '' && (q.options ? Number(response) === q.answer :
      String(q.answer).split(/[/|]/).some(answer => betaReadingNormalize(answer) === betaReadingNormalize(response)));
    return { ...q, label: section.label, response, correct };
  }));
}

function betaPaperState() { return getSetting(BETA_PAPER_KEY, null); }

function renderBetaPaper() {
  const root = document.getElementById('betaPaperArea');
  if (!root) return;
  clearInterval(betaPaperTimer);
  root.oninput = null;
  const state = betaPaperState();
  const paper = state && betaPapers().find(row => row.title === state.title && !row.missing.length);
  if (paper && state.view !== 'bank') { renderBetaPaperAttempt(root, paper, state); return; }
  const papers = betaPapers();
  root.innerHTML = '<div class="qg-head"><div><h2>上海高考整卷模拟</h2><p>120 分钟 · 140 分笔试卷</p></div></div>' +
    (paper ? '<button type="button" class="send-btn" data-action="beta-paper-return">' + (state.submitted ? '回看上次交卷' : '继续上次模拟') + '</button>' : '') +
    '<div class="beta-paper-list">' + papers.filter(row => !row.missing.length).map(row =>
      '<button type="button" class="qb-item" data-action="beta-paper-start" data-arg1="' + esc(row.title) +
      '"><b>' + esc(row.title) + '</b><small>笔试题目、参考答案和听力录音齐全</small></button>').join('') + '</div>' +
    '<p id="betaPaperStatus" role="status"></p><details class="beta-bank-picker"><summary>查看题库缺项</summary><ul>' +
    papers.filter(row => row.missing.length).map(row => '<li><b>' + esc(row.title) + '</b> · ' + esc(row.missing.join('、')) + '</li>').join('') + '</ul></details>';
}

function betaPaperControl(q, value) {
  const name = 'beta-paper-' + q.number;
  const data = ' data-paper-answer="' + q.number + '"';
  const aria = ' aria-label="第 ' + q.number + ' 题"';
  if (q.kind === 'long') return '<fieldset class="qg-question" id="' + name + '"><legend>第 ' + q.number + ' 题' +
    '</legend><div class="exam-preserve-lines">' + renderImportedExamText(q.prompt || '用英文作答', true) +
    '</div><textarea rows="' + (q.points <= 5 ? 2 : 5) + '"' + data + aria +
    ' maxlength="4000">' + esc(value) + '</textarea></fieldset>';
  if (q.kind === 'choice') return '<fieldset class="qg-question" id="' + name + '"><legend>' + q.number + '. ' +
    renderImportedExamText(q.prompt || '听录音作答') + '</legend>' + q.options.map((option, i) =>
    '<label><input type="radio" name="' + name + '"' + data + ' value="' + i + '"' + (String(i) === value ? ' checked' : '') +
    '><span>' + String.fromCharCode(65 + i) + '. ' + renderImportedExamText(option) + '</span></label>').join('') + '</fieldset>';
  return '<span class="reading-inline-control" id="' + name + '"><span class="reading-gap-number">(' + q.number + ')</span>' +
    (q.kind === 'inline-text' ? '<input' + data + aria + ' autocomplete="off" maxlength="160" value="' + esc(value) + '">' :
      '<select' + data + aria + '><option value="">选择</option>' + q.options.map((option, i) =>
        '<option value="' + i + '"' + (String(i) === value ? ' selected' : '') + '>' + esc(option) + '</option>').join('') + '</select>') + '</span>';
}

function renderBetaPaperAttempt(root, paper, state) {
  const sections = betaPaperSections(paper);
  const graded = betaPaperGrade(sections, state.answers);
  if (state.submitted) {
    const score = graded.filter(row => row.correct).reduce((sum, row) => sum + row.points, 0);
    const max = graded.filter(row => row.correct !== null).reduce((sum, row) => sum + row.points, 0);
    const answer = (q, value) => q.options ? (value === '' ? '' : gamePracticeAnswer(q.options, Number(value))) : value;
    root.innerHTML = '<div class="qg-head"><div><h2>' + esc(paper.title) + '</h2><p>客观题 ' + score + '/' + max +
      ' · 主观题可对照参考答案复盘</p></div><button type="button" class="dict-btn" data-action="beta-paper-bank">返回试卷列表</button></div>' +
      '<div class="beta-paper-review">' + sections.map(section => '<details class="beta-bank-picker"><summary>' + esc(section.label) +
      '</summary>' + (section.audio ? '<audio controls preload="none" src="' + esc(section.audio) + '"></audio>' : '') +
      (section.audio ? listeningTranscriptMarkup(section.transcript) : '') +
      (section.passage ? '<details><summary>原文</summary><div class="beta-preserve-lines">' + renderImportedExamText(section.passage) + '</div></details>' : '') +
      graded.filter(q => section.questions.some(row => row.number === q.number)).map(q =>
        '<div class="qg-review-row"><b>第 ' + q.number + ' 题 ' + (q.correct == null ? '· 主观题' : q.correct ? '✓' : '✗') +
        '</b>' + (q.prompt ? '<div>' + renderImportedExamText(q.prompt, true) + '</div>' : '') + '<p class="beta-preserve-lines">你的答案 · ' +
        renderImportedExamText(answer(q, q.response) || '未作答') + '\n参考答案 · ' + renderImportedExamText(answer(q, q.answer)) + '</p></div>').join('') +
      '</details>').join('') + '</div>';
    return;
  }
  const navigation = '<details class="beta-bank-picker beta-paper-nav"><summary>题号导航 · <span data-paper-progress></span></summary><div>' +
    graded.map(q => '<button class="dict-btn' + (q.response ? ' is-answered' : '') + '" data-action="beta-paper-jump" data-arg1="' +
      q.number + '">' + q.number + '</button>').join('') + '</div></details>';
  root.innerHTML = '<div class="beta-paper-sticky"><div class="qg-head"><div><h2>' + esc(paper.title) +
    '</h2><p>剩余 <strong data-paper-clock></strong></p></div><div class="beta-practice-tools"><button class="dict-btn" data-action="beta-paper-bank">保存并离开</button>' +
    '<button type="button" class="send-btn" data-action="beta-paper-confirm">交卷</button></div></div>' + navigation + '</div>' +
    sections.map(section => {
      const fields = section.questions.map(q => betaPaperControl(q, state.answers[q.number] || ''));
      const inline = section.questions[0].kind.startsWith('inline');
      const passage = section.passage ? '<article class="qg-passage reading-inline-copy">' + section.passage.split(/\n{2,}/).map(p =>
        '<p>' + renderImportedExamText(p).replace(/\[(\d+)\]/g, (marker, number) => inline ? fields[Number(number) - 1] || marker : marker) + '</p>').join('') + '</article>' : '';
      return '<section class="beta-paper-section"><h3>' + esc(section.label) + '</h3>' +
        (section.audio ? '<audio controls preload="metadata" src="' + esc(section.audio) + '"></audio>' : '') +
        passage + (inline ? '' : fields.join('')) + '</section>';
    }).join('');
  const progress = () => { root.querySelector('[data-paper-progress]').textContent = Object.values(state.answers).filter(value => value.trim()).length + '/' + graded.length; };
  root.oninput = event => {
    const number = event.target.dataset.paperAnswer;
    if (!number || !state.answers || Date.now() >= state.deadline) return;
    state.answers[number] = event.target.value;
    setSetting(BETA_PAPER_KEY, state);
    root.querySelector('[data-action="beta-paper-jump"][data-arg1="' + number + '"]')?.classList.toggle('is-answered', !!event.target.value.trim());
    progress();
  };
  const tick = () => {
    if (currentMode !== 'game' || currentGameTab !== 'paper') { clearInterval(betaPaperTimer); return; }
    const seconds = Math.ceil((state.deadline - Date.now()) / 1000);
    if (seconds <= 0) { finishBetaPaper(); return; }
    root.querySelector('[data-paper-clock]').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  };
  progress();
  betaPaperTimer = setInterval(tick, 1000);
  tick();
}

function finishBetaPaper() {
  const state = betaPaperState();
  if (!state || state.submitted) return;
  document.getElementById('betaPaperConfirm')?.close();
  setSetting(BETA_PAPER_KEY, { ...state, submitted: Date.now() });
  renderBetaPaper();
}

registerAction('beta-paper-start', async function () {
  const current = betaPaperState();
  if (current && !current.submitted && current.deadline > Date.now()) { toastMsg('请先交卷或继续上次模拟'); return; }
  const paper = betaPapers().find(row => row.title === this.dataset.arg1 && !row.missing.length);
  if (!paper) return;
  const owner = currentUser();
  this.disabled = true;
  const status = document.getElementById('betaPaperStatus');
  try {
    const response = await fetch(new URL(paper.types.listening[0].audioFile, document.baseURI), { method: 'HEAD', signal: AbortSignal.timeout(12000) });
    if (!response.ok || !/^audio\//.test(response.headers.get('Content-Type') || '')) throw new Error('配套听力暂时无法读取');
    if (currentUser() !== owner || currentMode !== 'game' || currentGameTab !== 'paper' || !this.isConnected) return;
    setSetting(BETA_PAPER_KEY, { title: paper.title, deadline: Date.now() + 120 * 60000, answers: {} });
    renderBetaPaper();
  } catch (error) {
    if (status?.isConnected) status.textContent = error.message;
  } finally { this.disabled = false; }
});
for (const [action, view] of [['beta-paper-bank', 'bank'], ['beta-paper-return', 'attempt']]) {
  registerAction(action, () => {
    const state = betaPaperState();
    if (state) setSetting(BETA_PAPER_KEY, { ...state, view });
    renderBetaPaper();
  });
}
registerAction('beta-paper-jump', function () {
  document.getElementById('beta-paper-' + this.dataset.arg1)?.scrollIntoView({ block: 'center' });
});
registerAction('beta-paper-confirm', function () {
  const modal = document.createElement('dialog');
  modal.id = 'betaPaperConfirm';
  modal.className = 'beta-reference-drawer';
  modal.innerHTML = '<p>交卷后可以看得分和参考答案。未填写的客观题按错题计。</p>' +
    '<form method="dialog"><button class="dict-btn">继续作答</button> <button type="button" class="send-btn" data-action="beta-paper-submit">确认交卷</button></form>';
  modal.addEventListener('close', () => modal.remove());
  document.body.append(modal);
  modal.showModal();
});
registerAction('beta-paper-submit', finishBetaPaper);

function renderBetaToday() {
  const root = document.getElementById('betaToday');
  if (!root || !currentUser()) return;
  const request = ++betaTodayRequest;
  const owner = currentUser();
  const resume = betaHomeResumeExam();
  const recentType = ['reading', 'six-four', 'listening', 'grammar', 'cloze']
    .map(type => ({ type, record: [...betaLatestAttempts(type).values()].find(row => betaOutstandingMistakes(row).length) }))
    .filter(({ record }) => record)
    .sort((a, b) => b.record.createdAt - a.record.createdAt)[0];
  const translation = typeof trPickBankItem === 'function' ? trPickBankItem() : undefined;
  const actionContent = (title, detail, label) =>
    '<span class="fluent-home-banner-copy fluent-home-only"><strong>今天的学习安排</strong><small>' +
    esc(title + ' · ' + detail) + '</small></span><b class="beta-today-original">' + esc(title) +
    '</b><small class="beta-today-original">' + esc(detail) + '</small>' +
    '<span class="fluent-accent fluent-home-cta fluent-home-only" aria-hidden="true">' + label + ' →</span>';
  let primary;
  if (resume) {
    primary = '<a class="beta-home-primary" href="' + esc(resume.href) + '">' +
      actionContent('继续 · ' + resume.title, resume.detail, '继续学习') + '</a>';
  } else if (recentType) {
    primary = '<button type="button" class="beta-home-primary" data-action="beta-practice-start" data-arg1="' + recentType.type +
      '" data-arg2="mistakes" data-arg3="' + esc(recentType.record.exerciseId) + '" data-limit="2">' +
      actionContent('复做 · ' + GAME_PRACTICE_TITLES[recentType.type] + '错题',
        Math.min(2, betaOutstandingMistakes(recentType.record).length) + ' 道未订正的错题', '开始学习') + '</button>';
  } else {
    primary = '<button type="button" class="beta-home-primary" data-action="beta-today-reading">' +
      actionContent('开始今日练习', '做一组阅读理解', '开始学习') + '</button>';
  }
  root.innerHTML = primary +
    '<div class="beta-home-quick">' + (resume
      ? '<button type="button" data-action="beta-today-reading">开始今日练习</button>' : '') +
    (translation ? '<button type="button" data-action="beta-today-translation" data-arg1="' + esc(translation.catKey) +
      '" data-arg2="' + translation.catIdx + '">做一道新翻译</button>' : '') +
    '<button type="button" data-action="beta-today-review" data-beta-today-due>网页复习</button></div>';
  const isFluent = document.documentElement.matches('[data-beta-layout="classic"][data-beta-theme="fluent2"]');
  if (isFluent) renderBetaHomeActivity();
  const dueCards = async () => {
    if (!isNativeSchedulerMode() && !(await restoreNativeSchedulerMode())) return null;
    if (!isFluent) return { due: await nativeSchedulerDueCards({ limit: 5 }) };
    const [due, pace] = await Promise.all([
      nativeSchedulerDueCards({ limit: 100, counts_only: true }),
      nativeSchedulerAdapter?.paceEstimate?.({}).catch(() => null)
    ]);
    return { due, pace: pace?.data };
  };
  dueCards().then(result => {
    if (request !== betaTodayRequest || currentUser() !== owner) return;
    const due = result?.due;
    const cards = Array.isArray(due?.data) ? due.data : null;
    const counts = due?.counts || (cards && webReviewQueueCounts(cards));
    const count = Math.min(counts ? counts.new + counts.learn + counts.review : 0, 5);
    root.querySelector('[data-beta-today-due]').textContent =
      count ? '复习 ' + count + ' 张到期卡片' : '网页复习';
    if (isFluent) renderBetaHomeQueue(counts || null, result?.pace, !due?.counts && cards?.length >= 100);
  }).catch(() => {
    if (request !== betaTodayRequest || currentUser() !== owner) return;
    root.querySelector('[data-beta-today-due]').textContent = '网页复习';
    if (isFluent) renderBetaHomeQueue(null);
  });
}

function renderBetaHomeActivity() {
  const activity = document.getElementById('fluentHomeActivity');
  const task = document.getElementById('fluentHomeTutorTask');
  if (!activity || !task) return;
  const active = smartLearningGetActiveActivity();
  task.textContent = active && ['active', 'offered'].includes(active.status) && active.title
    ? active.title : '制定个性化学习计划';
  const records = gamePracticeHistory().filter(row => GAME_PRACTICE_TITLES[row.type]).slice(0, 3);
  activity.innerHTML = records.length ? records.map(row => {
    const date = new Date(row.createdAt);
    const when = Number.isFinite(date.getTime())
      ? '<time datetime="' + date.toISOString() + '">' + esc(new Intl.DateTimeFormat('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
      }).format(date)) + '</time>' : '';
    return '<button type="button" class="beta-home-recent-row" data-action="beta-home-record" data-arg1="' + esc(row.id) +
      '"><span><strong>' + esc(GAME_PRACTICE_TITLES[row.type]) + '</strong><small>' + esc(row.title || '') +
      '</small></span>' + when + '</button>';
  }).join('') : '<p class="fluent-home-empty">完成一组专项练习后，可以在这里回看。</p>';
  renderBetaHomeQueue();
}

function renderBetaHomeQueue(counts, pace, capped) {
  const status = document.getElementById('fluentHomeQueue');
  const estimate = document.getElementById('fluentHomeEstimate');
  if (!status || !estimate) return;
  if (!counts) {
    status.textContent = counts === null ? '暂未获取网页复习队列' : '正在查看复习队列…';
    estimate.textContent = '—';
    return;
  }
  const count = counts.new + counts.learn + counts.review;
  status.textContent = count ? (capped ? '至少 ' : '') + count + ' 张待学卡片' : '暂无待学卡片';
  const { total } = webReviewPaceSeconds(pace, counts);
  estimate.textContent = (capped ? '前 ' + count + ' 张约 ' : count ? '约 ' : '') + Math.ceil(total / 60) + ' 分钟';
}

registerAction('beta-home-tutor-suggest', function () {
  const input = document.getElementById('fluentTutorInput');
  input.value = this.textContent.trim();
  input.focus();
});
registerAction('beta-home-jump', function () {
  const target = document.getElementById(this.dataset.arg1);
  target?.setAttribute('tabindex', '-1');
  target?.focus();
});
registerAction('beta-home-review-center', () => {
  switchMode('practice');
  switchPracticeTab('review');
});
registerAction('beta-home-notebook', function () {
  switchMode('practice');
  setFeedbackPanelMode('expanded');
  switchRightTab('feedback');
  switchFeedbackTab(this.dataset.arg1);
});
registerAction('beta-home-review-all', () => {
  switchMode('practice');
  switchPracticeTab('review');
  startWebReview();
});
registerAction('beta-home-listening', () => {
  switchMode('game');
  switchGameTab('listening');
});
registerAction('beta-home-record', function () {
  const record = gamePracticeHistory().find(row => row.id === this.dataset.arg1);
  if (!record) return;
  switchMode('game');
  switchGameTab(gamePracticeTab(record.type));
  openGamePracticeRecord(record.id);
});

function betaHomeResumeExam() {
  const groups = window.SHANGHAI_PRACTICE_BANK?.speaking;
  if (!groups?.length) return null;
  const papers = new Map(speakingPaperGroups(groups).map(paper => [paper.id, paper]));
  const unfinished = betaRevisionRows('fullSpeakingExamRuns')
    .filter(run => run?.checkpoint?.version === 1 && !run.complete && !run.abandonedAt && !run.discardedAt)
    .sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0));
  for (const run of unfinished) {
    const paper = papers.get(run.paperId);
    if (!paper) continue;
    const tasks = speakingPaperTasks(groups, paper.id);
    const { nextListening, nextOral, nextOralTaskId } = run.checkpoint;
    if (!Number.isInteger(nextListening) || nextListening < 0 || nextListening > 20 ||
        !Number.isInteger(nextOral) || nextOral < 0 || nextOral > tasks.length ||
        (tasks[nextOral]?.id || null) !== nextOralTaskId) continue;
    const mode = run.mode || 'full';
    const query = new URLSearchParams({ version: 'beta', paper: paper.id });
    if (mode !== 'full') query.set('part', mode);
    const detail = mode !== 'speaking' && !run.listeningComplete
      ? (nextListening < 20 ? '听力第 ' + (nextListening + 1) + ' 题' : '听力检查')
      : tasks[nextOral] ? '口语 ' + (tasks[nextOral].title || '第 ' + (nextOral + 1) + ' 题') : '继续查看作答';
    return { href: 'speaking-exam.html?' + query, title: paper.title, detail };
  }
  return null;
}

registerAction('beta-today-reading', () => { switchMode('game'); switchGameTab('reading'); });
registerAction('beta-today-translation', function () {
  const next = trPickBankItem();
  if (!next) { toastMsg('当前翻译筛选条件下没有可做的题'); return; }
  trSelectQuestion(next.catKey, next.catIdx);
});
registerAction('beta-today-review', () => { switchMode('practice'); startWebReview(5); });
