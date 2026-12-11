'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const gateway = require('../scripts/responses-fallback-deploy.cjs');
test('fallback keeps model name and converts Responses stream incrementally', async () => {
  const oldFetch = global.fetch, previousKey = process.env.RESPONSES_FALLBACK_KEY;
  process.env.RESPONSES_FALLBACK_KEY = 'fake';
  let calls = 0;
  try {
    global.fetch = async (url, options) => {
      if (++calls === 1) return new Response('', {status:429});
      assert.equal(url, 'https://api.gpt.ge/v1/responses');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'future-model'); assert.equal(body.stream, true);
      return new Response('data: {"type":"response.output_text.delta","delta":"评分"}\n\ndata: {"type":"response.completed"}\n\n', {status:200});
    };
    const res = await gateway.stream({base:'https://primary.example',key:'fake'}, {model:'future-model',messages:[{role:'user',content:'test'}],stream:true}, new AbortController().signal);
    const data = await new Response(res.body).text();
    assert.match(data, /评分/); assert.match(data, /finish_reason/); assert.equal(calls, 2);
  } finally { global.fetch = oldFetch; if (previousKey === undefined) delete process.env.RESPONSES_FALLBACK_KEY; else process.env.RESPONSES_FALLBACK_KEY = previousKey; }
});
test('non-stream fallback keeps the requested model and returns completion text', async () => {
  const oldFetch = global.fetch, previousKey = process.env.RESPONSES_FALLBACK_KEY;
  process.env.RESPONSES_FALLBACK_KEY = 'fake';
  try {
    global.fetch = async (url, options) => { assert.equal(JSON.parse(options.body).model, 'future-model'); return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'ok'}]}]}), {status:200}); };
    const result = await gateway.chat({base:'https://primary.example',key:'fake'}, {model:'future-model',messages:[{role:'user',content:'test'}],stream:false}, async () => ({status:429,data:Buffer.from('{}')}));
    assert.equal(JSON.parse(result.response.data).choices[0].message.content, 'ok');
  } finally { global.fetch = oldFetch; if (previousKey === undefined) delete process.env.RESPONSES_FALLBACK_KEY; else process.env.RESPONSES_FALLBACK_KEY = previousKey; }
});
