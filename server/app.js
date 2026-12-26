/* ============================================================
   AI 英语对话教练 - HTTP 组装（server/app.js）
   - HTTP 生命周期与鉴权边界；API 由 routes/registry.js 按方法和路径分发
   - 鉴权门槛：除 health / login / music / 静态外全部需要 Bearer token
   - 生命周期：优雅关闭（SIGINT/SIGTERM/SIGBREAK）+ 定时 WAL checkpoint
   ============================================================ */
'use strict';

const http = require('node:http');

const { corsHeaders, sendJson } = require('./helpers');
const { MINIMAX_KEY, ELEVEN_KEY, BACKUP_INTERVAL_MIN } = require('./config');
const { db, checkpointWal, pruneSessions } = require('./db');
const { auth, seedUsers } = require('./auth');
const { startBackupScheduler } = require('./services/backup');
const logger = require('./services/logger');

const conversationSync = require('./services/conversation-sync');
const worldGameRoutes = require('./routes/world-game');
const { serveStatic, serveGamePage, isListeningRecording } = require('./routes/static');
const { dispatchPublic, dispatchAuthenticated } = require('./routes/registry');

/* 启动数据准备：迁移已在 db.js 完成，这里播种默认账户（幂等） */
seedUsers(db);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const method = req.method;

  // 每个请求一个短 id，贯穿该请求的所有日志行；响应结束时记录路由/状态/耗时
  req.id = logger.newRequestId();
  const t0 = Date.now();
  res.on('finish', () => {
    // try/catch 兜底：客户端断连 / stdout 管道已关闭时 console 写入会抛 EPIPE，
    // 这里不能让日志逻辑把 uncaughtException 推出去。
    try {
      // API 请求全记；静态资源只记异常（404/500），避免每次刷页面几十条噪音
      if (pathname.startsWith('/api/') || res.statusCode >= 400) {
        const meta = { id: req.id, method, path: pathname, status: res.statusCode, ms: Date.now() - t0 };
        if (req.uid) meta.uid = req.uid;
        const line = `${method} ${pathname} → ${res.statusCode} ${meta.ms}ms`;
        if (res.statusCode >= 500) logger.error(line, meta);
        else logger.info(line, meta);
      }
    } catch (e) { /* 日志失败不影响请求 */ }
  });

  if (method === 'OPTIONS') {
    res.writeHead(200, corsHeaders(req));
    res.end();
    return;
  }

  try {
    if (await dispatchPublic(method, pathname, req, res)) return;

    if ((method === 'GET' && !pathname.startsWith('/api/')) || (method === 'HEAD' && isListeningRecording(pathname))) {
      if (['/', '/english', '/english/'].includes(pathname) && ['dev/world-game', 'beta/world-game'].includes(url.searchParams.get('version'))) {
        serveGamePage(res);
        return;
      }
      // The public reverse-proxy entry is /english?version=dev.  Relative
      // assets must stay under the dev mount instead of resolving to /js/.
      const baseHref = process.env.AI_EN_PUBLIC_BASE || null;
      serveStatic(res, pathname, { baseHref, request: req });
      return;
    }

    // 其余需要鉴权
    const au = auth(req);
    if (!au) { sendJson(res, 401, { error: 'unauthorized' }, req); return; }
    req.uid = au.uid;
    req.username = au.username;
    req.role = au.role || 'user';

    // Routes are declared by method and path in routes/registry.js.
    if (await dispatchAuthenticated(method, pathname, req, res)) return;

    // 静态
    if (method === 'GET') { serveStatic(res, pathname); return; }

    sendJson(res, 404, { error: 'not found' }, req);
  } catch (e) {
    logger.error('请求处理异常: ' + (e && e.message), { id: req.id, method, path: pathname, err: e });
    // SSE 等场景可能已发送响应头，此时再写 JSON 会抛 ERR_HTTP_HEADERS_SENT
    if (!res.headersSent) sendJson(res, 500, { error: 'internal error' }, req);
    else if (!res.writableEnded) { try { res.end(); } catch (ee) {} }
  }
});

/* ==================== 生命周期 ==================== */
// 每天清理一次过期会话（unref 避免阻止进程退出）
const sessionTimer = setInterval(pruneSessions, 24 * 60 * 60 * 1000);
if (sessionTimer.unref) sessionTimer.unref();
// 每 60 秒把 WAL 并回主库：应对 Windows 直接关窗口（不触发信号）导致的收尾缺失
const checkpointTimer = setInterval(() => checkpointWal('PASSIVE'), 60 * 1000);
if (checkpointTimer.unref) checkpointTimer.unref();
// 服务端常驻备份：即便浏览器关闭，后端也按间隔生成快照（env AI_EN_BACKUP_INTERVAL_MIN，0=关）
const backupTimer = startBackupScheduler(BACKUP_INTERVAL_MIN);
if (backupTimer) logger.info(`定时备份已启用：每 ${BACKUP_INTERVAL_MIN} 分钟`);
const conversationSyncTimer = setInterval(conversationSync.schedulePeerSync, 60 * 1000);
if (conversationSyncTimer.unref) conversationSyncTimer.unref();
setTimeout(conversationSync.schedulePeerSync, 3000).unref?.();

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  const workersDrained = worldGameRoutes.stopWorker();
  logger.info(`收到 ${signal}，正在优雅关闭...`);
  clearInterval(sessionTimer);
  clearInterval(checkpointTimer);
  if (backupTimer) clearInterval(backupTimer);
  // 停止接收新连接，等在途请求结束
  server.close(async () => {
    await workersDrained;
    await finalizeDb();
    logger.info('服务已关闭');
    process.exit(0);
  });
  // 兜底：10 秒内没结束（长连接/SSE 卡住）就强制退出，但仍先收尾数据库
  const force = setTimeout(async () => {
    logger.warn('仍有连接未结束，强制退出');
    await finalizeDb();
    process.exit(0);
  }, 10000);
  if (force.unref) force.unref();
}

let dbClosed = false;
let finalizingDb;
function finalizeDb() {
  if (finalizingDb) return finalizingDb;
  finalizingDb = (async () => {
    await worldGameRoutes.stopWorker();
    if (dbClosed) return;
    dbClosed = true;
    try {
      // WAL checkpoint：把 -wal 内容并回主库，避免只复制 app.db 时状态不完整
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (e) { logger.error('checkpoint 失败: ' + e.message, { err: e }); }
    try { db.close(); } catch (e) { logger.error('数据库关闭失败: ' + e.message, { err: e }); }
  })();
  return finalizingDb;
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Windows 下 Ctrl+C 走 SIGINT；SIGBREAK 对应 Ctrl+Break
process.on('SIGBREAK', () => shutdown('SIGBREAK'));

process.on('unhandledRejection', (reason) => {
  logger.error('unhandledRejection: ' + (reason instanceof Error ? reason.message : String(reason)),
    { err: reason instanceof Error ? reason : null });
});
process.on('uncaughtException', (err) => {
  // 瞬时网络 / 客户端断连类错误：记录后继续运行，不退出进程
  // EPIPE/ECONNRESET 等在客户端突然断开时会冒泡到这里
  const transient = err && (err.code === 'EPIPE' || err.code === 'ECONNRESET' || err.code === 'ERR_STREAM_DESTROYED');
  logger.error('uncaughtException: ' + (err && err.message ? err.message : String(err)) + (transient ? '（瞬时网络错误，继续运行）' : ''), { err });
  if (transient) return;
  // 状态已不可信：收尾数据库后退出，由启动器/用户重启
  void finalizeDb().finally(() => process.exit(1));
});

/* 入口：由 server.js 调用。端口支持 argv[2] / PORT / 默认 8091 */
function main() {
  worldGameRoutes.startWorker();
  const PORT = Number(process.argv[2] || process.env.PORT || 8091);
  server.listen(PORT, '127.0.0.1', () => {
    logger.info(`Server: http://localhost:${PORT}  (127.0.0.1 only)`);
    logger.info(`DB: ${require('./config').DB_PATH}  (schema v${require('./migrations').SCHEMA_VERSION})`);
    logger.info(`MiniMax key: ${MINIMAX_KEY() ? 'set' : 'MISSING'} | ElevenLabs key: ${ELEVEN_KEY() ? 'set' : 'MISSING'}`);
    logger.info('Press Ctrl+C to stop');
  });
  server.on('error', (e) => { logger.error('Server error: ' + e.message, { err: e }); process.exit(1); });
}

module.exports = { main, server };

