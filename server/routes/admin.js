'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { sendJson, readBody } = require('../helpers');
const { db } = require('../db');
const { giftQuotaForUser } = require('../services/usage');
const { PROVIDER_DEFS, BACKUP_DIR, DATA_DIR, ELEVEN_KEY, AIHUB8_KEY, AIHUB8_MODEL, CHIVOX_KEY, SPEAKING_XFYUN, BASE } = require('../config');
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

function releaseHistory() {
  const localHistory = path.join(BASE, 'release-history.json');
  const file = fs.existsSync(localHistory) ? localHistory : path.join(DATA_DIR, 'release-history.json');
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
    note: String(row.note || row.message || '').slice(0, 4000),
    source: String(row.source || 'deployment').slice(0, 80),
    commit: String(row.commit || '').slice(0, 64),
    channel: String(row.channel || '').slice(0, 20)
  })).slice(-20).reverse();
  return normalized;
}

function readSpeakingBankReport() {
  const bankFile = path.join(BASE, 'js', 'shanghai-practice-bank.js');
  const bankReport = { status: 'unavailable', total: 0, bySection: {}, missingPrompt: 0, mediaReferences: 0, missingMedia: 0, zeroByteMedia: 0 };
  try {
    const source = fs.readFileSync(bankFile, 'utf8');
    const marker = 'window.SHANGHAI_PRACTICE_BANK = ';
    const start = source.indexOf(marker);
    const end = source.lastIndexOf(';');
    if (start < 0 || end <= start) throw new Error('speaking bank export not found');
    const bank = JSON.parse(source.slice(start + marker.length, end).trim());
    const tasks = Array.isArray(bank.speaking) ? bank.speaking : [];
    const media = new Set();
    for (const task of tasks) {
      const section = String(task.speakingSection || task.section || 'unknown').toUpperCase();
      bankReport.bySection[section] = (bankReport.bySection[section] || 0) + 1;
      if (!String(task.prompt || task.scenario || '').trim()) bankReport.missingPrompt++;
      for (const recording of Array.isArray(task.recordings) ? task.recordings : []) {
        if (recording?.file) media.add(String(recording.file));
      }
      for (const figure of Array.isArray(task.figures) ? task.figures : []) if (figure) media.add(String(figure));
      const scenario = String(task.scenario || task.prompt || '');
      for (const match of scenario.matchAll(/\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/gi)) media.add('img/exam-assets/' + match[1]);
    }
    bankReport.total = tasks.length;
    bankReport.mediaReferences = media.size;
    for (const relative of media) {
      const resolved = path.resolve(BASE, relative);
      if (!resolved.startsWith(BASE + path.sep) || !fs.existsSync(resolved)) { bankReport.missingMedia++; continue; }
      try { if (!fs.statSync(resolved).size) bankReport.zeroByteMedia++; } catch (_) { bankReport.missingMedia++; }
    }
    bankReport.status = !tasks.length || bankReport.missingPrompt || bankReport.missingMedia || bankReport.zeroByteMedia
      ? 'warning' : 'ok';
  } catch (error) {
    bankReport.error = String(error.message || error).slice(0, 200);
  }
  return bankReport;
}

function inspectExamMedia() {
  const roots = ['img/exam-assets', 'img/listening/exams'];
  const report = { status: 'ok', files: 0, zeroByte: 0, unreadable: 0 };
  const visit = dir => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { report.unreadable++; return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && /\.(?:mp3|wav|ogg|m4a|mp4|webm|png|jpe?g|webp|gif)$/i.test(entry.name)) {
        report.files++;
        try { if (!fs.statSync(full).size) report.zeroByte++; } catch (_) { report.unreadable++; }
      }
    }
  };
  roots.forEach(root => visit(path.join(BASE, root)));
  report.status = report.unreadable ? 'warning' : report.zeroByte ? 'error' : 'ok';
  return report;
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
      return { id, label: def.label, configured: !!resolved.configured, availability: 'unknown', model: resolved.defaultModel || '', base: resolved.base || '', probeNote: '仅检查配置；未对上游发起探测请求' };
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
    try { version = require(path.join(BASE, 'package.json')).version || version; } catch (_) {}
    const releaseHistoryRows = releaseHistory();
    const activeRelease = releaseHistoryRows.find(row => row.status === 'active');
    if (activeRelease) version = activeRelease.version;
    sendJson(res, 200, {
      generatedAt: new Date().toISOString(), trend, failures, timeouts: timeoutRows,
      providers,
      media: {
        audio: { label: 'ElevenLabs 音频', configured: !!ELEVEN_KEY(), availability: 'unknown', probeNote: '未调用计费接口探测' },
        image: { label: 'AIHub8 图片', configured: !!AIHUB8_KEY(), availability: 'unknown', model: AIHUB8_MODEL(), probeNote: '未调用计费接口探测' },
        model: { label: '平台文本模型', configured: !!AIHUB8_KEY(), availability: 'unknown', model: AIHUB8_MODEL(), probeNote: '未调用上游接口探测' },
        speakingScoring: { label: '讯飞口语评测', configured: !!(SPEAKING_XFYUN.appId && SPEAKING_XFYUN.key && SPEAKING_XFYUN.secret), availability: 'unknown', probeNote: '未调用评分接口探测' },
        chivoxScoring: { label: '驰声口语评测', configured: !!CHIVOX_KEY, availability: 'unknown', probeNote: '未调用评分接口探测' },
        examAssets: { label: '全真模拟本地音视频', ...inspectExamMedia() }
      },
      importReport: { ...importReport, speaking: readSpeakingBankReport() }, backups,
      release: { current: version, history: releaseHistoryRows, rollback: releaseHistoryRows.filter(row => row.action === 'rollback'), note: releaseHistoryRows.length ? '发布记录由部署系统按渠道写入 release-history.json' : '暂无部署系统写入的发布或回滚记录' }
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

module.exports = { listUsers, updateUser, adminDashboard };
