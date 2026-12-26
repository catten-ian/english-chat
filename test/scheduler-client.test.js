'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { endpoint, createClient } = require('../server/services/scheduler');

test('scheduler client only accepts localhost HTTP endpoints', () => {
  assert.equal(endpoint('http://127.0.0.1:8092/'), 'http://127.0.0.1:8092');
  assert.throws(() => endpoint('https://scheduler.example.com'), /localhost HTTP/);
  assert.throws(() => endpoint('http://10.0.0.5:8092'), /localhost HTTP/);
});

test('scheduler client is disabled without explicit local configuration', async () => {
  const client = createClient();
  await assert.rejects(() => client.health(), e => e.code === 'scheduler_disabled');
});

test('scheduler client sends trusted user context and parses response', async () => {
  const oldFetch = global.fetch;
  let seen;
  global.fetch = async (url, options) => {
    seen = { url, options };
    return { ok: true, status: 200, json: async () => ({ ok: true, data_version: 'scheduler-json-v1' }) };
  };
  try {
    const client = createClient({ url: 'http://127.0.0.1:8092', secret: 'local-secret' });
    const result = await client.dueCards('alice', { limit: 3 });
    assert.deepEqual(result, { ok: true, data_version: 'scheduler-json-v1' });
    assert.equal(seen.url, 'http://127.0.0.1:8092/v1/cards/query-due');
    assert.equal(seen.options.headers['X-Scheduler-User'], 'alice');
    assert.equal(seen.options.headers['X-Scheduler-Secret'], 'local-secret');
  } finally { global.fetch = oldFetch; }
});

test('scheduler client exposes the all-cards state query', async () => {
  const original = global.fetch;
  let seen;
  global.fetch = async (url) => { seen = url; return { ok: true, status: 200, json: async () => ({ data_version: 'scheduler-json-v1', data: [] }) }; };
  try {
    await createClient({ url: 'http://127.0.0.1:8092', secret: 'secret' }).allCards('alice', { limit: 200 });
    assert.equal(seen, 'http://127.0.0.1:8092/v1/cards/query-all');
  } finally { global.fetch = original; }
});

test('scheduler health is a public probe and does not require a user context', async () => {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ ok: true, data_version: 'scheduler-json-v1' }) };
  };
  try {
    const result = await createClient({ url: 'http://127.0.0.1:8092', secret: 'secret' }).health();
    assert.equal(result.data_version, 'scheduler-json-v1');
    assert.equal(calls[0].url, 'http://127.0.0.1:8092/health');
    assert.equal(calls[0].options.headers['X-Scheduler-User'], undefined);
  } finally { global.fetch = original; }
});

test('scheduler client rejects malformed JSON responses and clamps timeout', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, text: async () => 'not-json' });
  try {
    const client = createClient({ url: 'http://localhost:8092', secret: 'secret', timeoutMs: NaN });
    await assert.rejects(() => client.dueCards('alice', {}), e => e.code === 'scheduler_invalid_response');
  } finally { global.fetch = original; }
});

test('scheduler client rejects mismatched protocol versions', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data_version: 'scheduler-json-v2' }) });
  try {
    const client = createClient({ url: 'http://localhost:8092', secret: 'secret' });
    await assert.rejects(() => client.dueCards('alice', {}), e => e.code === 'scheduler_protocol_mismatch');
  } finally { global.fetch = original; }
});

test('scheduler client accepts the verified user-sharded scaling mode', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({
    data_version: 'scheduler-json-v1',
    scaling_status: 'horizontal-ready-user-sharding',
    storage_mode: 'sqlite-user-sharded'
  }) });
  try {
    const result = await createClient({ url: 'http://localhost:8092', secret: 'secret' }).health();
    assert.equal(result.storage_mode, 'sqlite-user-sharded');
  } finally { global.fetch = original; }
});

test('scheduler client accepts shared PostgreSQL scaling mode', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({
    data_version: 'scheduler-json-v1',
    scaling_status: 'horizontal-ready-shared-postgresql',
    storage_mode: 'postgresql-shared'
  }) });
  try {
    const result = await createClient({ url: 'http://localhost:8092', secret: 'secret' }).health();
    assert.equal(result.storage_mode, 'postgresql-shared');
  } finally { global.fetch = original; }
});

test('scheduler client normalizes network failures and timeouts', async () => {
  const original = global.fetch;
  global.fetch = async () => { const error = new Error('connection refused'); error.name = 'TypeError'; throw error; };
  try {
    const client = createClient({ url: 'http://127.0.0.1:8092', secret: 'secret' });
    await assert.rejects(() => client.dueCards('alice', {}), e => e.code === 'scheduler_unavailable' && e.status === 503);
  } finally { global.fetch = original; }
});
