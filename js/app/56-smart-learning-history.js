/* ============================================================
   App module: Smart Learning prior practice and study signals
   只读当前账号的已有记录。输出限于分数、计数、日期和预定义标签。
   ============================================================ */
'use strict';

const SMART_LEARNING_HISTORY_TOPICS = [
  [/人工智能|科技|计算机|\b(?:technology|computer|robotics|artificial intelligence|AI)\b/i, '科技'],
  [/环境|气候|生态|\b(?:climate|environment|pollution|conservation|wildlife)\b/i, '环境与生态'],
  [/学习|教育|\b(?:learning|education|school|students?)\b/i, '教育'],
  [/健康|睡眠|\b(?:health|sleep|exercise|nutrition)\b/i, '健康'],
  [/职场|就业|\b(?:workplace|employment|career|jobs?)\b/i, '工作与职业'],
  [/文化|艺术|音乐|\b(?:culture|arts?|music)\b/i, '文化艺术'],
  [/旅行|旅游|\b(?:travell?ing|travel|tourism)\b/i, '旅行']
];
const SMART_LEARNING_HISTORY_SKILLS = [
  [/主谓一致|subject.verb agreement/i, '主谓一致'], [/第三人称单数|三单/, '第三人称单数'],
  [/时态|\btenses?\b/i, '时态'], [/语态|被动句|passive voice/i, '语态'],
  [/定语从句|relative clause/i, '定语从句'], [/非谓语|动名词|不定式|分词/, '非谓语动词'],
  [/从句|\bclause\b/i, '从句'], [/倒装|虚拟语气/, '特殊句式'],
  [/冠词/, '冠词'], [/介词/, '介词'], [/单复数|可数名词/, '名词数'],
  [/搭配|collocation/i, '词语搭配'], [/词形|构词/, '词形变化'], [/近义|辨析|词义/, '词义辨析'],
  [/拼写|spelling/i, '拼写'], [/漏译|漏掉|遗漏/, '信息遗漏'], [/衔接|连贯/, '衔接与连贯'],
  [/推断|推理|infer(?:red|ence)?\b/i, '推断'], [/主旨|大意|main idea/i, '主旨'],
  [/细节|定位|文中证据/, '细节定位'], [/发音|pronunciation/i, '发音'], [/流利度|fluency/i, '流利度'],
  [/词汇|vocabulary/i, '词汇'], [/语法|grammar/i, '语法'], [/听力/, '听力理解'],
  [/阅读|六选四/, '阅读理解'], [/口语/, '口语表达'], [/翻译/, '翻译'], [/作文|写作/, '写作']
];

// Never copy free text from answers, model feedback, notes or pasted articles to the tutor.
function smartLearningHistoryTags(list, ...texts) {
  const text = texts.filter(value => typeof value === 'string').map(value => value.slice(0, 250)).join(' ');
  return list.filter(([pattern]) => pattern.test(text)).slice(0, 2).map(([, label]) => label);
}

function smartLearningHistoryScore(value, max) {
  if (typeof value === 'string') {
    const match = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?)(?:\s*[-—–].*)?)?$/.exec(value.trim());
    if (!match || (match[2] && Number(match[2]) !== max)) return null;
    value = Number(match[1]);
  }
  return Number.isFinite(max) && max > 0 && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

function smartLearningHistoryRejected(row) {
  if (!row || typeof row !== 'object' || row.error || row.retained || row.discardedAt || row.abandonedAt) return true;
  if (row.status && !['done', 'complete', 'completed', 'success', 'graded'].includes(row.status)) return true;
  return [row, row.nativeMeta].some(meta => meta && (
    [meta.refused, meta.isRefused, meta.is_refused, meta.rejected, meta.isRejected, meta.is_rejected, meta.noSpeech, meta.no_speech]
      .some(v => /^(1|true)$/i.test(String(v))) ||
    [meta.valid, meta.eof].some(v => /^(0|false)$/i.test(String(v))) ||
    Number(meta.except_info || 0) !== 0 || [10000, 10010].includes(Number(meta.info?.tipId)) ||
    /no (?:valid )?(?:speech|voice)|silent|静音|无有效语音|build network failed|not related english|exception call/i
      .test(JSON.stringify(meta.details?.tips ?? ''))
  ));
}

function smartLearningHistorySpeakingGrade(row, mode) {
  const grade = mode ? row?.grades?.[mode] || (row?.grade?.mode === mode ? row.grade : null) : row?.grade || row?.grades?.dual;
  const expected = mode || (row?.grade ? row.grade.mode : 'dual');
  if (smartLearningHistoryRejected(row) || smartLearningHistoryRejected(grade) || row.gradeError ||
      (row.gradeStatus && row.gradeStatus !== 'done') || !['xfyun', 'chivox', 'dual'].includes(grade.mode) ||
      grade.mode !== expected || Object.values(grade.errors || {}).some(Boolean)) return null;
  const engines = grade.mode === 'dual' ? ['xfyun', 'chivox'] : [grade.mode];
  if (Object.keys(grade.scores || {}).length !== engines.length) return null;
  const marks = [];
  for (const key of engines) {
    const engine = grade.scores?.[key];
    if (smartLearningHistoryRejected(engine) || Object.values(engine.errors || {}).some(Boolean)) return null;
    const mark = smartLearningHistoryScore(engine.overall, 10);
    if (mark === null) return null;
    marks.push(mark);
  }
  // combineSpeaking rounds the mean, not the individual engine marks. A legacy
  // single-engine result may also store the engine's original precision.
  const overall = smartLearningHistoryScore(grade.overall, 10);
  const combined = Math.round(marks.reduce((sum, mark) => sum + mark, 0) / marks.length * 10) / 10;
  return overall === combined || (marks.length === 1 && overall === marks[0]) ? overall : null;
}

function smartLearningHistoryOwner() {
  try {
    const owner = typeof currentUser === 'function' && currentUser();
    if (typeof owner !== 'string' || !owner || (typeof isAuthed === 'function' && !isAuthed())) return '';
    if (typeof localStorage !== 'undefined' && localStorage.getItem('ai_en_cache_owner') !== owner) return '';
    return owner;
  } catch (_) { return ''; }
}

// readingState is loaded lazily by 16-reading.js, independently of settings.
// Do not reuse an untagged in-memory reading session after an account switch.
let smartLearningHistoryReadingOwner = smartLearningHistoryOwner();

// Reading a score and recognising an earlier encounter are different. Only
// use stable IDs from the bundled papers and actually answered questions.
// Resolve aliases just as the passage catalogue does, without exposing the
// learner's text, titles or custom exercise IDs to search or analysis tools.
const smartLearningPracticeGroups = new WeakMap();

function smartLearningPracticeExposures(profile, report = {}) {
  const used = new Set();
  if (typeof smartLearningBankRows !== 'function' || typeof smartLearningPassageBody !== 'function') return used;
  const history = smartLearningPriorLearning(profile, true, (type, id, numbers) => {
    if (!id || !numbers.length || !Object.hasOwn(SMART_LEARNING_PASSAGE_TYPES, type)) return;
    const rows = smartLearningBankRows(type);
    const paper = rows.find(row => row.id === id);
    if (!paper || !paper.origin && id !== window.SHANGHAI_2027_EXAM?.listeningId) return;
    const questions = paper.questions || paper.answers || [];
    const attempted = numbers.filter(n => Number.isInteger(n) && n > 0 && n <= questions.length);
    if (!attempted.length) return;
    if (type === 'listening' && id === window.SHANGHAI_2027_EXAM?.listeningId) {
      for (const n of attempted) {
        const question = questions[n - 1], clip = question.passageAudio || question.audio;
        if (clip) used.add(id + ':' + clip.split('/').pop());
      }
      return;
    }
    used.add(id);
    if (type === 'listening') return;
    if (!smartLearningPracticeGroups.has(rows)) {
      const groups = new Map(), bodies = new Map();
      for (const row of rows) {
        if (!row.origin || !row.paperTitle || !row.id) continue;
        const text = smartLearningPassageBody(row, type).toLowerCase().replace(/\s+/g, ' ');
        if (!text) continue;
        if (!bodies.has(text)) bodies.set(text, row.id);
        groups.set(row.id, bodies.get(text));
      }
      smartLearningPracticeGroups.set(rows, groups);
    }
    used.add(smartLearningPracticeGroups.get(rows).get(id) || id);
  });
  report.available = !!history;
  return history ? used : new Set();
}

function smartLearningPriorLearning(profile, detailed = false, onExposure = null) {
  const goal = [profile?.goal, profile?.domain].filter(Boolean).join(' ');
  if (!/英语|英文|中译英|英译中|四六级|雅思|托福|\b(?:english|ielts|toefl|cet[- ]?[46])\b/i.test(goal) &&
      !(detailed && typeof smartLearningIsEnglishGoal === 'function' && smartLearningIsEnglishGoal(profile))) return null;
  const owner = smartLearningHistoryOwner();
  if (!owner) return null;
  if (!smartLearningHistoryReadingOwner) smartLearningHistoryReadingOwner = owner;
  const scoped = row => row && typeof row === 'object' && !Array.isArray(row) &&
    (!row.owner || row.owner === owner) && (!row.username || row.username === owner);
  const list = value => Array.isArray(value) ? value : [];
  const setting = key => {
    try { return typeof getSetting === 'function' ? getSetting(key, null) : null; } catch (_) { return null; }
  };
  const rows = (key, limit = 40) => {
    const data = list(setting(key));
    if (!detailed) return data.slice(0, limit).filter(scoped);
    const seen = new Set();
    return data.filter(row => {
      if (!scoped(row) || row.excluded || row.id && seen.has(row.id)) return false;
      if (row.id) seen.add(row.id);
      return true;
    });
  };
  const snapshot = key => {
    // getWeak() may migrate and write legacy data. Read the persisted snapshot directly.
    try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
  };
  const date = value => {
    if (typeof value !== 'string' && typeof value !== 'number') return undefined;
    const time = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(time) && time > 0 && time <= 8640000000000000 ? new Date(time).toISOString().slice(0, 10) : undefined;
  };
  const results = [], studySignals = {}, unscored = {};
  const skip = source => { unscored[source] = (unscored[source] || 0) + 1; };
  const add = (source, skill, at, score, maxScore, extra = {}) => {
    if (score === null) { skip(source); return; }
    const entry = { source, skill, score, maxScore, ...extra };
    const day = date(at);
    if (day) entry.at = day;
    if (!entry.feedbackTopics?.length) delete entry.feedbackTopics;
    if (!entry.topics?.length) delete entry.topics;
    results.push(entry);
  };
  const feedback = (...parts) => smartLearningHistoryTags(SMART_LEARNING_HISTORY_SKILLS, ...parts);
  const topics = (...parts) => smartLearningHistoryTags(SMART_LEARNING_HISTORY_TOPICS, ...parts);
  // Per-snapshot group numbers let the calculation compare attempts without
  // passing through exercise IDs (custom exercises may use a private title).
  const materials = new Map();
  const group = (type, id) => {
    if (typeof id !== 'string' || !id) return {};
    const key = type + ':' + id;
    if (!materials.has(key)) materials.set(key, materials.size + 1);
    return { material: materials.get(key) };
  };

  for (const row of rows('trHistory', 20)) {
    if (row.action && row.action !== 'submit') continue;
    const score = smartLearningHistoryRejected(row) ? null : smartLearningHistoryScore(row.score, 10);
    add('trHistory', '翻译', row.t, score, 10, { feedbackTopics: feedback(row.feedback), topics: topics(row.question) });
    if (!detailed && score !== null) break;
  }
  for (const row of rows('betaWritingVersions', 16)) {
    const grade = row.grade;
    if (grade?.score === '草稿') continue;
    const score = smartLearningHistoryRejected(row) || smartLearningHistoryRejected(grade) ? null : smartLearningHistoryScore(grade.score, 100);
    add('betaWritingVersions', '书面表达', row.timestamp, score, 100, {
      feedbackTopics: feedback(...list(grade?.weaknesses).slice(0, 3), ...list(grade?.grammar_issues).slice(0, 3).map(item => item?.rule)),
      topics: topics(row.topic)
    });
    if (!detailed && score !== null) break;
  }
  for (const row of rows('gameSummaryHistory', 16)) {
    if (row.status !== 'done') continue;
    const grade = row.grade;
    const score = smartLearningHistoryRejected(row) || (grade && smartLearningHistoryRejected(grade)) ? null : smartLearningHistoryScore(row.total, 10);
    const deductions = [['grammarPenalty', '语法'], ['wordPenalty', '超词数'], ['copyPenalty', '连续复用原文']]
      .filter(([key]) => Number(grade?.[key]) > 0).map(([, label]) => label);
    add('gameSummaryHistory', '概要写作', row.updatedAt, score, 10, deductions.length ? { deductions } : {});
    if (!detailed && score !== null) break;
  }

  const practice = rows('gamePracticeHistory', 140);
  const skills = new Map([
    ['reading', '阅读理解'], ['super-reading', '超级阅读'], ['cloze', '完形填空'], ['grammar', '语法填空'],
    ['six-four', '六选四'], ['eleven-ten', '十一选十'], ['listening', '听力理解']
  ]);
  // History is newest first. Keep only the latest full attempt per type, and
  // remove errors already corrected in later retry-only attempts on that item.
  const seen = new Set(), retries = new Map();
  for (const record of practice) {
    if (!skills.has(record.type) || !detailed && seen.has(record.type)) continue;
    const score = smartLearningHistoryRejected(record) ? null : smartLearningHistoryScore(record.score, record.maxScore);
    if (score === null) { skip('gamePracticeHistory'); continue; }
    const items = list(record.rows).slice(0, 100).filter(scoped);
    const key = item => record.type + ':' + record.exerciseId + ':' + item.number;
    if (record.retryOnly && !detailed) {
      for (const item of items) if (record.exerciseId && item.number != null && !retries.has(key(item))) retries.set(key(item), item.correct);
      continue;
    }
    const unanswered = item => item.response == null || (typeof item.response === 'string' && !item.response.trim());
    const blanks = items.filter(unanswered).length;
    if (items.length && blanks === items.length) { skip('gamePracticeHistory'); continue; }
    const mistakes = items.filter(item => item.correct === false && !unanswered(item) && retries.get(key(item)) !== true);
    const extra = { topics: topics(record.title), feedbackTopics: feedback(...mistakes.slice(0, 3).map(item => item.note)) };
    if (items.length) {
      extra.remainingErrors = mistakes.length;
      if (blanks) extra.unanswered = blanks;
    }
    if (detailed) {
      delete extra.remainingErrors;
      Object.assign(extra, group(record.type, record.exerciseId), { type: record.type, retryOnly: !!record.retryOnly });
      const marked = items.filter(item => !unanswered(item) && typeof item.correct === 'boolean');
      if (marked.length) {
        extra.answered = marked.length;
        extra.correct = marked.filter(item => item.correct).length;
        onExposure?.(record.type, record.exerciseId, marked.map(item => item.number));
      }
      const paper = typeof smartLearningPaperReference === 'function' &&
        smartLearningPaperReference({ source: 'bank_set', sourceId: record.exerciseId });
      if (paper && paper.type === record.type) {
        extra.paper = paper.row.sourceType;
        if (Number.isInteger(paper.row.year)) extra.year = paper.row.year;
      }
    }
    seen.add(record.type);
    add('gamePracticeHistory', skills.get(record.type), record.createdAt, score, record.maxScore, extra);
  }

  // A run only contains recording IDs and choices. Do not treat its completion,
  // missing grades, skipped tasks or a provider's refusal as a zero score.
  const versions = rows('betaSpeakingVersions', 240);
  const byId = new Map(versions.filter(row => typeof row.id === 'string').map(row => [row.id, row]));
  const grouped = new Set(), countedRecordings = new Set(), countedRuns = new Set();
  const bank = typeof window === 'object' ? list(window?.SHANGHAI_PRACTICE_BANK?.listening) : [];
  for (const source of ['fullSpeakingExamRuns', 'speakingExamRuns', 'speakingCombinedSession']) {
    const runs = source === 'speakingCombinedSession' ? [setting(source)] :
      detailed ? rows(source) : list(setting(source)).slice(0, 20);
    let listeningReported = false, speakingReported = false;
    for (const run of runs) {
      const ids = [...new Set(list(run?.recordings).slice(0, 80).filter(id => typeof id === 'string'))];
      ids.forEach(id => grouped.add(id));
      if (!scoped(run)) continue;
      const complete = source === 'speakingCombinedSession' ? run.stage === 'review' : run.complete === true;
      if (!complete || run.submissionKind === 'partial' || run.checkpoint || smartLearningHistoryRejected(run)) continue;
      if (detailed && run.id) {
        if (countedRuns.has(run.id)) continue;
        countedRuns.add(run.id);
      }
      const when = run.submittedAt || run.updatedAt || run.timestamp;
      if ((detailed || !listeningReported) && source === 'fullSpeakingExamRuns' && run.mode !== 'speaking' && run.listeningComplete !== false) {
        const questions = list(bank.find(item => item?.id && item.id === run.listeningId)?.questions);
        let attempted = 0, correct = 0;
        const numbers = [];
        for (const [i, question] of questions.entries()) {
          const raw = run.choices?.[i];
          const choice = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
          const size = list(question?.options).length;
          const valid = value => Number.isInteger(value) && value >= 0 && value < size;
          if (!valid(choice) || !valid(question?.answer)) continue;
          attempted++;
          numbers.push(i + 1);
          if (choice === question.answer) correct++;
        }
        if (attempted) {
          onExposure?.('listening', run.listeningId, numbers);
          add(source, '听力理解', when, correct, attempted, { scope: '已答且可核对的题数', totalQuestions: questions.length,
            ...(detailed ? { type: 'listening', correct, answered: attempted, ...group('listening', run.listeningId) } : {}) });
          listeningReported = true;
        } else skip('mockListening');
      }
      if (!detailed && speakingReported || run.mode === 'listening') continue;
      const tasks = new Set(), byScorer = new Map();
      const recordings = ids.map(id => byId.get(id)).filter(Boolean).sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
      for (const row of recordings) {
        if (detailed && countedRecordings.has(row.id)) continue;
        if (tasks.has(row.exerciseId || row.id)) continue;
        tasks.add(row.exerciseId || row.id);
        const score = smartLearningHistorySpeakingGrade(row, run.scorer);
        if (score === null) { skip('speaking'); continue; }
        countedRecordings.add(row.id);
        const scorer = run.scorer || row.grade?.mode || 'dual';
        if (!byScorer.has(scorer)) byScorer.set(scorer, []);
        byScorer.get(scorer).push(score);
      }
      for (const id of ids) if (!byId.has(id)) skip('speaking');
      // Older combined sessions did not record the scorer. Never blend an
      // earlier single-engine score into a dual-engine result.
      const scorer = byScorer.has('dual') ? 'dual' : byScorer.keys().next().value;
      const scores = byScorer.get(scorer);
      if (scores?.length) {
        add(source, '口语表达', when, Math.round(scores.reduce((a, b) => a + b, 0) * 10 / scores.length) / 10, 10,
          { gradedQuestions: scores.length,
            ...(scorer === 'dual' ? { scope: '有效口语题均分', ...(detailed ? { scorer } : {}) } : { scorer, scope: '旧版单评题均分' }) });
        speakingReported = true;
      }
    }
  }
  // The same speaking attempt is also written to gamePracticeHistory.
  const singles = versions.length ? versions : practice.filter(row => row.type === 'speaking');
  for (const row of singles) {
    if (grouped.has(row.id)) continue;
    const score = smartLearningHistorySpeakingGrade(row);
    if (score === null) { skip('speaking'); continue; }
    const scorer = row.grade?.mode || 'dual';
    add(versions.length ? 'betaSpeakingVersions' : 'gamePracticeHistory', '口语表达', row.timestamp || row.createdAt, score, 10, {
      ...(scorer === 'dual' ? { scope: '单题' } : { scope: '旧版单评单题', scorer }),
      ...(detailed ? { scorer, ...group('speaking', row.exerciseId) } : {}) });
    if (!detailed) break;
  }

  if (detailed) {
    if (owner !== smartLearningHistoryOwner()) return null;
    results.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    return { results, unscored };
  }

  const weak = snapshot('ai_en_weak');
  const distinctPoints = new Map();
  for (const [key, row] of Object.entries(weak && typeof weak === 'object' ? weak : {})) {
    if (!scoped(row) || row.archived) continue;
    const legacy = key.includes('|') ? key.split('|') : [];
    const category = feedback(row.category || legacy[0])[0];
    const labels = feedback(row.point || legacy[1]);
    if (!labels.length && !category) continue;
    const point = { category: category || '薄弱点', point: labels.join('、') || category };
    if (Number.isInteger(row.count) && row.count > 0) point.count = row.count;
    if (Number.isInteger(row.streak)) point.streak = row.streak;
    if (date(row.last_quizzed)) point.lastQuizzed = date(row.last_quizzed);
    // Distinct notes can map to the same topic. Keep the actual highest count, never sum them.
    const previous = distinctPoints.get(point.point);
    if (!previous || (point.count || 0) > (previous.count || 0)) distinctPoints.set(point.point, point);
  }
  const weakPoints = [...distinctPoints.values()].sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 4);
  const reading = typeof readingState === 'object' && readingState;
  if (scoped(reading) && (reading.owner === owner || smartLearningHistoryReadingOwner === owner)) {
    const history = list(reading.history).slice(0, 30).filter(scoped);
    const article = scoped(reading.article) ? reading.article : history[0];
    if (article) {
      const marks = list(article === reading.article ? reading.highlights : article.highlights).filter(scoped);
      const recent = history.find(item => item.id === article.id);
      studySignals.reading = { source: '精读', highlights: marks.length, topics: topics(article.title, ...marks.slice(-4).map(item => item.text)) };
      if (date(recent?.updatedAt)) studySignals.reading.openedAt = date(recent.updatedAt);
    }
  }
  const vocab = list(snapshot('ai_en_vocab')).filter(item => scoped(item) && typeof item.word === 'string' && item.word.trim());
  if (vocab.length) {
    const recent = vocab.slice(-50);
    const marked = key => recent.filter(item => list(item.senses).some(sense => sense?.[key] === true)).length;
    studySignals.vocabulary = { source: '生词本', saved: vocab.length, sampled: recent.length, markedUnknown: marked('unknown'), markedFocus: marked('focus') };
    const phases = setting('ankiVocabPhase');
    if (phases && typeof phases === 'object') {
      const phase = item => phases[item.word.trim().toLowerCase()]?.p;
      studySignals.vocabulary.reviewPhase1 = recent.filter(item => phase(item) === 1).length;
      studySignals.vocabulary.reviewPhase2 = recent.filter(item => phase(item) === 2).length;
    }
  }
  const lookups = rows('dictHistory', 12).filter(item => typeof item.text === 'string' && item.text.trim());
  if (lookups.length) studySignals.dictionary = { source: '查词历史', recentLookups: lookups.length, topics: topics(...lookups.map(item => item.text)) };

  if (owner !== smartLearningHistoryOwner()) return null;
  if (!results.length && !weakPoints.length && !Object.keys(studySignals).length && !Object.keys(unscored).length) return null;
  const focus = [goal, profile.outcome, ...list(profile.focusSkills)].join(' ');
  const relevant = item => focus.includes(item.skill.slice(0, 2)) ||
    (item.skill === '书面表达' && /写作|作文|writing/i.test(focus)) ||
    (item.skill === '口语表达' && /口头|speaking/i.test(focus)) ? 1 : 0;
  results.sort((a, b) => relevant(b) - relevant(a) || (b.at || '').localeCompare(a.at || ''));
  const summary = { results: results.slice(0, 10), weakPoints, studySignals };
  if (Object.keys(unscored).length) summary.unscored = unscored;
  return summary;
}
