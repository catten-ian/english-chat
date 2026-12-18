'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { combineSpeaking } = require('../server/services/speaking-assessment');

test('all A–F assessment requests run both providers despite historical single-provider settings', async () => {
  const wav = Buffer.alloc(44 + 16000 * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(i % 4 ? 1000 : -1000, i);
  const calls = [];
  let chivoxRequest;
  const module = { exports: {} };
  const routeSource = readFileSync(require.resolve('../server/routes/speaking'), 'utf8');
  const doubles = {
    '../config': {},
    '../helpers': { readBody: async req => JSON.stringify(req.body), sendJson: (res, status, json) => Object.assign(res, { status, json }) },
    '../rate-limit': { createRateLimiter: () => ({ check: () => ({ ok: true }), hit() {} }) },
    '../services/speaking-assessment': {
      combineSpeaking,
      evaluateXfyunWithChapterRetry: async (pcm, task) => {
        calls.push(['xfyun', task.kind, pcm.length]);
        if (task.kind === 'picture') throw Object.assign(new Error(), { publicMessage: '讯飞拒评' });
        return { overall: 8 };
      },
      evaluateChivox: async (pcm, task, key, options) => {
        chivoxRequest = { task, options };
        calls.push(['chivox', task.kind, pcm.length]);
        return { overall: 9 };
      }
    }
  };
  runInNewContext(routeSource, { module, Buffer, require: name => doubles[name] || require(name) });
  for (const kind of ['sentence', 'paragraph', 'scenario', 'picture', 'topic', 'retell']) {
    for (const mode of [undefined, 'dual', 'xfyun', 'chivox']) {
      const res = {};
      calls.length = 0;
      await module.exports.score({ uid: 'test', body: { mode, kind, references: ['A reference.'], audio: wav.toString('base64') } }, res);
      assert.deepEqual(calls, [['xfyun', kind, 32000], ['chivox', kind, 32000]]);
      assert.equal(res.status, 200);
      assert.equal(res.json.grade.mode, 'dual');
      assert.equal(res.json.grade.scores.chivox.overall, 9);
      assert.equal(res.json.grade.overall, kind === 'picture' ? null : 8.5);
      if (kind === 'picture') assert.equal(res.json.grade.errors.xfyun, '讯飞拒评');
    }
  }
  const res = {};
  await module.exports.score({ uid: 'test', body: {
    assessmentProfile: 'full-mock', kind: 'topic', questionId: 'sh-exam:speaking:shanghai-2027-1-f:1',
    references: ['Project reference.'], examReferences: ['Official reference.'], audio: wav.toString('base64')
  } }, res);
  assert.equal(res.status, 200);
  assert.equal(chivoxRequest.task.id, 'sh-exam:speaking:shanghai-2027-1-f:1');
  assert.equal(chivoxRequest.options.profile, 'full-mock');
  assert.equal(chivoxRequest.task.examReferences[0], 'Official reference.');
});
