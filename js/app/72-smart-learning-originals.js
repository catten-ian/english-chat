/* ============================================================
   App module: Smart Learning original sets and optional material for tutor-created tasks.
   Answers stay in the trusted catalogue until the learner submits the set.
   ============================================================ */
'use strict';

function smartLearningOriginalFields(item, questions) {
  const fields = questions.map(q => ({ id: 'q' + q.number, kind: q.options ? 'single' : 'text',
    label: item.type === 'listening' ? '第 ' + q.number + ' 题' :
      item.type === 'reading' ? q.number + '. ' + q.stem : q.stem,
    ...(q.options ? { options: q.options } : { placeholder: '填写第 ' + q.number + ' 空' }) }));
  const clean = smartLearningNormalizeFields(fields, 24);
  if (clean.length !== fields.length || clean.some((f, i) => f.label !== fields[i].label.trim() ||
    f.options?.some((option, j) => option !== fields[i].options[j].trim()))) return null;
  return clean;
}

function smartLearningOriginalAudio(item, questions) {
  if (item.type !== 'listening') return [];
  if (item.fullAudio) return /^img\/listening\/exams\/[a-f0-9]{16}\.mp3$/.test(item.fullAudio) ? [item.fullAudio] : [];
  const urls = [...(item.stimulus ? [item.stimulus] : []), ...questions.map(q => q.audio)];
  return urls.every(url => /^img\/exam-assets\/shanghai-2027-1\/bkres\/\d+\.mp3$/.test(url)) ? urls : [];
}

function smartLearningNewOriginal(item, questions, use, profile) {
  const size = questions.length;
  const full = size === item.questions.length;
  const listening = item.type === 'listening';
  const source = item.open ? 'bank_writing' : 'bank_set';
  const urls = smartLearningOriginalAudio(item, questions);
  if (listening && !urls.length) return null;
  const numbers = questions.map(q => q.number);
  const title = item.label + (item.readingType ? ' ' + item.readingType + ' 篇' : '') +
    (item.open ? ' · 原题' : full ? ' · 全部 ' + size + ' 题' : ' · 第 ' + numbers.join('、') + ' 题');
  const prompt = item.open ? questions[0].stem : ({
    reading: '根据原文，为每道题选出最恰当的答案。',
    cloze: '结合上下文，为所选空格选择最恰当的词语。',
    grammar: '根据上下文填写正确的词或所给词的适当形式。',
    'eleven-ten': '从词表中选择合适的词填空，每词最多使用一次。',
    'six-four': '选择能衔接上下文的句子，每句最多使用一次。',
    listening: '听完录音和提问，再选出最恰当的答案。'
  })[item.type];
  const fields = !item.open && smartLearningOriginalFields(item, questions);
  if (!item.open && !fields) return null;
  const activity = smartLearningNormalizeActivity({
    type: use.diagnostic ? 'diagnosis' : listening ? 'listening' : item.type === 'translate' ? 'translation' : item.open ? 'writing' : 'question',
    track: 'exam', title, prompt,
    instructions: item.fullAudio ? '本卷只有完整录音，会从头连续播放全部题目。只需回答列出的题号。' :
      !item.open && !full ? '只需回答列出的题号，其余部分保留原样。' : '',
    estimatedMinutes: smartLearningPassageMinutes(item, size),
    diagnosticDimensions: [item.dimension], diagnosticMethod: item.label + ' · 原题',
    diagnosticReason: use.reason || '看你能否在完整的试卷语境里独立完成' + item.label + '。',
    timeLimitSeconds: use.timeLimitSeconds,
    ...(item.open ? { answer: questions[0].key, rubric: ['根据原题要求评阅，接受合理的不同表达。'] } : {})
  }, { source, sourceId: item.id, profile, goalKey: profile.goal });
  if (!activity) return null;
  const material = listening ? '' : item.material;
  return { ...activity, material, track: 'exam', passageId: item.id, passageType: item.type,
    ...(use.cefr && typeof smartLearningCefrTargets === 'function' ? { cefr: smartLearningCefrTargets(use.cefr) } : {}),
    questionNumbers: numbers, evidenceGroup: item.open ? undefined : item.evidenceGroup,
    sourceLabel: smartLearningPassageLabel(item) + (item.open ? ' · 原题，导师反馈' : ' · 题库原题'),
    ...(item.open ? { answer: questions[0].key || '' } : { fields, responses: {}, checkpoint: size > 1, layout: use.layout === 'together' ? 'together' : 'steps' }),
    ...(listening ? { audioUrl: urls[0], audioPlaylist: urls, fullAudio: !!item.fullAudio } : {}) };
}

function smartLearningResolvePassage(use, profile, context, options) {
  const item = options.agent?.passages?.get(use.id);
  if (!item || !context.availableTools.passages?.types?.includes(item.type)) return { problem: '请选择本轮实际查到的篇目 id。' };
  if (use.kind === 'article') {
    if (!item.material || item.type === 'listening') return { problem: '只展示原文适用于有阅读材料的篇目，不能展示听力稿。' };
    return { article: { passageId: item.id, passageType: item.type, passageLabel: smartLearningPassageLabel(item) } };
  }
  const questions = smartLearningPassageSelection(item, use.questionNumbers);
  if (!questions) return { problem: '题号必须属于这篇材料且不重复。省略 questionNumbers 即选全部原题。' };
  if (item.type === 'listening' && (smartLearningSessionConditions().textOnly ||
      /不方便听|静音|没带耳机|不听|不做听力|文字练习|不能听|只用文字/.test(profile.constraints + ' ' + profile.interests)))
    return { problem: '当前只方便文字练习，可以另选阅读材料。' };
  if (use.timeLimitSeconds !== undefined && (!Number.isInteger(use.timeLimitSeconds) || use.timeLimitSeconds < 10 || use.timeLimitSeconds > 3600))
    return { problem: '可选的 timeLimitSeconds 需要是 10–3600 秒的整数。' };
  const activity = smartLearningNewOriginal(item, questions, use, profile);
  if (!activity) return { problem: '此篇原题或原音不完整，请另选材料。' };
  if (activity.estimatedMinutes > context.availableMinutes) return { problem: '所选原题约需 ' + activity.estimatedMinutes +
    ' 分钟。若学习者指定整组，告知所需时间并询问是否延长，不要自行减少题目。' };
  return { activity };
}

// An ordinary original exercise needs no provenance metadata. Optionally
// import a passage as material without binding the exercise to question IDs.
function smartLearningCreateTutorActivity(raw, profile, options) {
  const item = raw?.materialPassageId && options.agent?.passages?.get(raw.materialPassageId);
  if (raw?.materialPassageId && (!item?.material || item.type === 'listening')) return null;
  const activity = smartLearningNormalizeActivity(item ? { ...raw, material: item.material } : raw,
    { source: 'tutor', profile, goalKey: profile.goal });
  if (item && activity) {
    activity.material = item.material;
    activity.originalMaterial = true;
    activity.evidenceGroup = item.evidenceGroup;
  }
  return activity;
}

// A typed non-answer in a grammar gap is a participation signal. Run this
// only at submission, so typing a prefix never hides the editor or a draft.
function smartLearningOriginalNonAnswer(q, value) {
  if (q.options || typeof value !== 'string' || !value.trim() || typeof q.key !== 'string') return '';
  const text = value.trim().toLowerCase();
  if (q.key.split(/[/|]/).some(answer => answer.trim().toLowerCase() === text)) return '';
  if (/^(?:n\/a|跳过|略过|skip)$/i.test(text)) return 'skipped';
  if (/^(?:我)?(?:暂时|现在)?(?:不便|不方便|没法)(?:输入|作答|打字)[。.!！]?$/.test(text)) return 'inconvenient';
  const reason = smartLearningResponseOmission(value, q.key);
  return reason === 'omitted' ? 'skipped' : reason;
}

function smartLearningOriginalMarks(activity, responses) {
  if (activity.source !== 'bank_set' || !activity.fields.some(field => field.kind === 'text')) return {};
  const item = smartLearningCurrentPassage(activity.passageId, activity.passageType);
  const questions = smartLearningPassageSelection(item, activity.questionNumbers);
  const marks = {};
  for (const q of questions || []) {
    const id = 'q' + q.number;
    const field = activity.fields.find(field => field.id === id);
    if (!field || smartLearningFieldOmission(activity, field, responses[id])) continue;
    const reason = smartLearningOriginalNonAnswer(q, responses[id]);
    if (reason) marks[id] = reason;
  }
  return marks;
}

function smartLearningGradeOriginal(activity) {
  const item = smartLearningCurrentPassage(activity.passageId, activity.passageType);
  const selected = smartLearningPassageSelection(item, activity.questionNumbers);
  if (!selected || item.open || activity.sourceId !== item.id || activity.evidenceGroup !== item.evidenceGroup ||
      activity.material !== (item.type === 'listening' ? '' : item.material) ||
      JSON.stringify(activity.fields) !== JSON.stringify(smartLearningOriginalFields(item, selected)) ||
      JSON.stringify(activity.audioPlaylist || []) !== JSON.stringify(smartLearningOriginalAudio(item, selected))) return null;
  const reviews = [], fieldFeedback = [], omitted = [];
  for (const [index, q] of selected.entries()) {
    const field = activity.fields[index];
    const value = smartLearningFieldValue(field, activity.responses?.[field.id]);
    const reason = smartLearningFieldOmission(activity, field, value) || smartLearningOriginalNonAnswer(q, value);
    if (reason) { omitted.push({ number: q.number, reason }); continue; }
    if (smartLearningFieldMissing(field, value) || (q.options ? !q.options[q.key] : !q.key)) return null;
    const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase();
    const ok = q.options ? value === q.key : q.key.split(/[/|]/).some(answer => normalize(answer) === normalize(value));
    const correct = smartLearningPassageAnswer(q);
    const chosen = q.options ? String.fromCharCode(65 + value) + '. ' + q.options[value] : value.trim();
    reviews.push({ number: q.number, chosen, correct, ok });
    fieldFeedback.push({ id: field.id, verdict: ok ? 'secure' : 'needs_work',
      comment: (ok ? '答对了' : '再看看') + ' · 题库答案 ' + correct });
  }
  if (!reviews.length) return null;
  const count = reviews.filter(row => row.ok).length, total = reviews.length;
  const score = omitted.length ? null : Math.round(100 * count / total);
  const verdict = count === total ? 'secure' : count * 2 >= total ? 'partial' : 'needs_work';
  const paper = typeof smartLearningPaperReference === 'function' ? smartLearningPaperReference(activity) : null;
  const weights = paper ? reviews.map(q => smartLearningQuestionPoints(paper.row, paper.type, q.number)) : [];
  const points = weights.length && weights.every(Number.isFinite) ? {
    earned: reviews.reduce((sum, review, i) => sum + (review.ok ? weights[i] : 0), 0),
    outOf: weights.reduce((sum, value) => sum + value, 0) } : null;
  const evidence = item.label + ' · ' + (omitted.length ? '已答 ' : '') + total + ' 题中答对 ' + count + ' 题。' +
    (points ? '已答题得 ' + points.earned + '/' + points.outOf + ' 分。' : '') +
    (omitted.length ? '第 ' + omitted.map(q => q.number).join('、') + ' 题未评价。' : '');
  const missed = reviews.filter(row => !row.ok).map(row => row.number);
  return { score, verdict, verdictLabel: (omitted.length ? '已答部分' : '题库核对') + ' · ' + count + '/' + total,
    ...(omitted.length ? { omitted } : {}),
    summary: evidence, skill: item.dimension, evidence, fieldFeedback, reviews, ...(points ? { points } : {}),
    correction: missed.length ? '复查第 ' + missed.join('、') + ' 题，找出最能支持答案的线索。' : '',
    nextStep: missed.length ? '可以请导师针对错题解释，或换一段材料再试。' : '换一篇材料，检验能否迁移。',
    abilityEvidence: [{ dimension: item.dimension, observed: evidence, verdict, confidence: 'low',
      fieldIds: fieldFeedback.map(row => row.id) }],
    ...(item.type === 'listening' ? { transcript: item.material } : {}) };
}

function smartLearningPaperText(node, text, rich = false) {
  node.classList.add('sl-paper-text');
  if (typeof renderImportedExamText === 'function' && /\[\[exam-(?:image|table):/.test(text))
    node.innerHTML = renderImportedExamText(text, rich);
  else node.textContent = text;
  return node;
}

function smartLearningShowArticle(row, bubble) {
  if (!row.article) return;
  const item = smartLearningCurrentPassage(row.passageId, row.passageType);
  if (!item || item.type === 'listening' || !item.material) return;
  const details = smartLearningLine('details', 'sl-paper-article', '');
  details.open = smartLearningTutorRows(row.goalKey).at(-1)?.id === row.id;
  details.append(smartLearningLine('summary', '', '原文 · ' + smartLearningPassageLabel(item)),
    smartLearningPaperText(smartLearningLine('div', 'sl-activity-material', ''), item.material, true));
  bubble.append(details);
}

function smartLearningPaperMaterial(activity, node) {
  smartLearningPaperText(node, activity.material, true);
  if (activity.source !== 'bank_set' || !['cloze', 'grammar', 'eleven-ten', 'six-four'].includes(activity.passageType)) return;
  const walker = document.createTreeWalker(node, 4);
  const parts = [];
  while (walker.nextNode()) if (/\[\d+\]/.test(walker.currentNode.nodeValue)) parts.push(walker.currentNode);
  for (const part of parts) {
    const fragments = [];
    for (const chunk of part.nodeValue.split(/(\[\d+\])/g)) {
      const number = /^\[\d+\]$/.test(chunk) && Number(chunk.slice(1, -1));
      const index = activity.questionNumbers.indexOf(number);
      if (index < 0) { fragments.push(document.createTextNode(chunk)); continue; }
      const editable = activity.status === 'active';
      const target = smartLearningLine(editable ? 'button' : 'span', 'sl-paper-slot', chunk);
      target.dataset.slot = String(number);
      if (editable) {
        target.type = 'button';
        target.setAttribute('aria-label', '前往第 ' + number + ' 空');
        target.addEventListener('click', () => {
          const card = node.closest('.sl-activity-card');
          const root = card?.querySelector('.sl-fields');
          const view = root && smartLearningFieldViews.get(root);
          if (!view || !smartLearningFieldViewCurrent(view, activity)) return;
          if (view.reveal) view.reveal(index);
          else root.children[index]?.scrollIntoView?.({ block: 'center' });
          root.children[index]?.querySelector('input')?.focus({ preventScroll: true });
        });
      }
      fragments.push(target);
    }
    part.replaceWith(...fragments);
  }
}

function smartLearningOriginalReview(activity, field, block) {
  const review = activity.feedback?.reviews?.find(row => 'q' + row.number === field.id);
  if (!review) return false;
  const choice = smartLearningPaperText(smartLearningLine('div', 'slf-review', ''), '我的作答 · ' + review.chosen);
  const note = smartLearningPaperText(smartLearningLine('div', 'slf-comment', ''), (review.ok ? '答对了' : '题库答案') + ' · ' + review.correct);
  note.dataset.verdict = review.ok ? 'secure' : 'needs_work';
  block.append(choice, note);
  return true;
}

function smartLearningOriginalAttempt(record) {
  const example = record.example;
  const item = smartLearningCurrentPassage(record.sourceId, example?.type);
  const selected = smartLearningPassageSelection(item, example?.questionNumbers);
  if (!selected) return null;
  const marked = new Set((example.results || []).filter(row => typeof row.ok === 'boolean').map(row => row.number));
  return { source: record.sourceLabel, material: item.material,
    questions: selected.filter(q => marked.has(q.number)).map(q => ({ number: q.number, stem: q.stem, options: q.options,
      answerForTutorOnly: smartLearningPassageAnswer(q) })) };
}
