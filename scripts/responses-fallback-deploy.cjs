'use strict';

// Shared by the independently deployed versions. All credentials remain in the
// service environment; the selected model is sent unchanged to both endpoints.
const DEFAULT_MODEL = () => process.env.AIHUB8_MODEL || 'gpt-6.1-terra';
function provider() {
  return { id: 'aihub8', base: (process.env.AIHUB8_BASE || 'https://api.aihub8.top').replace(/\/+$/, ''), key: process.env.AIHUB8_API_KEY || '', personal: false, configured: !!process.env.AIHUB8_API_KEY };
}
function responsesPayload(payload) {
  const input = payload.messages.map(({role, content}) => ({role, content: Array.isArray(content) ? content.map(part => part.type === 'image_url' ? {type:'input_image', image_url:part.image_url.url} : {type:'input_text', text:part.text}) : content}));
  const body = {model:payload.model, input, stream:!!payload.stream};
  if (payload.max_tokens != null) body.max_output_tokens = payload.max_tokens;
  if (payload.reasoning_effort) body.reasoning = {effort:payload.reasoning_effort};
  return body;
}
async function fallback(payload, signal) {
  return fetch((process.env.RESPONSES_FALLBACK_BASE || 'https://api.gpt.ge').replace(/\/+$/, '') + '/v1/responses', {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + process.env.RESPONSES_FALLBACK_KEY}, body:JSON.stringify(responsesPayload(payload)), signal, redirect:'error'});
}
const eligible = status => status === 404 || status === 429 || status >= 500;
async function chat(primary, payload, proxyRequest, signal) {
  let response;
  try { response = await proxyRequest(primary.base + '/v1/chat/completions', Buffer.from(JSON.stringify(payload)), {'Content-Type':'application/json', Accept:'application/json', Authorization:'Bearer ' + primary.key}, undefined, 'POST', signal); }
  catch (_) { response = {status:502, data:Buffer.from('{"error":"proxy_failed"}')}; }
  if (!eligible(response.status) || !process.env.RESPONSES_FALLBACK_KEY || signal?.aborted) return {response, provider:primary};
  try {
    const retry = await fallback(payload, signal);
    if (!retry.ok) return {response:{status:retry.status, data:Buffer.from('{"error":"fallback_upstream_error"}')}, provider:{id:'responses_fallback',personal:false}};
    const data = await retry.json();
    const text = data.output_text || (data.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text || '').join('');
    return {response:{status:200,data:Buffer.from(JSON.stringify({model:payload.model,choices:[{message:{content:text}}]}))}, provider:{id:'responses_fallback',personal:false}};
  } catch (_) { return {response:{status:502,data:Buffer.from('{"error":"fallback_proxy_failed"}')},provider:primary}; }
}
async function stream(primary, payload, signal) {
  let response;
  try { response = await fetch(primary.base + '/v1/chat/completions', {method:'POST', headers:{'Content-Type':'application/json', Accept:'text/event-stream', 'Accept-Encoding':'identity', Authorization:'Bearer ' + primary.key}, body:JSON.stringify(payload), signal, redirect:'error'}); }
  catch (error) { if (signal.aborted || !process.env.RESPONSES_FALLBACK_KEY) throw error; }
  if ((response && !eligible(response.status)) || !process.env.RESPONSES_FALLBACK_KEY || signal.aborted) return response;
  if (response?.body) await response.body.cancel();
  const retry = await fallback(payload, signal);
  if (!retry.ok || !retry.body) return retry;
  const reader = retry.body.getReader(), decoder = new TextDecoder(), encoder = new TextEncoder();
  let buffer = '';
  const body = new ReadableStream({
    async start(controller) {
      try {
        while (true) {
          const {value, done} = await reader.read();
          buffer += decoder.decode(value || new Uint8Array(), {stream:!done});
          const frames = buffer.split(/\r?\n\r?\n/); buffer = frames.pop();
          if (done && buffer.trim()) frames.push(buffer);
          for (const frame of frames) {
            const raw = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
            if (!raw || raw === '[DONE]') continue;
            let event; try { event = JSON.parse(raw); } catch (_) { continue; }
            let out;
            if (event.type === 'response.output_text.delta') out = {choices:[{delta:{content:event.delta || ''}}]};
            else if (event.type === 'response.completed') out = {choices:[{delta:{},finish_reason:'stop'}]};
            else if (event.type === 'response.failed' || event.type === 'error') out = {error:'fallback_stream_failed'};
            if (out) controller.enqueue(encoder.encode('data: ' + JSON.stringify(out) + '\n\n'));
          }
          if (done) break;
        }
        controller.close();
      } catch (error) { controller.error(error); }
    },
    cancel() { return reader.cancel(); }
  });
  return {ok:true,status:200,body};
}
module.exports = {DEFAULT_MODEL, provider, chat, stream};
