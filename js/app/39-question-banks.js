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
let listeningSession = null;
let questionGameRenderId = 0;
let pendingElevenTenBankItem = null;
const questionGameAudioCache = new Map();

function importedShanghaiExercises(type) {
  return window.SHANGHAI_PRACTICE_BANK?.[type] || [];
}

function findImportedWritingPrompt(topic) {
  return importedShanghaiExercises('writing').find(item => item.prompt === String(topic || '').trim());
}

function restoreImportedWritingPrompt(topic, bankId) {
  const bank = importedShanghaiExercises('writing');
  if (bankId) return bank.find(item => item.id === bankId)?.prompt || topic;
  // Earlier drafts may contain flattened cells or the incomplete table-based prompt.
  if (/收到外国朋友 Bill? 的邮件[\s\S]*?推荐其中一门课程[\s\S]*?课程名称[\s\S]*?汉语听说[\s\S]*?汉语读写/.test(topic || '')) {
    return bank.find(item => item.id === 'sh-exam:writing:b60c1ed0e6eb63f9')?.prompt || topic;
  }
  return topic;
}

const EXAM_IMAGE_MARKER = /\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g;

function renderImportedExamText(text, rich = false) {
  const inline = value => esc(value)
    .replace(/\[\[exam-u:([^\[\]\r\n]{1,500})\]\]/g, '<u>$1</u>')
    .replace(EXAM_IMAGE_MARKER, (_, filename) =>
      '<img src="img/exam-assets/' + filename + '" alt="原卷配图" class="exam-figure" decoding="async">');
  if (!rich) return inline(text);
  return String(text || '').split(/\r?\n/).map(line => {
    if (line.startsWith('[[exam-table:') && line.endsWith(']]')) {
      try {
        const rows = JSON.parse(line.slice(13, -2));
        if (Array.isArray(rows) && rows.length && rows.every(row => Array.isArray(row) && row.every(cell => typeof cell === 'string'))) {
          return '<div class="exam-table-scroll"><table><tbody>' + rows.map((row, i) => '<tr>' + row.map((cell, j) => {
            const tag = i && j ? 'td' : 'th';
            return '<' + tag + (i === 0 ? ' scope="col"' : j === 0 ? ' scope="row"' : '') + '>' + inline(cell) + '</' + tag + '>';
          }).join('') + '</tr>').join('') + '</tbody></table></div>';
        }
      } catch (_) {}
    }
    return line ? '<div>' + inline(line) + '</div>' : '<br>';
  }).join('');
}

async function importedExamImageUrls(text) {
  const files = new Set(Array.from(String(text).matchAll(EXAM_IMAGE_MARKER), match => match[1]));
  return Promise.all([...files].map(async file => {
    const response = await fetch('img/exam-assets/' + file);
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
      throw new Error('题目配图加载失败，请重试。');
    }
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('无法读取题目配图，请重试。'));
      reader.readAsDataURL(blob);
    });
  }));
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

function questionGameBankSelects(type, entries, selectedId, custom) {
  const selected = entries.find(item => item.id === selectedId) || (custom || type === 'six-four' ? null : entries[0]);
  const category = selected?.category || (!custom ? entries[0]?.category : '') || '';
  const categories = [...new Set(entries.map(item => item.category))];
  const group = entries.filter(item => item.category === category);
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
  if (custom) titles.unshift(['', '自定义题目']);
  else if (type === 'six-four' && !selected && group.length) titles.unshift(['', '选择一题']);
  const sources = categories.map(category => [category, category]);
  if (custom) sources.unshift(['', '自定义题目']);
  return select('题库来源', 'question-game-bank-source', sources, category) +
    select('选择题目', 'question-game-bank-item', titles, selected?.id || '');
}

function questionGamePracticeEntries(type, source = questionBankEntries(type)) {
  let entries = type === 'six-four' ? sixFourBankCandidates(source) : source;
  const query = String(getSetting('qgBankRegex:' + type, '') || '');
  const terms = typeof questionBankSearchTerms === 'function' ? questionBankSearchTerms(query) : [];
  if (terms.error) return [];
  if (terms.length && typeof questionBankMatches === 'function') entries = entries.filter(item => questionBankMatches(terms,
    item.title, item.category, item.detail, item.paperTitle, item.sourceLabel, item.year,
    item.prompt, item.taskPrompt, item.passage, item.paragraphs, item.script, item.options,
    ...(Array.isArray(item.questions) ? item.questions.flatMap(q => [q?.q, q?.question, q?.sentence]) : [])));
  if (type === 'six-four' || type === 'writing' || typeof gamePracticeHistory !== 'function') return entries;
  const mode = getSetting('qgBankRange:' + type, 'all');
  if (!['new', 'old'].includes(mode)) return entries;
  const seen = new Set(gamePracticeHistory().filter(row => row.type === type && row.exerciseId).map(row => row.exerciseId));
  return entries.filter(item => mode === 'old' ? seen.has(item.id) : !seen.has(item.id));
}

function questionGameOrder(type) {
  const saved = getSetting('qgQuestionOrder:' + type, null);
  if (saved === 'random' || saved === 'sequential') return saved;
  if (type === 'six-four' && getSetting('qgSixRandom', false)) return 'random';
  return 'random';
}

function questionGameSelectionTools(type) {
  if (typeof betaPracticeEnabled !== 'function' || !betaPracticeEnabled() || type === 'speaking') return '';
  const order = questionGameOrder(type);
  const ranges = ['reading', 'cloze', 'grammar', 'eleven-ten', 'listening'].includes(type)
    ? '<label>题目范围 <select data-action="question-game-range" data-qg-bank-type="' + type + '" aria-label="题目范围">' +
      [['all', '全部题目'], ['new', '只做未做过'], ['old', '只做做过的']].map(([value, label]) => '<option value="' + value + '"' + (getSetting('qgBankRange:' + type, 'all') === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>' : '';
  const error = typeof questionBankSearchTerms === 'function'
    ? questionBankSearchTerms(getSetting('qgBankRegex:' + type, '')).error : '';
  return '<div class="qg-selection-tools" data-qg-tools="' + type + '">' +
    '<label>题目筛选 <input type="search" maxlength="200" data-action="question-game-filter" data-qg-bank-type="' + type + '" value="' + esc(getSetting('qgBankRegex:' + type, '')) + '" placeholder="关键词或 /正则/i" aria-label="题目筛选"></label>' +
    (error ? '<span role="status" class="qg-filter-error">' + esc(error) + '</span>' : '') + ranges +
    '<label>抽题顺序 <select data-action="question-game-order" data-qg-bank-type="' + type + '" aria-label="抽题顺序"><option value="random"' + (order === 'random' ? ' selected' : '') + '>随机</option><option value="sequential"' + (order === 'sequential' ? ' selected' : '') + '>按题库顺序</option></select></label>' +
    '<button type="button" class="dict-btn" data-action="question-game-next" data-arg1="' + type + '">下一题</button></div>';
}

function questionGameBankControls(type, selectedId, custom = false) {
  const entries = questionGamePracticeEntries(type);
  const controls = '<div class="qg-bank-controls">' + questionGameBankSelects(type, entries, selectedId, custom) + '</div>';
  const sixTools = type === 'six-four' ? sixFourBankToolsMarkup() : '';
  const tools = typeof betaPracticeTools === 'function' ? betaPracticeTools(type) : '';
  const selectionTools = questionGameSelectionTools(type);
  const wrapped = tools || selectionTools ? '<details class="beta-bank-picker" data-beta-bank' + (type === 'six-four' ? '' : ' open') + '><summary>选择题目</summary>' + controls + sixTools + selectionTools + tools + '</details>'
    : type === 'six-four' ? '<details class="beta-bank-picker" data-beta-bank><summary>选择题目</summary>' + controls + sixTools + '</details>'
    : type === 'speaking' ? '<details class="beta-bank-picker qg-speaking-picker" data-beta-bank><summary>选择口语题目</summary>' + controls + '</details>' : controls;
  return wrapped +
    (type === 'writing' ? '' : gamePracticeHistoryMarkup(type));
}

function sixFourBankToolsMarkup() {
  const modeValue = getSetting('qgSixQuestionMode', 'all');
  const mode = ['new', 'old', 'all'].includes(modeValue) ? modeValue : 'all';
  const source = getSetting('qgSixSource', 'bank') === 'ai' ? 'ai' : 'bank';
  return '<div class="qg-six-bank-tools" aria-label="六选四出题设置">' +
    '<label>出题来源 <select data-action="six-four-settings" data-qg-setting="source" aria-label="六选四出题来源"><option value="bank"' + (source === 'bank' ? ' selected' : '') + '>现有题库</option><option value="ai"' + (source === 'ai' ? ' selected' : '') + '>AI 新题</option></select></label>' +
    '<label>题目范围 <select data-action="six-four-settings" data-qg-setting="mode" aria-label="六选四题目范围"><option value="new"' + (mode === 'new' ? ' selected' : '') + '>只做未做过</option><option value="old"' + (mode === 'old' ? ' selected' : '') + '>只做做过的</option><option value="all"' + (mode === 'all' ? ' selected' : '') + '>全部题目</option></select></label>' +
    '</div>';
}

function sixFourBankCandidates(entries = questionBankEntries('six-four')) {
  const ai = getSetting('qgSixSource', 'bank') === 'ai';
  const modeValue = getSetting('qgSixQuestionMode', 'all');
  const mode = ['new', 'old', 'all'].includes(modeValue) ? modeValue : 'all';
  const rows = entries.filter(item => /AI 生成/.test(String(item.category || '')) === ai);
  if (mode === 'all' || typeof gamePracticeHistory !== 'function') return rows;
  const answered = new Set(gamePracticeHistory().filter(row => row.type === 'six-four' && row.exerciseId).map(row => row.exerciseId));
  return rows.filter(item => mode === 'new' ? !answered.has(item.id) : answered.has(item.id));
}

function sixFourNextFromBank() {
  questionGameNext('six-four');
}

function refreshSixFourBankSelects(root) {
  const controls = root?.querySelector('[data-beta-bank] .qg-bank-controls');
  if (!controls) return;
  controls.innerHTML = questionGameBankSelects('six-four', sixFourBankCandidates(), root.sixFourExercise?.id, false);
}

function sixFourSettingsChanged(input) {
  const key = input?.dataset?.qgSetting;
  if (key === 'source') setSetting('qgSixSource', input.value === 'ai' ? 'ai' : 'bank');
  else if (key === 'mode') setSetting('qgSixQuestionMode', ['new', 'old', 'all'].includes(input.value) ? input.value : 'all');
  else return;
  const root = document.getElementById('questionGameContent');
  refreshSixFourBankSelects(root);
  const next = root?.querySelector('[data-action="question-game-new"][data-arg1="six-four"]');
  if (next && !next.disabled) next.textContent = getSetting('qgSixSource', 'bank') === 'ai' ? 'AI 出题' : '换一题';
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
  if (type === 'writing') {
    const seen = new Set(imported.map(item => String(item.prompt || '').normalize('NFKC').replace(/\s+/g, ' ').trim()));
    const curated = (WRITING_TOPICS || []).flatMap(title => {
      const prompt = String(title || '').replace(/^\[[^\]]+\]\s*/, '').trim();
      const key = prompt.normalize('NFKC').replace(/\s+/g, ' ');
      if (!key || seen.has(key)) return [];
      seen.add(key);
      let hash = 2166136261;
      for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      return [{ id: 'writing:curated:' + (hash >>> 0).toString(16), category: String(title).match(/^\[([^\]]+)\]/)?.[1] || '作文话题精选', title: prompt, prompt, detail: '自选作文话题' }];
    });
    return [...imported, ...curated];
  }
  if (type === 'reading') return [...imported.map(item => ({ ...item, category: item.category + ' · ' + item.readingType + ' 篇' })),
    ...(typeof READING_PREPARED_ARTICLES === 'undefined' ? [] : READING_PREPARED_ARTICLES).map((article, index) => {
    const group = Object.keys(READING_TYPE_GROUPS).find(key => READING_TYPE_GROUPS[key].includes(article.title)) || 'C';
    return { id: 'reading:' + index, category: group + ' 类 · ' + ({ A: '生活信息', B: '实际应用', C: '学术论述' })[group], title: article.title, paragraphs: article.paragraphs, detail: article.paragraphs.join(' ').slice(0, 180) + '…' };
  })];
  if (type === 'summary') return summaryBankEntries().map(item => ({ ...item, category: item.category || item.sourceLabel || (item.year + ' ' + summaryTypeLabel(item.sourceType)), detail: item.taskPrompt || '上海高考概要写作 · 60 词以内' }));
  if (type === 'cloze' || type === 'grammar') return [...imported, ...focusedBankGroups(type)];
  if (type === 'speaking') return [...imported, ...[
    'Describe a place in your city that you would recommend to a visitor.',
    'Talk about a time you changed your mind after hearing someone else’s point of view.',
    'Do you think public libraries still matter? Give reasons and an example.'
  ].map((title, index) => ({ id: 'speaking:' + index, category: '自主练习', title, detail: '录音作答 · 驰声评测' }))];
  const userItems = getSetting('questionBank:' + type, []);
  if (type === 'eleven-ten') return [...imported, ELEVEN_TEN_STARTER, ...(Array.isArray(userItems) ? userItems
    .filter(item => Array.isArray(item?.questions) && item.questions.length === 10 && item.distractor)
    .map(item => ({ ...item, category: item.category || '11选10 · 练习记录' })) : [])];
  if (type === 'listening') {
    const stored = Array.isArray(userItems) ? userItems.filter(isValidListeningExercise) : [];
    return [...imported.filter(paper => paper.practiceOnly ? hasListeningPracticeAudio(paper) : paper.audioFile), ...SHANGHAI_LISTENING_BANK, ...stored];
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
  if (type === 'gaokao') {
    for (const id of ['bankCatSel', 'bankStatusSel', 'bankScoreSort']) document.getElementById(id).style.display = 'none';
    document.getElementById('bankSearch').placeholder = '🔍 搜索试卷名称或年份…';
    loadGaokaoList(true);
    return;
  }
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
    category.style.display = '';
  }
  if (status) status.style.display = 'none';
  if (sort) sort.style.display = 'none';
  if (search) search.placeholder = '🔍 搜索' + (QUESTION_BANK_META[type]?.label || '题库') + '…';
  renderGenericQuestionBank(type);
}

function renderGenericQuestionBank(type) {
  const root = document.getElementById('gaokaoList');
  if (!root) return;
  const terms = questionBankSearchTerms(document.getElementById('bankSearch')?.value);
  updateQuestionBankSearchStatus(document.getElementById('bankSearch')?.value);
  const chosenCategory = document.getElementById('bankCatSel')?.value || 'all';
  if (terms.error) {
    root.innerHTML = '<div class="empty qb-empty" role="status">' + esc(terms.error) + '</div>';
    return;
  }
  const entries = questionBankEntries(type).filter(item => {
    if (chosenCategory !== 'all' && item.category !== chosenCategory) return false;
    if (!terms.length) return true;
    const questions = Array.isArray(item.questions) ? item.questions : [];
    return questionBankMatches(terms, item.title, item.category, item.detail, item.paperTitle, item.sourceLabel,
      item.year, item.prompt, item.taskPrompt, item.passage, item.paragraphs, item.script, item.options,
      questions.flatMap(q => q ? [q.q, q.question, q.sentence, q.options] : []));
  });
  const meta = QUESTION_BANK_META[type] || { label: '题库', icon: '📚' };
  const groups = new Map();
  entries.forEach(item => groups.set(item.category || '题目', [...(groups.get(item.category || '题目') || []), item]));
  const practiceTools = typeof betaPracticeTools === 'function' ? betaPracticeTools(type) : '';
  root.innerHTML = '<div class="qb-summary"><strong>' + esc(meta.icon + ' ' + meta.label) + '</strong><span>共 ' + entries.length + ' 题 · 按来源分类</span></div>' + practiceTools +
    (entries.length ? [...groups.entries()].map(([name, items]) => '<section class="qb-group"><h3>' + esc(name) + '<span>' + items.length + '</span></h3>' + items.map(item => '<button class="qb-item" data-action="open-bank-item" data-arg1="' + esc(type) + '" data-arg2="' + esc(item.id) + '"><b>' + esc(item.title || '未命名题目') + '</b><small>' + esc(item.detail || '') + '</small></button>').join('') + '</section>').join('') : '<div class="empty qb-empty">' +
      (terms.length || chosenCategory !== 'all' ? '无匹配结果' : '该题型的题库暂时为空。') + '</div>');
}

function openBankItem(type, id) {
  const item = questionBankEntries(type).find(entry => String(entry.id) === String(id));
  if (!item) { toastMsg('没有找到这道题'); return; }
  if (type === 'translate') {
    // Imported categories themselves can contain colons (sh-paper:2025 二模).
    const separator = id.lastIndexOf(':');
    const key = id.slice(0, separator), rawIndex = id.slice(separator + 1);
    switchMode('translation');
    setTimeout(() => trSelectQuestion(key, Number(rawIndex)), 60);
  } else if (type === 'writing') {
    switchMode('writing');
    applyQuestionGameWritingItem(item);
  } else if (type === 'summary') {
    if (!isBetaSummaryEnabled()) { toastMsg('Summary 练习目前在 beta 版中提供，可从设置切换版本。'); return; }
    switchMode('game'); switchGameTab('summary');
    const select = document.getElementById('gsCategory');
    const chosen = summaryBankEntries().find(row => row.id === id);
    if (select && chosen) {
      select.value = summaryCategoryKey(chosen);
      setSetting('gameSummaryCategory', select.value);
      setSetting('gameSummaryRequestedId', id);
      summaryNextQuestion();
    }
  } else {
    switchMode('game');
    selectQuestionGameBankItem(type, item);
  }
}

function applyQuestionGameWritingItem(item) {
  setSetting('questionGameWritingSelection', item.id);
  pickWritingTopic(item.prompt || item.title);
  updateWordCount();
}

function renderWritingBankControls() {
  const root = document.getElementById('writingBankControls');
  const topic = document.getElementById('wTopicInput')?.value?.trim();
  const selected = topic && questionBankEntries('writing').find(item => (item.prompt || item.title) === topic);
  if (root) root.innerHTML = questionGameBankControls('writing', selected?.id, !selected);
}

function restoreWritingBankSelection() {
  const editor = document.getElementById('wTopicInput');
  if (editor && !editor.value.trim() && !document.getElementById('wText')?.value.trim() && !currentTopicImageDataUrl) {
    const selected = getSetting('questionGameWritingSelection', '');
    const item = selected && questionBankEntries('writing').find(row => row.id === selected);
    if (item) {
      editor.value = item.prompt || item.title;
      updateTopicDisplay(editor.value);
      updateWordCount();
    }
  }
  renderWritingBankControls();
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
  if (type === 'speaking') {
    setSetting('questionGameSpeakingSelection', item.id);
    if (item.speakingSection && typeof selectSpeakingPracticeGroup === 'function') selectSpeakingPracticeGroup(item);
  }
  switchGameTab(game);
}

function changeQuestionGameBank(select, bySource) {
  const type = select.dataset.qgBankType;
  if (type === 'writing' && !select.value) return;
  const entries = questionGamePracticeEntries(type);
  const item = entries.find(entry => (bySource ? entry.category : entry.id) === select.value);
  if (item) selectQuestionGameBankItem(type, item);
}

function questionGameCurrentId(type) {
  if (type === 'writing') {
    const topic = document.getElementById('wTopicInput')?.value?.trim();
    return questionBankEntries('writing').find(item => (item.prompt || item.title) === topic)?.id || getSetting('questionGameWritingSelection', '');
  }
  if (type === 'six-four') {
    const saved = getSetting('questionGameSixFour', null);
    return typeof saved === 'string' ? saved : saved?.id || '';
  }
  const key = { reading: 'questionGameReadingSelection', cloze: 'questionGameFocused:cloze', grammar: 'questionGameFocused:grammar',
    'eleven-ten': 'questionGameElevenTenSelection', listening: 'questionGameListeningSelection' }[type];
  const saved = key ? getSetting(key, '') : '';
  return typeof saved === 'string' ? saved : saved?.id || '';
}

function questionGameNext(type, forceFirst = false) {
  const rows = questionGamePracticeEntries(type);
  if (!rows.length) { toastMsg('当前筛选条件下没有可做的题目'); return; }
  const currentId = questionGameCurrentId(type);
  const currentIndex = rows.findIndex(item => item.id === currentId);
  let item;
  if (questionGameOrder(type) === 'sequential') {
    item = rows[(forceFirst || currentIndex < 0 ? 0 : currentIndex + 1) % rows.length];
  } else {
    const alternatives = rows.filter(row => row.id !== currentId);
    const pool = alternatives.length ? alternatives : rows;
    item = forceFirst ? rows[0] : pool[Math.floor(Math.random() * pool.length)];
  }
  selectQuestionGameBankItem(type, item);
}

function refreshQuestionGamePicker(type) {
  const root = type === 'eleven-ten' ? document.getElementById('clozeBankControls')
    : type === 'writing' ? document.getElementById('writingBankControls') : document.getElementById('questionGameContent');
  const picker = type === 'writing' ? root : root?.querySelector('[data-beta-bank] .qg-bank-controls') || root?.querySelector('.qg-bank-controls');
  if (!picker) return;
  const entries = questionGamePracticeEntries(type);
  picker.innerHTML = questionGameBankSelects(type, entries, questionGameCurrentId(type), type === 'writing' && !questionGameCurrentId(type));
}

function questionGameFilterChanged(input, event) {
  const type = input.dataset.qgBankType;
  const save = () => {
    setSetting('qgBankRegex:' + type, input.value.trim());
    refreshQuestionGamePicker(type);
    const tools = input.closest('[data-qg-tools]');
    if (tools) {
      const old = tools.querySelector('.qg-filter-error');
      const error = questionBankSearchTerms(input.value).error;
      if (old) old.remove();
      if (error) tools.insertAdjacentHTML('afterbegin', '<span role="status" class="qg-filter-error">' + esc(error) + '</span>');
    }
  };
  if (event.type === 'change' || event.type === 'search') save();
  else {
    clearTimeout(input._qgFilterTimer);
    input._qgFilterTimer = setTimeout(save, 180);
  }
}

function startFocusedReadingGame(game, generate = false) {
  const root = document.getElementById('questionGameContent');
  if (!root) return;
  resetAnalysisForMode('game');
  const type = game === 'reading' ? 'reading' : game === 'cloze-practice' ? 'cloze' : 'grammar';
  const renderId = ++questionGameRenderId;
  const entries = questionGamePracticeEntries(type);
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
    renderFocusedQuestions(root, header + passage, item.questions, type, item.title, item.passage, item.id);
    return;
  }
  if (type !== 'reading') {
    renderFocusedQuestions(root, header, item.questions, type, item.title, '', item.id);
    return;
  }
  const article = READING_PREPARED_ARTICLES[Number(item.id.split(':')[1])];
  const passage = '<article class="qg-passage reading-source-copy">' +
    article.paragraphs.map(paragraph => '<p>' + esc(paragraph) + '</p>').join('') + '</article>';
  const key = 'questionGameReading:' + item.id;
  const curated = item.id === 'reading:0' ? READING_PREPARED_QUESTION_BANK.filter(question => question.type === 'reading') : null;
  const saved = curated || getSetting(key, null);
  if (Array.isArray(saved) && saved.length === 5) {
    renderFocusedQuestions(root, header + passage, saved, type, item.title, article.paragraphs.join('\n\n'), item.id);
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
    const raw = await callAPI([{ role: 'system', content: prompt }, { role: 'user', content: article.title + '\n\n' + article.paragraphs.join('\n\n') }], { temperature: 0.65, maxTokens: null });
    const parsed = smartParseJSON(raw)?.questions;
    const rows = Array.isArray(parsed) ? parsed.map(readingNormalizeQuestion) : [];
    if (rows.length !== 5 || rows.some(row => !readingQuestionIsValid(row, 'reading') ||
      row.options.length !== 4 || !Number.isInteger(row.answer))) {
      throw new Error('未能生成完整且可判分的 5 道选择题');
    }
    if (!isCurrent()) return;
    setSetting(key, rows);
    renderFocusedQuestions(root, header, rows, 'reading', article.title, article.paragraphs.join('\n\n'), key.slice('questionGameReading:'.length));
  } catch (error) {
    if (!isCurrent()) return;
    const button = root.querySelector('[data-action="question-game-new"]');
    button.disabled = false;
    button.textContent = '重试出题';
    root.querySelector('.qg-status').textContent = error.message || '出题失败，请重试';
  }
}

// A numbered Shanghai grammar item can print more than one physical gap.
// The numbered marker accounts for the first slot. Retain any trailing slots
// left by the importer, and allow explicit numbered continuation markers.
const FOCUSED_GRAMMAR_GAP = /\[(\d+)(?:\.(\d+))?\]((?:[ \t]*[_＿]{2,})*)/g;

function focusedGrammarSlot(index, slot) {
  const number = index + 1;
  return '<span class="reading-inline-control">' +
    (slot === 1 ? '<span class="reading-gap-number">' + number + '</span>' : '') +
    '<input name="focused-answer-' + index + '" autocomplete="off" aria-label="第 ' + number + ' 题第 ' + slot + ' 空"></span>';
}

function renderFocusedQuestions(root, header, questions, type, title, passage = '', id = '') {
  const inline = type !== 'reading';
  const controls = questions.map((question, index) => {
    const name = 'focused-answer-' + index;
    if (!inline) {
      const options = question.options.map((option, value) => '<label><input type="radio" name="' + name +
        '" value="' + value + '"><span>' + String.fromCharCode(65 + value) + '. ' + renderImportedExamText(option) + '</span></label>').join('');
      return '<fieldset class="qg-question"><legend>' + (index + 1) + '. ' + renderImportedExamText(question.q) + '</legend>' + options + '</fieldset>';
    }
    const number = '<span class="reading-gap-number">' + (index + 1) + '</span>';
    if (type === 'grammar') {
      if (passage) return '';
      let slot = 0;
      const stem = esc(question.q);
      return /[_＿]{2,}/.test(stem)
        ? stem.replace(/[_＿]{2,}/g, () => focusedGrammarSlot(index, ++slot))
        : stem.replace(/\((?=[^()]*[a-z])[^()]+\)/i, hint => focusedGrammarSlot(index, 1) + ' ' + hint);
    }
    const input = '<select name="' + name + '" aria-label="第 ' + (index + 1) + ' 空"><option value="">选择答案</option>' +
        question.options.map((option, value) => '<option value="' + value + '">' + esc(option) + '</option>').join('') + '</select>';
    const control = '<span class="reading-inline-control">' + number + input + '</span>';
    if (passage) return control;
    return esc(question.q).replace(/____|\((?=[^()]*[a-z])[^()]+\)/i, blank => control + (blank === '____' ? '' : ' ' + blank));
  });
  const renderGaps = paragraph => {
    const html = renderImportedExamText(paragraph);
    if (type !== 'grammar') return html.replace(/\[(\d+)\]/g, (_, number) => controls[Number(number) - 1] || '');
    return html.replace(FOCUSED_GRAMMAR_GAP, (_, number, continuation, tail) => {
      const index = Number(number) - 1;
      const slot = Number(continuation) || 1;
      if (!questions[index]) return _;
      let nextSlot = slot;
      return focusedGrammarSlot(index, slot) + tail.replace(/[_＿]{2,}/g, () => focusedGrammarSlot(index, ++nextSlot));
    });
  };
  const body = passage && inline
    ? passage.split('\n\n').map(paragraph => '<p>' + renderGaps(paragraph) + '</p>').join('')
    : controls.join(inline ? (type === 'cloze' ? ' ' : '<br>') : '');
  root.innerHTML = header + (inline ? '<article class="qg-passage reading-inline-copy">' + body + '</article>' : body) +
    '<button class="send-btn" data-action="focused-reading-submit">提交答案</button><div id="qgFeedback" class="qg-feedback" aria-live="polite"></div>';
  root.focusedQuestions = { questions, type, title, passage, id };
  if (typeof beginLearningTiming === 'function') beginLearningTiming(root.focusedQuestions, questions.length);
  (root.querySelectorAll?.('[name^="focused-answer-"]') || []).forEach(control => control.addEventListener('input', () => {
    const index = Number(control.name.slice('focused-answer-'.length));
    if (control.value) markLearningResponse(root.focusedQuestions, index);
  }));
  if (typeof bindBetaPracticeAttempt === 'function') bindBetaPracticeAttempt(root, root.focusedQuestions, type,
    questionBankEntries(type).find(item => item.id === id) || { id, title }, questions.length);
}

function submitFocusedReading() {
  const root = document.getElementById('questionGameContent');
  const exercise = root?.focusedQuestions;
  if (!exercise) return;
  const { questions, type, title } = exercise;
  const normalize = value => String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  let score = 0;
  const rows = questions.flatMap((item, index) => {
    if (exercise.betaAttempt?.skip.has(index)) return [];
    const selector = '[name="focused-answer-' + index + '"]';
    const slots = type === 'grammar' ? Array.from(root.querySelectorAll(selector), input => input.value.trim()) : [];
    const value = type === 'grammar' ? slots.join(' ').trim() : root.querySelector(selector + (type === 'reading' ? ':checked' : ''))?.value;
    const correct = !!value && (type === 'grammar' ? slots.every(Boolean) &&
      String(item.answer).split(/[/|]/).some(answer => normalize(value) === normalize(answer)) : Number(value) === item.answer);
    if (correct) score++;
    return [{
      number: index + 1, question: item.q, options: item.options, correct, note: item.explanation,
      response: type === 'grammar' ? String(value || '').trim().slice(0, 1000) : gamePracticeAnswer(item.options, value ? Number(value) : -1),
      expected: type === 'grammar' ? item.answer : gamePracticeAnswer(item.options, item.answer),
      responseTimeMs: typeof measuredLearningResponseTime === 'function' ? measuredLearningResponseTime(exercise, index) : null
    }];
  });
  saveGamePracticeAttempt(exercise, { type, title, exerciseId: exercise.id, passage: exercise.passage, score, maxScore: rows.length, rows });
  root.querySelector('#qgFeedback').textContent = '得分 ' + score + '/' + rows.length;
  if (!exercise.graded && type === 'reading' && score < rows.length && typeof addWeakPoint === 'function') {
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
    if (getSetting('qgSixSource', 'bank') === 'ai') await renderQuestionGame(game, true);
    else questionGameNext('six-four');
    return;
  }
  if (game === 'speaking') {
    const rows = questionBankEntries('speaking');
    const current = rows.findIndex(item => item.id === getSetting('questionGameSpeakingSelection', ''));
    selectQuestionGameBankItem('speaking', rows[(current + 1) % rows.length]);
    return;
  }
  if (game === 'cloze-practice') { questionGameNext('cloze'); return; }
  if (game === 'grammar-practice') { questionGameNext('grammar'); return; }
  if (game === 'listening') { questionGameNext('listening'); return; }
  if (game === 'cloze') { questionGameNext('eleven-ten'); return; }
  switchGameTab(game || currentGameTab);
}

function loadElevenTenBankItem(item) {
  if (!item || !Array.isArray(item.questions) || item.questions.length !== 10) { toastMsg('这组 11选10 题库记录不完整'); return; }
  clState = { questions: item.questions.map((question, index) => ({ ...question, sentence: question.sentence || '第 ' + (index + 1) + ' 空', showCorrect: false })),
    id: item.id, title: item.title, passage: item.passage, options: item.options, distractor: item.distractor,
    answers: item.answers || item.questions.map(question => question.answer) };
  if (typeof beginLearningTiming === 'function') beginLearningTiming(clState, clState.questions.length);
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
  resetAnalysisForMode('game');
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
  const bank = questionBankEntries(game);
  const storedId = typeof stored === 'string' ? stored : stored?.id;
  // A previously opened question or a retry remains selectable. Filters
  // apply when picking the next question.
  const saved = bank.find(item => item.id === storedId) || sixFourBankCandidates(bank)[0];
  if (!generate && saved) {
    setSetting('questionGameSixFour', saved.id?.startsWith('sh-exam:') ? { id: saved.id } : saved);
    renderSixFourExercise(root, saved);
    return;
  }
  root.sixFourExercise = null;
  root.sixFourAttempt = null;
  const nextLabel = getSetting('qgSixSource', 'bank') === 'ai' ? 'AI 出题' : '换一题';
  root.innerHTML = '<div class="qg-head"><div><h2>' + title + '</h2><p>上海高考专项训练</p></div>' +
    '<button class="send-btn" data-action="question-game-new" data-arg1="six-four"' + (generate ? ' disabled' : '') +
    '>' + nextLabel + '</button></div>' + questionGameBankControls(game, saved?.id) +
    '<div class="qg-status" role="status">' + (generate ? '正在生成题目…' : '当前范围暂无可选题目。可调整范围或选用 AI 出题。') + '</div>';
  if (!generate) return;
  const isCurrent = () => renderId === questionGameRenderId && currentMode === 'game' && currentGameTab === game;
  try {
    const raw = await callAPI([{ role: 'system', content: questionGamePrompt(game) }, { role: 'user', content: 'Generate a new challenging exercise. Output valid JSON only.' }], { temperature: 0.75, maxTokens: null });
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

function hasListeningPracticeAudio(paper) {
  return paper?.format === 'shanghai-gaokao-listening-original' && paper.practiceOnly === true &&
    paper.hasRecording === false && paper.audioProvider === 'elevenlabs' &&
    /^img\/listening\/exams\/[a-f0-9]{16}\.mp3$/.test(paper.audioFile) && !!paper.script?.trim() &&
    paper.questions?.length === 20 && Array.isArray(paper.practiceCues) && paper.practiceCues.length === 13 &&
    paper.practiceCues.every((cue, index) => cue && Number.isFinite(cue.start) && Number.isFinite(cue.end) &&
      cue.start === (index ? paper.practiceCues[index - 1].end : 0) && cue.end > cue.start);
}

function listeningAudioText(exercise) {
  if (Array.isArray(exercise?.audioSegments)) {
    const transcript = exercise.audioSegments.map(segment => String(segment?.transcript || '').trim()).filter(Boolean).join('\n\n');
    if (transcript) return transcript;
  }
  return String(exercise?.script || '').trim();
}

function listeningTranscriptMarkup(text) {
  const transcript = String(text || '').trim();
  if (!transcript) return '<p>题库暂未收录这套题的录音稿。</p>';
  return '<details class="qg-listening-transcript"><summary>查看听力原文</summary>' +
    '<div class="qg-review-row" lang="en">' +
    transcript.split(/\n\s*\n/).map(paragraph => '<p>' + esc(paragraph) + '</p>').join('') +
    '</div></details>';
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
  root.sixFourAttempt = {};
  if (typeof beginLearningTiming === 'function') beginLearningTiming(root.sixFourAttempt, exercise.answers.length);
  const letter = index => String.fromCharCode(65 + index);
  const gapOptions = exercise.options.map((_, index) =>
    '<option value="' + index + '">' + letter(index) + '</option>').join('');
  const passage = renderImportedExamText(exercise.passage).replace(/\[(\d)\]/g,
    '<label class="qg-gap">($1)<select data-six-gap="$1" aria-label="第 $1 空"><option value="">选择句子</option>' +
      gapOptions + '</select></label>');
  const options = exercise.options.map((option, index) =>
    '<li><b>' + letter(index) + '</b><span>' + renderImportedExamText(option) + '</span></li>').join('');
  root.innerHTML = '<div class="qg-head"><div><h2>🔀 六选四</h2><p>选出四个能衔接上下文的完整句子</p></div>' +
    (getSetting('qgSixSource', 'bank') === 'ai' ? '<button class="send-btn" data-action="question-game-new" data-arg1="six-four">AI 出题</button>' : '') + '</div>' +
    questionGameBankControls('six-four', exercise.id) +
    '<div class="qg-six-layout"><div class="qg-six-columns">' +
    '<aside class="qg-six-options" aria-label="候选句子"><h3>候选句子</h3>' +
    '<button type="button" class="qg-six-toggle" data-action="six-four-options" aria-expanded="false" aria-controls="qgSixOptions">' +
    '<span>候选句子 A–F</span><span aria-hidden="true">⌄</span></button>' +
    '<ol class="qg-option-list" id="qgSixOptions" role="list">' + options + '</ol></aside>' +
    '<div class="qg-six-main"><article class="qg-passage">' + passage + '</article>' +
    '<button class="send-btn" data-action="six-four-submit">提交答案</button>' +
    '<div id="qgFeedback" class="qg-feedback"></div></div></div></div>';
  if (typeof bindBetaPracticeAttempt === 'function') bindBetaPracticeAttempt(root, root.sixFourAttempt, 'six-four', exercise, exercise.answers.length);
  (root.querySelectorAll?.('[data-six-gap]') || []).forEach(control => control.addEventListener('change', () => {
    if (control.value) markLearningResponse(root.sixFourAttempt, Number(control.dataset.sixGap) - 1);
  }));
}

function submitSixFour() {
  const root = document.getElementById('questionGameContent');
  const exercise = root?.sixFourExercise;
  if (!exercise) return;
  const rows = exercise.answers.flatMap((answer, index) => {
    if (root.sixFourAttempt.betaAttempt?.skip.has(index)) return [];
    const value = root.querySelector('[data-six-gap="' + (index + 1) + '"]')?.value;
    const selected = value ? Number(value) : -1;
    return [{
      number: index + 1, question: '第 ' + (index + 1) + ' 空', correct: selected === answer,
      response: gamePracticeAnswer(exercise.options, selected), expected: gamePracticeAnswer(exercise.options, answer),
      note: exercise.explanations?.[index], responseTimeMs: typeof measuredLearningResponseTime === 'function' ? measuredLearningResponseTime(root.sixFourAttempt, index) : null
    }];
  });
  const score = rows.filter(row => row.correct).length;
  saveGamePracticeAttempt(root.sixFourAttempt, {
    type: 'six-four', title: exercise.title, exerciseId: exercise.id, passage: exercise.passage, options: exercise.options,
    score, maxScore: rows.length, rows
  });
  refreshSixFourBankSelects(root);
  root.querySelector('#qgFeedback').textContent = '得分 ' + score + '/' + rows.length;
  if (!root.sixFourAttempt.graded && score < rows.length && typeof addWeakPoint === 'function') {
    addWeakPoint('六选四', exercise.passage.slice(0, 100), '分析空前空后的指代、逻辑关系和段落功能。');
  }
  root.sixFourAttempt.graded = true;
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
    { temperature: 0.7, maxTokens: null });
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
  const included = index => !session.betaAttempt?.skip.has(index);
  const missing = selected.findIndex((option, index) => included(index) && !option);
  if (missing !== -1) {
    toastMsg('还有 ' + selected.filter((option, index) => included(index) && !option).length + ' 题未作答');
    root.querySelector('input[name="listen-' + missing + '"]')?.focus();
    return;
  }
  let score = 0;
  let points = 0;
  const rows = exercise.questions.flatMap((question, index) => {
    if (!included(index)) return [];
    const ok = Number(selected[index].value) === question.answer;
    if (ok) { score++; points += question.points || 1; }
    return [{
      number: index + 1, question: question.question, options: question.options, correct: ok, note: question.explanation,
      flagged: Boolean(session.flagged?.has(index)),
      response: gamePracticeAnswer(question.options, Number(selected[index].value)),
      expected: gamePracticeAnswer(question.options, question.answer),
      responseTimeMs: typeof measuredLearningResponseTime === 'function' ? measuredLearningResponseTime(session, index) : null
    }];
  });
  const maxPoints = exercise.questions.reduce((total, question, index) => total + (included(index) ? question.points || 1 : 0), 0);
  session.review = saveGamePracticeAttempt(session, {
    type: 'listening', title: exercise.title, exerciseId: exercise.id, passage: listeningAudioText(exercise),
    score: points, maxScore: maxPoints, rows
  });
  showListeningSubmission(session);
  if (!session.graded && score < rows.length && typeof addWeakPoint === 'function') {
    addWeakPoint('英语听力', exercise.title || '听力练习', '复听原文并辨析干扰项。');
  }
  session.graded = true;
  // Combined listening + speaking practice can continue as soon as the
  // listening paper has been submitted. Keep this hook on the session so the
  // standalone listening flow remains unchanged.
  session.onSubmit?.(session);
}


registerAction('open-bank-item', function () { openBankItem(this.getAttribute('data-arg1'), this.getAttribute('data-arg2')); });
registerAction('question-game-bank-source', function (event) { if (event.type === 'change') changeQuestionGameBank(this, true); });
registerAction('question-game-bank-item', function (event) { if (event.type === 'change') changeQuestionGameBank(this, false); });
registerAction('question-game-new', function () { questionGameNew(this.getAttribute('data-arg1')); });
registerAction('question-game-next', function () { questionGameNext(this.getAttribute('data-arg1')); });
registerAction('question-game-order', function (event) {
  if (event.type !== 'change') return;
  const type = this.dataset.qgBankType;
  setSetting('qgQuestionOrder:' + type, this.value === 'sequential' ? 'sequential' : 'random');
  if (type === 'six-four') setSetting('qgSixRandom', this.value !== 'sequential');
});
registerAction('question-game-range', function (event) {
  if (event.type !== 'change') return;
  const type = this.dataset.qgBankType;
  setSetting('qgBankRange:' + type, ['new', 'old'].includes(this.value) ? this.value : 'all');
  questionGameNext(type, true);
});
registerAction('question-game-filter', function (event) { questionGameFilterChanged(this, event); });
registerAction('pick-writing-bank-topic', function () {
  const item = questionBankEntries('writing').find(row => row.id === this.dataset.arg1);
  if (!item) { toastMsg('没有找到这道作文题'); return; }
  applyQuestionGameWritingItem(item);
});
registerAction('six-four-settings', function (event) { if (event.type === 'change') sixFourSettingsChanged(this); });
registerAction('six-four-options', function () {
  const panel = this.closest('.qg-six-options');
  const expanded = panel.classList.toggle('is-expanded');
  this.setAttribute('aria-expanded', String(expanded));
});
registerAction('six-four-submit', function () { submitSixFour(); });
registerAction('listening-toggle', function () { toggleListeningPlayback(); });
registerAction('listening-jump', (_event, seconds) => jumpListeningAudio(seconds));
registerAction('listening-generate', function () { generateListeningExercise(); });
registerAction('listening-original', function () {
  if (!listeningSession) return;
  const original = SHANGHAI_LISTENING_BANK[0];
  setSetting('questionGameListeningSelection', original.id);
  renderListeningExercise(listeningSession.root, original);
});
registerAction('listening-submit', function () { submitListening(); });
registerAction('focused-reading-submit', function () { submitFocusedReading(); });

// Restore translation/GAOKAO controls when switching away from a focused bank.
const originalRenderTranslationBankPanel = renderTrBankPanel;
renderTrBankPanel = function () {
  ['bankCatSel', 'bankStatusSel', 'bankScoreSort'].forEach(id => { const element = document.getElementById(id); if (element) element.style.display = ''; });
  const search = document.getElementById('bankSearch');
  if (search) search.placeholder = '🔍 搜索题目…';
  return originalRenderTranslationBankPanel();
};
