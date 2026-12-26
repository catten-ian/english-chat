/* ============================================================
   App module: Smart Learning activity flow and adaptive planning
   智能学习活动、评价、续做与个性化计划。
   ============================================================ */

"use strict";

const smartLearningEvaluationInFlight = new Set();

function smartLearningRenderActivity(activity) {
  if (typeof smartLearningStopSimulation === 'function') smartLearningStopSimulation();
  if (typeof smartLearningDisposeWidget === 'function') smartLearningDisposeWidget();
  if (typeof smartLearningStopTimer === 'function') {
    if (activity?.status === 'active') smartLearningStoreTime(activity);
    smartLearningStopTimer();
  }
  smartLearningStopAudio();
  if (!activity?.speech && !activity?.audio && typeof smartLearningStopVoice === 'function') smartLearningStopVoice({ leave: true });
  const host = document.getElementById('smartLearningActivityHost');
  if (!host) return;
  host.replaceChildren();
  if (activity?.setId && typeof smartLearningSetCoversActivity === 'function' && smartLearningSetCoversActivity(activity)) return;
  if (!activity?.prompt) {
    host.classList.remove('has-activity');
    const empty = document.createElement('div'); empty.className = 'sl-activity-empty';
    const pending = smartLearningPendingStep();
    empty.textContent = pending ? '下一步 · ' + pending.title + '。' + pending.why : '问题、材料和反馈都会在这里展开。';
    if (pending) host.append(empty);
    const paused = getSetting('smartLearningPausedActivities', []);
    const currentGoal = smartLearningCurrentProfile().goal;
    const resumable = Array.isArray(paused) ? paused.filter(item => !item.setId && smartLearningActivityMatchesGoal(item, currentGoal)) : [];
    if (resumable.length) {
      const label = document.createElement('div'); label.className = 'sl-paused-heading'; label.textContent = '已保存的学习进度'; host.append(label);
      resumable.slice(0, 3).forEach(item => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'sl-paused-activity';
        button.dataset.action = 'smart-learning-resume-activity'; button.dataset.arg1 = item.id;
        button.textContent = '继续「' + smartLearningCleanText(item.title || item.prompt, 80) + '」 ↗'; host.append(button);
      });
    }
    return;
  }
  host.classList.add('has-activity');
  const card = document.createElement('article'); card.className = 'sl-activity-card';
  const header = document.createElement('div'); header.className = 'sl-activity-header';
  const eyebrow = document.createElement('span'); eyebrow.className = 'sl-eyebrow'; eyebrow.textContent = SMART_LEARNING_ACTIVITY_LABELS[activity.type] || smartLearningCleanText(activity.type, 48) || '学习活动';
  const time = document.createElement('span'); time.className = 'sl-activity-time'; time.textContent = Math.max(1, Number(activity.estimatedMinutes) || 5) + ' 分钟';
  header.append(eyebrow, time);
  const title = document.createElement('h4'); title.textContent = smartLearningCleanText(activity.title, 100) || '现在练一下';
  card.append(header, title);
  if (activity.revisitTarget) card.append(smartLearningLine('p', 'sl-source-label', '换个情境再练 · ' + activity.revisitTarget));
  if (activity.sourceLabel) card.append(smartLearningLine('p', 'sl-source-label', activity.sourceLabel));
  if (activity.type === 'diagnosis' && smartLearningDiagnosticCard(activity, card)) { host.append(card); return; }
  const bank = activity.source === 'bank' && Array.isArray(activity.options);
  const vocabulary = activity.source === 'vocabulary';
  const paper = activity.source === 'bank_set' || activity.source === 'bank_writing' || activity.originalMaterial;
  if (vocabulary && activity.status !== 'feedback') {
    card.append(smartLearningLine('p', 'sl-activity-instructions', '按词性选出一种词义。不确定选「不认识」，可以回看修改。'));
  }
  if (activity.material && (activity.status === 'active' && activity.layout === 'steps' && activity.fields?.length > 1 ||
      !activity.fields?.some(field => field.passage === activity.material))) {
    const material = smartLearningLine('div', 'sl-activity-material', activity.material);
    if (paper && typeof smartLearningPaperMaterial === 'function') smartLearningPaperMaterial(activity, material);
    card.append(material);
  }
  if (!vocabulary) {
    const prompt = smartLearningLine('div', 'sl-activity-prompt', activity.prompt);
    if (activity.source === 'bank_writing' && typeof smartLearningPaperText === 'function') smartLearningPaperText(prompt, activity.prompt, true);
    card.append(prompt);
  }
  if (!vocabulary && activity.instructions) { const info = document.createElement('p'); info.className = 'sl-activity-instructions'; info.textContent = activity.instructions; card.append(info); }
  if (!vocabulary && activity.success) { const success = document.createElement('p'); success.className = 'sl-activity-success'; success.textContent = '本次目标 · ' + activity.success; card.append(success); }

  if (bank || activity.source === 'bank_set' && activity.audioUrl) smartLearningRenderBank(activity, card);
  if (activity.audio || activity.speech) smartLearningRenderVoice(activity, card);
  if (activity.checkpoint && activity.status === 'active' && !/交卷|统一反馈|一起讲评/.test(activity.instructions)) card.append(smartLearningLine('p', 'sl-assisted',
    '阶段测验 · 可回看修改，全部提交后一起讲评。'));
  if (activity.fields?.length && activity.status !== 'feedback') smartLearningRenderFields(activity, card);
  if (activity.revisionOf) smartLearningRenderRevision(activity, card);
  if (activity.widget) smartLearningRenderWidget(activity, card);
  if (activity.simulation) smartLearningRenderSimulation(activity, card);
  if (typeof smartLearningRenderWorkspace === 'function') smartLearningRenderWorkspace(activity, card);

  if (activity.status === 'active' || activity.status === 'submitted') {
    const evaluationPending = activity.status === 'submitted' && !activity.evaluationError && smartLearningEvaluationInFlight.has(activity.id);
    if (!bank && !activity.widget && !activity.speech && !activity.fields?.length) {
      const textarea = document.createElement('textarea');
      textarea.id = 'smartLearningActivityAnswer'; textarea.rows = activity.type === 'speaking' ? 3 : 5;
      textarea.dataset.activityId = activity.id;
      textarea.maxLength = 5000; textarea.placeholder = activity.type === 'speaking' ? '写下准备表达的内容。这里只评价文字，不判断发音。' : '先独立尝试。可以写步骤、解释、答案或还不确定的地方……';
      textarea.setAttribute('aria-label', '学习活动作答'); textarea.value = activity.draft ?? activity.attempts?.at(-1)?.answer ?? '';
      if (activity.status === 'submitted') textarea.disabled = true;
      card.append(textarea);
    }
    if (typeof smartLearningRenderParticipation === 'function') smartLearningRenderParticipation(activity, card);
    if (activity.status === 'active' && activity.source !== 'vocabulary' && (activity.type === 'diagnosis' || bank || activity.checkpoint)) {
      const confidence = document.createElement('div'); confidence.className = 'sl-confidence';
      confidence.append(smartLearningLine('span', '', '把握程度（可选）'));
      for (const [key, text] of [['sure', '有把握'], ['unsure', '不太确定'], ['guess', '猜的']]) {
        const button = smartLearningButton(text, 'smart-learning-confidence', activity.id, key);
        button.setAttribute('aria-pressed', String(activity.selfReport === key)); confidence.append(button);
      }
      card.append(confidence);
    }
    if (activity.status === 'submitted' || activity.evaluationError) {
      const pending = document.createElement('p'); pending.className = 'sl-activity-pending';
      pending.textContent = activity.evaluationError || (evaluationPending ? (activity.speech ? '正在等待讯飞和驰声的评测结果…' : '正在整理这次作答的反馈。') : '上次反馈请求没有完成，作答已保留，可以重新评价。'); card.append(pending);
    }
    const actions = document.createElement('div'); actions.className = 'sl-activity-actions';
    if (activity.status === 'active') {
      if (activity.hints?.length) { const hint = document.createElement('button'); hint.type = 'button'; hint.dataset.action = 'smart-learning-activity-hint'; hint.textContent = activity.hintsShown >= activity.hints.length ? '提示已全部显示' : '给我一个提示'; hint.disabled = activity.hintsShown >= activity.hints.length; actions.append(hint); }
      const submit = document.createElement('button'); submit.type = 'button'; submit.className = 'sl-primary'; submit.dataset.action = 'smart-learning-activity-submit'; submit.textContent = activity.speech ? '提交录音给讯飞和驰声' : vocabulary ? '核对本组词义' : activity.checkpoint ? '交卷，查看讲评' : activity.revisionOf ? '提交修改稿' : '提交，获得反馈'; actions.append(submit);
      if (!activity.setId && (activity.speech || activity.audio?.role === 'stimulus' || activity.audio?.role === 'question')) {
        actions.append(smartLearningButton('改用文字练习', 'smart-learning-voice-text', activity.id));
      }
      const pause = document.createElement('button'); pause.type = 'button'; pause.dataset.action = 'smart-learning-activity-pause'; pause.textContent = '暂停，稍后继续'; actions.append(pause);
      smartLearningRenderSkip(activity, actions);
    } else if (!evaluationPending) {
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'sl-primary'; retry.dataset.action = 'smart-learning-activity-submit'; retry.textContent = '重新评价'; actions.append(retry, smartLearningButton('返回修改', 'smart-learning-edit-answer', activity.id));
    }
    if (activity.cardId && !evaluationPending && activity.answer) {
      actions.append(smartLearningButton('自行对照原文', 'smart-learning-self-check', activity.id));
    }
    card.append(actions);
  }
  if (activity.hintsShown > 0 && activity.hints?.length) {
    const hintBlock = document.createElement('div'); hintBlock.className = 'sl-activity-hints';
    activity.hints.slice(0, activity.hintsShown).forEach((hint, index) => { const line = document.createElement('p'); line.textContent = '提示 ' + (index + 1) + ' · ' + hint; hintBlock.append(line); });
    card.append(hintBlock);
  }
  if (activity.feedback) {
    const feedback = document.createElement('section'); feedback.className = 'sl-activity-feedback';
    const heading = document.createElement('div'); heading.className = 'sl-feedback-verdict';
    heading.textContent = activity.feedback.verdictLabel || '导师反馈';
    if (activity.type !== 'diagnosis' && activity.feedback.score !== null && activity.feedback.score !== undefined && activity.feedback.score !== '' && Number.isFinite(Number(activity.feedback.score))) { const score = document.createElement('span'); score.textContent = Math.max(0, Math.min(100, Math.round(Number(activity.feedback.score)))) + '/100'; heading.append(score); }
    feedback.append(heading);
    const summary = document.createElement('p'); summary.textContent = activity.feedback.summary || ''; feedback.append(summary);
    if (activity.fields?.length && !vocabulary) {
      const review = document.createElement('details');
      review.open = !!activity.checkpoint || activity.fields.some(field => field.kind === 'dictation' || field.compareAudio);
      review.append(smartLearningLine('summary', '', activity.feedback.fieldFeedback?.length ? '逐项讲评' : '我的作答'));
      smartLearningRenderFields(activity, review);
      feedback.append(review);
    }
    if (!bank && !activity.widget && activity.draft && !activity.speech && !activity.fields?.length) {
      const attempt = document.createElement('details');
      attempt.append(smartLearningLine('summary', '', '我的作答'), smartLearningLine('div', 'sl-recall-answer', activity.draft));
      feedback.append(attempt);
    }
    if (!vocabulary) for (const [label, value] of [['做得好的地方', activity.feedback.strength], ['值得修正', activity.feedback.correction], ['下一次试试', activity.nextTeachingStep?.why === activity.feedback.nextStep ? '' : activity.feedback.nextStep]]) {
      if (!value) continue;
      const line = document.createElement('p'); const strong = document.createElement('strong'); strong.textContent = label + ' · '; line.append(strong, document.createTextNode(value)); feedback.append(line);
    }
    if (activity.source === 'bank_set' && activity.feedback.transcript) {
      const details = smartLearningLine('details', '', '');
      details.append(smartLearningLine('summary', '', '查看听力原文'), smartLearningLine('div', 'sl-recall-answer', activity.feedback.transcript));
      feedback.append(details);
    }
    if (activity.answer && !activity.speech && (activity.answerRevealed || activity.status === 'feedback')) {
      const details = document.createElement('details'); details.open = !!activity.answerRevealed;
      const summaryAnswer = document.createElement('summary'); summaryAnswer.textContent = activity.cardId ? '对照原文' : bank ? activity.audioUrl ? '题库答案和听力原文' : '查看题库答案' : '查看一种参考思路';
      const answer = document.createElement('div'); answer.className = 'sl-recall-answer'; answer.textContent = activity.answer;
      details.append(summaryAnswer, answer); feedback.append(details);
    }
    if (vocabulary) {
      const report = smartLearningVocabularyReport(smartLearningCurrentProfile());
      if (report) feedback.append(smartLearningLine('strong', '', report.label), smartLearningLine('p', '', report.detail));
      const details = document.createElement('details');
      details.append(smartLearningLine('summary', '', '逐词对照'));
      for (const row of activity.feedback.vocabularyReview || []) {
        details.append(smartLearningLine('p', '', row.word + ' · ' + row.correctAnswer +
          (row.correct ? ' ✓' : row.unknown ? '（不认识）' : '（你选了' + row.selected + '）')));
        if (row.profile) details.append(smartLearningLine('div', 'sl-observation-source', row.profile));
      }
      if (activity.feedback.vocabularyReview?.some(row => row.profile))
        details.append(smartLearningLine('p', 'sl-muted', '等级按词性标注。考试标签来自 ECDICT，仅供选材参考。'));
      feedback.append(details);
    }
    const revisit = smartLearningRevisits(activity.goalKey).find(row => row.id === activity.recordId && !row.dismissed && !row.excluded && !row.resultId);
    if (revisit) {
      const when = new Date(revisit.dueAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
      feedback.append(smartLearningLine('p', 'sl-observation', when + ' 起，换个情境再练 · ' + revisit.target));
    }
    smartLearningFeedbackDetails(activity, feedback);
    if (activity.cardId) {
      const rate = document.createElement('div'); rate.className = 'sl-recall-actions';
      const label = document.createElement('span'); label.textContent = '按刚才真正回想出来的程度安排复习'; rate.append(label);
      [['again', '没想起来'], ['hard', '想得很费力'], ['good', '基本想起'], ['easy', '轻松完整']].forEach(([value, text]) => { const button = document.createElement('button'); button.type = 'button'; button.dataset.action = 'smart-learning-recall-rate'; button.dataset.arg1 = activity.cardId; button.dataset.arg2 = value; button.textContent = text; rate.append(button); });
      feedback.append(rate);
    } else {
      const actions = document.createElement('div'); actions.className = 'sl-activity-actions';
      const again = document.createElement('button'); again.type = 'button'; again.dataset.action = 'smart-learning-activity-revise'; again.textContent = '再试一次';
      const next = document.createElement('button'); next.type = 'button'; next.className = 'sl-primary'; next.dataset.action = 'smart-learning-activity-continue'; next.textContent = activity.nextTeachingStep?.title || '继续跟随导师 ↗';
      const phase = smartLearningNextPhase(activity);
      if (phase) next.textContent = '继续 · ' + smartLearningCleanText(phase.title, 60);
      if (vocabulary) {
        actions.append(smartLearningButton('再抽一组', 'smart-learning-next-vocabulary', activity.id));
      } else if (!activity.setId) actions.append(again);
      if (!activity.setId && smartLearningCanRevise(activity)) actions.append(smartLearningButton('接着改这一稿', 'smart-learning-revise-work', activity.recordId));
      actions.append(next); feedback.append(actions);
    }
    card.append(feedback);
  }
  if (activity.setId && typeof smartLearningSetControls === 'function') smartLearningSetControls(activity, card);
  host.append(card);
}

// Local comparison remains available even offline or when model quota runs out.
// Self-reports schedule review, but never become independent proficiency evidence.
registerAction('smart-learning-self-check', function () {
  smartLearningFlushDraft();
  const activity = smartLearningGetActiveActivity();
  if (!activity?.cardId || activity.id !== this.dataset.arg1 || !activity.answer ||
      !['active', 'submitted'].includes(activity.status) || smartLearningEvaluationInFlight.has(activity.id)) return;
  activity.status = 'feedback';
  activity.evaluationError = '';
  activity.answerRevealed = true;
  activity.feedback = { verdict: 'formative', verdictLabel: '自行对照', score: null,
    summary: '对照原文，看看哪些要点能自己想起来。自评只用来安排复习。' };
  smartLearningSetActiveActivity(activity);
  smartLearningShowActivity();
});

function smartLearningActivityHint() {
  smartLearningFlushDraft();
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.status !== 'active' || activity.hintsShown >= (activity.hints || []).length) return;
  activity.hintsShown++;
  activity.draft = document.getElementById('smartLearningActivityAnswer')?.value ?? activity.draft ?? '';
  smartLearningSetActiveActivity(activity);
}

function smartLearningParseActivityEvaluation(raw, fields = []) {
  const source = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = source.indexOf('{'); const last = source.lastIndexOf('}');
  if (first < 0 || last <= first) return { unreadable: true, verdict: 'formative', verdictLabel: '形成性反馈', summary: '', strength: '', correction: '', nextStep: '', score: null };
  try {
    const parsed = JSON.parse(source.slice(first, last + 1));
    const verdict = ['secure', 'partial', 'needs_work', 'uncertain', 'formative'].includes(parsed.verdict) ? parsed.verdict : 'formative';
    const labels = { secure: '本次达标', partial: '部分掌握', needs_work: '需要再练', uncertain: '暂时无法确认', formative: '形成性反馈' };
    const score = parsed.score === null || parsed.score === undefined || parsed.score === '' ? null : Number(parsed.score);
    return {
      verdict, verdictLabel: smartLearningCleanText(parsed.verdictLabel, 60) || labels[verdict],
      summary: smartLearningCleanText(parsed.summary || parsed.feedback, 1400),
      fieldFeedback: smartLearningFieldFeedback(parsed.fieldFeedback, fields),
      revisit: smartLearningRevisitSpec(parsed.revisit),
      strength: smartLearningCleanText(parsed.strength, 700), correction: smartLearningCleanText(parsed.correction, 900),
      nextStep: smartLearningCleanText(parsed.nextStep, 500),
      score: Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : null,
      evidence: smartLearningCleanText(parsed.evidence, 500), skill: smartLearningCleanText(parsed.skill, 120),
      abilityEvidence: Array.isArray(parsed.abilityEvidence) ? parsed.abilityEvidence.slice(0, 8).map(item => ({
        ...(typeof item?.track === 'string' ? { track: item.track } : {}),
        kind: item?.kind === 'indirect' ? 'indirect' : 'direct',
        ...(item?.fieldIds != null ? { fieldIds: item.fieldIds } : {}),
        dimension: smartLearningCleanText(item?.dimension, 100), observed: smartLearningCleanText(item?.observed, 320),
        estimate: smartLearningCleanText(item?.estimate, 100), verdict: item?.verdict, confidence: ['low', 'medium', 'high'].includes(item?.confidence) ? item.confidence : 'low'
      })).filter(item => item.dimension && item.observed) : []
    };
  } catch (_) {
    return { unreadable: true, verdict: 'formative', verdictLabel: '形成性反馈', summary: '', strength: '', correction: '', nextStep: '', score: null };
  }
}


async function smartLearningSubmitActivity(options = {}) {
  if (typeof smartLearningFlushWidget === 'function') smartLearningFlushWidget();
  const activity = smartLearningGetActiveActivity();
  if (!activity || !['active', 'submitted'].includes(activity.status) || smartLearningEvaluationInFlight.has(activity.id)) return;
  const profile = smartLearningCurrentProfile();
  const scope = smartLearningRequestScope();
  const bank = activity.source === 'bank';
  const vocabulary = activity.source === 'vocabulary';
  const input = document.getElementById('smartLearningActivityAnswer');
  let fields = activity.fields?.length ? smartLearningReadFields(activity) : null;
  if (fields && activity.source === 'bank_set' && !fields.missing) {
    const marks = smartLearningOriginalMarks(activity, fields.responses);
    if (Object.keys(marks).length) {
      if (activity.fields.length === 1) { smartLearningSkipActivity(activity, Object.values(marks)[0]); return; }
      activity.participation = { ...activity.participation, ...marks };
      fields = smartLearningReadFields(activity);
    }
  }
  if (fields?.missing) {
    smartLearningFocusMissingField(activity);
    toastMsg('还差一项 · ' + smartLearningCleanText(fields.missing, 52)); return;
  }
  if (fields) activity.responses = fields.responses;
  let answer = activity.widget ? smartLearningWidgetAnswer(activity) : fields ? fields.answer : bank ? 'ABCD'[activity.selectedIndex] : smartLearningCleanText(input?.value ?? activity.draft ?? activity.attempts?.at(-1)?.answer, 5000);
  if (activity.speech && !smartLearningHasRecording(activity)) { toastMsg('录好或选择一段录音，试听后再提交。'); return; }
  if (!activity.speech && !answer && fields && smartLearningPartialAllowed(activity) &&
      Object.keys(activity.participation || {}).length) {
    smartLearningSkipActivity(activity, Object.values(activity.participation)[0]); return;
  }
  if (!activity.speech && !answer) { input?.focus(); toastMsg(bank ? '先选择一个答案' : '先写下你的尝试或说明卡在哪里'); return; }
  if ((activity.audioUrl || (activity.audio && activity.audio.role !== 'example')) && !activity.audioHeard) { toastMsg('请先听完录音和提问'); return; }
  const localResult = bank ? smartLearningGradeBankActivity(activity, activity.selectedIndex)
    : activity.source === 'bank_set' ? smartLearningGradeOriginal(activity)
    : vocabulary ? smartLearningGradeVocabulary(activity, activity.responses)
      : activity.audio && typeof smartLearningListeningResult === 'function' ? smartLearningListeningResult(activity) : null;
  if ((bank || vocabulary || activity.source === 'bank_set') && !localResult) { toastMsg('题库有更新，无法核对旧题答案。可以暂停后再换一题。'); return; }
  if (answer?.length > 24000) { toastMsg('这次内容较多，请分成几次提交。'); return; }
  if (activity.setId && !options.gradingSet && smartLearningSetCollect(activity, answer)) return;
  if (typeof smartLearningStoreTime === 'function') smartLearningStoreTime(activity);
  activity.draft = answer || ''; activity.status = 'submitted'; activity.evaluationError = '';
  const attempt = { answer, at: new Date().toISOString(), status: 'evaluating' };
  activity.attempts = [...(activity.attempts || []).filter(item => item.status !== 'evaluating'), attempt].slice(-5);
  smartLearningEvaluationInFlight.add(activity.id);
  smartLearningSetActiveActivity(activity);
  const current = () => {
    const latest = smartLearningGetActiveActivity();
    return smartLearningScopeCurrent(scope) && latest?.id === activity.id && latest.status === 'submitted' && latest.attempts?.at(-1)?.at === attempt.at;
  };
  const evaluated = !localResult && typeof smartLearningStandaloneAction === 'function'
    ? smartLearningStandaloneAction(activity.speech ? 'score_voice' : 'feedback') : () => ({});
  try {
    let result = localResult;
    if (activity.speech) {
      const scored = await smartLearningScoreVoice(activity);
      if (!current()) return;
      if (!scored.assessment?.valid || scored.assessment?.mode !== 'dual') throw new Error('incomplete_voice_score');
      activity.assessment = scored.assessment;
      result = scored.evaluation;
      activity.draft = answer = scored.answer;
    } else if (!result) {
      const { type, title, prompt, instructions, material, success, rubric, diagnosticReason, diagnosticDimensions, diagnosticMethod, track } = activity;
      const participation = activity.fields?.length ? smartLearningParticipation(activity) : null;
      const fields = participation?.answered;
      const context = {
        profile, targetDimensions: smartLearningTargetDimensions(profile, smartLearningTrackFor(activity, profile)),
        mission: smartLearningMissionContext(profile), sessionConditions: smartLearningSessionConditions(),
        participation: participation?.statuses, omittedCount: participation?.omitted.length,
        assessmentScope: participation?.omitted.length ? '只评实际作答。未答项完全排除，不据此扣分或推断能力。' : undefined,
        hintsUsed: activity.hintsShown || (activity.tutorHelp ? 1 : 0), priorAttempts: activity.attempts.length - 1,
        selfReport: activity.selfReport || '', previousDraft: activity.previousDraft, previousFeedback: activity.previousFeedback,
        activity: { type, title, prompt, instructions, material, success, rubric, diagnosticReason, diagnosticDimensions,
          passageId: activity.passageId,
          cefr: activity.cefr?.filter(target => !target.fieldIds?.length ||
            target.fieldIds.every(id => fields?.some(field => field.id === id))),
          widget: activity.widget ? smartLearningWidgetBrief(activity.widget) : undefined,
          simulation: activity.simulation ? smartLearningSimulationHistory(activity) : undefined,
          timeLimitSeconds: activity.timeLimitSeconds, timeSpentMs: activity.timeSpentMs,
          diagnosticMethod, fields, track, checkpoint: activity.checkpoint, referenceAnswer: activity.answer, audioScript: activity.audio?.text,
          audioHeard: !!activity.audioHeard, transcriptRevealed: !!activity.transcriptRevealed },
        learnerAnswer: answer, availableMinutes: smartLearningRemainingMinutes()
      };
      result = smartLearningParseActivityEvaluation(await smartLearningCall('feedback', context), activity.fields);
      result = smartLearningReviewParticipation(activity, result);
    }
    if (!current()) return;
    if (vocabulary && result.answer) activity.answer = result.answer;
    if (!result.summary || result.unreadable) throw new Error('反馈内容缺失或格式错误');
    const evaluation = smartLearningFilterAbilityEvidence(activity, result, profile);
    activity.status = 'feedback'; activity.feedback = evaluation;
    try { sessionStorage.removeItem(smartLearningScratchKey(activity)); } catch (_) {}
    activity.attempts[activity.attempts.length - 1] = { answer, at: attempt.at, status: 'evaluated', verdict: evaluation.verdict };
    const record = smartLearningRecordEvidence(activity, evaluation, answer);
    activity.recordId = record?.id;
    activity.nextTeachingStep = smartLearningTeachingDecision(record, profile);
    smartLearningSaveWork(activity);
    if (activity.setId) smartLearningSetGraded(activity);
    smartLearningSetActiveActivity(activity);
    smartLearningRecordEvent('activity_evaluated', { activityId: activity.id, taskId: activity.taskId, verdict: evaluation.verdict, score: evaluation.score });
    const actions = evaluated('done');
    if (!options.gradingSet) smartLearningTutorMessage('tutor', evaluation.summary,
      { activityFeedbackFor: activity.id, recordId: activity.recordId, ...actions });
    smartLearningRenderTutor(); smartLearningRenderProgress(); smartLearningRenderRecall();
    if (activity.taskId) smartLearningRecordTask(activity.taskId,
      record?.incomplete ? 'review' : 'done', { evaluation, recordId: record.id });
    if (!options.gradingSet) smartLearningShowActivity();
  } catch (error) {
    if (!current()) return;
    evaluated('failed');
    activity.status = activity.speech ? 'active' : 'submitted';
    activity.evaluationError = error?.voiceMessage ? error.message :
      activity.speech ? '双评未完成，录音还在，可以重试。' : smartLearningFailure(error, '评价') + ' 可以重新评价。';
    smartLearningSetActiveActivity(activity);
    smartLearningRecordEvent('activity_evaluation_error', { activityId: activity.id });
    toastMsg(activity.evaluationError);
  } finally {
    evaluated('stopped');
    if (smartLearningScopeCurrent(scope)) smartLearningEvaluationInFlight.delete(activity.id);
  }
}

function smartLearningRevealActivityAnswer() {
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.status !== 'feedback' || !activity.answer) return;
  activity.answerRevealed = !activity.answerRevealed;
  smartLearningSetActiveActivity(activity);
}

function smartLearningRetryActivity() {
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.status !== 'feedback') return;
  if (activity.setId) return;
  activity.status = 'active'; activity.draft = ''; activity.feedback = null; activity.answerRevealed = false;
  activity.hintsShown = 0; activity.selectedIndex = null; activity.selfReport = ''; activity.audioHeard = false;
  delete activity.audioPlays; delete activity.audioStarted; delete activity.widgetState; delete activity.simulationRun; delete activity.timeSpentMs;
  if (activity.speech || activity.audio) {
    smartLearningResetVoice(activity);
    activity.id = 'sla-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  if (activity.fields) activity.responses = {};
  delete activity.participation; delete activity.fieldBehavior; delete activity.tutorHelp;
  if (activity.source === 'bank_set') delete activity.answer;
  delete activity.excluded; delete activity.recordId; delete activity.nextTeachingStep;
  smartLearningSetActiveActivity(activity);
}

async function smartLearningContinueActivity() {
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.status !== 'feedback' || smartLearningTutorBusy || smartLearningBusy) return;
  if (activity.setId) {
    const set = smartLearningFindSet(activity.setId);
    if (set && set.phase !== 'done') return smartLearningAdvanceSet(set);
    smartLearningSetActiveActivity(null);
    renderSmartLearningBoard();
    return;
  }
  smartLearningRecordEvent('activity_completed', { activityId: activity.id, taskId: activity.taskId, verdict: activity.feedback?.verdict });
  const next = smartLearningNextPhase(activity);
  if (next && smartLearningRemainingMinutes() >= next.estimatedMinutes) {
    smartLearningBeginPractice(next); return;
  }
  if (next) {
    const queue = smartLearningStoredList('smartLearningActivityQueue').filter(item => item.id !== next.id);
    setSetting('smartLearningActivityQueue', [next, ...queue].slice(0, 24));
  }
  setSetting('smartLearningActiveActivity', null);
  renderSmartLearningBoard();
  await smartLearningArrangePractice({ afterFeedback: true });
}

registerAction('smart-learning-next-vocabulary', function () {
  const current = smartLearningGetActiveActivity();
  if (smartLearningTutorBusy || smartLearningBusy || current?.id !== this.dataset.arg1 ||
      current?.source !== 'vocabulary' || current.status !== 'feedback') return;
  const minutes = smartLearningRemainingMinutes();
  if (!minutes) { toastMsg('本次时间已用完，延长 5 分钟后可以再抽一组'); return; }
  const profile = smartLearningCurrentProfile();
  const next = smartLearningVocabularyPick(profile, minutes);
  if (!next || !smartLearningPresentOffer(next, profile, { deferred: false })) {
    toastMsg('目前没有足够的新词，可以先练习主动运用。');
    return;
  }
  smartLearningStartOfferedDiagnostic();
});

function smartLearningStartOfferedDiagnostic() {
  const activity = smartLearningGetActiveActivity();
  if (!activity || activity.type !== 'diagnosis' || activity.status !== 'offered') return;
  if (!smartLearningPrepareOffer(activity, smartLearningCurrentProfile(), { deferred: false })) {
    toastMsg('这项诊断的材料已失效，可以先练习或换一项。'); return;
  }
  if (!smartLearningActivityMatchesGoal(activity, smartLearningCurrentProfile().goal)) return;
  if (!smartLearningResourcesFit(activity, smartLearningVoiceAvailability(smartLearningCurrentProfile()))) {
    toastMsg('本次条件不支持这项诊断，可以先换一项或调整条件。');
    return;
  }
  activity.status = 'active';
  activity.diagnosticOffer = false;
  smartLearningDeferDiagnostics(activity.goalKey, 'started', 0);
  if (activity.taskId) {
    const plan = smartLearningGetPlan();
    const task = plan?.tasks.find(item => item.id === activity.taskId);
    if (task) {
      task.status = 'started'; task.startedAt = task.startedAt || new Date().toISOString();
      plan.activeTaskId = task.id; plan.updatedAt = new Date().toISOString(); setSetting('smartLearningPlan', plan);
    }
  }
  smartLearningSetActiveActivity(activity);
  smartLearningRecordEvent('diagnostic_started', { activityId: activity.id, goalKey: activity.goalKey, dimensions: activity.diagnosticDimensions || [] });
  smartLearningShowActivity();
}

function smartLearningCloseDiagnosticOffer(snoozeMinutes, outcome) {
  const activity = smartLearningGetActiveActivity();
  if (activity?.type !== 'diagnosis' || activity.status !== 'offered') return null;
  const goalKey = activity.goalKey || smartLearningCurrentProfile().goal;
  const until = smartLearningDeferDiagnostics(goalKey, outcome, snoozeMinutes);
  smartLearningRecordEvent('diagnostic_deferred', { activityId: activity.id, goalKey, outcome, until });
  const plan = smartLearningGetPlan();
  const task = plan?.tasks.find(item => item.id === activity.taskId);
  if (task) {
    task.status = outcome === 'skipped' ? 'skipped' : 'todo';
    if (plan.activeTaskId === task.id) plan.activeTaskId = null;
    setSetting('smartLearningPlan', plan);
  }
  setSetting('smartLearningActiveActivity', null);
  renderSmartLearningBoard();
  toastMsg(outcome === 'skipped' ? '这次先练习，24 小时内不再主动建议诊断' : '已延后一天。也可以随时主动测一测。');
  return activity;
}

function smartLearningPauseActivity(silent = false) {
  smartLearningFlushDraft();
  const activity = smartLearningGetActiveActivity();
  if (!activity) return;
  smartLearningReadingTutor = false;
  smartLearningLeaveView();
  if (activity.setId && typeof smartLearningPauseSet === 'function') {
    smartLearningPauseSet(activity);
  } else if (activity.status !== 'feedback' || activity.cardId) {
    activity.resumeStatus = activity.status;
    activity.status = 'paused';
    const rows = getSetting('smartLearningPausedActivities', []);
    const paused = Array.isArray(rows) ? rows.filter(item => item.id !== activity.id) : [];
    paused.unshift(activity);
    let sameGoal = 0;
    setSetting('smartLearningPausedActivities', paused.filter(item => item.goalKey !== activity.goalKey || ++sameGoal <= 8));
  }
  setSetting('smartLearningActiveActivity', null);
  if (!silent) {
    renderSmartLearningBoard();
    toastMsg('已保存进度，可以稍后继续');
  }
}

function smartLearningResumeActivity(activityId = '') {
  const rows = getSetting('smartLearningPausedActivities', []);
  if (!Array.isArray(rows) || !rows.length) return;
  const index = activityId ? rows.findIndex(item => item.id === activityId) : 0;
  if (index < 0) return;
  if (!smartLearningActivityMatchesGoal(rows[index], smartLearningCurrentProfile().goal)) {
    toastMsg('这项进度属于另一个学习目标，暂时不会混入当前计划');
    return;
  }
  const active = smartLearningGetActiveActivity();
  if (active?.status === 'submitted') { smartLearningShowActivity(); return; }
  if (!rows[index].feedback && !smartLearningResourcesFit(rows[index], smartLearningVoiceAvailability(smartLearningCurrentProfile()))) {
    toastMsg('这项进度需要听音或录音，已保留。可以调整本次条件或让导师换个练法。');
    return;
  }
  const [activity] = rows.splice(index, 1);
  activity.status = activity.feedback ? 'feedback' : activity.resumeStatus === 'offered' || activity.diagnosticOffer ? 'offered'
    : activity.resumeStatus === 'submitted' ? 'submitted' : 'active';
  delete activity.resumeStatus;
  setSetting('smartLearningPausedActivities', rows);
  if (active) smartLearningPauseActivity(true);
  if (activity.taskId) {
    const plan = smartLearningGetPlan();
    if (plan) { plan.activeTaskId = activity.taskId; plan.updatedAt = new Date().toISOString(); setSetting('smartLearningPlan', plan); }
  }
  smartLearningSetActiveActivity(activity);
  smartLearningShowActivity();
}

function smartLearningStartRecall(cardId) {
  const card = smartLearningRecallRows().find(item => item.id === cardId && (item.goal || '') === smartLearningCurrentProfile().goal);
  if (!card) return;
  const activity = smartLearningNormalizeActivity({
    type: 'recall', title: '回想 · ' + smartLearningCleanText(card.skill || '关键内容', 70),
    prompt: card.cue, instructions: '先尽量从记忆中重建要点。可以用自己的话作答，再查看提示或参考答案。',
    answer: card.answer, hints: card.hints, estimatedMinutes: Math.max(1, Math.min(smartLearningRemainingMinutes(), 3)), cardId: card.id, source: 'spaced_retrieval'
  }, { cardId: card.id, source: 'spaced_retrieval' });
  smartLearningBeginPractice(activity);
  smartLearningRecordEvent('recall_started', { cardId });
  const queue = getSetting('smartLearningActivityQueue', []);
  if (Array.isArray(queue) && queue.length) smartLearningSetStatus('当前先完成到期回想，之后会接着做资料练习。', 'ready');
  smartLearningShowActivity();
}

function smartLearningSources() {
  const rows = getSetting('smartLearningSources', []);
  const goal = smartLearningCurrentProfile().goal;
  return Array.isArray(rows) ? rows.filter(item => item && item.id && item.content && (item.goalKey === undefined || item.goalKey === goal)).slice(0, 16) : [];
}

function smartLearningSaveSource(showToast = true) {
  const titleInput = document.getElementById('smartLearningSourceTitle');
  const contentInput = document.getElementById('smartLearningSourceText');
  const content = smartLearningCleanText(contentInput?.value, 9000);
  if (!content) { contentInput?.focus(); if (showToast) toastMsg('先粘贴一段想学会的资料'); return null; }
  if (smartLearningSources().length >= 16) { toastMsg('这个目标的资料已满，请先移除不用的资料。'); return null; }
  const title = smartLearningCleanText(titleInput?.value, 100) || '学习材料 · ' + new Date().toLocaleDateString();
  const rows = smartLearningStoredList('smartLearningSources');
  const source = { goalKey: smartLearningCurrentProfile().goal, id: 'slsource-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, content, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  rows.unshift(source);
  setSetting('smartLearningSources', rows);
  setSetting('smartLearningSelectedSourceId', source.id);
  if (titleInput) titleInput.value = '';
  if (contentInput) contentInput.value = '';
  smartLearningRenderSources();
  if (showToast) toastMsg('资料已保存，并已选为当前学习材料');
  return source;
}

function smartLearningSelectSource(sourceId) {
  const source = smartLearningSources().find(item => item.id === sourceId);
  if (!source) return;
  setSetting('smartLearningSelectedSourceId', source.id);
  smartLearningRenderSources();
  renderSmartLearningBoard();
  toastMsg('已选中「' + smartLearningCleanText(source.title, 70) + '」');
}

function smartLearningDeleteSource(sourceId) {
  if (!smartLearningSources().some(item => item.id === sourceId)) return;
  const rows = smartLearningStoredList('smartLearningSources').filter(item => item.id !== sourceId);
  setSetting('smartLearningSources', rows);
  if (getSetting('smartLearningSelectedSourceId', '') === sourceId) setSetting('smartLearningSelectedSourceId', '');
  setSetting('smartLearningActivityQueue', (getSetting('smartLearningActivityQueue', []) || []).filter(item => item.sourceId !== sourceId));
  smartLearningRenderSources(); renderSmartLearningBoard();
}

function smartLearningRenderSources() {
  const host = document.getElementById('smartLearningSourcesList');
  const count = document.getElementById('smartLearningSourceCount');
  if (!host) return;
  const rows = smartLearningSources();
  const selectedId = getSetting('smartLearningSelectedSourceId', '');
  if (count) count.textContent = rows.length + ' 条资料';
  host.replaceChildren();
  rows.forEach(source => {
    const item = document.createElement('article'); item.className = 'sl-source-item' + (source.id === selectedId ? ' is-selected' : '');
    const head = document.createElement('div'); head.className = 'sl-source-head';
    const title = document.createElement('strong'); title.textContent = smartLearningCleanText(source.title, 100);
    const selected = document.createElement('span'); selected.textContent = source.id === selectedId ? '当前材料' : '';
    head.append(title, selected);
    const excerpt = document.createElement('p'); excerpt.textContent = smartLearningCleanText(source.content, 240) + (source.content.length > 240 ? '…' : '');
    const actions = document.createElement('div'); actions.className = 'sl-source-actions';
    const choose = document.createElement('button'); choose.type = 'button'; choose.dataset.action = 'smart-learning-source-select'; choose.dataset.arg1 = source.id; choose.textContent = source.id === selectedId ? '已选中' : '设为当前材料'; choose.disabled = source.id === selectedId;
    const practice = document.createElement('button'); practice.type = 'button'; practice.className = 'sl-task-start'; practice.dataset.action = 'smart-learning-source-practice'; practice.dataset.arg1 = source.id; practice.textContent = '练习这段资料 ↗';
    const remove = document.createElement('button'); remove.type = 'button'; remove.dataset.action = 'smart-learning-source-delete'; remove.dataset.arg1 = source.id; remove.textContent = '移除';
    actions.append(choose, practice, remove); item.append(head, excerpt, actions); host.append(item);
  });
  if (!rows.length) { const empty = document.createElement('p'); empty.className = 'sl-muted'; empty.textContent = '保存的材料会与任务池一起管理。'; host.append(empty); }
}

function smartLearningApplyGoalPreset(presetId) {
  const scoreMatch = String(presetId || '').match(/^shanghai-(120|130|140)$/);
  const levelMatch = String(presetId || '').match(/^cefr-(a1|a2|b1|b2|c1|c2)$/i);
  let preset;
  if (scoreMatch) {
    const score = scoreMatch[1];
    preset = {
      goal: `上海高考英语达到 ${score}/150 分`,
      outcome: `以 ${score}/150 为目标。根据当前证据和题型覆盖安排训练。导师会在能力缺口会改变后续安排时建议短诊断，也可以从正常练习中顺带观察。单次模拟分只作参考，阶段达成需看多次、不同题型的稳定表现。`,
      domain: '上海高考英语'
    };
  } else if (levelMatch) {
    const level = levelMatch[1].toUpperCase();
    const descriptions = {
      A1: '围绕 CEFR A1 的熟悉日常表达、基本信息交换和简单指令理解，从真实情境练习逐步收集证据；起点关键能力不明时再建议短诊断。',
      A2: '围绕 CEFR A2 的常见生活任务、简短文本理解与简单互动，从练习和情境迁移逐步收集证据；诊断会改变安排时再建议短测。',
      B1: '围绕 CEFR B1 的熟悉话题理解、连贯表达与日常互动能力，通过听说读写任务逐步观察；只在有必要时抽样诊断。',
      B2: '围绕 CEFR B2 的复杂文本理解、较流畅互动和清晰论证能力，通过多种真实情境任务逐步观察；诊断会改变安排时再建议短测。',
      C1: '围绕 CEFR C1 的复杂内容理解、灵活表达、结构化论证与语体控制，通过多场景练习与迁移任务逐步取证；不机械进行整套摸底。',
      C2: '围绕 CEFR C2 的高难度理解、精确表达和语用适应能力，通过高区分度任务逐步取证；只在缺口影响后续路径时建议短诊断。'
    };
    preset = { goal: `英语综合能力达到 CEFR ${level}`, outcome: descriptions[level] + ' 按公开能力描述校准，不以单次活动直接宣布达到等级。', domain: `英语 · CEFR ${level} 目标` };
  } else return false;
  const existing = smartLearningCurrentProfile();
  const archived = smartLearningStoredList('smartLearningArchivedPlans').find(row => row.goal === preset.goal);
  const updated = existing.goal === preset.goal ? existing : archived?.profile || { ...preset, focusSkills: [] };
  smartLearningRenderedProfile = null;
  smartLearningUpdateProfile(updated);
  renderSmartLearningBoard();
  document.getElementById('smartLearningTutorHeading')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  toastMsg('目标模板已填好，可以继续调整目标、期限和偏好');
  return true;
}

function smartLearningParseSourceActivities(raw, sourceId) {
  const source = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = source.indexOf('{'); const last = source.lastIndexOf('}');
  if (first < 0 || last <= first) throw new Error('没有生成可读取的练习序列');
  let parsed;
  try { parsed = JSON.parse(source.slice(first, last + 1)); } catch (_) { throw new Error('练习序列格式暂时无法读取'); }
  const candidates = (Array.isArray(parsed.activities) ? parsed.activities : []).slice(0, 4)
    .map(activity => {
      if (!activity) return null;
      const normalized = smartLearningNormalizeActivity({ ...activity, estimatedMinutes: activity.estimatedMinutes || 4 }, { source: 'user_material', sourceId });
      return smartLearningUsableActivity(activity, normalized, smartLearningCurrentProfile(), 180, true) ? normalized : null;
    })
    .filter(Boolean);
  const activities = [];
  let remaining = smartLearningRemainingMinutes();
  for (const activity of candidates) {
    if (remaining < 1) break;
    if (activity.type === 'diagnosis') continue;
    activity.estimatedMinutes = Math.min(remaining, activity.estimatedMinutes);
    remaining -= activity.estimatedMinutes;
    activities.push(activity);
  }
  if (!activities.length) throw new Error('生成结果中没有可开始的活动');
  return { summary: smartLearningCleanText(parsed.summary, 500), activities, teach_points: Array.isArray(parsed.teach_points) ? parsed.teach_points.slice(0, 3) : [] };
}

async function smartLearningPracticeSource(sourceId = '') {
  let source = smartLearningSources().find(item => item.id === sourceId) || null;
  if (!source && !sourceId && document.getElementById('smartLearningSourceText')?.value.trim()) source = smartLearningSaveSource(false);
  if (!source) source = smartLearningSources().find(item => item.id === getSetting('smartLearningSelectedSourceId', '')) || null;
  if (!source) { document.getElementById('smartLearningSourceText')?.focus(); toastMsg('先粘贴或选择一段学习资料'); return; }
  if (smartLearningBusy || smartLearningTutorBusy) return;
  if (smartLearningRemainingMinutes() < 1) { toastMsg('本次时间已用完，可以延长 5 分钟或先结束。'); return; }
  const active = smartLearningGetActiveActivity();
  if (active?.status === 'submitted') { smartLearningShowActivity(); return; }
  const scope = smartLearningRequestScope(true);
  const button = sourceId ? document.querySelector(`[data-action="smart-learning-source-practice"][data-arg1="${sourceId}"]`) : null;
  const created = typeof smartLearningStandaloneAction === 'function' ? smartLearningStandaloneAction('material') : () => ({});
  smartLearningWaitingText('导师正在阅读资料并设计活动…');
  smartLearningBusy = true; smartLearningRenderBusy();
  if (button) { button.disabled = true; button.textContent = '正在设计活动…'; }
  smartLearningSetStatus('正在根据资料安排由理解到应用的活动序列…', 'busy');
  try {
    const profile = smartLearningCurrentProfile();
    await smartLearningCheckTools();
    if (!smartLearningScopeCurrent(scope)) return;
    const availableMinutes = smartLearningRemainingMinutes();
    const context = { profile, source: { title: source.title, content: source.content }, availableMinutes,
      recentEvidence: smartLearningRecentTutorEvidence(profile), availableTools: smartLearningResourceMenu(profile, availableMinutes, true) };
    const raw = await smartLearningCall('material', context);
    if (!smartLearningScopeCurrent(scope) || smartLearningGetActiveActivity()?.id !== active?.id ||
        smartLearningGetActiveActivity()?.status !== active?.status ||
        !smartLearningSources().some(item => item.id === source.id)) return;
    const sequence = smartLearningParseSourceActivities(raw, source.id);
    setSetting('smartLearningActivityQueue', [...sequence.activities.slice(1), ...smartLearningStoredList('smartLearningActivityQueue')].slice(0, 24));
    const firstActivity = sequence.activities[0];
    smartLearningBeginPractice(firstActivity);
    const message = sequence.summary || `我根据「${source.title}」设计了${sequence.activities.length}个连续活动，从回想走向解释和应用。`;
    const tutorMessage = smartLearningTutorMessage('tutor', message, { activityType: firstActivity.type, sourceId: source.id, ...created('done', sequence) });
    smartLearningRecallCardsFromResponse(sequence, tutorMessage.id);
    smartLearningRecordEvent('source_practice_created', { sourceId: source.id, activityCount: sequence.activities.length });
    smartLearningRenderTutor(); smartLearningRenderRecall();
    smartLearningShowActivity();
  } catch (error) {
    if (!smartLearningScopeCurrent(scope)) return;
    created('failed');
    smartLearningSetStatus('这组练习没能生成成功，保存的资料还在', 'error');
    toastMsg(smartLearningFailure(error, '资料练习生成'));
  } finally {
    if (smartLearningScopeCurrent(scope)) { smartLearningBusy = false; smartLearningRenderBusy(); }
    created('stopped');
    if (button) { button.disabled = false; button.textContent = '练习这段资料 ↗'; }
  }
}

function smartLearningStartQueuedActivity(minutes = smartLearningRemainingMinutes(), allowOffer = true, id = '') {
  const profile = smartLearningCurrentProfile();
  const queue = getSetting('smartLearningActivityQueue', []);
  if (!Array.isArray(queue)) return false;
  const review = smartLearningDiagnosticReview(profile);
  const index = queue.findIndex(item => (!id || item.id === id) && smartLearningActivityMatchesGoal(item, profile.goal)
    && smartLearningResourcesFit(item, smartLearningVoiceAvailability(profile))
    && (item.type !== 'diagnosis' || (allowOffer && !review.deferred)));
  if (index === -1 || queue[index].estimatedMinutes > minutes) return false;
  const [next] = queue.splice(index, 1);
  setSetting('smartLearningActivityQueue', queue);
  if (next.type === 'diagnosis') return smartLearningPresentOffer(next, profile, review);
  smartLearningBeginPractice(next);
  return true;
}


async function smartLearningRequestTasks(profile, taskCount, maxMinutes, reason = '', planning = {}) {
  const scope = smartLearningRequestScope(true);
  await smartLearningCheckTools();
  if (!smartLearningScopeCurrent(scope)) throw new Error('expired');
  const context = {
    profile, availableMinutes: smartLearningRemainingMinutes(), taskCount, reason, maxTaskMinutes: maxMinutes,
    assessment: typeof smartLearningFrameworkContext === 'function' ? smartLearningFrameworkContext(profile) : undefined,
    mission: planning.mission || smartLearningMissionContext(profile), planRationale: planning.planRationale,
    calculations: planning.calculations, notebook: smartLearningNotebookContext(profile, smartLearningVisibleHistory(profile.goal)).notebook,
    observations: smartLearningObservationSummary(profile), sessionConditions: smartLearningSessionConditions(),
    diagnosticReview: smartLearningDiagnosticReview(profile), reviews: smartLearningReviews(profile),
    capabilityBaseline: smartLearningBaselineSummary(profile), vocabulary: smartLearningVocabularyReport(profile),
    path: smartLearningPath(profile), nextStep: smartLearningPendingStep(profile), recentWork: smartLearningWorkContext(profile),
    availableTools: smartLearningResourceMenu(profile, maxMinutes), learningContext: smartLearningEvidenceSummary(profile),
    recentEvidence: smartLearningRecentTutorEvidence(profile)
  };
  const raw = await smartLearningCall('plan', context);
  return smartLearningSafeTasks(smartLearningParseModelPlan(raw, taskCount, maxMinutes), profile);
}

async function smartLearningGeneratePlan() {
  if (smartLearningBusy || smartLearningTutorBusy) return;
  const profile = smartLearningSaveProfile(false);
  if (!profile) return;
  const scope = smartLearningRequestScope(true);
  const button = document.querySelector('[data-action="smart-learning-generate-plan"]');
  const planned = typeof smartLearningStandaloneAction === 'function' ? smartLearningStandaloneAction('plan') : () => ({});
  smartLearningWaitingText('导师正在制定学习计划…');
  smartLearningBusy = true; smartLearningRenderBusy();
  if (button) { button.disabled = true; button.textContent = '正在拆解目标…'; }
  smartLearningSetStatus('正在分析目标与偏好，生成可随时开始的任务池…', 'busy');
  try {
    const generated = await smartLearningRequestTasks(profile, 7, 60);
    if (!smartLearningScopeCurrent(scope)) return;
    smartLearningApplyPlan(profile, { ...generated, ...planned('done', generated) });
    renderSmartLearningBoard();
    toastMsg('已为你的目标生成 ' + generated.tasks.length + ' 项任务');
  } catch (error) {
    if (!smartLearningScopeCurrent(scope)) return;
    planned('failed');
    smartLearningSetStatus('计划没生成成功，可以检查模型设置后重试', 'error');
    toastMsg(smartLearningFailure(error, '计划生成'));
  } finally {
    if (smartLearningScopeCurrent(scope)) { smartLearningBusy = false; smartLearningRenderBusy(); }
    planned('stopped');
    if (button && smartLearningScopeCurrent(scope)) { button.disabled = false; button.textContent = '生成 / 更新计划'; }
  }
}

function smartLearningStartTask(taskId) {
  const plan = smartLearningGetPlan();
  const task = plan?.tasks.find(item => item.id === taskId);
  if (!task || ['done', 'skipped'].includes(task.status)) return;
  const current = smartLearningGetActiveActivity();
  if (current?.taskId === taskId || current?.status === 'submitted') { smartLearningShowActivity(); return; }
  const profile = smartLearningCurrentProfile();
  const review = smartLearningDiagnosticReview(profile);
  const diagnostic = smartLearningIsDiagnosticTask(task);
  if (!smartLearningResourcesFit(task.activity, smartLearningVoiceAvailability(profile))) {
    void smartLearningSendMessage('换一种可以完成的方式练习「' + task.title + '」。', {
      automatic: true, taskId, practiceOnly: true, instruction: '原任务需要当前无法使用的工具。请保留学习目的，调整为现在可以做的任务。'
    });
    return;
  }
  if (diagnostic && review.deferred) { toastMsg('已按你的选择暂缓诊断。可以在导师区主动测一测。'); return; }
  const paused = getSetting('smartLearningPausedActivities', []);
  const unfinished = Array.isArray(paused) && paused.find(item => item.taskId === taskId && smartLearningActivityMatchesGoal(item, profile.goal) && !item.feedback);
  if (unfinished) {
    smartLearningResumeActivity(unfinished.id); return;
  }
  if (task.status === 'review') {
    void smartLearningSendMessage('换个方法练习「' + task.title + '」。', {
      taskId, automatic: true, instruction: '这项任务尚有未评部分。结合目标和已答情况，自主选择怎样继续，不重复已经完成的要求。'
    });
    return;
  }
  const input = task.activity ? { ...task.activity } : {
    type: task.type === 'recall' ? 'recall' : task.type === 'explain' ? 'teach_back' : ['application', 'transfer'].includes(task.type) ? 'application' : 'question',
    title: task.title, prompt: task.practice || task.objective || task.title,
    instructions: task.objective, material: task.lesson, success: task.success, estimatedMinutes: task.minutes
  };
  if (diagnostic) {
    input.type = 'diagnosis';
    input.diagnosticReason ||= task.diagnosticReason || task.objective || task.success;
    input.diagnosticDimensions ||= task.diagnosticDimensions;
  }
  const activity = smartLearningNormalizeActivity(input, { source: 'plan', taskId, planStage: task.stage, milestoneId: task.milestoneId });
  if (!activity) { toastMsg('缺少可开始的练习内容，请让导师换一项'); return; }
  if (diagnostic) {
    if (!smartLearningPresentOffer(activity, profile, review)) {
      toastMsg('这项诊断缺少可观察的目标，先安排普通练习');
      void smartLearningArrangePractice({ practiceOnly: true });
    }
    return;
  }
  task.status = 'started';
  task.startedAt = new Date().toISOString();
  plan.activeTaskId = task.id;
  plan.updatedAt = new Date().toISOString();
  setSetting('smartLearningPlan', plan);
  smartLearningBeginPractice(activity);
  smartLearningRecordEvent('task_started', { taskId: task.id, taskType: task.type });
}

async function smartLearningStartNow() {
  return smartLearningArrangePractice();
}

function smartLearningRecordTask(taskId, result, options = {}) {
  const plan = smartLearningGetPlan();
  const task = plan?.tasks.find(item => item.id === taskId);
  if (!task || !['done', 'review'].includes(result)) return;
  task.status = result;
  task.finishedAt = result === 'done' ? new Date().toISOString() : null;
  plan.activeTaskId = plan.activeTaskId === taskId ? null : plan.activeTaskId;
  plan.updatedAt = new Date().toISOString();
  const history = getSetting('smartLearningHistory', []);
  const rows = Array.isArray(history) ? history : [];
  rows.push({ recordId: options.recordId || null, title: task.title, type: task.type, result, at: new Date().toISOString(), verdict: options.evaluation?.verdict || '', goalKey: smartLearningCurrentProfile().goal });
  setSetting('smartLearningHistory', rows.slice(-30));
  setSetting('smartLearningPlan', plan);
  renderSmartLearningBoard();
  toastMsg(result === 'done' ? '已记下这次进展' : '已标记为需要巩固，后续计划会参考');
}

function smartLearningHandleTimeAction() {
  smartLearningSetMinutes(this.dataset.arg1);
}

function smartLearningHandleCustomTime(event) {
  if (event.type !== 'change') return;
  smartLearningSetMinutes(this.value || getSetting('smartLearningTime', 15));
}

registerAction('smart-learning-time', smartLearningHandleTimeAction);
registerAction('smart-learning-custom-time', smartLearningHandleCustomTime);
registerAction('smart-learning-send', function () { void smartLearningSendMessage(); });
registerAction('smart-learning-quick-message', function () { void smartLearningSendMessage(this.dataset.arg1 || '', { shortcut: true }); });
registerAction('smart-learning-recall-hint', function () { smartLearningRecallHint(this.dataset.arg1); });
registerAction('smart-learning-recall-rate', function () { smartLearningRateRecall(this.dataset.arg1, this.dataset.arg2); });
registerAction('smart-learning-start-recall', function () { smartLearningStartRecall(this.dataset.arg1); });
registerAction('smart-learning-activity-hint', function () { smartLearningActivityHint(); });
registerAction('smart-learning-activity-submit', function () { void smartLearningSubmitActivity(); });
registerAction('smart-learning-edit-answer', function () {
  const active = smartLearningGetActiveActivity();
  if (active?.id !== this.dataset.arg1 || active.status !== 'submitted' || smartLearningEvaluationInFlight.has(active.id)) return;
  active.status = 'active'; active.evaluationError = '';
  smartLearningSetActiveActivity(active);
});
registerAction('smart-learning-voice-text', function () {
  smartLearningFlushDraft();
  const active = smartLearningGetActiveActivity();
  if (active?.id !== this.dataset.arg1 || active.status !== 'active' || (!active.speech && !active.audio)) return;
  const listening = active.audio?.text && active.audio.role !== 'example';
  const concealed = active.speech?.listenRepeat || active.fields?.some(field => field.kind === 'dictation' || field.compareAudio);
  const prompt = concealed || active.speech && ['sentence', 'paragraph'].includes(active.speech.kind)
    ? '用自己的话解释下面英文的含义，再把它改写成一句自然的英文。'
    : active.prompt;
  const text = smartLearningNormalizeActivity({
    type: '文字练习', title: '换成文字练习', prompt, track: active.track,
    instructions: '只讨论文字内容。这次不会产生听力、发音或口语评分，原活动已暂停。',
    material: [...new Set([active.material, listening && active.audio.text, ['sentence', 'paragraph'].includes(active.speech?.kind) && active.speech.references[0]]
      .filter(Boolean))].join('\n'), estimatedMinutes: active.estimatedMinutes, fields: concealed ? [] : active.fields
  }, { source: 'text_alternative' });
  if (!text) return;
  if (listening) active.transcriptRevealed = true;
  active.tutorHelp = true;
  setSetting('smartLearningActiveActivity', active);
  text.transcriptRevealed = !!listening;
  if (!concealed) { text.draft = active.draft || ''; text.responses = active.responses || {}; }
  smartLearningBeginPractice(text);
});
registerAction('smart-learning-activity-revise', function () { smartLearningRetryActivity(); });
registerAction('smart-learning-activity-continue', function () { smartLearningContinueActivity(); });
registerAction('smart-learning-activity-pause', function () { smartLearningPauseActivity(); });
registerAction('smart-learning-diagnostic-start', function () { smartLearningStartOfferedDiagnostic(); });
registerAction('smart-learning-diagnostic-defer', function () { smartLearningCloseDiagnosticOffer(24 * 60, 'deferred'); });
registerAction('smart-learning-diagnostic-skip', function () {
  const offer = smartLearningCloseDiagnosticOffer(1440, 'skipped');
  if (offer) void smartLearningArrangePractice({ practiceOnly: true, excludeIds: [offer.sourceId, offer.evidenceGroup].filter(Boolean) });
});
registerAction('smart-learning-resume-activity', function () { smartLearningResumeActivity(this.dataset.arg1); });
registerAction('smart-learning-save-profile', function () { smartLearningSaveProfile(true); });
registerAction('smart-learning-generate-plan', function () { void smartLearningGeneratePlan(); });
registerAction('smart-learning-start-now', function () { void smartLearningStartNow(); });
registerAction('smart-learning-start-task', function () { smartLearningStartTask(this.dataset.arg1); });
registerAction('smart-learning-task-result', function () { smartLearningRecordTask(this.dataset.arg1, this.dataset.arg2); });
registerAction('smart-learning-refresh', function () { smartLearningFlushDraft(); renderSmartLearningBoard(); });
registerAction('smart-learning-confidence', function () {
  const activity = smartLearningGetActiveActivity();
  if (activity?.status !== 'active' || activity.id !== this.dataset.arg1) return;
  activity.selfReport = activity.selfReport === this.dataset.arg2 ? '' : this.dataset.arg2;
  setSetting('smartLearningActiveActivity', activity);
  this.parentElement.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.arg2 === activity.selfReport)));
});
registerAction('smart-learning-goal-preset', function () { smartLearningApplyGoalPreset(this.dataset.arg1); });
registerAction('smart-learning-source-save', function () { smartLearningSaveSource(true); });
registerAction('smart-learning-source-practice', function () { void smartLearningPracticeSource(this.dataset.arg1 || ''); });
registerAction('smart-learning-source-select', function () { smartLearningSelectSource(this.dataset.arg1); });
registerAction('smart-learning-source-delete', function () { smartLearningDeleteSource(this.dataset.arg1); });

document.addEventListener('keydown', event => {
  const input = event.target?.closest?.('#smartLearningMessage');
  if (!input || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void smartLearningSendMessage();
});

let smartLearningDraftSaveTimer = null;
document.addEventListener('input', event => {
  if (!event.target?.matches?.('#smartLearningActivityAnswer')) return;
  clearTimeout(smartLearningDraftSaveTimer);
  smartLearningDraftSaveTimer = setTimeout(() => {
    if (event.target.isConnected) smartLearningFlushDraft();
  }, 500);
});
