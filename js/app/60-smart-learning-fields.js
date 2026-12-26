/* ============================================================
   App module: Smart Learning composed tasks
   Model data supplies text and choices only. Array indices start at zero.
   Inline slots are numbered from 1 to match their labels in the passage.
   ============================================================ */
'use strict';

const smartLearningFieldViews = new WeakMap();
let smartLearningFieldGroup = 0;

function smartLearningNormalizeFields(rawFields, limit = 10) {
  if (!Array.isArray(rawFields)) return [];
  const fields = [], ids = new Set();
  const max = Math.min(24, Math.max(0, Number.isInteger(limit) ? limit : 10));
  const clean = (value, size) => typeof value === 'string'
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, size).trimEnd() : '';
  // Dropping/reindexing individual malformed choices could silently change the answer.
  function list(raw, min, repeated = false) {
    if (!Array.isArray(raw) || raw.length < min || raw.length > 16) return null;
    const values = Array.from(raw, value => clean(value, 500));
    return values.every(Boolean) && (repeated || values.length === new Set(values).size) ? values : null;
  }
  for (const raw of rawFields.slice(0, 64)) {
    if (fields.length >= max) break;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const kind = raw.kind, label = clean(raw.label, 1000);
    if (!label || typeof kind !== 'string') continue;
    let id = clean(raw.id, 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || Object.hasOwn(Object.prototype, id) || id === 'prototype' || ids.has(id)) {
      let n = fields.length + 1;
      do { id = 'f' + n++; } while (ids.has(id));
    }
    let field = { id, kind, label };
    const skill = clean(raw.skill, 80), difficulty = clean(raw.difficulty, 40);
    if (skill) field.skill = skill;
    if (difficulty) field.difficulty = difficulty;
    if (raw.optional === true) field.optional = true;
    if (kind === 'text' || kind === 'long') {
      const placeholder = clean(raw.placeholder, 180);
      if (placeholder) field.placeholder = placeholder;
    } else if (['single', 'multi', 'order', 'match', 'scale'].includes(kind)) {
      if (kind === 'order' || kind === 'match') {
        field.items = kind === 'order' ? list(raw.items ?? raw.options, 2, true) : list(raw.items, 1);
        if (!field.items) continue;
      }
      if (kind !== 'order') {
        field.options = kind === 'scale' && raw.options == null ? ['1', '2', '3', '4', '5'] : list(raw.options, 2);
        if (!field.options) continue;
      }
    } else {
      field = typeof smartLearningExamField === 'function' && smartLearningExamField(raw, field, clean, list);
      if (!field) continue;
    }
    ids.add(id);
    fields.push(field);
  }
  return fields;
}

function smartLearningFieldValue(field, raw) {
  const valid = n => Number.isInteger(n) && n >= 0 && n < (field.options || field.items).length;
  const array = Array.isArray(raw) ? raw : [];
  switch (field.kind) {
    case 'text':
    case 'long':
      return typeof raw === 'string' ? raw.slice(0, field.kind === 'text' ? 500 : 5000) : '';
    case 'single':
    case 'scale':
      return valid(raw) ? raw : null;
    case 'multi':
      return field.options.map((_, i) => i).filter(i => array.includes(i));
    case 'match':
      return field.items.map((_, i) => valid(array[i]) ? array[i] : null);
    case 'order':
      return array.length === field.items.length && new Set(array).size === array.length &&
        Array.from(array).every(valid) ? array.slice() : [];
    default: return smartLearningExamValue(field, raw);
  }
}

function smartLearningFieldAnswer(field, value) {
  switch (field.kind) {
    case 'text':
    case 'long': return value.trim();
    case 'single':
    case 'scale': return value == null ? '' : field.options[value];
    case 'multi': return value.map(i => field.options[i]).join('、');
    case 'match': return value.some(i => i != null)
      ? value.map((i, j) => field.items[j] + ' → ' + (i == null ? '未选择' : field.options[i])).join('\n') : '';
    case 'order': return value.map((i, j) => (j + 1) + '. ' + field.items[i]).join('\n');
    default: return smartLearningExamAnswer(field, value);
  }
}

// Only the current, live rendering can provide answers. A detached card, another
// account/goal, or a read-only view always falls back to the supplied snapshot.
function smartLearningFieldViewCurrent(view, activity) {
  if (!view || !view.root.isConnected || activity?.status !== 'active' || view.id !== activity.id ||
      view.goal !== (activity.goalKey || '') || view.document !== document) return false;
  if (view.scope && !smartLearningScopeCurrent(view.scope)) return false;
  const host = document.getElementById('smartLearningActivityHost');
  return (host || document).querySelector?.('.sl-fields[data-editable]') === view.root;
}

function smartLearningLiveFieldView(activity, fields) {
  const host = typeof document !== 'undefined' && (document.getElementById('smartLearningActivityHost') || document);
  const root = host && host.querySelector?.('.sl-fields[data-editable]');
  const view = root && smartLearningFieldViews.get(root);
  return smartLearningFieldViewCurrent(view, activity) && view.schema === JSON.stringify(fields) ? view : null;
}

function smartLearningFieldMissing(field, value) {
  if (field.kind === 'gaps' || field.kind === 'table') return smartLearningInvalidGap(field, value) !== -1;
  if (field.kind === 'build') return (!field.optional || value.length > 0) && value.length < field.minimum;
  if (field.optional) return false;
  if (field.kind === 'match') return value.includes(null);
  if (Array.isArray(value)) return !value.length;
  return typeof value === 'string' ? !value.trim() : value == null;
}

function smartLearningReadFields(activity) {
  const fields = smartLearningNormalizeFields(activity?.fields, 24);
  const responses = {}, lines = [];
  let missing = '';
  const view = smartLearningLiveFieldView(activity, fields);
  fields.forEach((field, index) => {
    const raw = view ? view.readers[index]() : activity.responses?.[field.id];
    const value = responses[field.id] = smartLearningFieldValue(field, raw);
    // A skipped draft is retained for undo. Never submit its contents as the
    // student's answer, or block submission on validation inside that draft.
    if (typeof smartLearningFieldOmission === 'function' && smartLearningFieldOmission(activity, field, value)) return;
    const answer = smartLearningFieldAnswer(field, value);
    if (!missing && smartLearningFieldMissing(field, value)) {
      missing = field.label;
      if (field.kind === 'gaps' || field.kind === 'table') {
        const slot = smartLearningInvalidGap(field, value);
        missing = '第 ' + (slot + 1) + ' 空' + (value[slot].trim() ? '最多 ' + field.maxWords + ' 个词' : '未填写') + ' · ' + field.label;
      }
    }
    if (answer) lines.push((activity.source === 'bank_set' ? '' : (index + 1) + '. ') + field.label + '\n' + answer);
  });
  return { responses, answer: lines.join('\n\n'), missing };
}

function smartLearningFocusMissingField(activity) {
  const fields = smartLearningNormalizeFields(activity?.fields, 24);
  const view = smartLearningLiveFieldView(activity, fields);
  if (!view) return false;
  for (const [index, field] of fields.entries()) {
    const value = smartLearningFieldValue(field, view.readers[index]());
    if (typeof smartLearningFieldOmission === 'function' && smartLearningFieldOmission(activity, field, value)) continue;
    if (!smartLearningFieldMissing(field, value)) continue;
    view.reveal?.(index);
    const block = view.root.children[index];
    const gap = field.kind === 'gaps' || field.kind === 'table';
    const target = gap ? block.querySelectorAll('.slx-entry')[smartLearningInvalidGap(field, value)]
      : field.kind === 'match' ? block.querySelectorAll('select')[value.indexOf(null)]
      : block.querySelector('input, textarea, .slf-grip, .slx-passage, .slx-slot, .slx-bank button:not(:disabled)');
    target?.focus({ preventScroll: true });
    (gap || field.kind === 'match' ? target : block)?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    return true;
  }
  return false;
}

function smartLearningFieldNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function smartLearningFieldFeedback(items, fields) {
  if (!Array.isArray(items) || !Array.isArray(fields)) return [];
  const entries = [];
  for (const field of fields) {
    const row = items.find(item => item?.id === field.id && typeof item.comment === 'string' && item.comment.trim());
    if (!row) continue;
    const verdict = ['secure', 'partial', 'needs_work', 'uncertain'].includes(row.verdict) ? row.verdict : 'formative';
    entries.push({ id: field.id, verdict, comment: row.comment.trim().slice(0, 480) });
  }
  return entries;
}

function smartLearningRenderFields(activity, card) {
  const fields = smartLearningNormalizeFields(activity?.fields, 24);
  for (const old of card.querySelectorAll('.sl-fields, .slf-pager, .slf-nav')) old.remove();
  const material = card.querySelector('.sl-activity-material');
  if (material) material.hidden = false;
  if (!activity?.id || !fields.length || !['active', 'submitted', 'feedback'].includes(activity.status)) return false;
  const node = smartLearningFieldNode;
  const root = node('div', 'sl-fields');
  const editable = activity.status === 'active', group = ++smartLearningFieldGroup;
  const view = {
    root, document, id: activity.id, goal: activity.goalKey || '', schema: JSON.stringify(fields), readers: [],
    scope: typeof smartLearningRequestScope === 'function' ? smartLearningRequestScope() : null
  };
  if (editable) {
    root.dataset.editable = 'true';
    smartLearningFieldViews.set(root, view);
  }
  root.dataset.activityId = activity.id;
  let timer;
  function save(event) {
    view.refreshProgress?.();
    view.refreshParticipation?.();
    clearTimeout(timer);
    const current = typeof smartLearningGetActiveActivity === 'function' ? smartLearningGetActiveActivity() : activity;
    if (editable && smartLearningFieldViewCurrent(view, current) &&
        view.schema === JSON.stringify(smartLearningNormalizeFields(current.fields, 24))) {
      smartLearningFlushDraft();
      if (typeof smartLearningObserveFieldChanges === 'function') smartLearningObserveFieldChanges(view, event);
    }
  }
  if (editable) {
    // A choice normally emits both input and change. Commit it exactly once.
    root.addEventListener('input', event => {
      if (!event.target.matches('.slf-write')) return;
      clearTimeout(timer);
      timer = setTimeout(save, 350);
    });
    root.addEventListener('change', save);
  }
  fields.forEach((field, index) => {
    const { kind, label, id } = field;
    const value = smartLearningFieldValue(field, activity.responses?.[id]);
    const block = node('fieldset', 'slf-item');
    block.dataset.fieldId = id;
    block.dataset.kind = kind;
    const name = 'slf-' + group + '-' + index;
    const legend = node('legend', 'slf-label', label);
    if (activity.source === 'bank_set') smartLearningPaperText(legend, label);
    legend.id = name;
    const note = [kind === 'multi' ? '可多选' : '', field.optional ? '选填' : ''].filter(Boolean).join(' · ');
    if (note) legend.append(node('span', 'slf-note', note));
    block.append(legend);
    root.append(block);
    if (!editable && typeof smartLearningOmissionReview === 'function' &&
        smartLearningOmissionReview(activity, field, value, block)) return;
    if (activity.status === 'feedback') {
      if (activity.source === 'bank_set' && smartLearningOriginalReview(activity, field, block)) return;
      if (typeof smartLearningExamReview !== 'function' || !smartLearningExamReview(activity, field, value, block, name)) {
        block.append(node('div', 'slf-review', smartLearningFieldAnswer(field, value) || '未作答'));
      }
      const note = activity.feedback?.fieldFeedback?.find?.(row => row?.id === field.id);
      if (note?.comment) {
        const text = node('div', 'slf-comment', note.comment);
        text.dataset.verdict = note.verdict;
        block.append(text);
      }
      return;
    }
    if (kind === 'text' || kind === 'long' || kind === 'dictation') {
      const input = node(kind === 'text' ? 'input' : 'textarea', 'slf-write');
      if (kind !== 'text') input.rows = 4;
      else input.type = 'text';
      input.setAttribute('aria-labelledby', name);
      input.maxLength = kind === 'dictation' ? 3200 : kind === 'long' ? 5000 : 500;
      input.placeholder = field.placeholder || (kind === 'dictation' ? '听完后写下你听到的英文…' : kind === 'long' ? '写下你的思路…' : '在这里作答');
      if (kind === 'dictation') smartLearningDisableWritingAids(input);
      input.value = value;
      input.disabled = !editable;
      block.append(input);
      view.readers.push(() => input.value);
    } else if (kind === 'order') {
      view.readers.push(smartLearningFieldOrder(field, value, block, editable, save));
    } else if (kind === 'match') {
      const pairs = node('div', 'slf-pairs');
      // A native mobile picker may clip long sentences. Give every choice a
      // stable letter and display the complete phrasing once, above the rows.
      const longOptions = field.options.some(option => option.replace(/[^\x00-\x7F]/g, 'xx').length > 18);
      const choices = longOptions ? field.options.map((text, i) => String.fromCharCode(65 + i) + ' · ' + text) : field.options;
      if (longOptions) {
        const options = node('ul', 'slf-pair-key');
        options.id = name + '-key';
        for (const text of choices) options.append(node('li', '', text));
        block.append(options);
      }
      const selects = field.items.map((text, row) => {
        const pair = node('label', 'slf-pair');
        const select = node('select', 'slf-select');
        if (longOptions) select.setAttribute('aria-describedby', name + '-key');
        ['请选择', ...choices].forEach((option, i) => {
          const choice = node('option', '', option);
          choice.value = i ? String(i - 1) : '';
          choice.selected = value[row] === (i ? i - 1 : null);
          select.append(choice);
        });
        select.disabled = !editable;
        pair.append(node('span', '', text), select);
        pairs.append(pair);
        return select;
      });
      block.append(pairs);
      view.readers.push(() => selects.map(select => select.value ? Number(select.value) : null));
    } else if (['single', 'multi', 'scale'].includes(kind)) {
      const choices = node('div', 'slf-choices');
      const multi = kind === 'multi';
      const inputs = field.options.map((text, i) => {
        const choice = node('label', 'slf-choice'), input = node('input');
        input.type = multi ? 'checkbox' : 'radio';
        input.name = name + '-option';
        input.value = String(i);
        input.checked = multi ? value.includes(i) : value === i;
        input.disabled = !editable;
        if (activity.source === 'bank_set') choice.append(input, node('b', 'sl-paper-letter', String.fromCharCode(65 + i) + '.'),
          smartLearningPaperText(node('span', '', ''), text));
        else choice.append(input, node('span', '', text));
        choices.append(choice);
        return input;
      });
      block.append(choices);
      if (editable && !multi && field.optional) {
        const clear = node('button', 'slf-clear', '清除选择');
        clear.type = 'button';
        clear.hidden = value == null;
        choices.addEventListener('change', () => { clear.hidden = false; });
        clear.addEventListener('click', () => {
          inputs.forEach(input => { input.checked = false; });
          clear.hidden = true;
          inputs[0].focus({ preventScroll: true });
          save();
        });
        block.append(clear);
      }
      view.readers.push(() => multi ? inputs.flatMap((input, i) => input.checked ? [i] : [])
        : inputs.findIndex(input => input.checked));
    } else {
      view.readers.push(smartLearningExamRender(view, field, value, block, editable, save, name));
    }
  });
  card.append(root);
  if (editable && typeof smartLearningPrepareParticipation === 'function')
    smartLearningPrepareParticipation(view, fields, activity);
  if (editable && fields.length > 1 && (activity.source === 'vocabulary' || activity.layout === 'steps')) {
    smartLearningPageFields(view, fields, activity.source === 'vocabulary', material, activity.source === 'bank_set' ? activity.questionNumbers : null);
  }
  return true;
}

// The whole draft remains mounted. Paging must never reset a choice or cause
// a radio arrow key, double tap or restored last answer to submit the activity.
function smartLearningPageFields(view, fields, words, material, numbers) {
  const node = smartLearningFieldNode, root = view.root, unit = words ? '词' : '题';
  const pager = node('div', 'slf-pager'), nav = node('div', 'slf-nav sl-activity-actions');
  const progress = node('span', 'slf-progress');
  progress.setAttribute('role', 'status');
  const grid = node('div', 'slf-steps');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', '跳转到指定' + unit);
  pager.append(progress, grid);
  root.before(pager);
  root.after(nav);
  root.classList.add(words ? 'slf-words' : 'slf-paged');
  const blocks = Array.from(root.children);
  // A single passage may be a highlight question on one page and the shared
  // source for a later item. Only suppress a duplicate that is actually shown.
  const shared = material && fields.map(field => field.passage === material.textContent);
  const button = (caption, handler) => {
    const item = node('button', '', caption);
    item.type = 'button';
    item.addEventListener('click', handler);
    return item;
  };
  let current = 0;
  const previous = button('上一' + unit, () => jump(current - 1));
  const all = button('查看全部', () => jump(current, !expanded));
  const next = button('下一' + unit, () => jump(current < fields.length - 1 ? current + 1 : firstMissing()));
  next.className = 'sl-primary';
  nav.append(previous, all, next);
  const buttons = fields.map((_, i) => button(String(numbers?.[i] ?? i + 1), () => jump(i)));
  const slots = numbers && material ? Array.from(material.querySelectorAll('.sl-paper-slot')) : [];
  grid.append(...buttons);
  let expanded = false;
  const response = i => smartLearningFieldValue(fields[i], view.readers[i]());
  const firstMissing = () => fields.findIndex((field, i) => {
    const value = response(i);
    return !view.omitted?.(field, value) && smartLearningFieldMissing(field, value);
  });
  function update() {
    let count = 0, missing = -1, skipped = 0;
    if (material) material.hidden = expanded ? shared.some(Boolean) : shared[current];
    fields.forEach((field, index) => {
      const value = response(index);
      const omitted = view.omitted?.(field, value);
      if (omitted) skipped++;
      const invalid = !omitted && smartLearningFieldMissing(field, value);
      if (invalid && missing < 0) missing = index;
      const done = !omitted && !invalid && (!field.optional || !!smartLearningFieldAnswer(field, value));
      if (done) count++;
      const item = buttons[index];
      item.dataset.done = String(done);
      item.dataset.skipped = String(!!omitted);
      item.setAttribute('aria-current', !expanded && current === index ? 'step' : 'false');
      if (slots[index]) {
        slots[index].dataset.done = String(done);
        slots[index].setAttribute('aria-current', !expanded && current === index ? 'step' : 'false');
      }
      item.setAttribute('aria-label', '第 ' + (numbers?.[index] ?? index + 1) + ' ' + unit + (omitted ? '，已跳过' : done ? '，已答' : field.optional ? '，选填' : '，未答'));
      blocks[index].hidden = !expanded && current !== index;
    });
    const last = current === fields.length - 1;
    progress.textContent = (expanded ? '全部' + (words ? '词义' : '题目') :
      numbers ? '第 ' + numbers[current] + ' 题 · 共 ' + fields.length + ' 题' : '第 ' + (current + 1) + ' / ' + fields.length + ' ' + unit) +
      ' · 已答 ' + count + (expanded ? ' / ' + fields.length : '') + (skipped ? ' · 跳过 ' + skipped : '');
    previous.hidden = expanded;
    previous.disabled = current === 0;
    next.hidden = expanded || (last && (missing < 0 || missing === current));
    next.textContent = last ? '回到未答' + unit : '下一' + unit;
    all.textContent = expanded ? '逐' + unit + '查看' : '查看全部';
    root.dataset.complete = String(missing < 0);
  }
  function jump(index, showAll = false) {
    if (index < 0 || index >= fields.length) return;
    current = index;
    expanded = showAll;
    update();
    const legend = blocks[expanded ? 0 : current].querySelector('legend');
    legend.tabIndex = -1;
    legend.focus({ preventScroll: true });
    pager.scrollIntoView?.({ block: 'nearest' });
  }
  view.reveal = index => jump(index);
  root.addEventListener('input', update);
  view.refreshProgress = update;
  current = Math.max(0, firstMissing());
  update();
}

function smartLearningFieldOrder(field, value, block, editable, save) {
  const node = smartLearningFieldNode;
  const list = node('ol', 'slf-order');
  const initial = value.length ? value : field.items.map((_, i) => i);
  let confirmed = !!value.length, drag = null;
  function button(kind, title) {
    const button = node('button', 'slf-move slf-' + kind);
    button.type = 'button';
    button.setAttribute('aria-label', title);
    button.title = title;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', kind === 'grip' ? 'M7 5h.1M13 5h.1M7 10h.1M13 10h.1M7 15h.1M13 15h.1'
      : kind === 'up' ? 'M5 12l5-5 5 5' : 'M5 8l5 5 5-5');
    svg.append(path); button.append(svg);
    return button;
  }
  const rows = () => Array.from(list.children);
  const confirm = node('button', 'slf-confirm', '保持当前顺序');
  confirm.type = 'button';
  const status = node('span', 'slf-note');
  status.setAttribute('role', 'status');
  function refresh(message) {
    if (!editable) return;
    const all = rows();
    all.forEach((row, i) => {
      row.querySelector('.slf-up').disabled = i === 0;
      row.querySelector('.slf-down').disabled = i === all.length - 1;
    });
    confirm.hidden = confirmed;
    status.textContent = message || (confirmed ? '已记录顺序，可继续调整' : '拖动左侧手柄，或用上下按钮调整。');
  }
  function move(row, target) {
    const all = rows(), from = all.indexOf(row);
    if (from < 0 || target === from || !all[target]) return;
    list.insertBefore(row, from < target ? all[target].nextSibling : all[target]);
    confirmed = true;
    refresh('已移至第 ' + (target + 1) + ' 位，共 ' + all.length + ' 项');
    row.querySelector('.slf-grip').focus({ preventScroll: true });
    save();
  }
  for (const index of initial) {
    const text = field.items[index], row = node('li', 'slf-row');
    row.dataset.index = String(index);
    if (editable) {
      const grip = button('grip', '调整“' + text + '”的位置，使用上下方向键或拖动');
      grip.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End');
      const up = button('up', '上移“' + text + '”'), down = button('down', '下移“' + text + '”');
      up.addEventListener('click', () => move(row, rows().indexOf(row) - 1));
      down.addEventListener('click', () => move(row, rows().indexOf(row) + 1));
      row.addEventListener('keydown', event => {
        const current = rows().indexOf(row);
        const offsets = { ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: initial.length - 1 };
        if (!Object.hasOwn(offsets, event.key) || drag) return;
        event.preventDefault();
        move(row, offsets[event.key]);
      });
      grip.addEventListener('pointerdown', event => {
        if (drag || event.button !== 0 || event.isPrimary === false || !list.setPointerCapture) return;
        list.setPointerCapture(event.pointerId);
        drag = { row, pointer: event.pointerId, target: rows().indexOf(row) };
        row.classList.add('is-dragging');
      });
      row.append(grip, node('span', 'slf-content', text), up, down);
    } else row.append(node('span', 'slf-content', text));
    list.append(row);
  }
  block.append(list);
  if (editable) {
    // Capture on the stable list, and only mutate its order on drop. Cancelled
    // gestures and drafts saved mid-drag retain the last committed permutation.
    list.addEventListener('pointermove', event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const all = rows(), from = all.indexOf(drag.row);
      drag.target = from;
      all.forEach((row, i) => {
        row.classList.remove('is-before', 'is-after');
        const rect = row.getBoundingClientRect(), center = rect.top + rect.height / 2;
        if (i < from && event.clientY < center) drag.target = Math.min(drag.target, i);
        if (i > from && event.clientY > center) drag.target = Math.max(drag.target, i);
      });
      if (drag.target !== from) all[drag.target].classList.add(drag.target < from ? 'is-before' : 'is-after');
    });
    function endDrag(event) {
      if (!drag || drag.pointer !== event.pointerId) return;
      const { row, target } = drag;
      drag = null;
      rows().forEach(item => item.classList.remove('is-dragging', 'is-before', 'is-after'));
      if (event.type === 'pointerup') move(row, target);
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(type, endDrag);
    confirm.addEventListener('click', () => { confirmed = true; refresh(); save(); });
    const foot = node('div', 'slf-order-foot');
    foot.append(status, confirm); block.append(foot);
    refresh();
  }
  return () => confirmed ? rows().map(row => Number(row.dataset.index)) : [];
}
