'use strict';

const { readBody, sendJson } = require('../helpers');
const { validJob, analyze } = require('../services/learning-analysis');
const { learningAnalysisBodyLimit } = require('../../js/app/81-smart-learning-analysis-limits');

async function learningAnalysis(req, res) {
  // Only the authenticated session determines the role and quota identity.
  if (req.role !== 'admin') return sendJson(res, 403, { error: 'admin_required' }, req);
  const raw = await readBody(req, learningAnalysisBodyLimit('extended'));
  if (!raw) return sendJson(res, 413, { error: 'input_too_large' }, req);
  let job;
  try { job = JSON.parse(raw.toString('utf8')); } catch (_) {}
  if (!validJob(job)) return sendJson(res, 400, { error: 'invalid_input' }, req);
  if (job.language === 'python' && !require('../services/learning').learningCapabilities(req.role).python)
    return sendJson(res, 503, { error: 'interpreter_unavailable' }, req);
  if (res.destroyed) return;
  const controller = new AbortController();
  const disconnect = () => controller.abort();
  res.once('close', disconnect);
  try {
    const result = await analyze(job, req.uid, controller.signal);
    if (res.destroyed) return;
    const status = ['rate_limit', 'analysis_busy'].includes(result.error) ? 429 : 200;
    sendJson(res, status, result, req);
  } finally { res.removeListener('close', disconnect); }
}

module.exports = { learningAnalysis };
