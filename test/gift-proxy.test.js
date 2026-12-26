'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.AI_EN_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-en-gift-proxy-'));
process.env.AI_EN_DB_PATH = path.join(process.env.AI_EN_DATA_DIR, 'app.db');
process.env.MINIMAX_API_KEY = 'site-fake-key';
process.env.AIHUB8_API_KEY = 'platform-fake-key';
process.env.AIHUB8_MODEL = 'gpt-6.1-terra';
process.env.AIHUB8_BASE = 'https://api.aihub8.top';
process.env.RESPONSES_FALLBACK_KEY = '';
process.env.RESPONSES_FALLBACK_BASE = 'https://api.gpt.ge';
process.env.OPENAI_API_KEY = 'site-openai-fake-key';
const { db } = require('../server/db');
const { quotaStatus } = require('../server/services/usage');
const { saveProviderConfig } = require('../server/services/provider-credentials');
let proxyImpl;
require('../server/services/proxy').proxyRequest = (...args) => proxyImpl(...args);
const routes = require('../server/routes/proxy');
const { resolveProvider } = require('../server/services/providers');
let serial = 0;
function user(daily = 100, rpm = 100) {
  return Number(db.prepare('INSERT INTO users(username,password_hash,daily_call_limit,rpm_limit) VALUES(?,?,?,?)')
    .run('proxy-gift-' + (++serial), 'x', daily, rpm).lastInsertRowid);
}
class Response extends EventEmitter {
  constructor() { super(); this.status = null; this.headersSent = false; this.writableEnded = false; this.parts = []; }
  writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true; }
  write(part) { this.parts.push(Buffer.from(part).toString()); return true; }
  end(part) { if (part) this.parts.push(Buffer.from(part).toString()); this.writableEnded = true; }
  get body() { return this.parts.join(''); }
}
function request(uid, extra = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify({ model: 'MiniMax-M3', messages: [{ role: 'user', content: 'Explain present perfect in English.' }], ...extra }))]);
  req.uid = uid; req.headers = {}; return req;
}
async function chat(uid, extra = {}) {
  const res = new Response(); await routes.chat(request(uid, extra), res); return res;
}

test('429 stream switches to Responses with the same model and streams text', async () => {
  const oldFetch = global.fetch;
  process.env.RESPONSES_FALLBACK_KEY = 'fallback-test-key';
  let calls = 0;
  try {
    const res = new Response();
    global.fetch = async (url, options) => {
      assert.match(res.body, /^: grading\n\n/);
      const outbound = JSON.parse(options.body);
      assert.equal(Object.hasOwn(outbound, 'stream_keepalive'), false);
      if (++calls === 1) return { status: 429, ok: false, body: { cancel: async () => {} } };
      assert.equal(url, 'https://api.gpt.ge/v1/responses');
      const payload = outbound;
      assert.equal(payload.model, 'gpt-6.1-terra'); assert.equal(payload.stream, true);
      assert.equal(payload.input.at(-1).content[1].type, 'input_image');
      assert.equal(options.headers.Authorization, 'Bearer fallback-test-key');
      const bytes = new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"hello"}\n\ndata: {"type":"response.completed"}\n\n');
      let n = 0;
      return { status: 200, ok: true, body: { getReader: () => ({ read: async () => ++n === 1 ? { value: bytes, done: false } : { done: true }, cancel: async () => {} }) } };
    };
    await routes.chatStream(request(user(1), {
      purpose: 'grading', stream_keepalive: true, messages: [{ role: 'user', content: [
        { type: 'text', text: 'Grade this essay.' }, { type: 'image_url', image_url: { url: 'https://example.test/topic.png' } }
      ] }]
    }), res);
    assert.equal(res.status, 200); assert.equal(res.headers['X-AI-Model'], 'gpt-6.1-terra');
    assert.match(res.body, /hello/); assert.match(res.body, /finish_reason/);
  } finally { global.fetch = oldFetch; process.env.RESPONSES_FALLBACK_KEY = ''; }
});

test('404 from the primary provider invokes fallback for chat and stream', async () => {
  const oldFetch = global.fetch;
  process.env.RESPONSES_FALLBACK_KEY = 'fallback-test-key';
  try {
    const uid = user(3);
    let fallbackCalls = 0;
    proxyImpl = async () => ({ status: 404, data: Buffer.from('{"error":"model_not_found"}') });
    global.fetch = async (url, options) => {
      assert.equal(url, 'https://api.gpt.ge/v1/responses');
      assert.equal(JSON.parse(options.body).model, 'gpt-6.1-terra');
      fallbackCalls++;
      return new global.Response(JSON.stringify({ output_text: 'recovered' }), { status: 200 });
    };
    const chatResult = await chat(uid);
    assert.equal(chatResult.status, 200);
    assert.equal(JSON.parse(chatResult.body).choices[0].message.content, 'recovered');

    const streamRes = new Response();
    let streamCalls = 0;
    global.fetch = async (url, options) => {
      if (++streamCalls === 1) {
        assert.equal(url, 'https://api.aihub8.top/v1/chat/completions');
        return new global.Response('', { status: 404 });
      }
      assert.equal(url, 'https://api.gpt.ge/v1/responses');
      assert.equal(JSON.parse(options.body).stream, true);
      fallbackCalls++;
      return new global.Response('data: {"type":"response.output_text.delta","delta":"stream recovered"}\n\ndata: {"type":"response.completed"}\n\n', { status: 200 });
    };
    await routes.chatStream(request(uid), streamRes);
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.body, /stream recovered/);
    assert.equal(fallbackCalls, 2);
  } finally {
    global.fetch = oldFetch;
    process.env.RESPONSES_FALLBACK_KEY = '';
  }
});

test('gift proxy rejects provider/model/identity/accounting spoof and malformed input', async () => {
  let calls = 0;
  proxyImpl = async () => { calls++; return { status: 200, data: Buffer.from('{}') }; };
  const uid = user(0);
  for (const extra of [{ model: 'other-M3' }, { provider: 'openai', model: 'gpt-4o-mini' }]) {
    assert.equal((await chat(uid, { ...extra, personal: true, userId: 1 })).status, 429);
  }
  for (const extra of [{ model: {} }, { messages: [] }, { messages: [{ role: 'user', content: {} }] }]) assert.equal((await chat(uid, extra)).status, 400);
  assert.equal((await chat(uid, { personal: true, uid: 1 })).status, 429);
  assert.equal(calls, 0);
});

test('a completed request body does not abort the site-funded proxy or drop sampling settings', async () => {
  const uid = user(1); let sent;
  proxyImpl = async (url, body, headers, timeout, method, signal) => {
    sent = JSON.parse(body);
    assert.equal(headers.Authorization, 'Bearer platform-fake-key');
    assert.equal(signal.aborted, false);
    return { status: 200, data: Buffer.from('{"model":"unexpected-alias"}') };
  };
  const req = request(uid, { temperature: 0.9, personal: true, userId: 2, reservationId: 'spoof' });
  Object.defineProperty(req, 'signal', { get: () => AbortSignal.abort() });
  const res = new Response();
  await routes.chat(req, res);
  assert.equal(res.status, 200);
  assert.equal(sent.temperature, 0.9);
  assert.match(sent.messages[0].content, /English learning only/);
  assert.equal(sent.model, 'gpt-6.1-terra'); assert.equal(sent.stream, false);
  assert.equal(res.headers['X-AI-Model'], sent.model);
  assert.equal(Object.hasOwn(sent, 'personal'), false); assert.equal(Object.hasOwn(sent, 'userId'), false);
  assert.equal(quotaStatus(uid).used, 1);
  assert.equal((await chat(uid)).status, 429);
});

test('changing the platform model applies to grading and still consumes a gift', async () => {
  const uid = user(1); let sent;
  saveProviderConfig(uid, 'minimax', { key: 'personal-m3-key', model: 'MiniMax-M3.1' });
  process.env.AIHUB8_MODEL = 'future-model';
  try {
    proxyImpl = async (url, body, headers) => {
      sent = JSON.parse(body);
      assert.equal(headers.Authorization, 'Bearer platform-fake-key');
      return { status: 200, data: Buffer.from('{}') };
    };
    const res = await chat(uid, { purpose: 'grading', provider: 'minimax', model: 'MiniMax-M3.1' });
    assert.equal(res.status, 200);
    assert.equal(sent.model, 'future-model');
    assert.equal(Object.hasOwn(sent, 'purpose'), false);
    assert.equal(res.headers['X-AI-Model'], 'future-model');
    assert.equal(quotaStatus(uid).used, 1);
  } finally { process.env.AIHUB8_MODEL = 'gpt-6.1-terra'; }
});

test('parallel upstream requests cannot exceed reserved daily allowance', async () => {
  const uid = user(2); let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  proxyImpl = async () => { calls++; await gate; return { status: 200, data: Buffer.from('{}') }; };
  const pending = Array.from({ length: 12 }, () => chat(uid));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2); assert.equal(quotaStatus(uid).used, 2);
  release();
  const responses = await Promise.all(pending);
  assert.equal(responses.filter(r => r.status === 200).length, 2);
  assert.equal(responses.filter(r => r.status === 429).length, 10);
});

test('upstream failures release daily allowance while rolling RPM limits all attempts', async () => {
  const uid = user(1, 2);
  proxyImpl = async () => { throw new Error('offline'); };
  assert.equal((await chat(uid)).status, 502); assert.equal(quotaStatus(uid).used, 0);
  proxyImpl = async () => ({ status: 503, data: Buffer.from('{}') });
  assert.equal((await chat(uid)).status, 503); assert.equal(quotaStatus(uid).used, 0);
  assert.equal((await chat(uid)).status, 429);
});

test('only encrypted account-owned credentials bypass gifts, without cross-user leakage', async () => {
  const uid = user(0); const other = user(0);
  saveProviderConfig(uid, 'openai', { key: 'paid-fake-key', model: 'gpt-4o-mini' });
  assert.equal(resolveProvider('openai', uid).personal, true);
  assert.equal(resolveProvider('openai', other).personal, false);
  proxyImpl = async (url, body, headers) => {
    assert.equal(headers.Authorization, 'Bearer paid-fake-key');
    assert.equal(JSON.parse(body).messages.length, 1);
    return { status: 200, data: Buffer.from('{}') };
  };
  assert.equal((await chat(uid, { provider: 'openai', model: 'gpt-4o-mini' })).status, 200);
  assert.equal(quotaStatus(uid).used, 0);
  assert.equal((await chat(other, { provider: 'openai', model: 'gpt-4o-mini', personal: true })).status, 429);
  saveProviderConfig(uid, 'minimax', { key: 'personal-m3-key', model: 'MiniMax-M3' });
  proxyImpl = async (url, body, headers) => {
    assert.equal(headers.Authorization, 'Bearer personal-m3-key');
    return { status: 200, data: Buffer.from('{"model":"MiniMax-M3"}') };
  };
  assert.equal((await chat(uid, { provider: 'minimax' })).status, 200);
  assert.equal(quotaStatus(uid).used, 0);
});

test('stream connection errors and upstream error responses release gifts', async () => {
  const oldFetch = global.fetch;
  try {
    const uid = user(1);
    global.fetch = async () => { throw new Error('network failed'); };
    let res = new Response(); await routes.chatStream(request(uid), res);
    assert.equal(res.status, 502); assert.equal(quotaStatus(uid).used, 0);
    global.fetch = async () => ({ ok: false, status: 503, text: async () => 'unavailable' });
    res = new Response(); await routes.chatStream(request(uid), res);
    assert.equal(res.status, 503); assert.equal(quotaStatus(uid).used, 0);
  } finally { global.fetch = oldFetch; }
});

test('grading keepalive carries the upstream HTTP status without exposing its HTML', async () => {
  const oldFetch = global.fetch;
  try {
    const res = new Response();
    const uid = user(1);
    global.fetch = async () => {
      assert.match(res.body, /^: grading\n\n/);
      return new global.Response('<!DOCTYPE html>upstream timeout', { status: 524 });
    };
    await routes.chatStream(request(uid, { purpose: 'grading', stream_keepalive: true }), res);
    assert.equal(res.status, 200);
    assert.equal(res.writableEnded, true);
    assert.match(res.body, /data: \{"error":"upstream_error","status":524\}/);
    assert.doesNotMatch(res.body, /DOCTYPE/);
    assert.equal(quotaStatus(uid).used, 0);
  } finally { global.fetch = oldFetch; }
});

test('started stream cancellation aborts upstream and consumes exactly one gift', async () => {
  const oldFetch = global.fetch;
  try {
    const uid = user(1); let signal; let canceled = false; let reads = 0;
    const res = new Response();
    global.fetch = async (url, options) => {
      signal = options.signal;
      return { ok: true, status: 200, body: { getReader: () => ({
        async read() { if (++reads === 1) return { done: false, value: Buffer.from('data: {"choices":[]}\n\n') }; res.emit('close'); throw new Error('aborted'); },
        async cancel() { canceled = true; }
      }) } };
    };
    await routes.chatStream(request(uid), res);
    assert.equal(res.status, 200); assert.equal(signal.aborted, true); assert.equal(canceled, true);
    assert.equal(quotaStatus(uid).used, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM gift_calls WHERE user_id=?').get(uid).n, 1);
  } finally { global.fetch = oldFetch; }
});

test('accepted stream read failure retains one gift and cleans the reader', async () => {
  const oldFetch = global.fetch;
  try {
    const uid = user(1); let canceled = false;
    global.fetch = async () => ({ ok: true, status: 200, body: { getReader: () => ({
      async read() { throw new Error('read failed'); }, async cancel() { canceled = true; }
    }) } });
    const res = new Response(); await routes.chatStream(request(uid), res);
    assert.equal(res.status, 200); assert.equal(res.writableEnded, true); assert.equal(canceled, true);
    assert.equal(quotaStatus(uid).used, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM gift_calls WHERE user_id=?').get(uid).n, 1);
  } finally { global.fetch = oldFetch; }
});

test('successful stream forces stream mode and does not abort on completed request close', async () => {
  const oldFetch = global.fetch;
  try {
    const uid = user(1); const req = request(uid); const res = new Response(); let first = true;
    global.fetch = async (url, options) => {
      req.emit('close'); assert.equal(options.signal.aborted, false);
      assert.equal(JSON.parse(options.body).stream, true);
      return { ok: true, status: 200, body: { getReader: () => ({
        async read() { if (!first) return { done: true }; first = false; return { done: false, value: Buffer.from('data: {"model":"alias","usage":{"total_tokens":4}}\n\n') }; },
        async cancel() {}
      }) } };
    };
    await routes.chatStream(req, res);
    assert.equal(res.status, 200); assert.equal(quotaStatus(uid).used, 1);
    assert.equal(db.prepare('SELECT total_tokens FROM usage_log WHERE user_id=?').get(uid).total_tokens, 4);
  } finally { global.fetch = oldFetch; }
});
