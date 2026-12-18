/* ============================================================
   AI 英语对话教练 - 认证路由（server/routes/auth.js）
   POST /api/auth/login            登录（无需鉴权）
   GET  /api/auth/register-challenge 获取注册人机挑战（无需鉴权）
   POST /api/auth/register         注册并登录（无需鉴权）
   GET  /api/auth/me               当前用户
   POST /api/auth/logout           登出
   GET  /api/auth/sessions         本账户活跃会话
   POST /api/auth/revoke-others    退出其他设备
   POST /api/auth/change-password  修改密码
   ============================================================ */
'use strict';

const crypto = require('node:crypto');
const { sendJson, readBody } = require('../helpers');
const { SESSION_TTL_DAYS } = require('../config');
const { verifyPassword, hashPassword, hashToken } = require('../auth');
const { createRateLimiter } = require('../rate-limit');
const { db } = require('../db');
const logger = require('../services/logger');

const REGISTER_MAX_BODY = 8 * 1024;
const REGISTER_DIFFICULTY = 4;
const REGISTER_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const registerChallenges = new Map();
const registerLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });

function canonicalUsername(value) { return String(value || '').trim().toLowerCase(); }
function validRegistrationUsername(username) { return /^[a-z0-9_-]{3,32}$/.test(username); }
function validRegistrationPassword(password) { return typeof password === 'string' && password.length >= 8 && password.length <= 200; }

function issueRegisterChallenge(req, res) {
  const id = crypto.randomBytes(18).toString('hex');
  const salt = crypto.randomBytes(18).toString('hex');
  const expiresAt = Date.now() + REGISTER_CHALLENGE_TTL_MS;
  registerChallenges.set(id, { salt, expiresAt, used: false });
  for (const [key, item] of registerChallenges) if (item.expiresAt <= Date.now() || item.used) registerChallenges.delete(key);
  sendJson(res, 200, { id, salt, difficulty: REGISTER_DIFFICULTY, expires_at: expiresAt }, req);
}

function checkProof(challenge, nonce) {
  if (!challenge || challenge.used || challenge.expiresAt <= Date.now() || !/^\d{1,12}$/.test(String(nonce))) return false;
  const digest = crypto.createHash('sha256').update(challenge.salt + ':' + String(nonce)).digest('hex');
  return digest.startsWith('0'.repeat(REGISTER_DIFFICULTY));
}

async function register(req, res) {
  const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
  const limit = registerLimiter.check(ip);
  if (!limit.ok) { res.setHeader('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000))); sendJson(res, 429, { error: '注册请求过多，请稍后再试' }, req); return; }
  registerLimiter.hit(ip);
  const body = await readBody(req, REGISTER_MAX_BODY);
  if (!body) { sendJson(res, 413, { error: 'body too large' }, req); return; }
  let payload;
  try { payload = JSON.parse(body.toString('utf8')); } catch (e) { sendJson(res, 400, { error: 'invalid json' }, req); return; }
  const username = canonicalUsername(payload.username);
  const password = String(payload.password || '');
  const challenge = registerChallenges.get(String(payload.challenge_id || ''));
  if (!validRegistrationUsername(username)) { sendJson(res, 400, { error: '用户名需为 3-32 位小写字母、数字、下划线或连字符' }, req); return; }
  if (!validRegistrationPassword(password)) { sendJson(res, 400, { error: '密码需为 8-200 位' }, req); return; }
  if (!checkProof(challenge, payload.nonce)) { sendJson(res, 400, { error: '人机校验未通过，请刷新后重试' }, req); return; }
  challenge.used = true;
  if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) { sendJson(res, 409, { error: '用户名已存在' }, req); return; }
  try {
    const result = db.prepare("INSERT INTO users (username, password_hash, role, daily_call_limit, rpm_limit, provider_mode) VALUES (?,?,'user',100,10,'gift')").run(username, hashPassword(password));
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?, datetime(\'now\'))').run(hashToken(token), result.lastInsertRowid, new Date(Date.now() + SESSION_TTL_DAYS * 86400000).toISOString());
    sendJson(res, 201, { token, username }, req);
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) sendJson(res, 409, { error: '用户名已存在' }, req);
    else { logger.error('REGISTER_FAILED', { error: e.message }); sendJson(res, 500, { error: '注册失败' }, req); }
  }
}

/* 登录限流：只对【失败】计数，成功登录立即清零。
   这样正常使用（含测试套件反复登录）不受影响，而密码爆破会被拦住。

   两个维度、两个阈值，是刻意的：
   - 按用户名：10 次/5 分钟。真正防爆破的是这一档。
   - 按 IP：60 次/5 分钟。本应用绑定 127.0.0.1，所有请求的 IP 都相同，
     IP 档若也设成 10，恶意页面只要故意打 10 次错密码就能把真实用户一起锁在门外。
     这一档只用来兜住「无限次 pbkdf2 拖垮单线程事件循环」（每次约 34ms）。 */
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES_PER_USER = 10;
const LOGIN_MAX_FAILURES_PER_IP = 60;
const userLimiter = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_FAILURES_PER_USER });
const ipLimiter = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_FAILURES_PER_IP });

// 登录请求体上限 8KB：这是唯一的免鉴权 POST，没必要允许默认的 24MB
const LOGIN_MAX_BODY = 8 * 1024;

/* 用户名不存在时也要跑一次同样开销的 pbkdf2，否则响应时间会泄露「该用户名是否存在」。
   这是一个固定的、任何密码都无法匹配的哈希（随机盐 + 随机摘要）。 */
const DUMMY_HASH = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(32).toString('hex');

async function login(req, res) {
  const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
  const body = await readBody(req, LOGIN_MAX_BODY);
  if (!body) { sendJson(res, 413, { error: 'body too large' }, req); return; }
  let payload = {};
  try { payload = JSON.parse(body.toString('utf8')); } catch (e) {}
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');

  const userKey = username.toLowerCase();
  for (const [limiter, key] of [[userLimiter, userKey], [ipLimiter, ip]]) {
    const r = limiter.check(key);
    if (!r.ok) {
      logger.warn('LOGIN_RATE_LIMITED', { ip, username: username.slice(0, 40), retryAfterMs: r.retryAfterMs });
      res.setHeader('Retry-After', String(Math.ceil(r.retryAfterMs / 1000)));
      sendJson(res, 429, { error: '登录尝试过多，请稍后再试' }, req);
      return;
    }
  }

  const user = db.prepare('SELECT id, password_hash FROM users WHERE username=?').get(username);
  // 用户不存在时也跑一次校验，避免用响应时间区分「用户名存在」与「密码错误」
  const ok = user ? verifyPassword(password, user.password_hash) : verifyPassword(password, DUMMY_HASH);
  if (!user || !ok) {
    userLimiter.hit(userKey);
    ipLimiter.hit(ip);
    logger.warn('LOGIN_FAILED', { ip, username: username.slice(0, 40) });
    sendJson(res, 401, { error: '用户名或密码错误' }, req);
    return;
  }
  // 成功即清零，正常用户不会因偶尔输错而被锁
  userLimiter.clear(userKey);
  ipLimiter.clear(ip);
  // 原始 token 只在这里返回一次，库里只留哈希
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at) VALUES (?,?,?, datetime(\'now\'))')
    .run(hashToken(token), user.id, new Date(Date.now() + SESSION_TTL_DAYS * 86400000).toISOString());
  sendJson(res, 200, { token, username }, req);
}

function me(req, res) {
  sendJson(res, 200, { username: req.username, role: req.role || 'user' }, req);
}

function deleteAccount(req, res) {
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET soft_deleted_at=? WHERE id=?').run(now, req.uid);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.uid);
    db.exec('COMMIT');
    sendJson(res, 200, { status: 'ok', purge_after: new Date(Date.now() + 30 * 86400000).toISOString() }, req);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    sendJson(res, 500, { error: '删除账户失败' }, req);
  }
}

function logout(req, res) {
  const authh = req.headers.authorization || '';
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(authh.slice(7).trim()));
  sendJson(res, 200, { status: 'ok' }, req);
}

function sessions(req, res) {
  const curHash = hashToken((req.headers.authorization || '').slice(7).trim());
  const rows = db.prepare('SELECT token_hash, created_at, expires_at, last_seen_at FROM sessions WHERE user_id=? ORDER BY created_at DESC').all(req.uid);
  sendJson(res, 200, {
    sessions: rows.map(r => ({
      id: r.token_hash.slice(0, 12),     // 仅用于展示/撤销，不足以还原 token
      current: r.token_hash === curHash,
      created_at: r.created_at,
      expires_at: r.expires_at,
      last_seen_at: r.last_seen_at
    }))
  }, req);
}

function revokeOthers(req, res) {
  const curHash = hashToken((req.headers.authorization || '').slice(7).trim());
  const r = db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash != ?').run(req.uid, curHash);
  sendJson(res, 200, { status: 'ok', revoked: Number(r.changes || 0) }, req);
}

/* 修改密码：校验旧密码 → 换哈希 → 撤销除当前会话外的所有会话 */
async function changePassword(req, res) {
  const body = await readBody(req, 8 * 1024);
  if (!body) { sendJson(res, 413, { error: 'body too large' }, req); return; }
  let payload = {};
  try { payload = JSON.parse(body.toString('utf8')); } catch (e) { sendJson(res, 400, { error: 'invalid json' }, req); return; }
  const oldPwd = String(payload.old_password || '');
  const newPwd = String(payload.new_password || '');
  if (newPwd.length < 4) { sendJson(res, 400, { error: '新密码至少 4 位' }, req); return; }
  if (newPwd.length > 200) { sendJson(res, 400, { error: '新密码过长（最多 200 位）' }, req); return; }
  const row = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.uid);
  if (!row || !verifyPassword(oldPwd, row.password_hash)) {
    sendJson(res, 401, { error: '原密码错误' }, req);
    return;
  }
  const curHash = hashToken((req.headers.authorization || '').slice(7).trim());
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(newPwd), req.uid);
    const del = db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash != ?').run(req.uid, curHash);
    db.exec('COMMIT');
    sendJson(res, 200, { status: 'ok', revoked_sessions: Number(del.changes || 0) }, req);
  } catch (e) {
    db.exec('ROLLBACK');
    sendJson(res, 500, { error: '修改密码失败', detail: e.message }, req);
  }
}

module.exports = { login, register, issueRegisterChallenge, me, logout, sessions, revokeOthers, changePassword, deleteAccount };

