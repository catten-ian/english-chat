'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const reviewed = '2026-12-10T00:00:00.000Z';
const due = '2026-12-15T00:00:00.000Z';
const future = '2026-12-20T00:00:00.000Z';
const tag = 'wp_tester_wp_1';

function load(context, file, start, end) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8');
  const from = source.indexOf(start);
  const to = end ? source.indexOf(end, from) : source.length;
  assert.ok(from >= 0 && to > from);
  vm.runInContext(source.slice(from, to), context, { filename: file });
}

function setup() {
  const point = { id: 'wp_1', last_quizzed: future, interval: 30, count: 2, archived: false };
  const context = vm.createContext({
    user: 'tester',
    getWeak: () => ({ wp_1: point }),
    saveWeak() {},
    ankiWeakDeck: () => 'weak',
    isNativeSchedulerMode: () => true,
    dbg() {}
  });
  context.currentUser = () => context.user;
  load(context, 'storage.js', 'function weakReviewTime(', 'function getWeak(');
  load(context, 'app/19-init.js', 'async function syncNativeSchedulerReviewData(', 'async function nativeSchedulerCreateNotes(');
  load(context, 'app/19-init.js', 'async function nativeSchedulerAnswer(');
  load(context, 'app/06-anki.js', 'let ankiReviewSyncRequest', '// ---- 侧边栏 Anki');
  return { context, point };
}

test('旧的同步时间不会推迟未排程的薄弱点，纯同步也不会改写到期或作答时间', async () => {
  const { context, point } = setup();
  assert.equal(context.isWeakPointDue(point, Date.parse(due)), true);
  context.nativeSchedulerAdapter = { allCards: async () => ({ data: [{ id: 'c', tags: [tag], scheduled_days: 60 }] }) };
  await context.syncNativeSchedulerReviewData();
  assert.ok(point.last_synced_at);
  assert.equal(point.last_reviewed_at, undefined);
  assert.equal(point.next_due_at, undefined);
  assert.equal(context.isWeakPointDue(point, Date.parse(due)), true);
});

test('FSRS 按最近真实作答和最早到期聚合，答题回执立即更新且防止旧版本覆盖', async () => {
  const { context, point } = setup();
  const early = { id: 'early', tags: [tag], version: 1, last_review_at: reviewed, due_at: due };
  const late = { id: 'late', tags: [tag], version: 1, last_review_at: due, due_at: future };
  context.nativeSchedulerAdapter = {
    allCards: async () => ({ data: [late, early] }),
    answer: async () => ({
      data: { card: { ...early, version: 2, last_review_at: null, due_at: future }, review: { reviewed_at: due } }
    })
  };
  await context.syncNativeSchedulerReviewData();
  assert.equal(point.last_reviewed_at, due);
  assert.equal(point.next_due_at, due);
  assert.equal(context.isWeakPointDue(point, Date.parse(due) - 1), false);
  assert.equal(context.isWeakPointDue(point, Date.parse(due)), true);
  const syncTime = point.last_synced_at;
  await context.nativeSchedulerAnswer('early', { rating: 3 });
  assert.equal(point.next_due_at, future);
  assert.equal(point.last_synced_at, syncTime);
  await context.syncNativeSchedulerReviewData();
  assert.equal(point.next_due_at, future);
  assert.equal(context.isWeakPointDue(point, Date.parse(due)), false);
});

test('切换账号时忽略未完成的同步响应', async () => {
  const { context, point } = setup();
  context.nativeSchedulerAdapter = { allCards: async () => ({ data: [{ id: 'c', tags: [tag], due_at: future }] }) };
  const pending = context.syncNativeSchedulerReviewData();
  context.user = 'someone-else';
  await pending;
  assert.equal(point.last_synced_at, undefined);
  assert.equal(point.next_due_at, undefined);
});

test('AnkiConnect 从 note 取得薄弱点标签，从答题历史取实际时间，重复同步不改变排程或出错次数', async () => {
  const { context, point } = setup();
  context.isNativeSchedulerMode = () => false;
  let latestReview = Date.parse(reviewed);
  let card = { cardId: 1, note: 2, deckName: 'weak', queue: 2, due: 200, interval: 5, lapses: 4, reps: 12 };
  context.ankiPostCall = async ({ action }) => ({
    ok: true,
    result: { result: {
      version: 6, findCards: [1], cardsInfo: [card], notesInfo: [{ noteId: 2, tags: [tag] }],
      getLatestCardReviews: { 1: latestReview }
    }[action] }
  });
  await context.syncAnkiReviewData();
  await context.syncAnkiReviewData();
  assert.equal(point.last_reviewed_at, reviewed);
  assert.equal(point.next_due_at, due);
  assert.equal(point.count, 2);
  assert.equal(point.archived, false);
  assert.equal(context.isWeakPointDue(point, Date.parse(due)), true);

  card = { ...card, queue: 1, due: Date.parse(future) / 1000 };
  latestReview = Date.parse(due);
  await context.syncAnkiReviewData();
  assert.equal(point.last_reviewed_at, due);
  assert.equal(point.next_due_at, future);

  card = { ...card, queue: 0, due: 10 };
  latestReview = null;
  await context.syncAnkiReviewData();
  assert.equal(point.last_reviewed_at, null);
  assert.equal(point.next_due_at, null);
});
