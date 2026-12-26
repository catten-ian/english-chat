/* 首页与模块切换回归测试 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert');
const { APP_DIR } = require('./helpers');

const SRC = fs.readFileSync(path.join(APP_DIR, 'js', 'app', '15-modes.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const STYLE = fs.readFileSync(path.join(APP_DIR, 'css', 'style.css'), 'utf8');
const REVIEW_SRC = ['22-web-review.js', '34-review-fsrs.js']
  .map(file => fs.readFileSync(path.join(APP_DIR, 'js', 'app', file), 'utf8'))
  .join('\n');

test('essay scoring and its follow-up revision survive mode changes and update one practice record', async () => {
  const writing = fs.readFileSync(path.join(APP_DIR, 'js/app/17-practice.js'), 'utf8');
  const revisions = fs.readFileSync(path.join(APP_DIR, 'js/app/43-beta-revisions.js'), 'utf8');
  const submission = 'This is the original submitted essay for the scoring flow. It contains enough words to let us check that the page restores feedback correctly.';
  const topic = 'Directions: Write an English composition in 120﹣150 words.';
  const elements = {
    wText: { value: submission }, wExamType: { value: '高考英语' }, wTopicInput: { value: topic }, wWordCount: {}
  };
  const button = {};
  const settings = new Map();
  const requests = [];
  const actions = {};
  let historyOpen = null;
  const feedback = [];
  const annotations = [];
  const app = vm.createContext({
    currentMode: 'writing', currentUser: () => 'test', saveAnswerDraft() {},
    crypto: { randomUUID: () => 'essay-1' },
    getSetting(key, fallback) { return settings.get(key) ?? fallback; },
    setSetting(key, value) { settings.set(key, value); },
    restoreImportedWritingPrompt: text => text,
    importedExamImageUrls: async () => [],
    renderImportedExamText: text => text,
    registerAction(name, fn) { actions[name] = fn; },
    document: {
      addEventListener() {},
      getElementById: id => elements[id],
      querySelector: selector => selector.includes('submit-writing') ? button :
        selector.includes('[data-beta-writing-version]') ? historyOpen : null
    },
    streamAndParseJSON: (messages, options, validate) => new Promise((resolve, reject) => {
      requests.push({ messages, options, validate, resolve, reject });
    }),
    esc: value => String(value).replace(/</g, '&lt;')
  });
  vm.runInContext(writing + '\n' + revisions, app);
  app.showModuleFeedback = (...args) => feedback.push(args);
  app.renderSegments = (...args) => annotations.push(args);
  app.updateWordCount();
  assert.match(elements.wWordCount.textContent, /练习参考约 200 词/);
  assert.equal(app.writingLengthGuide(topic, '雅思').practice, '');
  assert.equal(app.writingLengthGuide('Write 80–100 words.', '高考英语').practice, '');
  const job = app.submitWriting();
  assert.equal(button.disabled, true);
  assert.match(feedback.at(-1)[2], /可以先去做其他练习/);
  await new Promise(setImmediate); // Allow the grading request to load the prompt attachments.
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0].messages[0].content, /sample_sentence/);
  assert.match(requests[0].messages[0].content, /approximately 200 English words/);
  app.currentMode = 'translation';
  const grade = { score: '86/100', segments: [{ text: submission, type: 'correct' }], sample_sentence: 'old example' };
  requests[0].resolve({ obj: grade });
  await job;
  assert.equal(requests.length, 2);
  const input = JSON.parse(requests[1].messages[1].content);
  assert.equal(input.originalEssay, submission);
  assert.equal(input.topic, topic);
  assert.deepStrictEqual(input.gradingFeedback, grade);
  assert.match(requests[1].messages[0].content, /comparable sophistication/);
  assert.match(requests[1].messages[0].content, /approximately 200 English words/);
  assert.equal(settings.get('betaWritingVersions')[0].grade.score, '86/100');
  assert.equal(feedback.length, 1);
  assert.equal(annotations.length, 0);
  app.currentMode = 'writing';
  elements.wText.value += ' New draft edit.';
  app.renderWritingGradeAttempt();
  assert.match(feedback.at(-1)[2], /查看本次提交的作文/);
  assert.match(feedback.at(-1)[2], /86\/100/);
  assert.match(feedback.at(-1)[2], /改进稿生成中/);
  assert.doesNotMatch(feedback.at(-1)[2], /old example|示范句/);
  assert.equal(feedback.at(-1)[4], false);
  assert.equal(annotations.length, 0);
  elements.wText.value = submission;
  app.renderWritingGradeAttempt();
  assert.equal(annotations[0][0][0].text, submission);
  assert.equal(button.disabled, false);
  requests[1].reject(new Error('upstream unavailable'));
  await new Promise(setImmediate);
  assert.match(feedback.at(-1)[2], /86\/100[\s\S]*重试生成改进稿/);
  const entry = settings.get('betaWritingVersions')[0];
  historyOpen = { dataset: { betaWritingVersion: entry.id } };
  actions['beta-writing-improve'].call({ dataset: { arg1: entry.id } });
  await new Promise(setImmediate);
  assert.equal(requests.length, 3);
  assert.match(feedback.at(-1)[2], /该版原文与批注[\s\S]*改进稿生成中/);
  const improved = 'The original idea merits further consideration.\n\n<Second paragraph> makes the argument more precise.';
  assert.ok(requests[2].validate({ improved_essay: improved }));
  assert.ok(!requests[2].validate({ improved_essay: ' ' }));
  historyOpen.dataset.betaWritingVersion = 'different-record';
  const previousFeedback = feedback.at(-1);
  requests[2].resolve({ obj: { improved_essay: improved } });
  await new Promise(setImmediate);
  assert.equal(feedback.at(-1), previousFeedback);
  assert.equal(settings.get('betaWritingVersions').length, 1);
  assert.equal(settings.get('betaWritingVersions')[0].improvedEssay, improved);
  app.openBetaWritingVersion(entry.id);
  assert.match(feedback.at(-1)[2], /原题[\s\S]*该版原文与批注[\s\S]*86\/100[\s\S]*完整改进稿/);
  assert.match(feedback.at(-1)[2], /<\/p><p>&lt;Second paragraph>/);

  // Editing the selector must not reassign the current answer to the new topic.
  elements.wText.style = {};
  elements.wText.value = 'An unfinished revision of the original essay.';
  app.updateAnswerPadding = () => {};
  app.resetAnalysisForMode = () => {};
  app.beginWritingTopic(app.selectedWritingTopic());
  app.beginWritingTopic(app.selectedWritingTopic());
  assert.equal(elements.wText.value, 'An unfinished revision of the original essay.');
  let annotationsVisible = true;
  elements.wAnnOverlay = {
    dataset: { segments: JSON.stringify(grade.segments) },
    classList: { remove: name => { if (name === 'visible') annotationsVisible = false; } }
  };
  elements.wText.style.display = 'none';
  elements.wTopicInput.value = 'An unrelated essay question';
  app.beginWritingTopic(app.selectedWritingTopic());
  assert.equal(elements.wText.value, '');
  assert.equal(elements.wText.style.display, '');
  assert.equal(annotationsVisible, false);
  assert.equal(elements.wAnnOverlay.dataset.segments, undefined);
  assert.equal(settings.get('betaWritingVersions')[0].topic, topic);
  assert.equal(settings.get('betaWritingVersions')[0].text, 'An unfinished revision of the original essay.');
  assert.equal(settings.get('betaWritingVersions')[0].grade.score, '草稿');
});

test('首页点击当前模式 Chat 仍会进入聊天区', () => {
  const elements = {
    homePage: { style: { display: 'flex' } },
    sidePanel: { style: {} },
    chatArea: { style: { display: 'none' } },
    newConvBtn: { style: {} },
    difficultyCtl: { style: {} },
    mainArea: { querySelectorAll: () => [elements.chatArea] }
  };
  const stored = new Map([['ai_en_mode', 'home']]);
  const sandbox = {
    localStorage: {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, String(value))
    },
    document: {
      getElementById: (id) => elements[id] || null,
      querySelectorAll: () => []
    },
    closeDrawers: () => {},
    closeMobileMore: () => {},
    resetAnalysisForMode: () => {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: '15-modes.js' });

  sandbox.switchMode('chat');

  assert.strictEqual(elements.homePage.style.display, 'none');
  assert.strictEqual(elements.chatArea.style.display, 'flex');
  assert.strictEqual(stored.get('ai_en_mode'), 'chat');
});

test('Game 内共用题型面板在每种题型切换后保持可见', () => {
  const panel = { style: { display: 'none' } };
  const buttons = ['reading', 'cloze-practice', 'grammar-practice', 'six-four', 'listening', 'speaking']
    .map(game => ({ dataset: { game }, classList: { toggle() {} } }));
  const elements = { questionGameArea: panel };
  const sandbox = {
    localStorage: { setItem() {} }, location: { href: 'https://www.catten.cyou/english/?version=beta', pathname: '/english/' },
    document: {
      body: { classList: { remove() {} } },
      querySelectorAll(selector) { return selector === '.game-tab' ? buttons : selector === '.game-module' ? [panel] : []; },
      getElementById(id) { return elements[id] || null; }
    },
    setTimeout, clearTimeout,
    switchMode() {},
    renderQuestionGame() {},
    startFocusedReadingGame() {},
    summaryPracticeInit() {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: '15-modes.js' });

  for (const game of ['reading', 'cloze-practice', 'grammar-practice', 'six-four', 'listening', 'speaking']) {
    sandbox.switchGameTab(game);
    assert.strictEqual(panel.style.display, 'flex', `${game} should show the shared question panel`);
  }
});

test('Game 题型导航在横向空间不足时切换为下拉栏', () => {
  assert.match(INDEX, /id="gameTabSelect"/);
  assert.match(SRC, /function updateGameTabOverflow\(\)/);
  assert.match(INDEX, /data-action="switch-game-select"/);
  assert.match(STYLE, /\.game-tabs\.game-tabs-overflow \.game-tab-select-wrap/);
  assert.match(STYLE, /\.game-tabs\.game-tabs-overflow \.game-tab \{ display: none; \}/);
});

test('填空输入框 Enter 提交后不会冒泡为下一题', () => {
  const listeners = {};
  const input = {
    value: '',
    focus() { active = this; },
    addEventListener(type, fn) { listeners[type] = fn; }
  };
  const submit = { addEventListener() {} };
  const modal = {
    querySelectorAll() { return [input]; },
    querySelector(selector) { return selector === '#wrFillSubmit' ? submit : input; }
  };
  let active = null;
  let submitted = 0;
  const sandbox = {
    webReviewState: { quiz: { type: 'fill' }, locked: false },
    setTimeout() {},
    document: { getElementById: () => null, querySelector: () => null }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = REVIEW_SRC;
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });
  vm.runInContext("webReviewState = { quiz: { type: 'fill' }, locked: false };", sandbox);

  sandbox.webReviewBindFillSubmit(modal);
  const event = {
    key: 'Enter',
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; }
  };
  input.value = 'answer';
  listeners.keydown(event);

  assert.strictEqual(vm.runInContext('webReviewState.stage', sandbox), 'graded');
  assert.strictEqual(event.defaultPrevented, true);
  assert.strictEqual(event.propagationStopped, true);
});

test('网页复习拒绝接管其他账户的 Anki 牌组', () => {
  const sandbox = {
    ANKI_DECK_PREFIX: '英语学习',
    currentUser: () => 'test',
    ankiBaseDeck: () => '英语学习::test'
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = `function ankiBaseDeck() { return ANKI_DECK_PREFIX + '::' + currentUser(); }\n` + REVIEW_SRC;
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });

  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::test::薄弱点' }), true);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::test' }), true);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::catten::薄弱点' }), false);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: 'Default' }), false);
});

test('本地调度器牌组由当前账户隔离，不受 AnkiConnect 牌组命名限制', () => {
  const sandbox = {
    ANKI_DECK_PREFIX: '英语学习',
    currentUser: () => 'test',
    ankiBaseDeck: () => '英语学习::test'
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = `function ankiBaseDeck() { return ANKI_DECK_PREFIX + '::' + currentUser(); }\n` + fs.readFileSync(path.join(APP_DIR, 'js', 'app', '22-web-review.js'), 'utf8');
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });

  vm.runInContext('webReviewState = { native: true };', sandbox);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: 'PostgreSQL Browser QA' }), true);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::catten::薄弱点' }), true);

  vm.runInContext('webReviewState = { native: false };', sandbox);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::test::薄弱点' }), true);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: 'PostgreSQL Browser QA' }), false);
  assert.strictEqual(sandbox.webReviewDeckMatches({ deckName: '英语学习::catten::薄弱点' }), false);
});

test('网页本地调度评分携带显示时的卡片版本，拒绝静默覆盖并发提交', async () => {
  const calls = [];
  let requestId = 0;
  const sandbox = {
    crypto: { randomUUID: () => 'tab-' + (++requestId) },
    nativeSchedulerAnswer: async (cardId, payload) => {
      calls.push({ cardId, payload });
      return { data: { card: { id: cardId, version: 8 } } };
    },
    syncAnkiReviewData: () => {},
    fetchNextWebReviewCard: () => {},
    dbg: () => {},
    document: { getElementById: () => null }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: '22-web-review.js' });

  const converted = sandbox.webReviewNativeCardData({
    id: 'card-1', deck_name: 'browser', model: 'Basic', version: 7,
    fields: { Front: 'question' }
  });
  assert.strictEqual(converted.version, 7);

  vm.runInContext(`webReviewState = {
    native: true, cardId: 'card-1', nativeIndex: 0, nativeCards: [{id:'card-1',version:7}], nativeReviewed: {}, selfGraded: true,
    judgedCorrect: null, correct: 0, history: [], quiz: { type: 'manual' }, committing: false
  };`, sandbox);
  await sandbox.webReviewCommit(3);

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].cardId, 'card-1');
  assert.strictEqual(calls[0].payload.rating, 3);
  assert.strictEqual(calls[0].payload.expected_version, 7);
  assert.strictEqual(calls[0].payload.event_id, 'tab-1');

  vm.runInContext(`webReviewState = {
    native: true, cardId: 'card-1', nativeIndex: 0, nativeCards: [{id:'card-1',version:7}], nativeReviewed: {}, selfGraded: true,
    judgedCorrect: null, correct: 0, history: [], quiz: { type: 'manual' }, committing: false
  };`, sandbox);
  await sandbox.webReviewCommit(3);
  assert.strictEqual(calls[1].payload.event_id, 'tab-2');
  assert.notStrictEqual(calls[0].payload.event_id, calls[1].payload.event_id);
});

test('网页本地调度器收到版本冲突后刷新队列并提示另一窗口已更新', async () => {
  let refreshCount = 0;
  const messages = [];
  const sandbox = {
    nativeSchedulerAnswer: async () => {
      throw { message: 'card version has changed', status: 409, code: 'conflict' };
    },
    syncAnkiReviewData: () => Promise.resolve(),
    nativeSchedulerDueCards: async () => { refreshCount++; return { data: [] }; },
    dbg: () => {},
    toastMsg: message => messages.push(message),
    document: { getElementById: () => null }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: '22-web-review.js' });
  vm.runInContext(`webReviewState = {
    native: true, cardId: 'card-1', nativeIndex: 0, nativeCards: [{id:'card-1',version:7}], nativeReviewed: {}, selfGraded: true,
    judgedCorrect: null, correct: 1, history: [], quiz: { type: 'manual' }, committing: false
  };`, sandbox);

  await sandbox.webReviewCommit(3);
  await new Promise(resolve => setImmediate(resolve));

  assert.strictEqual(refreshCount, 1);
  assert.strictEqual(messages.length, 1);
  assert.match(messages[0], /其他窗口更新/);
  assert.strictEqual(vm.runInContext('webReviewState.committing', sandbox), false);
  assert.strictEqual(vm.runInContext('webReviewState.correct', sandbox), 1);
});

test('网页本地调度适配器保留 HTTP 冲突状态和错误码供复习界面处理', async () => {
  const requests = [];
  const sandbox = {
    currentUser: () => 'test',
    authHeaders: () => ({ Authorization: 'Bearer disposable-session' }),
    fetch: async (url, init) => {
      requests.push({ url, init });
      return {
        ok: false,
        status: 409,
        json: async () => ({ error: 'conflict', message: 'card version has changed' })
      };
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '19-init.js'), 'utf8').slice(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '19-init.js'), 'utf8').indexOf('let nativeSchedulerMode = false;')), sandbox, { filename: '25-native-scheduler.js' });
  const adapter = sandbox.createAuthenticatedNativeSchedulerAdapter();
  sandbox.setNativeSchedulerAdapter(adapter);

  await assert.rejects(sandbox.nativeSchedulerAnswer('card/1', {
    rating: 'good', event_id: 'event-1', expected_version: 7
  }), error => error.status === 409 && error.code === 'conflict');
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].url, '/api/native-anki/cards/card%2F1/answer');
  assert.strictEqual(JSON.parse(requests[0].init.body).expected_version, 7);
});

test('AI 不应把合法句子生成成自相矛盾的纠错题', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = ['06-anki.js', '36-anki-quality.js']
    .map(file => fs.readFileSync(path.join(APP_DIR, 'js', 'app', file), 'utf8'))
    .join('\n');
  vm.runInContext(source, sandbox, { filename: '06-anki.js' });

  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'error_correction',
    question: 'She has enough experience to handle it.',
    answer: 'She has experience enough to handle it.',
    explanation: '本题实际无语法错误，原句正确。'
  }), false);
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'error_correction',
    question: 'She have enough experience to handle it.',
    answer: 'She has enough experience to handle it.',
    explanation: '第三人称单数主语后使用 has。'
  }), false);
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'error_correction',
    question: 'Correct the error in this sentence:\nShe have enough experience to handle it.',
    answer: 'She has enough experience to handle it.',
    explanation: '第三人称单数主语后使用 has。'
  }), true);
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'multiple_choice', question: 'Choose the correct form.', answer: 'A',
    options: ['A. goes', 'B. Goes!', 'C. go', 'D. going'], explanation: 'Choose the third-person singular form.'
  }), false, 'duplicate choices with different punctuation are rejected');
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'multiple_choice', question: 'Choose the correct form.', answer: 'A',
    options: ['A. goes', 'B. go', 'C. went', 'D. going'], explanation: 'The subject is third-person singular.'
  }), true);
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'multiple_choice', question: 'Which sentence best expresses shared adaptation?', answer: 'A',
    options: [
      'A. Residents identify needs while institutions use that knowledge to plan support.',
      'B. Institutions plan alone because local knowledge is unreliable.',
      'C. Residents refuse support and manage every difficulty independently.',
      'D. Adaptation succeeds only when one group assumes all responsibility.'
    ], explanation: 'Shared adaptation combines local knowledge and institutional planning.'
  }), false, 'several extreme distractors must not give away the answer');
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'multiple_choice', question: 'Which sentence best expresses shared adaptation?', answer: 'A',
    options: [
      'A. Residents identify needs while institutions use that knowledge to plan support.',
      'B. Residents contribute local knowledge, but institutions set priorities without consultation.',
      'C. Institutions coordinate resources while residents help adapt them to local needs.',
      'D. Residents and institutions share planning, though neither group controls every decision.'
    ], explanation: 'Shared adaptation combines local knowledge and institutional planning.'
  }), true, 'plausible parallel distractors remain acceptable');
  assert.strictEqual(sandbox.isQuizQuestionUsable({
    type: 'fill_blank', question: 'They ___ (complete) the work by Friday.', answer: 'will complete'
  }), false, 'a new quiz must include an explanation');
});

test('网页复习头部显示三类队列并标记当前类别', () => {
  const sandbox = { esc: s => String(s) };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = REVIEW_SRC;
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });
  vm.runInContext("webReviewState = { queueStats: { new: 4, learn: 2, review: 7 }, currentQueue: 'learn', correct: 1, current: 3 };", sandbox);
  const html = sandbox.webReviewQueueHeader('生词 · 看英文想中文');
  assert.match(html, /待新学/);
  assert.match(html, /待重来/);
  assert.match(html, /待复习/);
  assert.match(html, /wr-queue-learn is-current/);
});

test('网页复习队列统计按用户牌组请求并汇总三色数量', async () => {
  const card = { cardId: 1001, queue: 0 };
  const requests = [];
  const sandbox = {
    ankiBaseDeck: () => '英语学习::test',
    dbg() {},
    ankiPostCall: async (payload) => {
      requests.push(payload);
      if (payload.action === 'getDeckStats') return { result: { result: { 1: { name: '英语学习::test', new_count: 3, learn_count: 2, review_count: 7 } } } };
      if (payload.action === 'cardsInfo') return { result: { result: [card] } };
      throw new Error('unexpected action');
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: 'web-review.js' });
  vm.runInContext("webReviewState = { currentQueue: null };", sandbox);
  await sandbox.webReviewRefreshQueueStats(card);
  assert.strictEqual(requests.find(r => r.action === 'getDeckStats').params.decks.join('|'), '英语学习::test');
  assert.strictEqual(vm.runInContext('webReviewState.queueStats.new', sandbox), 3);
  assert.strictEqual(vm.runInContext('webReviewState.queueStats.learn', sandbox), 2);
  assert.strictEqual(vm.runInContext('webReviewState.queueStats.review', sandbox), 7);
  assert.strictEqual(vm.runInContext('webReviewState.currentQueue', sandbox), 'new');
  assert.strictEqual(requests.filter(r => r.action === 'cardsInfo').length, 0, '已有 queue 字段时不应重复请求 cardsInfo');
});

test('生词释义解析多词性、变形和多条释义', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = REVIEW_SRC;
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });
  const raw = 'adrift/əˈdrɪft/adj./adv.变形: more adrift · most adrift•（人）漂泊的；漫无目的的•（船）漂浮着，漂流着';
  const parsed = sandbox.webReviewParseVocabMeaning(raw, 'adrift');
  assert.strictEqual(parsed.phonetic, '/əˈdrɪft/');
  assert.strictEqual(parsed.pos, 'adj./adv.');
  assert.strictEqual(parsed.inflection, 'more adrift · most adrift');
  assert.strictEqual(parsed.meanings.join('|'), '（人）漂泊的；漫无目的的|（船）漂浮着，漂流着');
});

test('网页复习能解析结构化 Anki 选择题字段', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const source = fs.readFileSync(path.join(APP_DIR, 'js', 'app', '22-web-review.js'), 'utf8');
  vm.runInContext(source, sandbox, { filename: '22-web-review.js' });
  const generatorSandbox = { esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') };
  generatorSandbox.globalThis = generatorSandbox;
  vm.createContext(generatorSandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '24-anki-templates.js'), 'utf8'), generatorSandbox, { filename: '24-anki-templates.js' });
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '06-anki.js'), 'utf8'), generatorSandbox, { filename: '06-anki.js' });
  const raw = generatorSandbox.ankiQuizQuestionFieldHTML({
    question: 'Choose the correct sentence.',
    options: ['A. First option', 'B. Second option', 'C. Third option', 'D. Fourth option']
  });
  const quiz = sandbox.webReviewStructuredQuiz(raw);
  assert.strictEqual(quiz.stem, 'Choose the correct sentence.');
  assert.deepStrictEqual(quiz.options.map(o => o.letter).join(''), 'ABCD');
  assert.strictEqual(quiz.options[1].text, 'Second option');
});

test('网页复习解析题目时隐藏内部测试点标识', () => {
  const sandbox = {
    document: {
      createElement: () => ({
        set innerHTML(value) { this.textContent = value; },
        get innerHTML() { return this.textContent || ''; },
        querySelectorAll: () => [],
        textContent: ''
      })
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: '22-web-review.js' });
  const card = {
    modelName: '英语学习-薄弱点问答',
    deckName: '英语学习::test::薄弱点',
    fields: {
      Question: { value: 'Choose the best answer.\nA. one\nB. two\nC. three\nD. four' },
      Answer: { value: 'B. two' },
      Explanation: { value: '这里应选 two。测试点: wp_example（内部标签）。' }
    }
  };
  const quiz = sandbox.webReviewQuizType(card);
  assert.strictEqual(quiz.type, 'mc');
  assert.strictEqual(quiz.explanation, '这里应选 two');
  assert.doesNotMatch(quiz.explanation, /wp_example|测试点/);
});

test('网页 FSRS 兼容 FAME 返回的 snake_case 牌组字段并正确识别生词卡', () => {
  const sandbox = {
    getSetting: () => null,
    document: {
      createElement: () => ({
        set innerHTML(value) { this.textContent = value; },
        get innerHTML() { return this.textContent || ''; },
        querySelectorAll: () => [],
        textContent: ''
      })
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: '22-web-review.js' });
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '34-review-fsrs.js'), 'utf8'), sandbox, { filename: '34-review-fsrs.js' });

  const card = sandbox.webReviewNativeCardData({
    id: 'fame-card-1',
    model: 'Basic',
    deck_name: '英语学习::test::词汇',
    fields: { Front: '遭遇困难', Back: 'encounter difficulties' },
    state_name: 'new',
    version: 1
  });
  const quiz = sandbox.webReviewQuizType(card);

  assert.strictEqual(card.deckName, '英语学习::test::词汇');
  assert.strictEqual(quiz.type, 'recall');
  assert.strictEqual(quiz.word, 'encounter difficulties');
  assert.strictEqual(quiz.meaning, '遭遇困难');
});

test('网页复习语法填空保留括号根词提示', () => {
  const sandbox = { document: { createElement: () => ({ innerHTML: '', querySelectorAll: () => [], textContent: '' }) } };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(REVIEW_SRC, sandbox, { filename: '22-web-review.js' });
  const card = {
    modelName: '英语学习-薄弱点问答', deckName: '英语学习::test::薄弱点',
    fields: {
      Question: { value: 'The work ___ every Friday.' },
      Answer: { value: 'is completed (complete)' },
      Explanation: { value: '根据被动语态（complete）判断。' }
    }
  };
  const quiz = sandbox.webReviewQuizType(card);
  assert.strictEqual(quiz.type, 'fill');
  assert.match(quiz.stem, /___ \(complete\)/);
});

test('Anki 桌面模板内联脚本均为合法 JavaScript', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '24-anki-templates.js'), 'utf8'), sandbox, { filename: '24-anki-templates.js' });
  const groups = vm.runInContext('({ basic: ankiBasicTemplates(), vocab: ankiVocabTemplates(), quiz: ankiQuizTemplates() })', sandbox);
  for (const templates of Object.values(groups)) {
    for (const sides of Object.values(templates)) {
      for (const side of Object.values(sides)) {
        for (const match of side.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
          assert.doesNotThrow(() => new vm.Script(match[1]));
        }
      }
    }
  }
});

test('Anki 词汇模板只渲染字段，不依赖容易报错的内联脚本', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '24-anki-templates.js'), 'utf8'), sandbox, { filename: '24-anki-templates.js' });
  const card = Object.values(vm.runInContext('ankiVocabTemplates()', sandbox))[0];
  assert.match(card.Front, /\{\{Front\}\}/);
  assert.doesNotMatch(card.Front, /<script>|\{\{Back\}\}|FrontSide/);
  assert.match(card.Back, /\{\{Back\}\}/);
  assert.doesNotMatch(card.Back, /<script>|\{\{Front\}\}|FrontSide/);

  const meaningSandbox = {};
  meaningSandbox.globalThis = meaningSandbox;
  vm.createContext(meaningSandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '06-anki.js'), 'utf8'), meaningSandbox, { filename: '06-anki.js' });
  const meaning = meaningSandbox.normalizeVocabMeaning('monastery /ˈmɑːnəsteri/ /ˈmɒnəstri/ n. • 修道院•寺院', 'monastery');
  assert.strictEqual(meaning, '修道院\n寺院');
});

test('Anki 默写模板正面不引用背面答案，答案页不重复正面', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '24-anki-templates.js'), 'utf8'), sandbox, { filename: '24-anki-templates.js' });
  const templates = vm.runInContext('ankiVocabTemplates()', sandbox);
  const card = Object.values(templates)[0];
  assert.match(card.Front, /\{\{Front\}\}/);
  assert.doesNotMatch(card.Front, /\{\{Back\}\}|FrontSide/);
  assert.match(card.Back, /\{\{Back\}\}/);
  assert.doesNotMatch(card.Back, /FrontSide|\{\{Front\}\}/);
});

test('Anki 生词正面不泄露答案并显示作答形式', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '06-anki.js'), 'utf8'), sandbox, { filename: '06-anki.js' });
  const front = sandbox.vocabFrontText('obsession/əbˈseʃn/n.变形: obsessions• 痴迷；着魔；执念', 'obsession');
  assert.doesNotMatch(front, /obsession|əbˈseʃn|变形/);
  assert.match(front, /痴迷/);
  assert.match(front, /答案形式：1 个单词/);
  assert.match(sandbox.vocabFrontText('服从；听从', 'defer to'), /答案形式：词组（2 个单词）/);
});

test('上海高考式语法填空保留词根提示且支持多空', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(APP_DIR, 'js', 'app', '06-anki.js'), 'utf8'), sandbox, { filename: '06-anki.js' });
  assert.strictEqual(sandbox.decorateFillBlankQuestion({
    type: 'fill_blank', question: 'The work ___ by Friday.', answer: 'is to be completed', blank_hints: ['complete']
  }).question, 'The work ___ (complete) by Friday.');
  assert.strictEqual(sandbox.decorateFillBlankQuestion({
    type: 'fill_blank', question: 'They ___ ___ the work.', answer: 'made up', blank_hints: ['', '']
  }).question, 'They ___ ___ the work.');
  assert.strictEqual(sandbox.decorateFillBlankQuestion({
    type: 'fill_blank', question: 'Looking back over the ___', answer: 'years'
  }).question, 'Looking back over the ___');
});
