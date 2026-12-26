'use strict';

const { readBody, sendJson } = require('../helpers');
const { extractPage, publicPage } = require('../services/learning-web');

const active = new Set();
const recent = new Map();
async function learningExtract(req, res) {
  const raw = await readBody(req, 4096);
  if (!raw) return sendJson(res, 413, { error: 'input_too_large' }, req);
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch (_) {}
  if (!body || Object.keys(body).length !== 1 || !publicPage(body.url))
    return sendJson(res, 400, { error: 'restricted_url' }, req);
  if (res.destroyed) return;
  const now = Date.now();
  for (const [key, times] of recent) if (times.at(-1) <= now - 60000) recent.delete(key);
  const times = (recent.get(req.uid) || []).filter(t => t > now - 60000);
  if (active.has(req.uid) || active.size >= 6 || times.length >= 12)
    return sendJson(res, 429, { error: 'rate_limit' }, req);
  recent.set(req.uid, [...times, now]);
  active.add(req.uid);
  const controller = new AbortController();
  const stop = () => controller.abort();
  res.once('close', stop);
  try {
    const result = await extractPage(body.url, controller.signal);
    if (!res.destroyed) sendJson(res, result.error ? 422 : 200, result, req);
  } finally {
    active.delete(req.uid);
    res.removeListener('close', stop);
  }
}

module.exports = { learningExtract };
