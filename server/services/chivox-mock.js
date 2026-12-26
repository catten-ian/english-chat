'use strict';

const { createHash, randomUUID } = require('node:crypto');

const BASE_CORES = Object.freeze({
  sentence: 'en.sent.score', paragraph: 'en.pred.score', scenario: 'en.scne.exam',
  retell: 'en.prtl.exam', picture: 'en.prtl.exam', topic: 'en.prtl.exam'
});
const SHANGHAI_2027 = /^sh-exam:speaking:shanghai-2027-1-(a:[12]|b|c:[12]|d|e:[1-4]|f:[12])$/;
const F1_PROMPT = 'The speaker talks about ways to build a positive self-concept. List the two ways.';
// Captured on the 2027-1 Shanghai mock's start frames; this is a paper label, not a credential.
const SHANGHAI_2027_QID = 'PAPER-130601-QT-000101';

function chivoxCore(task, mock = false) {
  const question = SHANGHAI_2027.exec(task.id || '')?.[1];
  if (task.kind === 'topic' && (question === 'f:1' || task.prompt === F1_PROMPT ||
      task.section === 'F' && /(?:[:\-])1$/.test(task.id || ''))) return 'en.scne.exam';
  if (mock && task.kind === 'sentence' && question?.startsWith('a:')) return 'en.sent.child';
  if (mock && task.kind === 'paragraph' && question === 'b') return 'en.pred.exam';
  return Object.hasOwn(BASE_CORES, task.kind) ? BASE_CORES[task.kind] : undefined;
}

function chivoxReference(task, core, mock = false) {
  const shanghaiMock = mock && SHANGHAI_2027.test(task.id || '');
  const refs = shanghaiMock && task.examReferences?.length ? task.examReferences : task.references;
  const normal = text => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const qid = shanghaiMock ? { qid: SHANGHAI_2027_QID } : {};
  if (core === 'en.pred.exam') return { ...qid, lm: normal(refs[0]) };
  if (core === 'en.scne.exam') return {
    ...qid, role: 'b', lm: refs.map(text => ({ text: normal(text), active: '1', role: 'b', answer: 1 }))
  };
  if (core === 'en.prtl.exam') return { ...qid, lm: refs.map(text => ({ text: normal(text) })) };
  return normal(refs[0]);
}

function chivoxMockRequest(task) {
  const coreType = chivoxCore(task, true);
  const request = { coreType, rank: 100, precision: 0.5, attachAudioUrl: 1,
    refText: chivoxReference(task, coreType, true) };
  if (coreType === 'en.scne.exam' || coreType === 'en.prtl.exam') {
    request.result = { details: { use_inherit_rank: 1 } };
  }
  if (coreType === 'en.pred.exam') {
    request.client_params = { ext_subitem_rank4: 0, ext_word_details: 1, ext_phn_details: 1, ext_cur_snt: 1 };
  }
  // Our app already stores the original recording. Don't request a vendor-hosted
  // audio link or add keywords to picture / open response.
  return request;
}

function nativeChivoxUrl(credentials, core) {
  if (!credentials?.appKey || !credentials?.secretKey || !credentials?.url) return null;
  try {
    const url = new URL(credentials.url);
    if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash) return null;
    url.pathname = url.pathname.replace(/\/+$/, '') + '/' + core;
    url.searchParams.set('appkey', credentials.appKey);
    return url;
  } catch (_) {
    return null;
  }
}

function requestChivoxMock(url, credentials, request, audio) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let finished = false;
    const fail = message => finish(Object.assign(new Error(message), { publicMessage: message }));
    const finish = (error, payload) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { socket.close(); } catch (_) {}
      if (error) reject(error);
      else resolve(payload);
    };
    const timer = setTimeout(() => fail('驰声原生考试评测超时'), 50000);
    const send = payload => socket.send(JSON.stringify(payload));
    socket.addEventListener('open', () => {
      try {
        const timestamp = String(Date.now());
        const app = {
          applicationId: credentials.appKey, timestamp, alg: 'sha256',
          sig: createHash('sha256').update(credentials.appKey + timestamp + credentials.secretKey).digest('hex')
        };
        send({ cmd: 'connect', param: { app } });
        send({ cmd: 'start', param: {
          app, request: { ...request, tokenId: randomUUID() },
          audio: { audioType: 'mp3', sampleRate: 16000, sampleBytes: 2, channel: 1 }
        } });
        for (let i = 0; i < audio.length; i += 4096) socket.send(audio.subarray(i, i + 4096));
        // The native WebSocket contract ends the stream with an empty binary
        // frame. The REST compatibility endpoint has no equivalent.
        socket.send(Buffer.alloc(0));
      } catch (_) { fail('驰声原生考试录音发送失败'); }
    }, { once: true });
    socket.addEventListener('message', ({ data }) => {
      try {
        const payload = JSON.parse(data);
        const code = Number(payload.errId || payload.result?.errId || payload.error?.code);
        if (Number.isInteger(code) && code !== 0) return fail('驰声原生考试评测返回错误（' + code + '）');
        if ([1, '1', true, 'true'].includes(payload.eof)) finish(null, payload);
      } catch (_) { fail('驰声原生考试评测返回格式有误'); }
    });
    socket.addEventListener('error', () => fail('无法连接驰声原生考试评测服务'));
    socket.addEventListener('close', () => fail('驰声原生考试连接在返回成绩前结束'));
  });
}

module.exports = { chivoxCore, chivoxReference, chivoxMockRequest, nativeChivoxUrl, requestChivoxMock };
