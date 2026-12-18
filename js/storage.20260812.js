/* ============================================================
   AI 英语对话教练 - Storage (localStorage + Backend API)
============================================================ */

// 同源访问：通过 nginx 反向代理 /api/ 到后端
const BACKEND_URL = '';

/* ---------- Backend API (auto-persist to server) ---------- */
async function apiSave(key, data) {
  try {
    const res = await fetch(BACKEND_URL + '/api/save/' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return res.ok;
  } catch (e) {
    console.warn('Backend save failed:', key, e.message);
    return false;
  }
}

async function apiLoad(key) {
  try {
    const res = await fetch(BACKEND_URL + '/api/load/' + key);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn('Backend load failed:', key, e.message);
    return null;
  }
}

/* ---------- Initialize from backend on startup ---------- */
async function initBackendStorage() {
  // Try to load all data from backend
  const convs = await apiLoad('conversations');
  if (convs) localStorage.setItem('ai_en_convs', JSON.stringify(convs));
  const currentId = await apiLoad('current_conv');
  if (currentId !== null && currentId !== undefined && currentId !== '') {
    localStorage.setItem('ai_en_current_conv', String(currentId));
  }
  const vocab = await apiLoad('vocab');
  if (vocab) localStorage.setItem('ai_en_vocab', JSON.stringify(vocab));
  const weak = await apiLoad('weak');
  if (weak) localStorage.setItem('ai_en_weak', JSON.stringify(weak));
  const settings = await apiLoad('settings');
  if (settings) {
    localStorage.setItem('ai_en_settings_backup', JSON.stringify(settings));
  }
}

/* ---------- Vocabulary ---------- */
function getVocab() {
  try { return JSON.parse(localStorage.getItem('ai_en_vocab') || '[]'); } catch(e) { return []; }
}
function saveVocab(v) {
  localStorage.setItem('ai_en_vocab', JSON.stringify(v));
  apiSave('vocab', v);
}

/* ---------- Weak Points ---------- */
function getWeak() {
  try { return JSON.parse(localStorage.getItem('ai_en_weak') || '{}'); } catch(e) { return {}; }
}
function saveWeak(w) {
  localStorage.setItem('ai_en_weak', JSON.stringify(w));
  apiSave('weak', w);
}

function addWeakPoint(category, point) {
  const w = getWeak();
  const key = category + '|' + point;
  if (!w[key]) w[key] = { category, point, count: 0 };
  w[key].count++;
  saveWeak(w);
  renderWeak();
}

/* ---------- Conversations ---------- */
function getAllConversations() {
  try { return JSON.parse(localStorage.getItem('ai_en_convs') || '{}'); } catch(e) { return {}; }
}
function saveAllConversations(convs) {
  localStorage.setItem('ai_en_convs', JSON.stringify(convs));
  apiSave('conversations', convs);
}
function getCurrentConvId() {
  return localStorage.getItem('ai_en_current_conv') || null;
}
function setCurrentConvId(id) {
  if (id) localStorage.setItem('ai_en_current_conv', id);
  else localStorage.removeItem('ai_en_current_conv');
  apiSave('current_conv', id || null);
}

function generateConvId() {
  return 'conv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}

function createConversation(title) {
  const convs = getAllConversations();
  const id = generateConvId();
  convs[id] = {
    id: id,
    title: title || '新对话',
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
  // Auto-title from first user message
  if (!convs[id].title || convs[id].title === '新对话') {
    const firstUser = messages.find(m => m.role === 'user');
    if (firstUser) {
      convs[id].title = firstUser.content.replace(/[\\n\\r]+/g, ' ').substring(0, 28) + (firstUser.content.length > 28 ? '...' : '');
    }
  }
  saveAllConversations(convs);
}

function deleteConversation(id) {
  const convs = getAllConversations();
  delete convs[id];
  saveAllConversations(convs);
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

