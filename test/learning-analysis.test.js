'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validJob, analyze } = require('../server/services/learning-analysis');
const [major, minor] = process.versions.node.split('.').map(Number);
const python = major > 22 || major === 22 && minor >= 18;
const job = { language: 'javascript', code: 'return data.reduce((a,b)=>a+b,0)/data.length', data: [6, 9, 18], budget: 'light' };
const run = (language, code, data = job.data, budget = 'light') => analyze({ language, code, data, budget }, 'analysis-' + language);

test('jobs have explicit input, shape, depth, length and value bounds', async () => {
  assert.equal(validJob(job), true);
  assert.equal(validJob({ language: 'python', code: 'sum(data)' }), true);
  for (const override of [{ code: '' }, { code: 'a'.repeat(6001) }, { role: 'admin' }, { language: 'bash' },
    { budget: 'unlimited' }, { budget: { milliseconds: Infinity } }, { budget: 'constructor' },
    { data: 'a'.repeat(56000) }, { data: [Infinity] }, { data: [NaN] }, { data: Array(6501).fill(0) },
    { data: Array.from({ length: 15 }).reduce(x => [x], true) }, { data: { constructor: 'type' } }]) {
    assert.deepEqual(await analyze({ ...job, ...override }, 1), { error: 'invalid_input' });
  }
});

test('standard and extended budgets support larger inputs and results but reject caller-supplied limits', async () => {
  const input = Array.from({ length: 1600 }, (_, i) => ({ index: i, correct: i % 2 === 0, type: 'reading' }));
  const calc = { language: 'javascript', data: input, code: 'return data.filter(x=>x.correct).length' };
  assert.equal(validJob({ ...calc, budget: 'light' }), false);
  assert.equal(validJob({ ...calc, memoryMiB: 512 }), false);
  assert.equal((await analyze(calc, 'standard')).result, 800);
  assert.equal((await analyze({ ...calc, code: 'return new ArrayBuffer(24*1024*1024).byteLength' }, 'standard')).result, 24 * 1024 * 1024);
  assert.equal((await analyze({ ...calc, code: 'return "x".repeat(26000)' }, 'standard')).error, 'output_limit');
  assert.equal((await analyze({ ...calc, budget: 'extended', code: 'return "x".repeat(26000)' }, 'extended')).result.length, 26000);
  assert.equal((await analyze({ ...calc, budget: 'extended', code: 'return "x".repeat(41000)' }, 'extended')).error, 'output_limit');
  assert.equal(validJob({ ...calc, data: 'a'.repeat(4 * 1024 * 1024) }), false);
  assert.equal(validJob({ ...calc, budget: 'extended', data: 'a'.repeat(4 * 1024 * 1024) }), true);
  assert.equal(validJob({ ...calc, budget: 'extended', data: 'a'.repeat(6 * 1024 * 1024) }), false);
});

test('Monty and QuickJS both receive the selected budget', { skip: !python }, async () => {
  const n = await run('python', 'len(data)', Array.from({ length: 8200 }, (_, i) => i), 'standard');
  assert.equal(n.result, 8200);
  assert.equal((await run('python', '"x" * 25000', [], 'standard')).error, 'output_limit');
  assert.equal((await run('python', '"x" * 25000', [], 'extended')).result.length, 25000);
});

test('QuickJS calculates on explicit input, returns logs and starts fresh each time', async () => {
  assert.deepEqual(await analyze(job, 2), { result: 11, printed: '' });
  const records = [{ id: 'a', assisted: false, score: 90 }, { id: 'b', assisted: true, score: 10 }];
  const result = await run('javascript', 'globalThis.previous = data; console.log("记录",data.length); return data.filter(x=>!x.assisted).map(x=>x.score)', records);
  assert.deepEqual(result, { result: [90], printed: '记录 2' });
  const clean = await run('javascript', 'return [typeof previous,typeof document,typeof process,typeof fetch,typeof require]');
  assert.deepEqual(clean.result, Array(5).fill('undefined'));
  assert.equal((await run('javascript', 'return (')).error, 'program_error');
  assert.deepEqual((await run('javascript', 'return new Map([["unique", new Set(data)]])')).result, { unique: job.data });
  assert.equal((await run('javascript', 'return [0/0]')).error, 'unsupported_result');
  assert.equal((await run('javascript', 'return Promise.resolve(2)')).error, 'unsupported_result');
  assert.equal((await run('javascript', 'return data === null', null)).result, true);
});

test('QuickJS enforces time, heap and combined result size', { timeout: 16000 }, async () => {
  assert.equal((await run('javascript', 'while (true) {}')).error, 'time_limit');
  assert.equal((await run('javascript', 'return new ArrayBuffer(32*1024*1024)')).error, 'memory_limit');
  assert.equal((await run('javascript', 'return "x".repeat(7000)')).error, 'output_limit');
  assert.equal((await run('javascript', 'console.log("x".repeat(7000))')).error, 'output_limit');
});

test('Monty returns nested maps and sets as JSON, keeps logs and reports program errors', { skip: !python }, async () => {
  const result = await run('python', 'print(len(data))\n{"stats":{"mean":sum(data)/len(data),"median":sorted(data)[1]},"values":set(data)}');
  assert.deepEqual(result.result.stats, { mean: 11, median: 9 });
  assert.deepEqual([...result.result.values].sort((a, b) => a - b), job.data);
  assert.equal(result.printed.trim(), '3');
  const bad = await run('python', '1 / 0');
  assert.equal(bad.error, 'program_error');
  assert.equal(bad.detail, 'ZeroDivisionError');
});

test('Monty enforces time, memory, printed and returned output limits', { skip: !python, timeout: 16000 }, async () => {
  assert.equal((await run('python', 'while True:\n    pass')).error, 'time_limit');
  assert.equal((await run('python', '[0] * 6000000')).error, 'memory_limit');
  assert.equal((await run('python', 'print("x" * 8000)')).error, 'output_limit');
  assert.equal((await run('python', '"x" * 8000')).error, 'output_limit');
});

test('cancellation releases slots and busy responses do not take another slot', async () => {
  const controller = new AbortController();
  const first = analyze(job, 'a', controller.signal);
  assert.deepEqual(await analyze(job, 'a'), { error: 'analysis_busy' });
  const second = analyze(job, 'b', controller.signal);
  assert.deepEqual(await analyze(job, 'c'), { error: 'analysis_busy' });
  controller.abort();
  for (const result of [await first, await second, await analyze(job, 'c', controller.signal)]) {
    assert.equal(result.error, 'cancelled');
  }
  assert.equal((await analyze(job, 'a')).result, 11);
});

test('even cancelled jobs that started count towards the per-account minute limit', async t => {
  const now = Date.now();
  const time = t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < 20; i++) {
    const controller = new AbortController();
    const pending = analyze(job, 'quota', controller.signal);
    controller.abort();
    assert.equal((await pending).error, 'cancelled');
  }
  assert.equal((await analyze(job, 'quota')).error, 'rate_limit');
  assert.equal((await analyze(job, 'other')).result, 11);
  time.mock.mockImplementation(() => now + 60000);
  assert.equal((await analyze(job, 'quota')).result, 11);
});
