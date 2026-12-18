'use strict';

const { ELEVEN_KEY } = require('../config');
const { readBody, sendJson } = require('../helpers');
const { createRateLimiter } = require('../rate-limit');
const { recordUsage } = require('../services/usage');
const { validRecording } = require('./speaking');

const transcriptionRpm = createRateLimiter({ max: 12 });
const transcriptionDaily = createRateLimiter({ max: 120, windowMs: 86400000 });

async function transcribe(req, res) {
  const fail = (status, error) => sendJson(res, status, { error }, req);
  const contentType = (req.headers['content-type'] || '').split(';')[0].trim();
  if (contentType !== 'audio/wav') return fail(415, '录音格式应为 WAV。');
  const key = ELEVEN_KEY();
  if (!key) return fail(503, '语音转写服务尚未配置。');

  const wav = await readBody(req, 44 + 16000 * 2 * 61);
  if (!wav) return fail(413, '录音过长，请在 60 秒内说完。');
  if (!validRecording(wav)) return fail(422, '录音太短或音量太低，请重录。');
  if (!transcriptionRpm.check(req.uid).ok || !transcriptionDaily.check(req.uid).ok) {
    return fail(429, '语音转写次数已达上限，请稍后再试。');
  }
  transcriptionRpm.hit(req.uid);
  transcriptionDaily.hit(req.uid);

  const model = 'scribe_v2';
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'chat.wav');
  form.append('model_id', model);
  form.append('language_code', 'eng');
  form.append('tag_audio_events', 'false');
  const controller = new AbortController();
  const stop = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', stop);
  try {
    if (res.destroyed) return;
    const upstream = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST', headers: { 'xi-api-key': key }, body: form, redirect: 'error',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)])
    });
    recordUsage({ userId: req.uid, provider: 'elevenlabs', kind: 'stt', model, status: upstream.status });
    const result = await upstream.json().catch(() => null);
    if (!upstream.ok || typeof result?.text !== 'string') {
      if (upstream.status === 401 || upstream.status === 403) return fail(503, '语音转写服务未获授权。');
      if (upstream.status === 429) return fail(429, '语音转写服务繁忙，请稍后再试。');
      return fail(502, '语音转写未完成，请稍后再试。');
    }
    return sendJson(res, 200, { text: result.text.trim().slice(0, 8000) }, req);
  } catch (error) {
    if (!controller.signal.aborted) return fail(error.name === 'TimeoutError' ? 504 : 502, '语音转写未完成，请稍后再试。');
  } finally {
    res.removeListener('close', stop);
  }
}

module.exports = { transcribe };

