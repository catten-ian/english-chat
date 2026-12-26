/* ============================================================
   App module: Essay and speaking revisions with local audio storage.
============================================================ */
'use strict';

const betaWritingJobs = new Set();
const betaWritingDimensionJobs = new Set();
const betaWritingImprovementJobs = new Set();
const betaWritingDimensionLabels = { content: '内容', organization: '结构', language: '语言' };

let writingGradeAttempt = null;
// The topic attached to the answer, separate from the unconfirmed topic editor.
let writingAnswerTopic = null;

function selectedWritingTopic() {
  return {
    topic: document.getElementById('wTopicInput').value.trim(),
    examType: document.getElementById('wExamType').value,
    image: currentTopicImageDataUrl
  };
}

function sameWritingTopic(a, b) {
  return a.topic === b.topic && a.examType === b.examType && a.image === b.image;
}

function beginWritingTopic(next) {
  if (writingAnswerTopic && !sameWritingTopic(writingAnswerTopic, next)) {
    saveBetaWritingDraft();
    const editor = document.getElementById('wText');
    editor.value = '';
    editor.dispatchEvent?.(new Event('writing-restored'));
    editor.style.display = '';
    const overlay = document.getElementById('wAnnOverlay');
    if (overlay) {
      overlay.classList.remove('visible');
      delete overlay.dataset.segments;
    }
    updateAnswerPadding(editor);
    resetAnalysisForMode('writing');
  }
  writingAnswerTopic = next;
}

function writingGradeMatchesTopic(attempt) {
  return attempt?.owner === currentUser() && sameWritingTopic(attempt, writingAnswerTopic || selectedWritingTopic());
}

function renderWritingGradeAttempt(reveal = false) {
  const attempt = writingGradeAttempt;
  const matches = attempt && writingGradeMatchesTopic(attempt);
  const button = document.querySelector('[data-action="submit-writing"]');
  if (button) {
    const pending = attempt?.owner === currentUser() && attempt.status === 'pending';
    button.disabled = pending;
    button.textContent = pending ? '⏳ 作文评分中' : '📊 提交评分';
  }
  if (currentMode !== 'writing' || document.body?.classList.contains('home-open') || !matches ||
      (!reveal && document.querySelector('#analysisContent [data-beta-writing-version]'))) return;
  const unchanged = document.getElementById('wText').value.trim() === attempt.text;
  const submitted = unchanged ? '' : '<details><summary>查看本次提交的作文</summary><p class="exam-preserve-lines">' + esc(attempt.text) + '</p></details>';
  let html = '<div class="loading" role="status">⏳ 作文评分中，可以先去做其他练习。</div>';
  if (attempt.status === 'done') {
    const record = betaRevisionRows('betaWritingVersions').find(row => row.id === attempt.recordId);
    html = writingGradeMarkup(attempt.grade) + (record ? betaWritingImprovementMarkup(record) : '');
  }
  if (attempt.status === 'error') html = writingGradeFailureMarkup(attempt.error);
  showModuleFeedback('writing', attempt.examType, submitted + html, true, reveal);
  if (unchanged && attempt.status === 'done' && !attempt.annotationsShown && Array.isArray(attempt.grade.segments) &&
      attempt.grade.segments.map(segment => segment.text).join('') === attempt.text) {
    attempt.annotationsShown = true;
    renderSegments(attempt.grade.segments, 'w');
  }
}

async function submitWriting() {
  const selected = selectedWritingTopic();
  if (writingAnswerTopic && !sameWritingTopic(writingAnswerTopic, selected)) {
    toastMsg('题目已更改，请先点击「开始写作」');
    return;
  }
  const text = document.getElementById('wText').value.trim();
  if (!text || text.split(/\s+/).filter(Boolean).length < 20) { toastMsg('请至少写 20 个词再提交评分'); return; }
  const { examType, topic, image } = selected;
  const revision = typeof betaPracticeEnabled === 'function' && betaPracticeEnabled();
  const owner = currentUser();
  if (writingGradeAttempt?.owner === owner && writingGradeAttempt.status === 'pending') return;
  if (revision && !beginBetaWritingGrade()) return;
  const attempt = { owner, text, topic, examType, image, status: 'pending' };
  writingGradeAttempt = attempt;
  saveAnswerDraft('writing');
  renderWritingGradeAttempt(true);

  try {
    const prompt = 'You are an experienced English writing examiner for ' + examType + '. Evaluate the following essay on the topic "' + (topic || '(see attached image)') + '". Provide feedback in Chinese.\n\nReturn ONLY valid JSON:\n{\n  "score": "overall score out of 100 and brief grade (e.g. 72/100 — Pass)",\n  "strengths": ["2-3 strengths in Chinese"],\n  "weaknesses": ["2-3 weaknesses in Chinese"],\n  "grammar_issues": [{"error": "original error sentence", "correction": "corrected sentence", "rule": "grammar rule in Chinese"}],\n  "vocabulary": ["2-3 suggested vocabulary improvements in Chinese"],\n  "structure": "feedback on essay structure in Chinese",\n  "segments": [{"text": "part of the user\'s essay", "type": "correct|error|improve", "note": "Chinese explanation, especially for error/improve types"}]\n}\n\nImportant: The "segments" field must cover the ENTIRE user\'s essay, breaking it into consecutive parts. Each segment has: text (exact substring from user\'s essay), type (correct=正确, error=语法/用词错误, improve=表达不地道或可改进), and note (Chinese explanation of the issue or why it\'s good). Join all segments\' text in order to reconstruct the original essay exactly.';
    const examImages = typeof importedExamImageUrls === 'function' ? await importedExamImageUrls(topic) : [];
    if (currentUser() !== owner) return;
    const attachments = [...examImages, ...(image ? [image] : [])];
    const userContent = attachments.length
      ? [{ type: 'text', text }, ...attachments.map(url => ({ type: 'image_url', image_url: { url } }))]
      : text;
    const { obj } = await streamAndParseJSON([
      { role: 'system', content: [prompt, writingLengthGuide(topic, examType).practice,
        'Include numeric dimensions: {"content":0,"organization":0,"language":0}, each graded independently on a 0–100 scale. Keep the same rubric across revisions.',
        'No markdown, no thinking, only valid JSON.'].filter(Boolean).join('\n\n') },
      { role: 'user', content: userContent }
    ], { grading: true, keepalive: true, retryTransport: false, temperature: 0.4, maxTokens: null, reasoningEffort: 'max' },
    grade => grade?.score != null);
    if (currentUser() !== owner) return;
    const record = saveBetaWritingVersion({ text, topic, examType, grade: obj, image });
    Object.assign(attempt, { status: 'done', grade: obj, recordId: record.id });
    void generateBetaWritingImprovement(record, attachments);
  } catch (e) {
    Object.assign(attempt, { status: 'error', error: e });
  } finally {
    if (revision) endBetaWritingGrade(owner);
    if (writingGradeAttempt === attempt && currentUser() === owner) renderWritingGradeAttempt();
  }
}

function writingGradeFailureMarkup(error, label = '评分失败') {
  let message = error.message || '请重试';
  if (error.status === 429) message = '请求过于频繁或已达到额度上限，请稍后重试。';
  if ([504, 524].includes(error.status) || error.code === 'STREAM_TIMEOUT') message = '评分服务响应超时，请重试。';
  const raw = error.rawResponse ? '<details><summary>查看模型原始响应</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">' + esc(error.rawResponse) + '</pre></details>' : '';
  return '<span style="color:var(--red)">' + esc(label) + '：' + esc(message) + '</span>' + raw;
}

function writingGradeMarkup(obj) {
  let html = pfHero(obj.score, '综合评分');
  if (obj.strengths) html += pfSection('✅ 优点', pfList(obj.strengths, 'green'));
  if (obj.weaknesses) html += pfSection('🔧 需要改进', pfList(obj.weaknesses, 'amber'));
  if (obj.grammar_issues) html += pfSection('📝 语法问题', pfCorr(obj.grammar_issues));
  if (obj.vocabulary) html += pfSection('📖 词汇建议', pfList(obj.vocabulary));
  if (obj.structure) html += pfSection('📐 结构评价', pfText(obj.structure));
  return html;
}

function betaRevisionId() {
  return crypto.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function betaRevisionRows(key) {
  const rows = getSetting(key, []);
  return Array.isArray(rows) ? rows : [];
}

function betaRevisionBlob(mode, key, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('english-revision-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('media');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('media', mode);
      const store = transaction.objectStore('media');
      const operation = mode === 'readonly' ? store.get(key) : value == null ? store.delete(key) : store.put(value, key);
      transaction.oncomplete = () => { db.close(); resolve(operation.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

function betaWritingTopicKey(topic, examType, image) {
  let hash = 0;
  if (image) for (let i = 0; i < image.length; i++) hash = Math.imul(hash, 31) + image.charCodeAt(i) | 0;
  return JSON.stringify([topic, examType, image ? hash : null]);
}

function beginBetaWritingGrade() {
  const owner = currentUser();
  if (betaWritingJobs.has(owner)) { toastMsg('上一版还在评分'); return false; }
  betaWritingJobs.add(owner);
  saveAnswerDraft('writing');
  return true;
}

function endBetaWritingGrade(owner) { betaWritingJobs.delete(owner); }

function saveBetaWritingVersion({ text, topic, examType, grade, image }) {
  const group = betaWritingTopicKey(topic, examType, image);
  const rows = betaRevisionRows('betaWritingVersions');
  const previous = rows.find(row => row.group === group);
  const record = { id: betaRevisionId(), group, text, topic, examType, grade, timestamp: Date.now(),
    version: (previous?.version || 0) + 1, image: Boolean(image) };
  if (image) betaRevisionBlob('readwrite', JSON.stringify([currentUser(), 'essay', group]), image).catch(() => {});
  setSetting('betaWritingVersions', [record, ...rows].slice(0, 16));
  if (currentMode === 'writing') renderBetaWritingVersions();
  return record;
}

function betaWritingImprovementMarkup(row) {
  if (row.grade.score === '草稿') return '';
  if (row.improvedEssay) {
    const paragraphs = esc(row.improvedEssay).split(/\r?\n\s*\r?\n/);
    return pfSection('✍️ 完整改进稿', '<div lang="en" class="pf-highlight writing-improved-essay">' +
      paragraphs.map(paragraph => '<p>' + paragraph + '</p>').join('') + '</div>');
  }
  if (betaWritingImprovementJobs.has(row.id)) {
    return pfSection('✍️ 完整改进稿', '<p role="status">改进稿生成中，可以先去做其他练习。</p>');
  }
  const status = row.improvementFailed ? '<p role="status">改进稿生成失败，评分已保存。</p>' : '';
  return pfSection('✍️ 完整改进稿', status +
    '<button type="button" class="dict-btn" data-action="beta-writing-improve" data-arg1="' + esc(row.id) + '">' +
    (row.improvementFailed ? '重试生成改进稿' : '生成改进稿') + '</button>');
}

async function generateBetaWritingImprovement(row, attachments) {
  if (row.grade.score === '草稿' || row.improvedEssay || betaWritingImprovementJobs.has(row.id)) return;
  const owner = currentUser();
  const refreshFeedback = () => {
    if (owner !== currentUser() || currentMode !== 'writing' || document.body?.classList.contains('home-open')) return;
    const open = document.querySelector('#analysisContent [data-beta-writing-version]');
    if (open?.dataset.betaWritingVersion === row.id) openBetaWritingVersion(row.id, false);
    else if (!open && writingGradeAttempt?.recordId === row.id) renderWritingGradeAttempt();
  };
  betaWritingImprovementJobs.add(row.id);
  refreshFeedback();
  let result;
  try {
    const topic = restoreImportedWritingPrompt(row.topic);
    if (!attachments) {
      const image = row.image && await betaRevisionBlob('readonly', JSON.stringify([owner, 'essay', row.group]));
      if (row.image && !image) throw new Error('当前设备没有原题图片');
      attachments = await importedExamImageUrls(topic);
      if (image) attachments.push(image);
    }
    if (currentUser() !== owner) return;
    const input = JSON.stringify({ examType: row.examType, topic, originalEssay: row.text, gradingFeedback: row.grade });
    const userContent = attachments.length
      ? [{ type: 'text', text: input }, ...attachments.map(url => ({ type: 'image_url', image_url: { url } }))]
      : input;
    const { obj } = await streamAndParseJSON([
      { role: 'system', content: [
        'Revise the student’s English essay in full, using the original prompt (including any attached images) and the feedback from the previous grading request.',
        'Preserve the student’s position, voice, and strongest arguments. Address specific issues raised in the feedback. Satisfy the original task, including genre, audience, required points, and any word limit, subject to the practice length guidance below. Do not invent supporting facts.',
        writingLengthGuide(topic, row.examType).practice,
        'Maintain the original level of lexical and syntactic sophistication. Keep accurate, effective advanced vocabulary and structures. When an advanced expression is inaccurate, replace it with a precise, idiomatic expression of comparable sophistication. Do not systematically substitute basic words or flatten effective sentence structures. Prefer contextual precision over ornate language.',
        'Return only a JSON object with one field "improved_essay", a string containing the complete English essay with its paragraph breaks. Include no explanation, examples, new score, or Markdown.'
      ].filter(Boolean).join('\n') },
      { role: 'user', content: userContent }
    ], { grading: true, keepalive: true, retryTransport: false, temperature: 0.4, maxTokens: null, reasoningEffort: 'max' },
    value => typeof value?.improved_essay === 'string' && value.improved_essay.trim().length > 0);
    result = { improvedEssay: obj.improved_essay.trim(), improvementFailed: false };
  } catch (_) {
    result = { improvementFailed: true };
  } finally {
    betaWritingImprovementJobs.delete(row.id);
    if (result && currentUser() === owner) {
      const rows = betaRevisionRows('betaWritingVersions');
      if (rows.some(item => item.id === row.id)) {
        setSetting('betaWritingVersions', rows.map(item => item.id === row.id ? { ...item, ...result } : item));
      }
    }
    refreshFeedback();
  }
}

function betaWritingHasDimensions(grade) {
  return Object.keys(betaWritingDimensionLabels).every(key => betaWritingValidScore(grade.dimensions?.[key]));
}

function betaWritingValidScore(value) { return typeof value === 'number' && value >= 0 && value <= 100; }

async function fillBetaWritingDimensions(row, image) {
  if (betaWritingDimensionJobs.has(row.id) || betaWritingHasDimensions(row.grade)) return;
  const owner = currentUser();
  betaWritingDimensionJobs.add(row.id);
  const refreshOpenVersion = (error) => {
    const open = document.querySelector('#analysisContent [data-beta-writing-version]');
    if (currentUser() === owner && currentMode === 'writing' && open?.dataset.betaWritingVersion === row.id) {
      openBetaWritingVersion(row.id, false, error);
    }
  };
  let failure;
  try {
    refreshOpenVersion();
    const attachment = image || (row.image && await betaRevisionBlob('readonly', JSON.stringify([owner, 'essay', row.group])));
    if (row.image && !attachment) throw new Error('当前设备没有原题图片');
    if (currentUser() !== owner) return;
    const essay = 'Topic: ' + row.topic + '\n\nEssay:\n' + row.text;
    const messages = [{ role: 'system', content: 'Grade this essay for ' + row.examType +
      '. Independently score content (task fulfillment and development), organization (coherence and structure), and language (accuracy and range), each from 0 to 100. Return one JSON object with exactly three numeric fields: content, organization, language. No commentary.' },
    { role: 'user', content: attachment ? [{ type: 'text', text: essay }, { type: 'image_url', image_url: { url: attachment } }] : essay }];
    const { obj: result } = await streamAndParseJSON(messages,
      { grading: true, keepalive: true, retryTransport: false, temperature: 0.2, maxTokens: null, reasoningEffort: 'max' },
      value => betaWritingHasDimensions(value) || betaWritingHasDimensions({ dimensions: value }));
    const dimensions = betaWritingHasDimensions(result) ? result.dimensions : result;
    if (currentUser() !== owner) return;
    const rows = betaRevisionRows('betaWritingVersions');
    if (rows.some(item => item.id === row.id)) {
      setSetting('betaWritingVersions', rows.map(item => {
        if (item.id !== row.id) return item;
        const merged = Object.fromEntries(Object.keys(betaWritingDimensionLabels).map(key => {
          const previous = item.grade.dimensions?.[key];
          return [key, betaWritingValidScore(previous) ? previous : dimensions[key]];
        }));
        return { ...item, grade: { ...item.grade, dimensions: merged } };
      }));
    }
  } catch (error) {
    failure = error;
    if (currentUser() === owner && currentMode === 'writing') toastMsg('作文分项评分暂未补齐，可在版本详情中重试');
  } finally {
    betaWritingDimensionJobs.delete(row.id);
    refreshOpenVersion(failure);
  }
}

function renderBetaWritingVersions() {
  const footer = document.querySelector('#writingArea .writing-actions');
  if (!footer) return;
  let panel = document.getElementById('betaWritingVersions');
  if (!panel) {
    panel = document.createElement('details');
    panel.id = 'betaWritingVersions';
    panel.className = 'beta-revision-list';
    footer.after(panel);
  }
  const rows = betaRevisionRows('betaWritingVersions');
  panel.innerHTML = '<summary>作文练习记录 · ' + rows.length + '</summary>' + (rows.length ? rows.map(row =>
    '<button type="button" class="dict-btn" data-action="beta-writing-version" data-arg1="' + esc(row.id) + '">' +
    esc((row.topic || (row.image ? '图片题' : '自由写作')).slice(0, 32) + ' · 第 ' + row.version + ' 版 · ' + row.grade.score +
      (row.timestamp ? ' · ' + new Date(row.timestamp).toLocaleDateString('zh-CN') : '')) + '</button>').join('') :
    '<p>提交后可回看原稿、评分、批注和改进稿。</p>');
}

function betaEssayPairs(before, after) {
  const sentences = text => (text.match(/[^.!?\n]+(?:[.!?]+|$)|[^.!?\n]+(?=\n)/g) || []).map(text => text.trim()).filter(Boolean);
  const a = sentences(before), b = sentences(after);
  if (a.length * b.length > 40000) return [[before, after]];
  const matches = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    matches[i][j] = a[i] === b[j] ? 1 + matches[i + 1][j + 1] : Math.max(matches[i + 1][j], matches[i][j + 1]);
  }
  const rows = [];
  let i = 0, j = 0, removed = [], added = [];
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k++) rows.push([removed[k] || '', added[k] || '']);
    removed = []; added = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); rows.push([a[i++], b[j++]]); }
    else if (j === b.length || (i < a.length && matches[i + 1][j] >= matches[i][j + 1])) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  flush();
  return rows;
}

function openBetaWritingVersion(id, reveal = true, error) {
  const rows = betaRevisionRows('betaWritingVersions');
  const row = rows.find(item => item.id === id);
  if (!row) return;
  const previous = rows.find(item => item.group === row.group && item.version === row.version - 1);
  const compare = previous ? '<details open><summary>与第 ' + previous.version + ' 版比较</summary>' +
    '<p>综合评分 ' + esc(previous.grade.score) + ' → ' + esc(row.grade.score) + '</p>' + Object.entries(betaWritingDimensionLabels)
    .map(([key, label]) => '<p>' + label + ' ' + esc(previous.grade.dimensions?.[key] ?? '—') + ' → ' +
      esc(row.grade.dimensions?.[key] ?? '—') + '</p>').join('') +
    '<div class="beta-essay-diff"><b>上一版</b><b>本版</b>' + betaEssayPairs(previous.text, row.text).map(([a, b]) =>
      '<p' + (a !== b ? ' class="is-changed"' : '') + '>' + esc(a) + '</p><p' +
      (a !== b ? ' class="is-changed"' : '') + '>' + esc(b) + '</p>').join('') + '</div></details>' : '';
  const notes = Array.isArray(row.grade.segments) ? row.grade.segments.filter(item => item.note && item.type !== 'correct') : [];
  const missing = row.grade.score !== '草稿' && !betaWritingHasDimensions(row.grade);
  const dimensionsAction = missing ? (betaWritingDimensionJobs.has(row.id) ? '<p role="status">正在补齐分项评分…</p>' :
    '<button type="button" class="dict-btn" data-action="beta-writing-dimensions" data-arg1="' + esc(id) + '">补齐分项评分</button>') : '';
  showModuleFeedback('writing', '作文 · 第 ' + row.version + ' 版',
    '<button type="button" class="dict-btn" data-beta-writing-version="' + esc(id) + '" data-action="beta-writing-restore" data-arg1="' + esc(id) + '">基于此版修改</button>' + dimensionsAction +
    (missing && error ? '<div>' + writingGradeFailureMarkup(error, '分项评分失败') + '</div>' : '') +
    (row.topic ? '<details><summary>原题</summary><div class="exam-preserve-lines">' +
      renderImportedExamText(restoreImportedWritingPrompt(row.topic), true) + '</div></details>' : '') +
    '<details><summary>该版原文与批注</summary><p class="beta-preserve-lines">' + esc(row.text) + '</p>' +
    notes.map(item => '<p><b>' + esc(item.text) + '</b><br>' + esc(item.note) + '</p>').join('') + '</details>' +
    compare + writingGradeMarkup(row.grade) + betaWritingImprovementMarkup(row), !reveal, reveal);
}

async function restoreBetaWritingVersion(id) {
  const row = betaRevisionRows('betaWritingVersions').find(item => item.id === id);
  if (!row) return;
  const editor = document.getElementById('wText');
  const owner = currentUser();
  if (editor.value.trim() && editor.value !== row.text) saveBetaWritingDraft();
  const image = row.image ? await betaRevisionBlob('readonly', JSON.stringify([owner, 'essay', row.group])).catch(() => null) : null;
  if (currentUser() !== owner || currentMode !== 'writing') return;
  currentTopicImageDataUrl = image || null;
  document.getElementById('wExamType').value = row.examType;
  const topic = restoreImportedWritingPrompt(row.topic);
  document.getElementById('wTopicInput').value = topic;
  writingAnswerTopic = selectedWritingTopic();
  editor.value = row.text;
  editor.dispatchEvent?.(new Event('writing-restored'));
  updateTopicDisplay(topic);
  annBackToEdit('w');
  updateWordCount();
  saveAnswerDraft('writing');
}

function saveBetaWritingDraft() {
  const text = document.getElementById('wText').value;
  if (!text.trim()) return;
  const { topic, examType, image } = writingAnswerTopic || selectedWritingTopic();
  const group = betaWritingTopicKey(topic, examType, image);
  const rows = betaRevisionRows('betaWritingVersions');
  if (rows.some(row => row.group === group && row.text.trim() === text.trim())) return;
  saveBetaWritingVersion({ text, topic, examType, grade: { score: '草稿' }, image });
}

function betaSpeakingRows() { return betaRevisionRows('betaSpeakingVersions'); }

function retainBetaSpeakingVersions(rows, settings = {}) {
  const owner = currentUser();
  const snapshot = getSettingsBackup() || {};
  const pinned = new Set();
  const addIds = ids => {
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      if (typeof id === 'string') pinned.add(id);
    }
  };
  for (const key of ['fullSpeakingExamRuns', 'speakingExamRuns', 'speakingCombinedSession']) {
    const value = Object.hasOwn(settings, key) ? settings[key] : getSetting(key, snapshot[key]);
    for (const run of Array.isArray(value) ? value : [value]) {
      if (run && (!run.owner || run.owner === owner)) addIds(run.recordings);
    }
  }
  const view = typeof speakingView === 'undefined' ? null : speakingView;
  if (view && view.owner === owner) {
    addIds(view.recordingIds);
    addIds(view.combined?.recordings);
    addIds(view.answers?.map(answer => answer.row?.id));
  }
  // Keep recent single attempts and every answer still linked by a retained report.
  return rows.filter((row, index) => index < 72 || pinned.has(row.id));
}

function saveBetaSpeakingVersion(row) {
  const previous = betaSpeakingRows();
  const rows = retainBetaSpeakingVersions([row, ...previous.filter(item => item.id !== row.id)]);
  const retainedIds = new Set(rows.map(item => item.id));
  setSetting('betaSpeakingVersions', rows);
  for (const stale of previous) {
    if (stale.audio && !retainedIds.has(stale.id)) {
      betaRevisionBlob('readwrite', JSON.stringify([currentUser(), 'audio', stale.id]), null).catch(() => {});
    }
  }
}


registerAction('beta-writing-version', function () { openBetaWritingVersion(this.dataset.arg1); });
registerAction('beta-writing-restore', function () { restoreBetaWritingVersion(this.dataset.arg1); });
registerAction('beta-writing-dimensions', function () {
  const row = betaRevisionRows('betaWritingVersions').find(item => item.id === this.dataset.arg1);
  if (row) fillBetaWritingDimensions(row);
});
registerAction('beta-writing-improve', function () {
  const row = betaRevisionRows('betaWritingVersions').find(item => item.id === this.dataset.arg1);
  if (row) void generateBetaWritingImprovement(row);
});

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('wText')?.addEventListener('input', () => saveAnswerDraft('writing'));
});
