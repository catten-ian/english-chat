'use strict';

const { createHmac } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { XMLParser } = require('fast-xml-parser');

const SPEAKING_TIMEOUT_MS = 65000;
const CHIVOX_ENDPOINT = 'https://fc.cloud.chivox.com/v1/call';
const ISE_ENDPOINT = 'wss://ise-api.xfyun.cn/v2/open-ise';
const ISE_CATEGORIES = { sentence: 'read_sentence', paragraph: 'read_chapter', scenario: 'simple_expression',
  retell: 'retell', picture: 'picture_talk', topic: 'topic' };
const CHIVOX_FUNCTIONS = { sentence: 'en_sentence_eval', paragraph: 'en_paragraph_eval', scenario: 'en_semi_open_eval',
  retell: 'en_open_eval', picture: 'en_open_eval', topic: 'en_open_eval' };
const XML = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', processEntities: false });
const DIMENSIONS = ['pronunciation', 'fluency', 'integrity', 'content', 'grammar', 'vocabulary'];

function scaledScore(value, max) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= max ? Math.round(score * 100 / max) / 10 : null;
}

function normalizeChivox(payload) {
  // The REST call can wrap the engine response in its own result object.
  const engine = payload?.result ?? payload;
  const result = engine?.result ?? engine;
  const dimensions = result?.details?.multi_dim;
  const isTrue = flag => [true, 1, '1', 'true'].includes(flag);
  const isFalse = flag => [false, 0, '0', 'false'].includes(flag);
  const rejected = value => [value?.isRejected, value?.noSpeech, value?.no_speech].some(isTrue) || isFalse(value?.valid);
  if ([payload?.eof, engine?.eof, result?.eof].some(isFalse) ||
      [engine, result].some(rejected) || [10000, 10010].includes(Number(result?.info?.tipId)) ||
      /no (?:valid )?(?:speech|voice)|silent|静音|无有效语音|build network failed|not related english|exception call/i
        .test(JSON.stringify(result?.details?.tips ?? ''))) return null;
  const overall = scaledScore(result?.overall, 100);
  if (overall === null) return null;
  const text = result.recognizedText ?? result.recognition ?? result.transcript ?? result.asr ?? result.details?.rec;
  // The REST functions use the native open-question dimension scales even when
  // the requested overall score is out of 100. Preserve them for display.
  const rawDimensions = {};
  for (const [name, field] of Object.entries({ pronunciation: 'pron', fluency: 'flu', content: 'cnt', grammar: 'grammar' })) {
    const value = dimensions?.[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) rawDimensions[name] = value;
  }
  return {
    overall,
    pronunciation: scaledScore(result.pronunciation ?? result.accuracy ?? result.pron, 100),
    fluency: scaledScore(result.fluency?.overall ?? result.fluency, 100),
    integrity: scaledScore(result.integrity ?? result.completeness, 100),
    content: scaledScore(result.content ?? result.relevance, 100),
    grammar: scaledScore(result.grammar, 100),
    vocabulary: scaledScore(result.vocabulary, 100),
    transcript: typeof text === 'string' ? text.trim().slice(0, 8000) : '',
    ...(typeof text === 'string' && text.trim() ? { transcriptSource: 'chivox' } : {}),
    ...(Object.keys(rawDimensions).length ? { rawDimensions } : {})
  };
}

function iseReport(xml) {
  if (typeof xml !== 'string' || /<!DOCTYPE/i.test(xml)) return null;
  const root = XML.parse(xml).xml_result;
  if (!root) return null;
  return Object.values(root).flatMap(node => Object.entries(node?.rec_paper ?? {}))
    .find(([, node]) => node && typeof node === 'object' && node.total_score != null)?.[1];
}

function normalizeIse(xml) {
  const report = iseReport(xml);
  if (!report || /^(true|1)$/i.test(String(report.is_rejected)) || Number(report.except_info || 0) !== 0) return null;
  const overall = scaledScore(report.total_score, 5);
  if (overall === null) return null;
  // Sentence content is alignment against the reference, even for skipped words.
  const transcript = report.recognition ?? report.rec_text ?? report.recognized_text;
  return {
    overall,
    pronunciation: scaledScore(report.accuracy_score ?? report.pronunciation_score ?? report.phone_score, 5),
    fluency: scaledScore(report.fluency_score, 5),
    integrity: scaledScore(report.integrity_score, 5),
    content: scaledScore(report.content_score ?? report.topic_score, 5),
    grammar: scaledScore(report.grammar_score, 5),
    vocabulary: scaledScore(report.vocabulary_score, 5),
    transcript: typeof transcript === 'string' ? transcript.trim().slice(0, 8000) : '',
    ...(typeof transcript === 'string' && transcript.trim() ? { transcriptSource: 'xfyun' } : {})
  };
}

function combineSpeaking(mode, scores, errors) {
  const values = Object.values(scores);
  const complete = values.length === (mode === 'dual' ? 2 : 1);
  const average = numbers => Math.round(numbers.reduce((sum, value) => sum + value, 0) / numbers.length * 10) / 10;
  const grade = { mode, scores, errors, overall: complete ? average(values.map(value => value.overall)) : null };
  for (const key of DIMENSIONS) {
    const numbers = values.map(value => value[key]);
    grade[key] = complete && numbers.every(Number.isFinite) ? average(numbers) : null;
  }
  const recognized = values.find(value => value.transcript && value.transcriptSource);
  grade.transcript = recognized?.transcript || '';
  if (recognized) grade.transcriptSource = recognized.transcriptSource;
  if (mode === 'dual' && complete) grade.difference = Math.round(Math.abs(scores.xfyun.overall - scores.chivox.overall) * 10) / 10;
  return grade;
}

function speakingError(message) {
  return Object.assign(new Error(message), { publicMessage: message });
}

function iseText(task) {
  const line = value => value.normalize('NFKC').replace(/\[\[exam-image:[^\]]+\]\]/g, ' ')
    .replace(/\s+/g, ' ').replace(/[[\]()]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();
  const retell = task.kind === 'retell' ? task.iseReference : null;
  const alternatives = (retell?.references || task.references).map(line);
  const numbered = alternatives.map((text, index) => (index + 1) + '. ' + text).join('\n');
  if (task.kind === 'sentence' || task.kind === 'paragraph') return '[content]\n' + task.references[0];
  if (task.kind === 'scenario') return '[choice]\n' + numbered + '\n[keywords]\n' +
    alternatives.map(text => (text.toLowerCase().match(/[a-z][a-z'-]+/g) || [])
      .filter(word => !/^(the|this|that|in|at|on|of|and|to|is|it|a|an|be|you|i|can|will|could|do|does)$/.test(word)).join(' '))
      .filter(Boolean).join(' | ');
  const topic = '[topic]\n1. ' + (line(retell?.topic || task.prompt).slice(0, 400) || 'Speaking task') + '\n' +
    alternatives.map((text, index) => '1.' + (index + 1) + '. ' + text).join('\n');
  if (task.kind !== 'retell') return topic;
  const keypoints = retell?.keypoints.map(line) || [...new Set(alternatives.flatMap(text => text.split(/(?<=[.!?]) +/)))];
  return topic + '\n[keypoint]\n' + keypoints.map((text, index) => (index + 1) + '. ' + text).join('\n');
}

function iseUrl(credentials) {
  const url = new URL(ISE_ENDPOINT);
  const date = new Date().toUTCString();
  const input = 'host: ' + url.host + '\ndate: ' + date + '\nGET ' + url.pathname + ' HTTP/1.1';
  const signature = createHmac('sha256', credentials.secret).update(input).digest('base64');
  const authorization = 'api_key="' + credentials.key + '", algorithm="hmac-sha256", headers="host date request-line", signature="' + signature + '"';
  url.search = new URLSearchParams({ authorization: Buffer.from(authorization).toString('base64'), date, host: url.host });
  return url;
}

function evaluateXfyun(pcm, task, credentials) {
  if (!credentials.appId || !credentials.key || !credentials.secret) throw speakingError('讯飞评测尚未配置');
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(iseUrl(credentials));
    const abort = new AbortController();
    const finish = (error, grade) => {
      if (abort.signal.aborted) return;
      abort.abort();
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(grade);
    };
    const timer = setTimeout(() => finish(speakingError('讯飞评测超时')), Math.max(SPEAKING_TIMEOUT_MS, pcm.length / 32 + 25000));
    socket.addEventListener('open', async () => {
      try {
        const put = event => socket.send(JSON.stringify(event));
        put({
          common: { app_id: credentials.appId },
          business: { sub: 'ise', ent: 'en_vip', category: ISE_CATEGORIES[task.kind], cmd: 'ssb',
            text: '\uFEFF' + iseText(task), ttp_skip: true, tte: 'utf-8', rstcd: 'utf8',
            aue: 'raw', auf: 'audio/L16;rate=16000' },
          data: { status: 0, data: '' }
        });
        const started = Date.now();
        for (let offset = 0; offset < pcm.length; offset += 1280) {
          const wait = started + offset / 32 - Date.now();
          if (wait > 0) await delay(wait, undefined, { signal: abort.signal });
          if (abort.signal.aborted) return;
          const last = offset + 1280 >= pcm.length;
          put({ business: { cmd: 'auw', aus: last ? 4 : offset === 0 ? 1 : 2 },
            data: { status: last ? 2 : 1, data: pcm.subarray(offset, offset + 1280).toString('base64') } });
        }
      } catch (_) { finish(speakingError('讯飞录音上传中断')); }
    }, { once: true });
    socket.addEventListener('message', event => {
      try {
        const result = JSON.parse(event.data);
        if (Number(result.code) !== 0) {
          return finish(speakingError('讯飞评测返回错误（' + (Number(result.code) || '未知') + '）'));
        }
        if (result.data?.status !== 2) return;
        const xml = Buffer.from(result.data.data || '', 'base64').toString('utf8');
        const grade = normalizeIse(xml);
        const exception = Number(grade ? 0 : iseReport(xml)?.except_info);
        const reason = exception === 28676 ? '讯飞未能将录音与题目匹配，可试听录音或改用驰声单评'
          : exception === 28673 ? '讯飞未检测到清晰语音，请检查麦克风后重录' : '讯飞未返回有效成绩，请试听录音后重试';
        finish(grade ? null : speakingError(reason), grade);
      } catch (_) { finish(speakingError('讯飞评测结果格式有误')); }
    });
    socket.addEventListener('error', () => finish(speakingError('无法连接讯飞评测服务')));
    socket.addEventListener('close', () => finish(speakingError('讯飞连接在返回成绩前结束')));
  });
}

function encodeMp3(pcm) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', '16000',
      '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1'],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 12000 });
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stdin.on('error', () => {});
    child.once('error', () => reject(speakingError('驰声评测所需的音频编码器不可用')));
    child.once('close', code => {
      if (code === 0 && chunks.length) resolve(Buffer.concat(chunks));
      else reject(speakingError('录音转码失败，请重试'));
    });
    child.stdin.end(pcm);
  });
}

async function evaluateChivox(pcm, task, key) {
  if (!key) throw speakingError('驰声评测尚未配置');
  const name = Object.hasOwn(CHIVOX_FUNCTIONS, task.kind) && CHIVOX_FUNCTIONS[task.kind];
  if (!name) throw speakingError('驰声不支持此口语题型');
  const audio = await encodeMp3(pcm);
  const ref = task.kind === 'sentence' || task.kind === 'paragraph' ? task.references[0]
    : JSON.stringify({ lm: task.references.map(text => ({ text })) });
  const response = await fetch(CHIVOX_ENDPOINT, {
    method: 'POST', redirect: 'error',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, arguments: { ref_text: ref, audio_base64: audio.toString('base64'), rank: 100 } }),
    signal: AbortSignal.timeout(50000)
  });
  const payload = await response.json().catch(() => null);
  const error = payload?.error || payload?.result?.error || payload?.result?.result?.error;
  if (!response.ok || error) {
    const code = String(error?.code || '').match(/^\d+$/)?.[0] || error?.message?.match(/\bid:(\d+)\b/)?.[1];
    if (/no (?:valid )?(?:speech|voice)|silent|静音|无有效语音/i.test(error?.message || '')) {
      throw speakingError('驰声未检测到有效语音，请试听后重录');
    }
    throw speakingError('驰声评测暂未完成' + (code ? '（' + code + '）' : ''));
  }
  const grade = normalizeChivox(payload);
  if (!grade) throw speakingError('驰声未返回有效成绩，请试听录音后重试');
  return grade;
}

module.exports = { evaluateXfyun, evaluateChivox, combineSpeaking, normalizeIse, normalizeChivox, iseText };
