import { Npc, WORLD, stageById } from '../content/world';
import { GameState } from '../simulation/state';
import type { FeedbackRecord } from '../services/feedback';
import type { StageFeedback } from '../services/journey';
import '../feedback.css';

export type Hud = {
  root: HTMLElement;
  update(state: GameState, nearby?: Npc): void;
  openDialogue(npc: Npc, send: (text: string) => Promise<void>): void;
  refreshFeedback(records: readonly FeedbackRecord[], retry?: (id: string) => void | Promise<void>): void;
  refreshSummaries(summaries: readonly StageFeedback[], retry?: (id: string) => void | Promise<void>): void;
  resetDialogue(): void;
  setFeedbackStatus(text: string): void;
};

export function createHud(root: HTMLElement): Hud {
  root.innerHTML = `
    <div class="wg-shell">
      <canvas id="wg-canvas" aria-label="Bellweather 3D harbor"></canvas>
      <a class="wg-back" id="wg-back" href="/">English app ↗</a>
      <div class="wg-objective"><span id="wg-stage-title">${WORLD.title}</span><strong id="wg-stage-objective">${WORLD.objective}</strong><small id="wg-nearby">Explore the harbor</small></div>
      <aside class="wg-panel" aria-live="polite"><div class="wg-brand">BELLWEATHER <span>THE QUIET TIDE</span></div><div class="wg-panel-title" id="wg-speaker">NO ONE NEARBY</div><div class="wg-transcript" id="wg-transcript">Walk to a resident to begin a conversation.</div><form id="wg-form" hidden><textarea id="wg-input" rows="3" maxlength="1200" aria-label="Talk message" aria-keyshortcuts="Enter Control+Shift+Enter" title="Enter to send · Ctrl+Shift+Enter for a new line" enterkeyhint="send" placeholder="Ask what you need to know..."></textarea><button class="wg-newline" id="wg-newline" type="button" aria-label="Insert line break" title="Insert line break">↵</button><button type="submit">Send <span>↗</span></button></form></aside>
      <div class="wg-controls"><button data-mode="2d" aria-label="2D view">2D</button><button class="active" data-mode="3d" aria-label="3D view">3D</button><button id="wg-journal" aria-label="Open clue log">Clue Log <b id="wg-clue-count">0</b></button><button id="wg-feedback-toggle" aria-controls="wg-feedback-panel" aria-expanded="false">Feedback <b id="wg-feedback-count">0</b></button><button id="wg-translate-toggle" aria-pressed="false" aria-label="Toggle selection translation">A 文</button><button id="wg-layout-open" aria-label="Control layout settings">Controls</button></div>
      <dialog class="wg-layout" id="wg-layout-panel" aria-labelledby="wg-layout-title"><form method="dialog"><header><h2 id="wg-layout-title">Control layout</h2><button aria-label="Close control layout">Close</button></header><label>Transparency <output id="wg-opacity-value">82%</output><input id="wg-opacity" type="range" min="35" max="100" value="82"></label><label>Size <output id="wg-size-value">100%</output><input id="wg-size" type="range" min="80" max="125" value="100"></label><label>Position<select id="wg-position"><option value="left-bottom">Left · bottom</option><option value="right-bottom">Right · bottom</option><option value="left-top">Left · top</option><option value="right-top">Right · top</option></select></label><button id="wg-layout-save" value="save">Save layout</button></form></dialog>
      <aside class="wg-feedback" id="wg-feedback-panel" aria-labelledby="wg-feedback-title" hidden><header id="wg-feedback-header"><div><small>YOUR FIELD NOTES</small><h2 id="wg-feedback-title">English feedback</h2></div><div class="wg-feedback-actions"><button id="wg-feedback-mini" aria-label="Make feedback a small window" aria-pressed="false">Small</button><button id="wg-feedback-close" aria-label="Close English feedback">Close</button></div></header><p class="wg-feedback-intro">Your spoken English, scored and coached separately from the conversation.</p><p id="wg-feedback-service-status" role="status" hidden></p><section id="wg-feedback-summaries" aria-label="Chapter English reports" hidden></section><p id="wg-feedback-empty">Your English replies will appear here.</p><ol id="wg-feedback-list"></ol></aside>
      <aside id="wg-translate-tip" class="wg-translate-tip" aria-label="划词操作" hidden>
        <button id="wg-translate-close" aria-label="Close translation">×</button>
        <strong id="wg-translate-word"></strong>
        <div><button id="wg-translate-run">划词翻译</button> <button id="wg-vocab-add">加入生词本</button></div>
        <span id="wg-vocab-status" role="status"></span><span id="wg-translate-result" role="status"></span>
      </aside>
      <dialog class="wg-journal" id="wg-journal-panel" aria-labelledby="wg-journal-title"><header><h2 id="wg-journal-title">Clue Log</h2><button id="wg-journal-close" aria-label="Close clue log">Close</button></header><p class="wg-journal-empty" id="wg-journal-empty">No clues recorded.</p><ol id="wg-clue-list" hidden></ol></dialog>
      <button class="wg-interact" id="wg-interact" hidden>Talk <kbd>E</kbd></button><div class="wg-key-hint">WASD move · E talk · J clues · F feedback · 2/3 view · drag to look</div>
      <div class="wg-touch" id="wg-stick" role="slider" aria-label="Move with thumbstick" aria-valuemin="-1" aria-valuemax="1" aria-valuetext="Centered"><div class="wg-stick-ring"><div id="wg-stick-knob" class="wg-stick-knob"></div></div></div>
    </div>`;
  const shell = root.querySelector<HTMLElement>('.wg-shell')!;
  const layoutPanel = root.querySelector<HTMLDialogElement>('#wg-layout-panel')!;
  const layoutDefaults = { opacity: 82, size: 100, position: 'left-bottom' };
  let layout = { ...layoutDefaults };
  try {
    const saved = JSON.parse(localStorage.getItem('bellweather:control-layout') || 'null');
    if (saved && Number.isFinite(saved.opacity) && Number.isFinite(saved.size) && ['left-bottom', 'right-bottom', 'left-top', 'right-top'].includes(saved.position)) layout = saved;
  } catch { /* Optional control preference. */ }
  const applyLayout = () => {
    shell.style.setProperty('--wg-control-opacity', String(layout.opacity / 100));
    shell.style.setProperty('--wg-control-scale', String(layout.size / 100));
    shell.dataset.controlsPosition = layout.position;
  };
  applyLayout();
  root.querySelector<HTMLButtonElement>('#wg-layout-open')!.addEventListener('click', () => {
    root.querySelector<HTMLInputElement>('#wg-opacity')!.value = String(layout.opacity);
    root.querySelector<HTMLInputElement>('#wg-size')!.value = String(layout.size);
    root.querySelector<HTMLSelectElement>('#wg-position')!.value = layout.position;
    layoutPanel.showModal();
  });
  const updateLayout = () => {
    layout.opacity = Number(root.querySelector<HTMLInputElement>('#wg-opacity')!.value);
    layout.size = Number(root.querySelector<HTMLInputElement>('#wg-size')!.value);
    layout.position = root.querySelector<HTMLSelectElement>('#wg-position')!.value;
    root.querySelector<HTMLOutputElement>('#wg-opacity-value')!.value = `${layout.opacity}%`;
    root.querySelector<HTMLOutputElement>('#wg-size-value')!.value = `${layout.size}%`;
    applyLayout();
  };
  for (const id of ['#wg-opacity', '#wg-size', '#wg-position']) root.querySelector(id)!.addEventListener('input', updateLayout);
  root.querySelector<HTMLButtonElement>('#wg-layout-save')!.addEventListener('click', () => {
    updateLayout();
    try { localStorage.setItem('bellweather:control-layout', JSON.stringify(layout)); } catch { /* Keep the current layout for this session. */ }
  });
  const nearby = root.querySelector<HTMLElement>('#wg-nearby')!;
  const speaker = root.querySelector<HTMLElement>('#wg-speaker')!;
  const transcript = root.querySelector<HTMLElement>('#wg-transcript')!;
  const form = root.querySelector<HTMLFormElement>('#wg-form')!;
  const input = root.querySelector<HTMLTextAreaElement>('#wg-input')!;
  const sendButton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const newlineButton = root.querySelector<HTMLButtonElement>('#wg-newline')!;
  const interact = root.querySelector<HTMLButtonElement>('#wg-interact')!;
  const journal = root.querySelector<HTMLDialogElement>('#wg-journal-panel')!;
  const clueList = root.querySelector<HTMLOListElement>('#wg-clue-list')!;
  const clueEmpty = root.querySelector<HTMLElement>('#wg-journal-empty')!;
  const feedbackPanel = root.querySelector<HTMLElement>('#wg-feedback-panel')!;
  const feedbackToggle = root.querySelector<HTMLButtonElement>('#wg-feedback-toggle')!;
  const feedbackList = root.querySelector<HTMLOListElement>('#wg-feedback-list')!;
  const feedbackHeader = root.querySelector<HTMLElement>('#wg-feedback-header')!;
  const miniButton = root.querySelector<HTMLButtonElement>('#wg-feedback-mini')!;
  miniButton.addEventListener('click', () => {
    const compact = feedbackPanel.classList.toggle('is-compact');
    miniButton.setAttribute('aria-pressed', String(compact));
    miniButton.textContent = compact ? 'Expand' : 'Small';
    miniButton.setAttribute('aria-label', compact ? 'Expand feedback window' : 'Make feedback a small window');
  });
  let drag: { x: number; y: number; left: number; top: number } | undefined;
  feedbackHeader.addEventListener('pointerdown', event => {
    if ((event.target as HTMLElement).closest('button')) return;
    const rect = feedbackPanel.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    feedbackHeader.setPointerCapture(event.pointerId);
  });
  feedbackHeader.addEventListener('pointermove', event => {
    if (!drag) return;
    feedbackPanel.style.left = `${Math.max(8, Math.min(innerWidth - feedbackPanel.offsetWidth - 8, drag.left + event.clientX - drag.x))}px`;
    feedbackPanel.style.top = `${Math.max(8, Math.min(innerHeight - 70, drag.top + event.clientY - drag.y))}px`;
    feedbackPanel.style.right = 'auto'; feedbackPanel.style.bottom = 'auto';
  });
  const stopDrag = () => { drag = undefined; };
  feedbackHeader.addEventListener('pointerup', stopDrag);
  feedbackHeader.addEventListener('pointercancel', stopDrag);
  const setFeedbackOpen = (open: boolean) => {
    feedbackPanel.hidden = !open;
    feedbackToggle.setAttribute('aria-expanded', String(open));
    if (open) feedbackList.lastElementChild?.scrollIntoView({ block: 'nearest' });
  };
  feedbackToggle.addEventListener('click', () => setFeedbackOpen(feedbackPanel.hidden));
  root.querySelector<HTMLButtonElement>('#wg-feedback-close')!.addEventListener('click', () => setFeedbackOpen(false));
  feedbackPanel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { setFeedbackOpen(false); feedbackToggle.focus(); }
  });
  root.querySelector<HTMLButtonElement>('#wg-journal')!.addEventListener('click', () => journal.showModal());
  root.querySelector<HTMLButtonElement>('#wg-journal-close')!.addEventListener('click', () => journal.close());
  journal.addEventListener('click', (event) => { if (event.target === journal) journal.close(); });
  let lastNearby: string | undefined;
  let lastStage = '';
  let lastClues: string[] | undefined;
  let lastFeedback = '';
  let lastSummaries = '';
  let sending = false;
  const insertNewline = () => {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText('\n', start, end, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  };
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    if (event.ctrlKey && event.shiftKey) {
      event.preventDefault();
      insertNewline();
      return;
    }
    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (!sending && !sendButton.disabled) form.requestSubmit();
  });
  newlineButton.addEventListener('pointerdown', event => event.preventDefault());
  newlineButton.addEventListener('click', insertNewline);
  const update = (state: GameState, npc?: Npc) => {
    if (lastStage !== state.currentStage) {
      const stage = stageById(state.currentStage);
      root.querySelector('#wg-stage-title')!.textContent = stage.title;
      root.querySelector('#wg-stage-objective')!.textContent = stage.objective;
      lastStage = state.currentStage;
    }
    if (npc?.id !== lastNearby) {
      nearby.textContent = npc ? `Within talking distance · ${npc.name}` : 'Walk to a resident to begin a conversation';
      // Brief golden flash signals a newly-detected nearby resident.
      if (npc) { nearby.classList.remove('wg-nearby-enter'); void nearby.offsetWidth; nearby.classList.add('wg-nearby-enter'); }
      else nearby.classList.remove('wg-nearby-enter');
      // A streamed speaker must not change merely because the player walks away.
      if (form.hidden) speaker.textContent = npc ? npc.name.toUpperCase() : 'NO ONE NEARBY';
      interact.hidden = !npc;
      lastNearby = npc?.id;
    }
    if (state.clues !== lastClues) {
      root.querySelector('#wg-clue-count')!.textContent = String(state.clues.length);
      clueList.replaceChildren(...state.clues.map((clue) => { const item = document.createElement('li'); item.textContent = clue; return item; }));
      clueList.hidden = state.clues.length === 0;
      clueEmpty.hidden = state.clues.length > 0;
      lastClues = state.clues;
    }
  };
  const openDialogue = (npc: Npc, send: (text: string) => Promise<void>) => {
    if (sending) return;
    speaker.textContent = npc.name.toUpperCase();
    transcript.textContent = `${npc.name} is listening.`;
    form.hidden = false; input.focus();
    form.onsubmit = async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || sending) return;
      sending = true; sendButton.disabled = true; input.disabled = true;
      input.value = ''; transcript.textContent = '…';
      try { await send(text); }
      catch (error) {
        const message = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
          ? error.message : 'The connection was interrupted. You can try speaking again.';
        transcript.textContent = message;
        input.value = text;
      }
      finally { sending = false; sendButton.disabled = false; input.disabled = false; }
    };
  };
  const refreshFeedback = (records: readonly FeedbackRecord[], retry?: (id: string) => void | Promise<void>) => {
    const signature = JSON.stringify(records);
    if (signature === lastFeedback) return;
    lastFeedback = signature;
    const readyCount = records.filter((record) => record.status === 'ready').length;
    root.querySelector('#wg-feedback-count')!.textContent = `${readyCount}/${records.length}`;
    feedbackToggle.setAttribute('aria-label', `English feedback, ${readyCount} ready of ${records.length} replies`);
    root.querySelector<HTMLElement>('#wg-feedback-empty')!.hidden = records.length > 0;
    const focusedId = document.activeElement instanceof HTMLButtonElement ? document.activeElement.dataset.feedbackRetry : undefined;
    feedbackList.replaceChildren(...records.map((record) => {
      const item = document.createElement('li');
      const meta = document.createElement('small');
      meta.className = 'wg-feedback-meta';
      meta.textContent = `${record.npcName} · ${new Date(record.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${record.archived ? ' · saved on this device' : ''}`;
      const original = document.createElement('blockquote'); original.textContent = record.text;
      const feedback = document.createElement('p');
      const scoreMatch = record.status === 'ready' ? record.feedback?.match(/^\s*SCORE:\s*(10|[1-9])\/10\s*/i) : null;
      if (scoreMatch) {
        const score = document.createElement('strong'); score.className = 'wg-feedback-score'; score.textContent = `${scoreMatch[1]}/10`;
        item.append(meta, score, original);
      }
      feedback.textContent = record.status === 'ready' ? (record.feedback || '').replace(/^\s*SCORE:\s*(10|[1-9])\/10\s*/i, '').trim()
        : record.status === 'retry' ? 'Connection interrupted. Retrying quietly…'
        : record.status === 'failed' ? record.error || 'Feedback is unavailable.'
        : 'Preparing your feedback…';
      feedback.className = record.status === 'ready' ? 'wg-feedback-result' : 'wg-feedback-status';
      item.append(meta, original, feedback);
      if (record.status === 'failed' && !record.archived && retry) {
        const button = document.createElement('button');
        button.textContent = 'Retry feedback'; button.dataset.feedbackRetry = record.id;
        button.addEventListener('click', async () => { button.disabled = true; try { await retry(record.id); } finally { button.disabled = false; } }); item.append(button);
      }
      return item;
    }));
    if (focusedId) feedbackList.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      if (button.dataset.feedbackRetry === focusedId) button.focus({ preventScroll: true });
    });
  };
  const refreshSummaries = (summaries: readonly StageFeedback[], retry?: (id: string) => void | Promise<void>) => {
    const signature = JSON.stringify(summaries);
    if (signature === lastSummaries) return;
    lastSummaries = signature;
    const panel = root.querySelector<HTMLElement>('#wg-feedback-summaries')!;
    const opened = new Set([...panel.querySelectorAll<HTMLDetailsElement>('details[open]')].map(item => item.dataset.summaryId));
    panel.hidden = summaries.length === 0;
    panel.replaceChildren(...summaries.map((item, index) => {
      const detail = document.createElement('details'); detail.className = 'wg-feedback-summary';
      detail.dataset.summaryId = item.id || `${item.stageId}:${index}`;
      detail.open = opened.has(detail.dataset.summaryId);
      const title = document.createElement('summary');
      title.textContent = `${stageById(item.stageId).name} · English report`;
      const text = document.createElement('p');
      text.textContent = item.status === 'ready' ? item.text || 'Your chapter report is ready.'
        : item.status === 'failed' ? 'This chapter report could not be prepared. Your individual feedback remains available below.'
        : `Preparing a report from your chapter conversations${item.pendingCount ? ` · ${item.pendingCount} notes still processing` : ''}…`;
      detail.append(title, text);
      if (item.status === 'failed' && item.id && retry) {
        const button = document.createElement('button'); button.textContent = 'Retry chapter report';
        button.addEventListener('click', async () => { button.disabled = true; try { await retry(item.id!); } finally { button.disabled = false; } }); detail.append(button);
      }
      return detail;
    }));
  };
  const resetDialogue = () => {
    form.hidden = true; form.onsubmit = null; input.value = '';
    transcript.textContent = 'Walk to a resident to begin a conversation.';
    speaker.textContent = 'NO ONE NEARBY'; lastNearby = undefined;
  };
  const setFeedbackStatus = (text: string) => {
    const status = root.querySelector<HTMLElement>('#wg-feedback-service-status')!;
    status.textContent = text; status.hidden = !text;
  };
  return { root, update, openDialogue, refreshFeedback, refreshSummaries, resetDialogue, setFeedbackStatus };
}
