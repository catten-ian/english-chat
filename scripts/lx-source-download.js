#!/usr/bin/env node
'use strict';

/*
 * Run one LX Music custom source in a small, isolated compatibility shell.
 * This deliberately supports only source discovery, search and musicUrl.
 * It never calls LX Music's player API and never evaluates source code with
 * access to the application process or filesystem.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULT_SOURCES = [
  'changqing', 'feichangdao', 'fish', 'flower', 'grass', 'helloworld', 'huanyin', 'huibq',
  'hyw', 'ikun', 'jiexiang', 'juhe', 'lx', 'qdy', 'qingliang', 'sixyin', 'suyin', 'xinghai', 'xinglan', 'yuningxi',
].map(name => `https://raw.githubusercontent.com/pdone/lx-music-source/main/${name}/latest.js`);
const SOURCE_URLS = (process.env.LX_SOURCE_URLS || process.env.LX_SOURCE_URL || DEFAULT_SOURCES.join(','))
  .split(',').map(value => value.trim()).filter(Boolean);
const OUTPUT_DIR = path.resolve(process.env.LX_OUTPUT_DIR || path.join(__dirname, '..', 'music'));
const ALLOWED_HOSTS = new Set(['api.xcvts.cn']);
const queries = process.argv.slice(2);
process.on('unhandledRejection', error => {
  console.error(JSON.stringify({ sourceRuntimeWarning: String(error?.message || error) }));
});
if (!queries.length) {
  console.error('Usage: node scripts/lx-source-download.js "song title artist" [...]');
  process.exit(2);
}

function request(url, options = {}, callback) {
  const target = new URL(url);
  if (!ALLOWED_HOSTS.has(target.hostname)) throw new Error(`blocked source host: ${target.hostname}`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(Number(options.timeout) || 15000, 60000));
  fetch(url, {
    method: options.method || 'GET', headers: options.headers,
    body: options.body, signal: controller.signal,
  }).then(async response => {
    let body = await response.text();
    try { body = JSON.parse(body); } catch (_) {}
    callback(null, { statusCode: response.status, statusMessage: response.statusText, headers: Object.fromEntries(response.headers), body });
  }).catch(error => callback(error)).finally(() => clearTimeout(timeout));
  return () => controller.abort();
}

async function loadSource(sourceUrl) {
  let response;
  let lastError;
  for (const url of [sourceUrl, sourceUrl.replace('https://raw.githubusercontent.com/', 'https://gh-proxy.org/raw.githubusercontent.com/')]) {
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (response.ok) break;
      lastError = new Error(`source download HTTP ${response.status}`);
    } catch (error) { lastError = error; }
  }
  if (!response?.ok) throw lastError || new Error('source download failed');
  const script = await response.text();
  // LX source files are arbitrary code. Never provide Node capabilities, and
  // reject scripts that explicitly try to reach them before evaluating.
  if (/\b(?:process|require|child_process|shutdown|poweroff)\b|\bimport\s*\(|\beval\s*\(|\bnew\s+Function\b/i.test(script)) {
    throw new Error('source requires a privileged or dynamic Node capability; skipped');
  }
  // Permit only hosts explicitly present in the downloaded source. This keeps
  // the compatibility shell bounded while allowing a source's documented
  // fallback chain to work.
  for (const match of script.matchAll(/https?:\/\/([^/\s"'`]+)/g)) ALLOWED_HOSTS.add(match[1].toLowerCase());
  let requestHandler = null;
  let sourceInfo = null;
  const EVENT_NAMES = { request: 'request', inited: 'inited', updateAlert: 'updateAlert' };
  const lx = {
    EVENT_NAMES, version: '2.7.0',
    request,
    on(name, handler) {
      if (name !== EVENT_NAMES.request) throw new Error(`unsupported source event: ${name}`);
      requestHandler = handler;
      return Promise.resolve();
    },
    send(name, data) {
      if (name === EVENT_NAMES.inited) sourceInfo = data;
      else if (name !== EVENT_NAMES.updateAlert) throw new Error(`unsupported source event: ${name}`);
      return Promise.resolve();
    },
  };
  const sandbox = {
    lx, globalThis: null, console: { log() {}, error() {} },
    setTimeout, clearTimeout, Promise, Map, Math, Date, URL,
    encodeURIComponent, decodeURIComponent, Error, JSON,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(script, sandbox, { timeout: 5000, filename: 'lx-source.js' });
  await new Promise(resolve => setTimeout(resolve, 1500));
  if (!requestHandler || !sourceInfo) throw new Error('source did not initialize');
  if (process.env.LX_DEBUG_SOURCE === '1') console.error(JSON.stringify(sourceInfo));
  return { requestHandler, sourceInfo };
}

function safeName(value) {
  return String(value || 'track').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 150) || 'track';
}

async function download(url, file) {
  const target = new URL(url);
  if (!/^https?:$/.test(target.protocol)) throw new Error('unsupported audio URL protocol');
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`audio download HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length < 10000) throw new Error(`audio response too small (${data.length} bytes)`);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT_DIR, file), data, { flag: 'wx' });
  return data.length;
}

(async () => {
  for (const sourceUrl of SOURCE_URLS) {
    const name = new URL(sourceUrl).pathname.split('/').at(-2) || sourceUrl;
    try {
      const { requestHandler, sourceInfo } = await loadSource(sourceUrl);
      const actionsFor = value => Array.isArray(value?.actions) ? value.actions : Object.keys(value?.actions || {});
      const searchable = Object.keys(sourceInfo.sources || {}).filter(key =>
        actionsFor(sourceInfo.sources[key]).some(action => /search/i.test(action))
      );
      const source = process.env.LX_SOURCE_PLATFORM || searchable[0];
      if (!source) throw new Error('source exposes no platforms');
      const searchAction = process.env.LX_SOURCE_ACTION || actionsFor(sourceInfo.sources[source]).find(action => /search/i.test(action));
      if (!searchAction) throw new Error('source exposes only URL resolving; it has no search action');
      const results = [];
      for (const keyword of queries) {
        const found = await requestHandler({ source, action: searchAction, info: { keyword, page: 1, pagesize: 5, limit: 5 } });
        const rows = Array.isArray(found) ? found : found?.list;
        if (Array.isArray(rows)) results.push(...rows);
        if (results.length) break;
      }
      if (!results.length) { console.log(JSON.stringify({ source: name, ok: false, stage: 'search', error: 'search action returned no results', triedPlatform: source, searchAction })); continue; }
      console.log(JSON.stringify({ source: name, ok: true, stage: 'search', count: results.length }));
      const seen = new Set();
      for (const item of results) {
        if (seen.size >= 1) break;
        const key = `${item.name}\u0000${item.singer || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const resolved = await requestHandler({ source: item.source || source, action: 'musicUrl', info: { type: '320k', musicInfo: item } });
        const url = typeof resolved === 'string' ? resolved : resolved?.url;
        if (!url) continue;
        const filename = safeName(`${item.name}${item.singer ? ` - ${item.singer}` : ''}.mp3`);
        try {
          const bytes = await download(url, filename);
          console.log(JSON.stringify({ source: name, ok: true, stage: 'download', name: item.name, singer: item.singer || '', file: filename, bytes }));
        } catch (error) {
          console.error(JSON.stringify({ source: name, ok: false, stage: 'download', name: item.name, error: error.message }));
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ source: name, ok: false, stage: 'init-or-search', error: error.message }));
    }
  }
})().then(() => process.exit(0), error => { console.error(error.stack || error.message); process.exit(1); });
