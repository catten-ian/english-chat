'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const worker = path.join(__dirname, '..', 'scheduler', 'fsrs-node-worker.cjs');

function runWorker(messages) {
  const result = spawnSync(process.execPath, [worker], {
    input: messages.map(message => JSON.stringify(message)).join('\n') + '\n',
    encoding: 'utf8',
    timeout: 10000
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
}

test('pinned Node worker uses FSRS-7 and retains the short-term learning step', () => {
  const [result] = runWorker([{
    id: 'vector-good', op: 'review', rating: 'good', now: '2026-01-01T00:00:00Z',
    card: { card_id: 'vector-card', state: 0, due_at: '2026-01-01T00:00:00Z' }
  }]);
  assert.equal(result.id, 'vector-good');
  assert.equal(result.result.card.state, 1);
  assert.equal(result.result.card.due_at, '2026-01-01T00:10:00Z');
  assert.equal(result.result.card.stability_fast, 3.13768);
  assert.equal(result.result.card.stability, 3.9221);
  assert.equal(result.result.card.difficulty, 3.53072398);
});

test('FSRS-7 preview returns four grades without mutating the input card', () => {
  const card = { card_id: 'preview-card', state: 0, due_at: '2026-01-01T00:00:00Z' };
  const [result] = runWorker([{ id: 'preview', op: 'preview', now: '2026-01-01T00:00:00Z', card }]);
  assert.deepEqual(Object.keys(result.result.options).sort(), ['again', 'easy', 'good', 'hard']);
  assert.deepEqual(card, { card_id: 'preview-card', state: 0, due_at: '2026-01-01T00:00:00Z' });
});

test('legacy revlog replay rebuilds the FSRS-7 dual trace', () => {
  const [result] = runWorker([{
    id: 'replay', op: 'replay', card_id: 'legacy-card', reviews: [
      { rating: 3, reviewed_at: '2026-01-01T00:00:00Z' },
      { rating: 3, reviewed_at: '2026-01-01T00:11:00Z' }
    ]
  }]);
  assert.equal(result.result.review_count, 2);
  assert.equal(result.result.card.stability_fast, 33.576469);
  assert.equal(result.result.card.stability, 5.73522113);
});
