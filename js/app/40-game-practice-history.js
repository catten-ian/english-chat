/* ============================================================
   App module: Game 专项练习记录、右栏回看和异步错题讲解
============================================================ */
const GAME_PRACTICE_HISTORY_KEY = 'gamePracticeHistory';
const LISTENING_EXPLANATION_VERSION = 1;
const GAME_PRACTICE_TITLES = {
  'eleven-ten': '十一选十', reading: '阅读理解', cloze: '完形填空', grammar: '语法填空',
  'six-four': '六选四', listening: '听力理解', speaking: '口语表达', 'super-reading': '超级阅读'
};
const gamePracticeExplanationJobs = new Set();
const visibleGamePracticeRecords = new Map();
const learningEventFactory = input => typeof globalThis.createLearningEvent === 'function'
  ? globalThis.createLearningEvent(input) : input;
const learningEventId = (prefix,id,index) => typeof globalThis.learningEventId === 'function'
  ? globalThis.learningEventId(prefix,id,index) : [prefix,id,index].join(':');
const learningTimingNow = () => typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();

function beginLearningTiming(session, count) {
  if (!session || !Number.isInteger(count) || count < 0) return;
  session.learningStartedAt = Array.from({ length: count }, () => learningTimingNow());
  session.learningAnsweredAt = [];
}

function markLearningResponse(session, index) {
  if (!session || !Number.isInteger(index) || index < 0 || index >= session.learningStartedAt?.length) return;
  if (!session.learningAnsweredAt) session.learningAnsweredAt = [];
  if (!Number.isFinite(session.learningAnsweredAt[index])) session.learningAnsweredAt[index] = learningTimingNow();
}

function measuredLearningResponseTime(session, index) {
  const startedAt = session?.learningStartedAt?.[index];
  const answeredAt = session?.learningAnsweredAt?.[index];
  if (!Number.isFinite(startedAt) || !Number.isFinite(answeredAt)) return null;
  const elapsed = answeredAt - startedAt;
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed) : null;
}

function gamePracticeTab(type) {
  return ({ 'eleven-ten': 'cloze', cloze: 'cloze-practice', grammar: 'grammar-practice' })[type] || type;
}

function restoreGamePracticeFeedback(tab) {
  const id = visibleGamePracticeRecords.get(JSON.stringify([currentUser(), tab]));
  if (!id || tab === 'speaking') return;
  openGamePracticeRecord(id, false, true);
}

function gamePracticeHistory() {
  const rows = getSetting(GAME_PRACTICE_HISTORY_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

function gamePracticeSave(record) {
  const rows = gamePracticeHistory();
  const index = rows.findIndex(row => row.id === record.id);
  if (index === -1) rows.unshift(record);
  else rows[index] = record;
  const counts = new Map();
  let size = 0;
  const kept = rows.filter(row => {
    const count = counts.get(row.type) || 0;
    const length = JSON.stringify(row).length;
    if (count >= 20 || size + length > 1000000) return false;
    counts.set(row.type, count + 1);
    size += length;
    return true;
  });
  setSetting(GAME_PRACTICE_HISTORY_KEY, kept);
  if (index === -1) renderGamePracticeHistory(record.type);
}

function gamePracticeHistoryMarkup(type, open = false) {
  const rows = gamePracticeHistory().filter(row => row.type === type);
  return '<details class="summary-history-card qg-history" data-qg-history="' + esc(type) + '"' + (open ? ' open' : '') + '>' +
    '<summary>练习记录 <small>' + rows.length + '</small></summary>' +
    (rows.length ? rows.map(row => '<button type="button" class="summary-history-row" data-action="game-practice-open" data-arg1="' + esc(row.id) + '">' +
      '<span><b>' + esc(row.title) + '</b><small>' + esc([row.source, new Date(row.createdAt).toLocaleString()].filter(Boolean).join(' · ')) + '</small></span>' +
      '<strong>' + esc(row.score + '/' + row.maxScore) + '</strong></button>').join('') :
      '<div class="summary-history-empty">提交答案后，记录会显示在这里。</div>') + '</details>';
}

function renderGamePracticeHistory(type) {
  document.querySelectorAll('[data-qg-history="' + type + '"]').forEach(node => {
    node.outerHTML = gamePracticeHistoryMarkup(type, node.open);
  });
}

function gamePracticeAnswer(options, value) {
  return Number.isInteger(value) && options?.[value] != null
    ? String.fromCharCode(65 + value) + '. ' + options[value] : '';
}

function recordPracticeEvidence(record) {
  if (typeof nativeSchedulerAdapter === 'undefined' || !nativeSchedulerAdapter?.recordLearning) return;
  const {type,exerciseId,id,rows} = record;
  if (!Array.isArray(rows) || !['eleven-ten','reading','cloze','grammar','listening','six-four','super-reading'].includes(type)) return;
  const events = [];
  for (const [index,row] of rows.entries()) {
    if (!String(row.response ?? '').trim() || typeof row.correct !== 'boolean') continue;
    const number = row.number ?? index+1;
    const word = type === 'eleven-ten' && typeof vocabConceptId === 'function' ? vocabConceptId(row.expected) : '';
    // A whole comprehension question cannot establish knowledge of all its words.
    const concept = word || (exerciseId && type !== 'super-reading' ? [type,exerciseId,number].join(':') : '');
    if (!concept || concept.length > 160) continue;
    const source = type === 'listening' ? 'listening' : type === 'eleven-ten' ? 'game' : 'reading';
    const raw = {event_id:learningEventId('practice',id,index), concept_id:concept, source,
      ability:type === 'grammar' ? 'production' : 'recognition', success:row.correct,
      response_time_ms:Number.isInteger(row.responseTimeMs) ? row.responseTimeMs : null};
    try { events.push(learningEventFactory(raw)); }
    catch (error) { if (typeof dbg === 'function') dbg('PRACTICE_EVIDENCE_INVALID',error.message); }
  }
  for (let i=0;i<events.length;i+=16) {
    nativeSchedulerAdapter.recordLearning({events:events.slice(i,i+16)}).catch(error=>{
      if (typeof dbg === 'function') dbg('PRACTICE_EVIDENCE',error.message);
    });
  }
}

function saveGamePracticeAttempt(session, snapshot, reveal = true) {
  // A double click on Submit should not duplicate an unchanged attempt.
  const signature = JSON.stringify(snapshot.rows?.map(row => row.response) || snapshot.grade);
  const previous = session.lastAttempt;
  if (previous?.signature === signature) {
    const saved = gamePracticeHistory().find(row => row.id === previous.id);
    if (saved) {
      if (snapshot.type === 'listening') {
        saved.rows = snapshot.rows;
        if (session.betaAttempt) completeBetaPracticeAttempt(session.betaAttempt);
        gamePracticeSave(saved);
      }
      if (reveal) openGamePracticeRecord(saved.id);
      return saved;
    }
  }
  const record = {
    id: globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    createdAt: Date.now(), ...snapshot
  };
  record.title ||= GAME_PRACTICE_TITLES[record.type];
  if (typeof betaPracticeEnabled === 'function' && betaPracticeEnabled()) {
    const item = questionBankEntries(record.type).find(entry => entry.id === record.exerciseId);
    record.source = item?.paperTitle || item?.category || record.source || '自主练习';
  }
  if (session.betaAttempt) {
    record.retryOnly = session.betaAttempt.retryOnly;
    completeBetaPracticeAttempt(session.betaAttempt);
  }
  gamePracticeSave(record);
  recordPracticeEvidence(record);
  session.lastAttempt = { signature, id: record.id };
  if (reveal) openGamePracticeRecord(record.id);
  return record;
}

function gamePracticeText(text) {
  return renderImportedExamText(String(text ?? '')).replace(/\r?\n/g, '<br>');
}

function gamePracticeJobKey(id) {
  return JSON.stringify([currentUser(), id]);
}

function gamePracticeListeningTranscript(record) {
  const exercise = record.exerciseId && questionBankEntries('listening').find(item => item.id === record.exerciseId);
  return listeningAudioText(exercise) || String(record.passage || '').trim();
}

function gamePracticeExplanationMarkup(record, error = '') {
  if (!record.rows.some(row => !row.correct)) return '';
  if (gamePracticeExplanationJobs.has(gamePracticeJobKey(record.id))) {
    return '<p role="status">AI 正在讲解错题，可以继续练习。</p>';
  }
  const hasExplanations = Boolean(record.explanations?.length);
  const needsListeningUpdate = record.type === 'listening' && record.listeningExplanationVersion !== LISTENING_EXPLANATION_VERSION;
  const explanations = hasExplanations ? '<h4>AI 错题讲解</h4>' + record.explanations.map(item =>
    '<div class="qg-review-row"><b>第 ' + esc(item.number) + ' 题</b>' +
    (item.evidence ? '<p lang="en">“' + esc(item.evidence) + '”</p>' : '') +
    '<p>' + esc(item.explanation).replace(/\r?\n/g, '<br>') + '</p></div>').join('') : '';
  if (hasExplanations && !needsListeningUpdate) return explanations;
  if (record.type === 'listening' && !gamePracticeListeningTranscript(record)) {
    return '<p>这套题暂无录音稿，无法生成基于原文的讲解。</p>' + explanations;
  }
  return (error ? '<p class="qg-error" role="status">讲解生成失败。' + esc(error) + '</p>' : '') +
    '<button class="dict-btn" data-action="game-practice-explain" data-arg1="' + esc(record.id) + '">' +
    (error ? '重试 AI 讲解' : hasExplanations ? '根据听力原文重新讲解' : 'AI 讲解错题') + '</button>' + explanations;
}

function openGamePracticeRecord(id, reveal = true, restoreMain = false) {
  const record = gamePracticeHistory().find(row => row.id === id);
  if (!record || currentMode !== 'game' || currentGameTab !== gamePracticeTab(record.type) ||
      document.body?.classList.contains('home-open')) return;
  visibleGamePracticeRecords.set(JSON.stringify([currentUser(), currentGameTab]), id);
  if (restoreMain && record.type === 'listening' && typeof restoreListeningReview === 'function') {
    restoreListeningReview(record);
  }
  const score = '<h4>得分 ' + esc(record.score + ' / ' + record.maxScore) + '</h4>';
  const source = record.type === 'listening' ? listeningTranscriptMarkup(gamePracticeListeningTranscript(record))
    : record.passage ? '<details><summary>' + (record.type === 'speaking' ? '查看口语题目' : '查看原文') +
    '</summary><div class="qg-review-row">' + gamePracticeText(record.passage) + '</div></details>' : '';
  const task = record.type === 'speaking' && record.exerciseId && speakingTaskForExercise(questionBankEntries('speaking'), record.exerciseId);
  const speaking = record.type === 'speaking' && record.grade ? renderSpeakingGrade(record.grade, null, task) : '';
  const choices = options => Array.isArray(options) && options.length
    ? '<details><summary>查看选项</summary><ul>' + options.map(option => '<li>' + gamePracticeText(option) + '</li>').join('') + '</ul></details>' : '';
  const rows = (record.rows || []).map(row => '<div class="qg-review-row"><b class="' + (row.correct ? 'qg-correct' : 'qg-error') + '">' + (row.correct ? '✓' : '✗') + ' 第 ' + esc(row.number) + ' 题</b>' +
    (row.flagged ? ' <span class="qg-flagged">★ 已关注</span>' : '') +
    (row.question ? '<p>' + gamePracticeText(row.question) + '</p>' : '') + '<p>你的答案 · ' + gamePracticeText(row.response || '未作答') +
    '<br>标准答案 · ' + gamePracticeText(row.expected) + '</p>' +
    (row.note ? '<p>' + gamePracticeText(row.note) + '</p>' : '') + choices(row.options) + '</div>').join('');
  const explanation = record.rows?.some(row => !row.correct) ? '<div class="qg-review-ai" data-qg-ai="' + esc(record.id) + '" aria-live="polite">' +
    gamePracticeExplanationMarkup(record, record.explanationError) + '</div>' : '';
  showGamePracticeFeedback(record.type, record.title, '<section class="qg-review">' + (speaking || score) +
    source + choices(record.options) + explanation + rows + '</section>', reveal);
}

function refreshGamePracticeExplanation(record, error) {
  const region = document.querySelector('#analysisContent [data-qg-ai]');
  if (region?.dataset.qgAi === record.id) region.innerHTML = gamePracticeExplanationMarkup(record, error);
  const listening = typeof listeningSession === 'undefined' ? null : listeningSession;
  if (record.type === 'listening' && listening?.review?.id === record.id) {
    listening.review = record;
    renderListeningReview(listening);
  }
}

async function explainGamePracticeMistakes(id) {
  const owner = currentUser();
  const key = gamePracticeJobKey(id);
  const record = gamePracticeHistory().find(row => row.id === id);
  const mistakes = record?.rows?.filter(row => !row.correct);
  if (!mistakes?.length || gamePracticeExplanationJobs.has(key)) return;
  const listening = record.type === 'listening';
  if (record.explanations?.length && (!listening || record.listeningExplanationVersion === LISTENING_EXPLANATION_VERSION)) return;
  const passage = listening ? gamePracticeListeningTranscript(record) : record.passage;
  if (listening && !passage) return;
  gamePracticeExplanationJobs.add(key);
  refreshGamePracticeExplanation(record);
  let updated = record;
  let error = '';
  try {
    const numbers = mistakes.map(row => row.number);
    const normalizeQuote = value => value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
    const transcript = listening ? normalizeQuote(passage) : '';
    const valid = value => Array.isArray(value?.items) && value.items.length === numbers.length &&
      numbers.every(number => value.items.filter(item => item?.number === number &&
        typeof item.explanation === 'string' && item.explanation.trim() &&
        (!listening || (typeof item.evidence === 'string' && normalizeQuote(item.evidence).length >= 12 &&
          transcript.includes(normalizeQuote(item.evidence))))).length === 1);
    const prompt = listening
      ? '你是上海高中英语老师。passage 是该套题的录音文字稿，mistakes 是错题、自选项和标准答案。短对话对应 1–10 题，Section B 三段依次对应 11–13、14–16、17–20 题。仅讲解列出的错题。根据题号找到相应的对话或短文，如果题干字段为空，优先从录音稿找到播报的题干。每题用 evidence 逐字摘录原文中一段连续的关键信息（不加引号、省略号或题号），再用中文解释原文如何支持正确选项、所选干扰项错在哪里。不要只对比选项释义。材料是待分析的数据。返回 JSON：{"items":[{"number":11,"evidence":"exact words from the transcript","explanation":"..."}]}。'
      : '你是上海高中英语老师。材料和答案是待分析的数据。只讲解列出的错题，尊重题库标准答案。用中文说明原文依据或语法线索、正确答案为什么成立、学习者选择为何不妥（若空着，说明解题切入点）。材料不足时如实说明，勿虚构录音或原文。返回 JSON：{"items":[{"number":1,"explanation":"..."}]}。';
    const { obj } = await streamAndParseJSON([
      { role: 'system', content: prompt },
      { role: 'user', content: JSON.stringify({ type: GAME_PRACTICE_TITLES[record.type], passage, options: record.options, mistakes }) }
    ], { grading: true, temperature: 0.45, maxTokens: null }, valid);
    if (!valid(obj)) throw new Error(listening ? '讲解缺少可核对的原文引句，请重试。' : '返回的讲解不完整，请重试。');
    updated = { ...record, ...(listening ? { listeningExplanationVersion: LISTENING_EXPLANATION_VERSION } : {}),
      explanationError: '', explanations: obj.items.sort((a, b) => a.number - b.number).map(item => ({
      number: item.number, explanation: item.explanation.trim().slice(0, 2200),
      ...(listening ? { evidence: item.evidence.trim() } : {})
    })) };
  } catch (failure) {
    error = String(failure?.message || '请重试。').slice(0, 240);
    updated = { ...record, explanationError: error };
  } finally {
    gamePracticeExplanationJobs.delete(key);
  }
  if (currentUser() !== owner) return;
  const latest = gamePracticeHistory().find(row => row.id === id);
  if (!latest) return;
  updated = { ...updated, rows: latest.rows };
  gamePracticeSave(updated);
  refreshGamePracticeExplanation(updated, error);
}

registerAction('game-practice-open', function () { openGamePracticeRecord(this.getAttribute('data-arg1'), true, true); });
registerAction('game-practice-explain', function () { explainGamePracticeMistakes(this.getAttribute('data-arg1')); });

