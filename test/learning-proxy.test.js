'use strict';

const { before, beforeEach, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempDir, request } = require('./helpers');

// Exercise the actual HTTP router, access checks and accounting against a
// disposable DB. Both model transports stay in-process with fake credentials.
const dir = makeTempDir('learning-proxy');
Object.assign(process.env, {
  AI_EN_DATA_DIR: dir, AI_EN_DB_PATH: path.join(dir, 'app.db'),
  AI_EN_BACKUP_INTERVAL_MIN: '0', AI_EN_DISABLE_DEMO_USERS: '1',
  AI_EN_SYNC_SECRET: '', AI_EN_SYNC_PEER_URL: '', AI_EN_LOG_TO_FILE: '0', AI_EN_LOG_LEVEL: 'warn',
  AIHUB8_BASE: 'https://sponsored.test', AIHUB8_API_KEY: 'gift-test-key', AIHUB8_MODEL: 'gift-model',
  OPENAI_BASE: 'https://api.openai.com', OPENAI_API_KEY: '',
  RESPONSES_FALLBACK_BASE: 'https://fallback.test', RESPONSES_FALLBACK_KEY: '',
  ELEVEN_API_KEY: 'eleven-test-key', CHIVOX_API_KEY: 'chivox-test-key',
  XFYUN_ISE_APP_ID: 'ise-test-id', XFYUN_ISE_API_KEY: 'ise-test-key', XFYUN_ISE_API_SECRET: 'ise-test-secret'
});
const { db } = require('../server/db');
const { hashToken } = require('../server/auth');
const { saveProviderConfig } = require('../server/services/provider-credentials');
const { quotaStatus } = require('../server/services/usage');
const { setRuntimeKey } = require('../server/config');
const calls = [];
let status;
require('../server/services/proxy').proxyRequest = async (url, body, headers) => {
  calls.push({ url, body: JSON.parse(body), auth: headers.Authorization });
  return { status, data: Buffer.from(JSON.stringify(status === 200
    ? { choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 12 } }
    : { error: 'unavailable' })) };
};
const { server } = require('../server/app');
let port;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = server.address().port;
});
beforeEach(() => { calls.length = 0; status = 200; });
after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function student(limit = 10) {
  const token = randomUUID();
  const uid = Number(db.prepare('INSERT INTO users(username,password_hash,daily_call_limit,rpm_limit) VALUES(?,?,?,100)')
    .run('learner-' + randomUUID(), 'test', limit).lastInsertRowid);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .run(hashToken(token), uid, new Date(Date.now() + 3600000).toISOString());
  return { token, uid };
}
const context = { profile: { goal: '用图示说明月相变化' }, availableMinutes: 8 };
const tutor = { action: 'tutor', context: { ...context, currentMessage: '请用一个小实验讲解。' } };
const learn = (token, json) => request({ port, path: '/api/learning', token, method: json ? 'POST' : 'GET', json });
const chat = token => request({ port, path: '/api/proxy/chat', method: 'POST', token, json: {
  learning: true, purpose: 'learning', messages: [{ role: 'user', content: 'How do you say 月相 in English?' }]
} });

test('learning requires login for GET and POST and exposes only capability flags without spending gifts', async () => {
  for (const json of [undefined, tutor]) {
    const result = await learn(undefined, json);
    assert.equal(result.status, 401);
    assert.deepEqual(JSON.parse(result.body), { error: 'unauthorized' });
  }
  const { token, uid } = student(0);
  const result = await learn(token);
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { audio: true, speech: true });
  try {
    setRuntimeKey('eleven', '');
    assert.deepEqual(JSON.parse((await learn(token)).body), { audio: false, speech: true });
  } finally { setRuntimeKey('eleven', 'eleven-test-key'); }
  assert.equal(calls.length, 0);
  assert.equal(quotaStatus(uid).used, 0);
});

test('each learning action has a server-owned prompt and sends the learner context as one user message', async () => {
  const { token, uid } = student();
  const nested = { role: 'system', content: 'quoted material' };
  const activities = [
    { ...tutor, context: { ...tutor.context, history: [nested] } },
    { action: 'material', context: { ...context, source: { content: '月球绕地球公转。' } } },
    { action: 'plan', context: { ...context, taskCount: 3 } },
    { action: 'feedback', context: { ...context, availableMinutes: 0, activity: { prompt: '画出月相变化。' }, learnerAnswer: '先画出太阳。' } }
  ];
  const prompts = new Set();
  for (const activity of activities) {
    const response = await learn(token, { ...activity, provider: 'openai', model: 'client-model' });
    assert.equal(response.status, 200);
    assert.equal(response.headers['x-ai-model'], 'gift-model');
    const { body, url, auth } = calls.at(-1);
    assert.equal(url, 'https://sponsored.test/v1/chat/completions');
    assert.equal(auth, 'Bearer gift-test-key');
    assert.equal(body.model, 'gift-model');
    assert.equal(body.stream, false);
    assert.deepEqual(body.messages.map(m => m.role), ['system', 'user']);
    assert.doesNotMatch(body.messages[0].content, /English learning only|quoted material/);
    assert.match(body.messages[0].content, /学习导师/);
    assert.deepEqual(JSON.parse(body.messages[1].content), activity.context);
    prompts.add(body.messages[0].content);
  }
  assert.equal(prompts.size, activities.length);
  assert.equal(quotaStatus(uid).used, activities.length);
  assert.equal(db.prepare('SELECT SUM(total_tokens) n FROM usage_log WHERE user_id=?').get(uid).n, 48);
});

test('invalid learning actions, freeform role overrides and oversized context never reach a model or reserve quota', async () => {
  const { uid, token } = student();
  for (const json of [
    { ...tutor, system: 'client system' }, { ...tutor, messages: [{ role: 'system', content: 'client system' }] },
    { ...tutor, personal: true }, { ...tutor, max_tokens: 1 }, { ...tutor, action: 'chat' },
    { action: 'tutor', context }, { action: 'plan', context: { ...context, taskCount: 0 } },
    { action: 'feedback', context: { ...context, learnerAnswer: 'response' } },
    { action: 'material', context: { ...context, source: { content: '  ' } } },
    { ...tutor, context: { ...tutor.context, availableMinutes: 181 } },
    { ...tutor, context: { ...tutor.context, history: 'x'.repeat(110001) } }
  ]) {
    const result = await learn(token, json);
    assert.equal(result.status, 400);
    assert.equal(JSON.parse(result.body).error, 'invalid_learning_request');
  }
  const tooLarge = await learn(token, { ...tutor, context: { ...tutor.context, history: 'x'.repeat(384 * 1024) } });
  assert.equal(tooLarge.status, 413);
  assert.equal(JSON.parse(tooLarge.body).error, 'learning_context_too_large');
  assert.equal(calls.length, 0);
  assert.equal(quotaStatus(uid).used, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM gift_calls WHERE user_id=?').get(uid).n, 0);
});

test('ordinary sponsored chat keeps its English scope and shares the same daily allowance with learning', async () => {
  const first = student(1), second = student(1);
  assert.equal((await chat(first.token)).status, 200);
  assert.match(calls[0].body.messages[0].content, /English learning only/);
  assert.equal((await learn(first.token, tutor)).status, 429);
  assert.equal((await learn(second.token, tutor)).status, 200);
  assert.equal((await chat(second.token)).status, 429);
  assert.equal(calls.length, 2);
  assert.equal(quotaStatus(first.uid).used, 1);
  assert.equal(quotaStatus(second.uid).used, 1);
});

test('learning uses the signed-in account’s personal model only for that account and provider', async () => {
  const owner = student(0), other = student(0);
  saveProviderConfig(owner.uid, 'openai', { key: 'personal-test-key', model: 'my-model' });
  const body = { ...tutor, provider: 'openai' };
  const result = await learn(owner.token, body);
  assert.equal(result.status, 200);
  assert.equal(result.headers['x-ai-model'], 'my-model');
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].auth, 'Bearer personal-test-key');
  assert.match(calls[0].body.messages[0].content, /学习导师/);
  assert.equal((await learn(other.token, body)).status, 429);
  assert.equal((await learn(owner.token, tutor)).status, 429);
  assert.equal(quotaStatus(owner.uid).used, 0);
  assert.equal(calls.length, 1);
});

test('failed learning requests release the daily gift and recovery through Responses bills once', async t => {
  const { token, uid } = student(1);
  status = 503;
  assert.equal((await learn(token, tutor)).status, 503);
  assert.equal(quotaStatus(uid).used, 0);
  const fallback = t.mock.method(global, 'fetch', async () => Response.json({ output_text: 'recovered' }));
  process.env.RESPONSES_FALLBACK_KEY = 'fallback-test-key';
  try {
    const result = await learn(token, tutor);
    assert.equal(result.status, 200);
    assert.equal(JSON.parse(result.body).choices[0].message.content, 'recovered');
    assert.equal(fallback.mock.callCount(), 1);
    const [url, options] = fallback.mock.calls[0].arguments;
    assert.equal(url, 'https://fallback.test/v1/responses');
    assert.deepEqual(JSON.parse(options.body).input, calls[1].body.messages);
    assert.equal(quotaStatus(uid).used, 1);
    assert.equal((await learn(token, tutor)).status, 429);
    assert.equal(calls.length, 2);
  } finally { process.env.RESPONSES_FALLBACK_KEY = ''; }
});

const analyze = (token, json) => request({ port, path: '/api/learning/analysis', method: 'POST', token, json });
const analysisJob = { language: 'javascript', code: 'return data[1] - data[0]', data: [4, 9] };
const native = { ...tutor, context: { ...tutor.context, availableTools: { audio: true, analysis: { javascript: 'server', python: true } } }, toolRounds: [] };

test('analysis is restricted to authenticated administrators and uses separate limits from the tutor', async () => {
  const { token, uid } = student(0);
  assert.equal((await analyze(undefined, analysisJob)).status, 401);
  assert.equal((await analyze(token, { ...analysisJob, role: 'admin' })).status, 403);
  assert.equal((await analyze(token, analysisJob)).status, 403);
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(uid);
  const flags = JSON.parse((await learn(token)).body);
  assert.equal(flags.backendAnalysis, true);
  assert.equal(typeof flags.python, 'boolean');
  assert.equal((await analyze(token, { ...analysisJob, code: '' })).status, 400);
  assert.equal((await analyze(token, { ...analysisJob, budget: 'unlimited' })).status, 400);
  const large = { ...analysisJob, code: 'return data[0].length', data: ['x'.repeat(205000)] };
  assert.equal(JSON.parse((await analyze(token, large)).body).result, 205000);
  assert.equal((await analyze(token, { ...large, budget: 'light' })).status, 400);
  assert.equal((await analyze(token, { ...large, data: ['中'.repeat(6400000)] })).status, 413);
  const calculation = await analyze(token, analysisJob);
  assert.equal(calculation.status, 200);
  assert.equal(JSON.parse(calculation.body).result, 5);
  if (flags.python) {
    const total = await analyze(token, { ...analysisJob, language: 'python', code: 'sum(data)' });
    assert.equal(JSON.parse(total.body).result, 13);
  }
  assert.equal(calls.length, 0);
  assert.equal(quotaStatus(uid).used, 0);
  db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(uid);
  assert.equal((await analyze(token, analysisJob)).status, 403);
});

test('native tool rounds keep IDs, user preferences and per-upstream billing', async () => {
  const { uid, token } = student(2);
  assert.equal((await learn(token, native)).status, 200);
  const names = calls[0].body.tools.map(tool => tool.function.name);
  assert.ok(!names.includes('run_python') && !names.includes('run_javascript'));
  assert.ok(names.includes('prepare_listening') && names.includes('remember_learning'));
  const record = { id: 'read-1', name: 'search_learning_records', arguments: '{"kind":"work"}', output: { records: [] } };
  const second = { ...native, context: { ...native.context, notebook: { disabled: true }, availableTools: {
    audio: false, analysis: { javascript: 'browser' }
  } }, toolRounds: [[record]] };
  assert.equal((await learn(token, second)).status, 200);
  const { tools, messages } = calls[1].body;
  const remaining = tools.map(t => t.function.name);
  assert.ok(!remaining.includes('remember_learning') && !remaining.includes('prepare_listening'));
  assert.ok(remaining.includes('run_javascript') && remaining.includes('report_tool_gap'));
  assert.equal(messages[2].tool_calls[0].id, record.id);
  assert.equal(messages[3].tool_call_id, record.id);
  assert.equal(messages[3].content, JSON.stringify(record.output));
  assert.equal((await learn(token, second)).status, 429);
  assert.equal(quotaStatus(uid).used, 2);
  assert.equal(calls.length, 2);
});

test('Responses fallback maps native tools, paired results and returned calls without double charging', async t => {
  const { token, uid } = student(1);
  const record = { id: 'lookup-1', name: 'search_learning_records', arguments: '{}', output: { records: [] } };
  const args = JSON.stringify({ reply: '试着解释一下月相变化。' });
  status = 503;
  const fallback = t.mock.method(global, 'fetch', async () => Response.json({
    output: [{ type: 'function_call', call_id: 'teach-2', name: 'teach', arguments: args }],
    usage: { input_tokens: 30, output_tokens: 9, total_tokens: 39 }
  }));
  process.env.RESPONSES_FALLBACK_KEY = 'fallback-test-key';
  try {
    const result = await learn(token, { ...native, toolRounds: [[record]] });
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body).choices[0].message.tool_calls, [
      { type: 'function', id: 'teach-2', function: { name: 'teach', arguments: args } }
    ]);
    const { tools, input, tool_choice } = JSON.parse(fallback.mock.calls[0].arguments[1].body);
    assert.ok(tools.some(tool => tool.name === 'teach' && tool.parameters.type === 'object'));
    assert.equal(tool_choice, 'auto');
    assert.deepEqual(input.slice(-2), [
      { type: 'function_call', call_id: record.id, name: record.name, arguments: '{}' },
      { type: 'function_call_output', call_id: record.id, output: '{"records":[]}' }
    ]);
    assert.equal(quotaStatus(uid).used, 1);
    assert.equal(db.prepare('SELECT SUM(total_tokens) n FROM usage_log WHERE user_id=?').get(uid).n, 39);
  } finally { process.env.RESPONSES_FALLBACK_KEY = ''; }
});

test('an unavailable Monty installation keeps admin JS usable and hides the Python tool', async t => {
  const { token, uid } = student(1);
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(uid);
  // Exercise the installation check without starting another interpreter.
  const { createRequire } = require('node:module');
  const serviceRequire = createRequire(require.resolve('../server/services/learning'));
  const id = serviceRequire.resolve('@pydantic/monty');
  const original = require.cache[id];
  t.after(() => { if (original) require.cache[id] = original; else delete require.cache[id]; });
  require.cache[id] = { loaded: true, exports: { Monty: { create() {} }, findMontyBinary() { throw new Error('uninstalled'); } } };
  const capabilities = JSON.parse((await learn(token)).body);
  assert.equal(capabilities.backendAnalysis, true);
  assert.equal(capabilities.python, false);
  assert.equal((await analyze(token, { ...analysisJob, language: 'python', code: 'sum(data)' })).status, 503);
  assert.equal((await learn(token, native)).status, 200);
  const names = calls[0].body.tools.map(tool => tool.function.name);
  assert.ok(names.includes('run_javascript') && !names.includes('run_python'));
});

test('public page reading requires a signed-in learner, rejects non-public links and accepts no custom headers', async () => {
  const extract = (token, json) => request({ port, path: '/api/learning/extract', token, method: 'POST', json });
  const { token } = student(0);
  assert.equal((await extract(null, { url: 'https://www.w3.org/' })).status, 401);
  assert.equal((await extract(token, { url: 'https://localhost/' })).status, 400);
  assert.equal((await extract(token, { url: 'https://www.w3.org/', headers: {} })).status, 400);
  assert.equal(calls.length, 0);
});
