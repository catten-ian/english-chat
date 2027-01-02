/* ============================================================
   AI 英语对话教练 - 静态文件路由（server/routes/static.js）
   安全模型：每个公开 URL 前缀映射到一个独立的物理根目录。
   - 先解码，再逐段校验，最后用 path.resolve + 前缀比较确认没有逃出该根目录
   - 任何 '..' / 反斜杠 / NUL / 绝对路径一律拒绝
   - 扩展名必须在白名单内（不再用 octet-stream 兜底，避免 .env/.db 被下载）
   ============================================================ */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sendJson } = require('../helpers');
const { STATIC_MIME, STATIC_DIRS, INDEX_FILE, GAME_DIR } = require('../config');
const { buildBetaIndex } = require('../../scripts/build-beta-index');
const versionedIndex = new Map();
const crypto = require('node:crypto');

// 严格 CSP：脚本只允许同源外链（所有 inline onclick / <script> 已改为 data-action 委托）；
// 样式保留 'unsafe-inline'（大量 style 属性 / KaTeX 注入）；图片/音频放开 data: 与 blob:
// （头像 dataURL、TTS 与录音为 blob URL）。练习仅允许站内沙箱框架。
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net https://esm.sh",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self' blob: https://cdn.jsdelivr.net https://esm.sh https://dl.polyhaven.org",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

// The main player accepts user-provided media URLs. External resources still
// need to match the original CSP for scripts, fetch, frames and other pages.
const PLAYER_CSP = CSP.replace("media-src 'self' blob:", "media-src 'self' blob: https:");

// Loading WebAssembly is limited to the dedicated calculation worker. The
// document and the sandboxed lesson frame never receive this exception.
const ANALYSIS_WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'";

function renderPublicIndex(html, baseHref, root = path.dirname(INDEX_FILE)) {
  // Public releases restart the server with one immutable set of assets.
  const cacheKey = JSON.stringify([root,baseHref]);
  const cached = versionedIndex.get(cacheKey);
  if (cached?.html === html) return cached.output;
  const output = baseHref === '/english-beta/' ? buildBetaIndex(html, root) :
    html.replace('<base href="./">', '<base href="' + baseHref + '">');
  versionedIndex.set(cacheKey, {html, output});
  return output;
}

// 把 URL 相对路径安全地解析到指定根目录内；失败返回 null
function resolveInside(root, relPath) {
  if (!relPath) return null;
  // 拒绝 NUL、反斜杠（Windows 分隔符）、以及任何形式的父级引用
  if (relPath.includes('\0') || relPath.includes('\\')) return null;
  const segments = relPath.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return null;
  }
  if (path.isAbsolute(relPath)) return null;
  const resolved = path.resolve(root, segments.join(path.sep));
  const rootResolved = path.resolve(root);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) return null;
  return resolved;
}

function sendFile(res, abs, cacheControl, req) {
  const ext = path.extname(abs).toLowerCase();
  const mime = STATIC_MIME[ext];
  if (!mime) { sendJson(res, 404, { error: 'not found' }); return; }
  const policy = abs === INDEX_FILE ? PLAYER_CSP
    : path.basename(abs) === 'learning-analysis-worker.js' ? ANALYSIS_WORKER_CSP
    : CSP;
  fs.readFile(abs, (err, data) => {
    if (err) { sendJson(res, 404, { error: 'not found' }); return; }
    if (!['.js','.css','.html','.json'].includes(ext)) {
      res.writeHead(200, { 'Content-Type':mime,'Cache-Control':cacheControl || 'no-cache',
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':CSP });
      return res.end(data);
    }
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    const version = req && new URL(req.url,'http://localhost').searchParams.get('v');
    const etag = '"' + hash + '"';
    if (version === hash.slice(0,16)) cacheControl = 'public, max-age=31536000, immutable';
    if (req?.headers?.['if-none-match'] === etag) {
      res.writeHead(304, { ETag:etag, 'Cache-Control':cacheControl || 'no-cache' });
      return res.end();
    }
    res.writeHead(200, {
      ETag:etag,
      'Content-Type': mime,
      'Cache-Control': cacheControl || 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': policy
    });
    res.end(data);
  });
}

function isListeningRecording(pathname) {
  return /^\/img\/listening\/(?:exams\/)?[a-z0-9-]+\.mp3$/.test(pathname);
}

function sendListeningRecording(req, res, abs) {
  fs.stat(abs, (error, info) => {
    if (error || !info.isFile() || !info.size) { sendJson(res, 404, { error: 'not found' }); return; }
    const headers = {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    };
    let start = 0;
    let end = info.size - 1;
    const range = req?.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else if (match && match[2]) {
        start = Math.max(0, info.size - Number(match[2]));
      } else {
        start = info.size;
      }
      if (start > end) {
        res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + info.size });
        res.end();
        return;
      }
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + info.size;
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(range ? 206 : 200, headers);
    if (req?.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(abs, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });
}

function serveStatic(res, pathname, opts) {
  // URL pathname 保留百分号编码，需解码以支持中文文件名；解码失败直接拒绝
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (e) { sendJson(res, 400, { error: 'bad request' }); return; }
  // A Vite game build may target a public mount even on a local preview.
  decoded = decoded.replace(/^\/english(?:-beta|-dev)?\/world-game\/assets\//,'/world-game/assets/');
  if (decoded.includes('\0')) { sendJson(res, 400, { error: 'bad request' }); return; }

  if (decoded === '/favicon.ico') {
    sendFile(res, path.join(STATIC_DIRS['/img/'],'icons','favicon.jpg'),'public, max-age=86400');
    return;
  }
  if (decoded === '/help.html' || decoded === '/speaking-exam.html' || decoded === '/speaking-review.html') {
    sendFile(res, path.join(path.dirname(INDEX_FILE), decoded.slice(1)), undefined, opts?.request);
    return;
  }

  // The public dev entry is /english?version=dev.  Its HTML uses relative
  // assets, so serve the dev checkout's index with a base path marker; the
  // reverse proxy maps /english-dev/ to the same checkout for direct checks.
  if (decoded === '/' || decoded === '/index.html') {
    if (opts && opts.baseHref) {
      fs.readFile(INDEX_FILE, 'utf8', (err, html) => {
        if (err) { sendJson(res, 404, { error: 'not found' }); return; }
        let updated;
        try { updated = renderPublicIndex(html, opts.baseHref, path.dirname(INDEX_FILE)); }
        catch (error) {
          console.error('Unable to build public entry page', error.message);
          sendJson(res, 503, { error: 'entry page temporarily unavailable' });
          return;
        }
        res.writeHead(200, { 'Content-Type': STATIC_MIME['.html'], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': PLAYER_CSP });
        res.end(updated);
      });
      return;
    }
    sendFile(res, INDEX_FILE, undefined, opts?.request); return;
  }

  for (const [prefix, root] of Object.entries(STATIC_DIRS)) {
    if (!decoded.startsWith(prefix)) continue;
    if (decoded === prefix) {
      sendFile(res, path.join(root, 'index.html'));
      return;
    }
    const abs = resolveInside(root, decoded.slice(prefix.length));
    if (!abs) { sendJson(res, 404, { error: 'not found' }); return; }
    if (isListeningRecording(decoded)) {
      sendListeningRecording(opts?.request, res, abs);
      return;
    }
    // Music URLs include the source file version, so audio can be kept in the
    // browser cache for a long time without serving a stale replacement.
    const gameAsset = prefix === '/world-game/' && decoded.startsWith('/world-game/assets/');
    const hashed = gameAsset && /-[a-zA-Z0-9_-]{8,}\.(js|css)$/.test(decoded);
    const policy = prefix === '/music/' || hashed ? 'public, max-age=31536000, immutable'
      : gameAsset ? 'public, max-age=3600, must-revalidate' : undefined;
    sendFile(res, abs, policy, opts?.request);
    return;
  }
  sendJson(res, 404, { error: 'not found' });
}

function serveGamePage(res) {
  const file = path.join(GAME_DIR, 'index.html');
  fs.readFile(file, 'utf8', (err, html) => {
    if (err) { sendJson(res, 404, { error: 'game not built' }); return; }
    res.writeHead(200, {
      'Content-Type': STATIC_MIME['.html'],
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP
    });
    const mount = process.env.AI_EN_PUBLIC_BASE || '/';
    const base = /^\/(?:english(?:-beta|-dev)?\/)?$/.test(mount) ? mount : '/';
    res.end(html.replace('<head>', '<head><base href="' + base + 'world-game/">'));
  });
}

module.exports = { serveStatic, serveGamePage, renderPublicIndex, isListeningRecording };
