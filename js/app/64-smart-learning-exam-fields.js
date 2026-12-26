/* ============================================================
   App module: Smart Learning passage and listening interactions
   Reusable controls. The tutor supplies plain text, never markup or handlers.
   ============================================================ */
'use strict';

function smartLearningPassageTokens(passage) {
  if (typeof passage !== 'string') return [];
  // Offsets refer to the actual (unmodified) string, including newlines.
  // A repeated word stays independently addressable. Keep punctuation between
  // endpoints, not trailing punctuation beyond the selection.
  const pattern = /[\u3400-\u9fff\u3040-\u30ff]|(?:(?![\u3400-\u9fff\u3040-\u30ff])[\p{L}\p{M}\p{N}])+(?:['’\u2010\u2011-](?:(?![\u3400-\u9fff\u3040-\u30ff])[\p{L}\p{M}\p{N}])+)*|\d+/gu;
  return Array.from(passage.matchAll(pattern), m => ({ start: m.index, end: m.index + m[0].length, text: m[0] }));
}

function smartLearningExamField(raw, field, clean, list) {
  const kind = field.kind;
  const bounded = (value, limit) => typeof value === 'string' && value.trim().length <= limit ? clean(value, limit) : null;
  if (kind === 'dictation') return field;
  if (kind === 'build') {
    const items = list(raw.items, 2, true);
    if (!items || items.some(word => word.length > 150)) return null;
    const minimum = raw.minimum ?? 1;
    if (!Number.isInteger(minimum) || minimum < 1 || minimum > items.length) return null;
    return { ...field, items, minimum };
  }
  if (!['table', 'highlight', 'markWords', 'gaps', 'insert'].includes(kind)) return null;
  let passage;
  if (kind === 'table') {
    // Flatten only for validating the slot sequence. Keep the actual grid and
    // inspect each cell boundary so two broken delimiters cannot form a slot.
    const headings = raw.columns ?? raw.headers;
    if (!Array.isArray(headings) || headings.length < 2 || headings.length > 6 ||
        !Array.isArray(raw.rows) || !raw.rows.length || raw.rows.length > 12) return null;
    const columns = Array.from(headings, label => bounded(label, 80));
    if (columns.some(label => !label || /\[\[|\]\]/.test(label))) return null;
    const rows = [];
    for (const row of raw.rows) {
      if (!Array.isArray(row) || row.length !== columns.length) return null;
      const cells = Array.from(row, cell => bounded(cell, 400));
      if (cells.includes(null)) return null;
      rows.push(cells);
    }
    passage = rows.flat().join('\n');
    if (passage.length + columns.join('\n').length > 5200) return null;
    field = { ...field, columns, rows };
  } else {
    passage = bounded(raw.passage, 5200);
    if (!passage) return null;
    field = { ...field, passage };
  }
  if (kind === 'highlight' || kind === 'markWords') {
    const tokens = smartLearningPassageTokens(passage);
    if (!tokens.length || tokens.length > 1200) return null;
    if (kind === 'markWords' && raw.compareAudio === true) field.compareAudio = true;
    return field;
  }
  const slots = passage.match(/\[\[\d+\]\]/g) || [];
  if (!slots.length || slots.length > 16 || slots.some((v, i) => v !== '[[' + (i + 1) + ']]') ||
      /\[\[\[|\]\]\]/.test(passage) || /\[\[|\]\]/.test(passage.replace(/\[\[\d+\]\]/g, ''))) return null;
  if (kind === 'insert') {
    const sentence = bounded(raw.sentence, 600);
    return sentence && slots.length >= 2 ? { ...field, sentence } : null;
  }
  const choices = [];
  if (raw.choices != null && (!Array.isArray(raw.choices) || raw.choices.length !== slots.length)) return null;
  for (let i = 0; i < slots.length; i++) {
    const options = raw.choices ? raw.choices[i] : raw.options;
    if (options == null) { choices.push(null); continue; }
    const values = list(options, 2);
    if (!values || options.some(option => option.trim().length > 500)) return null;
    choices.push(values);
  }
  const maxWords = raw.maxWords ?? 0;
  if (!Number.isInteger(maxWords) || maxWords < 0 || maxWords > 60) return null;
  return { ...field, choices, maxWords };
}

function smartLearningExamValue(field, raw) {
  if (field.kind === 'dictation') return typeof raw === 'string' ? raw.slice(0, 3200) : '';
  if (field.kind === 'gaps' || field.kind === 'table') return field.choices.map((options, i) => {
    const value = Array.isArray(raw) && typeof raw[i] === 'string' ? raw[i] : '';
    return options ? options.includes(value) ? value : '' : value.slice(0, 400);
  });
  if (field.kind === 'insert') return Number.isInteger(raw) && raw > 0 && raw <= field.passage.match(/\[\[\d+\]\]/g).length ? raw : null;
  const list = Array.isArray(raw) ? raw : [];
  const size = field.kind === 'build' ? field.items.length : smartLearningPassageTokens(field.passage).length;
  const valid = n => Number.isInteger(n) && n >= 0 && n < size;
  if (field.kind === 'highlight') {
    return list.length === 2 && valid(list[0]) && valid(list[1]) && list[0] <= list[1] ? [...list] : [];
  }
  const picked = Array.from(new Set(list.filter(valid)));
  return field.kind === 'build' ? picked : picked.sort((a, b) => a - b);
}

function smartLearningHighlightText(field, value) {
  if (!value.length) return '';
  const tokens = smartLearningPassageTokens(field.passage);
  return field.passage.slice(tokens[value[0]].start, tokens[value[1]].end);
}

function smartLearningExamAnswer(field, value) {
  switch (field.kind) {
    case 'highlight': return smartLearningHighlightText(field, value);
    case 'markWords': {
      const tokens = smartLearningPassageTokens(field.passage);
      return value.map(i => tokens[i].text + '（第 ' + (i + 1) + ' 词）').join('、');
    }
    case 'table':
    case 'gaps': return value.some(item => item.trim()) ? value.map((item, i) => (i + 1) + '. ' + (item.trim() || '未填写')).join('\n') : '';
    case 'insert': return value ? '位置 ' + value + ' · ' + field.sentence : '';
    case 'dictation': return value.trim();
    case 'build': return value.map(index => field.items[index]).join(' ');
  }
  return '';
}

function smartLearningWordCount(text) {
  return (text.match(/[\p{L}\p{N}\p{M}]+(?:['’\u2010\u2011-][\p{L}\p{N}\p{M}]+)*/gu) || []).length;
}

function smartLearningInvalidGap(field, value) {
  return value.findIndex((item, i) => !item.trim() ? !field.optional
    : !field.choices[i] && field.maxWords > 0 && smartLearningWordCount(item) > field.maxWords);
}

function smartLearningDisableWritingAids(input) {
  for (const attribute of ['autocomplete', 'autocorrect', 'autocapitalize']) input.setAttribute(attribute, 'off');
  input.setAttribute('spellcheck', 'false');
}

function smartLearningExamRender(view, field, value, block, editable, save, name) {
  if (field.kind === 'highlight' || field.kind === 'markWords') return smartLearningRenderPassage(field, value, block, editable, save, name);
  if (['insert', 'gaps', 'table'].includes(field.kind)) return smartLearningRenderInline(field, value, block, editable, save, name);
  if (field.kind === 'build') return smartLearningRenderBuilder(field, value, block, editable, save);
  return null;
}

// Review what was actually submitted in context, without reintroducing inputs,
// answer keys or unselected options. No script is mounted before feedback.
function smartLearningExamReview(activity, field, value, block, name) {
  if (field.kind === 'dictation' && activity.audio?.text && typeof smartLearningCompareDictation === 'function' &&
      typeof smartLearningRenderDictationComparison === 'function') {
    block.append(smartLearningFieldNode('div', 'slf-review', value.trim() || '未作答'));
    if (value.trim()) smartLearningRenderDictationComparison(block, smartLearningCompareDictation(activity.audio.text, value));
  } else if (['highlight', 'markWords'].includes(field.kind)) {
    smartLearningRenderPassage(field, value, block, false, null, name);
  } else if (['gaps', 'table', 'insert'].includes(field.kind)) {
    smartLearningRenderInline(field, value, block, false, null, name, true);
  } else return false;
  return true;
}

function smartLearningExamButton(label, action) {
  const button = smartLearningFieldNode('button', 'slx-tool', label);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function smartLearningRenderPassage(field, value, block, editable, save, name) {
  const node = smartLearningFieldNode, words = smartLearningPassageTokens(field.passage);
  const multi = field.kind === 'markWords';
  const area = node('div', 'slx-passage'), result = node('div', 'slx-output'), footer = node('div', 'slx-bar');
  const help = node('p', 'slx-help', multi ? '点选或拖动可标记词语，再选一次取消。' : '拖动划线，或先点起始词、再点结束词。重新划选即可替换。');
  const clear = smartLearningExamButton('清除选择', () => { anchor = null; commit([]); area.focus({ preventScroll: true }); });
  let anchor = null, cursor = value[0] || 0, drag = null, skipClick = false, rangeMode = false;
  area.setAttribute('aria-labelledby', name);
  if (editable) {
    area.tabIndex = 0;
    area.setAttribute('role', 'listbox');
    area.setAttribute('aria-multiselectable', 'true');
    help.id = name + '-help';
    area.setAttribute('aria-describedby', help.id);
    help.append(node('span', 'slx-keys', '方向键移动，空格选中，Esc 清除。'));
    result.setAttribute('role', 'status');
    block.append(help);
    if (multi) {
      const mode = smartLearningExamButton('点首尾连选', () => {
        anchor = null;
        rangeMode = !rangeMode;
        mode.setAttribute('aria-pressed', String(rangeMode));
        paint();
      });
      mode.setAttribute('aria-pressed', 'false');
      help.append(mode);
    }
  }
  let start = 0;
  const spans = words.map((word, i) => {
    if (word.start > start) area.append(document.createTextNode(field.passage.slice(start, word.start)));
    start = word.end;
    const span = node('span', 'slx-word', word.text);
    span.dataset.token = String(i);
    span.id = name + '-w' + i;
    if (editable) span.setAttribute('role', 'option');
    area.append(span);
    return span;
  });
  if (start < field.passage.length) area.append(document.createTextNode(field.passage.slice(start)));
  function paint(range = value) {
    const selected = multi ? new Set(range) : null;
    for (const [i, span] of spans.entries()) {
      const on = multi ? selected.has(i) : !!range.length && i >= range[0] && i <= range[1];
      span.classList.toggle('is-selected', on);
      if (editable) {
        span.classList.toggle('is-cursor', i === cursor);
        span.classList.toggle('is-anchor', i === anchor);
        if (span.getAttribute('aria-selected') !== String(on)) span.setAttribute('aria-selected', String(on));
      }
    }
    if (editable) area.setAttribute('aria-activedescendant', spans[cursor].id);
    if (!editable && !range.length) result.textContent = '未作答';
    else if (multi && anchor != null) result.textContent = '已选起点“' + words[anchor].text + '”，请点结束词。';
    else result.textContent = multi ? range.length ? range.map(i => words[i].text).join(' · ') : '还没有选词'
      : range.length ? field.passage.slice(words[range[0]].start, words[range[1]].end) : '划选的原文会出现在这里';
    clear.hidden = !range.length && anchor == null;
  }
  function commit(range) {
    value = range;
    paint();
    save();
  }
  function rangeFrom(from, end) {
    const low = Math.min(from, end), high = Math.max(from, end);
    if (!multi) return [low, high];
    const selected = new Set(value), erase = selected.has(from);
    for (let i = low; i <= high; i++) {
      if (erase) selected.delete(i);
      else selected.add(i);
    }
    return [...selected].sort((a, b) => a - b);
  }
  function select(i) {
    cursor = i;
    if (multi && !rangeMode) {
      commit(rangeFrom(i, i));
    } else if (anchor == null) {
      anchor = i;
      if (multi) paint();
      else commit([i, i]);
    } else {
      const from = anchor;
      anchor = null;
      commit(rangeFrom(from, i));
    }
  }
  function indexAt(target) {
    const hit = target?.closest?.('.slx-word');
    if (!hit || !area.contains(hit)) return -1;
    const i = Number(hit.dataset.token);
    return spans[i] === hit ? i : -1;
  }
  function pointerIndex(event) {
    const hit = drag.captured && document.elementFromPoint?.(event.clientX, event.clientY);
    return indexAt(hit || event.target);
  }
  if (editable) {
    // Keep touch scrolling native. Touch users can tap two endpoints, while
    // dragging with a mouse previews a range without changing the saved draft.
    area.addEventListener('pointerdown', event => {
      skipClick = false;
      if (event.button !== 0 || event.pointerType === 'touch' || event.isPrimary === false) return;
      const i = indexAt(event.target);
      drag = i >= 0 ? { start: i, last: i, pointer: event.pointerId } : null;
    });
    area.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.pointer) return;
      if (!(event.buttons & 1)) { drag = null; paint(); return; }
      const i = pointerIndex(event);
      if (i < 0 || drag.last === i) return;
      if (!drag.captured && area.setPointerCapture && document.elementFromPoint) {
        area.setPointerCapture(event.pointerId);
        drag.captured = true;
      }
      drag.last = i;
      cursor = i;
      paint(rangeFrom(drag.start, i));
    });
    area.addEventListener('pointerup', event => {
      if (!drag || event.pointerId !== drag.pointer) return;
      const i = pointerIndex(event), from = drag.start, end = i < 0 ? drag.last : i;
      const moved = drag.captured || drag.last !== from;
      drag = null;
      if (!moved && from === end) { paint(); return; }
      anchor = null; skipClick = true; cursor = end;
      commit(rangeFrom(from, end));
    });
    function cancel(event) {
      if (!drag || drag.pointer !== event.pointerId) return;
      drag = null;
      paint();
    }
    area.addEventListener('pointercancel', cancel);
    area.addEventListener('lostpointercapture', cancel);
    area.addEventListener('click', event => {
      if (skipClick) { skipClick = false; return; }
      const i = indexAt(event.target);
      if (i >= 0) select(i);
    });
    area.addEventListener('keydown', event => {
      if (drag || !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Enter' || event.key === ' ') { if (!event.repeat) select(cursor); return; }
      if (event.key === 'Escape') { anchor = null; commit([]); return; }
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const previous = cursor;
      cursor = event.key === 'Home' ? 0 : event.key === 'End' ? spans.length - 1 : Math.max(0, Math.min(spans.length - 1, cursor + delta));
      if (!multi && event.shiftKey) {
        anchor ??= previous;
        commit(rangeFrom(anchor, cursor));
      } else paint();
      spans[cursor].scrollIntoView?.({ block: 'nearest' });
    });
  }
  footer.append(result);
  if (editable) footer.append(clear);
  block.append(area, footer);
  paint();
  return () => [...value];
}

function smartLearningRenderInline(field, value, block, editable, save, name, review = false) {
  const node = smartLearningFieldNode, insert = field.kind === 'insert', grid = field.kind === 'table';
  const area = node('div', grid ? 'slx-scroll' : 'slx-inline');
  const slots = [], inputs = [];
  const read = () => insert ? value : inputs.map(input => input.value || '');
  if (insert && !review) block.append(node('p', 'slx-stem', field.sentence));
  if (editable && field.maxWords && field.choices.includes(null)) {
    block.append(node('p', 'slx-help', '每个输入框最多 ' + field.maxWords + ' 个词。'));
  }
  function updateInsert() {
    slots.forEach((button, index) => {
      const active = value === index + 1;
      button.setAttribute('aria-pressed', String(active));
      button.textContent = active ? field.sentence : String(index + 1);
    });
  }
  function slot(i) {
    const button = smartLearningExamButton(String(i), () => {
      if (!editable) return;
      value = value === i ? null : i;
      updateInsert();
      save();
    });
    button.disabled = !editable;
    button.className = 'slx-slot';
    button.setAttribute('aria-label', '插入位置 ' + i + ' · ' + field.sentence);
    slots.push(button);
    return button;
  }
  function entry(i, heading) {
    const options = field.choices[i - 1], initial = value[i - 1];
    const wrap = node('span', 'slx-gap');
    const input = node(options ? 'select' : 'input', 'slx-entry');
    const label = '第 ' + i + ' 空' + (heading ? ' · ' + heading : '');
    input.setAttribute('aria-label', label);
    input.setAttribute('aria-describedby', name);
    input.disabled = !editable;
    wrap.append(input);
    inputs.push(input);
    if (options) {
      // Keep a real select for keyboard and native mobile pickers. For a long
      // sentence, render its complete text in context beside the compact key.
      const long = options.some(s => s.replace(/[^\x00-\x7F]/g, 'xx').length > (grid ? 7 : 28));
      for (const [n, text] of ['', ...options].entries()) {
        const prefix = long && n ? String.fromCharCode(64 + n) + ' · ' : '';
        const option = node('option', '', n ? prefix + text : grid ? '第' + i + '空' : '(' + i + ') 请选择');
        option.value = text;
        option.selected = text === initial;
        input.append(option);
      }
      if (long) {
        wrap.classList.add('slx-long');
        const preview = node('span', 'slx-preview', initial);
        preview.setAttribute('aria-live', 'polite');
        input.addEventListener('change', () => { preview.textContent = input.value; });
        wrap.append(preview);
      }
    } else {
      input.type = 'text';
      input.placeholder = '(' + i + ')';
      input.maxLength = 400;
      smartLearningDisableWritingAids(input);
      input.value = initial;
      input.classList.add('slf-write');
      const warning = node('span', 'slx-error', '最多 ' + field.maxWords + ' 个词');
      if (field.maxWords) {
        warning.id = name + '-error-' + i;
        warning.setAttribute('role', 'status');
        wrap.append(warning);
      }
      function updateSize() {
        const tooLong = !!field.maxWords && smartLearningWordCount(input.value) > field.maxWords;
        warning.hidden = !tooLong;
        input.setAttribute('aria-invalid', String(tooLong));
        input.setAttribute('aria-describedby', tooLong ? name + ' ' + warning.id : name);
        input.style.setProperty('--slot-ch', Math.min(36, Math.max(5, input.value.length + 1)) + 'ch');
      }
      input.addEventListener('input', updateSize);
      input.addEventListener('change', updateSize);
      updateSize();
    }
    return wrap;
  }
  function reviewSlot(i) {
    const chosen = insert ? value === i ? field.sentence : '' : value[i - 1].trim();
    const answer = node('span', 'slx-reviewed', chosen || (insert ? '〔' + i + '〕' : '未填写'));
    answer.dataset.empty = String(!chosen);
    answer.setAttribute('aria-label', '第 ' + i + (insert ? ' 个位置' : ' 空') + ' · ' + (chosen || '未填写'));
    return answer;
  }
  function fragment(target, text, heading) {
    let last = 0;
    for (const match of text.matchAll(/\[\[(\d+)\]\]/g)) {
      if (last < match.index) target.append(document.createTextNode(text.slice(last, match.index)));
      const i = Number(match[1]);
      target.append(review ? reviewSlot(i) : insert ? slot(i) : entry(i, heading));
      last = match.index + match[0].length;
    }
    if (last < text.length) target.append(document.createTextNode(text.slice(last)));
  }
  if (grid) {
    area.setAttribute('role', 'region');
    area.setAttribute('aria-labelledby', name);
    area.tabIndex = 0;
    const table = node('table', 'slx-table'), head = node('thead'), body = node('tbody'), labels = node('tr');
    table.style.setProperty('--slx-columns', String(field.columns.length));
    if (field.columns.length <= 3) table.setAttribute('data-fit', '');
    table.setAttribute('aria-labelledby', name);
    for (const label of field.columns) {
      const cell = node('th', '', label);
      cell.setAttribute('scope', 'col');
      labels.append(cell);
    }
    head.append(labels);
    for (const row of field.rows) {
      const line = node('tr');
      row.forEach((text, column) => {
        const cell = node('td');
        fragment(cell, text, field.columns[column]);
        line.append(cell);
      });
      body.append(line);
    }
    table.append(head, body);
    area.append(table);
  } else fragment(area, field.passage);
  if (insert) {
    if (review) block.append(node('p', 'slx-help', value ? '所选位置 ' + value : '未作答'));
    else updateInsert();
  }
  block.append(area);
  return read;
}

function smartLearningRenderBuilder(field, value, block, editable, save) {
  const node = smartLearningFieldNode;
  const picked = node('div', 'slx-pool slx-built');
  picked.setAttribute('aria-label', '已组成的句子');
  picked.setAttribute('role', 'group');
  const pool = node('div', 'slx-pool slx-bank');
  const status = node('p', 'slx-help');
  status.setAttribute('role', 'status');
  // The selected tokens keep their original indices, including homographs.
  // Capture on the container so previewing a new order never edits the draft.
  let drag = null;
  function move(from, to) {
    if (!editable || from === to || from < 0 || to < 0 || to >= value.length) return;
    const [index] = value.splice(from, 1);
    value.splice(to, 0, index);
    update(); save();
    picked.children[to].focus({ preventScroll: true });
  }
  if (editable) {
    picked.addEventListener('keydown', event => {
      const from = Array.from(picked.children).indexOf(event.target);
      const targets = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: value.length - 1 };
      if (from < 0 || !value.length || !Object.hasOwn(targets, event.key) || drag) return;
      event.preventDefault();
      move(from, targets[event.key]);
    });
    picked.addEventListener('pointerdown', event => {
      if (drag || event.button !== 0 || event.isPrimary === false || !picked.setPointerCapture || value.length < 2) return;
      const from = Array.from(picked.children).indexOf(event.target);
      if (from >= 0) drag = { from, pointer: event.pointerId };
    });
    picked.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.pointer) return;
      const tokens = Array.from(picked.children);
      const to = tokens.findIndex(token => {
        const rect = token.getBoundingClientRect();
        return rect.left <= event.clientX && event.clientX <= rect.right && rect.top <= event.clientY && event.clientY <= rect.bottom;
      });
      if (!drag.captured && (to < 0 || to === drag.from)) return;
      if (!drag.captured) {
        picked.setPointerCapture(event.pointerId);
        drag.captured = true;
        tokens[drag.from].classList.add('is-dragging');
      }
      drag.to = to;
      tokens.forEach((token, i) => token.classList.toggle('is-target', i === to && i !== drag.from));
    });
    const finish = event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const { from, to, captured } = drag;
      drag = null;
      if (!captured) return;
      Array.from(picked.children).forEach(token => token.classList.remove('is-target', 'is-dragging'));
      if (event.type === 'pointerup') move(from, to);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) picked.addEventListener(type, finish);
    picked.addEventListener('pointerleave', event => { if (!drag?.captured) finish(event); });
  }
  const clear = smartLearningExamButton('重新组句', () => {
    if (!editable) return;
    value = [];
    update(); save();
    options[0]?.focus();
  });
  const options = field.items.map((item, i) => {
    const button = smartLearningExamButton(item, () => {
      if (!editable || value.includes(i)) return;
      value.push(i);
      update(); save();
      (options.find(option => !option.disabled) || clear).focus({ preventScroll: true });
    });
    pool.append(button);
    return button;
  });
  function update() {
    picked.replaceChildren();
    if (!value.length) picked.append(node('span', 'slx-help', editable ? '点选下面的词块来组句，再点一次可移回去。' : '未作答'));
    status.textContent = '已选 ' + value.length + ' 个词块' + (field.minimum > 1 ? ' · 至少选 ' + field.minimum + ' 个' : '') +
      (value.length > 1 ? ' · 可拖动或用左右键调整，点按移回' : '');
    options.forEach((item, i) => { item.disabled = !editable || value.includes(i); });
    clear.hidden = !value.length;
    for (const [position, index] of value.entries()) {
      const button = smartLearningExamButton(field.items[index], () => {
        if (!editable) return;
        value.splice(position, 1);
        update(); save();
        options[index].focus({ preventScroll: true });
      });
      button.disabled = !editable;
      button.setAttribute('aria-label', '第 ' + (position + 1) + ' 个词块 ' + field.items[index] + '，点按移回，左右键调整');
      button.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Home End');
      picked.append(button);
    }
  }
  block.append(picked, pool);
  if (editable) {
    const bar = node('div', 'slx-bar');
    bar.append(status, clear);
    block.append(bar);
  }
  update();
  return () => [...value];
}

function smartLearningExamIssue(activity, raw) {
  if (!activity) return '';
  const fields = Array.isArray(activity.fields) ? activity.fields.filter(Boolean) : [];
  const dictation = fields.filter(field => field.kind === 'dictation');
  const mismatch = fields.filter(field => field.kind === 'markWords' && field.compareAudio);
  const repeat = raw?.speech?.listenRepeat || activity.speech?.listenRepeat;
  const text = activity.audio?.text;
  if (dictation.length > 1) return '一段录音只需要一个听写输入框。';
  if (dictation.length && mismatch.length) return '请分开安排听写与听音找错，避免展示接近原稿的文字。';
  if (dictation.length || mismatch.length || repeat || activity.audio?.role === 'stimulus') {
    if (typeof text !== 'string' || !text.trim() || activity.audio.role !== 'stimulus') return '听写、听音找错与听后跟读需要 audio.role=stimulus 和完整的英文原稿。';
    if (repeat && (!activity.speech?.listenRepeat || activity.speech.references?.[0] !== text)) return '听后跟读需要把完全相同的英文句子填在 audio.text 和 speech.references[0]。';
    if (dictation.length && (text.length > 1600 || !/[a-z]{2}/i.test(text))) return '请选择一段较短的英文作为听写原稿。';
    // Include all pre-submission copy, even collapsed hints and individual
    // table cells. Keep the hidden rubric, grading keys and references private.
    const inline = [activity.title, activity.instructions, activity.material, activity.prompt, activity.success,
      activity.widget ? smartLearningWidgetBrief(activity.widget) : '',
      activity.hints, activity.sourceLabel, activity.revisitTarget, activity.diagnosticReason, activity.diagnosticImpact,
      activity.diagnosticMethod, activity.diagnosticDimensions, ...fields.flatMap(field => [
        field.label, field.passage, field.placeholder, field.sentence, field.items, field.options,
        field.choices, field.columns, field.headers, field.rows
      ])].flat(2).filter(line => typeof line === 'string');
    const compact = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]+/gu, '');
    const script = compact(text);
    const leaked = smartLearningPassageTokens(text).length === 1
      ? inline.some(line => smartLearningPassageTokens(line).some(word => compact(word.text) === script))
      : script && inline.map(compact).join('').includes(script);
    if (leaked) return '听力原稿已经出现在可见内容里，请先隐藏。';
    if (mismatch.some(field => !smartLearningWordChanges(field, text))) return '听音找错时，所示段落和原音必须词数相同，仅替换少数词。';
  }
  return '';
}

function smartLearningWordChanges(field, script) {
  const shown = smartLearningPassageTokens(field.passage);
  const heard = smartLearningPassageTokens(script);
  if (shown.length !== heard.length) return null;
  const key = s => s.toLowerCase().replace(/['’\u2010\u2011-]/g, '');
  const changes = shown.flatMap((entry, i) => key(entry.text) === key(heard[i].text) ? [] : [i]);
  return changes.length && changes.length < shown.length ? { shown, heard, changes } : null;
}

// Only exact listening tasks have an objective local key. Paraphrase, evidence
// selection and response-in-context remain open to a tutor's interpretation.
function smartLearningListeningResult(activity) {
  if (activity?.fields?.length !== 1 || !activity.audioHeard || activity.audio?.role !== 'stimulus') return null;
  const field = activity.fields[0];
  if (!field || !(field.kind === 'dictation' || field.kind === 'markWords' && field.compareAudio)) return null;
  const answer = smartLearningFieldValue(field, activity.responses?.[field.id]);
  const script = activity.audio.text;
  if (typeof script !== 'string' || !script.trim() || !answer.length) return null;
  let summary, correction, strength, nextStep, verdict, example;
  if (field.kind === 'dictation') {
    const result = smartLearningCompareDictation(script, answer);
    if (!result.total || !answer.trim()) return null;
    verdict = result.exact ? 'secure' : result.correct ? 'partial' : 'needs_work';
    const missed = result.items.filter(item => item.kind !== 'same');
    summary = result.exact ? '能按顺序完整写出这段原话。' : '对齐了 ' + result.correct + ' / ' + result.total + ' 个词' +
      (result.extra ? '，多写 ' + result.extra + ' 个词' : '') + '。';
    strength = '';
    correction = '';
    nextStep = result.exact ? '换一种语速或语境，再听一段新的话。' : '对照差异重听一次，找出哪些音连在了一起。';
    example = { issues: missed.slice(0, 12).map(({ kind, expected, actual }) => ({ kind, expected, actual })) };
  } else if (field.kind === 'markWords' && field.compareAudio) {
    const data = smartLearningWordChanges(field, script);
    if (!data) return null;
    const { shown, heard, changes } = data;
    const hit = changes.filter(i => answer.includes(i)), extra = answer.filter(i => !changes.includes(i));
    const missing = changes.filter(i => !answer.includes(i));
    verdict = !extra.length && !missing.length ? 'secure' : hit.length ? 'partial' : 'needs_work';
    summary = '找对 ' + hit.length + ' / ' + changes.length + ' 处，漏选 ' + missing.length + ' 处，误选 ' + extra.length + ' 处。';
    strength = '';
    const targets = changes.map(i => (answer.includes(i) ? '✓ ' : '漏选 ') + '第 ' + (i + 1) + ' 词 ' + shown[i].text + ' → ' + heard[i].text);
    correction = [...targets, ...extra.map(i => '误选第 ' + (i + 1) + ' 词 ' + shown[i].text)].join('\n');
    nextStep = verdict === 'secure' ? '换一段材料，试试只记录关键变化。' : '再听一遍，留意原声和屏幕文字不一样的地方。';
    example = { changes: targets.slice(0, 10) };
  } else return null;
  const skill = '听力理解';
  return { verdict, verdictLabel: field.kind === 'dictation' ? '听写对照' : '听音找错', score: null, skill, summary,
    correction, strength, nextStep, evidence: summary, listeningExample: example,
    abilityEvidence: activity.transcriptRevealed ? [] : [{ dimension: skill, confidence: 'low', verdict, observed: summary }] };
}
