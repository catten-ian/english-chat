/* ============================================================
   App module: Smart Learning stratified receptive vocabulary sampling
   只观察英译中词义辨认，不推断口头或书面产出、等级和考试分数。
   ============================================================ */
'use strict';

const SMART_LEARNING_VOCABULARY_LEGACY = 'wn-cow-1';
const SMART_LEARNING_VOCABULARY_VERSION = typeof SMART_LEARNING_LEXICON === 'undefined' ? SMART_LEARNING_VOCABULARY_LEGACY : 'lex-2';
const SMART_LEARNING_VOCABULARY_BANDS = ['高频层', '中高频层', '中低频层', '低频层'];
const SMART_LEARNING_VOCABULARY_MINIMUM = 12;
const SMART_LEARNING_VOCABULARY_STORE = 'smartLearningVocabularySamples';
const smartLearningVocabularyIndexes = new Map();

function smartLearningVocabularyBank(version = SMART_LEARNING_VOCABULARY_VERSION) {
  if (smartLearningVocabularyIndexes.has(version)) return smartLearningVocabularyIndexes.get(version);
  const legacy = version === SMART_LEARNING_VOCABULARY_LEGACY;
  const rows = legacy && typeof SMART_LEARNING_VOCABULARY_DATA !== 'undefined' ? SMART_LEARNING_VOCABULARY_DATA :
    version === 'lex-2' && typeof SMART_LEARNING_LEXICON !== 'undefined' ? SMART_LEARNING_LEXICON : null;
  if (!Array.isArray(rows) || rows.length !== (legacy ? 1000 : 5428)) return null;
  const bands = SMART_LEARNING_VOCABULARY_BANDS.map(() => []);
  const entries = new Map(), items = [], groups = [];
  const part = { n: '名词', v: '动词', a: '形容词', r: '副词' };
  const bandOf = count => count >= 25 ? 0 : count >= 8 ? 1 : count >= 3 ? 2 : 3;
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length !== (legacy ? 5 : 6) || !Object.hasOwn(part, row[0])) return null;
    const group = [];
    for (const item of row.slice(legacy ? 1 : 2)) {
      if (!Array.isArray(item)) return null;
      const [word, meaning, count, tags] = item, pos = row[0];
      const band = legacy ? bandOf(count) : row[1], id = version + ':' + word;
      if (!/^[a-z]{3,18}$/.test(word || '') || entries.has(id) || !/^[\u3400-\u9fff]{1,12}$/.test(meaning || '') ||
          !Number.isInteger(count) || count < 1 || !Number.isInteger(band) || !bands[band] ||
          !legacy && (!Number.isInteger(tags) || tags < 0 || tags > 255 || count > 800) ||
          group.some(entry => entry.meaning === meaning || entry.band !== band)) return null;
      const entry = { id, word, meaning, pos, band, group: index, index: items.length, label: word + ' · ' + part[pos],
        ...(legacy ? {} : { zipf: count / 100, tags }) };
      items.push(entry);
      entries.set(id, entry);
      group.push(entry);
    }
    bands[group[0].band].push(group);
    groups.push(group);
  }
  if (bands.some(groups => groups.length < SMART_LEARNING_VOCABULARY_MINIMUM)) return null;
  const bank = { entries, bands, items, groups, version, legacy, width: legacy ? 3 : 4 };
  smartLearningVocabularyIndexes.set(version, bank);
  return bank;
}

function smartLearningWordLevels(word, pos) {
  if (typeof SMART_LEARNING_LEVEL_INDEX === 'undefined' || !Object.hasOwn(SMART_LEARNING_LEVEL_INDEX, word)) return [];
  return SMART_LEARNING_LEVEL_INDEX[word].filter(pair => !pos || pair[0] === pos).map(([part, level]) =>
    ({ pos: part, level, source: level[0] === 'C' ? 'Octanove' : 'CEFR-J' }));
}

function smartLearningExamWordTags(entry) {
  return ['中考', '高考', 'CET4', 'CET6', '考研', 'IELTS', 'TOEFL', 'GRE'].filter((tag, i) => entry?.tags & (1 << i));
}

function smartLearningVocabularyShuffle(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// A second request can arrive while a sample is open or saved for later.
// Reserve its groups without grading any draft or consuming a first attempt.
function* smartLearningReservedWords(goal, excludeIds) {
  if (typeof excludeIds !== 'string' && typeof excludeIds?.[Symbol.iterator] === 'function') yield* excludeIds;
  if (!goal || typeof getSetting !== 'function') return;
  const paused = getSetting('smartLearningPausedActivities', []);
  const active = getSetting('smartLearningActiveActivity', null);
  for (const row of [active, ...(Array.isArray(paused) ? paused : [])]) {
    if (row?.goalKey !== goal || row.source !== 'vocabulary' || !Array.isArray(row.vocabulary)) continue;
    for (const item of row.vocabulary) if (item?.id) yield item.id;
  }
}

function smartLearningVocabularyActivity(profile, { minutes = 3, excludeIds = [] } = {}) {
  const target = [profile?.goal, profile?.domain].filter(Boolean).join(' ');
  const english = /英语|英文|中译英|英译中|四六级|雅思|托福|\b(?:english|ielts|toefl|cet[- ]?[46])\b/i.test(target);
  const eligible = typeof smartLearningIsLanguageProfile === 'function' ? smartLearningIsLanguageProfile(profile) :
    english || (/cefr|英语词汇|词汇量|vocabulary size/i.test(target) &&
      !/法语|德语|日语|日文|韩语|俄语|西班牙语|葡萄牙语|汉语|中文|意大利语|french|german|japanese|spanish|korean|italian/i.test(target));
  if (!eligible) return null;
  const bank = smartLearningVocabularyBank();
  if (!bank || !Number.isFinite(minutes) || minutes < 1) return null;
  // All four meanings were already seen if one member was tested. Redraw
  // neither that headword nor any other member of its group.
  const seen = new Set();
  for (const id of smartLearningReservedWords(profile?.goal, excludeIds)) {
    const prior = bank.entries.get(id);
    if (prior) seen.add(prior.group);
    else if (!bank.legacy && typeof id === 'string' && id.startsWith(SMART_LEARNING_VOCABULARY_LEGACY + ':')) {
      // Repartitioning the bank must not make previously shown options new.
      const old = smartLearningVocabularyBank(SMART_LEARNING_VOCABULARY_LEGACY);
      const exposure = old?.entries.get(id);
      if (exposure) for (const other of old.groups[exposure.group]) {
        const current = bank.entries.get(bank.version + ':' + other.word);
        if (current) seen.add(current.group);
      }
    }
  }
  const pools = bank.bands.map(groups => groups.filter(group => !seen.has(group[0].group)));
  const perBand = Math.min(3, Math.floor(minutes), ...pools.map(groups => groups.length));
  if (!perBand) return null;
  // Every group has exactly four members. Sampling groups without replacement
  // then a uniform member gives each remaining word the same chance in its band.
  const picks = pools.flatMap(groups => smartLearningVocabularyShuffle(groups).slice(0, perBand)
    .map(group => ({ entry: group[Math.floor(Math.random() * group.length)], group })));
  const fields = [], vocabulary = [];
  for (const { entry, group } of smartLearningVocabularyShuffle(picks)) {
    const id = 'f' + (fields.length + 1);
    const options = smartLearningVocabularyShuffle(group.map(item => item.meaning));
    fields.push({ id, kind: 'single', label: entry.label, options: [...options, '不认识'] });
    vocabulary.push({ id: entry.id });
  }
  const groupIds = vocabulary.map(item => bank.entries.get(item.id).group);
  return {
    type: 'diagnosis', source: 'vocabulary', track: 'language', sourceId: smartLearningVocabularySourceId(groupIds),
    sourceLabel: bank.legacy ? 'WordNet 3.0 × Chinese Open Wordnet · 分层词义辨认' : '英语词义辨认 · ' + bank.entries.size + ' 词 · 按词频抽样',
    title: '你能认出哪些词义？', prompt: '请按标出的词性，选出这个英文词的一种中文意思。不确定就选「不认识」，不要查词或猜答案。',
    instructions: '这组有 ' + fields.length + ' 个词，覆盖四个频次层。选「不认识」不扣分，错选会影响猜测校正。',
    success: '独立辨认每个词。遇到生词，选「不认识」就可以继续。',
    diagnosticDimensions: ['词汇量'], diagnosticMethod: bank.legacy ? '按 WordNet 标注次数分层，英译中四选一' : '按 wordfreq 英语词频分四层，英译中四选一',
    diagnosticReason: '用不同频次的词，区分能直接认出的词义和需要再学的词义。',
    diagnosticImpact: '据此安排阅读材料和词义复习。能否主动用词要另外观察。',
    estimatedMinutes: perBand, fields, vocabulary
  };
}

function smartLearningVocabularySourceId(groupIds, version = SMART_LEARNING_VOCABULARY_VERSION) {
  return version + ':' + Array.from(groupIds, i => i.toString(36)).sort().join('-');
}

function smartLearningGradeVocabulary(activity, answers) {
  if (activity?.source !== 'vocabulary' || activity.type !== 'diagnosis' || !Array.isArray(activity.vocabulary) ||
      !Array.isArray(activity.fields) || !answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const bank = smartLearningVocabularyBank(String(activity.sourceId || '').split(':')[0]);
  const size = activity.fields.length;
  if (!bank || size < 4 || size > 12 || size % 4 || size !== activity.vocabulary.length) return null;
  const groups = new Set(), counts = [0, 0, 0, 0], vocabularyResults = [], review = [];
  // Derive the key from the bundled entry, never a saved answer index or a model.
  for (let i = 0; i < size; i++) {
    const entry = bank.entries.get(activity.vocabulary[i]?.id);
    const field = activity.fields[i];
    if (!entry || groups.has(entry.group) || field?.id !== 'f' + (i + 1) || field.kind !== 'single' || field.label !== entry.label ||
        !Array.isArray(field.options) || field.options.length !== 5 || field.options[4] !== '不认识') return null;
    const expected = bank.groups[entry.group].map(item => item.meaning);
    if (!expected.every(meaning => field.options.includes(meaning))) return null;
    const selected = Object.hasOwn(answers, field.id) ? answers[field.id] : null;
    if (!Number.isInteger(selected) || selected < 0 || selected > 4) return null;
    const correct = field.options[selected] === entry.meaning, unknown = selected === 4;
    groups.add(entry.group);
    counts[entry.band]++;
    vocabularyResults.push({ id: entry.id, band: entry.band, correct, unknown });
    const profile = bank.legacy ? '' : [SMART_LEARNING_VOCABULARY_BANDS[entry.band],
      ...smartLearningWordLevels(entry.word, entry.pos).map(item => item.source + ' ' + item.level),
      ...smartLearningExamWordTags(entry)].join(' · ');
    review.push({ word: entry.word, correctAnswer: entry.meaning, selected: field.options[selected], correct, unknown,
      ...(profile ? { profile } : {}) });
  }
  if (counts.some(n => n !== size / 4) || activity.sourceId !== smartLearningVocabularySourceId(groups, bank.version)) return null;
  const correct = review.filter(row => row.correct).length;
  const unknown = review.filter(row => row.unknown).length;
  const missed = review.filter(row => !row.correct);
  const verdict = correct === size ? 'secure' : correct ? 'partial' : 'needs_work';
  const observed = '这组词义辨认题答对 ' + correct + '/' + size + '，不认识 ' + unknown + ' 个，错选 ' + (size - correct - unknown) + ' 个。';
  const next = missed[0] || review[0];
  return {
    verdict, verdictLabel: '词义辨认 · ' + correct + '/' + size, score: null, skill: '词汇量', evidence: observed,
    summary: observed + '单组结果只反映这些词的辨认表现。',
    strength: correct ? '认出了 ' + review.filter(row => row.correct).slice(0, 4).map(row => row.word).join('、') + ' 等词的一个义项。' : '',
    correction: missed.map(row => row.word + ' → ' + row.correctAnswer + (row.unknown ? '' : '（你选了“' + row.selected + '”）')).join('，'),
    nextStep: '这组结果只反映词义辨认。' + next.word + ' 在新语境中的理解和使用仍需另看。',
    abilityEvidence: [{ dimension: '词汇量', observed, estimate: '英译中辨认 · 本组 ' + correct + '/' + size, confidence: 'low', verdict }],
    vocabularyResults, vocabularyReview: review
  };
}

// Packing is per version: retain the first exposure to each group even if
// it overlaps an older edition. The chronological union is filtered on read.
function* smartLearningVocabularyFirstAttempts(records, onlyBank) {
  const seen = new Map();
  const time = row => typeof row.at === 'number' ? row.at : Date.parse(row.at) || 0;
  const attempts = records.filter(row => Array.isArray(row?.vocabularyResults) && (!row.source || row.source === 'vocabulary'))
    .sort((a, b) => time(a) - time(b));
  for (const record of attempts) {
    for (const result of record.vocabularyResults) {
      if (typeof result?.id !== 'string') continue;
      const bank = onlyBank || smartLearningVocabularyBank(result.id.split(':', 1)[0]);
      if (!bank) continue;
      const entry = bank.entries.get(result?.id);
      if (!entry || seen.get(bank)?.has(entry.group) || (result.band != null && result.band !== entry.band) ||
          typeof result.correct !== 'boolean' || typeof result.unknown !== 'boolean' || (result.correct && result.unknown)) continue;
      // Prior exposure, even if excluded, rules out a later independent first attempt.
      if (!seen.has(bank)) seen.set(bank, new Set());
      seen.get(bank).add(entry.group);
      yield { version: bank.version, record, entry, result };
    }
  }
}

// The general activity log is short. Store just a record key, time, two flags
// and a fixed-width base-36 code per tested word, never the question text.
// Word indices are stable only within a version of the bundled table.
function smartLearningVocabularyRecords(goal) {
  if (!goal || typeof getSetting !== 'function') return [];
  const saved = getSetting(SMART_LEARNING_VOCABULARY_STORE, []);
  const byId = new Map();
  for (const target of Array.isArray(saved) ? saved : []) {
    if (target?.goal !== goal || !Array.isArray(target.rows) || !target.version) continue;
    const bank = smartLearningVocabularyBank(target.version);
    if (!bank) continue;
    for (const row of target.rows) {
      const data = smartLearningDecodeVocabularyRecord(row, bank, goal);
      if (data) byId.set(data.id, data);
    }
  }
  // Include pre-archive attempts and the newest corrections still in memory.
  for (const row of typeof smartLearningLog === 'function' ? smartLearningLog(goal) : []) {
    if (row?.source !== 'vocabulary' || !row.id) continue;
    if (Array.isArray(row.vocabularyResults)) byId.set(row.id, row);
    else if (row.compact && byId.has(row.id)) {
      const archived = byId.get(row.id);
      byId.set(row.id, { ...archived, excluded: row.excluded ?? archived.excluded,
        assisted: archived.assisted || smartLearningVocabularyAided(row) });
    }
  }
  return [...byId.values()];
}

function smartLearningDecodeVocabularyRecord(row, bank, goal) {
    const { width } = bank;
    if (!Array.isArray(row)) return;
    const [id, at, flags, text] = row;
    if (!id || typeof id !== 'string' || !Number.isFinite(at) || !Number.isInteger(flags) || flags < 0 || flags > 3 ||
        typeof text !== 'string' || !/^[a-z0-9]+$/.test(text) || text.length % width || text.length > width * 12) return;
    const vocabularyResults = [];
    for (let i = 0; i < text.length; i += width) {
      const value = parseInt(text.slice(i, i + width), 36), outcome = value % 4;
      const entry = bank.items[Math.floor(value / 4)];
      if (!entry) break;
      vocabularyResults.push({ id: entry.id, band: entry.band, correct: outcome === 1, unknown: outcome === 2, excluded: outcome === 3 });
    }
    if (vocabularyResults.length * width === text.length) return {
      id, at, source: 'vocabulary', goalKey: goal, assisted: !!(flags & 1), excluded: !!(flags & 2), vocabularyResults
    };
}

function smartLearningVocabularyAided(record) {
  return !!(record.assisted || record.repeated || ['assisted', 'repeat'].includes(record.attemptKind) ||
    ['seen', 'guess'].includes(record.selfReport));
}

function smartLearningRememberVocabulary(record) {
  const goal = record?.goalKey;
  if (!goal || record.source !== 'vocabulary' || !record.id ||
      typeof getSetting !== 'function' || typeof setSetting !== 'function') return;
  const records = smartLearningVocabularyRecords(goal);
  const index = records.findIndex(item => item.id === record.id);
  // Older activity log entries carry correction flags only. The compact
  // archive still owns the original word indices and their outcomes.
  if (!Array.isArray(record.vocabularyResults)) {
    if (!record.compact || index < 0) return;
    const archived = records[index];
    record = { ...archived, excluded: record.excluded ?? archived.excluded };
  }
  const bank = smartLearningVocabularyBank(String(record.vocabularyResults[0]?.id || '').split(':')[0]);
  if (!bank) return;
  if (index < 0) records.push(record);
  else records[index] = record;
  const packed = new Map();
  for (const { record: attempt, entry, result } of smartLearningVocabularyFirstAttempts(records, bank)) {
    if (!packed.has(attempt.id)) {
      const at = typeof attempt.at === 'number' ? attempt.at : Date.parse(attempt.at) || 0;
      const flags = (smartLearningVocabularyAided(attempt) ? 1 : 0) + (attempt.excluded ? 2 : 0);
      packed.set(attempt.id, [attempt.id, at, flags, '']);
    }
    const outcome = result.assisted || result.excluded ? 3 : result.unknown ? 2 : result.correct ? 1 : 0;
    packed.get(attempt.id)[3] += (entry.index * 4 + outcome).toString(36).padStart(bank.width, '0');
  }
  if (!packed.size) return;
  const saved = getSetting(SMART_LEARNING_VOCABULARY_STORE, []);
  const others = Array.isArray(saved) ? saved.filter(item => item?.goal && (item.goal !== goal || item.version !== bank.version)) : [];
  // Match the working set of one current goal and twelve archived goals.
  const current = { goal, version: bank.version, rows: [...packed.values()] };
  const keep = new Set([goal, ...others.map(item => item.goal)]);
  const recent = new Set([...keep].slice(0, 13));
  setSetting(SMART_LEARNING_VOCABULARY_STORE, [current, ...others.filter(item => recent.has(item.goal))]);
}

// A distractor from a previous edition may now be the target, or one of
// its choices. Visit all four words, even for excluded or assisted samples.
// Do not pool estimates across editions: strata and eligible sets differ.
function* smartLearningVocabularySamples(records) {
  if (!Array.isArray(records)) return;
  const seen = new Set();
  for (const sample of smartLearningVocabularyFirstAttempts(records)) {
    const { version, record, entry, result } = sample;
    const group = smartLearningVocabularyBank(version).groups[entry.group];
    const overlap = group.some(item => seen.has(item.word));
    for (const item of group) seen.add(item.word);
    if (!overlap && !smartLearningVocabularyAided(record) && !record.excluded && !result.assisted && !result.excluded)
      yield sample;
  }
}

function* smartLearningIndependentWords(records, bank = smartLearningVocabularyBank()) {
  if (!bank) return;
  for (const sample of smartLearningVocabularySamples(records)) if (sample.version === bank.version) yield sample;
}

function smartLearningVocabularySummary(records, version = SMART_LEARNING_VOCABULARY_VERSION) {
  if (!Array.isArray(records) || !records.length) return null;
  const bank = smartLearningVocabularyBank(version);
  if (!bank || !Array.isArray(records)) return null;
  const labels = bank.legacy ? ['标注 ≥25 次', '标注 8–24 次', '标注 3–7 次', '标注 1–2 次'] : SMART_LEARNING_VOCABULARY_BANDS;
  const bands = bank.bands.map((groups, i) => ({
    name: labels[i], size: groups.length * 4, total: 0, correct: 0, unknown: 0
  }));
  for (const { entry, result } of smartLearningIndependentWords(records, bank)) {
    const band = bands[entry.band];
    band.total++;
    if (result.correct) band.correct++;
    if (result.unknown) band.unknown++;
  }
  const total = bands.reduce((sum, band) => sum + band.total, 0);
  if (!total) return null;
  const minimum = SMART_LEARNING_VOCABULARY_MINIMUM;
  const remaining = bands.reduce((sum, band) => sum + Math.max(0, minimum - band.total), 0);
  const size = bank.entries.size;
  const base = { version, bands, size, total, minimumPerBand: minimum, remaining };
  const scope = '仅限本表 ' + size + ' 个英文词的指定词义辨认。' + (bank.legacy ? '按 WordNet 的词义标注次数分层' : '按 wordfreq 的英语词频分层') +
    '，不代表英语总词汇量、主动用词或 CEFR 等级。';
  if (remaining) return {
    ...base, estimate: null, range: null, label: '词义辨认 · 已测 ' + total + ' 词',
    detail: '每层至少需要 ' + minimum + ' 个独立样本，还缺 ' + remaining + ' 个。' + scope
  };

  // Guess correction: right +1, wrong -1/3, explicit unknown 0. Blind guesses
  // have zero expectation. Weight each stratum by its actual number of words.
  // Hoeffding's two-sided bound for a stratified random sample, range width 4/3.
  let weighted = 0, squaredWeights = 0;
  for (const band of bands) {
    const wrong = band.total - band.correct - band.unknown;
    weighted += band.size * (band.correct - wrong / 3) / band.total;
    squaredWeights += band.size ** 2 / band.total;
  }
  const radius = (4 / 3) * Math.sqrt(Math.log(40) * squaredWeights / 2);
  // Extensive systematic errors invalidate the blind-guess assumption. Don't
  // clip an entirely negative interval into a misleadingly precise [0, 0].
  if (weighted + radius < 0) return {
    ...base, estimate: null, range: null, label: '词义辨认 · 已测 ' + total + ' 词',
    detail: '错选比例过高，暂时无法可靠估算。请确认题目的词性，不确定时选「不认识」。' + scope
  };
  const clamp = n => Math.max(0, Math.min(size, n));
  const estimate = bands.every(band => band.correct === band.total) ? size : clamp(10 * Math.round(weighted / 10));
  const range = [clamp(10 * Math.floor((weighted - radius) / 10)), clamp(10 * Math.ceil((weighted + radius) / 10))];
  return {
    ...base, estimate, range, label: '本表约能认出 ' + estimate + ' / ' + size + ' 词',
    detail: '已测 ' + total + ' 词。按各层规模加权，四选一错选扣 1/3，不认识记 0。随机独立抽样下的 95% 参考范围为 ' +
      range.join('–') + ' 词，不含题目歧义、查词或学习变化造成的偏差。' + scope
  };
}
