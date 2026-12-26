'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.AI_EN_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-en-admin-dashboard-'));
const { db } = require('../server/db');
const { adminDashboard } = require('../server/routes/admin');
const { DATA_DIR, BASE } = require('../server/config');

function invoke(uid) {
  const req = Readable.from([]);
  req.uid = uid;
  req.headers = {};
  let status;
  let body;
  const res = { writeHead(code) { status = code; }, end(value) { body = JSON.parse(value); } };
  adminDashboard(req, res);
  return { status, body };
}

test('admin dashboard reports speaking bank/media integrity and does not claim unprobed providers are available', () => {
  const uid = Number(db.prepare("INSERT INTO users(username,password_hash,role) VALUES('dashboard-admin','x','admin')").run().lastInsertRowid);
  const result = invoke(uid);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.ok(result.body.importReport.speaking.total > 0);
  assert.ok(result.body.importReport.speaking.bySection.A > 0);
  assert.ok(result.body.media.examAssets.files > 0);
  assert.equal(result.body.release.current, require('../package.json').version);
  assert.deepEqual(result.body.release.history, []);
  assert.match(result.body.release.note, /暂无部署系统写入/);
  for (const provider of result.body.providers) {
    assert.equal(provider.availability, 'unknown');
    assert.match(provider.probeNote, /未对上游/);
  }
  for (const service of [result.body.media.audio, result.body.media.image, result.body.media.model,
    result.body.media.speakingScoring, result.body.media.chivoxScoring]) {
    assert.equal(service.availability, 'unknown');
  }
});

test('admin dashboard renders unknown provider health honestly and includes speaking/media validation', () => {
  const source = fs.readFileSync(path.join(BASE, 'js', 'app', '30-admin.js'), 'utf8');
  const render = vm.runInNewContext(source + '\nadminDashboardMarkup;', {
    esc: value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]),
    registerAction() {}
  });
  const html = render({
    media: {
      audio: { label: '测试音频', configured: true, availability: 'unknown', probeNote: '未调用计费接口探测' },
      examAssets: { label: '考试媒体', status: 'warning', files: 12, zeroByte: 1, unreadable: 0 }
    },
    importReport: { total: 100, status: 'ok', speaking: {
      total: 18, status: 'warning', missingPrompt: 1, mediaReferences: 7, missingMedia: 2, zeroByteMedia: 1,
      bySection: { A: 4, F: 2 }
    } },
    release: { current: '1.0.0', history: [], note: '暂无部署系统写入的发布或回滚记录' }
  });
  assert.match(html, /已配置 · 未探测/);
  assert.doesNotMatch(html, /测试音频[^<]*<\/span><b[^>]*>可用/);
  assert.match(html, /口语题库与媒体校验/);
  assert.match(html, /缺失资源 2 · 零字节资源 1/);
  assert.match(html, /A 4 · F 2/);
  assert.match(html, /暂无记录/);
});

test('admin dashboard uses recorded release events and never manufactures a current-release event', () => {
  const uid = Number(db.prepare("INSERT INTO users(username,password_hash,role) VALUES('dashboard-release-admin','x','admin')").run().lastInsertRowid);
  const file = path.join(DATA_DIR, 'release-history.json');
  fs.writeFileSync(file, JSON.stringify({ events: [{ version: 'beta-20261212', action: 'rollback', status: 'active', timestamp: '2026-12-12T10:00:00Z', source: 'deploy-ci' }] }));
  try {
    const result = invoke(uid);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.release.current, 'beta-20261212');
    assert.deepEqual(result.body.release.history.map(({ version, action, source }) => ({ version, action, source })), [
      { version: 'beta-20261212', action: 'rollback', source: 'deploy-ci' }
    ]);
  } finally { fs.unlinkSync(file); }
});

test('admin dashboard stays protected from ordinary users', () => {
  const uid = Number(db.prepare("INSERT INTO users(username,password_hash,role) VALUES('dashboard-user','x','user')").run().lastInsertRowid);
  const result = invoke(uid);
  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'admin required');
});


test('release records prefer channel-local history and retain detailed notes and commit', () => {
  const source = fs.readFileSync(path.join(BASE, 'server/routes/admin.js'), 'utf8');
  const body = source.slice(source.indexOf('function releaseHistory()'), source.indexOf('function readSpeakingBankReport()'));
  const local = path.join(BASE, 'release-history.json');
  const note = '发布说明'.repeat(100);
  const files = new Map([
    [local, JSON.stringify([{version:'dev-release',status:'active',channel:'dev',commit:'a'.repeat(40),note}])],
    [path.join(DATA_DIR,'release-history.json'), JSON.stringify([{version:'shared-old'}])]
  ]);
  const history = vm.runInNewContext(body + '\nreleaseHistory;', {
    BASE, DATA_DIR, path, fs: {existsSync:file=>files.has(file), readFileSync:file=>files.get(file)}
  });
  assert.equal(history()[0].version, 'dev-release');
  assert.equal(history()[0].channel, 'dev');
  assert.equal(history()[0].commit, 'a'.repeat(40));
  assert.equal(history()[0].note, note);
  files.delete(local);
  assert.equal(history()[0].version, 'shared-old');
});
