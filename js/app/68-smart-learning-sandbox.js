/* ============================================================
 * App module: Smart Learning · custom interaction sheets.
 * Model output is data. Neither the parent nor the frame evaluates model code,
 * parses it as a document, loads its URLs or accepts a score/submit command.
 * The same trusted file also boots the opaque-origin srcdoc frame.
 * ============================================================ */
'use strict';

const smartLearningWidget = (() => {
  const tags = new Set(('div section article p h2 h3 h4 h5 span strong b i em small mark br hr sub sup code pre blockquote ' +
    'ol ul li table caption thead tbody tr th td form fieldset legend label input select option textarea button output').split(' '));
  const attributes = new Set('id class title aria-label hidden lang dir style data-if'.split(' '));
  const perTag = {
    label: ['for'], input: ['name', 'type', 'value', 'min', 'max', 'step', 'placeholder', 'maxlength'],
    textarea: ['name', 'rows', 'maxlength', 'placeholder'], select: ['name'], option: ['value'],
    button: ['name', 'value', 'type', 'data-mode'], output: ['data-for'],
    th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'],
    div: ['data-board', 'data-mode'], span: ['data-x', 'data-y']
  };
  const styleKeys = new Set(('color background-color background display flex flex-direction flex-wrap align-items justify-content ' +
    'gap row-gap column-gap grid-template-columns grid-column grid-row text-align font-size font-weight font-style line-height ' +
    'letter-spacing text-decoration border border-radius border-color border-width border-style padding padding-inline padding-block ' +
    'margin margin-inline margin-block width max-width min-height vertical-align white-space').split(' '));
  const clean = (value, max) => typeof value === 'string'
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) : '';
  const key = value => typeof value === 'string' && /^[a-zA-Z][\w-]{0,39}$/.test(value)
    && !Object.hasOwn(Object.prototype, value) && value !== 'prototype';
  const check = ok => { if (!ok) throw new TypeError('Invalid learning widget'); };
  const textOf = node => typeof node === 'string' ? node : node.children.map(textOf).join(' ').trim();
  const labelOf = node => typeof node === 'string' ? node : ['input', 'select', 'textarea', 'button'].includes(node.tag)
    ? '' : node.children.map(labelOf).join(' ').trim();
  const number = value => typeof value === 'string' && /^-?\d{1,7}(\.\d{1,5})?$/.test(value);
  const entity = s => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (_, name) => {
    if (name[0] === '#') return String.fromCodePoint(parseInt(name.slice(name[1] === 'x' ? 2 : 1), name[1] === 'x' ? 16 : 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }[name];
  });

  // Deliberately small CSS grammar. No URLs, escapes, at-rules, generated
  // content, fixed positioning, selectors outside the answer sheet or scripts.
  function declarations(input) {
    const parts = [];
    for (const item of input.split(';')) {
      if (!item.trim()) continue;
      const pair = item.match(/^\s*([a-z-]+)\s*:\s*([a-zA-Z0-9\s.,#%()-]{1,128})\s*$/);
      check(pair && styleKeys.has(pair[1]));
      const value = pair[2].trim();
      check(value && (pair[1] !== 'display' || !/\b(?:none|hidden)\b/i.test(value)));
      for (const match of value.matchAll(/([\w-]+)\s*\(/g)) {
        check(['rgb', 'rgba', 'hsl', 'hsla', 'repeat', 'minmax', 'min', 'max', 'clamp'].includes(match[1]));
      }
      if (/repeat\s*\(/.test(value)) check(/^(?:repeat\(\s*(?:[1-9]|1[0-2]|auto-fit|auto-fill)\s*,[^;]*\))$/.test(value) && value.lastIndexOf('repeat') === 0);
      parts.push(pair[1] + ':' + value);
    }
    return parts.join(';');
  }

  function stylesheet(css) {
    const rules = [];
    const block = /\s*([^{}]{1,220})\{([^{}]*)\}\s*/y;
    while (block.lastIndex < css.length) {
      const match = block.exec(css);
      check(match && rules.length < 48);
      const selectors = match[1].trim().split(',').map(s => s.trim());
      check(selectors.length <= 8 && selectors.every(s => /^(?:[.#]?[a-zA-Z][\w-]*)(?:[ .#][.#]?[a-zA-Z][\w-]*){0,5}(?::(?:hover|focus|checked))?$/.test(s)));
      rules.push(selectors.map(s => '#slw-root ' + s.replace(/#/g, '#w-')).join(',') + '{' + declarations(match[2]) + '}');
    }
    return rules.join('\n');
  }

  // Tokenize the supported markup into plain nodes. Only those nodes, via
  // createElement/createTextNode, can ever reach a document. This also runs
  // without a DOM when a saved plan is validated before it is displayed.
  function parse(source) {
    const root = { children: [] }, stack = [root], nodes = [];
    const token = /([^<]+)|<\s*(\/?)\s*([a-zA-Z][\w-]*)/y;
    const attribute = /\s+([a-zA-Z][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s<>"'=`]+)))?/y;
    const end = /\s*(\/?)>/y;
    while (token.lastIndex < source.length) {
      const match = token.exec(source);
      check(match && stack.length <= 20);
      const parent = stack.at(-1);
      if (match[1]) { parent.children.push(entity(match[1])); continue; }
      const tag = match[3].toLowerCase();
      check(tags.has(tag));
      if (match[2]) {
        check(parent.tag === tag && source[token.lastIndex] === '>');
        stack.pop(); token.lastIndex++; continue;
      }
      const attrs = {};
      for (;;) {
        attribute.lastIndex = token.lastIndex;
        const item = attribute.exec(source);
        if (!item) break;
        const name = item[1].toLowerCase(), raw = item[2] ?? item[3] ?? item[4];
        check((attributes.has(name) || perTag[tag]?.includes(name)) && !Object.hasOwn(attrs, name));
        check(name === 'hidden' || (typeof raw === 'string' && raw.length <= 480));
        const val = entity(raw || '').trim();
        if (['id', 'name', 'for', 'data-board', 'data-for'].includes(name)) check(key(val));
        if (name === 'class') check(/^[\w -]+$/.test(val) && !/\bslw-/.test(val));
        if (name === 'dir') check(['auto', 'ltr', 'rtl'].includes(val));
        if (['rows', 'colspan', 'rowspan'].includes(name)) check(/^(?:[1-9]|1[0-2])$/.test(val));
        if (['min', 'max', 'step', 'data-x', 'data-y'].includes(name)) check(number(val));
        if (name === 'maxlength') check(/^\d+$/.test(val) && +val > 0 && +val <= 4000);
        attrs[name] = name === 'style' ? declarations(val) : val;
        token.lastIndex = attribute.lastIndex;
      }
      end.lastIndex = token.lastIndex;
      const boundary = end.exec(source);
      check(boundary && nodes.length < 320);
      token.lastIndex = end.lastIndex;
      const node = { tag, attrs, children: [] };
      parent.children.push(node);
      nodes.push(node);
      if (!boundary[1] && !['input', 'br', 'hr'].includes(tag)) stack.push(node);
    }
    check(stack.length === 1);
    return { root, nodes };
  }

  function compile(raw) {
    if (!raw || typeof raw.html !== 'string' || !raw.html.trim() || raw.html.length > 12000) return null;
    try {
      check(raw.css == null || typeof raw.css === 'string' && raw.css.length <= 3600);
      let rules = raw.script === '' ? [] : raw.script ?? [];
      if (typeof rules === 'string') { check(rules.length <= 3000); rules = JSON.parse(rules); }
      check(Array.isArray(rules) && rules.length <= 24);
      const spec = {
        title: clean(raw.title, 90).trim() || '互动练习', answerLabel: clean(raw.answerLabel, 90).trim() || '我的作答',
        html: clean(raw.html, 12000).trim(), css: clean(raw.css, 3600).trim(), script: []
      };
      const css = stylesheet(spec.css);
      const { root, nodes } = parse(spec.html);
      const groups = new Map(), ids = new Map(), panels = new Set();
      const labels = new Map(nodes.filter(n => n.tag === 'label' && n.attrs.for).map(n => [n.attrs.for, labelOf(n)]));
      const references = [], conditions = [], undo = new Set(), outputs = new Set(), sequences = new Map();
      let boardCount = 0;
      function walk(node, parent, tests, label = '', legend = '') {
        if (typeof node === 'string') return;
        const { tag, attrs: a, children } = node;
        if (a.id) { check(!ids.has(a.id)); ids.set(a.id, node); }
        if (tag === 'label') label = labelOf(node);
        if (tag === 'fieldset') {
          const header = children.find(n => n.tag === 'legend');
          if (header) legend = textOf(header);
        }
        if (Object.hasOwn(a, 'data-if')) {
          const i = a['data-if'].indexOf('='), k = a['data-if'].slice(0, i).trim(), v = a['data-if'].slice(i + 1).trim();
          check(i > 0 && key(k) && v);
          node.when = { k, v };
          tests = tests.concat(node.when);
          conditions.push(node.when);
        }
        const name = a['data-board'] || a.name;
        let kind = '', choices = [];
        if (a['data-board']) {
          kind = a['data-mode'] || 'point';
          check(++boardCount <= 3 && ['point', 'path'].includes(kind));
          check(children.every(n => typeof n === 'string' ? !n.trim() : n.tag === 'span' && n.attrs['data-x'] && n.attrs['data-y']));
        } else if (tag === 'div') check(!a['data-mode']);
        if (tag === 'span' && (a['data-x'] || a['data-y'])) {
          check(parent?.attrs?.['data-board'] && children.every(n => typeof n === 'string') &&
            [a['data-x'], a['data-y']].every(v => +v >= 0 && +v <= 100));
        }
        if (tag === 'input') {
          kind = a.type || 'text';
          check(['text', 'number', 'range', 'radio', 'checkbox'].includes(kind));
          if (kind === 'radio' || kind === 'checkbox') choices = [a.value || label || labels.get(a.id) || '是'];
          if (kind === 'range' || kind === 'number') {
            check(a.step == null || +a.step > 0);
            check(a.min == null || a.max == null || +a.min <= +a.max);
          }
        }
        if (tag === 'textarea') { check(!textOf(node)); kind = 'textarea'; }
        if (tag === 'select') {
          check(children.every(n => typeof n === 'string' ? !n.trim() : n.tag === 'option'));
          kind = 'select';
          choices = children.filter(n => n.tag).map(n => n.attrs.value ?? textOf(n)).filter(Boolean);
          check(choices.length && new Set(choices).size === choices.length);
        }
        if (tag === 'option') check(parent?.tag === 'select' && children.every(n => typeof n === 'string'));
        if (tag === 'output') {
          check(a['data-for'] && children.every(n => typeof n === 'string'));
          references.push(a['data-for']); outputs.add(a['data-for']);
        }
        if (tag === 'button') {
          check((!a.type || a.type === 'button') && textOf(node));
          const mode = a['data-mode'] || 'pick';
          check(['pick', 'toggle', 'append', 'undo', 'clear'].includes(mode));
          if (!name) check(a.id && rules.some(r => r?.on === a.id));
          else if (mode === 'undo' || mode === 'clear') {
            references.push(name);
            if (mode === 'undo') undo.add(name);
          }
          else { kind = mode; choices = [a.value || textOf(node)]; }
          if (kind === 'append') sequences.set(name, node);
        }
        if (kind) {
          check(key(name) && choices.every(s => s.length <= 200));
          const old = groups.get(name);
          if (old) {
            check(kind === old.kind && ['radio', 'checkbox', 'pick', 'toggle', 'append'].includes(kind));
            check(JSON.stringify(tests) === JSON.stringify(old.tests));
            if (kind !== 'append') check(!old.choices.includes(choices[0]));
            old.choices.push(...choices);
          } else {
            const grouped = ['radio', 'checkbox', 'pick', 'toggle', 'append'].includes(kind);
            const hint = grouped ? legend : a['aria-label'] || labels.get(a.id) || label;
            groups.set(name, { name, kind, tests, choices, captions: new Map(), label: clean(hint, 100).trim() || name,
              max: +a.maxlength || (kind === 'textarea' ? 4000 : 600) });
          }
          node.choice = choices[0];
          const captions = groups.get(name).captions;
          if (kind === 'select') {
            for (const opt of children.filter(n => n.tag)) captions.set(opt.attrs.value ?? textOf(opt), textOf(opt));
          } else if (choices.length) {
            node.caption = tag === 'button' ? textOf(node) : (labels.get(a.id) || label || a['aria-label'] || choices[0]);
            captions.set(choices[0], node.caption);
          }
        }
        for (const child of children) walk(child, node, tests, label, legend);
      }
      for (const node of root.children) walk(node, root, []);
      check(groups.size && groups.size <= 32 && references.every(name => groups.has(name)));
      // Even a compact model-authored sequence needs an answer display and
      // a way to correct the last step without restarting the activity.
      for (const [k, node] of sequences) {
        node.needsOutput = !outputs.has(k);
        node.needsUndo = !undo.has(k);
      }
      for (const k of undo) if (groups.has(k)) groups.get(k).hasUndo = true;
      for (const { k, v } of conditions) {
        const g = groups.get(k);
        check(g && (!g.choices.length || g.choices.includes(v)));
      }
      // Parents precede their dependent controls. A conditional branch cannot
      // depend on itself or keep an old hidden response in a later submission.
      const ordered = new Map(), visiting = new Set();
      function order(g) {
        if (ordered.has(g.name)) return;
        check(!visiting.has(g.name)); visiting.add(g.name);
        for (const test of g.tests) order(groups.get(test.k));
        visiting.delete(g.name); ordered.set(g.name, g);
      }
      groups.forEach(order);
      for (const rule of rules) {
        check(rule && Object.keys(rule).every(k => ['on', 'show', 'hide'].includes(k)));
        check(key(rule.on) && ids.get(rule.on)?.tag === 'button' && (rule.show || rule.hide) && rule.show !== rule.hide);
        const saved = { on: rule.on };
        for (const action of ['show', 'hide']) if (rule[action] != null) {
          const id = rule[action];
          check(key(id) && ids.has(id) && ['section', 'div', 'article', 'p', 'fieldset', 'span'].includes(ids.get(id).tag));
          panels.add(id); saved[action] = id;
        }
        spec.script.push(saved);
      }
      for (const node of nodes) {
        if (Object.hasOwn(node.attrs, 'hidden') && !panels.has(node.attrs.id)) {
          check(node.when);
          delete node.attrs.hidden;
        }
      }
      return { spec, root, css, groups: ordered, panels };
    } catch { return null; }
  }

  function matches({ k, v }, answers) {
    return Array.isArray(answers[k]) ? answers[k].includes(v) : answers[k] === v;
  }

  function normalize(model, raw) {
    const answers = {}, panels = {};
    for (const id of model.panels) if (typeof raw?.panels?.[id] === 'boolean') panels[id] = raw.panels[id];
    for (const { name, kind, max, tests, choices } of model.groups.values()) {
      const value = raw?.answers?.[name];
      if (value == null || !tests.every(t => matches(t, answers))) continue;
      if (['point', 'path'].includes(kind)) {
        if (Array.isArray(value) && value.length && value.length <= (kind === 'path' ? 40 : 1) &&
          value.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 100))) {
          answers[name] = value.map(([x, y]) => [x, y]);
        }
      } else if (['checkbox', 'toggle', 'append'].includes(kind)) {
        if (Array.isArray(value) && value.length && value.length <= 64 && value.every(v => choices.includes(v))) {
          answers[name] = kind === 'append' ? value.slice() : [...new Set(value)];
        }
      } else if (choices.length) {
        if (choices.includes(value)) answers[name] = value;
      } else if (typeof value === 'string' && value && (kind !== 'number' && kind !== 'range' || number(value))) {
        answers[name] = clean(value, max);
      }
    }
    return { answers, panels };
  }

  function caption(group, value) {
    const text = group.captions.get(value);
    return text && text !== value ? value + '（' + text + '）' : value;
  }

  function display(group, value) {
    const { kind } = group;
    if (!Array.isArray(value)) return caption(group, value || '').trim();
    if (kind === 'point' || kind === 'path') return value.map(p => '(' + p.join(', ') + ')').join(' → ');
    return kind === 'append' ? value.join(' ') : value.map(v => caption(group, v)).join('、');
  }

  function response(model, state) {
    const lines = [];
    for (const g of model.groups.values()) {
      const value = display(g, state.answers[g.name]);
      if (value) lines.push(g.label + ' · ' + value);
    }
    return lines.length ? model.spec.answerLabel + '\n' + lines.join('\n') : '';
  }

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text) item.textContent = text;
    return item;
  }

  // The coordinates are independent of physical pixels and viewport width.
  function board(surface, group, read, write) {
    const route = group.kind === 'path';
    const stage = element('button', 'slw-stage');
    stage.type = 'button';
    const landmarks = Array.from(surface.children, el => el.textContent + ' (' + el.style.left + ', ' + el.style.top + ')');
    stage.setAttribute('aria-label', [group.label, ...landmarks, '方向键移动，按回车确认，退格撤销'].join('，'));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(svg.namespaceURI, 'polyline');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(line);
    const dots = element('span', 'slw-dots'), cursor = element('i', 'slw-cursor');
    const hint = element('div', 'slw-hint', route ? '点击依次连线，也可用方向键移动，回车落点。' : '点击定位，也可用方向键移动，回车确认。');
    const position = element('output', 'slw-position');
    const undo = element('button', 'slw-undo', route ? '撤销上一步' : '清除标记');
    undo.type = 'button';
    const actions = element('div', 'slw-board-actions');
    actions.append(position);
    if (!group.hasUndo) actions.append(undo);
    cursor.hidden = true;
    stage.append(svg, ...surface.childNodes, dots, cursor);
    surface.append(stage, hint, actions);
    const locate = (node, [x, y]) => { node.style.left = x + '%'; node.style.top = y + '%'; };
    let point = read()?.at(-1) || [50, 50];
    const clamp = n => Math.max(0, Math.min(100, Math.round(n)));
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    undo.addEventListener('click', () => write((read() || []).slice(0, -1)));
    stage.addEventListener('keydown', e => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        write((read() || []).slice(0, -1));
      } else if (Object.hasOwn(move, e.key)) {
        e.preventDefault();
        point = point.map((n, i) => clamp(n + move[e.key][i] * (e.shiftKey ? 1 : 5)));
        cursor.hidden = false;
        locate(cursor, point);
        position.textContent = '待确认 · ' + point.join(', ');
      }
    });
    stage.addEventListener('click', event => {
      const box = stage.getBoundingClientRect();
      if (event.detail && box.width && box.height) point = [
        clamp(100 * (event.clientX - box.left) / box.width), clamp(100 * (event.clientY - box.top) / box.height)
      ];
      cursor.hidden = true;
      write(route ? [...(read() || []), point] : [point]);
    });
    return () => {
      const points = read() || [];
      undo.disabled = !points.length;
      position.textContent = points.length ? (route ? '第 ' + points.length + ' 点 · ' : '坐标 · ') + points.at(-1).join(', ') : '尚未定位';
      line.setAttribute('points', points.map(p => p.join(',')).join(' '));
      dots.replaceChildren();
      points.forEach((p, i) => {
        const marker = element('i', 'slw-dot', route ? String(i + 1) : '');
        locate(marker, p); dots.append(marker);
      });
    };
  }

  function openSheet(port, model, initial, palette) {
    const root = element('main');
    root.id = 'slw-root';
    for (const k of ['accent', 'text', 'surface', 'line', 'subtle']) {
      const color = palette?.[k];
      if (typeof color === 'string' && /^(?:#[\da-f]{3,8}|rgba?\([\s\d.,%/]+\))$/i.test(color)) root.style.setProperty('--slw-' + k, color);
    }
    const style = element('style', '', model.css);
    document.head.append(style);
    const notice = element('p', 'slw-limit');
    notice.setAttribute('role', 'status');
    let state = normalize(model, initial);
    const updates = [];
    function refresh() { for (const update of updates) update(); }
    function save(name, value, trigger) {
      notice.textContent = '';
      const next = { answers: { ...state.answers }, panels: { ...state.panels } };
      if (name) next.answers[name] = value;
      for (const rule of model.spec.script) if (trigger && rule.on === trigger) {
        if (rule.show) next.panels[rule.show] = true;
        if (rule.hide) next.panels[rule.hide] = false;
      }
      const result = normalize(model, next);
      if ((Array.isArray(value) && value.length && !result.answers[name]) ||
          JSON.stringify(result).length > 18000 || response(model, result).length > 24000) {
        notice.textContent = '这一项内容较多，请先撤销一步或缩短回答。';
      } else {
        state = result;
        port.postMessage({ type: 'answer', state });
      }
      refresh();
    }
    function render(node) {
      if (typeof node === 'string') return document.createTextNode(node);
      const { tag, attrs: a } = node;
      const item = element(tag === 'form' ? 'div' : tag);
      const name = a.name || a['data-board'], group = model.groups.get(name);
      const read = () => state.answers[name];
      for (const [k, v] of Object.entries(a)) {
        if (k === 'hidden' || k.startsWith('data-') || k === 'value' && tag === 'input' && group.kind !== 'range') continue;
        item.setAttribute(k, ['id', 'name', 'for'].includes(k) ? 'w-' + v : v);
      }
      if (node.when || model.panels.has(a.id) || Object.hasOwn(a, 'hidden')) {
        updates.push(() => {
          const visible = state.panels[a.id] ?? !Object.hasOwn(a, 'hidden');
          item.hidden = !visible || !!node.when && !matches(node.when, state.answers);
        });
      }
      for (const child of node.children) item.append(render(child));
      if (tag === 'output') {
        const field = model.groups.get(a['data-for']);
        updates.push(() => { item.textContent = display(field, state.answers[field.name]) || textOf(node); });
      } else if (a['data-x'] != null) {
        item.classList.add('slw-landmark');
        item.style.left = a['data-x'] + '%'; item.style.top = a['data-y'] + '%';
        const anchor = n => n < 10 ? '0' : n > 90 ? '-100%' : '-50%';
        item.style.transform = 'translate(' + anchor(+a['data-x']) + ',' + anchor(+a['data-y']) + ')';
      } else if (a['data-board']) {
        item.classList.add('slw-board');
        updates.push(board(item, group, read, v => save(name, v)));
      } else if (tag === 'button') {
        item.type = 'button';
        const mode = a['data-mode'] || 'pick';
        const selected = () => mode === 'toggle' ? (read() || []).includes(node.choice) : read() === node.choice;
        if (name && ['pick', 'toggle'].includes(mode)) updates.push(() => item.setAttribute('aria-pressed', String(selected())));
        if (['undo', 'clear'].includes(mode)) updates.push(() => { item.disabled = !read()?.length; });
        item.addEventListener('click', () => {
          let v = node.choice;
          if (mode === 'undo') v = (read() || []).slice(0, -1);
          if (mode === 'clear') v = undefined;
          if (mode === 'append') v = [...(read() || []), node.choice];
          if (mode === 'toggle') v = selected() ? read().filter(x => x !== node.choice) : [...(read() || []), node.choice];
          save(name, v, a.id);
        });
        if (node.needsUndo || node.needsOutput) {
          const fragment = document.createDocumentFragment(), tools = element('div', 'slw-sequence');
          if (node.needsOutput) {
            const output = element('output');
            tools.append(output);
            updates.push(() => { output.textContent = display(group, read()); });
          }
          if (node.needsUndo) {
            const undo = element('button', 'slw-undo', '撤销上一步');
            undo.type = 'button';
            undo.addEventListener('click', () => save(name, (read() || []).slice(0, -1)));
            tools.append(undo);
            updates.push(() => { undo.disabled = !read()?.length; });
          }
          updates.push(() => { tools.hidden = item.hidden; });
          fragment.append(item, tools);
          return fragment;
        }
      } else if (tag === 'option') {
        item.value = a.value ?? textOf(node);
      } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        item.setAttribute('autocomplete', 'off');
        item.setAttribute('spellcheck', 'false');
        if (!a['aria-label']) item.setAttribute('aria-label', node.caption || group.label);
        if (group.kind === 'checkbox' || group.kind === 'radio') {
          const multi = group.kind === 'checkbox';
          updates.push(() => { item.checked = multi ? (read() || []).includes(node.choice) : read() === node.choice; });
          item.addEventListener('change', () => {
            const current = read() || [];
            save(name, !multi ? node.choice : item.checked ? [...current, node.choice] : current.filter(x => x !== node.choice));
          });
        } else {
          if (tag === 'select' && !Array.from(item.children).some(option => option.value === '')) {
            const placeholder = element('option', '', '请选择'); placeholder.value = ''; item.prepend(placeholder);
          }
          if (tag === 'textarea' || group.kind === 'text') item.maxLength = group.max;
          const initialRange = group.kind === 'range' ? item.value : '';
          updates.push(() => {
            const v = read() ?? initialRange;
            if (item.value !== v) {
              if (tag === 'select') {
                const option = Array.from(item.options).find(o => o.value === v);
                if (option) option.selected = true;
              } else item.value = v;
            }
          });
          const change = () => save(name, item.value);
          item.addEventListener(tag === 'select' ? 'change' : 'input', change);
          if (group.kind === 'range') item.addEventListener('click', change);
        }
      }
      return item;
    }
    for (const node of model.root.children) root.append(render(node));
    root.append(notice);
    document.body.replaceChildren(root);
    refresh();
    function measure() { port.postMessage({ type: 'resize', height: Math.ceil(root.getBoundingClientRect().height) + 4 }); }
    port.postMessage({ type: 'ready' });
    measure();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(root);
    else window.addEventListener('resize', measure);
  }

  if (typeof window !== 'undefined' && window.parent !== window && window.location?.href === 'about:srcdoc') {
    const start = event => {
      if (event.source !== window.parent || event.data?.type !== 'slw-open' || event.ports?.length !== 1) return;
      window.removeEventListener('message', start);
      const model = compile(event.data.widget);
      if (model) openSheet(event.ports[0], model, event.data.state, event.data.palette);
    };
    window.addEventListener('message', start);
  }

  const source = typeof document === 'undefined' ? '' : document.currentScript?.src;
  let session = null;

  // The bootstrap contains fixed, same-site asset paths only. Untrusted text
  // and draft answers travel on a private channel after the frame is loaded.
  function frameSource() {
    function asset(path, candidate) {
      const expected = new URL(path, document.baseURI);
      check(['http:', 'https:'].includes(expected.protocol) && expected.origin === window.location.origin);
      const url = new URL(candidate || expected, document.baseURI);
      if (url.origin === expected.origin && url.pathname === expected.pathname && /^\?v=[a-zA-Z\d._-]+$/.test(url.search)) expected.search = url.search;
      return expected;
    }
    const script = asset('js/app/68-smart-learning-sandbox.js', source);
    const style = asset('css/smart-learning-sandbox.css', document.querySelector('link[href*="css/smart-learning-sandbox.css"]')?.href);
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), n => n.toString(16).padStart(2, '0')).join('');
    const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; " +
      "script-src 'nonce-" + nonce + "'; style-src 'unsafe-inline' " + style.origin + style.pathname;
    return '<!doctype html><html class="slw-framed" lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="' + policy + '"><meta name="referrer" content="no-referrer">' +
      '<link rel="stylesheet" href="' + style.href + '"></head><body><script nonce="' + nonce + '" src="' + script.href + '"></script></body></html>';
  }

  function brief(widget) {
    const model = compile(widget);
    if (!model) return '';
    const lines = [model.spec.title];
    for (const g of model.groups.values()) {
      const condition = g.tests.length ? '（仅当 ' + g.tests.map(t => t.k + '=' + t.v).join(' 且 ') + '）' : '';
      lines.push(g.name + ' (' + g.kind + ') ' + (g.label === g.name ? '' : g.label + ' ') +
        g.choices.map(value => caption(g, value)).join(' / ') + condition);
    }
    function locations(item) {
      if (item.attrs?.['data-board']) {
        lines.push(item.attrs['data-board'] + ' · 左上为 (0,0)，右下为 (100,100)');
        for (const n of item.children) if (n.tag) lines.push(textOf(n) + ' (' + n.attrs['data-x'] + ',' + n.attrs['data-y'] + ')');
      }
      for (const child of item.children || []) if (child.tag) locations(child);
    }
    locations(model.root);
    lines.push(textOf(model.root).replace(/\s+/g, ' '));
    return lines.join('\n').slice(0, 8000);
  }

  function current(v) {
    if (!v || v !== session || !v.host.isConnected || !smartLearningScopeCurrent(v.scope)) return null;
    const latest = smartLearningGetActiveActivity();
    if (latest?.status !== 'active' || latest.id !== v.id || (latest.goalKey || '') !== v.goal ||
      JSON.stringify(latest.widget) !== v.schema) return null;
    return latest;
  }

  function answer(activity) {
    if (!activity?.widget) return '';
    if (activity.status !== 'active' && activity.draft) return clean(activity.draft, 24000).trim();
    const model = compile(activity.widget);
    if (!model) return '';
    const live = session && session.id === activity.id && (activity.goalKey || '') === session.goal &&
      session.schema === JSON.stringify(activity.widget) && activity.status === 'active' && current(session);
    const state = live ? session.state : activity.widgetState;
    if (state?.manual != null) return clean(state.manual, 4000).trim();
    return response(model, normalize(model, state));
  }

  // A route or a choice alone cannot demonstrate language production.
  // Check the normalized answer, so a hidden follow-up cannot count as writing.
  function hasWriting(activity, planning, accepts = text => !!text?.trim()) {
    const model = compile(activity.widget);
    if (!model) return false;
    const state = activity.widgetState;
    if (state?.manual != null) return accepts(state.manual);
    const { answers } = normalize(model, state);
    return [...model.groups.values()].some(g => ['text', 'textarea'].includes(g.kind) &&
      (planning || accepts(answers[g.name])));
  }

  function flush() {
    const v = session, latest = current(v);
    if (!latest || !v.dirty) return latest;
    clearTimeout(v.timer);
    latest.widgetState = v.state;
    latest.draft = v.manual ? v.state.manual.trim() : response(v.model, v.state);
    setSetting('smartLearningActiveActivity', latest);
    v.dirty = false;
    return latest;
  }

  function dispose() {
    const v = session;
    if (!v) return;
    flush();
    session = null;
    clearTimeout(v.timer); clearTimeout(v.startup);
    v.port?.close();
    v.host.remove();
  }

  function render(activity, card) {
    if (activity?.status !== 'active') {
      if (session && session.id === activity?.id) dispose();
      if (activity?.draft) card.append(element('div', 'slw-review', clean(activity.draft, 24000)));
      return;
    }
    dispose();
    const model = compile(activity.widget);
    if (!model) { card.append(element('p', 'slw-note', '这份互动练习无法打开，请换一道练习。')); return; }
    const host = element('section', 'slw-sheet');
    const title = element('div', 'slw-title', model.spec.title);
    const message = element('p', 'slw-note', '正在打开互动练习…');
    message.setAttribute('role', 'status');
    const preview = element('details', 'slw-preview');
    const result = element('div', 'slw-review');
    preview.append(element('summary', '', '查看本次作答'), result);
    const frame = element('iframe', 'slw-frame');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', model.spec.title);
    const v = session = {
      id: activity.id, goal: activity.goalKey || '', scope: smartLearningRequestScope(), schema: JSON.stringify(activity.widget),
      model, state: normalize(model, activity.widgetState), host, port: null, ready: false, dirty: false
    };
    const updatePreview = () => {
      result.textContent = response(model, v.state);
      preview.hidden = !result.textContent;
    };
    const changed = () => {
      v.dirty = true;
      clearTimeout(v.timer);
      v.timer = setTimeout(() => { if (session === v) flush(); }, 200);
    };
    const fallback = () => {
      if (session !== v || v.ready || v.manual) return;
      v.port?.close(); frame.remove(); preview.remove();
      message.hidden = false;
      message.textContent = '互动区暂时无法打开，可以按题面用文字作答。';
      const input = v.manual = element('textarea', 'slw-write');
      input.maxLength = 4000;
      input.setAttribute('aria-label', model.spec.answerLabel);
      input.placeholder = model.spec.answerLabel;
      input.value = clean(activity.widgetState?.manual, 4000) || response(model, v.state);
      v.state = { manual: input.value };
      input.addEventListener('input', () => {
        if (!current(v)) return;
        v.state = { manual: clean(input.value, 4000) };
        changed();
      });
      host.append(element('div', 'slw-review', brief(activity.widget)), input);
    };
    updatePreview();
    host.append(title, message, preview);
    card.append(host);
    if (typeof activity.widgetState?.manual === 'string') { fallback(); return; }
    try {
      frame.addEventListener('load', () => {
        if (!current(v) || v.manual || v.port) return;
        try {
          const channel = new MessageChannel();
          v.port = channel.port1;
          v.port.onmessage = ({ data }) => {
            if (!current(v) || v.manual || !data) return;
            if (data.type === 'ready') {
              v.ready = true; message.hidden = true; clearTimeout(v.startup);
            } else if (v.ready && data.type === 'resize' && Number.isFinite(data.height)) {
              frame.style.height = Math.ceil(Math.max(84, Math.min(980, data.height))) + 'px';
            } else if (v.ready && data.type === 'answer' && data.state?.answers && typeof data.state.answers === 'object') {
              const next = normalize(model, data.state);
              if (JSON.stringify(next).length > 18000 || response(model, next).length > 24000) return;
              v.state = next;
              updatePreview();
              changed();
            }
          };
          const computed = window.getComputedStyle?.(host), palette = {};
          for (const [k, prop] of Object.entries({ accent: '--primary', surface: '--surface', line: '--border', text: '--text', subtle: '--text2' })) {
            palette[k] = computed?.getPropertyValue(prop)?.trim();
          }
          // Opaque sandbox origins have no usable targetOrigin. Transfer only
          // to this iframe's own window. Further messages use the port alone.
          frame.contentWindow.postMessage({ type: 'slw-open', widget: model.spec, state: v.state, palette }, '*', [channel.port2]);
        } catch { fallback(); }
      }, { once: true });
      frame.srcdoc = frameSource();
      v.startup = setTimeout(fallback, 7000);
      host.insertBefore(frame, preview);
    } catch { fallback(); }
  }

  function inputs(activity) {
    const model = compile(activity?.widget);
    if (!model || activity.widgetState?.manual != null) return null;
    return normalize(model, activity.widgetState).answers;
  }

  return { spec: raw => compile(raw)?.spec || null, brief, answer, inputs, hasWriting, render, flush, dispose };
})();

function smartLearningWidgetSpec(rawWidget) { return smartLearningWidget.spec(rawWidget); }
function smartLearningWidgetBrief(widget) { return smartLearningWidget.brief(widget); }
function smartLearningRenderWidget(activity, card) { return smartLearningWidget.render(activity, card); }
function smartLearningWidgetInputs(activity) { return smartLearningWidget.inputs(activity); }
function smartLearningWidgetAnswer(activity) { return smartLearningWidget.answer(activity); }
function smartLearningWidgetHasWriting(activity, planning, accepts) { return smartLearningWidget.hasWriting(activity, planning, accepts); }
function smartLearningFlushWidget() { return smartLearningWidget.flush(); }
function smartLearningDisposeWidget() { smartLearningWidget.dispose(); }
