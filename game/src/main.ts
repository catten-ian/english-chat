import './styles.css';
import { WORLD, type StageId } from './content/world';
import { createState, movePlayer, nearestNpc, saveState } from './simulation/state';
import { createRenderer } from './render/renderer';
import { createHud } from './ui/hud';
import { createChapterPanel } from './ui/chapter';
import { chapterError, createJourneyApi, GameApiError, providerError, type ChapterQuiz, type Journey } from './services/journey';
import { mergeArchivedFeedback, readArchivedFeedback } from './services/feedback';
import { createNpcStreamReader } from './services/npc-stream';
import { movementFromScreen } from './simulation/input';
import { MovementTrail } from './services/movement-trail';
import { extractTranslationText } from './translation-response';

const root = document.querySelector<HTMLElement>('#game-root')!;
const accountId = localStorage.getItem('ai_en_user') || sessionStorage.getItem('ai_en_user') || 'guest';
const archivedFeedback = readArchivedFeedback(accountId);
const state = createState(accountId);
if (new URLSearchParams(location.search).get('view') === '2d') state.mode = '2d';
const hud = createHud(root);
const canvas = root.querySelector<HTMLCanvasElement>('#wg-canvas')!;
const renderer = createRenderer(canvas);
const keys = new Set<string>();
const stick = { x: 0, y: 0 };
let last = performance.now(), syncElapsed = 0, saveElapsed = 0, frameId = 0;
let disposed = false, loadingJourney = false, journeyReady = false;
let moveRequest: Promise<boolean> | undefined;
const movementTrail = new MovementTrail(state.player);
let movementEpoch = 0, movementRecovering = false;
let moveController: AbortController | undefined;
let conversationRequest: AbortController | undefined;
let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
const feedbackRetries = new Set<string>();
let journey: Journey | undefined;
let currentQuiz: ChapterQuiz | undefined;
const token = localStorage.getItem('ai_en_token') || sessionStorage.getItem('ai_en_token') || '';
const headers = () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) });
const providerSettings = () => {
  try {
    const settings = JSON.parse(localStorage.getItem('ai_en_settings_backup') || '{}') as Record<string, string>;
    return { provider: settings.llmProvider || 'aihub8', model: settings.llmTextModel || undefined };
  } catch { return { provider: 'aihub8' }; }
};
const releaseVersion = new URLSearchParams(location.search).get('version') || '';
const apiBase = location.pathname.startsWith('/english-beta/') || releaseVersion.startsWith('beta') ? '/api-beta' : location.pathname.startsWith('/english-dev/') || releaseVersion.startsWith('dev') ? '/api-dev' : '';
const backLink = root.querySelector<HTMLAnchorElement>('#wg-back')!;
const grimoireCover = location.hash === '#grimoire' ? document.querySelector<HTMLElement>('#grimoire') : null;
const grimoireStart = performance.now();
let grimoireRevealed = false;
const reduceGrimoireMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
backLink.href = apiBase === '/api-beta' ? '/english/?version=beta' : apiBase === '/api-dev' ? '/english/?version=dev' : '/';
if (location.hash === '#grimoire') {
  let returnPath = '';
  try { returnPath = sessionStorage.getItem('beta_grimoire_return') || ''; } catch { /* Follow the regular back link. */ }
  if (returnPath.startsWith('/english-beta/') || returnPath === '/?version=beta' || /^\/english\/?\?version=beta$/.test(returnPath)) {
    const saved = new URL(returnPath, location.origin);
    if (saved.origin === location.origin) backLink.href = saved.href;
  }
  backLink.hash = 'grimoire-return';
  backLink.textContent = '返回魔法书';
  if (grimoireCover) backLink.addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || reduceGrimoireMotion()) return;
    event.preventDefault();
    if (grimoireCover.dataset.state === 'return') return;
    grimoireCover.querySelector('p')!.textContent = '墨迹正在收回…';
    grimoireCover.dataset.state = 'return';
    let target = backLink.href;
    const navigate = () => {
      if (!target) return;
      location.assign(target);
      target = '';
    };
    grimoireCover.addEventListener('animationend', navigate, { once: true });
    setTimeout(navigate, 1100);
  });
}
const api = createJourneyApi({ apiBase, headers, provider: providerSettings });
const showFeedback = (feedback: Journey['feedback']) => {
  hud.refreshFeedback(mergeArchivedFeedback(feedback.records, archivedFeedback), retryFeedback);
  hud.refreshSummaries(feedback.summaries, retryFeedback);
};
showFeedback({ records: [], summaries: [] });
const chapter = createChapterPanel(root, {
  start: () => { void startQuiz(); },
  answer: (index, choice) => { void answerQuiz(index, choice); },
  settle: () => { void settleChapter(); },
  switchStage: stageId => { void switchChapter(stageId); },
  refresh: () => { void refreshJourney(true); }
});
const feedbackIsOpen = () => !root.querySelector<HTMLElement>('#wg-feedback-panel')!.hidden;
const paused = () => Boolean(root.querySelector('dialog[open]')) || feedbackIsOpen() || loadingJourney || movementRecovering || Boolean(token && !movementTrail.canWalk) || Boolean(conversationRequest) || Boolean(token && !journeyReady);

function setMode(mode: typeof state.mode) {
  state.mode = mode; renderer.setMode(mode);
  root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button => {
    button.classList.toggle('active', button.dataset.mode === mode);
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
}
canvas.addEventListener('world-game-renderer-fallback', () => setMode('2d'));
function updateNearby() {
  state.nearbyNpc = nearestNpc(state, WORLD.npcs)?.id;
  hud.update(state, state.nearbyNpc ? WORLD.npcs.find(npc => npc.id === state.nearbyNpc) : undefined);
}
function applyJourney(next: Journey, reposition = false) {
  const changedStage = state.currentStage !== next.stageId;
  journey = next; journeyReady = true;
  state.currentStage = next.stageId;
  state.activeNpcIds = [...(next.stages.find(stage => stage.id === next.stageId)?.npcs || [])];
  state.clues = next.evidence.filter(item => item.stageId === next.stageId).map(item => `${item.text} — ${WORLD.npcs.find(npc => npc.id === item.source)?.name || item.source}`);
  if (reposition || changedStage) {
    state.player = { ...next.position }; movementTrail.reset(next.position); movementEpoch++; moveController?.abort(); keys.clear();
    state.activeNpc = undefined; state.nearbyNpc = undefined;
    hud.resetDialogue();
  }
  if (changedStage) currentQuiz = undefined;
  chapter.update(next);
  showFeedback(next.feedback);
  updateNearby();
}
async function refreshJourney(reposition = false) {
  if (!token) { chapter.error('Sign in from the English app, then return to load your saved journey.'); return; }
  if (loadingJourney || disposed) return;
  loadingJourney = true;
  try { if (reposition && moveRequest) await moveRequest; applyJourney(await api.load(), reposition); movementRecovering = false; chapter.idle(); }
  catch (error) { chapter.error(chapterError(error)); }
  finally { loadingJourney = false; }
}
async function pollFeedback() {
  if (disposed || !token) return;
  try {
    const feedback = await api.feedback();
    if (disposed) return;
    showFeedback(feedback);
    if (journey) journey.feedback = feedback;
  } catch { /* Durable workers continue while the player reconnects. */ }
  finally { if (!disposed) feedbackTimer = setTimeout(() => { void pollFeedback(); }, document.hidden ? 15000 : 4000); }
}
async function retryFeedback(id: string) {
  if (feedbackRetries.has(id)) return;
  feedbackRetries.add(id);
  try { showFeedback(await api.retryFeedback(id)); hud.setFeedbackStatus(''); }
  catch (error) {
    if (error instanceof GameApiError && error.status === 409) {
      try {
        const feedback = await api.feedback(); showFeedback(feedback);
        const record = feedback.records.find(item => item.id === id) || feedback.summaries.find(item => item.id === id);
        hud.setFeedbackStatus(record && record.status !== 'failed' ? 'This note is already queued or ready. Its latest status is shown below.' : 'This note cannot be retried right now. Its latest saved status is shown below.');
        return;
      } catch { /* Keep the saved note and offer a later recovery. */ }
    }
    hud.setFeedbackStatus(error instanceof GameApiError && error.status === 401
      ? 'Sign in from the English app to retry feedback.'
      : error instanceof GameApiError && providerError(error.status, error.detail)
        || 'The feedback service could not be reached. Your saved note is still available; retry when the connection returns.');
  } finally { feedbackRetries.delete(id); }
}
async function startQuiz() {
  chapter.busy('Gathering your chapter questions…');
  try {
    currentQuiz = await api.questions(state.currentStage);
    chapter.showQuiz(currentQuiz);
  } catch (error) { chapter.error(chapterError(error)); }
}
async function recoverQuiz(error: unknown): Promise<boolean> {
  if (!(error instanceof GameApiError) || error.status !== 409) return false;
  const refreshed = error.detail.error === 'quiz_refreshed';
  // Retire an explicitly invalidated ID even if the following reload fails.
  // Recovery reads saved progress only; it never starts another paid assembly.
  if (refreshed) { currentQuiz = undefined; chapter.clearQuiz(); }
  try {
    const saved = await api.load(); applyJourney(saved); currentQuiz = saved.quiz;
    if (saved.quiz) chapter.showQuiz(saved.quiz);
    else chapter.clearQuiz();
    if (refreshed) chapter.error(chapterError(error));
    return refreshed || Boolean(saved.quiz);
  } catch {
    if (refreshed) { chapter.error(chapterError(error)); return true; }
    return false;
  }
}
async function answerQuiz(index: number, choice: number) {
  if (!currentQuiz) return;
  chapter.busy('Checking your conclusion…');
  try {
    const result = await api.answer(currentQuiz.quizId, index, choice);
    currentQuiz.answers[index] = result;
    chapter.showQuiz(currentQuiz);
  } catch (error) {
    // If a response was lost after the server accepted it, resume the same saved
    // quiz instead of submitting a second answer or silently starting over.
    if (await recoverQuiz(error)) return;
    chapter.error(chapterError(error));
  }
}
async function settleChapter() {
  if (!currentQuiz) return;
  chapter.busy('Recording your investigation…');
  try {
    const result = await api.settle(currentQuiz.quizId);
    currentQuiz = undefined;
    try { applyJourney(await api.load()); }
    catch { /* The settlement itself is authoritative; a lost refresh must not hide it. */ }
    chapter.showSettlement(result);
  } catch (error) { if (!await recoverQuiz(error)) chapter.error(chapterError(error)); }
}
async function switchChapter(stageId: StageId) {
  if (conversationRequest || loadingJourney) return;
  loadingJourney = true; keys.clear(); chapter.busy('Opening your next chapter…');
  try {
    if (moveRequest) await moveRequest;
    applyJourney(await api.switchStage(stageId), true);
    currentQuiz = undefined; chapter.idle();
  } catch (error) { chapter.error(chapterError(error)); }
  finally { loadingJourney = false; }
}
function interact() {
  const npc = nearestNpc(state, WORLD.npcs); if (!npc || paused()) return;
  state.activeNpc = npc.id;
  hud.openDialogue(npc, async text => {
    const line = root.querySelector<HTMLElement>('#wg-transcript')!;
    if (!token) throw new Error('Sign in from the English app, then return here.');
    if (nearestNpc(state, [npc])?.id !== npc.id) throw new Error(`Walk back to ${npc.name} to continue speaking.`);
    keys.clear();
    if (moveRequest) await moveRequest;
    if (!await syncPosition()) throw new Error('Your position could not be confirmed. Wait a moment, then try again.');
    if (nearestNpc(state, [npc])?.id !== npc.id) throw new Error(`Walk back to ${npc.name} to continue speaking.`);
    const controller = new AbortController(); conversationRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 90000);
    let partialAnswer = '';
    try {
      const response = await fetch(`${apiBase}/api/world-game/npc`, {
        method: 'POST', headers: headers(), signal: controller.signal,
        body: JSON.stringify({ stageId: state.currentStage, npcId: npc.id, text, turnId: crypto.randomUUID(), ...providerSettings() })
      });
      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(providerError(response.status, detail) || (response.status === 401 ? 'Sign in from the English app, then return here.' : response.status === 429 ? 'The harbor line or your call allowance is busy. Wait a moment, then try again.' : 'The harbor line was interrupted. Your saved notes are unchanged; please try again.'));
      }
      const reader = response.body.getReader(), decoder = new TextDecoder();
      const stream = createNpcStreamReader(text => { partialAnswer = text; line.textContent = text; });
      while (true) {
        const { done, value } = await reader.read();
        if (done) { stream.push(decoder.decode()); break; }
        stream.push(decoder.decode(value, { stream: true }));
      }
      const result = stream.finish();
      if (!result.complete) throw new Error(result.text ? `${result.text}\n\nThis reply was interrupted and was not recorded as evidence. You can ask again.` : 'The connection ended before the resident could answer. You can ask again.');
      // Evidence and English jobs are awarded by the server only after a real
      // successful turn. They are never inferred from text or client keywords.
      await refreshJourney().catch(() => undefined);
    } catch (error) {
      const errorMessage = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
        ? error.message : 'The connection was interrupted. You can try speaking again.';
      const message = partialAnswer.trim()
        ? `${partialAnswer}\n\nThis reply was interrupted and was not recorded as evidence. You can ask again.`
        : errorMessage;
      line.textContent = message;
      throw new Error(message);
    } finally {
      clearTimeout(timeout); if (conversationRequest === controller) conversationRequest = undefined;
      // Even a rejected NPC provider call can have a durable learner-feedback job.
      if (!disposed) { try { showFeedback(await api.feedback()); } catch { /* Scheduled polling will reconcile later. */ } }
    }
  });
}
root.querySelector<HTMLButtonElement>('#wg-interact')!.addEventListener('click', interact);
root.querySelector<HTMLButtonElement>('#wg-interact')!.title = 'Talk (E)';
window.addEventListener('keydown', event => {
  const target = event.target as HTMLElement;
  if (feedbackIsOpen()) { if (event.key === 'Escape') root.querySelector<HTMLButtonElement>('#wg-feedback-close')!.click(); return; }
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName) || paused()) return;
  const shortcut = event.key.toLowerCase();
  if (!event.repeat && shortcut === 'j') root.querySelector<HTMLButtonElement>('#wg-journal')!.click();
  if (!event.repeat && shortcut === 'f') root.querySelector<HTMLButtonElement>('#wg-feedback-toggle')!.click();
  if (!event.repeat && shortcut === '2') setMode('2d');
  if (!event.repeat && shortcut === '3') setMode('3d');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.preventDefault();
  keys.add(shortcut);
  if (shortcut === 'e' && !event.repeat) { event.preventDefault(); interact(); }
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
root.addEventListener('focusin', event => { if ((event.target as HTMLElement)?.closest('#wg-feedback-panel, #wg-input, dialog')) keys.clear(); });
root.addEventListener('click', event => { if ((event.target as HTMLElement)?.closest('#wg-journal, #wg-journal-close, #wg-feedback-toggle, #wg-feedback-close, #wg-chapter-toggle')) keys.clear(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) keys.clear(); });
root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode as typeof state.mode)));
const stickRoot = root.querySelector<HTMLElement>('#wg-stick');
const stickKnob = root.querySelector<HTMLElement>('#wg-stick-knob');
const updateStick = (event: PointerEvent) => {
  if (!stickRoot || !stickKnob) return;
  const rect = stickRoot.getBoundingClientRect();
  const radius = Math.min(rect.width, rect.height) * .34;
  const dx = event.clientX - (rect.left + rect.width / 2), dy = event.clientY - (rect.top + rect.height / 2);
  const length = Math.hypot(dx, dy), scale = length > radius ? radius / length : 1;
  stick.x = dx * scale / radius; stick.y = dy * scale / radius;
  stickKnob.style.transform = `translate(${stick.x * radius}px, ${stick.y * radius}px)`;
  stickRoot.setAttribute('aria-valuetext', `Horizontal ${stick.x.toFixed(1)}, vertical ${stick.y.toFixed(1)}`);
};
stickRoot?.addEventListener('pointerdown', event => { event.preventDefault(); if (paused()) return; stickRoot.setPointerCapture(event.pointerId); updateStick(event); });
stickRoot?.addEventListener('pointermove', event => { if (stickRoot.hasPointerCapture(event.pointerId)) updateStick(event); });
const releaseStick = () => { stick.x = 0; stick.y = 0; if (stickKnob) stickKnob.style.transform = ''; stickRoot?.setAttribute('aria-valuetext', 'Centered'); };
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stickRoot?.addEventListener(name, releaseStick);

let cameraPointer: { id: number; x: number; y: number } | undefined;
let selectionTranslationEnabled = false;
try { selectionTranslationEnabled = localStorage.getItem('bellweather:selection-translation') === 'true'; } catch { /* Optional browser preference. */ }
const translateToggle = root.querySelector<HTMLButtonElement>('#wg-translate-toggle')!;
const translateTip = root.querySelector<HTMLElement>('#wg-translate-tip')!;
const lookupButton = root.querySelector<HTMLButtonElement>('#wg-translate-run')!;
const vocabButton = root.querySelector<HTMLButtonElement>('#wg-vocab-add')!;
const gameShell = root.querySelector<HTMLElement>('.wg-shell')!;
const talkInput = root.querySelector<HTMLTextAreaElement>('#wg-input')!;
talkInput?.addEventListener('focus', () => gameShell?.classList.add('is-typing'));
talkInput?.addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== talkInput) gameShell?.classList.remove('is-typing');
}, 120));
translateToggle?.setAttribute('aria-pressed', String(selectionTranslationEnabled));
translateToggle?.classList.toggle('active', selectionTranslationEnabled);
translateToggle?.addEventListener('click', () => {
  selectionTranslationEnabled = !selectionTranslationEnabled;
  translateToggle.setAttribute('aria-pressed', String(selectionTranslationEnabled));
  translateToggle.classList.toggle('active', selectionTranslationEnabled);
  try { localStorage.setItem('bellweather:selection-translation', String(selectionTranslationEnabled)); } catch { /* Keep the preference for this page. */ }
  if (translateTip) translateTip.hidden = true;
});
root.querySelector<HTMLButtonElement>('#wg-translate-close')?.addEventListener('click', () => { if (translateTip) translateTip.hidden = true; });
root.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' && (event.target as HTMLElement).closest('button, textarea, input, dialog, aside')) return;
  if (event.target instanceof HTMLCanvasElement) cameraPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
root.addEventListener('pointermove', event => {
  if (!cameraPointer || cameraPointer.id !== event.pointerId) return;
  const dx = event.clientX - cameraPointer.x, dy = event.clientY - cameraPointer.y;
  cameraPointer.x = event.clientX; cameraPointer.y = event.clientY;
  renderer.rotateCamera(-dx * .006, dy * .004);
});
const releaseCamera = (event: PointerEvent) => { if (cameraPointer?.id === event.pointerId) cameraPointer = undefined; };
root.addEventListener('pointerup', releaseCamera); root.addEventListener('pointercancel', releaseCamera);
let selectionTimer: ReturnType<typeof setTimeout> | undefined;
let translationSequence = 0;
const showSelectionActions = (target: EventTarget | null) => {
  if (!selectionTranslationEnabled || (target instanceof HTMLElement && target.closest('button, textarea, input, dialog:not(#wg-journal-panel), #wg-feedback-panel, #wg-translate-tip, .wg-controls, .wg-touch'))) return;
  const selection = window.getSelection(), text = selection?.toString().trim() || '';
  if (!text || text.length > 80 || !/[A-Za-z]/.test(text)) return;
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (!range || !root.contains(range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)) return;
  const sequence = ++translationSequence;
  const selectedWords = text.split(/\s+/).filter(Boolean).length;
  const mode = /[.!?;:]/.test(text) || selectedWords > 5 ? 'sentence' : selectedWords > 1 ? 'phrase' : 'word';
  const contextElement = range.commonAncestorContainer instanceof Element
    ? range.commonAncestorContainer.closest('p, li, blockquote')
    : range.commonAncestorContainer.parentElement?.closest('p, li, blockquote');
  const context = contextElement?.textContent?.trim().slice(0, 320) || '';
  const journal = root.querySelector<HTMLDialogElement>('#wg-journal-panel');
  const parent = journal?.open ? journal : gameShell;
  if (translateTip.parentElement !== parent) parent.append(translateTip);
  root.querySelector('#wg-translate-word')!.textContent = text;
  root.querySelector('#wg-translate-result')!.textContent = '';
  const status = root.querySelector('#wg-vocab-status')!;
  status.textContent = '';
  translateTip.hidden = false;
  vocabButton.disabled = lookupButton.disabled = false;
  vocabButton.onclick = async () => {
    vocabButton.disabled = true;
    try {
      const response = await fetch(apiBase + '/api/vocabulary/add', {
        method:'POST', headers:headers(), body:JSON.stringify({word:text,context})
      });
      if (!response.ok) throw new Error();
      const saved = await response.json();
      if (sequence === translationSequence) status.textContent = (saved.added ? '已加入生词本 · ' : '已有生词 · ') + saved.word;
    } catch {
      if (sequence === translationSequence) {
        status.textContent = '未能保存，请检查登录状态后重试。';
        vocabButton.disabled = false;
      }
    }
  };
  lookupButton.onclick = () => {
    lookupButton.disabled = true;
    root.querySelector('#wg-translate-result')!.textContent = `Looking up ${mode}…`;
    lookupSelection(sequence, text, mode, context).finally(() => {
      if (sequence === translationSequence) lookupButton.disabled = false;
    });
  };
};
function lookupSelection(sequence:number, text:string, mode:string, context:string) {
  return fetch(`${apiBase}/api/proxy/chat`, { method: 'POST', headers: headers(), body: JSON.stringify({ ...providerSettings(), messages: [
    { role: 'system', content: `You are the English selection tutor inside a story game. The selected text is a ${mode}; answer in Chinese, tailored to this exact selection. Be useful but compact and never invent context. Return plain text with line breaks, no markdown tables. For a word: give lemma, IPA, part of speech, numbered core senses with the context-relevant sense first, one natural bilingual example, two useful collocations, and a brief distinction from a near-synonym when valuable. For a phrase: give phrase type and whole-phrase meaning, explain important component roles, give one bilingual example and two related collocations. For a sentence: give a natural Chinese translation, explain clause structure and key grammar, then explain only the important vocabulary and phrases. Do not list every token. Context: ${context || '(not available)'}` },
    { role: 'user', content: `Selected ${mode}: ${text}${context ? `\nSurrounding sentence: ${context}` : ''}` }
  ], temperature: 0.2, max_tokens: 1800 }) }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Translation unavailable');
    const answer = extractTranslationText(data);
    if (!answer) throw new Error('Translation unavailable');
    if (sequence === translationSequence) root.querySelector('#wg-translate-result')!.textContent = answer.trim();
  }).catch(() => { if (sequence === translationSequence) root.querySelector('#wg-translate-result')!.textContent = 'Translation is unavailable right now.'; });
};
document.addEventListener('selectionchange', () => {
  if (!selectionTranslationEnabled) return;
  if (selectionTimer !== undefined) clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : undefined;
    const anchor = range?.commonAncestorContainer;
    showSelectionActions(anchor instanceof Element ? anchor : anchor?.parentElement || null);
  }, 250);
});
function syncPosition(): Promise<boolean> {
  if (!token || !journeyReady || disposed) return Promise.resolve(false);
  if (moveRequest) return moveRequest;
  if (!movementRecovering && !movementTrail.pending) return Promise.resolve(true);
  const sentStage = state.currentStage, epoch = movementEpoch;
  const batch = movementTrail.take();
  const controller = new AbortController(); moveController = controller;
  const timeout = setTimeout(() => controller.abort(), 10000);
  const recover = async () => {
    if (disposed || epoch !== movementEpoch) return;
    movementRecovering = true; keys.clear(); movementTrail.reset(state.player);
    try { const saved = await api.load(); if (!disposed && epoch === movementEpoch) { applyJourney(saved, true); movementRecovering = false; } }
    catch { /* Pause walking; the next sync retries authoritative recovery. */ }
  };
  const request = (async () => {
    try {
      if (movementRecovering) { await recover(); return false; }
      const response = await fetch(`${apiBase}/api/world-game/move`, { method: 'POST', headers: headers(), signal: controller.signal, body: JSON.stringify({ stageId: sentStage, ...batch }) });
      if (disposed || epoch !== movementEpoch) return false;
      if (!response.ok) { await recover(); return false; }
      const result = await response.json();
      if (result.position?.x !== batch.position.x || result.position?.z !== batch.position.z) { await recover(); return false; }
      // New microsteps collected while fetch was in flight remain queued.
      return true;
    } catch { await recover(); return false; }
    finally { clearTimeout(timeout); if (moveController === controller) moveController = undefined; moveRequest = undefined; }
  })();
  moveRequest = request;
  return request;
}
function frame(now: number) {
  if (disposed) return;
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  let dx = 0, dz = 0;
  if (!document.hidden && !paused()) {
    if (keys.has('w') || keys.has('arrowup') || keys.has('up')) dz -= 1;
    if (keys.has('s') || keys.has('arrowdown') || keys.has('down')) dz += 1;
    if (keys.has('a') || keys.has('arrowleft') || keys.has('left')) dx -= 1;
    if (keys.has('d') || keys.has('arrowright') || keys.has('right')) dx += 1;
    dx += stick.x; dz += stick.y;
  }
  const movement = movementFromScreen(state.mode, dx, dz, renderer.cameraYaw?.() ?? 0);
  movePlayer(state, movement.x, movement.z, dt, token && journeyReady ? point => movementTrail.append(point) : undefined); syncElapsed += dt; saveElapsed += dt;
  if (syncElapsed >= .5) { syncElapsed = 0; if (!loadingJourney) void syncPosition(); }
  updateNearby(); renderer.render(state, dt);
  if (grimoireCover && !grimoireRevealed) {
    // First draw happens underneath the cover. Allow a live 2D map on a
    // slow device rather than holding the user behind loading indefinitely.
    const drawn = state.mode === '2d' || canvas.dataset.renderer === 'webgl3d' || now - grimoireStart > 2600;
    if (drawn) {
      grimoireRevealed = true;
      requestAnimationFrame(() => {
        if (grimoireCover.dataset.state === 'return') return;
        grimoireCover.dataset.state = reduceGrimoireMotion() ? 'done' : 'reveal';
        if (grimoireCover.dataset.state === 'reveal') {
          const hide = () => { if (grimoireCover.dataset.state === 'reveal') grimoireCover.dataset.state = 'done'; };
          grimoireCover.addEventListener('animationend', hide, { once: true });
          setTimeout(hide, 700);
        }
      });
    }
  }
  if (saveElapsed >= .5) { saveElapsed = 0; saveState(state, accountId); }
  frameId = requestAnimationFrame(frame);
}
setMode(state.mode);
if (token) { void refreshJourney(true); void pollFeedback(); }
frameId = requestAnimationFrame(frame);
window.addEventListener('pageshow', event => {
  if (event.persisted && grimoireCover?.dataset.state === 'return') grimoireCover.dataset.state = 'done';
});
window.addEventListener('pagehide', event => {
  saveState(state, accountId); if (event.persisted) return;
  disposed = true; cancelAnimationFrame(frameId); conversationRequest?.abort(); api.dispose();
  movementEpoch++; moveController?.abort(); movementTrail.reset(state.player);
  if (feedbackTimer !== undefined) clearTimeout(feedbackTimer);
  renderer.dispose();
});
