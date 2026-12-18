'use strict';

// Persistent JSON-lines calculator. Persistence and transactions remain in
// Python; this worker owns only the pinned FSRS-7 arithmetic.
const readline = require('node:readline');
const { DefaultScheduler, Rating, State } = require('ts-fsrs');

const schedulerPromise = DefaultScheduler({
  version: 'FSRS-7',
  desiredRetention: 0.9,
  enableShortTerm: true,
  enableFuzz: false,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  allowModelOverride: false,
  maximumInterval: 36500
});

function toNodeCard(card) {
  const state = Number(card.state || 0);
  return {
    state,
    scheduleStatus: state === 3 ? 'learning' : ['new', 'learning', 'review'][state] || 'new',
    dueAt: new Date(card.due_at),
    stabilityFast: Number(card.stability_fast ?? card.stability ?? 0),
    stability: Number(card.stability || 0),
    difficulty: Number(card.difficulty || 0),
    scheduledDays: Number(card.scheduled_days || 0),
    learningStep: Number(card.learning_step || 0),
    reps: Number(card.reps || 0),
    lapses: Number(card.lapses || 0),
    lastReviewAt: card.last_review_at ? new Date(card.last_review_at) : null,
    cardId: card.card_id || 'legacy-card'
  };
}

function fromNodeCard(card) {
  return {
    state: Number(card.state),
    due_at: card.dueAt.toISOString().replace('.000Z', 'Z'),
    stability_fast: Number(card.stabilityFast || 0),
    stability: Number(card.stability || 0),
    difficulty: Number(card.difficulty || 0),
    elapsed_days: Number(card.elapsedDays || 0),
    scheduled_days: Math.max(0, Math.round(Number(card.scheduledDays || 0))),
    learning_step: Number(card.learningStep || 0),
    reps: Number(card.reps || 0),
    lapses: Number(card.lapses || 0),
    last_review_at: card.lastReviewAt ? card.lastReviewAt.toISOString().replace('.000Z', 'Z') : null
  };
}

function elapsedDays(card, at) {
  if (!card.lastReviewAt) return 0;
  return Math.max(0, Math.floor((at.getTime() - card.lastReviewAt.getTime()) / 86400000));
}

async function handle(message) {
  const scheduler = await schedulerPromise;
  const now = new Date(message.now || Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error('invalid review time');
  const card = toNodeCard(message.card || {});
  if (message.op === 'preview') {
    const options = {};
    for (const item of scheduler.preview({ card, now })) {
      const rating = Object.entries(Rating).find(([, value]) => value === item.grade)?.[0]?.toLowerCase();
      if (!rating || rating === 'manual') continue;
      options[rating] = {
        card: fromNodeCard({ ...item.card, elapsedDays: elapsedDays(card, now) }),
        scheduled_days: Math.max(0, Math.round(Number(item.card.scheduledDays || 0))),
        state: Number(item.card.state),
        due_at: item.card.dueAt.toISOString().replace('.000Z', 'Z')
      };
    }
    return { options };
  }
  if (message.op === 'review') {
    const grade = Rating[({ again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' })[String(message.rating).toLowerCase()]];
    if (!grade) throw new Error('invalid rating');
    const result = scheduler.review({ card, grade, now });
    return {
      card: fromNodeCard({ ...result.card, elapsedDays: elapsedDays(card, now) }),
      revlog: {
        rating: Number(result.revlog.rating),
        scheduled_days: Math.max(0, Math.round(Number(result.revlog.scheduledDays || result.card.scheduledDays || 0))),
        elapsed_days: elapsedDays(card, now),
        review: result.revlog.reviewTime.toISOString().replace('.000Z', 'Z'),
        state: Number(result.revlog.state)
      }
    };
  }
  if (message.op === 'replay') {
    const reviews = Array.isArray(message.reviews) ? message.reviews : [];
    if (!reviews.length) throw new Error('review history is required');
    const cardId = String(message.card_id || 'legacy-card');
    const firstAt = new Date(reviews[0].reviewed_at);
    if (!Number.isFinite(firstAt.getTime())) throw new Error('invalid review history timestamp');
    let rebuilt = scheduler.newCard({ now: firstAt, cardId });
    for (const review of reviews) {
      const reviewTime = new Date(review.reviewed_at);
      if (!Number.isFinite(reviewTime.getTime())) throw new Error('invalid review history timestamp');
      const rating = Number(review.rating);
      const grade = ({ 1: Rating.Again, 2: Rating.Hard, 3: Rating.Good, 4: Rating.Easy })[rating];
      if (!grade) throw new Error('invalid historical rating');
      rebuilt = scheduler.review({ card: rebuilt, grade, now: reviewTime }).card;
    }
    return { card: fromNodeCard(rebuilt), review_count: reviews.length };
  }
  throw new Error('unsupported operation');
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', async (line) => {
  let requestId = null;
  try {
    const message = JSON.parse(line);
    requestId = message.id;
    const result = await handle(message);
    process.stdout.write(JSON.stringify({ id: requestId, result }) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ id: requestId, error: String(error && error.message || error) }) + '\n');
  }
});
