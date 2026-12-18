'use strict';
const { sendJson, readBody } = require('../helpers');
const { db } = require('../db');

function listUsers(req, res) {
  const rows = db.prepare('SELECT id, username, role, daily_call_limit, rpm_limit, provider_mode, soft_deleted_at, created_at FROM users ORDER BY id').all();
  sendJson(res, 200, { users: rows }, req);
}

async function updateUser(req, res) {
  const body = await readBody(req, 16 * 1024);
  let p = {};
  try { p = JSON.parse(body || '{}'); } catch (_) { sendJson(res, 400, { error: 'invalid json' }, req); return; }
  const id = Number(p.user_id);
  if (!Number.isInteger(id) || id <= 0) { sendJson(res, 400, { error: 'invalid user_id' }, req); return; }
  const daily = Math.max(0, Math.min(100000, Number(p.daily_call_limit)));
  const rpm = Math.max(1, Math.min(1000, Number(p.rpm_limit)));
  const mode = ['gift', 'custom'].includes(p.provider_mode) ? p.provider_mode : 'gift';
  const role = p.role === 'admin' ? 'admin' : 'user';
  const result = db.prepare('UPDATE users SET daily_call_limit=?, rpm_limit=?, provider_mode=?, role=? WHERE id=?').run(daily, rpm, mode, role, id);
  if (!result.changes) { sendJson(res, 404, { error: 'user not found' }, req); return; }
  sendJson(res, 200, { status: 'updated' }, req);
}

module.exports = { listUsers, updateUser };
