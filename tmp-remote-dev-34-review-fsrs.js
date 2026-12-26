/* ============================================================
   AI 英语对话教练 — 网页 FSRS 复习适配
   由 js/app.js 拆分而来（native scheduler review integration）。
   ============================================================ */

function nativeSchedulerStorageLabel(health) {
  return health && health.storage_mode === 'sqlite-user-sharded'
    ? 'FAME 分片调度器'
    : '本地调度器';
}

function webReviewQueueCounts(cards) {
  return (Array.isArray(cards) ? cards : []).reduce((counts, card) => {
    const state = String(card && (card.state_name || card.state) || '').toLowerCase();
    if (state === 'new') counts.new++;
    else if (state === 'learning' || state === 'relearning' || state === 'learn') counts.learn++;
    else if (state === 'review') counts.review++;
    return counts;
  }, { new: 0, learn: 0, review: 0 });
}

function webReviewQueueKind(cardData) {
  if (!cardData) return null;
  const stateName = String(cardData.state_name || cardData.state || '').toLowerCase();
  if (stateName === 'new') return 'new';
  if (stateName === 'learning' || stateName === 'relearning' || stateName === 'learn') return 'learn';
  if (stateName === 'review') return 'review';
  const queue = cardData.queue;
  if (queue === 0) return 'new';
  if (queue === 1 || queue === 3 || queue === 4) return 'learn';
  if (queue === 2) return 'review';
  if (queue !== undefined && queue !== null) return null;
  return ({ 0: 'new', 1: 'learn', 2: 'review', 3: 'learn' })[cardData.type] || null;
}

function webReviewNativeCardData(card) {
  if (!card || typeof card !== 'object') return null;
  return {
    ...card,
    cardId: card.cardId || card.card_id || card.id,
    modelName: card.modelName || card.model_name || card.model || '',
    deckName: card.deckName || card.deck_name || card.deck || '',
    fields: card.fields || {}
  };
}

function webReviewNativeEventId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'review-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

async function webReviewCommitNative(rating) {
  const st = webReviewState;
  if (!st || st.committing || !st.native || st.nativeReviewed[st.cardId]) return;
  const card = st.nativeCards[st.nativeIndex];
  if (!card || (!card.id && !card.cardId)) {
    toastMsg('这张卡缺少调度器 ID，无法提交评分');
    return;
  }
  const cardId = card.id || card.cardId;
  st.committing = true;
  const labels = { 1: '重来', 2: '困难', 3: '良好', 4: '简单' };
  try {
    let pending = st.nativePendingEvent;
    if (!pending || pending.cardId !== cardId || pending.rating !== rating) {
      pending = st.nativePendingEvent = { cardId, rating, eventId: webReviewNativeEventId() };
    }
    const payload = { rating, event_id: pending.eventId };
    const version = card.expected_version ?? card.version ?? card.card_version;
    if (version !== undefined && version !== null) payload.expected_version = version;
    await nativeSchedulerAnswer(cardId, payload);
    st.nativeReviewed[cardId] = { rating, label: labels[rating] || '已记录' };
    if (st.judgedCorrect === true || (st.selfGraded && rating >= 3)) st.correct++;
    if (st.queueStats) {
      const kind = webReviewQueueKind(card) || (String(card.state_name || card.state || '').toLowerCase() === 'new' ? 'new' : 'review');
      st.queueStats[kind] = Math.max(0, (st.queueStats[kind] || 0) - 1);
    }
    if (st.quiz && st.quiz.type === 'recall') {
      const promoted = webReviewVocabRecord(st.quiz.word, rating);
      if (promoted) toastMsg('🎯 「' + st.quiz.word + '」已熟练，以后改为看中文默写英文');
    }
    st.nativePendingEvent = null;
    st.committing = false;
    fetchNextWebReviewCard();
  } catch (e) {
    st.committing = false;
    dbg('NATIVE_SCHEDULER_ANSWER', e.message);
    const modal = document.getElementById('ankiReviewModal');
    const res = modal && modal.querySelector('#wrResult');
    if (res) {
      res.innerHTML = `<div style="padding:12px;border:1px solid #ef4444;border-radius:8px;color:var(--red)">评分未提交：${esc(e.message || e)} <button id="wrRetryNative" style="margin-left:8px">重试</button></div>`;
      res.querySelector('#wrRetryNative').addEventListener('click', () => webReviewCommitNative(rating));
    } else if (modal) {
      modal.insertAdjacentHTML('beforeend', '<div id="wrResult" style="color:var(--red);padding:8px">评分未提交：' + esc(e.message || e) + '</div>');
    }
  }
}
