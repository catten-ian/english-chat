'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createNativeAnkiAdapter } = require('../server/services/native-anki');
const { nativeAnki } = require('../server/routes/native-anki');

test('native adapter stays disabled without explicit local config', () => {
  const adapter = createNativeAnkiAdapter();
  assert.equal(adapter.enabled, false);
  assert.equal(adapter.reason, 'missing_explicit_config');
});

test('native adapter exposes only explicit local scheduler operations', () => {
  const adapter = createNativeAnkiAdapter({ url: 'http://127.0.0.1:8092', secret: 'secret' });
  assert.equal(adapter.enabled, true);
  assert.equal(typeof adapter.dueCards, 'function');
  assert.equal(typeof adapter.answer, 'function');
  assert.equal(typeof adapter.exportSnapshot, 'function');
  assert.equal(typeof adapter.exportOfficialPackage, 'function');
  assert.equal(typeof adapter.importOfficialPackage, 'function');
  assert.equal(typeof adapter.allCards, 'function');
});

test('native gateway rejects unauthenticated requests before contacting scheduler', async () => {
  const originalUrl = process.env.AI_EN_SCHEDULER_URL;
  const originalSecret = process.env.AI_EN_SCHEDULER_SECRET;
  delete process.env.AI_EN_SCHEDULER_URL;
  delete process.env.AI_EN_SCHEDULER_SECRET;
  const response = { status: 0, payload: null, writeHead(status) { this.status = status; }, end(body) { this.payload = JSON.parse(body); } };
  try {
    await nativeAnki({ method: 'GET', url: '/api/native-anki/decks', uid: undefined, headers: {} }, response);
    assert.equal(response.status, 401);
    assert.equal(response.payload.error, 'unauthorized');
  } finally {
    if (originalUrl === undefined) delete process.env.AI_EN_SCHEDULER_URL; else process.env.AI_EN_SCHEDULER_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_EN_SCHEDULER_SECRET; else process.env.AI_EN_SCHEDULER_SECRET = originalSecret;
  }
});

test('native gateway keeps authentication boundary when scheduler is configured', async () => {
  const originalUrl = process.env.AI_EN_SCHEDULER_URL;
  const originalSecret = process.env.AI_EN_SCHEDULER_SECRET;
  process.env.AI_EN_SCHEDULER_URL = 'http://127.0.0.1:8092';
  process.env.AI_EN_SCHEDULER_SECRET = 'test-secret';
  const response = { status: 0, payload: null, writeHead(status) { this.status = status; }, end(body) { this.payload = JSON.parse(body); } };
  try {
    await nativeAnki({ method: 'GET', url: '/api/native-anki/decks', headers: {} }, response);
    assert.equal(response.status, 401);
    assert.equal(response.payload.error, 'unauthorized');
  } finally {
    if (originalUrl === undefined) delete process.env.AI_EN_SCHEDULER_URL; else process.env.AI_EN_SCHEDULER_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_EN_SCHEDULER_SECRET; else process.env.AI_EN_SCHEDULER_SECRET = originalSecret;
  }
});

test('native gateway rejects malformed JSON before contacting scheduler', async () => {
  const originalUrl = process.env.AI_EN_SCHEDULER_URL;
  const originalSecret = process.env.AI_EN_SCHEDULER_SECRET;
  process.env.AI_EN_SCHEDULER_URL = 'http://127.0.0.1:8092';
  process.env.AI_EN_SCHEDULER_SECRET = 'test-secret';
  const response = { status: 0, payload: null, writeHead(status) { this.status = status; }, end(body) { this.payload = JSON.parse(body); } };
  const req = require('node:stream').Readable.from([Buffer.from('not-json')]);
  req.method = 'POST'; req.url = '/api/native-anki/notes'; req.uid = 'alice'; req.headers = { 'content-length': '8' };
  try {
    await nativeAnki(req, response);
    assert.equal(response.status, 400);
    assert.equal(response.payload.error, 'invalid_json');
  } finally {
    if (originalUrl === undefined) delete process.env.AI_EN_SCHEDULER_URL; else process.env.AI_EN_SCHEDULER_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_EN_SCHEDULER_SECRET; else process.env.AI_EN_SCHEDULER_SECRET = originalSecret;
  }
});
