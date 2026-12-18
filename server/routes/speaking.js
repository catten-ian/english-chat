'use strict';

const { CHIVOX_KEY, SPEAKING_XFYUN } = require('../config');
const { DATA_DIR } = require('../config');
const { readBody, sendJson } = require('../helpers');
const { createRateLimiter } = require('../rate-limit');
const { evaluateXfyunWithChapterRetry, evaluateChivox, combineSpeaking, normalizeChivox } = require('../services/speaking-assessment');
const fs = require('node:fs');
const path = require('node:path');

const kinds = new Set(['sentence', 'paragraph', 'scenario', 'retell', 'picture', 'topic']);
const providers = ['xfyun', 'chivox'];
const acceptedModes = new Set(['dual', ...providers]);
const labels = { xfyun: '讯飞', chivox: '驰声' };
const limit = createRateLimiter({ max: 16 });
const daily = createRateLimiter({ max: 120, windowMs: 86400000 });
const active = new Set();
const sampleRate = 16000;
const maxAudio = 44 + sampleRate * 2 * 120;
const recordingBodyLimit = Math.ceil(maxAudio / 3) * 4 + 64 * 1024;
const recordingIdPattern = /^[A-Za-z0-9_-]{8,80}$/;

function recordingPath(uid, id) {
  if (!recordingIdPattern.test(id)) return null;
  return path.join(DATA_DIR, 'speaking-recordings', String(uid), id + '.wav');
}

function validRecording(wav) {
  if (wav.length < 44 + sampleRate * 2 * 0.4 || wav.length > maxAudio ||
      wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
      wav.readUInt32LE(4) !== wav.length - 8 || wav.readUInt32LE(16) !== 16 ||
      wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 ||
      wav.readUInt32LE(24) !== sampleRate || wav.readUInt32LE(28) !== sampleRate * 2 ||
      wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
      wav.toString('ascii', 36, 40) !== 'data' || wav.readUInt32LE(40) !== wav.length - 44 ||
      wav.length % 2) return false;
  // Reject digital silence and isolated clicks before sending audio upstream.
  let audibleWindows = 0;
  for (let start = 44; start + 640 <= wav.length; start += 640) {
    let energy = 0;
    for (let i = start; i < start + 640; i += 2) energy += wav.readInt16LE(i) ** 2;
    if (energy / 320 >= 64 ** 2 && ++audibleWindows >= 5) return true;
  }
  return false;
}

async function score(req, res) {
  const fail = (status, error) => sendJson(res, status, { error }, req);
  const key = String(req.uid);
  if (!limit.check(key).ok || !daily.check(key).ok || active.has(key) || active.size >= 8) {
    return fail(429, '口语评测请求较多，请稍后再试');
  }
  active.add(key);
  try {
    const raw = await readBody(req, Math.ceil(maxAudio / 3) * 4 + 64 * 1024);
    if (!raw) return fail(413, '录音文件过大');
    let body;
    try { body = JSON.parse(raw); } catch (_) { return fail(400, '口语评测请求格式错误'); }
    // Older clients may still submit a single-engine mode. Always run both.
    const mode = 'dual';
    const kind = body?.kind === 'response' ? 'scenario' : body?.kind;
    const references = Array.isArray(body?.references) ? body.references : [body?.reference];
    const encoded = body?.audio;
    const mock = body?.assessmentProfile === 'full-mock';
    const validRefs = refs => Array.isArray(refs) && refs.length >= 1 && refs.length <= 12 &&
      refs.every(ref => typeof ref === 'string' && ref.trim() && ref.length <= 5000);
    if ((body?.mode !== undefined && !acceptedModes.has(body.mode)) || !kinds.has(kind) ||
        !validRefs(references) || typeof encoded !== 'string' ||
        encoded.length > Math.ceil(maxAudio / 3) * 4) return fail(400, '口语题目或录音格式有误');
    const task = { kind, references: references.map(ref => ref.trim()),
      prompt: typeof body.prompt === 'string' ? body.prompt.slice(0, 1500) : '' };
    if (typeof body.section === 'string' && /^[A-F]$/i.test(body.section)) task.section = body.section.toUpperCase();
    if (typeof body.questionId === 'string' && body.questionId.length <= 250) task.id = body.questionId;
    if (mock && body.examReferences !== undefined) {
      if (!validRefs(body.examReferences)) return fail(400, '口语考卷参考格式有误');
      task.examReferences = body.examReferences.map(ref => ref.trim());
    }
    if ((['retell', 'topic', 'picture'].includes(kind)) && body.iseReference !== undefined) {
      const { topic, references: variants, keypoints } = body.iseReference || {};
      const validLines = lines => Array.isArray(lines) && lines.length > 0 && lines.length <= 12 &&
        lines.every(line => typeof line === 'string' && line.trim() && line.length <= 1500);
      if ((kind === 'retell' && (!validLines(variants) || !validLines(keypoints) || !validLines([topic]))) || (kind === 'topic' && !validLines(variants)) || (kind === 'picture' && !validLines(keypoints))) {
        return fail(400, '讯飞口语参考格式有误');
      }
      task.iseReference = kind === 'retell' ? { topic, references: variants, keypoints } : kind === 'picture' ? { keypoints } : { references: variants };
    }
    const wav = Buffer.from(encoded, 'base64');
    if (!validRecording(wav)) return fail(422, '录音太短、格式不符或声音太小，请试听后重录');
    limit.hit(key);
    daily.hit(key);
    const pcm = wav.subarray(44);
    const scores = {};
    const errors = {};
    const names = providers;
    const results = await Promise.allSettled(names.map(async name => name === 'xfyun'
      ? evaluateXfyunWithChapterRetry(pcm, task, SPEAKING_XFYUN)
      : evaluateChivox(pcm, task, CHIVOX_KEY, { profile: mock ? 'full-mock' : undefined })));
    for (const [index, result] of results.entries()) {
      const name = names[index];
      if (result.status === 'fulfilled') scores[name] = result.value;
      else errors[name] = result.reason?.publicMessage || labels[name] +
        (result.reason?.name === 'TimeoutError' ? '评测超时' : '评测未完成，请用本次录音重试');
    }
    const grade = combineSpeaking(mode, scores, errors);
    return sendJson(res, Object.keys(scores).length ? 200 : 502,
      Object.keys(scores).length ? { grade } : { error: Object.values(errors).join('；'), grade }, req);
  } catch (error) {
    return fail(error.name === 'TimeoutError' ? 504 : 502, '口语评分暂未完成，请用本次录音重试');
  } finally {
    active.delete(key);
  }
}

async function uploadRecording(req, res) {
  const fail = (status, error) => sendJson(res, status, { error }, req);
  const raw = await readBody(req, recordingBodyLimit);
  if (!raw) return fail(413, '录音文件过大');
  let body;
  try { body = JSON.parse(raw); } catch (_) { return fail(400, '录音上传格式错误'); }
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!recordingPath(req.uid, id) || typeof body?.audio !== 'string' ||
      body.audio.length > Math.ceil(maxAudio / 3) * 4) return fail(400, '录音上传格式有误');
  let wav;
  try { wav = Buffer.from(body.audio, 'base64'); } catch (_) { return fail(400, '录音编码有误'); }
  if (!validRecording(wav)) return fail(422, '录音太短、格式不符或声音太小，请试听后重录');
  const target = recordingPath(req.uid, id);
  const dir = path.dirname(target);
  const temporary = target + '.tmp-' + process.pid + '-' + Date.now();
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(temporary, wav, { flag: 'wx', mode: 0o600 });
    await fs.promises.rename(temporary, target);
    return sendJson(res, 200, { status: 'saved', id, size: wav.length }, req);
  } catch (error) {
    await fs.promises.unlink(temporary).catch(() => {});
    return fail(500, '录音保存失败，请重试');
  }
}

async function downloadRecording(req, res, id) {
  const target = recordingPath(req.uid, id);
  if (!target) return sendJson(res, 400, { error: '录音编号有误' }, req);
  try {
    const info = await fs.promises.stat(target);
    if (!info.isFile() || info.size > maxAudio) throw new Error('invalid recording');
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': info.size,
      'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
  } catch (_) { sendJson(res, 404, { error: '录音不存在' }, req); }
}

module.exports = { score, uploadRecording, downloadRecording, validRecording, normalizeSpeakingResult: normalizeChivox };

