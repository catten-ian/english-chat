/* ============================================================
   AI 英语对话教练 - Storage (SQLite DB-backed + 登录)
   - 服务端 SQLite 为权威数据源，按账户隔离；localStorage 仅作本地缓存
   - 所有 /api/db/* 与代理均带 Authorization: Bearer <token>
============================================================ */

// 同源（Caddy/Nginx 反代 /api → 后端 8091）时为空字符串。
// 注意：file:// 直接双击打开已不再受支持——服务端 CORS 不再放行 `Origin: null`
// （任意第三方 sandbox iframe 都能伪造该来源）。请用 http://localhost:8091 访问。
// 这里保留指向仍便于本地调试时看到明确的 CORS 报错而不是同源静默失败。
const _queryVersion = (typeof location !== 'undefined' && typeof location.search === 'string')
  ? (location.search.match(/[?&]version=([^&]+)/) || [])[1] : '';
// Versioned reverse-proxy mounts are isolated from the stable API. Keep the
// decision explicit so a page under a nested mount never resolves a relative URL.
const BACKEND_URL = (() => {
  if (typeof location !== 'undefined' && /^(www\.)?catten\.cyou$/.test(location.hostname) && (_queryVersion === 'old' || location.pathname.startsWith('/english-old/'))) return '/api-old';
  return (typeof location !== 'undefined' && location.protocol === 'file:') ? 'http://localhost:8091'
  : ((typeof location !== 'undefined' && /^(www\.)?catten\.cyou$/.test(location.hostname)
      && (_queryVersion === 'beta' || location.pathname.startsWith('/english-beta/'))) ? '/api-beta'
    : ((typeof location !== 'undefined' && /^(www\.)?catten\.cyou$/.test(location.hostname)
      && (_queryVersion === 'dev' || location.pathname.startsWith('/english-dev/'))) ? '/api-dev' : ''));
})();

const LOCAL_FILE_MODE = typeof location !== 'undefined' && location.protocol === 'file:';

function apiFetch(path, options) {
  const url = String(BACKEND_URL || '') + String(path || '');
  return fetch(url, options);
}

/* ---------- Auth ---------- */
function readAuthCache(key) {
  try { const value = localStorage.getItem(key); if (value) return value; } catch (_) {}
  try { return sessionStorage.getItem(key); } catch (_) { return null; }
}
let authToken = readAuthCache('ai_en_token');
let authUser = readAuthCache('ai_en_user');

function authHeaders() {
  return authToken ? { 'Authorization': 'Bearer ' + authToken } : {};
}
function isAuthed() { return !!authToken; }
function currentUser() { return authUser; }
// remember=true → token 存 localStorage（跨会话保持登录）；否则存 sessionStorage（关标签即登出）
function setAuth(token, user, remember) {
  if (authUser !== user) {
    clearUserCache();
    if (user) ensureCacheOwner(user);
  }
  authToken = token;
  authUser = user;
  const rm = typeof remember === 'boolean' ? remember
    : !!(typeof document !== 'undefined' && document.getElementById('loginRemember') && document.getElementById('loginRemember').checked);
  if (token) {
    if (rm) {
      localStorage.setItem('ai_en_token', token);
      localStorage.setItem('ai_en_user', user || '');
      sessionStorage.removeItem('ai_en_token');
      sessionStorage.removeItem('ai_en_user');
    } else {
      sessionStorage.setItem('ai_en_token', token);
      sessionStorage.setItem('ai_en_user', user || '');
      localStorage.removeItem('ai_en_token');
      localStorage.removeItem('ai_en_user');
    }
  } else {
    localStorage.removeItem('ai_en_token');
    localStorage.removeItem('ai_en_user');
    sessionStorage.removeItem('ai_en_token');
    sessionStorage.removeItem('ai_en_user');
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('app-auth-changed'));
}
function logoutLocal() { setAuth(null, null); }

async function apiLogin(username, password) {
  let res;
  try {
    res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
  } catch (e) {
    if (LOCAL_FILE_MODE) throw new Error('本地文件模式无法连接后端，请使用 http://localhost:8091 或线上网站打开');
    throw new Error('无法连接登录服务器，请检查网络或稍后重试');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '登录失败（HTTP ' + res.status + '）');
  setAuth(data.token, data.username);
  return data;
}
async function apiRegisterChallenge() {
  const res = await apiFetch('/api/auth/register-challenge');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '无法获取人机校验');
  return data;
}
async function apiDeleteAccount() {
  const res = await fetch(BACKEND_URL + '/api/auth/delete', { method: 'POST', headers: authHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '删除账户失败');
  return data;
}
async function apiRegister(username, password, challengeId, nonce) {
  const res = await fetch(BACKEND_URL + '/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, challenge_id: challengeId, nonce: String(nonce) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '注册失败（HTTP ' + res.status + '）');
  setAuth(data.token, data.username);
  return data;
}
async function apiLogout() {
  try { await fetch(BACKEND_URL + '/api/auth/logout', { method: 'POST', headers: authHeaders() }); } catch (e) {}
  logoutLocal();
}
async function apiMe() {
  const res = await fetch(BACKEND_URL + '/api/auth/me', { headers: authHeaders() });
  if (!res.ok) return null;
  return await res.json();
}

/* ---------- 修改密码 ---------- */
async function apiChangePassword(oldPassword, newPassword) {
  const res = await fetch(BACKEND_URL + '/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '修改密码失败（HTTP ' + res.status + '）');
  return data;
}

/* ---------- DB CRUD（按登录用户隔离） ----------
   保存必须串行：同一 key 若有请求在途，新数据先进 pending，
   在途请求结束后只发送「最后一份」快照。
   这样可以避免旧快照后到、覆盖服务端较新数据（last-write-wins 回退）。 */
const _saveInflight = {};   // key -> Promise
const _collectionRevisions = new Map();
function rememberCollectionRevision(owner,key,response) {
  const revision = response.headers?.get?.('etag');
  if (revision && owner === currentUser() && ['weak','vocab'].includes(key)) {
    _collectionRevisions.set(JSON.stringify([owner,key]),revision);
  }
}
const _savePending = {};    // key -> 最新待发数据（只保留一份）
// 同步状态（顶栏指示器读取）：pending 在途请求数；failedKeys 当前仍未同步成功的 key 集合；
// lastError 最近一次错误；lastSavedAt 最近一次成功时间。某 key 成功后即从 failedKeys 移除。
const syncStatus = { pending: 0, failedKeys: new Set(), lastError: null, lastSavedAt: null };

async function _saveNow(key, data) {
  const owner = currentUser();
  const revisionKey = JSON.stringify([owner,key]);
  const revision = _collectionRevisions.get(revisionKey);
  try {
    const res = await fetch(BACKEND_URL + '/api/db/' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(revision ? {'If-Match':revision} : {}) },
      body: JSON.stringify(data)
    });
    if (owner !== currentUser()) return false;
    if (res.status === 409 && revision) {
      try { sessionStorage.setItem('ai_en_conflict_' + revisionKey,JSON.stringify(data)); } catch (_) {}
      if (typeof toastMsg === 'function') toastMsg((key === 'weak' ? '薄弱点' : '生词本') + '已在其他设备修改，未覆盖云端。请先导出本地修改再刷新。');
    }
    if (!res.ok) {
      syncStatus.failedKeys.add(key);
      syncStatus.lastError = key + ': HTTP ' + res.status;
      console.warn('apiSave rejected:', key, res.status);
      return false;
    }
    rememberCollectionRevision(owner,key,res);
    if (key === 'conversations') {
      const result = await res.json();
      // Do not replace edits made while this request was in flight.
      if (JSON.stringify(getAllConversations()) === JSON.stringify(data) && result.conversations) {
        cacheConversations(result.conversations);
        if (typeof renderSidebar === 'function') renderSidebar();
      }
    }
    syncStatus.failedKeys.delete(key);
    if (syncStatus.failedKeys.size === 0) syncStatus.lastError = null;
    syncStatus.lastSavedAt = new Date().toISOString();
    return true;
  } catch (e) {
    if (owner !== currentUser()) return false;
    syncStatus.failedKeys.add(key);
    syncStatus.lastError = key + ': ' + e.message;
    console.warn('apiSave failed:', key, e.message);
    return false;
  }
}

function apiSave(key, data) {
  const owner = currentUser();
  const queue = JSON.stringify([owner,key]);
  if (_saveInflight[queue]) {
    // 已有请求在途：覆盖 pending（只保留最新快照），复用同一条队列
    _savePending[queue] = data;
    return _saveInflight[queue];
  }
  syncStatus.pending++;
  const run = (async () => {
    let payload = data;
    let ok = true;
    // 循环消费 pending，直到没有新的待发数据
    /* eslint-disable no-constant-condition */
    while (true) {
      if (currentUser() !== owner) { delete _savePending[queue]; return false; }
      ok = await _saveNow(key, payload);
      if (Object.prototype.hasOwnProperty.call(_savePending, queue)) {
        payload = _savePending[queue];
        delete _savePending[queue];
        continue;
      }
      break;
    }
    return ok;
  })();
  _saveInflight[queue] = run.finally(() => {
    delete _saveInflight[queue];
    syncStatus.pending = Math.max(0, syncStatus.pending - 1);
  });
  return _saveInflight[queue];
}
async function apiLoad(key, failureValue = null) {
  const owner = currentUser();
  try {
    const res = await fetch(BACKEND_URL + '/api/db/' + key, { headers: authHeaders() });
    if (!res.ok) return failureValue;
    const data = await res.json();
    if (owner !== currentUser()) return failureValue;
    rememberCollectionRevision(owner,key,res);
    return data;
  } catch (e) {
    console.warn('apiLoad failed:', key, e.message);
    return failureValue;
  }
}

/* ---------- 失败重传（网络恢复 / 点击指示器重试时调用） ----------
   把 localStorage 缓存里的核心集合重新 POST 一遍。只重传这四类有
   固定本地镜像的数据（对话/生词/薄弱点/设置）；头像、角色卡、阅读进度等
   会在下次各自编辑时自然重试。无 token / 离线时直接跳过。 */
async function flushLocalToServer() {
  const owner = currentUser();
  if (!authToken || !cacheBelongsToCurrentUser()) return { skipped: true };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { offline: true };
  const tasks = [];
  const parse = (k, fallback) => { try { return JSON.parse(readLocalCache(k)); } catch (e) { return fallback; } };
  const convs = parse('ai_en_convs', null);
  if (convs && typeof convs === 'object') tasks.push(['conversations', convs]);
  const vocab = parse('ai_en_vocab', null);
  if (Array.isArray(vocab)) tasks.push(['vocab', vocab]);
  const weak = parse('ai_en_weak', null);
  if (weak && typeof weak === 'object') tasks.push(['weak', weak]);
  let settings = parse('ai_en_settings_backup', null);
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) settings = null;
  if (_settingQuotaFallback.size) {
    const pendingSettings = { ...(settings || {}) };
    for (const key of SYNCED_SETTING_KEYS) {
      if (_settingQuotaFallback.has(key)) pendingSettings[key] = JSON.parse(_settingQuotaFallback.get(key));
    }
    settings = pendingSettings;
  }
  if (settings) tasks.push(['settings', settings]);
  const deleted = parse('ai_en_conv_deletes', []);
  const deleteIds = Array.isArray(deleted) ? deleted : [];
  let deleteOk = true;
  for (const id of deleteIds) {
    if (!await apiDeleteConversation(id)) deleteOk = false;
  }
  if (owner !== currentUser()) return { skipped:true };
  const results = await Promise.all(tasks.map(([k, d]) => apiSave(k, d)));
  return { flushed: results.filter(Boolean).length + Number(deleteOk && deleteIds.length > 0), total: tasks.length + Number(deleteIds.length > 0) };
}

async function apiDeleteConversation(id) {
  try {
    const res = await fetch(BACKEND_URL + '/api/conversations/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ id })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    let pending = [];
    try { pending = JSON.parse(readLocalCache('ai_en_conv_deletes') || '[]'); } catch (e) {}
    if (!Array.isArray(pending)) pending = [];
    writeLocalCache('ai_en_conv_deletes', JSON.stringify(pending.filter(item => item !== id)));
    syncStatus.failedKeys.delete('conversation_deletions');
    return true;
  } catch (e) {
    syncStatus.failedKeys.add('conversation_deletions');
    syncStatus.lastError = 'conversation_deletions: ' + e.message;
    return false;
  }
}

/* ---------- 高考翻译题库 API ---------- */
async function apiGaokaoExams() {
  try {
    const res = await fetch(BACKEND_URL + '/api/gaokao/exams', { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { console.warn('apiGaokaoExams failed:', e.message); return null; }
}
async function apiGaokaoExam(name) {
  try {
    const res = await fetch(BACKEND_URL + '/api/gaokao/exam/' + encodeURIComponent(name), { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { console.warn('apiGaokaoExam failed:', e.message); return null; }
}
async function apiGaokaoPushed() {
  try {
    const res = await fetch(BACKEND_URL + '/api/gaokao/pushed', { headers: authHeaders() });
    if (!res.ok) return { ids: [] };
    return await res.json();
  } catch (e) { return { ids: [] }; }
}
async function apiGaokaoPushToAnki(ids) {
  try {
    const res = await fetch(BACKEND_URL + '/api/gaokao/push-to-anki', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ ids })
    });
    return await res.json();
  } catch (e) { return { ok: false, error: e.message }; }
}

/* ---------- 用量与隐私中心 API ---------- */
async function apiUsage(days) {
  try {
    const res = await fetch(BACKEND_URL + '/api/usage?days=' + (days || 30), { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { console.warn('apiUsage failed:', e.message); return null; }
}
async function apiUsageClear() {
  try {
    const res = await fetch(BACKEND_URL + '/api/usage', { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { console.warn('apiUsageClear failed:', e.message); return null; }
}
async function apiPrivacy() {
  try {
    const res = await fetch(BACKEND_URL + '/api/privacy', { headers: authHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) { console.warn('apiPrivacy failed:', e.message); return null; }
}

/* ---------- 本地缓存归属（防止 A 账户缓存被 B 账户读到/回写） ----------
   localStorage 是浏览器级共享的，而账户数据在服务端按 user_id 隔离。
   这里用 owner 标记登记「当前缓存属于谁」：
   - owner 与当前登录用户不一致 → 先清空全部用户态缓存，再从服务端 hydration
   - owner 缺失（老版本升级） → 视为当前用户，保留现有缓存，仅补写标记 */
const CACHE_OWNER_KEY = 'ai_en_cache_owner';
const LOCAL_BACKUP_LATEST_KEY = 'ai_en_backup_latest';
const LOCAL_BACKUP_HISTORY_KEY = 'ai_en_backup_history';
// 用户态缓存的固定 key（不含 ai_en_setting_* 前缀键，另行处理）
const USER_CACHE_KEYS = [
  'ai_en_convs', 'ai_en_conv_deletes', 'ai_en_vocab', 'ai_en_weak', 'ai_en_current_conv',
  'ai_en_settings_backup', LOCAL_BACKUP_LATEST_KEY, LOCAL_BACKUP_HISTORY_KEY,
  'ai_en_dict_history', 'ai_en_mode', 'ai_en_game_tab', 'ai_en_practice_tab', 'ai_en_anki_tasks',
  // 作答草稿（15-modes.js DRAFT_KEYS）：不清会把上一个账户的作文/翻译原文恢复给下一个账户
  'ai_en_draft_writing', 'ai_en_draft_translation', 'ai_en_draft_charade'
];

function cacheBelongsToCurrentUser() {
  try {
    const owner = localStorage.getItem(CACHE_OWNER_KEY);
    return !owner || owner === currentUser();
  } catch (_) { return true; }
}

function clearUserCache() {
  _settingSyncDirty.clear();
  _settingSyncOwner = null;
  storageQuotaNoticeShown = false;
  _collectionRevisions.clear();
  if (typeof _settingQuotaFallback !== 'undefined') _settingQuotaFallback.clear();
  if (typeof _localCacheFallback !== 'undefined') _localCacheFallback.clear();
  try {
    USER_CACHE_KEYS.forEach(k => localStorage.removeItem(k));
    // 所有 ai_en_setting_* 偏好（角色、Anki 开关、阅读、翻译规则等）
    const doomed = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('ai_en_setting_') || k.startsWith('ai_en_speaking_report_analysis_'))) doomed.push(k);
    }
    doomed.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
}

/* 在 hydration 之前调用：确认缓存归属，必要时清空 */
function ensureCacheOwner(username) {
  if (!username) return;
  let owner = null;
  try { owner = localStorage.getItem(CACHE_OWNER_KEY); } catch (e) {}
  if (owner && owner !== username) {
    clearUserCache();
  }
  try { localStorage.setItem(CACHE_OWNER_KEY, username); } catch (e) {}
}

/* 登录后：从 DB 加载数据到本地缓存
   服务端返回 null 时必须写入空默认值，不能保留旧值（否则会残留上一账户数据） */
async function loadUserData() {
  const owner = currentUser();
  ensureCacheOwner(owner);
  const readingCurrentAccount = () => owner === currentUser() && cacheBelongsToCurrentUser();

  let pendingDeletes = [];
  try { pendingDeletes = JSON.parse(readLocalCache('ai_en_conv_deletes') || '[]'); } catch (e) {}
  if (!Array.isArray(pendingDeletes)) pendingDeletes = [];
  for (const id of pendingDeletes) {
    if (!readingCurrentAccount()) return false;
    await apiDeleteConversation(id);
  }
  if (!readingCurrentAccount()) return false;
  const cached = getAllConversations();
  if (Object.keys(cached).length) await apiSave('conversations', cached);
  if (!readingCurrentAccount()) return false;
  const unavailable = Symbol('unavailable');
  const [convs, vocab, weak, settings, ankiTasks, avatar, characters, strategist] = await Promise.all(
    ['conversations','vocab','weak','settings','anki_tasks','avatar','characters','strategist'].map(key =>
      apiLoad(key, ['vocab','weak'].includes(key) ? unavailable : null)));
  if (!readingCurrentAccount()) return false;
  if (convs && typeof convs === 'object' && !Array.isArray(convs) &&
      !syncStatus.failedKeys.has('conversations') && !syncStatus.failedKeys.has('conversation_deletions')) cacheConversations(convs);

  for (const [key,value] of [['vocab',vocab],['weak',weak]]) {
    if (value === unavailable) {
      // A failed read is not an empty collection. Without a baseline, block
      // replacement writes even if the client does not have an older ETag.
      const id = JSON.stringify([owner,key]);
      if (!_collectionRevisions.has(id)) _collectionRevisions.set(id,'"unavailable"');
      syncStatus.failedKeys.add(key);
      continue;
    }
    const snapshot = key === 'vocab' ? (Array.isArray(value) ? value : [])
      : (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
    writeLocalCache('ai_en_' + key,JSON.stringify(snapshot));
    syncStatus.failedKeys.delete(key);
  }

  const settingsObj = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  saveSettingsBackup(settingsObj);
  // 服务端 settings 展开写入真实 setting 键（此前只写 backup，导致设置无法跨浏览器恢复）
  hydrateSettingsFromServer(settingsObj);

  // Anki 任务队列（换设备/换浏览器时也能继续补发未完成的推送）
  writeLocalCache('ai_en_anki_tasks', JSON.stringify(Array.isArray(ankiTasks) ? ankiTasks : []));
  if (typeof asyncTaskNotify === 'function') asyncTaskNotify();

  setSetting('avatar', typeof avatar === 'string' ? avatar : '');

  setSetting('characters', Array.isArray(characters) ? characters : []);

  setSetting('strategistInstructions', Array.isArray(strategist) ? strategist : []);
  return true;
}

/* settings 对象 → ai_en_setting_* 键。current_conv 单独处理（不是偏好项） */
function hydrateSettingsFromServer(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  _suppressSettingSync = true;   // 回填期间不要把刚读下来的值再推回服务端
  try {
    for (const [k, v] of Object.entries(settingsObj)) {
      if (k === 'current_conv') {
        if (v) writeLocalCache('ai_en_current_conv', String(v));
        continue;
      }
      if (v === undefined) continue;
      setSetting(k, v);
    }
  } finally {
    _suppressSettingSync = false;
  }
}

/* ---------- 只存在本地的偏好键 → 随 settings 快照同步到服务端 ----------
   这些键由各模块直接 setSetting 写入，既没有独立的 apiSave key，
   也不在 saveSettings() 的表单里，所以以前登出清缓存后会永久丢失。
   setSetting 命中白名单时自动合并进 settings 快照并入队上传（apiSave 会合并同键写入）。 */
const SYNCED_SETTING_KEYS = [
  'smartLearningProfile', // 智能学习目标与个性化偏好
  'smartLearningPlan', // 智能学习任务池与完成状态
  'smartLearningHistory', // 智能学习任务复盘记录
  'smartLearningTime', // 本次可用学习时间
  'smartLearningTutor', // 智能导师对话
  'smartLearningAnalysisPrefs', // 智能学习计算偏好（后台权限由服务器判定）
  'smartLearningProgressOpen', // 水平观察展开状态
  'smartLearningActionPrefs', // 导师动作的显示、展开和字号偏好
  'smartLearningWebEnabled', // 允许导师查阅公开网络资料
  'smartLearningNotebook', // 可修正的导师观察、摘要与工具需求
  'smartLearningRecallCards', // 导师讲解生成的主动回忆卡
  'smartLearningRevisits', // 由实际作答触发的延迟迁移练习
  'smartLearningEvents', // 智能学习行为与复盘事件
  'smartLearningActiveActivity', // 当前活动及未提交作答
  'smartLearningPausedActivities', // 暂停后可恢复的学习活动
  'smartLearningEvidenceLog', // 有来源的活动表现证据
  'smartLearningVocabularySamples', // 按目标压缩保存的独立词义辨认样本
  'smartLearningDialogues', // 长对话的角色、约定和学习者原话
  'smartLearningArchivedPlans', // 近期目标与未完成计划
  'smartLearningPaths', // 导师的分阶段安排与验证方式
  'smartLearningMissions', // 保留学习者的整体要求与跨次任务进度
  'smartLearningSets', // 跨篇目任务及暂存作答
  'smartLearningWorks', // 最近的作答版本与反馈（不含音频）
  'smartLearningActivityQueue', // 连续学习活动队列
  'smartLearningSources', // 用户提供的导师讲解和学习资料
  'smartLearningSelectedSourceId', // 当前主动练习材料
  'smartLearningBaseline', // 有证据来源的领域能力基线
  'smartLearningArchivedBaselines', // 按目标隔离保留的历史能力证据
  'smartLearningDiagnosticSnooze', // 用户延后/跳过诊断建议后的目标级提醒状态
  'trHistory',        // 翻译作答历史（上限 100 条）
  'trQuestionStats',  // 每题最佳分/作答次数
  'trCustomBank',     // 用户导入的自定义翻译题库
  'trSource',         // 翻译题目来源
  'trCategory',       // 翻译题库分类
  'trOnlyNew',         // 翻译只做未答题
  'trQuestionMode',   // 翻译练习范围：新题/旧题/全部
  'trUnderScoreEnabled', // 启用历史最高分阈值筛选
  'trUnderScore',     // 历史最高分上限
  'trQuestionRegex',  // 翻译题目正则筛选
  'progressTrendRange', // 翻译得分趋势时间范围
  'dictHistory',      // 查词历史（上限 12 条）
  'eyeCare', 'readingOpacity', 'ttsVoice',
  'vocabAutoLemma',   // 划词加入生词本时保守还原动词原形
  'ankiVocabPhase',   // 生词卡两阶段进度
  'ankiStreak',       // 连续学习天数
  'ankiLastStudy',     // 最近学习日期
  // Chat persona/mode preferences (account-scoped)
  'chatMode', 'chatScenario', 'chatDebateSide',
  'autoRead', 'chatVoiceShowText', 'chatVoiceAutoEnableTts',
  'chatLlmProvider', 'chatLlmTextModel', 'chatWorldbook',
  'gameSummaryHistory', 'gameSummaryDraft', 'gamePracticeHistory',
  'gameSummaryCategory', 'gameSummaryQuestionMode',
  'questionGameWritingSelection', 'questionGameReadingSelection', 'questionGameFocused:grammar',
  'questionGameFocused:cloze', 'questionGameElevenTenSelection', 'questionGameListeningSelection',
  'questionGameSixFour', 'questionGameSpeakingSelection',
  'questionGameSpeakingSection', 'qgSpeakingSource', 'qgSpeakingPracticePaper', 'qgSpeakingRange', 'qgSpeakingRandom', 'qgSpeakingRegex',
  'questionGameSpeakingTask', 'speakingPracticeMode', 'speakingScorer', 'speakingExamRuns',
  'fullSpeakingExamRuns', 'speakingCombinedSession', 'speakingSyncRecordings',
  'speakingAllowPause', 'speakingAutoLimit', 'speakingInputDevice', 'speakingRecordingVolume', 'speakingPlaybackVolume',
  'listeningVolumePercent',
  'musicFilter', 'musicLibraryPrefs',
  'betaPracticeDrafts', 'betaWritingVersions', 'betaSpeakingVersions', 'betaPaperSession',
  'readingPracticeSource', 'readingPracticeTypes', 'readingPracticeCount', 'readingPracticePreparedArticle'
];
// Keep a same-page copy of account history if even the quota recovery write
// fails. This lets the UI read it and lets the settings snapshot upload it.
const _settingQuotaFallback = new Map();
const _localCacheFallback = new Map();
let storageQuotaNoticeShown = false;

function freeLocalStorageForSync() {
  // Keep user-created recovery snapshots intact. Report explanations can be regenerated.
  try {
    const remove = [];
    for (let index = 0; index < localStorage.length; index++) {
      const name = localStorage.key(index);
      if (name?.startsWith('ai_en_speaking_report_analysis_')) remove.push(name);
    }
    remove.forEach(removeLocalCache);
  } catch (_) {}
}

function readLocalCache(key) {
  if (!cacheBelongsToCurrentUser()) return null;
  if (_localCacheFallback.has(key)) return _localCacheFallback.get(key);
  try { return localStorage.getItem(key); } catch (_) { return null; }
}

function writeLocalStorageWithBackupReclaim(key, raw) {
  try {
    localStorage.setItem(key, raw);
    return;
  } catch (error) {
    if (!isStorageQuotaError(error) || key === LOCAL_BACKUP_HISTORY_KEY) throw error;
    const original = localStorage.getItem(LOCAL_BACKUP_HISTORY_KEY);
    let history;
    try { history = JSON.parse(original); } catch (_) { throw error; }
    if (!Array.isArray(history) || !history.length || history.some(entry => !entry?.time)) throw error;
    // Legacy and current writers both keep historical backups oldest first.
    // Put them back if the new value cannot fit even after reclaiming all history.
    let remaining = original;
    try {
      for (let first = 1; first <= history.length; first++) {
        if (localStorage.getItem(LOCAL_BACKUP_HISTORY_KEY) !== remaining) throw error;
        const next = JSON.stringify(history.slice(first));
        localStorage.setItem(LOCAL_BACKUP_HISTORY_KEY, next);
        remaining = next;
        try {
          localStorage.setItem(key, raw);
          return;
        } catch (retryError) {
          if (!isStorageQuotaError(retryError)) throw retryError;
        }
      }
      throw error;
    } catch (retryError) {
      try {
        if (remaining !== original && localStorage.getItem(LOCAL_BACKUP_HISTORY_KEY) === remaining) {
          localStorage.setItem(LOCAL_BACKUP_HISTORY_KEY, original);
        }
      } catch (_) { /* Another writer may have used the reclaimed space. */ }
      throw retryError;
    }
  }
}

function writeLocalCache(key, value) {
  if (!cacheBelongsToCurrentUser()) return false;
  const serialized = String(value);
  try {
    localStorage.setItem(key, serialized);
    _localCacheFallback.delete(key);
    return true;
  } catch (error) {
    if (isStorageQuotaError(error)) {
      freeLocalStorageForSync();
      try {
        writeLocalStorageWithBackupReclaim(key, serialized);
        _localCacheFallback.delete(key);
        return true;
      } catch (_) {}
    }
    const isNewDraftFallback = key.startsWith('ai_en_draft_') && !_localCacheFallback.has(key);
    _localCacheFallback.set(key, serialized);
    if (isNewDraftFallback && typeof toastMsg === 'function') {
      try { toastMsg('浏览器空间不足，最新草稿只保存在这个页面。关闭或刷新前请先复制草稿。'); } catch (_) {}
    } else if (!storageQuotaNoticeShown && typeof toastMsg === 'function') {
      storageQuotaNoticeShown = true;
      try { toastMsg('本地空间不足，记录已暂存在当前页面，仍可同步到服务器。'); } catch (_) {}
    }
    if (typeof dbg === 'function') dbg('LS_QUOTA', error?.message || String(error));
    return false;
  }
}

function removeLocalCache(key) {
  _localCacheFallback.delete(key);
  try { localStorage.removeItem(key); } catch (_) {}
}

function isStorageQuotaError(error) {
  return error?.name === 'QuotaExceededError' || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    [22, 1014].includes(Number(error?.code)) || /quota|storage full/i.test(String(error?.message || ''));
}

function readSettingQuotaFallback(key) {
  if (!cacheBelongsToCurrentUser() || !_settingQuotaFallback.has(key)) return { found: false };
  try { return { found: true, value: JSON.parse(_settingQuotaFallback.get(key)) }; }
  catch (_) { return { found: true, value: undefined }; }
}

function writeSettingWithQuotaRecovery(key, serialized) {
  if (!cacheBelongsToCurrentUser()) return false;
  const storageKey = 'ai_en_setting_' + key;
  const stored = writeLocalCache(storageKey, serialized);
  if (stored) {
    _settingQuotaFallback.delete(key);
    return true;
  }
  _settingQuotaFallback.set(key, String(serialized));
  return false;
}
let _suppressSettingSync = false;
const _settingSyncDirty = new Set();
let _settingSyncScheduled = false;
let _settingSyncOwner = null;

function flushSettingSync() {
  _settingSyncScheduled = false;
  if (!_settingSyncDirty.size) return _saveInflight[JSON.stringify([currentUser(), 'settings'])];
  if (!cacheBelongsToCurrentUser() || currentUser() !== _settingSyncOwner) {
    _settingSyncDirty.clear();
    _settingSyncOwner = null;
    return;
  }
  const keys = Array.from(_settingSyncDirty);
  _settingSyncDirty.clear();
  let saved;
  try {
    const snap = getSettingsBackup();
    const snapshotKeys = new Set([...keys, ..._settingQuotaFallback.keys()]);
    for (const key of snapshotKeys) {
      const raw = _settingQuotaFallback.has(key) ? _settingQuotaFallback.get(key)
        : localStorage.getItem('ai_en_setting_' + key);
      if (raw === null) delete snap[key];
      else snap[key] = JSON.parse(raw);
    }
    saveSettingsBackup(snap);
    saved = apiSave('settings', snap);
  } catch (e) {
    if (typeof dbg === 'function') dbg('SETTING_SYNC', e.message || e);
  }
  if (_settingSyncDirty.size) scheduleSettingSync();
  else _settingSyncOwner = null;
  return saved;
}

function scheduleSettingSync() {
  if (_settingSyncScheduled) return;
  _settingSyncScheduled = true;
  const defer = () => setTimeout(flushSettingSync, 0);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(defer);
  else defer();
}

function syncSettingToServer(key, serializedValue, localWriteFailed = false) {
  if (_suppressSettingSync || !cacheBelongsToCurrentUser()) return;
  if (SYNCED_SETTING_KEYS.indexOf(key) === -1) return;
  if (localWriteFailed) _settingQuotaFallback.set(key, String(serializedValue));
  if (!_settingSyncDirty.size) _settingSyncOwner = typeof currentUser === 'function' ? currentUser() : null;
  _settingSyncDirty.add(key);
  if (localWriteFailed && !key.startsWith('smartLearning') && !_settingSyncScheduled) return flushSettingSync();
  scheduleSettingSync();
}

/* ---------- Vocabulary ---------- */
function getVocab() {
  let rows;
  try { rows = JSON.parse(readLocalCache('ai_en_vocab') || '[]'); } catch(e) { rows = []; }
  if (!Array.isArray(rows)) return [];
  // Normalize legacy entries once at read time.  Do not invent a translation:
  // callers can show an explicit "未填写释义" state and fetch one later.
  return rows.filter(x => x && typeof x === 'object' && String(x.word || '').trim()).map(normalizeVocabEntry);
}
function normalizeVocabEntry(raw) {
  const x = Object.assign({}, raw);
  x.word = String(x.word || x.term || '').trim();
  x.translation = String(x.translation ?? x.meaning ?? '').trim();
  if (/^（?(阅读中添加|待补充|暂无释义|未填写释义)）?$/.test(x.translation)) x.translation = '';
  const sourceMeanings = Array.isArray(x.meanings) && x.meanings.length
    ? x.meanings
    : (x.translation ? x.translation.split(/\s*\/\s*/).map(value => value.trim()).filter(Boolean) : []);
  const hadStructuredSenses = Array.isArray(x.senses) && x.senses.length > 0;
  x.senses = Array.isArray(x.senses) ? x.senses.map((sense, index) => {
    const item = typeof sense === 'string' ? { text: sense } : Object.assign({}, sense);
    item.text = String(item.text || item.meaning || '').trim();
    item.pos = String(item.pos || '').trim();
    item.example = String(item.example || '').trim();
    item.focus = item.focus === true;
    item.unknown = item.unknown === true;
    item.direction = item.direction === 'en2zh' || item.direction === 'zh2en' ? item.direction : (x.direction === 'word-to-meaning' ? 'en2zh' : 'zh2en');
    item.id = String(item.id || ('sense-' + index));
    return item;
  }).filter(item => item.text) : [];
  if (!x.senses.length) x.senses = sourceMeanings.map((sense, index) => ({
    id: 'sense-' + index, text: String(sense || '').trim(), pos: '', example: '', focus: false, unknown: false,
    direction: x.direction === 'word-to-meaning' ? 'en2zh' : 'zh2en'
  })).filter(item => item.text);
  if (sourceMeanings.length && !hadStructuredSenses && !x.meaningFormatVersion) x.needsMeaningStandardization = true;
  x.meanings = x.senses.length ? x.senses.map(sense => sense.text) : sourceMeanings.map(v => String(v || '').trim()).filter(Boolean);
  if (!x.meanings.length && x.translation) x.meanings = x.translation.split(/\s*\/\s*/).map(v => v.trim()).filter(Boolean);
  x.translation = x.meanings.join(' / ');
  x.direction = x.direction === 'word-to-meaning' ? 'word-to-meaning' : 'meaning-to-word';
  x.senseIds = Array.isArray(x.senseIds) ? x.senseIds : [];
  return x;
}
function saveVocab(v) {
  const normalized = (Array.isArray(v) ? v : []).map(normalizeVocabEntry).filter(x => x.word);
  writeLocalCache('ai_en_vocab', JSON.stringify(normalized));
  return apiSave('vocab', normalized);
}

/* ---------- Weak Points ----------
   新格式（v2，含排程/Anki 关联字段）：
   {
     "wp_xxx": {
       "id": "wp_xxx",
       "category": "grammar",        // grammar|collocation|vocabulary|语法搭配...
       "point": "第三人称单数动词加-s",
       "suggestion": "he/she/it 后的动词要加 -s 或 -es",
       "count": 5,                    // 累计出错次数
       "interval": 1,                 // 当前复习间隔（天）
       "ease": 2.5,                   // 难度系数
       "streak": 0,                   // 连续掌握次数
       "last_reviewed_at": null,      // 最近一次实际作答时间 ISO
       "last_synced_at": null,        // 最近一次读取调度数据的时间 ISO
       "next_due_at": null,           // 最早到期的关联卡片时间 ISO
       "anki_notes": [],              // 关联的 Anki note id 列表（题目卡）
       "archived": false,             // 是否已掌握归档
       "created_at": "2026-..."
     }
   }
   旧格式（v1，key 形如 "语法搭配|he/she/it 加-s"）读取时会自动迁移为 v2。
*/
function newWeakPointId() {
  return 'wp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function weakReviewTime(value) {
  if ((typeof value !== 'string' || !value.trim()) &&
      (typeof value !== 'number' || value <= 0)) return null;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) ? time.toISOString() : null;
}

function isWeakPointDue(point, now = Date.now()) {
  // 旧 last_quizzed 由同步写入，不能作为真实作答依据。
  const due = weakReviewTime(point.next_due_at);
  return !due || Date.parse(due) <= now;
}

function applyWeakReviewCards(cards, { user, source, syncedAt = null }) {
  if (user !== currentUser() || !cards.length) return;
  const prefix = 'wp_' + (user || 'default') + '_';
  const weak = getWeak();
  const touched = new Set();
  for (const card of cards) {
    if (!card || !card.id || !Array.isArray(card.tags)) continue;
    for (const tag of card.tags) {
      if (typeof tag !== 'string' || !tag.startsWith(prefix)) continue;
      const id = tag.slice(prefix.length);
      const point = Object.hasOwn(weak, id) && weak[id];
      if (!point || typeof point !== 'object') continue;
      const sameSource = point.review_schedule_source === source;
      const schedules = sameSource ? point.review_cards : {};
      const key = 'card:' + card.id;
      const previous = schedules && schedules[key];
      if (syncedAt && (!point.last_synced_at || syncedAt > point.last_synced_at)) point.last_synced_at = syncedAt;
      touched.add(id);
      if (previous && card.version != null && previous.version > card.version) continue;
      const reviewed = weakReviewTime(card.last_review_at);
      const due = weakReviewTime(card.due_at);
      if (reviewed || due || card.newCard || card.historyKnown) {
        point.review_schedule_source = source;
        point.review_cards = schedules || {};
        const reviewTime = reviewed || (card.historyKnown ? null : previous?.last_reviewed_at ?? null);
        const sameReview = previous && reviewTime === previous.last_reviewed_at;
        point.review_cards[key] = {
          last_reviewed_at: reviewTime,
          next_due_at: due || (!card.newCard && sameReview ? previous.next_due_at : null),
          version: card.version ?? null
        };
      }
    }
  }
  for (const id of touched) {
    const point = weak[id];
    const schedules = Object.values(point.review_cards || {});
    if (!schedules.length) continue;
    const reviewed = schedules.map(card => card.last_reviewed_at).filter(Boolean).sort();
    const due = schedules.map(card => card.next_due_at);
    point.last_reviewed_at = reviewed.at(-1) || null;
    point.next_due_at = due.every(Boolean) ? due.sort()[0] : null;
  }
  if (touched.size) saveWeak(weak);
}

function getWeak() {
  let w;
  try { w = JSON.parse(readLocalCache('ai_en_weak') || '{}'); } catch(e) { w = {}; }
  if (!w || typeof w !== 'object' || Array.isArray(w)) return {};
  // 归一化：保证 map 的 key 与对象内部的 id 完全一致。
  // 历史 bug：v1→v2 迁移时 key 与 id 用了两次不同的随机串，导致按 id
  // 查不到条目（补题任务批量报「薄弱点已不存在」）。这里统一自愈：
  // 每条薄弱点都以其自身的 id 作为键重新归位。
  let changed = false;
  const out = {};
  for (const [k, v] of Object.entries(w)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) { out[k] = v; continue; }
    let entry;
    let id;
    if (k.includes('|')) {
      entry = migrateWeakPoint(v, k);   // v1 旧格式
      id = newWeakPointId();
      changed = true;
    } else {
      entry = v;
      id = entry.id || k;
      if (!entry.id) changed = true;
    }
    entry.id = id;
    if (id !== k) changed = true;       // 键与 id 不一致，需要重排
    if (!out[id]) out[id] = entry;
  }
  if (changed) {
    try { saveWeak(out); } catch (e) {}
  }
  return out;
}

function migrateWeakPoint(v, oldKey) {
  const parts = oldKey.split('|');
  const category = parts[0] || v.category || '语法搭配';
  const point = parts.length > 1 ? parts.slice(1).join('|') : (v.point || '');
  return {
    category: category,
    point: point,
    suggestion: v.suggestion || '',
    count: v.count || 1,
    interval: 1,
    ease: 2.5,
    streak: 0,
    last_reviewed_at: null,
    last_synced_at: null,
    next_due_at: null,
    anki_notes: Array.isArray(v.anki_notes) ? v.anki_notes : [],
    archived: false,
    created_at: new Date().toISOString()
  };
}

/* 所有薄弱点（数组形式，按 count 降序） */
function getAllWeakPoints() {
  const w = getWeak();
  return Object.values(w).sort((a, b) => (b.count || 0) - (a.count || 0));
}

/* 按 id 取单个薄弱点 */
function getWeakPointById(id) {
  const w = getWeak();
  return w[id] || null;
}

/* 更新单个薄弱点 */
function upsertWeakPoint(wp) {
  const w = getWeak();
  if (!wp || !wp.id) return;
  w[wp.id] = wp;
  saveWeak(w);
}

function saveWeak(w) {
  writeLocalCache('ai_en_weak', JSON.stringify(w));
  apiSave('weak', w);
}

function addWeakPoint(category, point, suggestion, evidenceSource) {
  const w = getWeak();
  // 尝试匹配已有同类别+同内容的薄弱点（v1 遗留 key 也兼容）
  let found = null;
  for (const [k, v] of Object.entries(w)) {
    if (!v || typeof v !== 'object') continue;
    if (v.point === point && v.category === category) { found = v; break; }
    // 旧 key 形如 "语法搭配|点"
    if (k.includes('|') && k.split('|').slice(1).join('|') === point && k.split('|')[0] === category) {
      found = migrateWeakPoint(v, k);
      break;
    }
  }
  if (found) {
    found.count = (found.count || 0) + 1;
    if (suggestion && !found.suggestion) found.suggestion = suggestion;
    if (!found.id) { found.id = newWeakPointId(); }
    w[found.id] = found;
  } else {
    const wp = {
      id: newWeakPointId(),
      category: category || '语法搭配',
      point: point || '',
      suggestion: suggestion || '',
      count: 1,
      interval: 1,
      ease: 2.5,
      streak: 0,
      last_reviewed_at: null,
      last_synced_at: null,
      next_due_at: null,
      anki_notes: [],
      archived: false,
      created_at: new Date().toISOString()
    };
    w[wp.id] = wp;
    found = wp;
  }
  saveWeak(w);
  // Only explicitly detected errors contribute evidence. Viewing a page or
  // synchronizing a deck cannot count as an attempt.
  if (typeof nativeSchedulerAdapter !== 'undefined' && nativeSchedulerAdapter?.recordLearning && found?.id) {
    const mode = evidenceSource || '';
    const source = /听力/.test(category) ? 'listening' : /阅读|六选四/.test(category) ? 'reading'
      : /口语/.test(category) ? 'speaking' : mode;
    const ability = ['reading','listening'].includes(source) ? 'recognition'
      : ['translation','writing','speaking','chat'].includes(source) ? 'production' : 'other';
    if (source && typeof webReviewNativeEventId === 'function') nativeSchedulerAdapter.recordLearning({event_id:webReviewNativeEventId(),
      concept_id:found.id,source,ability,success:false}).catch(() => {});
  }
  renderWeak();
  return found;
}

function findKeyByName(w, category, point) {
  for (const [k, v] of Object.entries(w)) {
    if (v && v.point === point && v.category === category && k.includes('|')) return k;
  }
  return null;
}

/* ---------- Conversations ---------- */
function getAllConversations() {
  try { return JSON.parse(readLocalCache('ai_en_convs') || '{}'); } catch(e) { return {}; }
}
function cacheConversations(convs) {
  // 服务端是权威数据源：即使本地写入因配额失败，也必须把这次改动推上去，
  // 否则用户只看到「回复失败」而对话内容实际已丢。
  if (!writeLocalCache('ai_en_convs', JSON.stringify(convs)) && typeof toastMsg === 'function') {
    try { toastMsg('⚠️ 本地存储已满，本地缓存未更新（对话仍会保存到服务器）', 'error', 4000); } catch (_) {}
  }
}
function saveAllConversations(convs) {
  cacheConversations(convs);
  apiSave('conversations', convs);
}
async function pullConversations() {
  if (!isAuthed() || _saveInflight.conversations || syncStatus.failedKeys.has('conversations')) return;
  let pending = [];
  try { pending = JSON.parse(readLocalCache('ai_en_conv_deletes') || '[]'); } catch (e) {}
  if (pending.length) return;
  if (syncStatus.failedKeys.has('conversation_deletions')) return;
  const remote = await apiLoad('conversations');
  if (!remote || _saveInflight.conversations || syncStatus.failedKeys.has('conversations')) return;
  if (JSON.stringify(remote) !== JSON.stringify(getAllConversations())) {
    cacheConversations(remote);
    if (typeof renderSidebar === 'function') renderSidebar();
  }
}
function getCurrentConvId() {
  return readLocalCache('ai_en_current_conv') || null;
}
function setCurrentConvId(id) {
  if (id) writeLocalCache('ai_en_current_conv', id);
  else removeLocalCache('ai_en_current_conv');
  // current_conv 一并持久化到 DB settings。
  // 必须同时更新本地 backup 快照，否则下次读到的是旧快照，会把新保存的设置覆盖回去。
  const settings = getSettingsBackup();
  settings.current_conv = id || null;
  saveSettingsBackup(settings);
  apiSave('settings', settings);
}
function getSettingsBackup() {
  try { return JSON.parse(readLocalCache('ai_en_settings_backup') || '{}'); } catch(e) { return {}; }
}
function saveSettingsBackup(settings) {
  writeLocalCache('ai_en_settings_backup', JSON.stringify(settings || {}));
}

function generateConvId() {
  return 'conv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}

function createConversation(title, topic) {
  const convs = getAllConversations();
  const id = generateConvId();
  convs[id] = {
    id: id,
    title: title || '新对话',
    topic: topic || 'free',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: []
  };
  saveAllConversations(convs);
  setCurrentConvId(id);
  return id;
}

function saveConversation(messages) {
  const id = getCurrentConvId();
  if (!id) return;
  const convs = getAllConversations();
  if (!convs[id]) return;
  convs[id].messages = messages;
  convs[id].updatedAt = new Date().toISOString();
  // Auto-title from first user message (handle tree structure)
  if (!convs[id].title || convs[id].title === '新对话') {
    const firstUser = findFirstUserContent(messages);
    if (firstUser) {
      convs[id].title = firstUser.replace(/[\n\r]+/g, ' ').substring(0, 28) + (firstUser.length > 28 ? '...' : '');
    }
  }
  saveAllConversations(convs);
}

function findFirstUserContent(nodes) {
  if (!nodes) return null;
  for (const n of nodes) {
    const v = n.variants ? n.variants[n.activeVariant || 0] : null;
    const content = v ? v.content : n.content;
    if (n.role === 'user' && content) return content;
    const child = findFirstUserContent(v ? v.next : (n.next || []));
    if (child) return child;
  }
  return null;
}

function deleteConversation(id) {
  const convs = getAllConversations();
  delete convs[id];
  cacheConversations(convs);
  let pending = [];
  try { pending = JSON.parse(readLocalCache('ai_en_conv_deletes') || '[]'); } catch (e) {}
  if (!Array.isArray(pending)) pending = [];
  if (!pending.includes(id)) pending.push(id);
  writeLocalCache('ai_en_conv_deletes', JSON.stringify(pending));
  apiDeleteConversation(id);
  if (getCurrentConvId() === id) {
    setCurrentConvId(null);
  }
}

function loadConversation(id) {
  const convs = getAllConversations();
  return convs[id] || null;
}

function getConversationTitle(id) {
  const convs = getAllConversations();
  const c = convs[id];
  if (!c) return '未知对话';
  return c.title || '新对话 ' + new Date(c.createdAt).toLocaleDateString();
}

function formatTime(iso) {
  const d = new Date(iso);
  const now = new Date();
  const diff = now - d;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前';
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}
