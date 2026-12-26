'use strict';

// Read-only, anonymous requests for public educational material. Pin a checked
// public address to the TLS connection and check every publisher redirect anew.
const dns = require('node:dns').promises;
const { BlockList, isIP } = require('node:net');
const https = require('node:https');
const zlib = require('node:zlib');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const MAX_BYTES = 2 * 1024 * 1024;
const blocked = new BlockList();
for (const [start, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]
]) blocked.addSubnet(start, bits);
for (const [start, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(start, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function publicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address);
  return family === 6 && !address.includes('%') && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

function publicPage(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\\]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch (_) { return null; }
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(host) ||
      !/^[a-z0-9.-]+\.[a-z]{2,63}$/i.test(host) || /(?:^|\.)(?:localhost|internal|home|local|onion|lan|invalid|test|arpa)$/i.test(host) ||
      host.split('.').some(part => !part || part.length > 63 || part.startsWith('-') || part.endsWith('-'))) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (/(?:token|password|passwd|secret|session|key|signature|credential|authorization|^auth$|^sig$|^code$)/i.test(key)) return null;
    if (/^(?:utm_\w+|gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = '';
  return url.href.length <= 2048 ? url : null;
}

function error(code) { return Object.assign(new Error(code), { reason: code }); }

async function pageAddress(host, signal, lookup = dns.lookup) {
  signal.throwIfAborted();
  let cancel;
  const interruption = new Promise((_, reject) => {
    cancel = () => reject(error('timeout'));
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    const addresses = await Promise.race([lookup(host, { all: true, verbatim: true }), interruption]);
    if (!addresses?.length || addresses.some(item => !publicAddress(item.address))) throw error('restricted_url');
    return addresses.find(item => item.family === 4) || addresses[0];
  } finally { signal.removeEventListener('abort', cancel); }
}

async function readResponse(res) {
  const status = res.statusCode;
  const type = String(res.headers['content-type'] || '').trim().toLowerCase();
  const format = type.split(';')[0].trim();
  const encoding = String(res.headers['content-encoding'] || 'identity').toLowerCase();
  let decoder;
  try {
    if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) return { redirect: res.headers.location };
    if (status !== 200) throw error('page_unavailable');
    if (!['text/html', 'application/xhtml+xml', 'text/plain'].includes(format) ||
        /attachment/i.test(res.headers['content-disposition'] || '')) throw error('unsupported_page');
    if (Number(res.headers['content-length']) > MAX_BYTES) throw error('page_too_large');
    if (encoding === 'gzip') decoder = zlib.createGunzip();
    else if (encoding === 'br') decoder = zlib.createBrotliDecompress();
    else if (encoding === 'deflate') decoder = zlib.createInflate();
    else if (encoding !== 'identity') throw error('unsupported_page');
    let received = 0, size = 0;
    const chunks = [];
    if (decoder) {
      res.on('data', chunk => {
        received += chunk.length;
        if (received > MAX_BYTES) decoder.destroy(error('page_too_large'));
      });
      res.on('error', cause => decoder.destroy(cause));
      res.pipe(decoder);
    }
    for await (const chunk of decoder || res) {
      size += chunk.length;
      if (size > MAX_BYTES) throw error('page_too_large');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ||
      (format !== 'text/plain' && /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1]) || 'utf-8';
    let html;
    try { html = new TextDecoder(charset).decode(bytes); }
    catch (_) { html = bytes.toString('utf8'); }
    return { html, plain: format === 'text/plain' };
  } finally {
    decoder?.destroy();
    res.destroy();
  }
}

async function requestPage(url, signal) {
  const target = await pageAddress(url.hostname, signal);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      signal, agent: false, autoSelectFamily: false, family: target.family,
      lookup: (_host, _options, done) => done(null, target.address, target.family),
      servername: url.hostname, rejectUnauthorized: true, maxHeaderSize: 32768,
      headers: { Accept: 'text/html, application/xhtml+xml, text/plain', 'Accept-Encoding': 'gzip, deflate, br',
        'User-Agent': 'EnglishLearningReader/1.0 (public learning material)' }
    }, res => readResponse(res).then(resolve, reject));
    req.once('error', reject);
  });
}

function parsePage(page, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'learning-web-reader.js'), {
      workerData: page, env: {}, resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 8, stackSizeMb: 3 }
    });
    let done = false;
    function finish(answer) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      void worker.terminate();
      if (answer?.text) resolve(answer);
      else reject(error(signal.aborted ? 'timeout' : 'no_text'));
    }
    const cancel = () => finish(null);
    const timer = setTimeout(cancel, 4000);
    signal.addEventListener('abort', cancel, { once: true });
    worker.once('message', finish);
    worker.once('exit', cancel);
    worker.once('error', cancel);
  });
}

async function extractPage(value, signal, load = requestPage) {
  const deadline = AbortSignal.timeout(14000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    let url = publicPage(value);
    for (let hop = 0; hop <= 3; hop++) {
      if (!url) return { error: 'restricted_url' };
      stop.throwIfAborted();
      const page = await load(url, stop);
      if (page.redirect) {
        url = publicPage(new URL(page.redirect, url).href);
        continue;
      }
      const result = await parsePage(page, stop);
      return { ...result, url: url.href };
    }
    return { error: 'page_unavailable' };
  } catch (cause) {
    return { error: signal?.aborted ? 'cancelled' : deadline.aborted ? 'timeout' : cause.reason || 'page_unavailable' };
  }
}

module.exports = { publicPage, publicAddress, pageAddress, readResponse, extractPage };
