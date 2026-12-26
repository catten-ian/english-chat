/* ============================================================
   AI 英语对话教练 - 配置模块（server/config.js）
   集中管理：路径、大小/超时常量、env 密钥、user_data key 约定、
   Anki 白名单、静态白名单、备份保留策略。
   由 server.js（入口）→ server/app.js 组装使用。
   ============================================================ */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* 项目根：本文件位于 <root>/server/ 下 */
const BASE = path.join(__dirname, '..');

// DATA_DIR / DB_PATH 可用环境变量覆盖，便于测试使用临时目录（绝不碰真实 data/app.db）
const DATA_DIR = process.env.AI_EN_DATA_DIR ? path.resolve(process.env.AI_EN_DATA_DIR) : path.join(BASE, 'data');
const MUSIC_DIR = path.join(BASE, 'music');
const GAME_DIST_DIR = path.join(BASE, 'game', 'dist');
const GAME_PUBLIC_DIR = path.join(BASE, 'game', 'public');
const GAME_DIR = fs.existsSync(path.join(GAME_DIST_DIR, 'index.html')) ? GAME_DIST_DIR : GAME_PUBLIC_DIR;
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = process.env.AI_EN_DB_PATH ? path.resolve(process.env.AI_EN_DB_PATH) : path.join(DATA_DIR, 'app.db');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(MUSIC_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/* ---- 备份保留策略（多时间节点，避免只留最近一天的密集备份） ----
   每个节点保留"距今最接近该时间"的一份 + 最新一份，其余删除。
   节点：2分钟 / 5分钟 / 10分钟 / 1小时 / 1天 / 2天 / 3天 / 7天 / 30天 */
const BACKUP_RETENTION_MS = [
  2 * 60 * 1000,            // 2 分钟
  5 * 60 * 1000,            // 5 分钟
  10 * 60 * 1000,           // 10 分钟
  60 * 60 * 1000,           // 1 小时
  24 * 60 * 60 * 1000,      // 1 天
  2 * 24 * 60 * 60 * 1000,  // 2 天
  3 * 24 * 60 * 60 * 1000,  // 3 天
  7 * 24 * 60 * 60 * 1000,  // 7 天
  30 * 24 * 60 * 60 * 1000  // 30 天
];

/* 服务端常驻备份间隔（分钟）。即便浏览器关闭、定时器不触发，后端也会定期
   VACUUM INTO 快照。设为 0 关闭。env AI_EN_BACKUP_INTERVAL_MIN 可覆盖。 */
const BACKUP_INTERVAL_MIN = (() => {
  const raw = (process.env.AI_EN_BACKUP_INTERVAL_MIN ?? '').trim();
  if (raw === '') return 60; // 默认每小时
  const v = Number(raw);
  return Number.isFinite(v) ? Math.max(0, v) : 60;
})();

/* 异盘备份副本目录（可选）。设置后每次备份会把快照额外复制一份到这里，
   建议指向另一块盘 / 同步盘目录，防单盘损坏。env AI_EN_BACKUP_EXTRA_DIR。 */
const BACKUP_EXTRA_DIR = (() => {
  const dir = (process.env.AI_EN_BACKUP_EXTRA_DIR || '').trim();
  if (!dir) return null;
  try { fs.mkdirSync(dir, { recursive: true }); return dir; }
  catch (e) { console.error('[CONFIG] 异盘备份目录不可用，已忽略：' + e.message); return null; }
})();

const MAX_BODY = 24 * 1024 * 1024;
const MAX_USER_DATA = 8 * 1024 * 1024;   // 单个 user_data key 上限
const MAX_ANKI_BODY = 12 * 1024 * 1024;  // Anki 代理请求上限（含 base64 音频）
const PROXY_TIMEOUT = 240000;             // 首次连接/非流式请求上限；流式生成本身没有总时长限制
const STREAM_FIRST_BYTE_TIMEOUT = 240000;  // 收到流式响应头后等待首个数据块
const STREAM_IDLE_TIMEOUT = 180000;       // SSE 空闲上限
const SESSION_TTL_DAYS = 30;
const DISABLE_DEMO_USERS = process.env.AI_EN_DISABLE_DEMO_USERS === '1';

/* user_data 允许的 key → 顶层类型约定（服务端强校验，防止损坏值覆盖有效数据） */
const USER_DATA_KEYS = {
  conversations: 'object',
  vocab: 'array',
  weak: 'object',
  settings: 'object',
  reading: 'object',
  characters: 'array',
  avatar: 'string',
  strategist: 'array',
  anki_tasks: 'array'
};

/* ==================== Keys: env > .env ==================== */
function loadEnvFile(p) {
  const out = {};
  try {
    const txt = fs.readFileSync(p, 'utf8');
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || m[0].startsWith('#')) continue;
      out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch (e) {}
  return out;
}
const env = { ...loadEnvFile(path.join(BASE, '.env')) };
const CONVERSATION_SYNC_SECRET = (process.env.AI_EN_SYNC_SECRET ?? env.AI_EN_SYNC_SECRET ?? '').trim();
const CONVERSATION_SYNC_PEER = (process.env.AI_EN_SYNC_PEER_URL ?? env.AI_EN_SYNC_PEER_URL ?? '').trim();
if (CONVERSATION_SYNC_PEER && (!/^https:\/\//.test(CONVERSATION_SYNC_PEER) || CONVERSATION_SYNC_SECRET.length < 32)) {
  throw new Error('conversation sync requires an HTTPS peer and a secret of at least 32 characters');
}
/* 密钥用可变量 + getter 暴露：设置面板里更换 key 后需要进程内立即生效
   （否则只能重启服务）。
   读取顺序：进程环境变量优先于 .env 文件。注意判断用 !== undefined
   而不是真值——测试会显式注入空串表示「强制未配置」，若用 || 会
   意外回落到开发者本机 .env 的真实 key。 */
function pickKey(envName, fileValue) {
  const v = process.env[envName];
  return (v !== undefined ? v : fileValue) || '';
}
let _MINIMAX_KEY = pickKey('MINIMAX_API_KEY', env.MINIMAX_API_KEY);
let _ELEVEN_KEY = pickKey('ELEVEN_API_KEY', env.ELEVEN_API_KEY);
const CHIVOX_KEY = pickKey('CHIVOX_API_KEY', env.CHIVOX_API_KEY);
const SPEAKING_XFYUN = {
  appId: pickKey('XFYUN_ISE_APP_ID', env.XFYUN_ISE_APP_ID),
  key: pickKey('XFYUN_ISE_API_KEY', env.XFYUN_ISE_API_KEY),
  secret: pickKey('XFYUN_ISE_API_SECRET', env.XFYUN_ISE_API_SECRET)
};
let _MINIMAX_BASE = pickKey('MINIMAX_BASE', env.MINIMAX_BASE) || 'https://api.minimaxi.com';
// Global upstream fallback; credentials are injected through the service environment.
const AIHUB8_BASE = () => pickKey('AIHUB8_BASE', env.AIHUB8_BASE) || 'https://api.aihub8.top';
const AIHUB8_KEY = () => pickKey('AIHUB8_API_KEY', env.AIHUB8_API_KEY);
<<<<<<< .online-latest/merge-server/local-server__config.js
const AIHUB8_MODEL = () => pickKey('AIHUB8_MODEL', env.AIHUB8_MODEL).trim() || 'gpt-6.1-terra';
const RESPONSES_FALLBACK_KEY = () => pickKey('RESPONSES_FALLBACK_KEY', env.RESPONSES_FALLBACK_KEY);
const RESPONSES_FALLBACK_BASE = () => pickKey('RESPONSES_FALLBACK_BASE', env.RESPONSES_FALLBACK_BASE) || 'https://api.gpt.ge';
||||||| .online-latest/merge-server/base-server__config.js
const AIHUB8_MODEL = () => pickKey('AIHUB8_MODEL', env.AIHUB8_MODEL) || 'gpt-6.1-terra';
=======
const AIHUB8_MODEL = () => pickKey('AIHUB8_MODEL', env.AIHUB8_MODEL) || 'gpt-6.1-terra';
const RESPONSES_FALLBACK_KEY = () => pickKey('RESPONSES_FALLBACK_KEY', env.RESPONSES_FALLBACK_KEY);
const RESPONSES_FALLBACK_BASE = () => pickKey('RESPONSES_FALLBACK_BASE', env.RESPONSES_FALLBACK_BASE) || 'https://api.gpt.ge';
>>>>>>> .online-latest/merge-server/remote-server__config.js
// OpenAI-compatible provider registry.  Secrets stay server-side; the browser
// only selects an allow-listed provider id and model name.
const PROVIDER_DEFS = Object.freeze({
  aihub8: { label: 'AIHub8', base: AIHUB8_BASE(), key: () => AIHUB8_KEY(), defaultModel: AIHUB8_MODEL() },
  minimax: { label: 'MiniMax', base: _MINIMAX_BASE, key: () => _MINIMAX_KEY, defaultModel: 'MiniMax-M3.1', models: ['MiniMax-M3', 'MiniMax-M3.1'] },
  openai: { label: 'OpenAI-compatible', base: pickKey('OPENAI_BASE', env.OPENAI_BASE) || 'https://api.openai.com', key: () => pickKey('OPENAI_API_KEY', env.OPENAI_API_KEY), defaultModel: pickKey('OPENAI_MODEL', env.OPENAI_MODEL) || 'gpt-4o-mini' },
  deepseek: { label: 'DeepSeek', base: pickKey('DEEPSEEK_BASE', env.DEEPSEEK_BASE) || 'https://api.deepseek.com', key: () => pickKey('DEEPSEEK_API_KEY', env.DEEPSEEK_API_KEY), defaultModel: pickKey('DEEPSEEK_MODEL', env.DEEPSEEK_MODEL) || 'deepseek-chat' },
  qwen: { label: 'Qwen', base: pickKey('QWEN_BASE', env.QWEN_BASE) || 'https://dashscope.aliyuncs.com/compatible-mode', key: () => pickKey('QWEN_API_KEY', env.QWEN_API_KEY), defaultModel: pickKey('QWEN_MODEL', env.QWEN_MODEL) || 'qwen-plus' },
  siliconflow: { label: 'SiliconFlow', base: pickKey('SILICONFLOW_BASE', env.SILICONFLOW_BASE) || 'https://api.siliconflow.cn', key: () => pickKey('SILICONFLOW_API_KEY', env.SILICONFLOW_API_KEY), defaultModel: pickKey('SILICONFLOW_MODEL', env.SILICONFLOW_MODEL) || 'Qwen/Qwen3-8B' },
  openrouter: { label: 'OpenRouter', base: pickKey('OPENROUTER_BASE', env.OPENROUTER_BASE) || 'https://openrouter.ai/api', key: () => pickKey('OPENROUTER_API_KEY', env.OPENROUTER_API_KEY), defaultModel: pickKey('OPENROUTER_MODEL', env.OPENROUTER_MODEL) || 'openai/gpt-4o-mini' },
  ollama: { label: 'Ollama', base: pickKey('OLLAMA_BASE', env.OLLAMA_BASE) || 'http://127.0.0.1:11434', key: () => pickKey('OLLAMA_API_KEY', env.OLLAMA_API_KEY), requiresKey: false, defaultModel: pickKey('OLLAMA_MODEL', env.OLLAMA_MODEL) || 'qwen3:8b' },
  custom: { label: 'Custom OpenAI-compatible', base: pickKey('CUSTOM_LLM_BASE', env.CUSTOM_LLM_BASE), key: () => pickKey('CUSTOM_LLM_API_KEY', env.CUSTOM_LLM_API_KEY), defaultModel: pickKey('CUSTOM_LLM_MODEL', env.CUSTOM_LLM_MODEL) || '' }
});
const KEY_SOURCES = {
  minimax: process.env.MINIMAX_API_KEY !== undefined ? 'env' : (env.MINIMAX_API_KEY ? 'file' : 'none'),
  eleven: process.env.ELEVEN_API_KEY !== undefined ? 'env' : (env.ELEVEN_API_KEY ? 'file' : 'none')
};
function setRuntimeKey(service, key) {
  if (service === 'minimax') _MINIMAX_KEY = key;
  else if (service === 'eleven') _ELEVEN_KEY = key;
}
function setMinimaxBase(base) { if (base) _MINIMAX_BASE = String(base).trim(); }
/* 密钥/上游地址以函数形式暴露：调用点取的是当前值，
   设置面板换 key 后立即生效而无需重启。 */
const MINIMAX_KEY = () => _MINIMAX_KEY;
const ELEVEN_KEY = () => _ELEVEN_KEY;
const MINIMAX_BASE = () => _MINIMAX_BASE;

/* 允许的 Origin。
   注意：这里刻意不包含 'null'。`Origin: null` 由 sandbox iframe / data: 文档发出，
   任意第三方站点都能构造，等于给外部页面开了带凭据的跨源读权限
   （配合默认账户 + /api/keys/rotate-base 可窃取上游 API key）。
   本应用页面由本服务自身提供，不需要 file:// 支持。 */
const ALLOWED_ORIGINS = new Set([
  'http://localhost:8091', 'http://127.0.0.1:8091',
  'https://www.catten.cyou', 'https://catten.cyou'
]);

/* ==================== Anki 代理白名单与归属校验 ====================
   AnkiConnect 是无鉴权的本机高权限接口。代理若原样转发任意 action，
   等于把整个 Anki 集合的读写能力暴露给任意已登录用户。
   这里只放行本应用实际使用的 action，并强制所有牌组操作限定在
   「英语学习::<当前用户名>」子树内。
   注意：ANKI_DECK_PREFIX 需与 js/config.js 中的常量保持一致。 */
const ANKI_DECK_PREFIX = '英语学习';
// 允许创建/改样式的笔记类型（与 js/config.js、js/app.js 中的模型名对应）
const ANKI_ALLOWED_MODELS = new Set(['Basic', 'Basic (and reversed card)', '英语学习-基础卡', '英语学习-词汇', '英语学习-薄弱点问答']);
const ANKI_TEMPLATE_MODELS = new Set(['英语学习-基础卡', '英语学习-词汇', '英语学习-薄弱点问答']);
const ANKI_MAX_NOTES = 200;      // 单次 addNotes/canAddNotes 上限
const ANKI_MAX_CARDS = 500;      // 单次 cardsInfo/changeDeck 卡片数上限
const ANKI_MAX_MEDIA_B64 = 8 * 1024 * 1024;  // storeMediaFile base64 上限

// 只读/无副作用（不涉及牌组归属）
const ANKI_READONLY_ACTIONS = new Set([
  'version', 'deckNames', 'modelNames',
  'getNumCardsReviewedToday', 'getNumCardsReviewedByDay'
]);
// GUI 复习动作：作用于 Anki 当前复习会话，无牌组参数
const ANKI_GUI_ACTIONS = new Set(['guiCurrentCard', 'guiShowAnswer', 'guiAnswerCard', 'guiUndo']);
// 需要逐项校验参数的动作
const ANKI_GUARDED_ACTIONS = new Set([
  'addNote', 'addNotes', 'canAddNotes', 'createDeck', 'changeDeck',
  'findCards', 'cardsInfo', 'getDeckStats', 'guiDeckReview',
  'findNotes', 'notesInfo',
  'updateNoteFields',
  'createModel', 'updateModelStyling', 'updateModelTemplates', 'storeMediaFile'
]);

/* ==================== Static whitelist ====================
   安全模型：每个公开 URL 前缀映射到一个独立的物理根目录。
   - 先解码，再逐段校验，最后用 path.resolve + 前缀比较确认没有逃出该根目录
   - 任何 '..' / 反斜杠 / NUL / 绝对路径一律拒绝
   - 扩展名必须在白名单内（不再用 octet-stream 兜底，避免 .env/.db 被下载）
*/
const STATIC_MIME = { '.hdr': 'image/vnd.radiance', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'audio/webm', '.flac': 'audio/flac', '.opus': 'audio/ogg', '.aac': 'audio/aac' };
// URL 前缀 → 物理根目录（只有这些目录对外可见）
const STATIC_DIRS = {
  '/css/': path.join(BASE, 'css'),
  '/js/': path.join(BASE, 'js'),
  '/vendor/': path.join(BASE, 'vendor'),
  '/music/': MUSIC_DIR,
    '/img/': path.join(BASE, 'img'),
    '/world-game/': GAME_DIR
};
const INDEX_FILE = path.join(BASE, 'index.html');

module.exports = {
  CHIVOX_KEY, SPEAKING_XFYUN,
  BASE, DATA_DIR, MUSIC_DIR, BACKUP_DIR, DB_PATH,
  BACKUP_RETENTION_MS, BACKUP_INTERVAL_MIN, BACKUP_EXTRA_DIR,
  MAX_BODY, MAX_USER_DATA, MAX_ANKI_BODY,
  PROXY_TIMEOUT, STREAM_FIRST_BYTE_TIMEOUT, STREAM_IDLE_TIMEOUT, SESSION_TTL_DAYS,
  DISABLE_DEMO_USERS,
  USER_DATA_KEYS,
  CONVERSATION_SYNC_SECRET, CONVERSATION_SYNC_PEER,
  MINIMAX_KEY, ELEVEN_KEY, MINIMAX_BASE, AIHUB8_BASE, AIHUB8_KEY, AIHUB8_MODEL, RESPONSES_FALLBACK_KEY, RESPONSES_FALLBACK_BASE, ALLOWED_ORIGINS,
  PROVIDER_DEFS,
  KEY_SOURCES, setRuntimeKey, setMinimaxBase,
  ENV_FILE: process.env.AI_EN_ENV_FILE ? path.resolve(process.env.AI_EN_ENV_FILE) : path.join(BASE, '.env'),
  ANKI_DECK_PREFIX, ANKI_ALLOWED_MODELS, ANKI_TEMPLATE_MODELS, ANKI_MAX_NOTES, ANKI_MAX_CARDS, ANKI_MAX_MEDIA_B64,
  ANKI_READONLY_ACTIONS, ANKI_GUI_ACTIONS, ANKI_GUARDED_ACTIONS,
    STATIC_MIME, STATIC_DIRS, INDEX_FILE, GAME_DIR, GAME_DIST_DIR, GAME_PUBLIC_DIR
};

