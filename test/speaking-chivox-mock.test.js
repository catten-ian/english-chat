'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { chivoxCore, chivoxMockRequest } = require('../server/services/chivox-mock');
const { normalizeChivox } = require('../server/services/speaking-assessment');

test('2027 native mock uses the captured A–F engines and official paper structures', () => {
  const bank = { speaking: [], listening: [] };
  runInNewContext(readFileSync('js/shanghai-2027-exam.js', 'utf8'), { window: { SHANGHAI_PRACTICE_BANK: bank } });
  const tasks = bank.speaking.flatMap(g => g.timedTasks);
  const requests = tasks.map(t => chivoxMockRequest({ ...t, prompt: t.scenario, examReferences: t.referenceAnswers }));
  assert.deepEqual(Array.from(requests, r => r.coreType), [
    'en.sent.child', 'en.sent.child', 'en.pred.exam', 'en.scne.exam', 'en.scne.exam', 'en.prtl.exam',
    'en.scne.exam', 'en.scne.exam', 'en.scne.exam', 'en.scne.exam', 'en.scne.exam', 'en.prtl.exam'
  ]);
  assert.ok(requests.every(r => r.precision === 0.5 && r.rank === 100));
  assert.ok(requests.slice(3).every(r => r.result.details.use_inherit_rank === 1 && r.refText.qid === 'PAPER-130601-QT-000101'));
  assert.equal(requests[2].refText.lm, tasks[2].scenario.replaceAll('’', "'"));
  assert.equal(requests[2].client_params.ext_word_details, 1);
  assert.equal(requests[10].refText.role, 'b');
  assert.deepEqual(Array.from(requests[10].refText.lm, ref => ref.text), Array.from(tasks[10].referenceAnswers));
  assert.equal(chivoxCore(tasks[10]), 'en.scne.exam');
  assert.equal(chivoxCore({ kind: 'topic', prompt: tasks[10].scenario }), 'en.scne.exam');
  assert.equal(chivoxCore({ kind: 'topic', id: 'other-paper:1', section: 'F', prompt: 'Another F1 question.' }), 'en.scne.exam');
  assert.equal(chivoxCore(tasks[11]), 'en.prtl.exam');
  for (const r of [requests[5], requests[11]]) {
    assert.equal(r.keywords, undefined);
    assert.equal(r.keyWords, undefined);
    assert.ok(r.refText.lm.every(item => Object.keys(item).join(',') === 'text'));
  }
  const district = chivoxMockRequest({ id: 'district-retell', kind: 'retell', references: ['Retell reference.'] });
  assert.equal(district.coreType, 'en.prtl.exam');
  assert.deepEqual(district.refText, { lm: [{ text: 'Retell reference.' }] });
});

test('native Chivox preserves half marks and only accepts scaled dimensions with the rank echo', () => {
  const request = chivoxMockRequest({ kind: 'scenario', references: ['Give a response.'] });
  const payload = { eof: 1, request, result: { overall: 85.5, rank: 100, precision: 0.5,
    details: { multi_dim: { cnt: 72.5, flu: 98.5, grammar: 95.5, pron: 100 }, rec: 'My answer.' } } };
  const options = { native: true, profile: 'mock-native', coreType: 'en.scne.exam' };
  const grade = normalizeChivox(payload, options);
  assert.equal(grade.overall, 8.55);
  assert.equal(grade.content, 7.25);
  assert.equal(grade.fluency, 9.85);
  assert.equal(grade.grammar, 9.55);
  assert.equal(grade.pronunciation, 10);
  assert.equal(grade.nativeScores.overall, 85.5);
  assert.equal(grade.nativeMeta.precision, 0.5);
  assert.equal(grade.nativeMeta.unifiedDimensions, true);
  assert.equal(grade.rawDimensions, undefined);
  const unconfirmed = normalizeChivox({ ...payload, request: {} }, options);
  assert.equal(unconfirmed.content, null);
  assert.equal(unconfirmed.rawDimensions.content, 72.5);
  assert.equal(unconfirmed.nativeMeta.unifiedDimensions, false);
  assert.equal(normalizeChivox({ ...payload, result: { ...payload.result, isRejected: true } }, options), null);
});

