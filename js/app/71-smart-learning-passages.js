/* ============================================================
   App module: Smart Learning passage catalogue and private question previews.
   The catalogue is derived exclusively from the bundled Shanghai papers.
   Neither raw file paths nor a model-supplied question can become an original.
   ============================================================ */
'use strict';

const SMART_LEARNING_PASSAGE_TYPES = Object.freeze({
  reading: ['阅读理解', '阅读理解'], cloze: ['完形填空', '词汇与语法运用'],
  grammar: ['语法填空', '词汇与语法运用'], 'eleven-ten': ['十一选十', '词汇与语法运用'],
  'six-four': ['六选四', '阅读理解'], summary: ['概要写作', '概要写作'],
  writing: ['书面表达', '书面表达'], translate: ['翻译', '翻译'], listening: ['听力理解', '听力理解']
});

function smartLearningPassageMenu(profile) {
  if (profile.goal && !smartLearningIsLanguageProfile(profile)) return;
  if (/不要.{0,4}(题库|真题)|不做.{0,4}(真题|题库)|只用.{0,4}(资料|材料)/.test(profile.constraints || '')) return;
  const types = Object.keys(SMART_LEARNING_PASSAGE_TYPES).filter(type => smartLearningBankRows(type).length);
  if (!types.length) return;
  const recent = smartLearningTutorRows(profile.goal).filter(row => row.passageId).slice(-3)
    .map(row => ({ id: row.passageId, label: row.passageLabel }));
  return { types, regex: typeof Worker === 'function', recent };
}

function smartLearningPassageBody(row, type) {
  if (type === 'summary') return String(row.passage || '').split(/【(?:参考)?答案】/)[0]
    .replace(/\s*71[.．]\s*_{8,}\s*$/, '').trim();
  return (row.passage || '').trim();
}

function smartLearningPassageMinutes(item, count = item.questions.length) {
  if (item.type === 'listening') return item.fullAudio ? 25 : count === 1 ? 2 : 4;
  if (item.open) return { translate: 2, summary: 10, writing: 18 }[item.type];
  const words = item.material.split(/\s+/).length;
  return Math.max(2, Math.ceil(words / 155 + count * (item.type === 'reading' ? 1 : 0.55)));
}

function smartLearningPassages(type) {
  if (!Object.hasOwn(SMART_LEARNING_PASSAGE_TYPES, type)) return [];
  const [label, dimension] = SMART_LEARNING_PASSAGE_TYPES[type];
  const items = [], seen = new Map();
  for (const row of smartLearningBankRows(type)) {
    if (!row?.paperTitle || !row.id || (!row.origin && !(type === 'listening' && row.id === window.SHANGHAI_2027_EXAM?.listeningId))) continue;
    const base = { type, paper: row.paperTitle, year: Number(row.year), label, dimension,
      id: row.id, readingType: row.readingType || '', evidenceGroup: row.id };
    const questions = row.questions || row.answers?.map(answer => ({ answer }));
    if (type === 'listening') {
      if (!Array.isArray(questions) || !questions.length) continue;
      const choice = (q, i) => ({ number: i + 1, stem: q.question || '', options: q.options, key: q.answer, audio: q.audio });
      if (row.id === window.SHANGHAI_2027_EXAM?.listeningId) {
        const groups = new Map();
        questions.forEach((q, i) => {
          const clip = q.passageAudio || q.audio;
          if (!clip || !q.transcript) return;
          if (!groups.has(clip)) groups.set(clip, { ...base, id: row.id + ':part' + (i + 1),
            evidenceGroup: row.id + ':' + clip.split('/').pop(), material: q.transcript, questions: [], stimulus: q.passageAudio });
          groups.get(clip).questions.push(choice(q, i));
        });
        items.push(...groups.values());
      } else if (row.script && row.audioFile) {
        // This recording contains the entire paper. Do not infer clip boundaries.
        items.push({ ...base, material: row.script, fullAudio: row.audioFile, questions: questions.map(choice) });
      }
      continue;
    }
    const material = smartLearningPassageBody(row, type);
    if (material) {
      const normalized = material.toLowerCase().replace(/\s+/g, ' ');
      if (!seen.has(normalized)) seen.set(normalized, row.id);
      base.evidenceGroup = seen.get(normalized);
    }
    if (['translate', 'summary', 'writing'].includes(type)) {
      const stem = type === 'summary' ? row.taskPrompt : row.prompt;
      if (stem && (type !== 'summary' || material)) items.push({ ...base, material, open: true, questions: [
        { number: 1, stem, key: row.ref || row.referenceSummary || row.reference || '' }
      ] });
    } else if (material && Array.isArray(questions) && questions.length) {
      const shared = row.options;
      items.push({ ...base, material, shared, questions: questions.map((q, i) => ({
        number: i + 1, stem: q.q || '第 ' + (i + 1) + ' 空', options: q.options || shared,
        key: type === 'eleven-ten' ? shared?.indexOf(q.answer) : q.answer
      })) });
    }
  }
  return items;
}

function smartLearningPassageLabel(item) {
  const numbers = item.questions.map(q => q.number);
  return item.paper + ' · ' + item.label + (item.readingType ? ' ' + item.readingType + ' 篇' : '') +
    (item.type === 'listening' ? item.fullAudio ? ' · 整卷' : ' · 第 ' + numbers[0] +
      (numbers.length > 1 ? '–' + numbers.at(-1) : '') + ' 题' : '');
}

function smartLearningCurrentPassage(id, type) {
  return smartLearningPassages(type).find(item => item.id === id);
}

function smartLearningPassageSelection(item, numbers) {
  if (!item) return null;
  if (numbers === undefined) return item.questions;
  if (!Array.isArray(numbers) || !numbers.length || !numbers.every(Number.isInteger) ||
      numbers.length !== new Set(numbers).size) return null;
  const selected = item.questions.filter(q => numbers.includes(q.number));
  return selected.length === numbers.length ? selected : null;
}

function smartLearningPassageAnswer(q) {
  return Array.isArray(q.options) ? String.fromCharCode(65 + q.key) + '. ' + q.options[q.key] : q.key;
}

function smartLearningRegexMatches(query, flags, texts) {
  const unavailable = { error: 'unavailable', message: '此环境无法隔离运行正则，请改用关键词。' };
  if (typeof Worker !== 'function') return Promise.resolve(unavailable);
  const controller = new AbortController();
  smartLearningRequests.set(controller, 'bank_search');
  return new Promise(resolve => {
    let worker, timer, closed = false;
    const finish = result => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      worker?.terminate();
      smartLearningRequests.delete(controller);
      resolve(result);
    };
    controller.signal.addEventListener('abort', () => finish({ error: 'cancelled' }), { once: true });
    try {
      worker = new Worker(new URL('js/learning-bank-search-worker.js?v=568848575088a860', document.baseURI), { name: 'Learning bank search' });
      worker.onmessage = event => finish(event.data);
      worker.onerror = () => finish(unavailable);
      timer = setTimeout(() => finish({ error: 'time_limit', message: '正则检索超过两秒，已停止。请缩小题型范围或简化表达式。' }), 2000);
      worker.postMessage({ query, flags, texts });
    } catch (_) { finish(unavailable); }
  });
}

function smartLearningPassageSearchFields(item, fields) {
  const values = [];
  const add = (field, text, number) => {
    if (fields.includes(field) && typeof text === 'string' && text) values.push({ field, text, number });
  };
  add('paper', smartLearningPassageLabel(item));
  add('passage', item.material);
  if (item.shared) for (const text of item.shared) add('options', text);
  for (const q of item.questions) {
    add('question', q.stem, q.number);
    if (!item.shared && q.options) for (const text of q.options) add('options', text, q.number);
    add('answer', smartLearningPassageAnswer(q), q.number);
  }
  return values;
}

function smartLearningPassageIntent(args) {
  return args.scope === 'passage' || ['type', 'mode', 'query', 'flags', 'fields', 'year', 'paper', 'readingType', 'offset', 'unseen']
    .some(key => args[key] !== undefined);
}

function smartLearningPassageTypes(args, menu) {
  return (menu?.types || []).filter(type => {
    if (args.type && args.type !== 'all') return type === args.type;
    if (!args.dimension) return true;
    return args.dimension === type || SMART_LEARNING_PASSAGE_TYPES[type]?.includes(args.dimension);
  });
}

async function smartLearningSearchPassages(args, profile, context, options) {
  const types = smartLearningPassageTypes(args, context.availableTools?.passages);
  if (!types.length) return { error: 'unavailable', message: '本轮此类原题不可用，请检查可用题型或学习者的约定。' };
  const fields = args.fields || ['passage', 'question', 'options', 'paper'];
  if (!Array.isArray(fields) || !fields.length || !fields.every(field => ['passage', 'question', 'options', 'answer', 'paper'].includes(field)))
    return { error: 'invalid_fields', message: '请用 passage、question、options、answer 或 paper。' };
  const query = args.query ?? args.topic ?? '';
  if (typeof query !== 'string' || query.length > 256 || args.mode && !['text', 'regex'].includes(args.mode))
    return { error: 'invalid_query', message: '查询最长 256 字，可用 text 或 regex。' };
  const clean = text => String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const paper = clean(args.paper || '');
  const excluded = new Set(options.excludeIds || []);
  // Excluding a judgment does not make its material unseen again.
  const history = new Set(smartLearningLog(profile.goal)
    .flatMap(row => [row.evidenceKey, 'group:' + row.sourceId, 'group:' + row.sourceId?.split(':q')[0]]));
  const exposure = {};
  const practicedElsewhere = smartLearningPracticeExposures(profile, exposure);
  const known = new Set(smartLearningBaselineFor(profile)?.exposures || []);
  const entries = [];
  const texts = [];
  for (const type of types) for (const item of smartLearningPassages(type)) {
    if (args.year && Number(args.year) !== item.year || paper && !clean(item.paper).includes(paper) ||
        args.readingType && String(args.readingType).toUpperCase() !== item.readingType ||
        excluded.has(item.id) || excluded.has(item.evidenceGroup)) continue;
    const evidenceKey = item.open ? 'source:' + item.id : 'group:' + item.evidenceGroup;
    const practiced = history.has('group:' + item.evidenceGroup) || history.has(evidenceKey) ||
      practicedElsewhere.has(item.evidenceGroup) || known.size > 0 && known.has(smartLearningEvidenceDigest(evidenceKey));
    if (args.unseen && practiced) continue;
    const values = query ? smartLearningPassageSearchFields(item, fields) : [];
    for (const value of values) { value.index = texts.length; texts.push(value.text); }
    entries.push({ item, practiced, values });
  }
  const regex = args.mode === 'regex' || (!args.mode && /^\/.+\/[a-z]*$/is.test(query));
  let hits;
  if (regex) {
    const response = await smartLearningRegexMatches(query, args.flags, texts);
    if (response.error) return response;
    hits = response.hits;
  } else if (query) {
    const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
    hits = texts.map(value => {
      const normalized = value.normalize('NFKC').toLowerCase();
      return terms.every(word => normalized.includes(word));
    });
  }
  const matches = entries.filter(({ values }) => !query || values.some(value => hits[value.index]));
  const offset = Math.max(0, Math.min(10000, parseInt(args.offset, 10) || 0));
  const limit = Math.max(1, Math.min(8, parseInt(args.count, 10) || 5));
  const passages = matches.slice(offset, offset + limit).map(({ item, practiced, values }) => {
    const matched = values.filter(value => hits?.[value.index]);
    const numbers = item.questions.map(q => q.number);
    options.agent.passages.set(item.id, item);
    return { id: item.id, type: item.type, label: smartLearningPassageLabel(item), questionNumbers: numbers,
      preview: (item.material || item.questions[0].stem).slice(0, 145),
      minutesForAll: smartLearningPassageMinutes(item), practiced,
      ...(context.sessionConditions?.lowInput ? { typedResponses: item.questions.filter(q => !q.options).length } : {}),
      ...(matched.length ? { matchedFields: [...new Set(matched.map(value => value.field))],
        matchedQuestions: [...new Set(matched.map(value => value.number).filter(Boolean))] } : {}),
      ...(item.fullAudio ? { audio: '仅有整卷原音，选题也需听完整卷' } : {}),
      ...(item.open ? { feedback: '导师评阅' } : {}) };
  });
  const checked = exposure.available ? types.filter(type => !['writing', 'translate', 'summary'].includes(type)) : [];
  const practiceCheck = { types: checked, basis: 'practiced 和 unseen 已核对当前目标保留的智能学习记录。' +
    (checked.length ? '列出的题型另核对同账号普通练习的已答原题，听力还查已交全真模拟。按原卷材料或共用音频去重。' :
      '本次未覆盖普通练习。') + '未匹配表示在可查范围内未做过。无可核对编号、过期和站外记录不能确认。' };
  return { total: matches.length, passages, practiceCheck, ...(matches.length > offset + limit ? { nextOffset: offset + limit } : {}),
    ...(!matches.length ? { message: '无匹配。可缩小查询词、修改检索字段或放宽筛选。' } : {}) };
}

function smartLearningPreviewPassage(candidate, agent) {
  if (!candidate.sourceId) return;
  const rowId = candidate.sourceId.replace(/:q\d+$/, '');
  const type = rowId.startsWith('sh-exam:') ? rowId.split(':')[1] : 'summary';
  const item = smartLearningPassages(type).find(entry => entry.id === rowId || entry.evidenceGroup === candidate.evidenceGroup);
  if (item) {
    agent.passages.set(item.id, item);
    return item.id;
  }
}

function smartLearningReadPassage(args, context, options) {
  const { agent } = options;
  const menu = context.availableTools?.passages;
  let item = agent.passages.get(args.id);
  if (!item && menu?.recent?.some(source => source.id === args.id)) {
    for (const type of menu.types) {
      item = smartLearningCurrentPassage(args.id, type);
      if (item) { agent.passages.set(item.id, item); break; }
    }
  }
  if (!item || !menu?.types?.includes(item.type)) return { error: 'unknown_passage', message: '请先按篇搜索，再用结果中的 id 查阅。' };
  const selected = smartLearningPassageSelection(item, args.questionNumbers);
  if (!selected) return { error: 'invalid_numbers', questionNumbers: item.questions.map(q => q.number) };
  const questions = selected.map(q => ({
    number: q.number, stem: q.stem, ...(!item.shared && q.options ? { options: q.options } : {}),
    answerForTutorOnly: smartLearningPassageAnswer(q)
  }));
  const images = /\[\[exam-image:/.test(item.material + JSON.stringify(questions));
  const read = agent.readPassages.get(item.id) || new Set();
  for (const q of selected) read.add(q.number);
  agent.readPassages.set(item.id, read);
  return { id: item.id, label: smartLearningPassageLabel(item), type: item.type,
    material: item.material, questions, ...(item.shared ? { sharedOptions: item.shared } : {}),
    allNumbers: item.questions.map(q => q.number), minutes: smartLearningPassageMinutes(item, selected.length),
    ...(item.open ? { feedback: '开放题，仅导师评阅。' } : {}),
    ...(images ? { imageNote: '含原卷配图。按图位对应本轮实际收到的原图。未收到图片或读不清时不要猜测图中信息。' } : {}),
    ...(item.type === 'listening' ? { audio: item.fullAudio ? '整卷原音，部分选题也要听完整卷。' : '原音按题组播放。' } : {}),
    private: '仅供导师选材，查阅不会发题。不要把答案或听力稿写入作答前的讲解。' };
}
