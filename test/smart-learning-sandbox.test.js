'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const source = fs.readFileSync(path.resolve(__dirname, '../js/app/68-smart-learning-sandbox.js'), 'utf8');
function api(args = {}) {
  return vm.runInNewContext(source + '\n;({spec:smartLearningWidgetSpec,brief:smartLearningWidgetBrief,render:smartLearningRenderWidget,' +
    'answer:smartLearningWidgetAnswer,flush:smartLearningFlushWidget,dispose:smartLearningDisposeWidget})', args);
}
const { spec, answer, brief } = api();
const itinerary = '<div data-board="route" data-mode="path" aria-label="路线"><span data-x="10" data-y="80">车站</span>' +
  '<span data-x="85" data-y="20">学校</span></div><output data-for="route"></output>';
const decision = '<button name="choice" value="yes">同意</button><button name="choice" value="no">反对</button>' +
  '<section data-if="choice=yes"><label>理由<textarea name="why"></textarea></label></section>';
const sentence = '<button name="line" data-mode="append">I</button><button name="line" data-mode="append">agree</button>' +
  '<button name="line" data-mode="undo">撤销</button><output data-for="line"></output>';
const simple = { html: '<label>理由<input type="text" name="why"></label>' };

test('自创互动只接受有限标签、属性、样式和规则，不执行导师的程序', () => {
  const raw = { title: ' 组句 ', html: '<form>' + sentence + '</form>', css: 'form {display:grid;grid-template-columns:repeat(2, 1fr);gap:10px;}',
    answerLabel: '你组成的句子', score: 10, widgetState: { answers: { line: ['I'] } } };
  const w = spec(raw);
  assert.equal(w.title, '组句');
  assert.equal(w.answerLabel, '你组成的句子');
  assert.equal(w.score, undefined);
  assert.equal(w.widgetState, undefined);
  assert.equal(answer({ widget: w }), '');
  assert.deepEqual(spec(w), w);
  for (const text of ['<script>return 1</script>', '<a href="https://example.org">link</a>', '<img>', '<iframe></iframe>',
    '<input type="file" name="file">', '<input name="constructor">', '<input name="bad" onclick="a">',
    '<input type="hidden" name="score">', '<textarea name="text">预填</textarea>', '<form action="/api"></form>',
    '<output data-for="absent"></output>', '<div style="background:url(https://example.org)"></div>', '<div>']) {
    assert.equal(spec({ html: simple.html + text }), null, text);
  }
  for (const script of ['window.alert(1)', '[{"on":"choice","submit":true}]', { on: 'choice' }, [{ on: 'missing', hide: 'why' }]]) {
    assert.equal(spec({ ...simple, script }), null);
  }
  for (const css of ['@import "site.css";', '.x{background:url(abc)}', 'div{position:fixed}', 'div{color:red} <script>']) {
    assert.equal(spec({ ...simple, css }), null);
  }
  assert.equal(spec({ html: '<p>没有作答控件</p>' }), null);
  assert.equal(spec({ html: simple.html + ' '.repeat(12000) }), null);
  assert.equal(spec({ html: '<div>'.repeat(30) + simple.html + '</div>'.repeat(30) }), null);
  assert.equal(spec({ html: '<section data-if="why=foo">' + simple.html + '</section>' }), null);
});

test('只收集当前可见分支、允许的选项和有效坐标，按原序保留重复的词', () => {
  const widget = spec({ html: decision + itinerary + sentence });
  const respond = answers => answer({ widget, widgetState: { answers, submit: true, score: 10 } });
  assert.equal(respond({ choice: 'unknown', why: 'ignored', route: [[200, 0]], line: ['bad'], hidden: 'ignored' }), '');
  assert.equal(respond({ choice: 'no', why: 'ignored' }), '我的作答\nchoice · no（反对）');
  const text = respond({ choice: 'yes', why: '理由一', route: [[10, 80], [85, 20]], line: ['I', 'I', 'agree'] });
  assert.match(text, /理由 · 理由一/);
  assert.match(text, /路线 · \(10, 80\) → \(85, 20\)/);
  assert.match(text, /line · I I agree/);
  assert.match(brief(widget), /学校 \(85,20\)/);
  assert.doesNotMatch(brief(widget), /data-board|<span|<textarea/);
});

// Exercise the real parent + frame runtime in separate, memory-only documents.
// Simulate native port delivery explicitly. CSP enforcement is browser QA.
function harness(t, raw = simple, options = {}) {
  const { document, Event } = parseHTML('<html><head><link href="css/smart-learning-sandbox.css?v=abcd"></head><body><article></article></body></html>');
  const mount = 'https://school.example/english-beta/';
  Object.defineProperties(document, {
    baseURI: { value: mount }, currentScript: { value: { src: mount + 'js/app/68-smart-learning-sandbox.js?v=bcd2' } }
  });
  const scope = { owner: 'A', goal: 'English', revision: 1 };
  const parent = { location: { href: mount, origin: 'https://school.example' } };
  parent.parent = parent;
  const activity = { id: 'a1', status: 'active', goalKey: scope.goal, widget: spec(raw), answer: 'SECRET_REFERENCE' };
  assert.ok(activity.widget);
  let writes = 0, port, frameDocument, sent;
  const active = structuredClone(activity);
  const card = document.querySelector('article');
  class MessageChannel {
    constructor() {
      const receiver = this.port1 = { close() { receiver.closed = true; } };
      port = this.port2 = { postMessage(data) { receiver.onmessage({ data: structuredClone(data) }); } };
    }
  }
  const ui = api({
    document, window: parent, URL, crypto: options.fail ? undefined : crypto, MessageChannel, setTimeout, clearTimeout,
    smartLearningRequestScope() { return { ...scope }; },
    smartLearningScopeCurrent(value) { return Object.keys(scope).every(k => value[k] === scope[k]); },
    smartLearningGetActiveActivity() { return structuredClone(active); },
    setSetting(k, v) { assert.equal(k, 'smartLearningActiveActivity'); writes++; Object.assign(active, structuredClone(v)); }
  });
  t.after(() => ui.dispose());
  function mountSheet() {
    ui.render(structuredClone(active), card);
    const frame = card.querySelector('iframe');
    if (!frame) return;
    const doc = frameDocument = parseHTML('<html><head></head><body></body></html>').document;
    let onOpen;
    const win = {
      parent, location: { href: 'about:srcdoc' },
      addEventListener(type, fn) { if (type === 'message') onOpen = fn; },
      removeEventListener() {},
      postMessage(data, origin, ports) {
        sent = data;
        assert.equal(origin, '*');
        onOpen({ data: structuredClone(data), ports, source: parent });
      }
    };
    api({ window: win, document: doc });
    Object.defineProperty(frame, 'contentWindow', { value: win });
    frame.dispatchEvent(new Event('load'));
    assert.equal(card.querySelector('.slw-note').hidden, true);
    return frame;
  }
  const frame = mountSheet();
  function send(el, type, values = {}) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, values);
    el.dispatchEvent(event);
  }
  return { frame, card, ui, active, scope, mountSheet, send, sent, get doc() { return frameDocument; },
    get port() { return port; }, get writes() { return writes; } };
}

test('子目录资源随入口版本加载，隔离页不接收参考答案、账户或父页面源代码', t => {
  const h = harness(t, { html: '<p>唯一题面 &lt;span&gt;</p>' + simple.html });
  assert.equal(h.frame.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(h.frame.getAttribute('referrerpolicy'), 'no-referrer');
  assert.match(h.frame.srcdoc, /default-src 'none'.*form-action 'none'.*connect-src 'none'.*worker-src 'none'/);
  assert.match(h.frame.srcdoc, /school\.example\/english-beta\/js\/app\/68-smart-learning-sandbox\.js\?v=bcd2/);
  assert.match(h.frame.srcdoc, /school\.example\/english-beta\/css\/smart-learning-sandbox\.css\?v=abcd/);
  assert.doesNotMatch(h.frame.srcdoc, /唯一题面|SECRET_REFERENCE/);
  assert.doesNotMatch(JSON.stringify(h.sent), /owner|goalKey|SECRET_REFERENCE/);
  assert.equal(h.doc.querySelector('#slw-root p').textContent, '唯一题面 <span>');
  assert.equal(h.doc.querySelector('#slw-root span'), null);
  assert.equal(h.ui.answer(h.active), '');
  const box = h.doc.querySelector('input');
  box.value = 'I agree.';
  h.send(box, 'input');
  assert.match(h.ui.answer(h.active), /I agree\./);
  assert.equal(h.writes, 0);
  h.ui.flush();
  assert.equal(h.active.widgetState.answers.why, 'I agree.');
  assert.equal(h.active.status, 'active');
  assert.match(h.active.draft, /I agree\./);
  h.ui.dispose();
  assert.equal(h.card.querySelector('iframe'), null);
  h.mountSheet();
  assert.equal(h.doc.querySelector('input').value, 'I agree.');
});

test('多步选择与组句可撤销，改选后清空无关的理由', t => {
  const h = harness(t, { html: decision + sentence });
  const [yes, no, first, second, undo] = h.doc.querySelectorAll('button');
  const panel = h.doc.querySelector('section'), why = h.doc.querySelector('textarea');
  assert.equal(panel.hidden, true);
  yes.click();
  assert.equal(panel.hidden, false);
  why.value = 'We have time.'; h.send(why, 'input');
  assert.match(h.ui.answer(h.active), /We have time/);
  no.click();
  assert.equal(panel.hidden, true);
  assert.equal(why.value, '');
  assert.doesNotMatch(h.ui.answer(h.active), /We have time/);
  first.click(); second.click(); second.click();
  assert.equal(h.doc.querySelector('output').textContent, 'I agree agree');
  undo.click();
  assert.equal(h.doc.querySelector('output').textContent, 'I agree');
  h.ui.flush();
  assert.deepEqual(h.active.widgetState.answers.line, ['I', 'agree']);
  assert.equal(h.active.widgetState.answers.choice, 'no');
  assert.equal(h.active.widgetState.answers.why, undefined);
});

test('紧凑组句自动补齐显示和撤销，多选取消后嵌套分支不带旧答案', t => {
  const h = harness(t, { html: '<button name="tags" data-mode="toggle" value="letter">信件</button>' +
    '<button name="tags" data-mode="toggle" value="message">短信</button>' +
    '<section hidden data-if="tags=letter"><button name="tone" value="polite">礼貌</button>' +
    '<div data-if="tone=polite"><button name="opening" data-mode="append">Dear</button>' +
    '<button name="opening" data-mode="append">Chris,</button></div></section>' });
  const [letter, message, polite, first, second] = h.doc.querySelectorAll('button');
  message.click(); letter.click(); polite.click();
  assert.equal(h.doc.querySelector('section').hidden, false);
  first.click(); second.click();
  assert.equal(h.doc.querySelector('output').textContent, 'Dear Chris,');
  h.doc.querySelector('.slw-undo').click();
  assert.equal(h.doc.querySelector('output').textContent, 'Dear');
  letter.click(); h.ui.flush();
  assert.equal(h.doc.querySelector('section').hidden, true);
  assert.deepEqual(h.active.widgetState.answers, { tags: ['message'] });
  assert.doesNotMatch(h.ui.answer(h.active), /Dear|礼貌/);
});

test('单选、多选、下拉、数字与滑块只在真实交互后收集并携带选项含义', t => {
  const h = harness(t, { html: '<fieldset><legend>立场</legend><label><input type="radio" name="vote" value="A">赞成</label>' +
    '<label><input type="radio" name="vote" value="B">反对</label></fieldset>' +
    '<label><input type="checkbox" name="why" value="c">成本</label><label><input type="checkbox" name="why" value="t">时间</label>' +
    '<label>交通<select name="vehicle"><option>走路</option><option value="train">火车</option></select></label>' +
    '<label>时间<input type="number" name="time"></label><label>可能性<input type="range" min="0" max="10" value="2" name="chance"></label>' });
  const [yes, no, cost, time, hours, chance] = h.doc.querySelectorAll('input');
  assert.equal(h.ui.answer(h.active), '');
  assert.equal(yes.getAttribute('aria-label'), '赞成');
  assert.equal(no.getAttribute('aria-label'), '反对');
  no.checked = true; h.send(no, 'change');
  cost.checked = true; h.send(cost, 'change');
  time.checked = true; h.send(time, 'change');
  const select = h.doc.querySelector('select');
  assert.equal(select.value, '');
  select.options[2].selected = true; h.send(select, 'change');
  hours.value = '3'; h.send(hours, 'input');
  chance.value = '0'; h.send(chance, 'input');
  const result = h.ui.answer(h.active);
  assert.match(result, /立场 · B（反对）/);
  assert.match(result, /why · c（成本）、t（时间）/);
  assert.match(result, /交通 · train（火车）/);
  assert.match(result, /时间 · 3/);
  assert.match(result, /可能性 · 0/);
  cost.checked = false; h.send(cost, 'change');
  h.ui.flush();
  assert.deepEqual(h.active.widgetState.answers.why, ['t']);
  assert.match(h.ui.brief(h.active.widget), /A（赞成） \/ B（反对）/);
  h.ui.dispose(); h.mountSheet();
  assert.equal(h.doc.querySelector('select').value, 'train');
  assert.equal(h.doc.querySelectorAll('input')[1].checked, true);
});

test('声明式按钮切换场景，先前选择可继续查看，纯跳转不产生答案', t => {
  const h = harness(t, { html: '<section id="first"><button id="go">进入</button></section><div id="second" hidden>' + simple.html + '</div>',
    script: JSON.stringify([{ on: 'go', show: 'second', hide: 'first' }]) });
  assert.equal(h.doc.getElementById('w-second').hidden, true);
  h.doc.querySelector('button').click();
  assert.equal(h.doc.getElementById('w-second').hidden, false);
  assert.equal(h.doc.getElementById('w-first').hidden, true);
  h.ui.flush();
  assert.equal(h.ui.answer(h.active), '');
  h.ui.dispose();
  h.mountSheet();
  assert.equal(h.doc.getElementById('w-second').hidden, false);
});

test('路线可按坐标点击、用键盘精调并撤销，恢复时重绘原路径', t => {
  const h = harness(t, { html: itinerary });
  const stage = h.doc.querySelector('.slw-stage');
  stage.getBoundingClientRect = () => ({ left: 5, top: 10, width: 200, height: 100 });
  h.send(stage, 'click', { detail: 1, clientX: 25, clientY: 90 });
  h.send(stage, 'keydown', { key: 'ArrowRight' });
  h.send(stage, 'keydown', { key: 'ArrowUp', shiftKey: true });
  h.send(stage, 'click', { detail: 0 });
  assert.match(h.ui.answer(h.active), /\(10, 80\) → \(15, 79\)/);
  h.ui.flush(); h.ui.dispose(); h.mountSheet();
  assert.equal(h.doc.querySelectorAll('.slw-dot').length, 2);
  assert.equal(h.doc.querySelector('polyline').getAttribute('points'), '10,80 15,79');
  h.doc.querySelector('.slw-undo').click();
  assert.match(h.ui.answer(h.active), /\(10, 80\)$/);
  h.doc.querySelector('.slw-undo').click();
  assert.equal(h.ui.answer(h.active), '');
});

test('只接收当前活动的受限草稿，旧页面、切换账户或交卷后都不能再写', t => {
  const h = harness(t);
  const send = () => h.port.postMessage({ type: 'answer', state: { answers: { why: 'expected', score: '10' }, status: 'feedback' } });
  h.port.postMessage({ type: 'submit', score: 10 });
  h.ui.flush();
  assert.equal(h.writes, 0);
  send(); h.ui.flush();
  assert.equal(h.writes, 1);
  assert.deepEqual(h.active.widgetState, { answers: { why: 'expected' }, panels: {} });
  assert.equal(h.active.status, 'active');
  h.scope.owner = 'B'; send(); h.ui.flush();
  h.scope.owner = 'A'; h.scope.goal = 'Other'; send(); h.ui.flush();
  h.scope.goal = 'English'; h.active.id = 'other'; send(); h.ui.flush();
  h.active.id = 'a1'; h.active.status = 'submitted'; send(); h.ui.flush();
  h.active.status = 'active'; h.frame.parentNode.remove(); send(); h.ui.flush();
  h.ui.dispose(); send(); h.ui.flush();
  assert.equal(h.writes, 1);
  h.active.status = 'feedback'; h.active.draft = '<b>只读</b>';
  h.ui.render(h.active, h.card);
  assert.equal(h.card.querySelector('iframe'), null);
  assert.equal(h.card.querySelector('b'), null);
  assert.equal(h.card.textContent, '<b>只读</b>');
});

test('无法加载沙箱时保留手工作答并可恢复', t => {
  const h = harness(t, simple, { fail: true });
  assert.equal(h.card.querySelector('iframe'), null);
  const box = h.card.querySelector('textarea');
  box.value = 'Manual answer'; h.send(box, 'input');
  h.ui.flush();
  assert.deepEqual(h.active.widgetState, { manual: 'Manual answer' });
  h.ui.dispose(); h.mountSheet();
  assert.equal(h.card.querySelector('textarea').value, 'Manual answer');
});
