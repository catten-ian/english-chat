/* ============================================================
   App module: Smart Learning participation and partial submissions
   The reason for leaving a question unanswered belongs to the learner.
   It is neither the answer nor a judgement about skill.
   ============================================================ */
'use strict';

const SMART_LEARNING_PARTICIPATION = Object.freeze({
  skipped: '已跳过', declined: '暂不作答', inconvenient: '操作不便', unknown: '暂时不会', uncertain: '不确定'
});

function smartLearningPartialAllowed(activity) {
  if (!activity || activity.speech || activity.widget || ['bank', 'vocabulary'].includes(activity.source)) return false;
  if (activity.source !== 'bank_set') return true;
  return !!activity.passageId && activity.passageId === activity.sourceId && activity.fields?.length > 1 &&
    activity.questionNumbers?.length === activity.fields.length &&
    activity.fields.every((field, index) => field.id === 'q' + activity.questionNumbers[index]);
}

function smartLearningParticipationMark(activity, field) {
  if (!smartLearningPartialAllowed(activity)) return '';
  const key = activity.participation?.[field.id];
  return typeof key === 'string' && Object.hasOwn(SMART_LEARNING_PARTICIPATION, key) ? key : '';
}

function smartLearningFieldOmission(activity, field, value) {
  const mark = smartLearningParticipationMark(activity, field);
  if (mark === 'uncertain' && smartLearningFieldAnswer(field, value)) return '';
  return mark;
}

function smartLearningParticipation(activity) {
  const answered = [], omitted = [], statuses = {};
  for (const field of smartLearningNormalizeFields(activity?.fields, 24)) {
    const value = smartLearningFieldValue(field, activity.responses?.[field.id]);
    const mark = smartLearningParticipationMark(activity, field);
    const hasAnswer = !smartLearningFieldOmission(activity, field, value) && !smartLearningFieldMissing(field, value) &&
      !!smartLearningFieldAnswer(field, value);
    statuses[field.id] = mark || (hasAnswer ? 'answered' : 'omitted');
    (hasAnswer ? answered : omitted).push(field);
  }
  return { answered, omitted, statuses };
}

// Some models return a grade for a blank despite only being asked to review
// submitted work. Do not let a missing part poison the rest, the mastery
// estimate, or the schedule. Keep individual comments on the actual answers.
function smartLearningReviewParticipation(activity, result) {
  if (!activity?.fields?.length || activity.source === 'bank_set' ||
      !smartLearningPartialAllowed(activity) || !result || result.unreadable) return result;
  const { answered, omitted } = smartLearningParticipation(activity);
  if (!omitted.length) return result;
  const ids = new Set(answered.map(field => field.id));
  const rows = smartLearningFieldFeedback(result.fieldFeedback, answered);
  const evidence = (Array.isArray(result.abilityEvidence) ? result.abilityEvidence : []).filter(row => {
    const references = [...(Array.isArray(row?.fieldIds) ? row.fieldIds : []), ...(row?.fieldId ? [row.fieldId] : [])];
    return references.every(id => ids.has(id));
  });
  const graded = rows.filter(row => ['secure', 'partial', 'needs_work'].includes(row.verdict));
  const count = graded.filter(row => row.verdict === 'secure').length;
  const complete = answered.length && graded.length === answered.length;
  const label = '已答 ' + answered.length + ' 项，另 ' + omitted.length + ' 项未评价。';
  const reviewed = { ...result, fieldFeedback: rows, abilityEvidence: evidence, score: null };
  const extraneous = result.fieldFeedback?.some?.(row => !ids.has(row?.id)) ||
    evidence.length !== (result.abilityEvidence?.length || 0);
  const conflict = (complete && count === graded.length && ['partial', 'needs_work'].includes(result.verdict)) ||
    (graded.some(row => row.verdict !== 'secure') && result.verdict === 'secure');
  if (!answered.length || !rows.length || extraneous || conflict) {
    const verdict = !complete ? 'uncertain' : count === graded.length ? 'secure' :
      graded.every(row => row.verdict === 'needs_work') ? 'needs_work' : 'partial';
    const summary = label + (count ? '其中 ' + count + ' 项达标。' : '');
    return { ...reviewed, verdict, summary,
      verdictLabel: { secure: '已答部分达标', partial: '已答部分有待完善', needs_work: '已答部分需再练', uncertain: '仅记录已答内容' }[verdict],
      abilityEvidence: evidence.filter(row => (row?.fieldIds?.length || row?.fieldId) &&
        (verdict !== 'secure' || row.verdict !== 'needs_work' && row.verdict !== 'partial')),
      strength: '', correction: '', nextStep: '', evidence: rows.map(row => row.comment).join(' ').slice(0, 500),
      revisit: undefined };
  }
  reviewed.verdictLabel = '已答部分 · ' + (result.verdictLabel || '导师反馈');
  return reviewed;
}

function smartLearningOmissionReview(activity, field, value, block) {
  if (!smartLearningPartialAllowed(activity)) return false;
  const reason = smartLearningFieldOmission(activity, field, value);
  if (!reason && smartLearningFieldAnswer(field, value)) {
    if (smartLearningParticipationMark(activity, field) === 'uncertain')
      block.append(smartLearningFieldNode('span', 'slf-note', '作答时不确定'));
    return false;
  }
  const label = SMART_LEARNING_PARTICIPATION[reason] || '未作答';
  block.append(smartLearningFieldNode('div', 'slf-unobserved', label + ' · 未计入评价'));
  if (field.passage && field.passage === activity.material)
    block.append(smartLearningFieldNode('div', 'slf-reference', field.passage));
  return true;
}

function smartLearningActiveFieldState(view) {
  const current = smartLearningGetActiveActivity();
  return smartLearningFieldViewCurrent(view, current) &&
    JSON.stringify(smartLearningNormalizeFields(current.fields, 24)) === view.schema ? current : null;
}

function smartLearningMarkFields(activity, marks, view) {
  if (activity?.status !== 'active' || !activity.fields?.length || !smartLearningPartialAllowed(activity)) return null;
  const fields = smartLearningNormalizeFields(activity.fields, 24);
  const live = view || smartLearningLiveFieldView(activity, fields);
  const current = live ? smartLearningActiveFieldState(live) : smartLearningGetActiveActivity();
  if (!current || current.status !== 'active' || activity.id !== current.id ||
      current.goalKey !== activity.goalKey || JSON.stringify(fields) !== JSON.stringify(smartLearningNormalizeFields(current.fields, 24))) return null;
  const participation = {};
  for (const field of fields) {
    const mark = Object.hasOwn(marks, field.id) ? marks[field.id] : smartLearningParticipationMark(current, field);
    if (typeof mark === 'string' && Object.hasOwn(SMART_LEARNING_PARTICIPATION, mark)) participation[field.id] = mark;
  }
  const next = { ...current, participation };
  const { responses, answer } = smartLearningReadFields(next);
  next.responses = responses;
  next.draft = answer.slice(0, 24000);
  setSetting('smartLearningActiveActivity', next);
  if (live) {
    live.participation = participation;
    live.refreshMarks?.();
    live.refreshProgress?.();
    live.refreshParticipation?.();
  }
  return next;
}

// An edit is an observable revision of an existing choice or committed draft.
// Typing, adding a second selection and extending a highlight do not, by
// themselves, show indecision. Per-field timings cannot be inferred when
// several controls share a page, so the activity's own timer stays authoritative.
function smartLearningFieldRevised(field, previous, value) {
  if (Array.isArray(previous)) {
    if (field.kind === 'table' || field.kind === 'gaps' || field.kind === 'match')
      return previous.some((old, i) => old !== null && String(old).trim() && value[i] !== null &&
        String(value[i]).trim() && String(old).trim() !== String(value[i]).trim());
    if (!previous.length) return false;
    if (field.kind === 'highlight' && value.length && previous[0] === previous[1] &&
        previous[0] >= value[0] && previous[0] <= value[1]) return false;
    if (field.kind === 'multi' || field.kind === 'markWords') return previous.some(old => !value.includes(old));
    if (field.kind === 'build' && previous.every((n, i) => value[i] === n)) return false;
    return JSON.stringify(value) !== JSON.stringify(previous);
  }
  if (typeof previous === 'string') return !!previous.trim() && !!value.trim() && previous.trim() !== value.trim();
  return previous != null && value != null && previous !== value;
}

function smartLearningObserveFieldChanges(view, event) {
  if (!view.committed) return;
  const current = smartLearningActiveFieldState(view);
  if (!current) return;
  const target = event?.target?.closest?.('.slf-item')?.dataset.fieldId;
  let changed = false;
  const history = { ...current.fieldBehavior };
  for (const field of view.fields) {
    if (target ? field.id !== target : ['text', 'long', 'dictation', 'gaps', 'table', 'match'].includes(field.kind)) continue;
    const value = smartLearningFieldValue(field, current.responses?.[field.id]);
    const old = view.committed.get(field.id);
    view.committed.set(field.id, value);
    if (smartLearningFieldOmission(current, field, value) || !smartLearningFieldRevised(field, old, value)) continue;
    const count = history[field.id]?.changes;
    history[field.id] = { changes: Math.min(999, 1 + (Number.isInteger(count) && count > 0 ? count : 0)) };
    changed = true;
  }
  if (changed) setSetting('smartLearningActiveActivity', { ...current, fieldBehavior: history });
}

function smartLearningParticipationButton(text, onClick) {
  const button = smartLearningFieldNode('button', 'slf-action', text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function smartLearningPrepareParticipation(view, fields, activity) {
  view.fields = fields;
  view.committed = new Map(fields.map(field => [field.id, smartLearningFieldValue(field, activity.responses?.[field.id])]));
  if (!smartLearningPartialAllowed(activity)) return;
  const node = smartLearningFieldNode, button = smartLearningParticipationButton;
  const painters = [];
  if (activity.source === 'bank_set') Object.assign(view, { source: activity.source, sourceId: activity.sourceId,
    passageId: activity.passageId, questionNumbers: activity.questionNumbers });
  view.participation = activity.participation;
  view.omitted = (field, value) => smartLearningFieldOmission(view, field, value);
  fields.forEach((field, index) => {
    const block = view.root.children[index];
    const bar = node('div', 'slf-participation');
    const status = node('span', 'slf-state');
    status.setAttribute('role', 'status');
    const choices = node('div', 'slf-reasons');
    choices.id = block.querySelector('legend').id + '-reasons';
    choices.hidden = true;
    const mark = () => smartLearningParticipationMark(view, field);
    const setOpen = open => {
      more.setAttribute('aria-expanded', String(open));
      choices.hidden = !open;
    };
    function choose(reason) {
      const updated = smartLearningMarkFields(activity, { [field.id]: reason }, view);
      if (!updated) return;
      setOpen(false);
      toggle.focus({ preventScroll: true });
    }
    const toggle = button('跳过', () => choose(mark() ? '' : 'skipped'));
    toggle.classList.add('slf-skip');
    const more = button('说明情况', () => setOpen(choices.hidden));
    more.setAttribute('aria-controls', choices.id);
    more.setAttribute('aria-expanded', 'false');
    bar.append(status, toggle, more, choices);
    choices.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        more.focus({ preventScroll: true });
      }
    });
    for (const reason of ['uncertain', 'unknown', 'inconvenient', 'declined', 'skipped']) {
      const label = reason === 'skipped' ? '跳过' : SMART_LEARNING_PARTICIPATION[reason];
      const option = button(label, () => choose(reason));
      option.dataset.mark = reason;
      choices.append(option);
    }
    choices.append(node('p', 'slf-explain', '不确定时可以保留答案。其他标记会略过本项，提交前可以恢复。'));
    block.append(bar);
    let retained = null;
    const paint = () => {
      const reason = mark();
      bar.hidden = fields.length === 1 && !reason;
      // Uncertainty is compatible with choosing an answer, or editing it.
      // Keep that control available even while the learner clears a draft.
      const hidden = !!reason && reason !== 'uncertain';
      block.dataset.omitted = String(hidden);
      if (hidden && field.passage && activity.material === field.passage && !retained) {
        retained = node('div', 'slf-reference', field.passage);
        block.insertBefore(retained, bar);
      } else if (!hidden && retained) {
        retained.remove();
        retained = null;
      }
      const label = SMART_LEARNING_PARTICIPATION[reason];
      const message = !reason ? '' : label + (hidden ? ' · 不计分' : ' · 可以保留答案');
      if (status.textContent !== message) status.textContent = message;
      toggle.textContent = !reason ? '跳过' : hidden ? '恢复作答' : '取消标记';
      toggle.setAttribute('aria-label', toggle.textContent + ' · 第 ' + (index + 1) + ' 项');
      more.textContent = reason ? '更改标记' : '说明情况';
      for (const option of choices.querySelectorAll('button')) {
        option.hidden = !reason && option.dataset.mark === 'skipped';
        option.setAttribute('aria-pressed', String(reason === option.dataset.mark));
      }
    };
    painters.push(paint);
  });
  view.refreshMarks = () => painters.forEach(paint => paint());
  view.refreshMarks();
}

function smartLearningTypedField(field) {
  return ['text', 'long', 'dictation'].includes(field.kind) ||
    ['table', 'gaps'].includes(field.kind) && field.choices?.includes(null);
}

// Count only required entries. A choice, a click on the passage and an
// optional justification do not imply that the learner needs a keyboard.
function smartLearningRequiredEntries(activity) {
  if (!activity || activity.speech || activity.options?.length) return 0;
  if (activity.widget) return null;
  if (!activity.fields?.length) return 1;
  let count = 0;
  for (const field of activity.fields) {
    if (field.optional || !smartLearningTypedField(field)) continue;
    count += ['table', 'gaps'].includes(field.kind) ? field.choices.filter(choice => choice === null).length : 1;
  }
  return count;
}

function smartLearningRenderParticipation(activity, card) {
  if (activity?.status !== 'active' || !smartLearningPartialAllowed(activity) || !card?.querySelector) return;
  const root = card.querySelector('.sl-fields[data-editable]');
  const view = root && smartLearningFieldViews.get(root);
  const combined = view?.fields.length > 1;
  const writing = !activity.setId && (!activity.fields?.length || view?.fields.some(smartLearningTypedField));
  if (!combined && !writing) return;
  const scope = smartLearningRequestScope();
  const node = smartLearningFieldNode, button = smartLearningParticipationButton;
  const bar = node('div', 'slf-options');
  const status = node('span', 'slf-options-label');
  status.setAttribute('role', 'status');
  function current() {
    if (!bar.isConnected || !smartLearningScopeCurrent(scope)) return null;
    smartLearningFlushDraft();
    const active = view ? smartLearningActiveFieldState(view) : smartLearningGetActiveActivity();
    return active?.id === activity.id && active.status === 'active' ? active : null;
  }
  if (combined) {
    const submit = button('只交已答项', () => {
      const active = current();
      if (!active) return;
      const { answered, omitted } = smartLearningParticipation(active);
      if (!answered.length) return;
      const marks = {};
      for (const field of omitted) {
        const value = smartLearningFieldValue(field, active.responses[field.id]);
        if (smartLearningFieldOmission(active, field, value)) continue;
        // Omit only untouched fields. A half-completed match or an overlong
        // gap needs a deliberate choice before we can discard it for grading.
        if (smartLearningFieldAnswer(field, value)) {
          smartLearningFocusMissingField(active);
          toastMsg('这项还有未完成的内容，请补全或单独跳过。');
          return;
        }
        marks[field.id] = 'skipped';
      }
      if (smartLearningMarkFields(active, marks, view)) void smartLearningSubmitActivity();
    });
    submit.classList.add('slf-submit-answered');
    bar.append(status, submit);
    view.refreshParticipation = () => {
      let answered = 0, skipped = 0, missing = 0, unfinished = false;
      view.fields.forEach((field, i) => {
        const value = smartLearningFieldValue(field, view.readers[i]());
        if (view.omitted(field, value)) skipped++;
        else if (smartLearningFieldMissing(field, value)) {
          missing++;
          unfinished ||= !!smartLearningFieldAnswer(field, value);
        } else if (smartLearningFieldAnswer(field, value)) answered++;
      });
      submit.hidden = !answered || !missing || unfinished;
      const message = (answered ? '已答 ' + answered + ' 项' : '共 ' + view.fields.length + ' 项') +
        (skipped ? ' · 跳过 ' + skipped + ' 项' : '') +
        (missing ? '' : answered ? ' · 可以提交' : ' · 暂无可评作答');
      if (status.textContent !== message) status.textContent = message;
    };
    root.addEventListener('input', view.refreshParticipation);
    view.refreshParticipation();
  }
  if (writing) {
    const alternative = button('不便打字，换个方式', () => {
      const active = current();
      if (active) void smartLearningRequestAlternative(active, 'inconvenient');
    });
    alternative.classList.add('slf-replace');
    bar.append(alternative);
  }
  card.append(bar);
}

// Parse only a direct message to the tutor, never the text entered into an
// answer box, pasted material, a quote, or generated practice instructions.
// Ambiguous preferences go to the tutor without submitting work.
function smartLearningInputIntent(text) {
  if (typeof text !== 'string' || text.length > 400) return null;
  const message = text.normalize('NFKC').replace(/[“「『"].*?[”」』"]/gs, ' ').trim();
  if (!message || /翻译|译成|译为|怎么说|什么意思|怎么表达|这句话|举例|示例|(?:他|她|同学|老师)[说问]|假如|如果|不是不|并非不|how (?:do|can|would) (?:i|you) say|translate|for example/i.test(message)) return null;
  const voice = /(?:换成|改用|改成|我想|我能|可以|让我|直接|不如)(?:用)?(?:语音|口述|口头|说出来|录音)|^用(?:语音|口述|录音)|\b(?:can i|let me|i want to) (?:speak|answer (?:by voice|orally))\b/i.test(message);
  const textOnly = /(?:改[成用]|换成|我想|我只能|只能|这次|只)(?:用)?(?:文字|打字|文本)|\b(?:text only|let me type)\b/i.test(message);
  const refusal = /(?:不想|不愿意?|懒得|不喜欢|拒绝|别让我|不要让我|先不|不必)(?:再|继续|多|额外|用)?(?:打.{0,5}字|码字|键入|输入|写.{0,4}(?:字|解释|理由|分析|说明)|写了|写作|写作文|解释|说明|分析其他)|(?:解释|说明|理由|附加题|补充题|打字)(?:就)?(?:算了|免了|不写了|不想写)|\b(?:i (?:don['’]?t want to|do not want to|won['’]?t|prefer not to)|too lazy to|please don['’]?t make me) (?:type|write|explain)\b/i;
  const decline = refusal.test(message);
  const unable = /(?:不方便|没法|不能|无法|不便|不太方便|没时间)(?:再|用手)?(?:打字|输入|点按|操作|写字)|(?:打字|输入|操作)(?:现在|有点|很|太|不太)?(?:不方便|不便|麻烦|困难|费劲)|\b(?:can['’]?t|cannot|unable to) (?:type|write)\b/i.test(message);
  const reduce = /(?:少(?:打.{0,3}字|写一点|输入)|减少.{0,6}(?:输入|打字|文字)|[改换](?:成|为|用)(?:单选|点选|选择题|划线|划选|拖动|点击)|只(?:做|用)(?:选择|点选|划线|划选)|\bless typing\b)/i.test(message);
  // Refusing an explanation and asking a question can be the same turn.
  // Keep the learner's completed fields editable and route the whole turn to
  // the tutor. A grading request does not receive the learner's message.
  const question = /[?]|为什么|为啥|怎么|为何|什么|能否|能不能|可不可以|我想问|我想知道|请问|问一下|想请教|(?:吗|么|呢)[。!\s]*$|\b(?:why|what|how|which|could you|can you)\b/i.test(message);
  const help = /(?:帮我|给我|请你?|能再|可以再|你来|你直接)(?:再|先|一下)?(?:讲|说|分析|看|检查|解释|提示|举例|告诉|教)|\bplease (?:explain|show|tell|help)\b/i.test(message);
  const wait = question || help ||
    /(?:不要|别|暂不|先不|不想|不用|不急|不能|不许|禁止|等会[儿再]?)(?:急着|着急|现在|立刻|马上|自动|帮我|直接|先|就|给我|替我){0,3}(?:交|提交|批改|评分|评价|判分|对答案)/.test(message) ||
    /先等|稍等|等等|等我|等一下|再交|再提交|还(?:没|未|要|想)|继续[答写]|[先再](?:检查|想想|看看|改改)|晚点|回来再|\b(?:(?:don['’]?t|do not) (?:submit|send|grade|hand in)|not yet|wait|hold on|not (?:done|finished|ready))\b/i.test(message);
  const submit = !wait && /(?:只|就|先)(?:交|提交|看|评[价阅]?)(?:我)?(?:已[做答写]|做[好完]|[答写][完好过]|选择[和及]划线)|直接(?:交卷|提交)|\bsubmit (?:what i|only the answered)/i.test(message);
  const skipPattern = /(?:跳过|略过|不用答|先不答|不做)(?:这(?:一)?(?:题|项|问)|附加|额外|补充|选填|解释|其他选项)|(?:附加|额外|补充|选填|解释).{0,5}(?:先不答|跳过|略过|算了|不做)|\bskip (?:this|the (?:extra|optional|explanation))\b/i;
  const skip = skipPattern.test(message);
  const unknown = /^(?:我)?(?:这道题|这个|这题|这一问|这道|这项)?(?:我)?(?:真的|还|完全|暂时)?(?:不知道(?:怎么[选答做])?|不会(?:[做答]|写[了吗]?)?)[了呀啊吧。.!！\s]*$/i.test(message);
  const uncertain = /^(?:这道题|这题|这一问|这项)?(?:我)?(?:有点|还|也)?(?:不太确定|不确定|拿不准|没有把握|没把握|确定不了)[呀啊吧。.!！\s]*$/i.test(message);
  if (!(voice || textOnly || decline || unable || reduce || submit || skip || unknown || uncertain)) return null;
  const mode = voice ? 'voice' : textOnly ? 'text' : decline || unable || reduce ? 'low_input' : 'skip';
  const reason = unable ? 'inconvenient' : decline ? 'declined' : unknown ? 'unknown' : uncertain ? 'uncertain' : 'skipped';
  const note = voice ? '本次希望用语音作答。' : textOnly ? '本次希望用文字作答。' :
    mode === 'low_input' ? '本次尽量减少打字，可用点选、划选等方式。' :
    unknown ? '自报这部分暂时不会。' : uncertain ? '自报对这部分不确定。' : '本次只评价已答内容。';
  const extra = /附加|额外|补充|解释|选填|理由|说明|其他选项|\b(?:extra|optional|explain|explanation)\b/i.test(message);
  const general = /以后|今后|平时|一般|长期|下次|往后|将来|一向|总是|有时|偶尔|usually|in future|next time/i.test(message);
  const change = submit || !general && (decline || unable || skip && !question || unknown || uncertain);
  // An unrecognized second clause could be another instruction. Only infer
  // permission to finish if all clauses are refusals or explicit skips.
  const refusalOnly = message.split(/[,。.!?;\n]+/).every(part => !part.trim() || refusal.test(part) || skipPattern.test(part));
  return { mode, reason, note, extra, submit, change, wait: wait || reduce || voice || textOnly || !refusalOnly };
}

function smartLearningHandleInputRequest(text) {
  const intent = smartLearningInputIntent(text);
  if (!intent) return null;
  const { mode, reason, note } = intent;
  const result = { mode, reason, note, submit: false };
  const current = smartLearningGetActiveActivity();
  if (!intent.change || !current?.fields?.length || current.status !== 'active' || !smartLearningPartialAllowed(current)) return result;
  // A general preference for less typing must not implicitly mark or submit
  // original exam questions. Each omission needs a deliberate action.
  if (current.source === 'bank_set' && !intent.submit) return result;
  const draft = smartLearningReadFields(current);
  const { answered, omitted } = smartLearningParticipation({ ...current, responses: draft.responses });
  const marks = {};
  const supplemental = field => field.optional || smartLearningTypedField(field) &&
    /解释|说明|分析|理由|为什么|为何|干扰项|\b(?:why|explain|justify|rationale)\b/i.test(field.label);
  for (const field of omitted) {
    const value = draft.responses[field.id];
    if (smartLearningParticipationMark(current, field) || smartLearningFieldAnswer(field, value)) continue;
    const input = smartLearningTypedField(field);
    const requested = intent.extra ? supplemental(field) :
      (reason === 'declined' || reason === 'inconvenient') ? input :
        (reason === 'skipped' ? omitted.length === 1 : current.fields.length === 1);
    if (intent.submit || requested) marks[field.id] = reason;
  }
  if (reason === 'uncertain' && !omitted.length && answered.length === 1)
    marks[answered[0].id] = 'uncertain';
  if (!Object.keys(marks).length && !intent.submit) return result;
  const updated = smartLearningMarkFields(current, marks);
  if (!updated) return result;
  const submitted = smartLearningReadFields(updated);
  // In a mixed task, an explicit refusal of a follow-up explanation can
  // close the completed work. A preference alone never turns in a paper.
  const canClose = !intent.wait && !current.setId && !['writing', 'translation'].includes(current.type) &&
    omitted.every(supplemental) && (reason === 'declined' || reason === 'skipped' && intent.extra);
  result.submit = !!submitted.answer && !submitted.missing && (intent.submit || canClose);
  return result;
}
