/* Review window lifecycle. Switching layout never rebuilds the question. */
function mountReviewWindow(session, shell, mode) {
  shell.className = 'wr-shell';
  shell.removeAttribute('style');
  shell.tabIndex = -1;
  const bar = document.createElement('header');
  bar.className = 'wr-bar';
  bar.innerHTML = `<strong>网页复习</strong><span class="wr-progress"></span>
    <button data-action="browse-review-cards">浏览卡片</button>
    <button class="wr-switch"></button>
    <button data-action="close-web-review" title="退出复习" aria-label="退出复习">
      <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><path d="M5 5L19 19M19 5L5 19"/></svg>
    </button>`;
  shell.prepend(bar);
  const toggle = bar.querySelector('.wr-switch');
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let position, drag;
  const place = () => {
    if (session.mode !== 'window') return;
    const x = innerWidth - shell.offsetWidth - 8;
    const y = innerHeight - shell.offsetHeight - 8;
    shell.style.left = Math.max(8, Math.min(x, position?.x ?? x - 16)) + 'px';
    shell.style.top = Math.max(8, Math.min(y, position?.y ?? 64)) + 'px';
  };
  session.shell = shell;
  session.setMode = value => {
    session.mode = value;
    shell.dataset.mode = value;
    shell.setAttribute('aria-modal', String(value === 'full'));
    shell.style.left = shell.style.top = '';
    toggle.textContent = value === 'full' ? '小窗' : '全屏';
    place();
    shell.focus({ preventScroll: true });
  };
  toggle.onclick = () => session.setMode(session.mode === 'full' ? 'window' : 'full');
  bar.onpointerdown = e => {
    if (session.mode !== 'window' || e.button || e.target.closest('button')) return;
    bar.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX - shell.offsetLeft, y: e.clientY - shell.offsetTop };
  };
  bar.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    position = { x: e.clientX - drag.x, y: e.clientY - drag.y };
    place();
  };
  bar.onlostpointercapture = () => { drag = null; };
  window.addEventListener('resize', place, options);
  document.addEventListener('visibilitychange', () => webReviewTrackVisibility(session), options);
  shell.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.isComposing) session.setMode('window');
    if (session.mode !== 'full' || e.key !== 'Tab') return;
    const controls = [...shell.querySelectorAll('button:enabled,input:enabled,textarea:enabled,summary')].filter(el => el.offsetWidth);
    const last = controls.at(-1), first = controls[0];
    if (e.shiftKey && [shell, first].includes(e.target)) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && e.target === last) { e.preventDefault(); first?.focus(); }
  }, options);
  const user = currentUser();
  window.addEventListener('app-auth-changed', () => {
    if (currentUser() !== user && webReviewState === session) closeWebReview();
  }, options);
  session.dispose = () => controller.abort();
  session.setMode(mode);
}

async function openReviewBrowser(showOptions = false) {
  if (document.getElementById('review-browser') || webReviewState?.committing) return;
  const owner = currentUser();
  const dialog = document.createElement('dialog');
  dialog.id = 'review-browser';
  dialog.textContent = '正在读取卡片…';
  document.body.appendChild(dialog);
  const session = webReviewState;
  if (session) { session.browsing = true; webReviewTrackVisibility(session); }
  let unmount;
  const onAuth = () => { if (owner !== currentUser()) dialog.close(); };
  window.addEventListener('app-auth-changed', onAuth);
  dialog.onclose = () => {
    window.removeEventListener('app-auth-changed', onAuth);
    unmount?.();
    dialog.remove();
    if (session) { session.browsing = false; webReviewTrackVisibility(session); }
  };
  dialog.showModal();
  try {
    const { mount } = await import('./cards/browser.js');
    if (!dialog.open || owner !== currentUser()) return dialog.close();
    const adapter = createAuthenticatedNativeSchedulerAdapter();
    const request = async (action, payload) => {
      if (owner !== currentUser()) throw Error('账户已切换，请重新打开');
      const result = await adapter[action](payload);
      if (owner !== currentUser()) throw Error('账户已切换，请重新打开');
      if (action === 'updateCard' && result.data?.note_id && session?.native && session === webReviewState) {
        for (const [i, card] of session.nativeCards.entries()) {
          if (card.note_id !== result.data.note_id) continue;
          Object.assign(card, { fields: result.data.fields, tags: result.data.tags, version: card.id === result.data.id ? result.data.version : card.version + 1 });
          if (i === session.nativeIndex && session.stage !== 'finished') showWebReviewQuestion(webReviewNativeCardData(card));
        }
      }
      if (action === 'suspendCard' && session?.native && session === webReviewState) {
        const card = session.nativeCards.find(card => card.id === result.data.id);
        if (card) Object.assign(card,result.data);
        if (card?.suspended && card.id === session.cardId) fetchNextWebReviewCard();
      }
      return result.data;
    };
    dialog.textContent = '';
    unmount = mount(dialog, request, safeReviewHTML, showOptions);
  } catch (error) {
    console.error('Card browser', error);
    dialog.textContent = '无法打开卡片浏览器，请检查应用是否构建完成。';
    const close = document.createElement('button');
    close.textContent = '关闭';
    close.onclick = () => dialog.close();
    dialog.appendChild(close);
  }
}

function webReviewStartResponseTimer(session) {
  const now = performance.now();
  session.responseTimer = { startedAt: now, hiddenMs: 0, hiddenAt: (document.hidden || session.browsing) ? now : null };
}

function webReviewTrackVisibility(session) {
  const timer = session.responseTimer;
  if (!timer) return;
  const now = performance.now();
  if ((document.hidden || session.browsing) && timer.hiddenAt === null) timer.hiddenAt = now;
  else if (!(document.hidden || session.browsing) && timer.hiddenAt !== null) {
    timer.hiddenMs += now - timer.hiddenAt;
    timer.hiddenAt = null;
  }
}

function webReviewResponseTimeMs(session) {
  const timer = session.responseTimer;
  if (!timer) return null;
  const now = performance.now();
  const hidden = timer.hiddenMs + (timer.hiddenAt === null ? 0 : now - timer.hiddenAt);
  return Math.max(0, Math.min(3600000, Math.round(now - timer.startedAt - hidden)));
}

function webReviewLoadInsights(session, sessionLimit) {
  const adapter = nativeSchedulerAdapter;
  const refresh = () => {
    if (webReviewState !== session) return;
    const target = document.querySelector('#ankiReviewModal .wr-study-insights');
    if (target) target.innerHTML = webReviewStudyInsights(session);
  };
  adapter.paceEstimate?.({ new_limit: sessionLimit }).then(result => {
    session.paceEstimate = result.data;
    refresh();
  }).catch(() => {});
  adapter.crossScenarioMastery?.({}).then(result => {
    session.masteryReport = Array.isArray(result.data)
      ? new Map(result.data.map(item => [item.concept_id, item])) : null;
    refresh();
  }).catch(() => {});
}


function webReviewPaceSeconds(pace, stats) {
  const review = (stats.learn + stats.review) * (pace?.review_seconds_per_card || pace?.average_response_seconds || 30);
  const fresh = stats.new * (pace?.new_seconds_per_card || (pace?.average_response_seconds || 30) * 3);
  return { fresh, review, total: fresh + review };
}

function webReviewPace(pace, stats) {
  if (!stats) return '';
  const time = s => s < 60 ? Math.ceil(s) + ' 秒' : Math.ceil(s / 60) + ' 分钟';
  const samples = Number(pace?.response_time_sample_count) || 0;
  const { fresh, review, total: seconds } = webReviewPaceSeconds(pace, stats);
  const source = samples ? '近 ' + samples + ' 次实测' : '按默认速度';
  return `<div class="wr-pace" title="新学按每张 3 次作答估算，实际用时随评分变化">
    <div><span>预计还需</span><strong>${time(seconds)}</strong><small>${source}</small></div>
    <div class="wr-time-track"><i style="width:${seconds ? review / seconds * 100 : 0}%"></i></div>
    <div class="wr-breakdown"><span>复习 ${time(review)}</span><span>新学 ${time(fresh)}</span></div>
  </div>`;
}

function webReviewStudyInsights(session) {
  if (!session.native) return '';
  const evidence = (session.cardTags || []).filter(t => t.startsWith('concept:'))
    .map(t => session.masteryReport?.get(t.slice(8))).filter(Boolean);
  const mastery = evidence.slice(0,1).map(item => `<span title="${esc((item.scenario_ids || []).join(' · '))}">${Number(item.scenario_count)} 个情景 · 历史通过率 ${Math.round(item.success_rate * 100)}%</span>`);
  const item = evidence[0];
  if (item?.successful_scenarios != null) {
    mastery[0] = '<span title="' + esc(item.scenario_ids.join(' · ')) + '">已通过 ' +
      Number(item.successful_scenarios) + ' / ' + Number(item.scenario_count) + ' 个情景 · 历史通过率 ' + Math.round(item.success_rate * 100) + '%</span>';
  }
  if (item?.abilities?.production && item.abilities.production.successes < item.abilities.production.attempts) {
    mastery.push('建议练习主动造句');
  }
  return webReviewPace(session.paceEstimate, session.queueStats) +
    (mastery.length ? '<div class="wr-evidence">' + mastery.join(' / ') + '</div>' : '');
}

function webReviewLoadSchedulePreview(session, cardId) {
  const timer = session.responseTimer;
  nativeSchedulerPreview({ card_id: cardId }).then(result => {
    if (webReviewState !== session || session.responseTimer !== timer) return;
    session.schedulePreview = result.data?.options || null;
    session.scheduleRevision = Number.isInteger(result.data?.schedule_revision) ? result.data.schedule_revision : null;
    document.querySelectorAll('#ankiReviewModal [data-wr-grade]').forEach(button => {
      const label = button.querySelector('.wr-grade-interval');
      if (label) label.textContent = webReviewGradeInterval(session.schedulePreview, button.dataset.wrGrade);
    });
  }).catch(() => {});
}

function webReviewGradeInterval(options, rating) {
  const due = options?.[({ 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' })[rating]]?.due_at;
  if (!due) return '';
  const delta = new Date(due).getTime() - Date.now();
  if (!Number.isFinite(delta)) return '';
  if (delta < 3600000) return Math.max(1, Math.round(delta / 60000)) + ' 分钟';
  if (delta < 86400000) return Math.max(1, Math.round(delta / 3600000)) + ' 小时';
  return Math.round(delta / 86400000) + ' 天';
}

// Insert blanks only into text, never into a tag or a CSS value. If formatting
// splits one blank across tags, use the plain-text question for that card.
function webReviewBlankParts(quiz) {
  const template = document.createElement('template');
  template.innerHTML = quiz.questionHtml;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (/_{2,}/.test(walker.currentNode.data)) nodes.push(walker.currentNode);
  for (const node of nodes) {
    node.replaceWith(...node.data.split(/(_{2,})/).map((text, i) =>
      i % 2 ? document.createComment('blank') : document.createTextNode(text)));
  }
  const parts = template.innerHTML.split('<!--blank-->');
  if (parts.length !== (quiz.stem.match(/_{2,}/g) || []).length + 1) return null;
  return parts.flatMap((part,i) => i ? ['__',part] : [part]);
}

// Rebuild only known inert markup from an inert template. Do not copy arbitrary
// attributes: even data-action has behavior in the legacy event dispatcher.
function safeReviewHTML(raw) {
  const source = document.createElement('template');
  source.innerHTML = String(raw ?? '');
  const output = document.createElement('div');
  const allowed = new Set('b strong i em u s strike del sub sup mark code pre span div br p ul ol li blockquote h1 h2 h3 h4 hr font table tr td th tbody thead tfoot ruby rt rp'.split(' '));
  const skip = new Set('script style iframe object embed svg math template noscript textarea title'.split(' '));
  const styles = ['color','background-color','font-weight','font-style','text-decoration','text-align','vertical-align','font-size','font-family'];
  const classes = /^(?:quiz-stem|quiz-options|quiz-option|option-text|letter|vocab-[a-z-]+)$/;
  function copy(parent, node, depth) {
    if (node.nodeType === 3) { parent.append(node.data); return; }
    if (node.nodeType !== 1 || skip.has(node.localName) || depth > 80) return;
    let target = parent;
    if (allowed.has(node.localName)) {
      target = document.createElement(node.localName);
      for (const cls of node.classList) if (classes.test(cls)) target.classList.add(cls);
      if (node.localName === 'font' && node.hasAttribute('color')) {
        target.setAttribute('color',node.getAttribute('color'));
      }
      for (const prop of styles) {
        const value = node.style?.getPropertyValue(prop);
        if (value && !/url|var\(|expression|[\\;]/i.test(value)) target.style.setProperty(prop,value);
      }
      parent.append(target);
    }
    for (const child of node.childNodes) copy(target,child,depth+1);
  }
  for (const child of source.content.childNodes) copy(output,child,0);
  return output.innerHTML;
}
