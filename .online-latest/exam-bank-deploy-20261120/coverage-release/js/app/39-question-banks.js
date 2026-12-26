/* ============================================================
   Unified question-bank browser and focused exam-game modules.
   Extracted from js/app/39-question-banks.js for beta exam practice.
============================================================ */
'use strict';

const QUESTION_BANK_META = {
  translate: { label: '翻译题库', icon: '🌐' }, writing: { label: '作文题库', icon: '✍️' },
  reading: { label: '阅读题库', icon: '📖' }, summary: { label: 'Summary 题库', icon: '📝' },
  cloze: { label: '完形题库', icon: '🧩' }, 'eleven-ten': { label: '11选10 题库', icon: '🔠' }, grammar: { label: '语法填空题库', icon: '✏️' },
  'six-four': { label: '六选四题库', icon: '🔀' }, listening: { label: '听力题库', icon: '🎧' },
  speaking: { label: '口语题库', icon: '🎙️' }, gaokao: { label: '高考真题卷', icon: '📚' }
};
const READING_TYPE_GROUPS = {
  A: ['How Libraries Serve a Changing Neighborhood', 'Food Waste Is a Problem of Coordination'],
  B: ['The Quiet Value of Repair', 'The Hidden Work Behind Reliable Public Transport'],
  C: ['How Cities Learn to Adapt', 'When a River Returns to the City']
};
let questionGameRecorder = null;
let questionGameAudioChunks = [];
let questionGameAudioBlob = null;
let listeningSession = null;
let questionGameRenderId = 0;
let pendingElevenTenBankItem = null;
const questionGameAudioCache = new Map();

function importedShanghaiExercises(type) {
  return window.SHANGHAI_PRACTICE_BANK?.[type] || [];
}

function renderImportedExamText(text) {
  return esc(text).replace(/\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g, (_, filename) =>
    '<img src="img/exam-assets/' + filename + '" alt="原卷配图" loading="lazy" style="display:block;max-width:100%;height:auto">');
}

const ELEVEN_TEN_STARTER = {
  id: 'eleven-ten:repair-cafe', category: '精选练习', title: 'A Repair Café Finds Its Place',
  detail: '社区修理咖啡馆 · 10 空', distractor: 'distribute',
  questions: [
    ['When the repair café first opened, its founders expected technical skill to be the main ____ to participation.', 'barrier'],
    ['Yet interviews ____ a less obvious concern: some neighbours were embarrassed to admit that they could not fix ordinary household objects.', 'revealed'],
    ['To ____ that concern, the volunteers began introducing themselves as learners as well as helpers.', 'address'],
    ['Instead of taking objects away to mend them in private, they ____ visitors in each step of the repair.', 'involved'],
    ['That change gradually ____ the relationship between the two groups.', 'transformed'],
    ['Visitors who had once waited in silence now felt confident enough to ____ possible causes of a fault.', 'suggest'],
    ['Even when an item could not be saved, the team would ____ what it had learned about the fault and share the record at its next meeting.', 'document'],
    ['The organisers also learned that a larger venue would not ____ improve access if it were harder to reach by bus.', 'necessarily'],
    ['They therefore chose to ____ the original venue and extend its opening hours instead.', 'retain'],
    ['In time, they judged success less by the number of repaired objects than by the ____ exchange of practical knowledge.', 'mutual']
  ].map(([sentence, answer]) => ({ sentence, answer, options: [answer] }))
};

function focusedBankGroups(type) {
  if (typeof READING_PREPARED_QUESTION_BANK === 'undefined') return [];
  const questions = READING_PREPARED_QUESTION_BANK.filter(item => item.type === type);
  const size = type === 'cloze' ? 20 : 10;
  return Array.from({ length: Math.floor(questions.length / size) }, (_, index) => ({
    id: type + ':set:' + index,
    category: '精选练习',
    title: type === 'cloze' ? 'Repairing a Community Garden' : '语法填空 · 第 ' + (index + 1) + ' 组',
    detail: size + ' 个作答点',
    questions: questions.slice(index * size, (index + 1) * size)
  }));
}

function questionGameBankControls(type, selectedId) {
  const entries = questionBankEntries(type);
  const selected = entries.find(item => item.id === selectedId) || entries[0];
  const categories = [...new Set(entries.map(item => item.category))];
  const group = entries.filter(item => item.category === selected?.category);
  const titleCounts = new Map();
  for (const item of group) titleCounts.set(item.title, (titleCounts.get(item.title) || 0) + 1);
  const titleIndexes = new Map();
  const titles = group.map(item => {
    const index = (titleIndexes.get(item.title) || 0) + 1;
    titleIndexes.set(item.title, index);
    return [item.id, titleCounts.get(item.title) > 1 ? item.title + ' · 第 ' + index + ' 套' : item.title];
  });
  const select = (label, action, options, value) => '<label>' + label + ' <select aria-label="' + label +
    '" data-action="' + action + '" data-qg-bank-type="' + type + '"' + (options.length ? '' : ' disabled') + '>' +
    (options.length ? options.map(([key, title]) => '<option value="' + esc(key) + '"' +
      (key === value ? ' selected' : '') + '>' + esc(title) + '</option>').join('') : '<option>暂无题目</option>') + '</select></label>';
  return '<div class="qg-bank-controls">' +
    select('题库来源', 'question-game-bank-source', categories.map(category => [category, category]), selected?.category) +
    select('选择题目', 'question-game-bank-item', titles, selected?.id) + '</div>';
}

function renderElevenTenBankControls() {
  const root = document.getElementById('clozeBankControls');
  if (root) root.innerHTML = questionGameBankControls('eleven-ten', getSetting('questionGameElevenTenSelection', null));
}

function nextElevenTenBankItem() {
  const entries = questionBankEntries('eleven-ten');
  const current = entries.find(item => item.id === getSetting('questionGameElevenTenSelection', '')) || entries[0];
  const group = entries.filter(item => item.category === current.category);
  if (group.length < 2) { toastMsg('该来源只有一组题，可切换来源或生成新题。'); return; }
  selectQuestionGameBankItem('eleven-ten', group[(group.indexOf(current) + 1) % group.length]);
}

function questionBankEntries(type) {
  if (type === 'translate') return Object.entries(TRANSLATION_BANK || {}).flatMap(([key, bank]) => (bank.items || []).map((item, index) => ({ id: key + ':' + index, category: bank.label || key, title: item.zh, detail: item.ref || '' })));
  const imported = importedShanghaiExercises(type);
  if (type === 'writing') return [...imported, ...(WRITING_TOPICS || []).map((title, index) => ({ id: 'writing:' + index, category: title.match(/^\[([^\]]+)\]/)?.[1] || '作文话题精选', title, detail: '点击后带入作文练习' }))];
  if (type === 'reading') return [...imported.map(item => ({ ...item, category: item.category + ' · ' + item.readingType + ' 篇' })),
    ...(typeof READING_PREPARED_ARTICLES === 'undefined' ? [] : READING_PREPARED_ARTICLES).map((article, index) => {
    const group = Object.keys(READING_TYPE_GROUPS).find(key => READING_TYPE_GROUPS[key].includes(article.title)) || 'C';
    return { id: 'reading:' + index, category: group + ' 类 · ' + ({ A: '生活信息', B: '实际应用', C: '学术论述' })[group], title: article.title, detail: article.paragraphs.join(' ').slice(0, 180) + '…' };
  })];
  if (type === 'summary') return summaryBankEntries().map(item => ({ id: item.id, category: item.category || item.sourceLabel || (item.year + ' ' + summaryTypeLabel(item.sourceType)), title: item.title, detail: item.taskPrompt || '上海高考概要写作 · 60 词以内' }));
  if (type === 'cloze' || type === 'grammar') return [...imported, ...focusedBankGroups(type)];
  if (type === 'speaking') return [...imported, ...[
    'Describe a place in your city that you would recommend to a visitor.',
    'Talk about a time you changed your mind after hearing someone else’s point of view.',
    'Do you think public libraries still matter? Give reasons and an example.'
  ].map((title, index) => ({ id: 'speaking:' + index, category: '高考 / IELTS 口语情景', title, detail: '录音作答 · 多模态模型评分' }))];
  const userItems = getSetting('questionBank:' + type, []);
  if (type === 'eleven-ten') return [...imported, ELEVEN_TEN_STARTER, ...(Array.isArray(userItems) ? userItems
    .filter(item => Array.isArray(item?.questions) && item.questions.length === 10 && item.distractor)
    .map(item => ({ ...item, category: item.category || '11选10 · 练习记录' })) : [])];
  if (type === 'listening') {
    const stored = Array.isArray(userItems) ? userItems.filter(isValidListeningExercise) : [];
    return [...imported.filter(paper => paper.audioFile), ...SHANGHAI_LISTENING_BANK, ...stored];
  }
  return [...imported, ...(Array.isArray(userItems) ? userItems.map(item => ({ ...item, category: item.category || 'AI 生成题库' })) : [])];
}

function saveQuestionBankEntry(type, item) {
  const existing = getSetting('questionBank:' + type, []);
  const rows = Array.isArray(existing) ? existing : [];
  const id = item.id || type + ':' + Date.now().toString(36);
  setSetting('questionBank:' + type, [{ ...item, id }, ...rows.filter(row => row.id !== id)].slice(0, 120));
  return id;
}

function renderQuestionBankMode() {
  const type = document.getElementById('bankModeSel')?.value || 'translate';
  if (type === 'translate') { renderTrBankPanel(); return; }
  if (type === 'gaokao') { loadGaokaoList(true); return; }
  const list = document.getElementById('gaokaoList');
  const detail = document.getElementById('gaokaoDetail');
  const category = document.getElementById('bankCatSel');
  const status = document.getElementById('bankStatusSel');
  const sort = document.getElementById('bankScoreSort');
  const search = document.getElementById('bankSearch');
  if (!list) return;
  if (detail) detail.style.display = 'none';
  list.style.display = 'block';
  const categories = [...new Set(questionBankEntries(type).map(item => item.category || '题目'))];
  if (category) {
    const previous = category.dataset.bankType === type ? category.value : 'all';
    category.innerHTML = '<option value="all">全部分类</option>' + categories.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
    category.dataset.bankType = type;
    category.value = categories.includes(previous) ? previous : 'all';
    category.disabled = false;
  }
  if (status) status.style.display = 'none';
  if (sort) sort.style.display = 'none';
  if (search) search.placeholder = '🔍 搜索' + (QUESTION_BANK_META[type]?.label || '题库') + '…';
  renderGenericQuestionBank(type);
}

function renderGenericQuestionBank(type) {
  const root = document.getElementById('gaokaoList');
  if (!root) return;
  const query = String(document.getElementById('bankSearch')?.value || '').trim().toLocaleLowerCase();
  const chosenCategory = document.getElementById('bankCatSel')?.value || 'all';
  const entries = questionBankEntries(type).filter(item => (chosenCategory === 'all' || item.category === chosenCategory) && (!query || (item.title + ' ' + item.category + ' ' + item.detail).toLocaleLowerCase().includes(query)));
  const meta = QUESTION_BANK_META[type] || { label: '题库', icon: '📚' };
  const groups = new Map();
  entries.forEach(item => groups.set(item.category || '题目', [...(groups.get(item.category || '题目') || []), item]));
  root.innerHTML = '<div class="qb-summary"><strong>' + esc(meta.icon + ' ' + meta.label) + '</strong><span>共 ' + entries.length + ' 题 · 按来源分类</span></div>' +
    (entries.length ? [...groups.entries()].map(([name, items]) => '<section class="qb-group"><h3>' + esc(name) + '<span>' + items.length + '</span></h3>' + items.map((item, index) => '<button class="qb-item" data-action="open-bank-item" data-arg1="' + esc(type) + '" data-arg2="' + esc(item.id) + '"><b>' + esc(item.title || '未命名题目') + '</b><small>' + esc(item.detail || '') + '</small></button>').join('') + '</section>').join('') : '<div class="empty qb-empty">该题型的本地题库暂时为空。可以进入对应 Game 专项生成练习，完成后题目会保存到这里。</div>');
}

function openBankItem(type, id) {
  const item = questionBankEntries(type).find(entry => String(entry.id) === String(id));
  if (!item) { toastMsg('没有找到这道题'); return; }
  if (type === 'translate') {
    const [key, rawIndex] = id.split(':');
    switchMode('translation');
    setTimeout(() => trSelectQuestion(key, Number(rawIndex)), 60);
  } else if (type === 'writing') {
    switchMode('writing');
    applyQuestionGameWritingItem(item);
  } else if (type === 'summary') {
    if (!isBetaSummaryEnabled()) { toastMsg('Summary 练习目前在 beta 版中提供，可从设置切换版本。'); return; }
    switchMode('game'); switchGameTab('summary');
    const select = document.getElementById('gsCategory');
    if (select) { const chosen = summaryBankEntries().find(row => row.id === id); if (chosen) { select.value = summaryCategoryKey(chosen); setSetting('gameSummaryRequestedId', id); summaryNextQuestion(); } }
  } else {
    switchMode('game');
    selectQuestionGameBankItem(type, item);
  }
}

function applyQuestionGameWritingItem(item) {
  setSetting('questionGameWritingSelection', item.id);
  pickWritingTopic(item.prompt || item.title);
  renderWritingBankControls();
}

function renderWritingBankControls() {
  const root = document.getElementById('writingBankControls');
  if (root) root.innerHTML = questionGameBankControls('writing', getSetting('questionGameWritingSelection', ''));
}

function selectQuestionGameBankItem(type, item) {
  if (type === 'writing') { applyQuestionGameWritingItem(item); return; }
  const game = { 'eleven-ten': 'cloze', cloze: 'cloze-practice', grammar: 'grammar-practice' }[type] || type;
  if (type === 'reading') setSetting('questionGameReadingSelection', item.id);
  if (type === 'cloze' || type === 'grammar') setSetting('questionGameFocused:' + type, item.id);
  if (type === 'eleven-ten') {
    setSetting('questionGameElevenTenSelection', item.id);
    pendingElevenTenBankItem = item;
    clState = null;
  }
  if (type === 'listening') setSetting('questionGameListeningSelection', item.id);
  if (type === 'six-four') setSetting('questionGameSixFour', item.id.startsWith('sh-exam:') ? { id: item.id } : item);
  if (type === 'speaking') setSetting('questionGameSpeakingSelection', item.id);
  switchGameTab(game);
}

function changeQuestionGameBank(select, bySource) {
  const type = select.dataset.qgBankType;
  const item = questionBankEntries(type).find(entry => (bySource ? entry.category : entry.id) === select.value);
  if (item) selectQuestionGameBankItem(type, item);
}

function startFocusedReadingGame(game, generate = false) {
  const root = document.getElementById('questionGameContent');
  if (!root) return;
  const type = game === 'reading' ? 'reading' : game === 'cloze-practice' ? 'cloze' : 'grammar';
  const renderId = ++questionGameRenderId;
  const entries = questionBankEntries(type);
  const selectedId = type === 'reading'
    ? getSetting('questionGameReadingSelection', '') || (getSetting('questionGameReadingIndex', null) == null ? '' : 'reading:' + getSetting('questionGameReadingIndex', 0))
    : getSetting('questionGameFocused:' + type, '');
  const item = entries.find(row => row.id === selectedId) || entries[0];
  const title = { reading: '📖 阅读理解', cloze: '🧩 完形填空', grammar: '✍️ 语法填空' }[type];
  const header = '<div class="qg-head"><div><h2>' + title + '</h2><p>' + esc(item?.title || '') +
    '</p></div></div>' + questionGameBankControls(type, item?.id);
  if (!item) { root.innerHTML = header + '<p class="qg-status">题库暂未载入。</p>'; return; }
  if (item.passage) {
    const passage = type === 'reading' ? '<article class="qg-passage reading-source-copy">' +
      item.passage.split('\n\n').map(paragraph => '<p>' + renderImportedExamText(paragraph) + '</p>').join('') + '</article>' : '';
    renderFocusedQuestions(root, header + passage, item.questions, type, item.title, item.passage);
    return;
  }
  if (type !== 'reading') {
    renderFocusedQuestions(root, header, item.questions, type, item.title);
    return;
  }
  const article = READING_PREPARED_ARTICLES[Number(item.id.split(':')[1])];
  const passage = '<article class="qg-passage reading-source-copy">' +
    article.paragraphs.map(paragraph => '<p>' + esc(paragraph) + '</p>').join('') + '</article>';
  const key = 'questionGameReading:' + item.id;
  const curated = item.id === 'reading:0' ? READING_PREPARED_QUESTION_BANK.filter(question => question.type === 'reading') : null;
  const saved = curated || getSetting(key, null);
  if (Array.isArray(saved) && saved.length === 5) {
    renderFocusedQuestions(root, header + passage, saved, type, item.title);
    return;
  }
  root.innerHTML = header + passage + '<button class="send-btn" data-action="question-game-new" data-arg1="reading"' +
    (generate ? ' disabled' : '') + '>' + (generate ? '出题中…' : '根据本文出题') +
    '</button><p class="qg-status" role="status"></p>';
  if (generate) generateFocusedReadingQuestions(root, header + passage, article, key, renderId);
}

async function generateFocusedReadingQuestions(root, header, article, key, renderId) {
  const isCurrent = () => renderId === questionGameRenderId && currentMode === 'game' && currentGameTab === 'reading';
  try {
    const prompt = 'Write five challenging Shanghai Gaokao reading-comprehension questions grounded in the given passage. Test inference, author purpose, reference, detail discrimination, and overall argument. Use four plausible choices and exactly one defensible answer. Return JSON: {"questions":[{"q":"...","options":["...","...","...","..."],"answer":0,"explanation":"Chinese explanation citing passage evidence"}]}.';
    const raw = await callAPI([{ role: 'system', content: prompt }, { role: 'user', content: article.title + '\n\n' + article.paragraphs.join('\n\n') }], { temperature: 0.25, maxTokens: null });
    const parsed = smartParseJSON(raw)?.questions;
    const rows = Array.isArray(parsed) ? parsed.map(readingNormalizeQuestion) : [];
    if (rows.length !== 5 || rows.some(row => !readingQuestionIsValid(row, 'reading') ||
      row.options.length !== 4 || !Number.isInteger(row.answer))) {
      throw new Error('未能生成完整且可判分的 5 道选择题');
    }
    if (!isCurrent()) return;
    setSetting(key, rows);
    renderFocusedQuestions(root, header, rows, 'reading', article.title);
  } catch (error) {
    if (!isCurrent()) return;
    const button = root.querySelector('[data-action="question-game-new"]');
    button.disabled = false;
    button.textContent = '重试出题';
    root.querySelector('.qg-status').textContent = error.message || '出题失败，请重试';
  }
}

function renderFocusedQuestions(root, header, questions, type, title, passage = '') {
  const inline = type !== 'reading';
  const controls = questions.map((question, index) => {
    const name = 'focused-answer-' + index;
    if (!inline) {
      const options = question.options.map((option, value) => '<label><input type="radio" name="' + name +
        '" value="' + value + '"><span>' + String.fromCharCode(65 + value) + '. ' + renderImportedExamText(option) + '</span></label>').join('');
      return '<fieldset class="qg-question"><legend>' + (index + 1) + '. ' + renderImportedExamText(question.q) + '</legend>' + options + '</fieldset>';
    }
    const number = '<span class="reading-gap-number">' + (index + 1) + '</span>';
    const input = type === 'grammar'
      ? '<input name="' + name + '" autocomplete="off" aria-label="第 ' + (index + 1) + ' 空">'
      : '<select name="' + name + '" aria-label="第 ' + (index + 1) + ' 空"><option value="">选择答案</option>' +
        question.options.map((option, value) => '<option value="' + value + '">' + esc(option) + '</option>').join('') + '</select>';
    const control = '<span class="reading-inline-control">' + number + input + '</span>';
    if (passage) return control;
    return esc(question.q).replace(/____|\((?=[^()]*[a-z])[^()]+\)/i, blank => control + (blank === '____' ? '' : ' ' + blank));
  });
  const body = passage && inline
    ? passage.split('\n\n').map(paragraph => '<p>' + renderImportedExamText(paragraph).replace(/\[(\d+)\]/g, (_, number) => controls[Number(number) - 1] || '') + '</p>').join('')
    : controls.join(inline ? (type === 'cloze' ? ' ' : '<br>') : '');
  root.innerHTML = header + (inline ? '<article class="qg-passage reading-inline-copy">' + body + '</article>' : body) +
    '<button class="send-btn" data-action="focused-reading-submit">提交答案</button><div id="qgFeedback" class="qg-feedback" aria-live="polite"></div>';
  root.focusedQuestions = { questions, type, title };
}

function submitFocusedReading() {
  const root = document.getElementById('questionGameContent');
  const exercise = root?.focusedQuestions;
  if (!exercise) return;
  const { questions, type, title } = exercise;
  const normalize = value => String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  let score = 0;
  const details = questions.map((item, index) => {
    const selected = root.querySelector('[name="focused-answer-' + index + '"]' + (type === 'reading' ? ':checked' : ''));
    const value = selected?.value;
    const correct = value && (type === 'grammar' ? String(item.answer).split(/[/|]/).some(answer => normalize(value) === normalize(answer)) : Number(value) === item.answer);
    if (correct) score++;
    const expected = item.options ? item.options[item.answer] : item.answer;
    return '<p>' + (correct ? '✅' : '❌') + ' ' + (index + 1) + '. ' + esc(expected) +
      (item.explanation ? ' · ' + esc(item.explanation) : '') + '</p>';
  });
  root.querySelector('#qgFeedback').innerHTML = '<strong>得分 ' + score + '/' + questions.length + '</strong>' + details.join('');
  if (!exercise.graded && type === 'reading' && score < questions.length && typeof addWeakPoint === 'function') {
    addWeakPoint('阅读理解', title, '返回原文定位证据，并辨析干扰项。');
  }
  exercise.graded = true;
}

async function questionGameNew(game) {
  if (game === 'reading') {
    startFocusedReadingGame(game, true);
    return;
  }
  if (game === 'six-four') {
    await renderQuestionGame(game, true);
    return;
  }
  if (game === 'speaking') {
    const rows = questionBankEntries('speaking');
    const current = rows.findIndex(item => item.id === getSetting('questionGameSpeakingSelection', ''));
    selectQuestionGameBankItem('speaking', rows[(current + 1) % rows.length]);
    return;
  }
  switchGameTab(game || currentGameTab);
}

function loadElevenTenBankItem(item) {
  if (!item || !Array.isArray(item.questions) || item.questions.length !== 10) { toastMsg('这组 11选10 题库记录不完整'); return; }
  clState = { questions: item.questions.map((question, index) => ({ ...question, sentence: question.sentence || '第 ' + (index + 1) + ' 空', showCorrect: false })),
    passage: item.passage, options: item.options, distractor: item.distractor, answers: item.answers || item.questions.map(question => question.answer) };
  clChoices = {};
  clRenderCandidates();
  clRenderQuestions();
}

function questionGamePrompt(game) {
  const prompts = {
    'six-four': 'Create one Shanghai Gaokao six-choose-four cohesion exercise. Return JSON only: {"passage":"English passage with exactly four numbered gaps [1]...[4] and enough context around each gap","options":["six complete English sentences"],"answers":[0,1,2,3],"explanations":["... four concise Chinese explanations"]}. The six options must be complete sentences, four fit the discourse logic and two are plausible distractors. Do not make the answer obvious through repeated words. 250-350 words.',
    listening: 'Create a complete Shanghai Gaokao-style English listening paper based on the actual paper structure: 20 questions total. Section A has 10 very short two-speaker conversations, one question each. Section B has two spoken passages with 3 questions each, followed by one longer two-speaker conversation with 4 questions. Return JSON only: {"format":"shanghai-gaokao-listening-v2","title":"...","audioSegments":[{"section":"A","transcript":"spoken dialogue only"},...],"questions":[{"section":"A","question":"...","options":["...","...","...","..."],"answer":0,"explanation":"..."}]}. audioSegments must contain exactly 13 transcripts in exam order: 10 short dialogues, passage 1, passage 2, long conversation. Transcripts are the ONLY text to be spoken. Never put questions, answer choices, A/B/C/D labels, answer keys, explanations, or test-taking instructions in audioSegments. Questions must be grounded in the corresponding transcript, have four plausible choices and one unambiguous answer; assess details, inference, purpose, attitude, main idea, and decisions. Use natural spoken English and realistic distractors. Keep short dialogues concise; make each passage/long dialogue substantial enough to support three/four questions.'
  };
  return prompts[game];
}

async function renderQuestionGame(game, generate = false) {
  const root = document.getElementById('questionGameContent');
  if (!root) return;
  stopListeningPlayer();
  const renderId = ++questionGameRenderId;
  if (game === 'speaking') { renderSpeakingGame(root); return; }
  if (game === 'listening') {
    const selectedId = getSetting('questionGameListeningSelection', null);
    const selected = questionBankEntries('listening').find(paper => paper.id === selectedId);
    renderListeningExercise(root, selected || questionBankEntries('listening')[0]);
    return;
  }
  const title = '🔀 六选四';
  const stored = getSetting('questionGameSixFour', null);
  const saved = stored?.passage ? stored : questionBankEntries(game).find(item => item.id === stored?.id) || questionBankEntries(game)[0];
  if (!generate && saved) {
    setSetting('questionGameSixFour', saved.id?.startsWith('sh-exam:') ? { id: saved.id } : saved);
    renderSixFourExercise(root, saved);
    return;
  }
  root.innerHTML = '<div class="qg-head"><div><h2>' + title + '</h2><p>上海高考专项训练</p></div>' +
    '<button class="send-btn" data-action="question-game-new" data-arg1="six-four"' + (generate ? ' disabled' : '') +
    '>AI 出题</button></div>' + questionGameBankControls(game, saved?.id) +
    '<div class="qg-status" role="status">' + (generate ? '正在生成题目…' : '题库暂无保存题组。') + '</div>';
  if (!generate) return;
  const isCurrent = () => renderId === questionGameRenderId && currentMode === 'game' && currentGameTab === game;
  try {
    const raw = await callAPI([{ role: 'system', content: questionGamePrompt(game) }, { role: 'user', content: 'Generate a new challenging exercise. Output valid JSON only.' }], { temperature: 0.55, maxTokens: null });
    const exercise = smartParseJSON(raw);
    if (!exercise?.passage || !Array.isArray(exercise.options) || exercise.options.length !== 6 ||
        !Array.isArray(exercise.answers) || exercise.answers.length !== 4 ||
        new Set(exercise.answers).size !== 4 || exercise.answers.some(answer => !Number.isInteger(answer) || answer < 0 || answer > 5) ||
        [1, 2, 3, 4].some(n => exercise.passage.split('[' + n + ']').length !== 2)) throw new Error('题目结构不完整');
    if (!isCurrent()) return;
    exercise.title = exercise.passage.slice(0, 80) + '…';
    exercise.category = '上海高考六选四 · AI 生成';
    exercise.detail = '4 空 · 已保存答案和解析';
    exercise.id = saveQuestionBankEntry('six-four', exercise);
    setSetting('questionGameSixFour', exercise);
    renderSixFourExercise(root, exercise);
  } catch (error) {
    if (!isCurrent()) return;
    root.querySelector('[data-action="question-game-new"]').disabled = false;
    root.querySelector('.qg-status')?.classList.add('qg-error');
    const status = root.querySelector('.qg-status');
    if (status) status.textContent = '生成失败：' + (error.message || '请稍后重试');
  }
}

function listeningAudioText(exercise) {
  if (Array.isArray(exercise?.audioSegments)) return exercise.audioSegments.map(segment => String(segment?.transcript || '').trim()).filter(Boolean).join('\n\n');
  return String(exercise?.script || '').trim();
}

function isValidListeningExercise(exercise) {
  if (!exercise || typeof exercise !== 'object') return false;
  if (exercise.format === 'shanghai-gaokao-listening-original') return SHANGHAI_LISTENING_BANK.some(paper => paper.id === exercise.id);
  if (exercise.format !== 'shanghai-gaokao-listening-v2' || !Array.isArray(exercise.audioSegments) || exercise.audioSegments.length !== 13) return false;
  if (!Array.isArray(exercise.questions) || exercise.questions.length !== 20) return false;
  const expectedSections = [...Array(10).fill('A'), 'B', 'B', 'B'];
  if (exercise.audioSegments.some((segment, index) => !segment || segment.section !== expectedSections[index] || typeof segment.transcript !== 'string' || segment.transcript.trim().length < 12)) return false;
  if (exercise.questions.some((question, index) => !question || question.section !== (index < 10 ? 'A' : 'B') ||
    typeof question.question !== 'string' || !question.question.trim() || !Array.isArray(question.options) || question.options.length !== 4 ||
    question.options.some(option => typeof option !== 'string' || !option.trim()) || !Number.isInteger(question.answer) || question.answer < 0 || question.answer > 3)) return false;
  const script = listeningAudioText(exercise);
  const spokenText = listeningSpeechText(exercise);
  if (spokenText.length < 80 || spokenText.length > 4900) return false;
  if (/(?:^|\n)\s*(?:questions?\b\s*[:\d.]|Q\s*\d*[:.]|[A-D][).]\s*|[A-D][:：]\s+|options?\s*[:：]|(?:answer(?: key)?|答案|explanation)\s*[:：])/im.test(script)) return false;
  const standaloneLines = new Set(script.split(/\n/).map(line => line.trim().toLowerCase()));
  return !exercise.questions.some(question => standaloneLines.has(question.question.trim().toLowerCase()) ||
    question.options.every(option => standaloneLines.has(option.trim().toLowerCase())));
}

function listeningSpeechText(exercise) {
  return listeningAudioText(exercise).replace(/^[ \t]*(?:M|W|speaker[ \t]+[12]|man|woman|narrator)\s*:\s*/gim, '');
}

function renderSixFourExercise(root, exercise) {
  root.sixFourExercise = exercise;
  let html = '<div class="qg-head"><div><h2>🔀 六选四</h2><p>选出四个能衔接上下文的完整句子</p></div><button class="send-btn" data-action="question-game-new" data-arg1="six-four">换一题</button></div><article class="qg-passage">' + esc(exercise.passage).replace(/\[(\d)\]/g, '<label class="qg-gap">($1)<select data-six-gap="$1"><option value="">选择句子</option>' + exercise.options.map((_, index) => '<option value="' + index + '">' + String.fromCharCode(65 + index) + '</option>').join('') + '</select></label>') + '</article><ol class="qg-option-list">' + exercise.options.map((option, index) => '<li><b>' + String.fromCharCode(65 + index) + '</b>' + esc(option) + '</li>').join('') + '</ol><button class="send-btn" data-action="six-four-submit">提交答案</button><div id="qgFeedback" class="qg-feedback"></div>';
  root.innerHTML = html.replace('</div><article', '</div>' + questionGameBankControls('six-four', exercise.id) + '<article');
}

function submitSixFour() {
  const exercise = document.getElementById('questionGameContent')?.sixFourExercise;
  if (!exercise) return;
  const selected = [...document.querySelectorAll('[data-six-gap]')].map(select => select.value === '' ? -1 : Number(select.value));
  const correct = Array.isArray(exercise?.answers) ? exercise.answers : [];
  const matches = selected.map((answer, index) => answer === correct[index]);
  const score = matches.filter(Boolean).length;
  const feedback = document.getElementById('qgFeedback');
  if (feedback) feedback.innerHTML = '<strong>得分 ' + score + '/4</strong>' + correct.map((choice, index) => '<p>' + (matches[index] ? '✅' : '❌') + ' 第 ' + (index + 1) + ' 空：' + esc(exercise.explanations?.[index] || exercise.options[choice]) + '</p>').join('');
  if (score < 4 && typeof addWeakPoint === 'function') addWeakPoint('六选四', exercise.passage.slice(0, 100), '分析空前空后的指代、逻辑关系和段落功能。');
}

function renderListeningExercise(root, exercise) {
  stopListeningPlayer();
  const original = exercise.format === 'shanghai-gaokao-listening-original';
  const headings = { 0: 'Section A · 短对话', 10: 'Section B · 短文一', 13: 'Section B · 短文二', 16: 'Section B · 长对话' };
  const questions = exercise.questions.map((item, index) => {
    const heading = item.section && headings[index] ? '<h3>' + headings[index] + '</h3>' : '';
    const label = original ? '第 ' + (index + 1) + ' 题' : (index + 1) + '. ' + item.question;
    const options = item.options.map((option, choice) =>
      '<label><input type="radio" name="listen-' + index + '" value="' + choice + '"><span>' +
      String.fromCharCode(65 + choice) + '. ' + esc(option) + '</span></label>').join('');
    return heading + '<fieldset class="qg-question"><legend>' + esc(label) + '</legend>' + options + '</fieldset>';
  }).join('');
  const rates = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  root.innerHTML = `<div class="qg-head">
    <div><h2>🎧 听力理解</h2><p>${esc(exercise.title || '听力专项')} · ${exercise.questions.length} 题${original ? ' / 25 分' : ' · AI 练习'}</p></div>
    <div class="qg-listening-sources">${original ? '' : '<button type="button" class="send-btn" data-action="listening-original">高考真题</button>'}
      <button type="button" class="send-btn" data-action="listening-generate">AI 出题</button></div>
  </div>
  ${questionGameBankControls('listening', exercise.id)}
  <section class="qg-listening-player" aria-label="听力播放器">
    <div class="qg-listening-controls">
      <button type="button" class="send-btn qg-play-audio" data-action="listening-toggle" aria-label="播放听力">▶ 播放</button>
      <div class="qg-listening-jump"><button type="button" data-action="listening-jump" data-argc="1" data-arg1="-10" aria-label="后退 10 秒" disabled>↶ 10 秒</button>
      <button type="button" data-action="listening-jump" data-argc="1" data-arg1="10" aria-label="前进 10 秒" disabled>10 秒 ↷</button></div>
      <label>倍速 <select data-listening-rate aria-label="播放倍速">${rates.map(rate => '<option value="' + rate + '">' + rate + '×</option>').join('')}</select></label>
      <label class="qg-listening-volume">音量 <input type="range" min="0" max="1" value="0.8" step="0.01" data-listening-volume aria-label="听力音量"></label>
    </div>
    <div class="qg-listening-progress"><span data-listening-current>0:00</span><input type="range" min="0" max="1000" value="0" step="1" data-listening-seek aria-label="听力播放进度" disabled><span data-listening-duration>--:--</span></div>
    <div class="qg-listening-status" data-listening-status role="status">${original ? '配套录音 · 题干随录音播放' : 'ElevenLabs 合成 · 播放对话和短文'}</div>
    <audio data-listening-audio preload="${original ? 'metadata' : 'none'}" hidden></audio>
  </section>
  <div class="qg-listen-questions">${questions}</div>
  <button type="button" class="send-btn" data-action="listening-submit">提交答案</button>
  <div id="qgFeedback" class="qg-feedback" aria-live="polite"></div>`;
  const session = {
    root, exercise, original,
    audio: root.querySelector('[data-listening-audio]'),
    controller: new AbortController(),
    loading: false, error: '', url: '', started: false
  };
  listeningSession = session;
  bindListeningControls(session);
  if (original) session.audio.src = exercise.audioFile;
}

function stopListeningPlayer() {
  if (!listeningSession) return;
  const session = listeningSession;
  listeningSession = null;
  session.controller.abort();
  AudioManager.releasePlayer(session.audio);
  session.audio.pause();
  session.audio.removeAttribute('src');
  session.audio.load();
  if (session.url) URL.revokeObjectURL(session.url);
}

async function getListeningAudio(session) {
  const text = listeningSpeechText(session.exercise);
  const cacheKey = ELEVEN_VOICE_ID + ':' + ELEVEN_MODEL + ':' + text;
  const cached = questionGameAudioCache.get(cacheKey);
  if (cached) return cached;
  const response = await fetch((BACKEND_URL || '') + '/api/proxy/tts/' + ELEVEN_VOICE_ID, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ text, model_id: ELEVEN_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(45000)])
  });
  if (!response.ok) throw new Error('语音生成失败（HTTP ' + response.status + '）');
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith('audio/')) throw new Error('语音服务没有返回可播放的音频');
  if (questionGameAudioCache.size >= 6) questionGameAudioCache.delete(questionGameAudioCache.keys().next().value);
  questionGameAudioCache.set(cacheKey, blob);
  return blob;
}

async function toggleListeningPlayback() {
  const session = listeningSession;
  if (!session || session.loading) return;
  const { audio } = session;
  if (!audio.paused) { audio.pause(); return; }
  session.error = '';
  try {
    if (!session.original && !session.url) {
      session.loading = true;
      syncListeningPlayer(session);
      const blob = await getListeningAudio(session);
      if (listeningSession !== session) return;
      session.url = URL.createObjectURL(blob);
      audio.src = session.url;
    }
    if (audio.error && session.original) audio.load();
    if (audio.ended) audio.currentTime = 0;
    AudioManager.claimPlayer(audio);
    await audio.play();
  } catch (error) {
    AudioManager.releasePlayer(audio);
    if (listeningSession !== session) return;
    session.error = error.name === 'TimeoutError' ? '语音生成超时，请重试'
      : error.name === 'NotAllowedError' ? '音频已准备好，请再点一次播放'
        : session.error || error.message || '听力暂时无法播放';
  } finally {
    session.loading = false;
    syncListeningPlayer(session);
  }
}

function bindListeningControls(session) {
  const { root, audio, controller } = session;
  const seek = root.querySelector('[data-listening-seek]');
  const volume = root.querySelector('[data-listening-volume]');
  const rate = root.querySelector('[data-listening-rate]');
  const listen = { signal: controller.signal };
  volume.value = getSetting('listeningVolume', 0.8);
  const savedRate = String(getSetting('listeningRate', 1));
  rate.value = [...rate.options].some(option => option.value === savedRate) ? savedRate : '1';
  audio.volume = Number(volume.value);
  audio.defaultPlaybackRate = audio.playbackRate = Number(rate.value);
  seek.addEventListener('input', () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value) / 1000 * audio.duration;
    syncListeningPlayer(session);
  }, listen);
  volume.addEventListener('input', () => { audio.volume = Number(volume.value); }, listen);
  volume.addEventListener('change', () => setSetting('listeningVolume', Number(volume.value)), listen);
  rate.addEventListener('change', () => {
    audio.defaultPlaybackRate = audio.playbackRate = Number(rate.value);
    setSetting('listeningRate', audio.playbackRate);
  }, listen);
  for (const event of ['loadedmetadata', 'timeupdate', 'seeked', 'durationchange', 'waiting']) {
    audio.addEventListener(event, () => syncListeningPlayer(session), listen);
  }
  audio.addEventListener('playing', () => {
    session.started = true;
    syncListeningPlayer(session);
  }, listen);
  for (const event of ['pause', 'ended', 'error']) {
    audio.addEventListener(event, () => {
      if (event === 'pause' && !audio.paused) return;
      AudioManager.releasePlayer(audio);
      if (event === 'error') {
        session.error = '录音加载失败，请重试';
        if (session.url) { URL.revokeObjectURL(session.url); session.url = ''; }
      }
      syncListeningPlayer(session);
    }, listen);
  }
  syncListeningPlayer(session);
}

function jumpListeningAudio(seconds) {
  const audio = listeningSession?.audio;
  const delta = Number(seconds);
  if (audio && Number.isFinite(audio.duration) && Number.isFinite(delta)) {
    audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
    syncListeningPlayer(listeningSession);
  }
}

function syncListeningPlayer(session) {
  if (!session || listeningSession !== session) return;
  const { root, audio } = session;
  const button = root.querySelector('.qg-play-audio');
  const seek = root.querySelector('[data-listening-seek]');
  const current = root.querySelector('[data-listening-current]');
  const duration = root.querySelector('[data-listening-duration]');
  const status = root.querySelector('[data-listening-status]');
  const format = value => Number.isFinite(value) && value >= 0 ? Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0') : '--:--';
  const playing = !audio.paused && !audio.ended;
  const ready = Number.isFinite(audio.duration) && audio.duration > 0;
  const label = session.loading ? '正在生成语音…' : playing ? '暂停' : audio.ended ? '重播' : session.error ? '重试播放' : session.started ? '继续' : '播放';
  button.disabled = session.loading;
  button.textContent = (playing ? '⏸ ' : '▶ ') + label;
  button.setAttribute('aria-label', label + '听力');
  current.textContent = format(audio.currentTime);
  duration.textContent = format(audio.duration);
  seek.disabled = !ready;
  if (ready) seek.value = String(Math.round(audio.currentTime / audio.duration * 1000));
  root.querySelectorAll('[data-action="listening-jump"]').forEach(control => { control.disabled = !ready; });
  status.textContent = session.error || (session.loading ? '正在准备音频' : audio.ended ? '播放结束'
    : playing ? (audio.readyState < 3 ? '缓冲中…' : '播放中') : session.started ? '已暂停'
      : session.original ? '配套录音 · 题干随录音播放' : 'ElevenLabs 合成 · 播放对话和短文');
}

async function generateListeningExercise() {
  const session = listeningSession;
  if (!session) return;
  const button = session.root.querySelector('[data-action="listening-generate"]');
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = '出题中…';
  try {
    const raw = await callAPI([{ role: 'system', content: questionGamePrompt('listening') },
      { role: 'user', content: 'Generate the complete practice set. Keep the 13 transcripts together under 4,800 characters.' }],
    { temperature: 0.55, maxTokens: null });
    const exercise = smartParseJSON(raw);
    if (exercise?.format !== 'shanghai-gaokao-listening-v2' || !isValidListeningExercise(exercise)) {
      throw new Error('音频原文或题组结构不完整，请重新出题');
    }
    if (listeningSession !== session) return;
    exercise.category = '上海高考听力 · AI 生成';
    exercise.detail = '20 题 · 对话和短文';
    exercise.id = saveQuestionBankEntry('listening', exercise);
    setSetting('questionGameListeningSelection', exercise.id);
    renderListeningExercise(session.root, exercise);
  } catch (error) {
    if (listeningSession === session) toastMsg(error.message || '生成失败，请重试');
  } finally {
    button.disabled = false;
    button.textContent = 'AI 出题';
  }
}

function submitListening() {
  const session = listeningSession;
  if (!session) return;
  const { exercise, root } = session;
  const selected = exercise.questions.map((_, index) => root.querySelector('input[name="listen-' + index + '"]:checked'));
  const missing = selected.findIndex(option => !option);
  if (missing !== -1) {
    toastMsg('还有 ' + selected.filter(option => !option).length + ' 题未作答');
    root.querySelector('input[name="listen-' + missing + '"]')?.focus();
    return;
  }
  let score = 0;
  let points = 0;
  const rows = exercise.questions.map((question, index) => {
    const ok = Number(selected[index].value) === question.answer;
    if (ok) { score++; points += question.points || 1; }
    const answer = String.fromCharCode(65 + question.answer) + '. ' + question.options[question.answer];
    return '<p><strong>' + (ok ? '✅' : '❌') + ' ' + (index + 1) + '. ' + esc(question.question) + '</strong><br>' +
      esc(answer) + (question.explanation ? '<br>' + esc(question.explanation) : '') + '</p>';
  });
  const feedback = root.querySelector('#qgFeedback');
  const transcript = listeningAudioText(exercise).split('\n\n').map(paragraph => '<p>' + esc(paragraph) + '</p>').join('');
  feedback.innerHTML = '<strong>答对 ' + score + '/' + exercise.questions.length + (session.original ? ' · 得分 ' + points + '/25' : '') +
    '</strong><details class="qg-listening-transcript"><summary>查看听力原文</summary>' + transcript + '</details>' + rows.join('');
  if (!session.graded && score < exercise.questions.length && typeof addWeakPoint === 'function') {
    addWeakPoint('英语听力', exercise.title || '听力练习', '复听原文并辨析干扰项。');
  }
  session.graded = true;
}

function renderSpeakingGame(root) {
  if (questionGameRecorder?.state === 'recording') questionGameRecorder.stop();
  questionGameAudioBlob = null;
  const scenarios = questionBankEntries('speaking');
  const selectedId = getSetting('questionGameSpeakingSelection', '');
  const legacyTitle = getSetting('questionGameSpeakingPrompt', '');
  const selected = scenarios.find(item => item.id === selectedId)
    || scenarios.find(item => item.title === legacyTitle) || scenarios[0];
  const scenario = selected.prompt || selected.title;
  setSetting('questionGameSpeakingSelection', selected.id);
  root.innerHTML = '<div class="qg-head"><div><h2>🎙️ 口语表达</h2><p>录制回答后，由多模态模型从内容、表达、语法和发音可懂度反馈</p></div><button class="send-btn" data-action="question-game-new" data-arg1="speaking">换题</button></div><article class="qg-speaking-prompt">' + esc(scenario) + '</article><div class="qg-record-row"><button class="send-btn" data-action="speaking-record">🎙️ 开始录音</button><span id="speakingRecordStatus">录音建议 30–90 秒</span></div><audio id="speakingPreview" controls hidden></audio><div class="qg-speech-fallback"><label for="speakingTranscript">也可以直接粘贴转写文本</label><textarea id="speakingTranscript" rows="5" placeholder="如果浏览器不支持录音，可在这里输入你的口语稿"></textarea></div><button class="send-btn" data-action="speaking-grade">AI 多模态评分</button><div id="qgFeedback" class="qg-feedback"></div>';
  root.querySelector('.qg-head').insertAdjacentHTML('afterend', questionGameBankControls('speaking', selected.id));
  if (selected.prompt) {
    root.querySelector('.qg-speaking-prompt').innerHTML = renderImportedExamText(scenario);
  }
  if (selected.recordings?.length) {
    const recordings = selected.recordings.map(recording =>
      '<div><label>' + esc(recording.label) + '<br><audio controls preload="none" src="' +
      esc(recording.file) + '"></audio></label></div>').join('');
    root.querySelector('.qg-speaking-prompt').insertAdjacentHTML('afterend',
      '<details class="qg-speaking-prompt"' + (selected.needsPromptAudio ? ' open' : '') +
      '><summary>原卷录音</summary>' + recordings + '</details>');
  } else if (selected.needsPromptAudio) {
    root.querySelector('.qg-speaking-prompt').insertAdjacentHTML('afterend',
      '<p class="muted">这道听说题缺少对应的原卷录音，请选其他题练习。</p>');
  }
}

async function toggleSpeakingRecording() {
  const button = document.querySelector('[data-action="speaking-record"]');
  const status = document.getElementById('speakingRecordStatus');
  if (questionGameRecorder?.state === 'recording') { questionGameRecorder.stop(); if (button) button.textContent = '🎙️ 重新录制'; return; }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { if (status) status.textContent = '当前浏览器不支持录音，请使用下方文字稿'; return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    questionGameAudioChunks = [];
    questionGameRecorder = new MediaRecorder(stream);
    questionGameRecorder.ondataavailable = event => { if (event.data?.size) questionGameAudioChunks.push(event.data); };
    questionGameRecorder.onstop = () => {
      questionGameAudioBlob = new Blob(questionGameAudioChunks, { type: questionGameRecorder.mimeType || 'audio/webm' });
      stream.getTracks().forEach(track => track.stop());
      const preview = document.getElementById('speakingPreview');
      if (preview) { preview.src = URL.createObjectURL(questionGameAudioBlob); preview.hidden = false; }
      if (status) status.textContent = '录音已完成 · ' + Math.ceil(questionGameAudioBlob.size / 1024) + ' KB';
    };
    questionGameRecorder.start();
    if (button) button.textContent = '⏹️ 停止录音';
    if (status) status.textContent = '正在录音…完成后点击停止';
  } catch (error) { if (status) status.textContent = '无法访问麦克风：' + error.message; }
}

async function gradeSpeakingResponse() {
  const feedback = document.getElementById('qgFeedback');
  const transcript = document.getElementById('speakingTranscript')?.value.trim() || '';
  if (!questionGameAudioBlob && !transcript) { toastMsg('请先录音或填写口语稿'); return; }
  if (feedback) feedback.innerHTML = '<span class="muted">AI 正在分析回答…</span>';
  try {
    const question = document.querySelector('.qg-speaking-prompt')?.textContent || '';
    const prompt = 'You are an IELTS/Shanghai Gaokao speaking examiner. Evaluate relevance, development, fluency, grammar, vocabulary and (when audio is supplied) intelligibility/pronunciation. Return JSON only: {"overall":0,"content":0,"fluency":0,"grammar":0,"vocabulary":0,"pronunciation":0,"strengths":[],"improvements":[],"transcript":"..."}. Scores are 0-10; do not claim pronunciation findings when only text is supplied. Give concrete Chinese feedback.';
    const content = [{ type: 'text', text: 'Prompt: ' + question + '\nTranscript, if available: ' + (transcript || '(listen to the attached response)') }];
    if (questionGameAudioBlob) {
      if (questionGameAudioBlob.size > 12 * 1024 * 1024) throw new Error('录音超过 12 MB，请缩短后重录');
      const wav = await questionGameToWav(questionGameAudioBlob);
      if (wav.size > 12 * 1024 * 1024) throw new Error('转换后的录音超过 12 MB，请缩短回答');
      const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = reject; reader.readAsDataURL(wav); });
      content.push({ type: 'input_audio', input_audio: { data, format: 'wav' } });
    }
    const raw = await callAPI([{ role: 'system', content: prompt }, { role: 'user', content }], { vision: true, temperature: 0.25, maxTokens: null });
    const grade = smartParseJSON(raw);
    if (!grade || !Number.isFinite(Number(grade.overall))) throw new Error('模型返回的评分格式不完整');
    if (feedback) feedback.innerHTML = '<div class="qg-score">' + Math.max(0, Math.min(10, Number(grade.overall))) + '<small>/10</small></div>' + [['content','内容'],['fluency','流利度'],['grammar','语法'],['vocabulary','词汇'],['pronunciation','发音可懂度']].map(([key, label]) => '<p><b>' + label + '</b> ' + esc(String(grade[key] ?? '—')) + '/10</p>').join('') + '<h3>做得好的地方</h3><ul>' + (grade.strengths || []).map(item => '<li>' + esc(item) + '</li>').join('') + '</ul><h3>下一步可以改进</h3><ul>' + (grade.improvements || []).map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>' + (grade.transcript ? '<details><summary>模型识别文本</summary><p>' + esc(grade.transcript) + '</p></details>' : '');
  } catch (error) { if (feedback) feedback.innerHTML = '<p class="qg-error">评分失败：' + esc(error.message || '请重试') + '</p>'; }
}

async function questionGameToWav(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('此浏览器无法解码录音音频');
  const context = new AudioCtx();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const sampleRate = audio.sampleRate;
    const length = audio.length;
    const mono = new Float32Array(length);
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const samples = audio.getChannelData(channel);
      for (let index = 0; index < length; index++) mono[index] += samples[index] / audio.numberOfChannels;
    }
    const bytes = new ArrayBuffer(44 + length * 2);
    const view = new DataView(bytes);
    const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    write(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); write(8, 'WAVE'); write(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, length * 2, true);
    for (let index = 0; index < length; index++) {
      const sample = Math.max(-1, Math.min(1, mono[index]));
      view.setInt16(44 + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([bytes], { type: 'audio/wav' });
  } finally { await context.close(); }
}

registerAction('open-bank-item', function () { openBankItem(this.getAttribute('data-arg1'), this.getAttribute('data-arg2')); });
registerAction('question-game-bank-source', function (event) { if (event.type === 'change') changeQuestionGameBank(this, true); });
registerAction('question-game-bank-item', function (event) { if (event.type === 'change') changeQuestionGameBank(this, false); });
registerAction('question-game-new', function () { questionGameNew(this.getAttribute('data-arg1')); });
registerAction('six-four-submit', function () { submitSixFour(); });
registerAction('listening-toggle', function () { toggleListeningPlayback(); });
registerAction('listening-jump', (_event, seconds) => jumpListeningAudio(seconds));
registerAction('listening-generate', function () { generateListeningExercise(); });
registerAction('listening-original', function () {
  if (!listeningSession) return;
  setSetting('questionGameListeningSelection', null);
  renderListeningExercise(listeningSession.root, SHANGHAI_LISTENING_BANK[0]);
});
registerAction('listening-submit', function () { submitListening(); });
registerAction('speaking-record', function () { toggleSpeakingRecording(); });
registerAction('speaking-grade', function () { gradeSpeakingResponse(); });
registerAction('focused-reading-submit', function () { submitFocusedReading(); });

// Restore translation/GAOKAO controls when switching away from a focused bank.
const originalRenderTranslationBankPanel = renderTrBankPanel;
renderTrBankPanel = function () {
  ['bankStatusSel', 'bankScoreSort'].forEach(id => { const element = document.getElementById(id); if (element) element.style.display = ''; });
  const search = document.getElementById('bankSearch');
  if (search) search.placeholder = '🔍 搜索题目…';
  return originalRenderTranslationBankPanel();
};
