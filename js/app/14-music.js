/* ============================================================
   AI 英语对话教练 — 背景音乐播放器（含多标签页互斥）
   由 js/app.js 拆分而来（原 5410-5621 行）。
   注意：这些脚本按 index.html 中的顺序加载，顺序不可调整
   （存在顶层 IIFE / 事件绑定 / const 声明的执行顺序依赖）。

   功能：
   - 顶部按钮：单击播放/暂停、双击下一首、滚轮调音量、悬停展开迷你播放器
   - 播放模式：列表循环 / 单曲循环 / 随机播放（musicMode 设置项）
   - 进度条可拖动跳转（迷你播放器 + 设置面板各一份）
   - Media Session：系统媒体键 / 锁屏控制（navigator.mediaSession）
   - 曲目播放失败自动跳过；刷新页面后尝试续播（受浏览器自动播放策略限制）
   - 多标签页互斥（BroadcastChannel）；TTS 朗读时压低/暂停由 AudioManager 协调
============================================================ */
/* ============ 背景音乐（顶部导航栏按钮） ============ */
let musicItems = [];          // [{ file, name }]
let musicBuiltinItems = [];
let musicInitialization;
let musicObjectUrl = '';
let musicRequest = 0;
let musicAudioTrack = '';
let musicPending = false;
const MUSIC_TRACK_KEY = 'ai_en_music_track';
let musicIdx = -1;            // 当前播放索引
let musicAudio = null;        // Audio 实例
let musicPreloadAudio = null; // 下一首的预加载 Audio 实例
let musicPreloadIdx = -1;
let musicBubbleTimer = null;  // 气泡自动隐藏定时器
let musicClickTimer = null;   // 单击/双击区分定时器
let musicTabId = null;        // 本标签页唯一 ID（跨标签页互斥用）
let musicBC = null;           // BroadcastChannel 实例（多标签页互斥）
let musicPopEl = null;        // 迷你播放器弹层元素
let musicPopShowTimer = null; // 弹层悬停展开定时器
let musicPopHideTimer = null; // 弹层隐藏定时器

const MUSIC_MODES = [
  { id: 'list',    icon: '🔁', label: '列表循环' },
  { id: 'single',  icon: '🔂', label: '单曲循环' },
  { id: 'shuffle', icon: '🔀', label: '随机播放' }
];
const MUSIC_PLAYING_FLAG = 'ai_en_music_playing';

function musicEnabled() { return getSetting('musicEnabled', true) !== false; }
function musicAutoNext() { return getSetting('musicAutoNext', true) !== false; }
function musicMode() {
  const m = getSetting('musicMode', 'list');
  return MUSIC_MODES.some(x => x.id === m) ? m : 'list';
}
function musicModeLabel(id) {
  const o = MUSIC_MODES.find(x => x.id === (id || musicMode()));
  return o ? (o.icon + ' ' + o.label) : '';
}
// Only suggest lyric-free tracks for focus when their title is unambiguous.
function musicTrackIsLyricFree(item) {
  return /纯音乐|伴奏|instrumental|no\s*lyrics|ludovico\s*einaudi|竹笛版/i.test(String(item && (item.name || item.file) || ''));
}
function musicLibraryPrefs(isCustom = false) {
  let value;
  if (isCustom) {
    try { value = JSON.parse(localStorage.getItem('ai_en_music_custom_prefs')); } catch (_) {}
  } else {
    value = getSetting('musicLibraryPrefs', {});
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function musicTrackPreference(item, kind) {
  if (!item) return false;
  const values = musicLibraryPrefs(!!item.source)[kind];
  return Array.isArray(values) && values.includes(item.file);
}
function musicTrackFavorite(item) { return musicTrackPreference(item, 'favorites'); }
function musicTrackHidden(item) { return musicTrackPreference(item, 'hidden'); }
function musicFilter() {
  const value = getSetting('musicFilter', 'all');
  return ['all', 'focus', 'favorites'].includes(value) ? value : 'all';
}
function musicLibraryLabel() {
  return ({ all: '全部曲目', focus: '无歌词专注', favorites: '我的收藏' })[musicFilter()];
}
function musicAvailableIndices() {
  const filter = musicFilter();
  const builtin = musicLibraryPrefs();
  const custom = musicLibraryPrefs(true);
  const values = key => new Set([...(Array.isArray(builtin[key]) ? builtin[key] : []),
    ...(Array.isArray(custom[key]) ? custom[key] : [])]);
  const hidden = values('hidden');
  const favorites = filter === 'favorites' ? values('favorites') : null;
  const indices = [];
  musicItems.forEach((item, index) => {
    if (!musicSources.includes(item) || hidden.has(item.file)) return;
    if (filter === 'focus' && !musicTrackIsLyricFree(item)) return;
    if (favorites && !favorites.has(item.file)) return;
    indices.push(index);
  });
  return indices;
}
function musicSetFilter(value) {
  if (!['all', 'focus', 'favorites'].includes(value)) return;
  setSetting('musicFilter', value);
  refreshMusicSettingsControls();
}
function musicUseAllTracks() {
  if (musicFilter() !== 'all') setSetting('musicFilter', 'all');
}

function musicToggleTrackPreference(kind) {
  const item = musicItems[musicIdx];
  if (!item || !['favorites', 'hidden'].includes(kind)) return;
  const prefs = musicLibraryPrefs(!!item.source);
  const values = new Set(Array.isArray(prefs[kind]) ? prefs[kind] : []);
  if (values.has(item.file)) values.delete(item.file); else values.add(item.file);
  const updated = { ...prefs, [kind]: [...values] };
  if (item.source) localStorage.setItem('ai_en_music_custom_prefs', JSON.stringify(updated));
  else setSetting('musicLibraryPrefs', updated);
  refreshMusicSettingsControls();
}
function musicRestoreHidden() {
  const prefs = musicLibraryPrefs();
  setSetting('musicLibraryPrefs', { ...prefs, hidden: [] });
  localStorage.setItem('ai_en_music_custom_prefs', JSON.stringify({ ...musicLibraryPrefs(true), hidden: [] }));
  refreshMusicSettingsControls();
}
function musicTrackKind(item) { return musicTrackIsLyricFree(item) ? '无歌词' : '歌曲'; }
function cycleMusicMode() {
  const i = MUSIC_MODES.findIndex(x => x.id === musicMode());
  const next = MUSIC_MODES[(i + 1) % MUSIC_MODES.length];
  setSetting('musicMode', next.id);
  updateMusicUI();
  showMusicBubble(next.icon + ' ' + next.label);
}

// 向其它标签页广播音乐状态（同一 profile / 同一 origin 下共享）
function musicBroadcast(msg) {
  try {
    if (!musicBC || !('BroadcastChannel' in window)) return;
    if (!musicTabId) musicTabId = 'tab_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    msg.tabId = musicTabId;
    musicBC.postMessage(msg);
  } catch (e) { dbg('MUSIC_BC_SEND', e.message); }
}

// 监听其它标签页的播放广播：保证同一时刻只有一个页面在播放背景音乐
function initMusicChannel() {
  try {
    if (!('BroadcastChannel' in window)) return;
    if (musicBC) { try { musicBC.close(); } catch (e) {} }
    musicBC = new BroadcastChannel('ai-en-music');
    musicBC.onmessage = function(e) {
      const m = e && e.data;
      if (!m || m.tabId === musicTabId) return;
      if (m.type === 'play') {
        // 其它标签页开始播放 → 本页若在播则静默暂停（互斥，不重叠）
        if (!musicPending && (!musicAudio || musicAudio.paused)) return;
        // Local playlists and permissions can differ between pages.
        if (musicPending) stopMusicTrack(false);
        else musicAudio.pause();
        updateMusicUI();
        showMusicBubble('🎵 已在另一页面播放，本页已暂停');
      } else if (m.type === 'pause') {
        // 另一页面暂停：保持本页已暂停状态即可（无需额外动作）
        if (musicAudio && musicAudio.paused) updateMusicUI();
      }
    };
  } catch (e) { dbg('MUSIC_BC', e.message); }
}

function musicSettingsOptions() {
  if (!musicItems.length) return '<option value="">暂无曲目</option>';
  const indices = musicAvailableIndices();
  if (!indices.length) return '<option value="">此清单暂无曲目</option>';
  const placeholder = indices.includes(musicIdx) ? '' : '<option value="" selected>选择曲目</option>';
  return placeholder + indices.map(i => {
    const item = musicItems[i];
    const label = item.relativePath?.includes('/') ? item.relativePath : item.name || item.file;
    return `<option value="${i}" ${i === musicIdx ? 'selected' : ''}>${esc(label)} · ${musicTrackKind(item)}</option>`;
  }).join('');
}

function musicAssetUrl(item) {
  if (!item) return '';
  if (item.url) return item.url;
  const file = encodeURIComponent(String(item.file || '')).replace(/%2F/gi, '');
  const version = item.version ? '?v=' + encodeURIComponent(String(item.version)) : '';
  const mount = BACKEND_URL || (typeof location !== 'undefined' && location.pathname.startsWith('/english/') ? '/english' : '');
  return mount + '/music/' + file + version;
}

function musicNextIndex() {
  const indices = musicAvailableIndices();
  if (!indices.length) return -1;
  const position = indices.indexOf(musicIdx);
  if (musicMode() === 'shuffle' && indices.length > 1) {
    let n = musicIdx;
    while (n === musicIdx) n = indices[Math.floor(Math.random() * indices.length)];
    return n;
  }
  return position < 0 ? indices[0] : indices[(position + 1) % indices.length];
}

function musicPreloadNext() {
  const next = musicNextIndex();
  if (next < 0 || next === musicIdx || musicItems[next].source || musicPreloadIdx === next) return;
  try {
    if (musicPreloadAudio) { musicPreloadAudio.src = ''; musicPreloadAudio = null; }
    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = musicAssetUrl(musicItems[next]);
    audio.addEventListener('error', function() {
      if (musicPreloadIdx === next) { musicPreloadIdx = -1; musicPreloadAudio = null; }
    }, { once: true });
    if (typeof audio.load === 'function') audio.load();
    musicPreloadAudio = audio;
    musicPreloadIdx = next;
  } catch (e) { musicPreloadAudio = null; musicPreloadIdx = -1; }
}

function applyMusicEnabledUI() {
  const btn = document.getElementById('musicToggle');
  const enabled = musicEnabled();
  if (btn) {
    btn.disabled = !enabled;
    btn.classList.toggle('disabled', !enabled);
  }
  if (!enabled && musicPending) stopMusicTrack();
  if (!enabled && musicAudio && !musicAudio.paused) {
    musicAudio.pause();
    localStorage.removeItem(MUSIC_PLAYING_FLAG);
    musicBroadcast({ type: 'pause' });   // 关闭音乐 → 通知其它页也停
    updateMusicUI();
  }
}

function refreshMusicSettingsControls() {
  for (const id of ['setMusicTrack', 'musicPopTrack']) {
    const select = document.getElementById(id);
    if (select) select.innerHTML = musicSettingsOptions();
  }
  musicSources.render();
  const filter = document.getElementById('setMusicFilter');
  if (filter) filter.value = musicFilter();
  const status = document.getElementById('setMusicStatus');
  if (status) status.textContent = musicAvailableIndices().length + ' 首 · ' + musicLibraryLabel();
  const item = musicItems[musicIdx];
  const favorite = document.getElementById('setMusicFavoriteBtn');
  if (favorite) {
    favorite.textContent = musicTrackFavorite(item) ? '♥ 已收藏' : '♡ 收藏';
    favorite.setAttribute('aria-pressed', String(musicTrackFavorite(item)));
  }
  const hide = document.getElementById('setMusicHideBtn');
  if (hide) {
    hide.textContent = musicTrackHidden(item) ? '↺ 恢复推荐' : '− 不再推荐';
    hide.setAttribute('aria-pressed', String(musicTrackHidden(item)));
  }
  const restore = document.getElementById('setMusicRestoreHidden');
  if (restore) restore.hidden = !musicLibraryPrefs().hidden?.length && !musicLibraryPrefs(true).hidden?.length;
  musicSyncProgress();
  updateMusicUI();
}

function stopMusicTrack(clearPlayingFlag = true) {
  musicRequest++;
  musicPending = false;
  if (musicAudio) {
    musicAudio.onended = musicAudio.onerror = null;
    musicAudio.pause();
    musicAudio.removeAttribute('src');
    musicAudio.load();
  }
  if (musicObjectUrl) URL.revokeObjectURL(musicObjectUrl);
  musicObjectUrl = '';
  musicAudioTrack = '';
  if (clearPlayingFlag) localStorage.removeItem(MUSIC_PLAYING_FLAG);
}

function musicRebuildLibrary() {
  const current = musicItems[musicIdx]?.file || localStorage.getItem(MUSIC_TRACK_KEY);
  musicItems = [...musicBuiltinItems, ...musicSources.items()];
  if (musicAudioTrack && !musicItems.some(item => item.file === musicAudioTrack && musicSources.includes(item))) stopMusicTrack();
  if (musicPreloadAudio) musicPreloadAudio.removeAttribute('src');
  musicPreloadAudio = null;
  musicPreloadIdx = -1;
  musicIdx = musicItems.findIndex(item => item.file === current && musicSources.includes(item));
  if (musicIdx < 0 && !current) {
    const previous = Number(localStorage.getItem('ai_en_music_idx'));
    if (musicBuiltinItems[previous] && musicSources.includes(musicBuiltinItems[previous])) musicIdx = previous;
  }
  refreshMusicSettingsControls();
}

function musicInit() {
  return musicInitialization ||= initializeMusic();
}

async function initializeMusic() {
  try {
    const builtin = apiFetch('/api/music/list', { cache: 'no-store', signal: AbortSignal.timeout(8000) }).then(async res => {
      if (!res.ok) throw new Error('music list HTTP ' + res.status);
      const data = await res.json();
      musicBuiltinItems = (data.files || []).map(f => ({ file: f.file, name: f.name, version: f.version || '' }));
    }).catch(error => dbg('MUSIC_LOAD_ERR', error.message));
    await Promise.all([musicSources.init(), builtin]);
    const resume = localStorage.getItem(MUSIC_PLAYING_FLAG) === '1';
    musicRebuildLibrary();
    applyMusicEnabledUI();
    refreshMusicSettingsControls();
    // 双击下一首 + 滚轮调音量 + 悬停展开迷你播放器（仅绑定一次）
    const btn = document.getElementById('musicToggle');
    if (btn && !btn.dataset.musicBound) {
      btn.dataset.musicBound = '1';
      btn.addEventListener('dblclick', function(e) {
        e.preventDefault();
        if (musicClickTimer) { clearTimeout(musicClickTimer); musicClickTimer = null; }
        musicNext();
      });
      btn.addEventListener('wheel', function(e) {
        e.preventDefault();
        const cur = parseFloat(localStorage.getItem('ai_en_music_vol') || '60');
        const next = Math.max(0, Math.min(100, cur + (e.deltaY < 0 ? 2 : -2)));
        setMusicVol(next);
        showMusicBubble('🔉 音量 ' + next + '%');
      }, { passive: false });
      btn.addEventListener('mouseenter', scheduleMusicPopShow);
      btn.addEventListener('mouseleave', scheduleMusicPopHide);
    }
    // 初始化跨标签页互斥通道（仅一次）
    initMusicChannel();
    // 系统媒体键支持
    setupMediaSession();
    // 构建悬停迷你播放器
    buildMusicPopover();
    // 刷新前正在播放 → 尝试续播（浏览器可能拦截自动播放，失败则提示点击）
    if (resume && musicEnabled() && musicAvailableIndices().includes(musicIdx)) void musicPlayIdx(musicIdx, true);
  } catch (e) {
    dbg('MUSIC_LOAD_ERR', e.message);
  }
}

function toggleMusic() {
  // 区分单击/双击：250ms 内第二次点击视为双击，交给 dblclick 处理
  if (musicClickTimer) { clearTimeout(musicClickTimer); musicClickTimer = null; return; }
  musicClickTimer = setTimeout(function() {
    musicClickTimer = null;
    doToggleMusic();
  }, 250);
}

function doToggleMusic() {
  if (!musicEnabled()) { showMusicBubble('请先在设置中启用背景音乐'); return; }
  if (musicPending) {
    stopMusicTrack();
    updateMusicUI();
    return;
  }
  if (!musicAudio || !musicAudio.src || (musicAudio.paused && !musicAvailableIndices().includes(musicIdx))) {
    if (!musicItems.length && musicInitialization) {
      void musicInitialization.then(() => musicPlayIdx(musicIdx));
    } else {
      void musicPlayIdx(musicIdx);
    }
    return;
  }
  if (musicAudio.paused) {
    const request = musicRequest;
    musicAudio.play().then(() => {
      if (request !== musicRequest || musicAudio.paused) return;
      localStorage.setItem(MUSIC_PLAYING_FLAG, '1');
      musicBroadcast({ type: 'play' });
      updateMusicUI();
    }).catch(error => {
      if (request === musicRequest && error.name !== 'AbortError') showMusicBubble('无法继续播放，请重新选择曲目');
    });
  } else {
    musicAudio.pause();
    localStorage.removeItem(MUSIC_PLAYING_FLAG);
    musicBroadcast({ type: 'pause' });                 // 本页暂停 → 通知其它页
    showMusicBubble('⏸ 已暂停');
  }
  updateMusicUI();
}

// 播完一首后的推进逻辑：单曲循环重播本首；随机播放抽下一首；列表循环顺序下一首
function advanceTrack() {
  if (!musicAvailableIndices().length) return;
  const mode = musicMode();
  if (mode === 'single') { musicPlayIdx(musicIdx); return; }
  if (musicPreloadIdx >= 0 && musicPreloadIdx !== musicIdx && musicAvailableIndices().includes(musicPreloadIdx)) {
    musicPlayIdx(musicPreloadIdx);
    return;
  }
  musicNext();
}

async function musicPlayIdx(i, isResume = false, skipped = new Set()) {
  if (!musicEnabled()) { showMusicBubble('请先在设置中启用背景音乐'); return; }
  const indices = musicAvailableIndices();
  if (!indices.length) { showMusicBubble('当前来源没有可播放曲目，可在设置中添加来源'); return; }
  if (!indices.includes(i)) i = indices[0];
  const item = musicItems[i];
  const preloaded = musicPreloadIdx === i ? musicPreloadAudio : null;
  stopMusicTrack();
  const request = musicRequest;
  musicPending = true;
  musicIdx = i;
  musicAudioTrack = item.file;
  localStorage.setItem(MUSIC_TRACK_KEY, item.file);
  if (!item.source) localStorage.setItem('ai_en_music_idx', String(i));
  if (preloaded) {
    musicAudio = preloaded;
    musicPreloadAudio = null;
    musicPreloadIdx = -1;
  }
  musicAudio ||= new Audio();
  const audio = musicAudio;
  const failed = error => {
    if (request !== musicRequest) return;
    stopMusicTrack();
    refreshMusicSettingsControls();
    if (isResume || error?.name === 'NotAllowedError') {
      showMusicBubble('点击播放继续听音乐');
      return;
    }
    skipped.add(item.file);
    const candidates = musicAvailableIndices().filter(index => !skipped.has(musicItems[index].file));
    const next = candidates.find(index => index > musicIdx) ?? candidates[0];
    const description = item.url ? '请检查链接是否直接指向可播放音频' : item.localFile ? '请检查文件格式或刷新文件夹' : '请检查站点音频';
    showMusicBubble('无法播放：' + item.name + '。' + description);
    if (next !== undefined && musicAutoNext() && musicMode() !== 'single') {
      const failedRequest = musicRequest;
      const nextFile = musicItems[next].file;
      setTimeout(() => {
        const nextIndex = musicItems.findIndex(entry => entry.file === nextFile);
        if (failedRequest === musicRequest && musicAvailableIndices().includes(nextIndex)) void musicPlayIdx(nextIndex, false, skipped);
      }, 450);
    }
  };
  audio.onerror = failed;
  audio.onended = () => {
    localStorage.removeItem(MUSIC_PLAYING_FLAG);
    if (musicMode() === 'single' || musicAutoNext()) advanceTrack();
    else updateMusicUI();
  };
  if (!audio.dataset.eventsBound) {
    audio.dataset.eventsBound = '1';
    audio.addEventListener('loadedmetadata', musicSyncProgress);
    audio.addEventListener('timeupdate', musicSyncProgress);
  }
  audio.loop = false;
  audio.volume = parseFloat(localStorage.getItem('ai_en_music_vol') || '60') / 100;
  refreshMusicSettingsControls();
  try {
    if (item.localFile) {
      const file = await item.localFile();
      if (request !== musicRequest) return;
      musicObjectUrl = URL.createObjectURL(file);
      audio.src = musicObjectUrl;
    } else if (!preloaded) {
      audio.src = musicAssetUrl(item);
    }
    await audio.play();
    if (request !== musicRequest) return;
    musicPending = false;
    localStorage.setItem(MUSIC_PLAYING_FLAG, '1');
    musicBroadcast({ type: 'play' });
    showMusicBubble('🎵 ' + item.name);
    updateMusicUI();
    musicPreloadNext();
  } catch (error) { failed(error); }
}

function musicNext() {
  if (!musicAvailableIndices().length) { showMusicBubble('当前清单暂无曲目'); return; }
  if (musicPreloadIdx >= 0 && musicPreloadIdx !== musicIdx && musicAvailableIndices().includes(musicPreloadIdx)) {
    musicPlayIdx(musicPreloadIdx);
    return;
  }
  musicPlayIdx(musicNextIndex());
}

function musicPrev() {
  const indices = musicAvailableIndices();
  if (!indices.length) return;
  // 已播放超过 3 秒 → 回到本曲开头；否则切上一首（常见播放器行为）
  if (indices.includes(musicIdx) && musicAudio && musicAudio.currentTime > 3) {
    musicAudio.currentTime = 0;
    return;
  }
  const position = indices.indexOf(musicIdx);
  musicPlayIdx(position < 0 ? indices[indices.length - 1] : indices[(position - 1 + indices.length) % indices.length]);
}

function settingsMusicSelect(v) {
  const i = parseInt(v, 10);
  if (Number.isInteger(i) && musicAvailableIndices().includes(i)) void musicPlayIdx(i);
}

function settingsMusicToggle() { doToggleMusic(); }

/* ============ 进度 / 拖动跳转 ============ */
function fmtMusicTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

function musicSyncProgress() {
  if (!musicAudio) return;
  const cur = musicAudio.currentTime || 0;
  const dur = (isFinite(musicAudio.duration) && musicAudio.duration > 0) ? musicAudio.duration : 0;
  const sk = document.getElementById('setMusicSeek');
  if (sk) {
    sk.max = String(dur || 100);
    if (document.activeElement !== sk) sk.value = String(cur);
  }
  const st = document.getElementById('setMusicTime');
  if (st) st.textContent = fmtMusicTime(cur);
  const sd = document.getElementById('setMusicDur');
  if (sd) sd.textContent = dur ? fmtMusicTime(dur) : '--:--';
  const pk = document.getElementById('musicPopSeek');
  if (pk) {
    pk.max = String(dur || 100);
    if (document.activeElement !== pk) pk.value = String(cur);
  }
  const pt = document.getElementById('musicPopTime');
  if (pt) pt.textContent = fmtMusicTime(cur) + ' / ' + (dur ? fmtMusicTime(dur) : '--:--');
}

function musicSeekTo(v) {
  if (!musicAudio || !musicAudio.duration) return;
  const t = parseFloat(v);
  if (!isFinite(t)) return;
  musicAudio.currentTime = Math.max(0, Math.min(musicAudio.duration, t));
  musicSyncProgress();
}

/* ============ 系统媒体键（Media Session API） ============ */
function setupMediaSession() {
  try {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', function() {
      if (musicAudio && musicAudio.paused) doToggleMusic();
    });
    navigator.mediaSession.setActionHandler('pause', function() {
      if (musicAudio && !musicAudio.paused) doToggleMusic();
    });
    navigator.mediaSession.setActionHandler('previoustrack', function() { musicPrev(); });
    navigator.mediaSession.setActionHandler('nexttrack', function() { musicNext(); });
  } catch (e) { /* 部分浏览器不支持，静默忽略 */ }
}

function updateMediaSessionMeta() {
  try {
    if (!('mediaSession' in navigator)) return;
    if (musicIdx >= 0 && musicItems[musicIdx] && 'MediaMetadata' in window) {
      const name = musicItems[musicIdx].name || musicItems[musicIdx].file;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: name, artist: '背景音乐', album: 'AI 英语对话教练'
      });
    }
    navigator.mediaSession.playbackState = (musicAudio && !musicAudio.paused) ? 'playing' : 'paused';
  } catch (e) { /* ignore */ }
}

function updateMusicUI() {
  const btn = document.getElementById('musicToggle');
  const playing = musicPending || !!(musicAudio && !musicAudio.paused);
  if (btn) btn.classList.toggle('playing', playing);
  // 播放/暂停按钮文案（设置面板 + 迷你播放器）
  const playLabels = [
    { el: document.getElementById('setMusicPlayBtn'), play: '⏸ 暂停', pause: '▶ 播放' },
    { el: document.getElementById('musicPopPlay'), play: '⏸', pause: '▶' }
  ];
  playLabels.forEach(function(x) {
    if (x.el) x.el.textContent = playing ? x.play : x.pause;
  });
  // 播放模式按钮
  const modeTxt = musicModeLabel();
  const mb1 = document.getElementById('setMusicModeBtn');
  if (mb1) mb1.textContent = modeTxt;
  const mb2 = document.getElementById('musicPopMode');
  if (mb2) mb2.textContent = modeTxt;
  // 当前曲目名 / 序号
  const name = (musicIdx >= 0 && musicItems[musicIdx]) ? (musicItems[musicIdx].name || musicItems[musicIdx].file) : '';
  const nameEl = document.getElementById('musicPopName');
  if (nameEl) nameEl.textContent = name || '未播放';
  const idxEl = document.getElementById('musicPopIdx');
  if (idxEl) {
    const indices = musicAvailableIndices();
    const position = indices.indexOf(musicIdx);
    idxEl.textContent = indices.length ? (position < 0 ? '–' : position + 1) + ' / ' + indices.length : '';
  }
  const kindEl = document.getElementById('musicPopKind');
  if (kindEl) kindEl.textContent = musicItems[musicIdx] ? musicTrackKind(musicItems[musicIdx]) : '';
  const favoriteEl = document.getElementById('musicPopFavorite');
  if (favoriteEl) {
    favoriteEl.textContent = musicTrackFavorite(musicItems[musicIdx]) ? '♥' : '♡';
    favoriteEl.setAttribute('aria-pressed', String(musicTrackFavorite(musicItems[musicIdx])));
    favoriteEl.title = musicTrackFavorite(musicItems[musicIdx]) ? '取消收藏' : '收藏这首歌';
  }
  const filterEl = document.getElementById('musicPopFilter');
  if (filterEl) filterEl.value = musicFilter();
  musicSyncProgress();
  updateMediaSessionMeta();
}

function setMusicVol(v) {
  v = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  localStorage.setItem('ai_en_music_vol', String(v));
  if (musicAudio) musicAudio.volume = v / 100;
  const sv = document.getElementById('setMusicVol');
  if (sv && document.activeElement !== sv) sv.value = String(v);
  const sn = document.getElementById('setMusicVolNum');
  if (sn && document.activeElement !== sn) sn.value = String(v);
  const pv = document.getElementById('musicPopVol');
  if (pv && document.activeElement !== pv) pv.value = String(v);
}

/* ============ 顶部按钮气泡（瞬态提示） ============ */
function showMusicBubble(text) {
  // 迷你播放器展开时，提示改显示在弹层内，避免重叠
  if (musicPopEl && musicPopEl.classList.contains('show')) {
    const s = document.getElementById('musicPopStatus');
    if (s) {
      s.textContent = text;
      clearTimeout(musicBubbleTimer);
      musicBubbleTimer = setTimeout(function() { s.textContent = ''; }, 2500);
    }
    return;
  }
  const b = document.getElementById('musicBubble');
  if (!b) return;
  b.textContent = text;
  b.classList.add('show');
  clearTimeout(musicBubbleTimer);
  musicBubbleTimer = setTimeout(function() { b.classList.remove('show'); }, 2500);
}

/* ============ 悬停迷你播放器弹层 ============ */
function buildMusicPopover() {
  if (musicPopEl || !document.body) return;
  const pop = document.createElement('div');
  pop.id = 'musicPop';
  pop.className = 'music-pop';
  pop.inert = true;
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', '背景音乐播放器');
  pop.innerHTML =
    '<div class="music-pop-title">' +
      '<span id="musicPopName">未播放</span>' +
      '<span id="musicPopIdx" class="music-pop-idx"></span>' +
    '</div>' +
    '<div class="music-pop-meta"><span id="musicPopKind">背景音乐</span><button type="button" id="musicPopFavorite" data-action="music-favorite" aria-label="收藏这首歌" aria-pressed="false">♡</button></div>' +
    musicSources.picker('musicPopSource') +
    '<label class="music-source-picker"><span>曲目</span><select id="musicPopTrack" data-action="settings-music-select"></select></label>' +
    '<label class="music-pop-filter">学习清单<select id="musicPopFilter" data-action="music-set-filter"><option value="focus">无歌词专注</option><option value="all">全部曲目</option><option value="favorites">我的收藏</option></select></label>' +
    '<div class="music-pop-seek">' +
      '<input type="range" id="musicPopSeek" min="0" max="100" step="0.1" value="0" data-action="music-seek" aria-label="播放进度">' +
      '<span id="musicPopTime">0:00 / --:--</span>' +
    '</div>' +
    '<div class="music-pop-ctrls">' +
      '<button type="button" id="musicPopMode" data-action="music-cycle-mode" title="切换播放模式">🔁 列表循环</button>' +
      '<button type="button" data-action="music-prev" title="上一首（播放超过 3 秒则回到开头）">⏮</button>' +
      '<button type="button" id="musicPopPlay" data-action="settings-music-toggle" title="播放 / 暂停">▶</button>' +
      '<button type="button" data-action="music-next" title="下一首">⏭</button>' +
    '</div>' +
    '<div class="music-pop-vol">' +
      '<span>🔉</span>' +
      '<input type="range" id="musicPopVol" min="0" max="100" step="1" data-action="set-music-vol" aria-label="音量">' +
    '</div>' +
    '<button type="button" class="a-btn small" data-action="settings-music-sources">管理音乐来源</button>' +
    '<div id="musicPopStatus" class="music-pop-status"></div>';
  document.body.appendChild(pop);
  musicPopEl = pop;
  pop.addEventListener('mouseenter', cancelMusicPopHide);
  pop.addEventListener('mouseleave', scheduleMusicPopHide);
  const pv = pop.querySelector('#musicPopVol');
  if (pv) pv.value = String(parseFloat(localStorage.getItem('ai_en_music_vol') || '60'));
  refreshMusicSettingsControls();
}

function scheduleMusicPopShow() {
  if (!musicEnabled()) return;
  clearTimeout(musicPopHideTimer);
  clearTimeout(musicPopShowTimer);
  musicPopShowTimer = setTimeout(showMusicPopover, 350);
}

function scheduleMusicPopHide() {
  clearTimeout(musicPopShowTimer);
  clearTimeout(musicPopHideTimer);
  musicPopHideTimer = setTimeout(hideMusicPopover, 200);
}

function cancelMusicPopHide() {
  clearTimeout(musicPopHideTimer);
}

function showMusicPopover() {
  if (!musicPopEl) buildMusicPopover();
  if (!musicPopEl) return;
  const btn = document.getElementById('musicToggle');
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
  musicPopEl.style.width = w + 'px';
  const popHeight = musicPopEl.offsetHeight;
  const below = r.bottom + popHeight + 16 <= window.innerHeight;
  const top = below ? r.bottom + 8 : Math.max(12, r.top - popHeight - 8);
  musicPopEl.style.left = left + 'px';
  musicPopEl.style.top = top + 'px';
  musicPopEl.inert = false;
  musicPopEl.classList.add('show');
  updateMusicUI();
}

function hideMusicPopover() {
  if (!musicPopEl) return;
  musicPopEl.inert = true;
  musicPopEl.classList.remove('show');
}

