'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateLocalSchedulerConfig } = require('../server/services/scheduler-config');

test('scheduler configuration remains disabled unless explicitly complete', () => {
  assert.deepEqual(validateLocalSchedulerConfig(), { enabled: false, reason: 'missing_explicit_config' });
  assert.deepEqual(validateLocalSchedulerConfig({ url: 'http://127.0.0.1:8092' }), { enabled: false, reason: 'missing_explicit_config' });
});

test('scheduler configuration rejects non-local destinations', () => {
  assert.deepEqual(validateLocalSchedulerConfig({ url: 'not-a-url', secret: 'x' }), { enabled: false, reason: 'invalid_endpoint' });
  assert.deepEqual(validateLocalSchedulerConfig({ url: 'https://example.test', secret: 'x' }), { enabled: false, reason: 'non_local_endpoint' });
  assert.deepEqual(validateLocalSchedulerConfig({ url: 'http://10.0.0.2:8092', secret: 'x' }), { enabled: false, reason: 'non_local_endpoint' });
});

test('scheduler configuration accepts an explicit localhost endpoint', () => {
  assert.deepEqual(validateLocalSchedulerConfig({ url: 'http://127.0.0.1:8092/', secret: 'local' }), { enabled: true, url: 'http://127.0.0.1:8092', secret: 'local' });
});
