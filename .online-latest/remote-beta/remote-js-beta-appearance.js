/* Beta appearance preferences and shared record sidebar. */
(() => {
  'use strict';

  const preferencesKey = 'ai_en_beta_appearance';
  const uploadKey = 'ai_en_beta_wallpaper';
  const assets = new URL('../img/wallpapers/', document.currentScript.src);
  const wallpapers = {
    forest: { label: '雾林', source: '1473448912268-2022ce9509d8', accent: '#486c55' },
    mountains: { label: '远山', source: '1464822759023-fed622ff2c3b', accent: '#516782' },
    coast: { label: '浅海', source: '1507525428034-b723cf961d3e', accent: '#367176' }
  };
  const defaults = {
    layout: 'classic', theme: 'paper', color: '#315ac2', end: '#7353a8',
    angle: 125, wallpaper: 'forest', shade: 82
  };
  const root = document.documentElement;
  const compactToolbar = matchMedia('(768px <= width < 1400px)');
  const tabletSidebar = matchMedia('(768px <= width < 1120px)');
  const byId = id => document.getElementById(id);
  const wallpaperUrl = id => new URL(id + '.webp', assets).href;

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function color(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }

  function readableAccent(hex) {
    const rgb = hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
    const dark = [22, 28, 42];
    for (let strength = 0.9; strength > 0; strength -= 0.05) {
      const channels = rgb.map((channel, i) => Math.round(dark[i] + (channel - dark[i]) * strength));
      const linear = channels.map(channel => {
        const srgb = channel / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      if (1.05 / (luminance + 0.05) >= 5.2) return 'rgb(' + channels.join(' ') + ')';
    }
    return '#161c2a';
  }

  function number(value, fallback, min, max) {
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
  }

  function load() {
    let saved;
    try { saved = JSON.parse(read(preferencesKey)); } catch { /* Use defaults. */ }
    saved ||= {};
    return {
      layout: saved.layout === 'book' ? 'book' : defaults.layout,
      theme: ['paper', 'solid', 'gradient', 'wallpaper'].includes(saved.theme) ? saved.theme : defaults.theme,
      color: color(saved.color, defaults.color),
      end: color(saved.end, defaults.end),
      angle: number(saved.angle, defaults.angle, 0, 360),
      wallpaper: Object.hasOwn(wallpapers, saved.wallpaper) || saved.wallpaper === 'upload'
        ? saved.wallpaper : defaults.wallpaper,
      shade: number(saved.shade, defaults.shade, 58, 96)
    };
  }

  let preferences = load();
  let records, recordPanels;
  let recordMode;
  let placeDifficulty;
  let placeBookNavigation;
  const gameHistoryContent = new Map();

  function uploadUrl() {
    const value = read(uploadKey);
    return value && /^data:image\/webp;base64,[a-z0-9+/=]+$/i.test(value) ? value : '';
  }

  function apply() {
    const { layout, theme, color: accent, end, angle, wallpaper, shade } = preferences;
    const wallpaperSource = wallpaper === 'upload' ? uploadUrl() : wallpaperUrl(wallpaper);
    const themeAccent = theme === 'wallpaper' ? wallpapers[wallpaper]?.accent || accent : accent;
    root.dataset.betaLayout = layout;
    root.dataset.betaTheme = theme;
    root.style.setProperty('--beta-accent', themeAccent);
    root.style.setProperty('--beta-ink-accent', readableAccent(themeAccent));
    root.style.setProperty('--beta-end', end);
    root.style.setProperty('--beta-angle', angle + 'deg');
    root.style.setProperty('--beta-shade', shade + '%');
    root.style.setProperty('--beta-wallpaper', theme === 'wallpaper' && wallpaperSource ? 'url("' + wallpaperSource + '")' : 'none');
    placeDifficulty();
    placeBookNavigation();
    updateBookIcons(layout === 'book');
  }

  function save(key, value, status) {
    const next = { ...preferences, [key]: value };
    try { localStorage.setItem(preferencesKey, JSON.stringify(next)); }
    catch { status.textContent = '浏览器存储不可用。此设置将在本次使用中生效。'; }
    preferences = next;
    apply();
  }

  function placeRecords() {
    const activeMode = byId('modeNav').querySelector('.mode-btn.active')?.dataset.mode;
    const mode = activeMode || 'chat';
    const sidebar = byId('sidebar');
    const panels = [
      [sidebar.querySelector('.sidebar-header'), 'chat'], [byId('sidebarList'), 'chat'],
      [byId('rdHistoryList'), 'reading'], [byId('betaWritingVersions'), 'writing'],
      [document.querySelector('[data-action="toggle-tr-history"]'), 'translation'],
      [byId('trHistoryList'), 'translation'], [byId('gsHistory')?.closest('.summary-history-card'), 'game'],
      [byId('dictHistory'), 'dictionary']
    ];
    for (const [element, key] of panels) {
      if (element && element.parentNode !== recordPanels[key]) recordPanels[key].append(element);
    }
    const game = document.querySelector('.game-tab.active')?.dataset.game;
    records.dataset.game = game || '';
    for (const [name, panel] of Object.entries(recordPanels)) {
      panel.hidden = name !== mode && name !== 'dictionary';
    }
    if (recordMode !== mode) {
      recordMode = mode;
      records.scrollTop = 0;
      if (mode === 'reading') {
        const activeHistoryTab = document.querySelector('#rdSourceTabs [data-src="history"].active');
        if (activeHistoryTab) document.querySelector('#rdSourceTabs [data-src="presets"]')?.click();
      }
      if (mode === 'translation' && typeof trHistoryExpanded !== 'undefined' && !trHistoryExpanded) {
        toggleTranslateHistory();
      }
      if (mode === 'writing' && byId('betaWritingVersions')) byId('betaWritingVersions').open = true;
      if (typeof renderDictHistory === 'function') renderDictHistory();
    }
    if (mode === 'game') refreshGameRecords(game);
  }

  function refreshGameRecords(game) {
    const type = { cloze: 'eleven-ten', 'cloze-practice': 'cloze', 'grammar-practice': 'grammar' }[game] || game;
    const sources = [
      [...document.querySelectorAll('#gameArea [data-qg-history]')].find(item => item.dataset.qgHistory === type),
      game === 'speaking' ? document.querySelector('#gameArea [data-beta-speaking-versions]') : null
    ];
    // These records are regenerated inside each exercise. Keep the exercise's
    // own nodes in place so its renderers can still find and update them.
    recordPanels.game.querySelectorAll('[data-record-list]').forEach((outlet, index) => {
      const html = sources[index]?.innerHTML || '';
      const previous = gameHistoryContent.get(outlet);
      if (previous?.game === game && previous.html === html) return;
      if (previous?.game !== game) outlet.open = true;
      gameHistoryContent.set(outlet, { game, html });
      outlet.innerHTML = html;
      outlet.hidden = !html;
    });
  }

  function initRecords(sidebar) {
    const toggles = ['sidebarToggle', 'mobileSidebarToggle'].map(byId);
    const updateExpanded = () => {
      for (const toggle of toggles) toggle.setAttribute('aria-expanded', String(sidebar.classList.contains('open')));
    };
    for (const toggle of toggles) {
      toggle.title = '练习记录与历史';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-controls', sidebar.id);
    }
    updateExpanded();
    new MutationObserver(updateExpanded).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    const conversationList = byId('sidebarList');
    conversationList.insertAdjacentHTML('afterend', '<div class="beta-records" aria-label="学习记录">' +
      '<section data-record-panel="chat"></section>' +
      '<section data-record-panel="reading"><h2>最近阅读</h2></section>' +
      '<section data-record-panel="writing"></section><section data-record-panel="translation"></section>' +
      '<section data-record-panel="game"><details class="summary-history-card" data-record-list hidden></details>' +
      '<details class="beta-revision-list" data-record-list hidden></details></section>' +
      '<details class="beta-dictionary-records" data-record-panel="dictionary"><summary>查词历史</summary></details></div>');
    records = sidebar.querySelector('.beta-records');
    root.classList.add('beta-records-ready');
    recordPanels = Object.fromEntries([...records.querySelectorAll('[data-record-panel]')]
      .map(panel => [panel.dataset.recordPanel, panel]));
    recordPanels.dictionary.addEventListener('toggle', () => {
      if (recordPanels.dictionary.open && typeof renderDictHistory === 'function') renderDictHistory();
    });
    records.addEventListener('click', event => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if ((tabletSidebar.matches || (!isMobile() && preferences.layout === 'book')) && [
        'resume-conv', 'start-reading-history', 'expand-tr-record', 'beta-writing-version',
        'game-practice-open', 'summary-history-open', 'beta-speaking-version', 'restore-dict-history'
      ].includes(action)) {
        requestAnimationFrame(() => { if (sidebar.classList.contains('open')) toggleSidebar(); });
      }
      if (action === 'restore-dict-history') {
        requestAnimationFrame(() => {
          if (!document.querySelector('.right-tab[data-tab="dict"].active')) switchRightTab('dict');
          if (byId('sidePanel').classList.contains('panel-collapsed') || isMobile()) setFeedbackPanelMode('expanded');
        });
      } else if (isMobile() && ['expand-tr-record', 'beta-writing-version'].includes(action)) {
        requestAnimationFrame(() => {
          if (!byId('sidePanel').classList.contains('open')) setFeedbackPanelMode('expanded');
        });
      } else if (isMobile() && ['start-reading-history', 'resume-conv'].includes(action)) {
        closeDrawers();
      }
    });

    const update = new MutationObserver(placeRecords);
    update.observe(byId('modeNav'), { attributes: true, attributeFilter: ['class'], subtree: true });
    const gameTabs = document.querySelector('.game-tabs');
    if (gameTabs) {
      let tab = gameTabs.querySelector('.game-tab.active');
      new MutationObserver(() => {
        const active = gameTabs.querySelector('.game-tab.active');
        if (tab === active) return;
        tab = active;
        if (preferences.layout === 'book') byId('gameArea').scrollTop = 0;
        placeRecords();
      }).observe(gameTabs, { attributes: true, attributeFilter: ['class'], subtree: true });
    }
    for (const id of ['writingArea', 'gameArea']) {
      const area = byId(id);
      if (area) update.observe(area, { childList: true, subtree: true });
    }
  }

  function section(modal) {
    const body = modal.querySelector('.modal-body');
    if (!body || body.querySelector('.beta-appearance')) return;
    const element = document.createElement('details');
    element.className = 'settings-section beta-appearance';
    element.open = true;
    const options = Object.entries(wallpapers).map(([id, data]) =>
      '<option value="' + id + '">' + data.label + '</option>').join('');
    const sources = Object.values(wallpapers).map(data =>
      '<a target="_blank" rel="noopener noreferrer" href="https://images.unsplash.com/photo-' +
      data.source + '">' + data.label + '</a>').join(' · ');
    element.innerHTML = '<summary>界面与主题</summary><div class="section-body">' +
      '<div class="beta-settings-grid">' +
      '<label>界面<select name="layout"><option value="classic">经典界面</option><option value="book">魔法书</option></select></label>' +
      '<label>主题<select name="theme"><option value="paper">默认配色</option><option value="solid">自定义主题色</option>' +
      '<option value="gradient">自定义渐变</option><option value="wallpaper">壁纸主题</option></select></label>' +
      '<label data-beta-field="color">主题色<input name="color" type="color"></label>' +
      '<label data-beta-field="gradient">渐变终点颜色<input name="end" type="color"></label>' +
      '<label data-beta-field="gradient">渐变角度<input name="angle" type="range" min="0" max="360"></label>' +
      '<label data-beta-field="wallpaper">壁纸<select name="wallpaper">' + options +
      '<option value="upload">我的壁纸</option></select></label>' +
      '<label data-beta-field="wallpaper">阅读底色浓度<input name="shade" type="range" min="58" max="96"></label>' +
      '<label data-beta-field="wallpaper" class="beta-wallpaper-upload">上传壁纸<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '</div><div data-beta-field="wallpaper"><div class="beta-wallpaper-preview" aria-label="壁纸预览"></div>' +
      '<p class="beta-source">壁纸来源 · ' + sources + ' · <a target="_blank" rel="noopener noreferrer" href="https://unsplash.com/license">Unsplash 许可</a></p></div>' +
      '<p class="beta-settings-note">主题即时生效，保存在当前浏览器。</p><p role="status" class="beta-appearance-status"></p></div>';
    const status = element.querySelector('[role="status"]');
    const control = name => element.querySelector('[name="' + name + '"]');
    let uploadSequence = 0;

    function sync() {
      Object.entries(preferences).forEach(([key, value]) => { control(key).value = value; });
      const activeTheme = preferences.theme;
      const visibility = {
        color: ['solid', 'gradient'].includes(activeTheme),
        gradient: activeTheme === 'gradient',
        wallpaper: activeTheme === 'wallpaper'
      };
      element.querySelectorAll('[data-beta-field]').forEach(field => { field.hidden = !visibility[field.dataset.betaField]; });
      const uploaded = uploadUrl();
      control('wallpaper').querySelector('[value="upload"]').disabled = !uploaded;
      const source = preferences.wallpaper === 'upload' ? uploaded : wallpaperUrl(preferences.wallpaper);
      element.querySelector('.beta-wallpaper-preview').style.backgroundImage = visibility.wallpaper && source ? 'url("' + source + '")' : '';
    }

    element.addEventListener('input', event => {
      const { name, value } = event.target;
      if (!Object.hasOwn(defaults, name)) return;
      status.textContent = '';
      save(name, name === 'angle' || name === 'shade' ? Number(value) : value, status);
      sync();
    });

    control('file').addEventListener('change', async event => {
      const input = event.target;
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const sequence = ++uploadSequence;
      status.textContent = '正在处理壁纸…';
      try {
        const data = await prepareWallpaper(file);
        if (sequence !== uploadSequence || !element.isConnected) return;
        localStorage.setItem(uploadKey, data);
        status.textContent = '壁纸已保存。';
        save('wallpaper', 'upload', status);
        sync();
      } catch (error) {
        if (sequence === uploadSequence) status.textContent = error.name === 'QuotaExceededError'
          ? '浏览器存储空间不足，无法保存壁纸。' : (error.message || '无法读取这张壁纸。');
      }
    });
    sync();
    body.prepend(element);
  }

  async function prepareWallpaper(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
      throw new Error('请选择不超过 20 MB 的 JPEG、PNG 或 WebP 图片。');
    }
    let image;
    try { image = await createImageBitmap(file); }
    catch { throw new Error('无法读取这张图片。'); }
    try {
      const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#f8f7f2';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/webp', 0.76);
      if (!data.startsWith('data:image/webp;base64,') || data.length > 2_000_000) {
        throw new Error('图片压缩后仍太大，请选一张较小的图片。');
      }
      return data;
    } finally {
      image.close();
    }
  }

  function bindBookPages(home) {
    const firstPage = document.createElement('div');
    const secondPage = document.createElement('div');
    const footer = document.createElement('div');
    firstPage.className = 'beta-book-frontispiece';
    secondPage.className = 'beta-book-contents';
    footer.className = 'beta-book-footer';
    const grid = home.querySelector('.home-grid');
    if (!grid) return;
    const heading = document.createElement('h2');
    heading.className = 'beta-book-index-title';
    heading.textContent = '目录';
    addBookBinding(home);
    home.prepend(firstPage);
    firstPage.after(secondPage);
    firstPage.append(...home.querySelectorAll(':scope > :is(.home-logo, .home-title, .home-sub, .home-tagline, .beta-today)'));
    const title = firstPage.querySelector('.home-title');
    if (title) {
      const classicTitle = document.createElement('span');
      classicTitle.className = 'beta-classic-book-title';
      classicTitle.append(...title.childNodes);
      title.append(classicTitle);
      title.insertAdjacentHTML('beforeend', '<span class="beta-grimoire-title">The English Grimoire</span>');
    }
    secondPage.append(heading, grid);
    footer.append(...home.querySelectorAll(':scope > .home-logout'));
    secondPage.append(footer);
  }

  const bookIcons = {
    quill: 'M4 20c4-8 7-12 14-16-1 7-4 11-10 11m-4 5h8M8 15l6-5',
    book: 'M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v13M6 9l3 1m6 0 3-1',
    ledger: 'M5 3h14v18H5zM8 3v18m3-13h5m-5 4h5m-5 4h3',
    letter: 'M3 6h18v12H3zm0 0 9 7 9-7',
    seal: 'M12 3l2 3 4 1v4l2 3-3 2-1 4-4-1-4 1-1-4-3-2 2-3V7l4-1zM9 12l2 2 4-5',
    compass: 'M12 2v3m0 14v3M2 12h3m14 0h3m-7-7-2 8-8 2 2-8zM12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z',
    scroll: 'M7 5h12a2 2 0 0 1 0 4h-1v9H6a2 2 0 1 1 0-4h1V5Zm0 9h8m-5-5h5',
    keys: 'M3 7h18v10H3zM7 10h1m3 0h1m3 0h1m-9 4h10',
    sound: 'M3 10h4l5-5v14l-5-5H3zm12-1c2 2 2 4 0 6m3-9c4 4 4 8 0 12',
    voice: 'M9 8a3 3 0 1 1 6 0v3a3 3 0 1 1-6 0zm-3 3a6 6 0 0 0 12 0m-6 6v4m-3 0h6',
    flask: 'M10 3h4m-3 0v6L5 17a2 2 0 0 0 2 4h10a2 2 0 0 0 2-4l-6-8V3m-5 11h8',
    cross: 'M6 6l12 12M18 6 6 18',
    check: 'm5 12 4 4 10-10',
    star: 'M12 2v7m0 6v7M2 12h7m6 0h7M12 7l2 3 3 2-3 2-2 3-2-3-3-2 3-2Z',
    key: 'M14 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-3-1-8 8v3h3v-3h3v-3',
    turn: 'M5 9a8 8 0 1 1 0 7M5 4v5h5',
    eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    play: 'm8 5 11 7-11 7z',
    pause: 'M9 5v14m6-14v14',
    stop: 'M6 6h12v12H6Z',
    note: 'M9 18V6l10-2v12m-10 2c0 2-4 3-5 1s3-4 5-3m10 0c0 2-4 3-5 1s3-4 5-3',
    moon: 'M16 3a9 9 0 1 0 5 12A9 9 0 0 1 16 3Zm3 2v4m-2-2h4',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 2'
  };
  const emojiIcons = new Map(Object.entries({
    '✍': 'quill', '🖊': 'quill', '✏': 'quill', '📝': 'scroll', '📄': 'scroll',
    '📖': 'book', '📚': 'book', '📔': 'book', '📋': 'ledger', '📊': 'ledger', '📈': 'ledger',
    '💬': 'letter', '📨': 'letter', '🌐': 'compass', '🗺': 'compass', '🧭': 'compass', '🎯': 'seal',
    '🧩': 'flask', '🎮': 'flask', '🟩': 'flask', '🎭': 'eye', '👁': 'eye',
    '🎧': 'sound', '🔊': 'sound', '🔈': 'sound', '🎙': 'voice', '🎤': 'voice', '🎵': 'note', '🎶': 'note',
    '⚙': 'key', '🔧': 'key', '🔑': 'key', '🔌': 'key', '🔤': 'keys', '⌨': 'keys',
    '⏰': 'clock', '⏱': 'clock', '⚡': 'star', '✨': 'star', '💡': 'star',
    '✅': 'check', '✔': 'check', '❌': 'cross', '🗑': 'cross', '🔄': 'turn', '🔁': 'turn', '🔀': 'turn',
    '▶': 'play', '⏸': 'pause', '⏹': 'stop', '🇺🇸': 'moon'
  }));
  const modeIcons = { chat: 'letter', reading: 'book', practice: 'ledger', writing: 'quill', translation: 'compass', game: 'seal' };
  const chrome = 'button, h1, h2, h3, summary, .bn-ico, .logo-icon, .home-logo, .login-logo, .mmm-user, .pm-stat-label, .msg .avatar, .qg-result';
  const iconPattern = /\p{Regional_Indicator}{2}|[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?(?:\u200D[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\uFE0F)?(?:\p{Emoji_Modifier})?)*/gu;
  const bankControlLabels = new Map();
  let iconsObserver;

  function bookIcon(name) {
    return '<svg class="beta-ink-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' +
      bookIcons[name] + '"/></svg>';
  }

  function inkText(node) {
    const parent = node.parentElement;
    if (!parent?.closest(chrome) || parent.closest('.beta-book-glyph, [contenteditable]')) return;
    if (!parent.closest('button') && parent.closest('.msg .bubble, .reading-content, .qg-passage, .summary-passage')) return;
    const replacements = [...node.data.matchAll(iconPattern)].filter(match =>
      match[0].codePointAt(0) >= 0x2300 || match[0].endsWith('\uFE0F'));
    if (!replacements.length) return;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of replacements) {
      const [emoji] = match;
      const glyph = document.createElement('span');
      glyph.className = 'beta-book-glyph';
      const original = document.createElement('span');
      original.className = 'beta-original-glyph';
      original.textContent = emoji;
      glyph.append(original);
      glyph.insertAdjacentHTML('beforeend', bookIcon(emojiIcons.get(emoji.replace(/[\uFE0E\uFE0F]/g, '')) || 'star'));
      fragment.append(node.data.slice(offset, match.index), glyph);
      offset = match.index + emoji.length;
    }
    fragment.append(node.data.slice(offset));
    node.replaceWith(fragment);
  }

  function updateBookIcons(enabled) {
    if (!enabled) {
      if (!iconsObserver) return;
      iconsObserver.disconnect();
      iconsObserver = undefined;
      for (const glyph of document.querySelectorAll('.beta-book-glyph')) glyph.replaceWith(glyph.textContent);
      for (const [control, label] of bankControlLabels) {
        if (control.matches('option')) control.textContent = label;
        else control.placeholder = label;
      }
      bankControlLabels.clear();
      return;
    }
    if (iconsObserver) return;
    for (const control of document.querySelectorAll('#bankModeSel option, #bankSearch[placeholder]')) {
      const option = control.matches('option');
      const label = option ? control.textContent : control.placeholder;
      const cleaned = label.replace(iconPattern, '').trimStart();
      if (!cleaned || cleaned === label) continue;
      bankControlLabels.set(control, label);
      if (option) control.textContent = cleaned;
      else control.placeholder = cleaned;
    }
    function inkTree(element) {
      if (element.nodeType === Node.TEXT_NODE) return inkText(element);
      if (element.nodeType !== Node.ELEMENT_NODE || element.closest('.beta-book-glyph, svg, script, style, textarea, select')) return;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(inkText);
    }
    for (const element of document.querySelectorAll(chrome)) {
      if (!element.parentElement?.closest(chrome)) inkTree(element);
    }
    iconsObserver = new MutationObserver(changes => {
      for (const change of changes) {
        if (change.type === 'characterData') inkText(change.target);
        else change.addedNodes.forEach(inkTree);
      }
    });
    iconsObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  function addBookBinding(spread) {
    spread.insertAdjacentHTML('afterbegin',
      '<div class="beta-book-jacket" aria-hidden="true"><span></span><span></span><i></i></div>');
  }

  function initBookNavigation(layout) {
    const modes = byId('modeNav');
    const originalPosition = document.createComment('mode navigation');
    modes.before(originalPosition);
    modes.setAttribute('role', 'navigation');
    modes.setAttribute('aria-label', '学习章节');
    layout.querySelector('.main-area').insertAdjacentHTML('afterbegin',
      '<div class="beta-book-chapter-bar"><h2 class="beta-book-chapter"></h2>' +
      '<details class="beta-exercise-index" hidden><summary>题型目录</summary></details></div>');
    layout.querySelector('.right-tabs').insertAdjacentHTML('beforebegin',
      '<h2 class="beta-book-marginalia">批注与工具</h2>');
    const chapter = layout.querySelector('.beta-book-chapter');
    const exerciseIndex = layout.querySelector('.beta-exercise-index');
    const indexSummary = exerciseIndex.querySelector('summary');
    const gameArea = byId('gameArea');
    const gameTabs = gameArea.querySelector('.game-tabs');
    const gameTabsAnchor = document.createComment('exercise navigation');
    gameTabs.before(gameTabsAnchor);
    const bankPickers = '[data-beta-bank], #grSettings';
    const foldedPickers = new WeakSet();
    const foldPicker = picker => {
      if (!picker.open) return;
      foldedPickers.add(picker);
      picker.open = false;
    };
    const foldBankPickers = (node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.matches(bankPickers)) foldPicker(node);
      node.querySelectorAll(bankPickers).forEach(foldPicker);
    };
    new MutationObserver(changes => {
      if (preferences.layout !== 'book') return;
      for (const change of changes) change.addedNodes.forEach(foldBankPickers);
    }).observe(gameArea, { childList: true, subtree: true });
    exerciseIndex.addEventListener('click', event => {
      if (!event.target.closest('.game-tab')) return;
      exerciseIndex.open = false;
      indexSummary.focus({ preventScroll: true });
    });
    exerciseIndex.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !exerciseIndex.open) return;
      event.preventDefault();
      event.stopPropagation();
      exerciseIndex.open = false;
      indexSummary.focus({ preventScroll: true });
    });
    const turn = document.createElement('div');
    turn.className = 'beta-book-turn';
    turn.setAttribute('aria-hidden', 'true');
    layout.append(turn);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const modeButtons = [...modes.querySelectorAll('.mode-btn')];
    const pageLinks = document.createElement('nav');
    pageLinks.className = 'beta-book-page-links';
    pageLinks.setAttribute('aria-label', '相邻章节');
    pageLinks.innerHTML = '<button type="button" aria-label="上一章" title="点击或向右拖动翻到上一章">‹</button>' +
      '<button type="button" aria-label="下一章" title="点击或向左拖动翻到下一章">›</button>';
    const [back, forward] = pageLinks.querySelectorAll('button');
    layout.append(pageLinks);
    let previous = -1;
    let drag;
    let draggedChapter = -1;

    function startTurn(direction) {
      const leaf = document.createElement('div');
      leaf.className = 'beta-turn-leaf';
      turn.dataset.direction = direction;
      turn.replaceChildren(leaf);
      return leaf;
    }

    function bindPageCorner(button, step) {
      let suppressClick = false;
      button.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) modeButtons[previous + step]?.click();
        suppressClick = false;
      });
      button.addEventListener('pointerdown', event => {
        suppressClick = false;
        if (!event.isPrimary || event.button !== 0 || reducedMotion.matches || drag) return;
        drag = { button, pointerId: event.pointerId, start: event.clientX, target: previous + step };
        button.setPointerCapture(event.pointerId);
      });
      button.addEventListener('pointermove', event => {
        if (drag?.button !== button || drag.pointerId !== event.pointerId) return;
        const distance = (drag.start - event.clientX) * step;
        if (!drag.animations) {
          if (Math.abs(distance) < 8) return;
          suppressClick = true;
          drag.leaf = startTurn(step > 0 ? 'forward' : 'back');
          drag.animations = turn.getAnimations({ subtree: true });
          for (const animation of drag.animations) animation.pause();
          drag.width = drag.leaf.offsetWidth;
          button.classList.add('is-dragging');
        }
        drag.progress = Math.max(0, Math.min(distance / Math.max(1, drag.width * 2), .97));
        for (const animation of drag.animations) {
          animation.currentTime = animation.effect.getComputedTiming().duration * drag.progress;
        }
      });
      function endDrag(event) {
        if (drag?.button !== button || drag.pointerId !== event.pointerId) return;
        const { animations, leaf, progress, target, width } = drag;
        drag = undefined;
        button.classList.remove('is-dragging');
        if (!leaf?.isConnected) return;
        const commit = event.type === 'pointerup' && progress * width * 2 >= Math.min(132, width * .44);
        for (const animation of animations) {
          animation.playbackRate = commit ? 1 : -1.5;
          if (progress > 0) animation.play();
        }
        if (progress === 0 || animations.length === 0) leaf.remove();
        else Promise.all(animations.map(animation => animation.finished)).then(() => leaf.remove(), () => {});
        if (commit) {
          draggedChapter = target;
          modeButtons[target]?.click();
        }
      }
      button.addEventListener('pointerup', endDrag);
      button.addEventListener('pointercancel', endDrag);
      button.addEventListener('lostpointercapture', endDrag);
    }
    bindPageCorner(back, -1);
    bindPageCorner(forward, 1);

    const updateChapter = () => {
      for (const button of modeButtons) {
        if (button.querySelector('.beta-book-tab-label')) continue;
        const label = document.createElement('span');
        label.className = 'beta-book-tab-label';
        label.textContent = button.textContent.replace(/^\S+\s+/u, '');
        const original = document.createElement('span');
        original.className = 'beta-classic-tab-label';
        original.append(...button.childNodes);
        button.append(original, label);
      }
      const active = modeButtons.findIndex(button => button.classList.contains('active'));
      const title = modeButtons[active]?.querySelector('.beta-book-tab-label').textContent || '';
      if (chapter.textContent !== title) chapter.textContent = title;
      exerciseIndex.hidden = modeButtons[active]?.dataset.mode !== 'game';
      if (exerciseIndex.hidden) exerciseIndex.open = false;
      back.disabled = active < 1;
      forward.disabled = active < 0 || active === modeButtons.length - 1;
      if (active !== previous) {
        if (active !== draggedChapter) {
          turn.replaceChildren();
          if (active >= 0 && previous >= 0 && preferences.layout === 'book' && !reducedMotion.matches) {
            const leaf = startTurn(active > previous ? 'forward' : 'back');
            leaf.addEventListener('animationend', () => leaf.remove(), { once: true });
          }
        }
        draggedChapter = -1;
        previous = active;
      }
    };
    new MutationObserver(updateChapter).observe(modes, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    updateChapter();
    placeBookNavigation = () => {
      if (preferences.layout === 'book') {
        if (modes.parentNode !== layout) layout.prepend(modes);
        if (gameTabs.parentNode !== exerciseIndex) {
          exerciseIndex.append(gameTabs);
          foldBankPickers(gameArea);
        }
      } else {
        if (modes.previousSibling !== originalPosition) {
          originalPosition.after(modes);
          turn.replaceChildren();
        }
        if (gameTabs.parentNode === exerciseIndex) {
          exerciseIndex.open = false;
          gameTabsAnchor.after(gameTabs);
          for (const picker of gameArea.querySelectorAll(bankPickers)) {
            if (foldedPickers.delete(picker)) picker.open = true;
          }
        }
      }
    };
  }

  function init() {
    const sidebar = byId('sidebar');
    const home = document.querySelector('.home-inner');
    const difficulty = byId('difficultyCtl');
    const moreMenu = byId('mobileMoreMenu');
    const layout = document.querySelector('.layout');
    if (!sidebar || !home || !difficulty || !moreMenu || !layout) return;

    root.classList.add('beta-appearance-ready');
    const difficultyAnchor = document.createComment('difficulty');
    difficulty.before(difficultyAnchor);
    const compactDifficulty = document.createElement('div');
    compactDifficulty.className = 'beta-compact-difficulty';
    moreMenu.prepend(compactDifficulty);
    placeDifficulty = () => {
      const compact = compactToolbar.matches || preferences.layout === 'book';
      root.classList.toggle('beta-toolbar-compact', compact);
      if (compact && difficulty.parentNode !== compactDifficulty) compactDifficulty.append(difficulty);
      if (!compact && difficultyAnchor.nextSibling !== difficulty) difficultyAnchor.after(difficulty);
    };
    compactToolbar.addEventListener('change', placeDifficulty);

    home.insertAdjacentHTML('beforeend', '<button type="button" class="home-logout beta-home-settings" data-action="open-settings">设置</button>');
    if (document.readyState === 'complete') bindBookPages(home);
    else document.addEventListener('DOMContentLoaded', () => bindBookPages(home), { once: true });
    addBookBinding(layout);
    layout.insertAdjacentHTML('afterbegin', '<div class="beta-book-resting-leaf" aria-hidden="true">' + bookIcon('compass') + '</div>');
    for (const icon of home.querySelectorAll('.home-card .home-ico')) {
      const name = modeIcons[icon.closest('[data-mode]').dataset.mode];
      if (name) icon.insertAdjacentHTML('beforeend', bookIcon(name));
    }
    initBookNavigation(layout);
    const historyToggle = document.createElement('button');
    historyToggle.type = 'button';
    historyToggle.className = 'beta-history-toggle';
    historyToggle.setAttribute('aria-controls', 'sidebarList');
    historyToggle.setAttribute('aria-expanded', 'true');
    historyToggle.textContent = '最近对话';
    historyToggle.addEventListener('click', () => {
      const hidden = byId('sidebarList').classList.toggle('beta-history-hidden');
      historyToggle.setAttribute('aria-expanded', String(!hidden));
    });
    sidebar.querySelector('.sidebar-header').prepend(historyToggle);
    initRecords(sidebar);
    apply();
    placeRecords();

    new MutationObserver(() => {
      const modal = byId('settingsModal');
      if (modal) section(modal);
    }).observe(document.body, { childList: true });
  }

  init();
})();
