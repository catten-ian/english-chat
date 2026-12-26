'use strict';

const { fork } = require('node:child_process');
const path = require('node:path');
const { learningAnalysisLimits, learningAnalysisInputSize } = require('../../js/app/81-smart-learning-analysis-limits');
const running = new Set();
const usage = new Map();

function validJob(job) {
  const limits = learningAnalysisLimits(job?.budget);
  if (!limits || !job || typeof job !== 'object' || !['python', 'javascript'].includes(job.language) ||
    typeof job.code !== 'string' || !job.code.trim() || job.code.length > limits.code ||
    Object.keys(job).some(key => !['language', 'code', 'data', 'budget'].includes(key))) return false;
  try { return !!learningAnalysisInputSize(job.data, limits); } catch (_) { return false; }
}

async function analyze(job, uid, signal) {
  if (signal?.aborted) return { error: 'cancelled' };
  const now = Date.now();
  const recent = (usage.get(uid) || []).filter(at => at > now - 60000);
  if (running.size >= 2 || running.has(uid)) return { error: 'analysis_busy' };
  if (recent.length >= 20) return { error: 'rate_limit' };
  if (!validJob(job)) return { error: 'invalid_input' };
  const limits = learningAnalysisLimits(job.budget);
  const executionDeadline = limits.milliseconds + 3000;
  running.add(uid);
  usage.set(uid, [...recent, now]);
  try {
    return await new Promise(resolve => {
      const child = fork(path.join(__dirname, 'learning-analysis-child.js'), [], {
        execArgv: ['--max-old-space-size=' + (limits.memoryMiB + 48), '--max-semi-space-size=4'],
        env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : {},
        silent: true, windowsHide: true
      });
      let done = false;
      const finish = output => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (child.exitCode == null) child.kill('SIGKILL');
        resolve(output);
      };
      const abort = () => finish({ error: 'cancelled' });
      // Monty launches its own interpreter process. Do not charge cold start
      // against the execution deadline. Only the host can mark it ready.
      let starting = job.language === 'python';
      const timeout = () => finish({ error: 'time_limit' });
      let timer = setTimeout(timeout, starting ? 8000 : executionDeadline);
      signal?.addEventListener('abort', abort, { once: true });
      child.once('error', () => finish({ error: 'interpreter_unavailable' }));
      child.once('exit', () => finish({ error: 'resource_limit' }));
      child.on('message', msg => {
        if (done) return;
        if (starting && msg === 'interpreter_ready') {
          starting = false;
          clearTimeout(timer);
          timer = setTimeout(timeout, executionDeadline);
          return;
        }
        finish(msg && typeof msg === 'object' && JSON.stringify(msg).length <= limits.output ? msg : { error: 'output_limit' });
      });
      child.send({ language: job.language, budget: job.budget, code: job.code, data: job.data === undefined ? [] : job.data },
        error => { if (error) finish({ error: 'interpreter_unavailable' }); });
    });
  } catch (_) { return { error: 'interpreter_unavailable' }; }
  finally { running.delete(uid); }
}

module.exports = { validJob, analyze };
