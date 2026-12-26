'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { sendJson, readBody } = require('../helpers');
const { db } = require('../db');
const { giftQuotaForUser } = require('../services/usage');
const { PROVIDER_DEFS, BACKUP_DIR, DATA_DIR, ELEVEN_KEY, AIHUB8_KEY, AIHUB8_MODEL } = require('../config');
const { resolveProvider } = require('../services/providers');
const { verifyBackup } = require('../services/backup');

function requireAdmin(req, res) {
  const user = db.prepare('SELECT role FROM users WHERE id=? AND soft_deleted_at IS NULL').get(req.uid);
  if (user?.role === 'admin') return true;
  sendJson(res, 403, { error: 'admin required' }, req);
  return false;
}

function listUsers(req, res) {
  if (!requireAdmin(req, res)) return;
  const rows = db.prepare('SELECT id, username, role, daily_call_limit, rpm_limit, provider_mode, soft_deleted_at, created_at FROM users ORDER BY id').all();
  const usage = db.prepare("SELECT user_id, SUM(requests) requests, SUM(total_tokens) tokens FROM usage_log WHERE day=date('now','localtime') GROUP BY user_id").all();
  const byId = new Map(usage.map(x => [x.user_id, x]));
  sendJson(res, 200, { users: rows.map(u => ({ ...u, quota: giftQuotaForUser(u.id), today_requests: Number(byId.get(u.id)?.requests || 0), today_tokens: Number(byId.get(u.id)?.tokens || 0) })) }, req);
}

function releaseHistory(currentVersion, generatedAt) {
  const file = path.join(DATA_DIR, 'release-history.json');
  let rows = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.events) ? parsed.events : [];
  } catch (_) {}
  const normalized = rows.filter(row => row && typeof row === 'object').map(row => ({
    version: String(row.version || row.release || 'unknown').slice(0, 120),
    action: ['release', 'rollback'].includes(row.action) ? row.action : 'release',
    status: String(row.status || 'recorded').slice(0, 40),
    releasedAt: String(row.releasedAt || row.createdAt || row.timestamp || '').slice(0, 80),
    note: String(row.note || row.message || '').slice(0, 240),
    source: String(row.source || 'deployment').slice(0, 80)
  })).slice(-20).reverse();
  // 即使部署系统还没有写入日志，后台也给出当前实例的可核对记录。
  if (!normalized.length || !normalized.some(row => row.version === currentVersion && row.action === 'release')) {
    normalized.unshift({ version: currentVersion, action: 'release', status: 'active', releasedAt: generatedAt, note: '当前运行实例', source: 'server' });
  }
  return normalized;
}

function adminDashboard(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const trend = db.prepare(`SELECT day, SUM(requests) requests, SUM(total_tokens) tokens,
      SUM(CASE WHEN status >= 400 THEN requests ELSE 0 END) failures,
      SUM(CASE WHEN status IN (408, 504) THEN requests ELSE 0 END) timeouts
      FROM usage_log WHERE day >= date('now','localtime','-13 day') GROUP BY day ORDER BY day`).all();
    const failures = db.prepare(`SELECT status, provider, kind, COALESCE(model,'(unknown)') model,
      SUM(requests) requests, MAX(day) last_day FROM usage_log WHERE status >= 400
      AND day >= date('now','localtime','-13 day') GROUP BY status,provider,kind,model ORDER BY requests DESC LIMIT 20`).all();
    const timeoutRows = db.prepare(`SELECT provider, kind, COALESCE(model,'(unknown)') model,
      SUM(requests) requests, MAX(day) last_day FROM usage_log WHERE status IN (408,504)
      AND day >= date('now','localtime','-13 day') GROUP BY provider,kind,model ORDER BY requests DESC LIMIT 20`).all();
    let importReport = { status: 'unavailable', total: 0, missingPrompt: 0, missingAnswer: 0 };
    try {
      const total = Number(db.prepare('SELECT COUNT(*) c FROM gaokao_questions').get()?.c || 0);
      const missingPrompt = Number(db.prepare("SELECT COUNT(*) c FROM gaokao_questions WHERE COALESCE(q_text,'')='' ").get()?.c || 0);
      const missingAnswer = Number(db.prepare("SELECT COUNT(*) c FROM gaokao_questions WHERE COALESCE(a_text,'')='' ").get()?.c || 0);
      importReport = { status: total && !missingPrompt ? (missingAnswer ? 'warning' : 'ok') : 'error', total, missingPrompt, missingAnswer };
    } catch (_) {}
    const providers = Object.entries(PROVIDER_DEFS).map(([id, def]) => {
      const resolved = resolveProvider(id);
      return { id, label: def.label, configured: !!resolved.configured, model: resolved.defaultModel || '', base: resolved.base || '' };
    });
    const backups = [];
    try {
      const names = fs.readdirSync(BACKUP_DIR).filter(name => /^\d{14}(?:_\d+)?_chat\.db$/.test(name)).sort().reverse().slice(0, 8);
      for (const name of names) {
        const checked = verifyBackup(path.join(BACKUP_DIR, name));
        backups.push({ file: name, ...checked });
      }
    } catch (_) {}
    let version = 'unknown';
    try { version = require(path.join(__dirname, '..', 'package.json')).version || version; } catch (_) {}
    const releaseHistoryRows = releaseHistory(version, new Date().toISOString());
    sendJson(res, 200, {
      generatedAt: new Date().toISOString(), trend, failures, timeouts: timeoutRows,
      providers,
      media: { audio: { label: 'ElevenLabs 音频', configured: !!ELEVEN_KEY() }, image: { label: 'AIHub8 图片', configured: !!AIHUB8_KEY(), model: AIHUB8_MODEL() }, model: { label: '平台文本模型', configured: !!AIHUB8_KEY(), model: AIHUB8_MODEL() } },
      importReport, backups,
      release: { current: version, history: releaseHistoryRows, rollback: releaseHistoryRows.filter(row => row.action === 'rollback'), note: '可由部署系统写入 data/release-history.json；当前实例记录会自动显示' }
    }, req);
  } catch (error) {
    sendJson(res, 500, { error: 'admin dashboard failed', detail: error.message }, req);
  }
}

async function updateUser(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req, 16 * 1024);
  let p = {};
  try { p = JSON.parse(body || '{}'); } catch (_) { sendJson(res, 400, { error: 'invalid json' }, req); return; }
  const id = Number(p.user_id);
  if (!Number.isInteger(id) || id <= 0) { sendJson(res, 400, { error: 'invalid user_id' }, req); return; }
  const daily = p.daily_call_limit;
  const rpm = p.rpm_limit;
  if (!Number.isInteger(daily) || daily < 0 || daily > 100000 || !Number.isInteger(rpm) || rpm < 1 || rpm > 1000 ||
      !['gift', 'custom'].includes(p.provider_mode) || !['admin', 'user'].includes(p.role)) {
    sendJson(res, 400, { error: 'invalid limits, provider_mode or role' }, req); return;
  }
  const mode = p.provider_mode;
  const role = p.role;
  if (id === req.uid && role !== 'admin') { sendJson(res, 400, { error: 'cannot remove your own admin access' }, req); return; }
  const result = db.prepare('UPDATE users SET daily_call_limit=?, rpm_limit=?, provider_mode=?, role=? WHERE id=?').run(daily, rpm, mode, role, id);
  if (!result.changes) { sendJson(res, 404, { error: 'user not found' }, req); return; }
  sendJson(res, 200, { status: 'updated' }, req);
}

<<<<<<< .online-latest/merge-server/local-server__routes__admin.js
module.exports = { listUsers, updateUser, adminDashboard };
||||||| .online-latest/merge-server/base-server__routes__admin.js
module.exports = { listUsers, updateUser };
=======
module.exports = { listUsers, updateUser };

>>>>>>> .online-latest/merge-server/remote-server__routes__admin.js
