/* Beta appearance preferences and shared record sidebar. */
(() => {
  'use strict';

  const appearanceURL = new URL(document.currentScript.src);
  const rendererURL = new URL('book-renderer.js' + appearanceURL.search, appearanceURL);
  let renderer;
  const preferencesKey = 'ai_en_beta_appearance';
  const uploadKey = 'ai_en_beta_wallpaper';
  const assets = new URL('../img/wallpapers/', document.currentScript.src);
  const worldMedia = new URL('../img/grimoire/', document.currentScript.src);
  const wallpapers = {
    forest: { label: '雾林', source: '1473448912268-2022ce9509d8', accent: '#486c55' },
    mountains: { label: '远山', source: '1464822759023-fed622ff2c3b', accent: '#516782' },
    coast: { label: '浅海', source: '1507525428034-b723cf961d3e', accent: '#367176' }
  };
  const defaults = {
    layout: 'classic', theme: 'paper', color: '#2563eb', end: '#7353a8',
    angle: 125, wallpaper: 'forest', shade: 82
  };
  const root = document.documentElement;
  const compactToolbar = matchMedia('(768px <= width < 1400px)');
  const narrowWorkspace = matchMedia('(max-width: 767px)');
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
    const themeDefault = typeof betaPracticeEnabled === 'function' && betaPracticeEnabled() && saved.layout !== 'book'
      ? 'fluent2' : defaults.theme;
    return {
      layout: saved.layout === 'book' ? 'book' : defaults.layout,
      theme: ['paper', 'fluent2', 'solid', 'gradient', 'wallpaper'].includes(saved.theme) ? saved.theme : themeDefault,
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
  let dictHistorySlip;
  let placeDictionary;
  let placeDifficulty;
  let placeBookNavigation;
  let placeWorkspace;
  let dictionaryHistoryAnchor;
  const gameHistoryContent = new Map();

  function uploadUrl() {
    const value = read(uploadKey);
    return value && /^data:image\/webp;base64,[a-z0-9+/=]+$/i.test(value) ? value : '';
  }

  function apply() {
    const { layout, theme, color: accent, end, angle, wallpaper, shade } = preferences;
    const themeChanged = root.dataset.betaTheme !== theme;
    const layoutChanged = root.dataset.betaLayout !== layout;
    const wallpaperSource = wallpaper === 'upload' ? uploadUrl() : wallpaperUrl(wallpaper);
    const themeAccent = theme === 'wallpaper' ? wallpapers[wallpaper]?.accent || accent : accent;
    root.dataset.betaLayout = layout;
    if (layout === 'book' && !renderer) {
      renderer = import(rendererURL.href).catch(error => {
        renderer = null;
        console.warn('Book renderer unavailable', error);
      });
    }
    root.dataset.betaTheme = theme;
    if (layoutChanged) {
      if (layout === 'classic' && !placeWorkspace) initWorkspace(document.querySelector('.layout'), byId('sidebar'));
      placeWorkspace?.(layout === 'classic');
      if (isMobile()) closeDrawers();
      else applySidebarPreference();
    }
    root.style.setProperty('--beta-accent', themeAccent);
    root.style.setProperty('--beta-ink-accent', readableAccent(themeAccent));
    root.style.setProperty('--beta-end', end);
    root.style.setProperty('--beta-angle', angle + 'deg');
    root.style.setProperty('--beta-shade', shade + '%');
    root.style.setProperty('--beta-wallpaper', theme === 'wallpaper' && wallpaperSource ? 'url("' + wallpaperSource + '")' : 'none');
    placeDifficulty();
    placeBookNavigation();
    placeDictionary();
    updateBookIcons(layout === 'book');
    if (layoutChanged && recordPanels) placeRecords();
    if ((themeChanged || layoutChanged) && layout === 'classic' && theme === 'fluent2' &&
        document.body.classList.contains('home-open') && betaPracticeEnabled()) renderBetaToday();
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
    const game = document.querySelector('.game-tab.active')?.dataset.game;
    const mode = activeMode === 'game' && game === 'translation' ? 'translation' : activeMode || 'chat';
    const sidebar = byId('sidebar');
    const panels = [
      [sidebar.querySelector('.sidebar-header'), 'chat'], [byId('sidebarList'), 'chat'],
      [byId('rdHistoryList'), 'reading'], [byId('betaWritingVersions'), 'writing'],
      [document.querySelector('[data-action="toggle-tr-history"]'), 'translation'],
      [byId('trHistoryList'), 'translation'], [byId('gsHistory')?.closest('.summary-history-card'), 'game']
    ];
    for (const [element, destination] of panels) {
      const panel = recordPanels[destination] || destination;
      if (element && panel && element.parentNode !== panel) panel.append(element);
    }
    const history = byId('dictHistory');
    if (preferences.layout === 'book') {
      if (history.parentNode !== dictHistorySlip) dictHistorySlip.append(history);
    } else if (dictionaryHistoryAnchor.nextSibling !== history) dictionaryHistoryAnchor.after(history);
    records.dataset.game = game || '';
    records.dataset.mode = mode;
    for (const [name, panel] of Object.entries(recordPanels)) {
      panel.hidden = name !== mode && (name !== 'chat' || preferences.layout === 'book');
    }
    if (recordMode !== mode) {
      recordMode = mode;
      if (preferences.layout === 'book') records.scrollTop = 0;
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
      '<p class="beta-history-hint">进入练习、阅读、作文或翻译后可查看对应历史。</p></div>');
    records = sidebar.querySelector('.beta-records');
    root.classList.add('beta-records-ready');
    recordPanels = Object.fromEntries([...records.querySelectorAll('[data-record-panel]')]
      .map(panel => [panel.dataset.recordPanel, panel]));
    bindPaperFolios(records, '手账', () => recordPanels[recordMode]);
    records.addEventListener('click', event => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      const closeAfterHistory = preferences.layout === 'book' ? !isMobile() : isMobile();
      if (closeAfterHistory && [
        'resume-conv', 'start-reading-history', 'expand-tr-record', 'beta-writing-version',
        'game-practice-open', 'summary-history-open', 'beta-speaking-version', 'restore-dict-history'
      ].includes(action)) {
        requestAnimationFrame(() => { if (sidebar.classList.contains('open')) toggleSidebar(); });
      }
      if (action === 'restore-dict-history') {
        requestAnimationFrame(() => {
          if (preferences.layout === 'book') { switchRightTab('dict'); return; }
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

  function workspaceNumber(key, min, max, fallback) {
    const stored = read(key);
    return stored !== null && Number.isFinite(Number(stored))
      ? Math.min(max, Math.max(min, Number(stored))) : fallback;
  }

  function rememberWorkspace(key, value) {
    try { localStorage.setItem(key, value); } catch { /* The current session still keeps the size. */ }
  }

  function bindWorkspaceOrder(scroll, modules) {
    const key = 'ai_en_beta_module_order';
    const byKey = new Map(modules.map(module => [module.dataset.module, module]));
    let saved;
    try { saved = JSON.parse(read(key)); } catch { /* Restore the default order. */ }
    const order = new Set(Array.isArray(saved) ? saved.map(id => byKey.get(id)).filter(Boolean) : []);
    modules.forEach(module => order.add(module));
    order.forEach(module => scroll.append(module));

    const ordered = () => [...scroll.children].filter(module => byKey.has(module.dataset.module));
    const visible = module => !module.hidden && module.getClientRects().length > 0;
    const move = (module, before, handle) => {
      scroll.insertBefore(module, before);
      rememberWorkspace(key, JSON.stringify(ordered().map(item => item.dataset.module)));
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: 'nearest' });
    };

    for (const module of modules) {
      const handle = module.querySelector('.beta-module-move');
      let drag, frame, target;
      const clearIndicator = () => target?.classList.remove('beta-drop-before', 'beta-drop-after');
      const update = () => {
        clearIndicator();
        const others = ordered().filter(item => item !== module && visible(item));
        const before = others.find(item => {
          const box = item.getBoundingClientRect();
          return drag.y < box.top + box.height / 2;
        });
        drag.before = before || others.at(-1)?.nextElementSibling || null;
        if (drag.before === module) drag.before = module.nextElementSibling;
        target = before || others.at(-1);
        target?.classList.add(before ? 'beta-drop-before' : 'beta-drop-after');
      };
      const autoScroll = () => {
        if (!drag?.moved) return;
        const box = scroll.getBoundingClientRect();
        const edge = 35;
        const delta = drag.y < box.top + edge ? -Math.min(14, (box.top + edge - drag.y) / 3) :
          drag.y > box.bottom - edge ? Math.min(14, (drag.y - box.bottom + edge) / 3) : 0;
        if (delta) {
          scroll.scrollTop += delta;
          update();
        }
        frame = requestAnimationFrame(autoScroll);
      };
      handle.addEventListener('click', event => event.preventDefault());
      handle.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const items = ordered().filter(visible);
        const index = items.indexOf(module);
        const adjacent = items[index + (event.key === 'ArrowUp' ? -1 : 1)];
        if (adjacent) move(module, event.key === 'ArrowUp' ? adjacent : adjacent.nextElementSibling, handle);
      });
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary) return;
        handle.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, start: event.clientY, y: event.clientY };
      });
      handle.addEventListener('pointermove', event => {
        if (event.pointerId !== drag?.id) return;
        drag.y = event.clientY;
        if (!drag.moved && Math.abs(drag.y - drag.start) >= 5) {
          drag.moved = true;
          module.classList.add('beta-module-dragging');
          frame = requestAnimationFrame(autoScroll);
        }
        if (drag.moved) update();
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        handle.addEventListener(type, event => {
          if (event.pointerId !== drag?.id) return;
          const { moved, before } = drag;
          drag = null;
          cancelAnimationFrame(frame);
          clearIndicator();
          module.classList.remove('beta-module-dragging');
          if (type === 'pointerup' && moved && before !== module.nextElementSibling) move(module, before, handle);
        });
      }
    }
  }

  function bindWorkspaceResize(handle, controls) {
    let drag;
    const update = (value, range, commit) => {
      controls.set(Math.round(Math.min(range.max, Math.max(range.min, value))), range, commit);
    };
    handle.addEventListener('keydown', event => {
      const range = controls.range();
      if (range.min >= range.max) return;
      const backward = range.axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
      const forward = range.axis === 'x' ? 'ArrowRight' : 'ArrowDown';
      if (![backward, forward, 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 32 : 8;
      update(event.key === 'Home' ? range.min : event.key === 'End' ? range.max :
        range.value + (event.key === backward ? -step : step), range, true);
    });
    const position = (event, range) => range.axis === 'x' ? event.clientX : event.clientY;
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      const range = controls.range();
      if (range.min >= range.max) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, range, start: position(event, range), value: range.value };
      handle.classList.add('is-resizing');
    });
    const onDrag = (event, commit) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (event.type !== 'lostpointercapture' && event.type !== 'pointercancel') {
        drag.value = drag.range.value + position(event, drag.range) - drag.start;
      }
      update(drag.value, drag.range, commit);
      if (commit) {
        drag = null;
        handle.classList.remove('is-resizing');
      }
    };
    handle.addEventListener('pointermove', event => onDrag(event, false));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      handle.addEventListener(type, event => onDrag(event, true));
    }
  }

  function describeSeparator(handle, range) {
    handle.setAttribute('aria-orientation', range.axis === 'x' ? 'vertical' : 'horizontal');
    for (const [attribute, value] of Object.entries({ min: range.min, max: range.max, now: range.value })) {
      handle.setAttribute('aria-value' + attribute, String(Math.round(value)));
    }
  }

  function initWorkspace(layout, sidebar) {
    const anki = byId('ankiSidebar');
    const tasks = byId('asyncTaskSidebar');
    const footer = sidebar.querySelector('.sidebar-footer');
    const gameTabs = byId('gameArea').querySelector('.game-tabs');
    const exercise = sidebar.querySelector('.beta-exercise-sidebar') || document.createElement('nav');
    exercise.className = 'beta-exercise-sidebar';
    exercise.setAttribute('aria-label', '练习类型');
    sidebar.insertAdjacentHTML('afterbegin', '<header class="beta-workspace-header">' +
      '<h2 id="betaWorkspaceHeading" tabindex="-1">学习侧栏</h2>' +
      '<div class="beta-sidebar-mode-controls" aria-label="学习侧栏显示方式">' +
      '<button type="button" data-beta-sidebar-mode="closed" aria-label="关闭学习侧栏" title="关闭">×</button>' +
      '<button type="button" data-beta-sidebar-mode="float" aria-label="浮动显示学习侧栏" title="浮动显示">□</button>' +
      '<button type="button" data-beta-sidebar-mode="fixed" aria-label="固定显示学习侧栏" title="固定显示">▣</button></div></header>');
    const modeControls = sidebar.querySelector('.beta-sidebar-mode-controls');
    const setSidebarMode = (mode, persist = true) => {
      if (!['fixed', 'float', 'closed'].includes(mode)) mode = 'fixed';
      root.dataset.betaSidebarMode = mode;
      sidebar.classList.toggle('open', mode !== 'closed');
      sidebarOpen = mode !== 'closed';
      if (mode === 'float') {
        restoreFloatingSidebarPosition();
        sidebar.style.height = workspaceNumber('ai_en_beta_sidebar_float_height', 180, Math.max(180, window.innerHeight - 90), Math.min(window.innerHeight * .72, 680)) + 'px';
        layout.style.setProperty('--beta-sidebar-width', sidebarWidth + 'px');
      }
      if (mode !== 'float') {
        sidebar.style.removeProperty('left');
        sidebar.style.removeProperty('top');
        sidebar.style.removeProperty('height');
        sidebar.style.removeProperty('width');
      }
      if (persist) rememberWorkspace('ai_en_beta_sidebar_mode', mode);
      if (typeof syncDrawerBackdrop === 'function') syncDrawerBackdrop();
      sidebar.querySelector('[data-beta-sidebar-mode="' + mode + '"]')?.setAttribute('aria-pressed', 'true');
      modeControls.querySelectorAll('button').forEach(button => {
        if (button.dataset.betaSidebarMode !== mode) button.removeAttribute('aria-pressed');
      });
    };
    const storedSidebarMode = read('ai_en_beta_sidebar_mode');
    const initialSidebarMode = ['fixed', 'float', 'closed'].includes(storedSidebarMode)
      ? storedSidebarMode : 'fixed';
    const floatLeftKey = 'ai_en_beta_sidebar_float_left';
    const floatTopKey = 'ai_en_beta_sidebar_float_top';
    function restoreFloatingSidebarPosition() {
      const left = workspaceNumber(floatLeftKey, 0, Math.max(0, window.innerWidth - 180), 16);
      const top = workspaceNumber(floatTopKey, 68, Math.max(68, window.innerHeight - 180), 82);
      sidebar.style.left = left + 'px';
      sidebar.style.top = top + 'px';
    }
    for (const button of modeControls.querySelectorAll('button')) {
      button.addEventListener('click', () => {
        if (narrowWorkspace.matches) {
          if (button.dataset.betaSidebarMode === 'closed') {
            sidebar.classList.remove('open');
            sidebarOpen = false;
            document.body.classList.remove('drawer-open');
            if (typeof syncDrawerBackdrop === 'function') syncDrawerBackdrop();
            requestAnimationFrame(() => byId('mobileSidebarToggle').focus({ preventScroll: true }));
          }
          return;
        }
        setSidebarMode(button.dataset.betaSidebarMode);
      });
    }
    const scroll = document.createElement('div');
    scroll.className = 'beta-workspace-scroll';
    footer.before(scroll);
    if (!exercise.isConnected) sidebar.insertBefore(exercise, sidebar.querySelector('.sidebar-header'));
    const minModuleHeight = 112;
    const maxModuleHeight = 480;
    const moduleBounds = folder => ({
      min: minModuleHeight, max: maxModuleHeight, axis: 'y',
      value: folder.getBoundingClientRect().height
    });
    const describeModuleSize = folder => {
      const bounds = moduleBounds(folder);
      if (folder.dataset.open === 'true' && !scroll.dataset.expandedModule && bounds.value) {
        describeSeparator(folder.querySelector('.beta-module-resizer'), bounds);
      }
    };
    const moduleSizeObserver = new ResizeObserver(entries => {
      entries.forEach(({ target }) => describeModuleSize(target));
    });
    const addFolder = (label, node, key) => {
      const folder = document.createElement('section');
      folder.className = 'beta-workspace-module';
      folder.dataset.module = key;
      folder.id = 'beta-module-' + key;
      folder.setAttribute('aria-labelledby', folder.id + '-title');
      folder.innerHTML = '<header class="beta-module-heading">' +
        '<button type="button" class="beta-module-toggle" aria-label="' + label + '的预览" aria-controls="' + folder.id + '-body"><span aria-hidden="true"></span></button>' +
        '<button type="button" class="beta-module-title" id="' + folder.id + '-title" data-beta-expand-module="' + key + '" title="在整个左栏查看' + label + '">' + label + '</button>' +
        (key === 'tasks' ? '<span class="beta-task-count" hidden></span>' : '') +
        '<button type="button" class="beta-module-move" title="拖动排序，也可按上下方向键" aria-label="调整' + label + '的顺序" aria-keyshortcuts="ArrowUp ArrowDown">⠿</button></header>' +
        '<div class="beta-module-body" id="' + folder.id + '-body"></div>';
      folder.querySelector('.beta-module-body').append(node);
      const toggle = folder.querySelector('.beta-module-toggle');
      folder.dataset.open = 'true';
      toggle.setAttribute('aria-expanded', 'true');
      toggle.addEventListener('click', () => {
        const open = folder.dataset.open !== 'true';
        folder.dataset.open = String(open);
        toggle.setAttribute('aria-expanded', String(open));
      });
      const heightKey = 'ai_en_beta_module_' + key;
      const defaultHeight = key === 'exercise' ? null : key === 'tasks' ? 190 : 150;
      const savedHeight = workspaceNumber(heightKey, minModuleHeight, maxModuleHeight, defaultHeight);
      if (savedHeight !== null) folder.style.setProperty('--beta-module-height', savedHeight + 'px');

      const separator = document.createElement('div');
      separator.className = 'beta-module-resizer';
      separator.tabIndex = 0;
      separator.title = '上下拖动调整高度';
      separator.setAttribute('role', 'separator');
      separator.setAttribute('aria-label', '调整' + label + '的高度');
      separator.setAttribute('aria-controls', folder.id);
      separator.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End');
      folder.append(separator);
      bindWorkspaceResize(separator, { range: () => moduleBounds(folder), set(value, _range, commit) {
        folder.style.setProperty('--beta-module-height', value + 'px');
        describeModuleSize(folder);
        if (commit) rememberWorkspace(heightKey, value);
      } });
      moduleSizeObserver.observe(folder);
      scroll.append(folder);
      return folder;
    };
    const placeholder = node => {
      const marker = document.createComment('classic workspace position');
      node.before(marker);
      return marker;
    };
    const originals = new Map([exercise, records, recordPanels.chat, anki, tasks, footer].map(node => [node, placeholder(node)]));
    const exerciseFolder = addFolder('练习类型', exercise, 'exercise');
    const chatFolder = addFolder('对话记录', recordPanels.chat, 'chat');
    const historyFolder = addFolder('学习历史', records, 'history');
    const ankiCard = document.createElement('div');
    const taskCard = document.createElement('div');
    taskCard.innerHTML = '<div class="beta-task-preview"></div>';
    const leftPreview = taskCard.firstElementChild;
    const taskFolder = addFolder('后台任务', taskCard, 'tasks');
    const taskBadge = taskFolder.querySelector('.beta-task-count');
    const ankiFolder = addFolder('Anki 与网页 FSRS', ankiCard, 'anki');
    // Keep the original Anki panel mounted for refreshes and the magic book;
    // render a visual projection in this left sidebar card.
    const ankiProjection = document.createElement('div');
    ankiCard.append(ankiProjection);
    const syncAnki = () => {
      if (anki.firstElementChild) ankiProjection.replaceChildren(...[...anki.children].map(node => node.cloneNode(true)));
      else ankiProjection.innerHTML = '<p class="beta-tool-empty">暂无 Anki 或网页 FSRS 状态</p>';
    };
    new MutationObserver(syncAnki).observe(anki, { childList: true, subtree: true, characterData: true });
    syncAnki();
    footer.insertAdjacentHTML('beforebegin', '<div class="beta-workspace-footer"><span class="beta-workspace-status" role="status" hidden></span></div>');
    const workspaceFooter = footer.previousElementSibling;
    workspaceFooter.append(footer);
    const descriptions = {
      reading: '练习阅读理解与段落定位', cloze: '从词库选择词汇填空', 'cloze-practice': '在上下文中完成完形填空',
      'grammar-practice': '练习语法填空与词形变化', 'six-four': '从六句话中选出四句补全文章',
      listening: '播放听力材料并作答', speaking: '练习朗读、口头作答和录音',
      'super-reading': '选择文章，进行进阶阅读练习', summary: '练习英文概要写作', paper: '开始整卷计时模拟',
      charade: '根据英文提示猜词', wordle: '用字母线索猜英文单词', world: '在情景探索中练习英语'
    };
    const savedTitles = new WeakMap();
    const describeExercises = classic => exercise.querySelectorAll('.game-tab').forEach(button => {
      const description = descriptions[button.dataset.game];
      if (!description) return;
      if (!savedTitles.has(button)) savedTitles.set(button, button.getAttribute('title'));
      const title = classic ? description : savedTitles.get(button);
      if (title === null) button.removeAttribute('title');
      else button.title = title;
      if (classic) button.setAttribute('aria-description', description);
      else button.removeAttribute('aria-description');
      if (classic && button.classList.contains('active')) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    new MutationObserver(() => describeExercises(preferences.layout === 'classic')).observe(exercise, { childList: true, subtree: true });
    exercise.addEventListener('click', event => {
      if (preferences.layout === 'classic' && narrowWorkspace.matches && event.target.closest('.game-tab')) {
        requestAnimationFrame(() => { if (sidebar.classList.contains('open')) toggleSidebar(); });
      }
    });

    const sidebarKey = 'ai_en_beta_sidebar_width';
    let sidebarWidth = workspaceNumber(sidebarKey, 180, 420, 220);
    const leftResize = document.createElement('div');
    leftResize.className = 'beta-workspace-resizer';
    leftResize.tabIndex = 0;
    leftResize.setAttribute('role', 'separator');
    leftResize.setAttribute('aria-label', '调整学习侧栏宽度');
    leftResize.setAttribute('aria-controls', sidebar.id);
    sidebar.append(leftResize);
    const leftRange = () => {
      const width = layout.clientWidth;
      const min = 180, max = Math.min(420, Math.max(220, Math.min(Math.floor(width * .4), width - 530)));
      return { min, max, axis: 'x', value: Math.min(max, sidebarWidth) };
    };
    const sizeSidebar = () => {
      const range = leftRange();
      if (!narrowWorkspace.matches) layout.style.setProperty('--beta-sidebar-width', range.value + 'px');
      describeSeparator(leftResize, range);
    };
    bindWorkspaceResize(leftResize, { range: leftRange, set(value, _range, commit) {
      sidebarWidth = value;
      sizeSidebar();
      if (commit) rememberWorkspace(sidebarKey, value);
    } });

    const reopen = document.createElement('button');
    reopen.type = 'button';
    reopen.className = 'beta-sidebar-reopen';
    reopen.setAttribute('aria-label', '重新打开学习侧栏');
    reopen.title = '打开学习侧栏';
    reopen.addEventListener('click', () => setSidebarMode('fixed'));
    layout.append(reopen);

    const floatResize = document.createElement('div');
    floatResize.className = 'beta-sidebar-float-resize';
    floatResize.tabIndex = 0;
    floatResize.setAttribute('role', 'separator');
    floatResize.setAttribute('aria-label', '调整浮动学习侧栏大小');
    floatResize.setAttribute('aria-orientation', 'horizontal');
    floatResize.setAttribute('aria-controls', sidebar.id);
    sidebar.append(floatResize);
    let floatingDrag = null;
    sidebar.querySelector('.beta-workspace-header').addEventListener('pointerdown', event => {
      if (narrowWorkspace.matches || root.dataset.betaSidebarMode !== 'float' || event.button !== 0 ||
          event.target.closest('button') || !event.isPrimary) return;
      const box = sidebar.getBoundingClientRect();
      floatingDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top };
      event.currentTarget.setPointerCapture(event.pointerId);
    });
    sidebar.querySelector('.beta-workspace-header').addEventListener('pointermove', event => {
      if (!floatingDrag || floatingDrag.id !== event.pointerId) return;
      const left = Math.min(window.innerWidth - 100, Math.max(0, floatingDrag.left + event.clientX - floatingDrag.x));
      const top = Math.min(window.innerHeight - 70, Math.max(0, floatingDrag.top + event.clientY - floatingDrag.y));
      sidebar.style.left = left + 'px';
      sidebar.style.top = top + 'px';
    });
    sidebar.querySelector('.beta-workspace-header').addEventListener('pointerup', event => {
      if (!floatingDrag || floatingDrag.id !== event.pointerId) return;
      rememberWorkspace(floatLeftKey, parseFloat(sidebar.style.left) || 0);
      rememberWorkspace(floatTopKey, parseFloat(sidebar.style.top) || 0);
      floatingDrag = null;
    });
    sidebar.querySelector('.beta-workspace-header').addEventListener('pointercancel', () => { floatingDrag = null; });
    let floatingResize = null;
    floatResize.addEventListener('pointerdown', event => {
      if (root.dataset.betaSidebarMode !== 'float' || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      floatResize.setPointerCapture(event.pointerId);
      const box = sidebar.getBoundingClientRect();
      floatingResize = { id: event.pointerId, x: event.clientX, y: event.clientY, width: box.width, height: box.height };
      floatResize.classList.add('is-resizing');
    });
    floatResize.addEventListener('pointermove', event => {
      if (!floatingResize || floatingResize.id !== event.pointerId) return;
      const width = Math.max(180, Math.min(window.innerWidth - sidebar.offsetLeft, floatingResize.width + event.clientX - floatingResize.x));
      const height = Math.max(180, Math.min(window.innerHeight - sidebar.offsetTop, floatingResize.height + event.clientY - floatingResize.y));
      sidebarWidth = width;
      layout.style.setProperty('--beta-sidebar-width', width + 'px');
      sidebar.style.height = height + 'px';
    });
    const finishFloatResize = event => {
      if (!floatingResize || floatingResize.id !== event.pointerId) return;
      rememberWorkspace(sidebarKey, sidebar.offsetWidth);
      rememberWorkspace('ai_en_beta_sidebar_float_height', sidebar.offsetHeight);
      floatingResize = null;
      floatResize.classList.remove('is-resizing');
    };
    floatResize.addEventListener('pointerup', finishFloatResize);
    floatResize.addEventListener('pointercancel', finishFloatResize);
    floatResize.addEventListener('keydown', event => {
      if (root.dataset.betaSidebarMode !== 'float' || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 32 : 8;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        sidebarWidth = Math.max(180, Math.min(420, sidebarWidth + (event.key === 'ArrowRight' ? step : -step)));
        rememberWorkspace(sidebarKey, sidebarWidth);
        sizeSidebar();
      } else {
        const height = Math.max(180, Math.min(window.innerHeight - sidebar.offsetTop, sidebar.offsetHeight + (event.key === 'ArrowDown' ? step : -step)));
        sidebar.style.height = height + 'px';
        rememberWorkspace('ai_en_beta_sidebar_float_height', height);
      }
    });

    new ResizeObserver(sizeSidebar).observe(layout);
    narrowWorkspace.addEventListener('change', () => {
      if (preferences.layout !== 'classic') return;
      closeDrawers();
      applySidebarPreference();
      reopen.hidden = narrowWorkspace.matches;
      sizeSidebar();
    });
    sizeSidebar();
    const reopenOnEdge = () => setSidebarMode('fixed');
    const reopenHotkey = event => {
      if (event.key === 'Escape' && root.dataset.betaSidebarMode === 'float') setSidebarMode('fixed');
    };
    reopen.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') reopenOnEdge();
    });
    document.addEventListener('keydown', reopenHotkey);
    setSidebarMode(initialSidebarMode, false);

    const moduleBack = document.createElement('button');
    moduleBack.type = 'button';
    moduleBack.className = 'beta-module-back';
    moduleBack.hidden = true;
    moduleBack.textContent = '‹ 返回学习侧栏';
    scroll.prepend(moduleBack);
    let expandedModule = '';
    let overviewScroll = 0;
    const modules = [exerciseFolder, chatFolder, historyFolder, taskFolder, ankiFolder];
    bindWorkspaceOrder(scroll, modules);
    const expandModule = key => {
      if (key === expandedModule) return;
      if (key) overviewScroll = scroll.scrollTop;
      expandedModule = key;
      scroll.dataset.expandedModule = key || '';
      modules.forEach(module => {
        module.hidden = !!key && module.dataset.module !== key;
        module.querySelector('.beta-module-title').disabled = !!key;
      });
      moduleBack.hidden = !key;
      refreshTasks();
      scroll.scrollTop = key ? 0 : overviewScroll;
      if (key) moduleBack.focus({ preventScroll: true });
    };
    scroll.addEventListener('click', event => {
      const button = event.target.closest('[data-beta-expand-module]');
      if (!button) return;
      expandModule(button.dataset.betaExpandModule);
    });
    moduleBack.addEventListener('click', () => {
      const previous = expandedModule;
      expandModule('');
      scroll.querySelector('[data-beta-expand-module="' + previous + '"]')?.focus({ preventScroll: true });
    });

    const leftBadge = taskBadge;
    const status = workspaceFooter.firstElementChild;
    const taskContents = new WeakMap();
    let taskState = { rows: [], counts: { active: 0 } };
    function refreshTasks() {
      const { rows, counts } = taskState;
      const visibleRows = expandedModule === 'tasks' ? rows : rows.slice(0, 3);
      const html = renderAsyncTaskRows(visibleRows, '暂无后台任务。');
      if (taskContents.get(leftPreview) !== html) {
        taskContents.set(leftPreview, html);
        const action = leftPreview.contains(document.activeElement) && document.activeElement.dataset.arg1;
        leftPreview.innerHTML = html;
        if (action) [...leftPreview.querySelectorAll('.async-task-retry')].find(button => button.dataset.arg1 === action)?.focus({ preventScroll: true });
      }
      leftBadge.hidden = rows.length <= 3;
      leftBadge.textContent = '3+';
      status.hidden = !counts.active;
      status.textContent = counts.active ? '进行中 ' + counts.active : '';
    }
    tasks.addEventListener('beta-workspace-tasks', event => { taskState = event.detail; refreshTasks(); });
    placeWorkspace = classic => {
      root.classList.toggle('beta-workspace-ready', classic);
      sidebar.querySelectorAll(':scope > .beta-workspace-header, :scope > .beta-workspace-resizer, :scope > .beta-workspace-scroll, :scope > .beta-workspace-footer')
        .forEach(element => { element.hidden = !classic; });
      if (classic) {
        const restoredMode = read('ai_en_beta_sidebar_mode');
        setSidebarMode(['fixed', 'float', 'closed'].includes(restoredMode) ? restoredMode : 'fixed', false);
        sidebar.setAttribute('role', 'complementary');
        sidebar.setAttribute('aria-labelledby', 'betaWorkspaceHeading');
        reopen.hidden = narrowWorkspace.matches;
        modeControls.hidden = false;
        exerciseFolder.querySelector('.beta-module-body').append(exercise);
        exercise.hidden = false;
        exercise.append(gameTabs);
        chatFolder.querySelector('.beta-module-body').append(recordPanels.chat);
        historyFolder.querySelector('.beta-module-body').append(records);
        anki.hidden = true;
        tasks.hidden = true;
        workspaceFooter.append(footer);
        tasks.dataset.betaWorkspace = 'true';
      } else {
        if (root.dataset.betaSidebarMode === 'float') {
          sidebar.style.removeProperty('left');
          sidebar.style.removeProperty('top');
          sidebar.style.removeProperty('height');
          sidebar.style.removeProperty('width');
        }
        sidebar.removeAttribute('role');
        sidebar.removeAttribute('aria-labelledby');
        originals.forEach((marker, node) => marker.after(node));
        exercise.hidden = true;
        anki.hidden = false;
        tasks.hidden = false;
        delete tasks.dataset.betaWorkspace;
      }
      describeExercises(classic);
      updateGameTabOverflow();
      renderAsyncTaskSidebar();
    };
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
      '<label>主题<select name="theme"><option value="paper">默认配色</option><option value="fluent2">Fluent 2 Design（Windows 11）</option><option value="solid">自定义主题色</option>' +
      '<option value="gradient">自定义渐变</option><option value="wallpaper">壁纸主题</option></select></label>' +
      '<label data-beta-field="color">主题色<input name="color" type="color"></label>' +
      '<label data-beta-field="gradient">渐变终点颜色<input name="end" type="color"></label>' +
      '<label data-beta-field="gradient"><span>渐变角度 <output data-beta-value="angle"></output></span><input name="angle" type="range" min="0" max="360"></label>' +
      '<label data-beta-field="wallpaper">壁纸<select name="wallpaper">' + options +
      '<option value="upload">我的壁纸</option></select></label>' +
      '<label data-beta-field="wallpaper"><span>阅读底色浓度 <output data-beta-value="shade"></output></span><input name="shade" type="range" min="58" max="96"></label>' +
      '<label data-beta-field="wallpaper" class="beta-wallpaper-upload">上传壁纸<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '</div><div data-beta-field="wallpaper"><div class="beta-wallpaper-preview" aria-label="壁纸预览"></div>' +
      '<p class="beta-source">壁纸来源 · ' + sources + ' · <a target="_blank" rel="noopener noreferrer" href="https://unsplash.com/license">Unsplash 许可</a></p></div>' +
      '<p class="beta-settings-note">主题即时生效，保存在当前浏览器。</p><p role="status" class="beta-appearance-status"></p></div>';
    const status = element.querySelector('[role="status"]');
    const control = name => element.querySelector('[name="' + name + '"]');
    let uploadSequence = 0;

    function sync() {
      Object.entries(preferences).forEach(([key, value]) => { control(key).value = value; });
      element.querySelector('[data-beta-value="angle"]').value = preferences.angle + '°';
      element.querySelector('[data-beta-value="shade"]').value = preferences.shade + '%';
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
    const exam = home.querySelector(':scope > #beta-full-exam-home');
    if (exam) grid.before(exam);
    const worldEntry = home.querySelector(':scope > .beta-home-world');
    if (worldEntry) grid.after(worldEntry);
    footer.append(...home.querySelectorAll(':scope > .home-logout'));
    secondPage.append(footer);

    const navigation = document.createElement('nav');
    navigation.className = 'beta-book-home-folios';
    navigation.setAttribute('aria-label', '首页书页');
    navigation.innerHTML = '<button type="button" data-folio="title">题名页</button>' +
      '<button type="button" data-folio="contents">目录</button>';
    home.append(navigation);
    const tabs = [...navigation.querySelectorAll('button')];
    const selectLeaf = tab => {
      home.dataset.bookFolio = tab.dataset.folio;
      for (const other of tabs) other.setAttribute('aria-pressed', String(other === tab));
      home.closest('.home-page').scrollTop = 0;
    };
    for (const tab of tabs) tab.addEventListener('click', () => selectLeaf(tab));
    selectLeaf(tabs[1]);
  }

  function initReadingFolios() {
    const area = byId('readingArea');
    const paper = byId('rdPaper');
    const panel = byId('sidePanel');
    const toolbar = area?.querySelector('.reading-toolbar');
    if (!toolbar || !paper || !panel) return;
    const sidebarTabs = panel.querySelector('.right-tabs');
    const wide = matchMedia('(min-width: 1120px)');
    const tools = document.createElement('details');
    tools.className = 'beta-reading-tools';
    tools.innerHTML = '<summary>阅读工具</summary>';
    toolbar.before(tools);
    const margin = document.createElement('div');
    margin.className = 'beta-reading-margin';
    sidebarTabs.before(margin);

    function placeReadingTools() {
      const book = preferences.layout === 'book';
      const reading = area.classList.contains('has-article') && area.style.display !== 'none';
      const facingPage = book && reading && wide.matches && panel.classList.contains('panel-expanded');
      if (facingPage) {
        if (toolbar.parentElement !== margin) margin.append(toolbar);
      } else if (book) {
        if (toolbar.parentElement !== tools) tools.append(toolbar);
      } else if (tools.nextElementSibling !== toolbar) {
        tools.after(toolbar);
      }
      if (toolbar.parentElement !== tools || !reading) tools.open = false;
    }

    tools.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !tools.open) return;
      event.preventDefault();
      tools.open = false;
      tools.querySelector('summary').focus();
    });
    document.addEventListener('click', event => {
      if (tools.open && (!tools.contains(event.target) || event.target.closest('button'))) tools.open = false;
    });
    const toolObserver = new MutationObserver(placeReadingTools);
    toolObserver.observe(area, { attributes: true, attributeFilter: ['class', 'style'] });
    toolObserver.observe(panel, { attributes: true, attributeFilter: ['class'] });
    toolObserver.observe(root, { attributes: true, attributeFilter: ['data-beta-layout'] });
    wide.addEventListener('change', placeReadingTools);
    placeReadingTools();
    bindPaperFolios(paper, '文章', () => byId('rdContent'), () => {
      if (typeof closeReadingTip === 'function') closeReadingTip();
    });
  }

  function bindPaperFolios(paper, label, getContent = () => paper, beforeTurn, followLatest = false) {
    const navigation = document.createElement('nav');
    navigation.className = 'beta-reading-folios';
    navigation.setAttribute('aria-label', label + '页码');
    navigation.innerHTML = '<button type="button">‹ 上一页</button>' +
      '<span aria-live="polite"></span>' +
      '<button type="button">下一页 ›</button>';
    const [back, forward] = navigation.querySelectorAll('button');
    back.setAttribute('aria-label', label + '上一页');
    forward.setAttribute('aria-label', label + '下一页');
    paper.classList.add('beta-paginated-paper');
    paper.after(navigation);
    const pageLabel = back.nextElementSibling;
    let content;
    let page = 0;
    let pageCount = 1;
    let pageWidth = 0, sheets = 1;
    let frame;
    let touchStart;

    // Keep the original text and highlights in place. CSS fragments them into leaves.
    function measure() {
      frame = undefined;
      const article = getContent();
      if (article !== content) {
        content = article;
        page = 0;
      }
      if (!content || preferences.layout !== 'book' || !paper.clientWidth || !paper.clientHeight) return;
      // The scroll step follows the layout width even while the book is rotating.
      const gap = parseFloat(getComputedStyle(paper).columnGap) || 0;
      pageWidth = paper.clientWidth + gap;
      const width = paper.clientWidth + 'px';
      if (paper.style.getPropertyValue('--beta-paper-width') !== width) paper.style.setProperty('--beta-paper-width', width);
      if (followLatest) {
        const height = paper.clientHeight + 'px';
        if (paper.style.getPropertyValue('--beta-chat-paper-height') !== height) {
          paper.style.setProperty('--beta-chat-paper-height', height);
        }
      }
      // An odd last leaf needs its blank facing page, or scrollLeft clamps
      // half a spread early and repeats the preceding right-hand page.
      paper.removeAttribute('data-blank-leaf');
      const span = (paper.scrollWidth + gap) / pageWidth;
      if (gap && span > 1 && Math.abs(span % 1 - .5) < .02) {
        paper.setAttribute('data-blank-leaf', '');
      }
      sheets = Number(getComputedStyle(paper).columnCount) === 2 ? 2 : 1;
      const oldCount = pageCount;
      pageCount = Math.max(1, Math.ceil(span - 1 / pageWidth));
      const atEnd = page === oldCount - 1;
      showPage(followLatest && atEnd ? pageCount - 1 : Math.min(page, pageCount - 1));
    }

    function showPage(index) {
      page = index;
      paper.scrollLeft = index * pageWidth;
      back.disabled = index === 0;
      if (paper.id === 'messages' || paper.classList.contains('book-dialogue')) {
        const corner = document.querySelector('.beta-book-page-links button');
        if (corner && byId('modeNav').querySelector('[data-mode="chat"].active')) {
          corner.disabled = index === 0;
        }
      }
      forward.disabled = index === pageCount - 1;
      const label = (sheets === 2 ? (index*2+1) + '–' + (index*2+2) : index+1) + ' / ' + pageCount*sheets;
      if (pageLabel.textContent !== label) pageLabel.textContent = label;
    }

    function queueMeasure() {
      if (frame === undefined) frame = requestAnimationFrame(measure);
    }

    function turnPage(step) {
      if (preferences.layout !== 'book' || !paper.clientWidth) return;
      const next = page + step;
      if (next < 0 || next >= pageCount) return;
      window.getSelection()?.removeAllRanges();
      beforeTurn?.();
      if (paper.closest('.main-area')) paper.dispatchEvent(new CustomEvent('beta-page-turn', { bubbles: true, detail: step }));
      showPage(next);
      if (document.activeElement === back && back.disabled) forward.focus({ preventScroll: true });
      if (document.activeElement === forward && forward.disabled) back.focus({ preventScroll: true });
      if ((!paper.closest('.main-area') || innerWidth < 768) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        paper.animate([
          { opacity: .65, transform: 'perspective(800px) rotateY(' + (step * -5) + 'deg)' },
          { opacity: 1, transform: 'none' }
        ], { duration: 205, easing: 'ease-out' });
      }
    }

    back.addEventListener('click', () => turnPage(-1));
    forward.addEventListener('click', () => turnPage(1));
    paper.addEventListener('focusin', event => {
      if (preferences.layout !== 'book' || !pageWidth || event.target === paper) return;
      const offset = event.target.getBoundingClientRect().left - paper.getBoundingClientRect().left + paper.scrollLeft;
      showPage(Math.max(0, Math.min(pageCount - 1, Math.floor(offset / pageWidth))));
    });
    paper.addEventListener('touchstart', event => {
      touchStart = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    paper.addEventListener('touchend', event => {
      if (!touchStart) return;
      const dx = event.changedTouches[0].clientX - touchStart.clientX;
      const dy = event.changedTouches[0].clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5 && window.getSelection()?.isCollapsed) {
        turnPage(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
    paper.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
    const sizeObserver = new ResizeObserver(queueMeasure);
    sizeObserver.observe(paper);
    const contentObserver = new MutationObserver(queueMeasure);
    contentObserver.observe(paper, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'style', 'hidden']
    });
    paper.addEventListener('load', queueMeasure, true);
    paper.addEventListener('loadedmetadata', queueMeasure, true);
    document.fonts.ready.then(() => { if (paper.isConnected) queueMeasure(); });
    queueMeasure();
    return () => {
      sizeObserver.disconnect();
      contentObserver.disconnect();
      paper.removeEventListener('load', queueMeasure, true);
      paper.removeEventListener('loadedmetadata', queueMeasure, true);
      cancelAnimationFrame(frame);
      navigation.remove();
    };
  }

  // Keep the original textarea as the draft, submission and annotation source.
  // A single plain-text editing surface can flow through both CSS columns.
  function initWritingFolios() {
    const source = byId('wText');
    const paper = document.createElement('div');
    paper.className = 'beta-manuscript';
    paper.contentEditable = 'plaintext-only';
    paper.setAttribute('role', 'textbox');
    paper.setAttribute('aria-multiline', 'true');
    paper.setAttribute('aria-label', source.getAttribute('aria-label'));
    paper.dataset.placeholder = source.placeholder;
    source.after(paper);
    const refresh = () => {
      if (document.activeElement !== paper && paper.textContent !== source.value) paper.textContent = source.value;
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(paper);
    source.addEventListener('input', refresh);
    paper.addEventListener('focusout', refresh);
    source.addEventListener('writing-restored', () => { paper.textContent = source.value; });
    paper.addEventListener('input', () => {
      source.value = paper.innerText;
      source.dispatchEvent(new Event('input', { bubbles: true }));
    });
    bindPaperFolios(paper, '作文', undefined, undefined, true);
  }

  function initChatFolios() {
    const messages = byId('messages');
    const composer = byId('userInput').closest('.input-area');
    const marker = document.createComment('composer');
    composer.before(marker);
    const flow = document.createElement('div');
    flow.className = 'book-dialogue beta-chat-letters';
    const desktop = matchMedia('(min-width: 768px)');
    const dismiss = () => { if (typeof hideTip === 'function') hideTip(); };
    let dispose;
    function placePen() {
      const bound = preferences.layout === 'book' && desktop.matches;
      if (dispose && bound === flow.isConnected) return;
      dispose?.();
      if (bound) {
        messages.before(flow);
        flow.append(messages, composer);
        messages.classList.remove('beta-chat-letters','beta-paginated-paper');
        messages.scrollLeft = 0;
        dispose = bindPaperFolios(flow, '对话', undefined, dismiss, true);
      } else {
        if (flow.isConnected) flow.replaceWith(messages);
        marker.after(composer);
        messages.classList.add('beta-chat-letters');
        dispose = bindPaperFolios(messages, '对话', undefined, dismiss, true);
      }
    }
    desktop.addEventListener('change',placePen);
    new MutationObserver(placePen).observe(document.documentElement,{attributes:true,attributeFilter:['data-beta-layout']});
    placePen();
    const transcript = document.querySelector('.beta-bellweather-transcript');
    if (transcript) {
      transcript.classList.add('beta-chat-letters');
      bindPaperFolios(transcript,'居民来信',undefined,dismiss,true);
    }
  }

  function initDictionaryFolios() {
    const dictionary = byId('tab-dict');
    const result = byId('dictResult');
    const anchor = document.createComment('dictionary pane');
    dictionary.before(anchor);
    const book = document.createElement('dialog');
    book.className = 'beta-lexicon';
    book.setAttribute('aria-labelledby', 'betaLexiconTitle');
    document.body.append(book);
    const cover = dictionary.querySelector('.beta-dictionary-cover');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'beta-lexicon-clasp';
    close.textContent = '合上';
    close.setAttribute('aria-label', '合上魔法词典');
    close.addEventListener('click', () => book.close());
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'beta-dictionary-history-tab';
    toggle.textContent = '查词历史';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'betaDictionaryHistory');
    cover.append(toggle, close);

    placeDictionary = () => {
      if (preferences.layout === 'book') {
        if (dictionary.parentNode !== book) book.append(dictionary);
        dictionary.style.display = '';
      } else if (dictionary.parentNode === book) {
        if (book.open) book.close();
        anchor.after(dictionary);
        dictionary.style.display = document.querySelector('.right-tab[data-tab="dict"].active') ? '' : 'none';
        showHistory(false);
      }
    };

    document.addEventListener('beta-open-lexicon', event => {
      if (preferences.layout !== 'book') return;
      event.preventDefault();
      if (!book.open) book.showModal();
      updateDictContext();
      renderDictHistory();
      byId('dictInput').focus({ preventScroll: true });
    });

    const paper = document.createElement('div');
    paper.className = 'beta-dictionary-leaves';
    result.before(paper);
    dictHistorySlip = document.createElement('section');
    dictHistorySlip.id = 'betaDictionaryHistory';
    dictHistorySlip.className = 'beta-dictionary-slip';
    dictHistorySlip.hidden = true;
    paper.append(result, dictHistorySlip);

    function showHistory(open) {
      toggle.setAttribute('aria-expanded', String(open));
      dictHistorySlip.hidden = !open;
      result.hidden = open;
      if (open && typeof renderDictHistory === 'function') renderDictHistory();
    }
    toggle.addEventListener('click', () => showHistory(dictHistorySlip.hidden));
    dictionary.addEventListener('click', event => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'restore-dict-history') {
        showHistory(false);
        toggle.focus({ preventScroll: true });
      }
    });
    new MutationObserver(() => {
      if (preferences.layout === 'book') showHistory(false);
    }).observe(result, { childList: true });
    bindPaperFolios(paper, '词典', () => dictHistorySlip.hidden ? result.firstElementChild || result : dictHistorySlip);
  }

  function initWorldPortal(layout) {
    const main = layout.querySelector('.main-area');
    const modes = byId('modeNav');
    main.insertAdjacentHTML('beforeend',
      '<section class="beta-world-page" aria-label="Bellweather 章节">' +
        '<h2 lang="en">Bellweather</h2><p>走进海雾里的港口，用英语与居民交谈。</p>' +
        '<button type="button" class="beta-world-enter">进入书中</button>' +
      '</section>');
    layout.insertAdjacentHTML('beforeend', '<div class="beta-world-illustration" aria-hidden="true"><div class="beta-world-engraving">' + bookIcon('compass') + '</div></div>');
    const entry = main.querySelector('.beta-world-enter');
    const bookmark = document.createElement('button');
    bookmark.type = 'button';
    bookmark.className = 'beta-world-bookmark';
    bookmark.textContent = 'World';
    modes.append(bookmark);
    const mobileBookmark = bookmark.cloneNode(true);
    byId('bottomNav')?.append(mobileBookmark);
    const bookmarks = [bookmark, mobileBookmark];
    let destination;
    let transitionActive = false;
    const showPortal = () => {
      layout.classList.add('beta-world-open');
      bookmarks.forEach(button => button.setAttribute('aria-pressed', 'true'));
      entry.focus({ preventScroll: true });
    };
    const hidePortal = () => {
      layout.classList.remove('beta-world-open');
      bookmarks.forEach(button => button.setAttribute('aria-pressed', 'false'));
    };
    hidePortal();
    const openWorld = () => document.querySelector('.game-tab[data-game="world"]')?.click();
    for (const button of bookmarks) button.addEventListener('click', openWorld);
    const homeWorld = document.createElement('button');
    homeWorld.type = 'button';
    homeWorld.className = 'beta-home-world';
    homeWorld.textContent = 'World · Bellweather';
    byId('homePage').querySelector('.home-grid').after(homeWorld);
    homeWorld.addEventListener('click', () => {
      switchMode('chat');
      openWorld();
    });
    for (const nav of [modes, byId('bottomNav')]) {
      nav?.addEventListener('click', event => { if (event.target.closest('[data-mode]')) hidePortal(); });
    }
    document.addEventListener('beta-open-world', event => {
      if (preferences.layout !== 'book') return;
      event.preventDefault();
      destination = event.detail;
      showPortal();
    });

    function playTransition(kind, finish) {
      if (transitionActive) return;
      const transitionKey = 'world-transition-' + kind;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem(transitionKey)) { finish(); return; }
      sessionStorage.setItem(transitionKey, '1');
      transitionActive = true;
      const overlay = document.createElement('dialog');
      overlay.className = 'beta-world-transition';
      overlay.dataset.direction = kind;
      overlay.setAttribute('aria-label', kind === 'enter' ? '进入 Bellweather' : '回到书桌');
      overlay.innerHTML = '<video muted playsinline preload="auto"></video><button type="button">跳过动画</button>';
      document.body.append(overlay);
      overlay.showModal();
      const video = overlay.querySelector('video');
      const skip = overlay.querySelector('button');
      let done = false;
      let fallbackTimer;
      const timeout = setTimeout(complete, 9500);
      function complete() {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        clearTimeout(fallbackTimer);
        video.pause();
        overlay.close();
        overlay.remove();
        transitionActive = false;
        finish();
      }
      function fallback() {
        if (done || fallbackTimer) return;
        overlay.classList.add('beta-world-fallback');
        fallbackTimer = setTimeout(complete, 720);
      }
      skip.addEventListener('click', complete);
      overlay.addEventListener('cancel', event => { event.preventDefault(); complete(); });
      video.addEventListener('ended', complete);
      video.addEventListener('error', fallback);
      video.muted = true;
      video.src = new URL('world-' + kind + '.mp4', worldMedia).href;
      video.play().catch(fallback);
    }

    entry.addEventListener('click', () => {
      try { sessionStorage.setItem('beta_grimoire_return', location.pathname + location.search); } catch { /* Default return link still works. */ }
      playTransition('enter', () => location.assign(destination + '#grimoire'));
    });
    if (location.hash === '#grimoire-return' && preferences.layout === 'book') {
      history.replaceState(history.state, '', location.pathname + location.search);
      document.addEventListener('DOMContentLoaded', () => {
        byId('homePage').style.display = 'none';
        document.body.classList.remove('home-open');
        openWorld();
        playTransition('exit', () => entry.focus({ preventScroll: true }));
      }, { once: true });
    }
    window.addEventListener('pageshow', event => {
      if (event.persisted && layout.classList.contains('beta-world-open') && preferences.layout === 'book') {
        playTransition('exit', () => entry.focus({ preventScroll: true }));
      }
    });
  }

  function initDesk(layout, sidebar) {
    layout.insertAdjacentHTML('beforeend',
      '<aside class="beta-desk-left" aria-label="书桌左侧"><button type="button" class="beta-desk-ledger" aria-controls="sidebar" aria-expanded="false"><span>学习手账</span></button>' +
        '<button type="button" class="beta-focus-bookmark" aria-pressed="false">专注</button></aside>' +
      '<aside class="beta-desk-right" aria-label="书桌右侧">' +
        '<button type="button" class="beta-desk-tool beta-desk-quill" title="批注"><span class="beta-desk-object" aria-hidden="true"></span><span class="beta-desk-label">批注</span></button>' +
        '<button type="button" class="beta-desk-tool beta-desk-index" title="索引卡"><span class="beta-desk-object" aria-hidden="true"></span><span class="beta-desk-label">索引卡</span></button>' +
        '<button type="button" class="beta-desk-tool beta-desk-lexicon" aria-haspopup="dialog"><span class="beta-desk-object" aria-hidden="true"></span><span class="beta-desk-label">词典</span></button>' +
        '<button type="button" class="beta-desk-card" hidden><span></span><span class="beta-card-meaning"></span><small>拖入生词本</small></button>' +
        '<button type="button" class="beta-desk-tool beta-desk-vocab" aria-haspopup="dialog" title="生词本"><span class="beta-desk-object" aria-hidden="true"></span><span class="beta-desk-label">生词本</span></button>' +
        '<span class="beta-desk-hourglass" aria-hidden="true">' + bookIcon('hourglass') + '</span>' +
      '</aside>');
    const ledger = layout.querySelector('.beta-desk-ledger');
    const focus = layout.querySelector('.beta-focus-bookmark');
    const quill = layout.querySelector('.beta-desk-quill');
    const index = layout.querySelector('.beta-desk-index');
    const lexicon = layout.querySelector('.beta-desk-lexicon');
    const card = layout.querySelector('.beta-desk-card');
    const notebook = layout.querySelector('.beta-desk-vocab');
    const panel = byId('sidePanel');
    const mobile = matchMedia('(max-width: 767px)');
    function setFocus(active) {
      document.body.dataset.focusActive = String(active);
      focus.setAttribute('aria-pressed', String(active));
      focus.textContent = active ? '退出专注' : '专注';
      if (active && sidebar.classList.contains('open')) toggleSidebar();
    }
    focus.addEventListener('click', () => setFocus(focus.getAttribute('aria-pressed') !== 'true'));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && focus.getAttribute('aria-pressed') === 'true' && !document.querySelector('dialog[open], .modal-overlay')) setFocus(false);
    });
    ledger.addEventListener('click', () => byId(mobile.matches ? 'mobileSidebarToggle' : 'sidebarToggle').click());
    document.addEventListener('click', event => {
      if (preferences.layout !== 'book' || !sidebar.classList.contains('open')) return;
      if (!event.target.closest('#sidebar, #sidebarToggle, #mobileSidebarToggle, .beta-desk-ledger')) toggleSidebar();
    }, true);
    const refreshLedger = () => ledger.setAttribute('aria-expanded', String(sidebar.classList.contains('open')));
    new MutationObserver(refreshLedger).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    refreshLedger();

    function showTools(open) {
      layout.classList.toggle('beta-tools-open', open);
      quill.setAttribute('aria-expanded', String(open));
    }
    quill.setAttribute('aria-controls', 'sidePanel');
    layout.addEventListener('beta-reveal-feedback', () => {
      if (preferences.layout === 'book' && !mobile.matches) {
        if (layout.dataset.chapter === 'writing') {
          showTools(false);
          layout.dataset.reply = 'writing';
        } else showTools(true);
      }
    });
    document.addEventListener('keydown', event => {
      if (preferences.layout === 'book' && event.key === 'Escape' && layout.classList.contains('beta-tools-open') && !document.querySelector('dialog[open],.modal-overlay')) {
        showTools(false);
        quill.focus();
      }
    });
    panel.addEventListener('click', event => {
      if (event.target.closest('[data-action="panel-mode"][data-arg1="collapsed"]')) showTools(false);
    });
    function openPanel(tab) {
      if (!panel.classList.contains('panel-expanded') || mobile.matches && !panel.classList.contains('open')) {
        setFeedbackPanelMode('expanded');
      }
      panel.querySelector('[data-tab="' + tab + '"]').click();
    }
    quill.addEventListener('click', () => {
      if (byId('readingArea').classList.contains('has-article') && byId('readingArea').style.display !== 'none') {
        byId('rdNotesBtn').click();
      } else {
        if (!mobile.matches) {
          showTools(!layout.classList.contains('beta-tools-open'));
          if (!layout.classList.contains('beta-tools-open')) return;
        }
        openPanel('feedback');
      }
    });
    index.addEventListener('click', () => {
      if (lookup) card.focus({ preventScroll: true });
      else switchRightTab('dict');
    });
    lexicon.addEventListener('click', () => switchRightTab('dict'));

    const vocabPane = panel.querySelector('[data-ftab-pane="vocab"]');
    const marker = document.createComment('vocabulary pane');
    vocabPane.before(marker);
    const vocabulary = document.createElement('dialog');
    vocabulary.className = 'beta-desk-vocabulary';
    vocabulary.setAttribute('aria-labelledby', 'betaDeskVocabularyTitle');
    vocabulary.innerHTML = '<header><h2 id="betaDeskVocabularyTitle">生词本</h2><button type="button" aria-label="合上生词本">×</button></header>';
    document.body.append(vocabulary);
    vocabulary.querySelector('button').addEventListener('click', () => vocabulary.close());
    vocabulary.addEventListener('cancel', event => {
      const overlay = vocabulary.querySelector('.modal-overlay');
      if (!overlay) return;
      event.preventDefault();
      overlay.remove();
    });
    vocabulary.addEventListener('close', () => {
      vocabulary.querySelector('.modal-overlay')?.remove();
      marker.after(vocabPane);
      vocabPane.style.display = panel.querySelector('[data-ftab="vocab"]').classList.contains('active') ? '' : 'none';
      notebook.focus({ preventScroll: true });
    });
    notebook.addEventListener('click', () => {
      vocabulary.append(vocabPane);
      vocabPane.style.display = '';
      if (typeof renderVocab === 'function') renderVocab();
      vocabulary.showModal();
    });

    let lookup;
    const cardMeaning = card.querySelector('.beta-card-meaning');
    function updateIndexCard(event) {
      if (preferences.layout !== 'book' || !event.detail?.word) return;
      if (event.detail.update) {
        if (lookup?.word === event.detail.word) {
          lookup.meaning = event.detail.meaning;
          lookup.card = event.detail.card;
          cardMeaning.textContent = lookup.meaning;
          card.title = lookup.meaning;
        }
        return;
      }
      lookup = { ...event.detail };
      card.hidden = false;
      card.firstElementChild.textContent = lookup.word;
      cardMeaning.textContent = lookup.meaning || '';
      card.title = lookup.meaning || '';
      card.setAttribute('aria-label', '将 ' + lookup.word + ' 加入生词本');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.animate([{ opacity: 0 }, { opacity: 1 }], 230);
      }
    }
    document.addEventListener('beta-desk-lookup', updateIndexCard);

    function saveCard() {
      if (!lookup || typeof quickAddVocab !== 'function') return;
      const { word, meaning = '', card: selection } = lookup;
      if (typeof tipLookupController !== 'undefined' && tipLookupController && word === tipSelected) return;
      const active = document.activeElement === card;
      const from = card.getBoundingClientRect();
      const to = notebook.querySelector('.beta-desk-object').getBoundingClientRect();
      lookup = undefined;
      if (selection && typeof saveSelectionEntry === 'function') saveSelectionEntry(selection);
      else quickAddVocab(word, meaning);
      card.hidden = true;
      if (typeof hideTip === 'function') hideTip();
      if (typeof closeReadingTip === 'function') closeReadingTip();
      const x = to.left + (to.width - from.width) / 2 - from.left;
      const y = to.top + to.height * .33 - from.height / 2 - from.top;
      if (from.width && to.width && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const slip = card.cloneNode(true);
        slip.hidden = false;
        slip.disabled = true;
        slip.setAttribute('aria-hidden', 'true');
        slip.classList.remove('is-lifted');
        slip.classList.add('beta-flying-slip');
        slip.style.cssText = 'left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.width + 'px;height:' + from.height + 'px';
        document.body.append(slip);
        slip.animate([
          { transform: 'rotate(-5deg)', opacity: 1 },
          { transform: 'translate(' + x * .8 + 'px,' + (y * .8 - 18) + 'px) scale(.73) rotate(5deg)', offset: .57 },
          { transform: 'translate(' + x + 'px,' + y + 'px) scale(.34) rotate(12deg)', opacity: 0 }
        ], { duration: 440, easing: 'cubic-bezier(.24,.64,.27,1)' }).finished.then(() => slip.remove(), () => slip.remove());
        notebook.animate([{ translate: '0 0' }, { translate: '0 3px' }, { translate: '0 0' }], { duration: 250, delay: 285 });
      }
      if (active) notebook.focus({ preventScroll: true });
    }

    let drag;
    card.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || !lookup) return;
      drag = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
      card.setPointerCapture(event.pointerId);
    });
    function overNotebook(event) {
      const rect = notebook.getBoundingClientRect();
      return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    }
    card.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      card.style.translate = dx + 'px ' + dy + 'px';
      card.classList.add('is-lifted');
      notebook.classList.toggle('is-receiving', overNotebook(event));
    });
    function endDrag(event) {
      if (event.pointerId !== drag?.id) return;
      if (drag.moved && event.type === 'pointerup' && overNotebook(event)) saveCard();
      card.style.translate = '';
      card.classList.remove('is-lifted');
      notebook.classList.remove('is-receiving');
      drag = undefined;
    }
    card.addEventListener('pointerup', endDrag);
    card.addEventListener('pointercancel', endDrag);
    card.addEventListener('lostpointercapture', endDrag);
    card.addEventListener('click', event => { if (event.detail === 0) saveCard(); });
  }

  function initExerciseFolios() {
    const exercise = byId('questionGameContent');
    if (!exercise) return;
    let flow, dispose;
    function bindFolios() {
      if (flow?.isConnected && preferences.layout === 'book') return;
      dispose?.();
      dispose = undefined;
      if (flow?.isConnected) flow.replaceWith(...flow.childNodes);
      flow = undefined;
      const article = exercise.querySelector(':scope > .reading-source-copy');
      if (!article || preferences.layout !== 'book') return;
      flow = document.createElement('section');
      flow.className = 'book-exam-flow';
      article.before(flow);
      while (flow.nextSibling) flow.append(flow.nextSibling);
      dispose = bindPaperFolios(flow, '阅读试卷');
    }
    new MutationObserver(bindFolios).observe(exercise, { childList: true });
    new MutationObserver(bindFolios).observe(document.documentElement, {attributes:true,attributeFilter:['data-beta-layout']});
    bindFolios();
  }

  const bookIcons = {
    quill: 'M4 20c4-8 7-12 14-16-1 7-4 11-10 11m-4 5h8M8 15l6-5',
    book: 'M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v13M6 9l3 1m6 0 3-1',
    ledger: 'M5 3h14v18H5zM8 3v18m3-13h5m-5 4h5m-5 4h3',
    letter: 'M3 6h18v12H3zm0 0 9 7 9-7',
    seal: 'M12 3l2 3 4 1v4l2 3-3 2-1 4-4-1-4 1-1-4-3-2 2-3V7l4-1zM9 12l2 2 4-5',
    portrait: 'M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0ZM4 21a8 7 0 0 1 16 0Z',
    question: 'M8 8a4 4 0 1 1 6 3.5Q12 13 12 15m0 4v.5',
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
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 2',
    hourglass: 'M5 3h14M5 21h14M7 3v3c0 3 3 5 5 6-2 1-5 3-5 6v3M17 3v3c0 3-3 5-5 6 2 1 5 3 5 6v3m-8-3 3-3 3 3z'
  };
  const emojiIcons = new Map(Object.entries({
    '👤': 'portrait', '🤖': 'flask', '🃏': 'ledger', '❓': 'question', '💾': 'ledger',
    '📡': 'sound', '🚪': 'turn', '🖼': 'eye', '📥': 'scroll', '🔌': 'key',
    '✍': 'quill', '🖊': 'quill', '✏': 'quill', '🖍': 'quill', '📝': 'scroll', '📄': 'scroll', '📰': 'scroll',
    '📖': 'book', '📚': 'book', '📔': 'book', '📒': 'ledger', '📋': 'ledger', '📊': 'ledger', '📈': 'ledger',
    '💬': 'letter', '📨': 'letter', '🌐': 'compass', '🗺': 'compass', '🧭': 'compass', '🎯': 'seal',
    '🧩': 'flask', '🎮': 'flask', '🟩': 'flask', '🎭': 'eye', '👁': 'eye',
    '🎧': 'sound', '🔊': 'sound', '🔈': 'sound', '🎙': 'voice', '🎤': 'voice', '🎵': 'note', '🎶': 'note',
    '⚙': 'key', '🔧': 'key', '🔑': 'key', '🔤': 'keys', '⌨': 'keys',
    '⏰': 'clock', '⏱': 'clock', '🕒': 'clock', '🕘': 'clock', '⚡': 'star', '✨': 'star', '💡': 'star',
    '✅': 'check', '✔': 'check', '❌': 'cross', '🗑': 'cross', '🔄': 'turn', '🔁': 'turn', '🔀': 'turn',
    '▶': 'play', '⏸': 'pause', '⏹': 'stop', '🇺🇸': 'moon'
  }));
  const modeIcons = { chat: 'letter', reading: 'book', practice: 'ledger', writing: 'quill', translation: 'compass', game: 'seal', 'smart-learning': 'star' };
  const chrome = '.pf-title, .translate-config strong, .translate-config label, #trQuestionProgress, #wWordCount, #wTopicEditor label, #settingsModal [data-section] > div, #settingsModal .settings-help-link, .char-flag, .sidebar-header, .sidebar-footer, .tr-question, button, h1, h2, h3, h4, summary, .bn-ico, .logo-icon, .login-logo, .mmm-user, .pm-stat-label, .msg .avatar, .qg-result, .reading-meta span, .reading-toolbar strong, .reading-source-pill, .sync-ind, .toast, .loading, .dict-context-hint, .dh-head, .dh-fb-badge, #analysisContent .empty';
  const iconPattern = /\p{Regional_Indicator}{2}|[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?(?:\u200D[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\uFE0F)?(?:\p{Emoji_Modifier})?)*/gu;
  const bankControlLabels = new Map();
  let iconsObserver;

  function bookIcon(name) {
    return '<svg class="beta-ink-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' +
      bookIcons[name] + '"/></svg>';
  }

  function inkText(node) {
    const parent = node.parentElement;
    if (parent?.closest('.beta-manuscript, .char-flag, option, .char-info')) return;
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
    function simplifyControl(control) {
      if (!control.isConnected) return;
      const option = control.matches('option');
      const label = option ? control.textContent : control.placeholder;
      const cleaned = label.replace(iconPattern, '').trimStart();
      if (!cleaned || cleaned === label) return;
      bankControlLabels.set(control, label);
      if (option) control.textContent = cleaned;
      else control.placeholder = cleaned;
    }
    document.querySelectorAll('#bankModeSel option, #bankSearch[placeholder], #trCategorySelect option').forEach(simplifyControl);
    function inkTree(element) {
      if (element.nodeType === Node.ELEMENT_NODE && element.matches('#trCategorySelect option')) simplifyControl(element);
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
        else {
          if (change.target.id === 'trCategorySelect') change.removedNodes.forEach(node => bankControlLabels.delete(node));
          change.addedNodes.forEach(inkTree);
        }
      }
    });
    iconsObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  function addBookBinding(spread) {
    spread.insertAdjacentHTML('afterbegin',
      '<div class="beta-book-jacket" aria-hidden="true"><span></span><span></span><i></i></div>');
  }

  function magicTear(element) {
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ghost = document.createElement('span');
    ghost.className = 'beta-magic-tear';
    ghost.textContent = element.querySelector('.v-word, .conv-title, .user-text')?.textContent.trim().slice(0, 32) || '撕下';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.left = rect.left + 'px';
    ghost.style.top = rect.top + 'px';
    (element.closest('dialog[open]') || document.body).append(ghost);
    ghost.animate([
      { opacity: 1, transform: 'rotate(0deg) translate(0,0)', clipPath: 'inset(0)' },
      { opacity: .92, transform: 'rotate(-2deg) translate(-2px,2px)', clipPath: 'polygon(0 0, 100% 0, 96% 44%, 100% 100%, 4% 96%, 0 54%)', offset: .34 },
      { opacity: 0, transform: 'rotate(7deg) translate(18px,24px)', clipPath: 'polygon(8% 0, 100% 12%, 82% 100%, 0 84%)' }
    ], { duration: 360, easing: 'cubic-bezier(.22,.68,.28,1)' }).finished.then(() => ghost.remove(), () => ghost.remove());
  }

  function magicFlyToNotebook(source) {
    const notebook = document.querySelector('.beta-desk-vocab');
    const target = notebook?.querySelector('.beta-desk-object');
    if (!source || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const slip = document.createElement('span');
    slip.className = 'beta-flying-slip';
    slip.textContent = source.dataset.arg1;
    slip.setAttribute('aria-hidden', 'true');
    slip.style.cssText = 'position:fixed;left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.width + 'px;height:' + from.height + 'px;z-index:9600;pointer-events:none;margin:0;';
    (source.closest('dialog[open]') || document.body).append(slip);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    slip.animate([
      { transform: 'rotate(-6deg) scale(1)', opacity: 1 },
      { transform: 'translate(' + (dx * .72) + 'px,' + (dy * .72 - 24) + 'px) rotate(8deg) scale(.66)', opacity: 1, offset: .62 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(14deg) scale(.2)', opacity: 0 }
    ], { duration: 480, easing: 'cubic-bezier(.18,.72,.22,1)' }).finished.then(() => {
      slip.remove();
      target.animate([{ rotate: '0deg' }, { rotate: '3deg' }, { rotate: '0deg' }], { duration: 220 });
    }, () => slip.remove());
  }

  function bindMagicInteractions() {
    let quillTimer;
    document.addEventListener('beta-write-letter', () => {
      const button = byId('sendBtn');
      const input = byId('userInput');
      clearTimeout(quillTimer);
      button.classList.add('beta-casting');
      input.classList.add('beta-ink-quill');
      quillTimer = setTimeout(() => {
        button.classList.remove('beta-casting');
        input.classList.remove('beta-ink-quill');
      }, 620);
    });
    document.addEventListener('click', event => {
      if (preferences.layout !== 'book') return;
      const actionNode = event.target.closest?.('[data-action]');
      const action = actionNode?.dataset.action;
      if (!action) return;
      if (action === 'panel-mode') {
        actionNode.classList.add('beta-fastener-turn');
        setTimeout(() => actionNode.classList.remove('beta-fastener-turn'), 420);
      } else if (['delete-message', 'delete-conv', 'remove-word', 'clear-all-vocab', 'delete-weak-point'].includes(action)) {
        if (['delete-message', 'delete-conv', 'clear-all-vocab'].includes(action) && !actionNode.classList.contains('beta-tear-armed')) {
          event.stopImmediatePropagation();
          const original = actionNode.innerHTML;
          actionNode.textContent = '确认撕下';
          actionNode.classList.add('beta-tear-armed');
          setTimeout(() => {
            actionNode.classList.remove('beta-tear-armed');
            actionNode.innerHTML = original;
          }, 3400);
          return;
        }
        const target = action === 'delete-message' ? actionNode.closest('.msg')
          : action === 'delete-conv' ? actionNode.closest('.conv-item')
            : action === 'remove-word' ? actionNode.closest('.vocab-card')
              : action === 'clear-all-vocab' ? byId('vocabContent')
                : actionNode.closest('.weak-item');
        magicTear(target);
      } else if (action === 'quick-add-vocab') {
        if (actionNode.dataset.arg1?.trim()) magicFlyToNotebook(actionNode);
      }
    }, true);
  }

  function initBookNavigation(layout) {
    const modes = byId('modeNav');
    const sidePanel = byId('sidePanel');
    const originalPosition = document.createComment('mode navigation');
    modes.before(originalPosition);
    modes.setAttribute('role', 'navigation');
    modes.setAttribute('aria-label', '学习章节');
    layout.querySelector('.main-area').insertAdjacentHTML('afterbegin',
      '<div class="beta-book-chapter-bar"><h2 class="beta-book-chapter"></h2>' +
      '<details class="beta-exercise-index" hidden><summary>题型目录</summary></details></div>');
    layout.querySelector('.right-tabs').insertAdjacentHTML('beforebegin',
      '<h2 class="beta-book-marginalia">批注与工具</h2>');
    const marginalia = sidePanel?.querySelector('.beta-book-marginalia');
    const panelControls = sidePanel?.querySelector('.panel-mode-controls');
    if (marginalia && panelControls) marginalia.after(panelControls);
    const dictionary = byId('tab-dict');
    if (dictionary) {
      dictionaryHistoryAnchor = document.createComment('classic dictionary history');
      byId('dictHistory').before(dictionaryHistoryAnchor);
      dictionary.classList.add('beta-dictionary-page');
      dictionary.querySelector('#dictHistory')?.classList.add('beta-dictionary-history');
      dictionary.querySelector('.dict-input-wrap')?.classList.add('beta-dictionary-search');
      dictionary.querySelector('#dictResult')?.classList.add('beta-dictionary-results');
      if (!dictionary.querySelector('.beta-dictionary-cover')) {
        dictionary.insertAdjacentHTML('afterbegin',
          '<header class="beta-dictionary-cover"><strong id="betaLexiconTitle">魔法词典</strong></header>');
      }
    }
    const chapter = layout.querySelector('.beta-book-chapter');
    const exerciseIndex = layout.querySelector('.beta-exercise-index');
    const indexSummary = exerciseIndex.querySelector('summary');
    const gameArea = byId('gameArea');
    const gameTabs = gameArea.querySelector('.game-tabs');
    const gameTabsAnchor = document.createComment('exercise navigation');
    gameTabs.before(gameTabsAnchor);
    const optionsLeaf = document.createElement('section');
    optionsLeaf.className = 'beta-book-options-leaf';
    optionsLeaf.hidden = true;
    optionsLeaf.setAttribute('aria-labelledby', 'betaBookOptionsTitle');
    optionsLeaf.innerHTML = '<h3 id="betaBookOptionsTitle">候选句子</h3>';
    byId('tab-feedback').prepend(optionsLeaf);
    let displayedOptions;

    function updateOptionsLeaf() {
      const practicingSixFour = modes.querySelector('[data-mode="game"].active') &&
        gameTabs.querySelector('[data-game="six-four"].active');
      const source = preferences.layout === 'book' && practicingSixFour
        ? gameArea.querySelector('#qgSixOptions') : null;
      if (displayedOptions === source) return;
      displayedOptions = source;
      optionsLeaf.querySelector('ol')?.remove();
      optionsLeaf.hidden = !source;
      if (source) {
        const list = source.cloneNode(true);
        list.removeAttribute('id');
        optionsLeaf.append(list);
      }
    }

    const inlinePapers = new WeakSet();
    const bindInline = () => {
      for (const paper of gameArea.querySelectorAll('.reading-inline-copy')) {
        if (inlinePapers.has(paper)) continue;
        inlinePapers.add(paper);
        const dispose = bindPaperFolios(paper, '填空');
        const cleanup = new MutationObserver(() => {
          if (paper.isConnected) return;
          dispose();
          cleanup.disconnect();
        });
        cleanup.observe(paper.parentElement, { childList: true });
      }
    };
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
      bindInline();
      updateOptionsLeaf();
    }).observe(gameArea, { childList: true, subtree: true });
    new MutationObserver(updateOptionsLeaf).observe(gameTabs, { attributes: true, attributeFilter: ['class'], subtree: true });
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
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce), (max-width: 767px)');
    const modeButtons = [...modes.querySelectorAll('.mode-btn')];
    const submit = layout.querySelector('[data-action="submit-translate"]');
    const answer = layout.querySelector('[data-action="show-translate-answer"]');
    const hint = document.createElement('span');
    hint.className = 'beta-translation-hint';
    hint.textContent = '写完按 Enter 落笔，右页查看批注';
    submit.before(hint);
    submit.setAttribute('aria-keyshortcuts', 'Enter');
    answer.title = '翻看参考译文';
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
      const paper = [...layout.querySelectorAll('.main-area .beta-paginated-paper')].find(el => el.offsetWidth > layout.clientWidth * .65);
      if (paper) {
        const face = document.createElement('div');
        face.className = 'book-turn-copy';
        face.inert = true;
        const copy = paper.cloneNode(true);
        const box = paper.getBoundingClientRect(), bounds = turn.getBoundingClientRect();
        const backwards = direction === 'back';
        for (const el of [copy,...copy.querySelectorAll('[id],[name]')]) {
          el.removeAttribute('id');
          el.removeAttribute('name');
        }
        face.style.cssText = 'position:absolute;inset:0;overflow:hidden;backface-visibility:hidden;pointer-events:none;';
        copy.style.position = 'absolute';
        copy.style.top = (box.top-bounds.top)+'px';
        copy.style.left = (box.left-bounds.left+(backwards ? bounds.width : 0))+'px';
        copy.style.cssText += ';width:'+paper.clientWidth+'px;height:'+paper.clientHeight+'px;flex:none;column-count:2;column-gap:'+getComputedStyle(paper).columnGap+';column-fill:auto;overflow:hidden;display:block';
        face.append(copy);
        leaf.append(face);
        copy.scrollLeft = paper.scrollLeft;
        const reverse = face.cloneNode(true);
        reverse.className = 'book-turn-verso';
        reverse.firstChild.style.left = (box.left-bounds.left+(backwards ? 0 : bounds.width))+'px';
        leaf.append(reverse);
        const stride = paper.clientWidth + parseFloat(getComputedStyle(paper).columnGap);
        reverse.firstChild.scrollLeft = paper.scrollLeft + (backwards ? -stride : stride);
      }
      return leaf;
    }

    function bindPageCorner(button, step) {
      let suppressClick = false;
      button.addEventListener('click', event => {
        if ((!suppressClick || event.detail === 0) && !turnWithinChapter(step)) modeButtons[previous + step]?.click();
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
          drag = { committing: true };
          const within = turnWithinChapter(step);
          drag = undefined;
          if (within) return;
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

    function turnWithinChapter(step) {
      const index = step > 0 ? 1 : 0;
      for (const nav of layout.querySelectorAll('.main-area .beta-reading-folios')) {
        const control = nav.querySelectorAll('button')[index];
        if (!control || control.disabled || !control.getClientRects().length) continue;
        control.click();
        return true;
      }
      return false;
    }

    document.addEventListener('keydown', event => {
      if (preferences.layout !== 'book' || event.defaultPrevented || event.isComposing ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          !['ArrowLeft','ArrowRight'].includes(event.key) ||
          event.target.closest('input,textarea,select,[contenteditable],audio,video,[role="slider"],.sidebar,.side-panel') ||
          document.querySelector('dialog[open], .modal-overlay, .home-open, .beta-world-open, .sidebar.open') ||
          !layout.getClientRects().length) return;
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      if (!turnWithinChapter(step)) modeButtons[previous + step]?.click();
    });
    layout.addEventListener('beta-page-turn', event => {
      if (reducedMotion.matches || drag) return;
      const leaf = startTurn(event.detail > 0 ? 'forward' : 'back');
      leaf.onanimationend = e => { if (e.animationName === 'beta-leaf-turn') leaf.remove(); };
    });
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
      updateOptionsLeaf();
      back.disabled = active < 1;
      forward.disabled = active < 0 || active === modeButtons.length - 1;
      layout.dataset.chapter = modeButtons[active]?.dataset.mode || '';
      if (active !== previous) {
        delete layout.dataset.reply;
        layout.classList.remove('beta-tools-open');
        layout.querySelector('.beta-desk-quill')?.setAttribute('aria-expanded', 'false');
        if (active !== draggedChapter) {
          turn.replaceChildren();
          if (active >= 0 && previous >= 0 && preferences.layout === 'book' && !reducedMotion.matches) {
            const leaf = startTurn(active > previous ? 'forward' : 'back');
            leaf.onanimationend = e => { if (e.animationName === 'beta-leaf-turn') leaf.remove(); };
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
        if (modes.parentNode !== layout) layout.append(modes);
      } else {
        layout.classList.remove('beta-tools-open');
        layout.querySelector('.beta-desk-quill')?.setAttribute('aria-expanded', 'false');
        if (modes.previousSibling !== originalPosition) originalPosition.after(modes);
      }
      if (preferences.layout === 'book') {
        if (gameTabs.parentNode !== exerciseIndex) exerciseIndex.append(gameTabs);
        updateGameTabOverflow();
        foldBankPickers(gameArea);
        bindInline();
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
      updateOptionsLeaf();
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
    home.querySelector('.home-logo')?.setAttribute('aria-hidden', 'true');
    if (document.readyState === 'complete') bindBookPages(home);
    else document.addEventListener('DOMContentLoaded', () => bindBookPages(home), { once: true });
    addBookBinding(layout);
    layout.insertAdjacentHTML('afterbegin', '<div class="beta-book-resting-leaf" aria-hidden="true">' + bookIcon('compass') + '</div>');
    for (const icon of home.querySelectorAll('.home-card .home-ico')) {
      const mode = icon.closest('[data-mode]')?.dataset.mode;
      const name = mode ? modeIcons[mode] : null;
      if (name) icon.insertAdjacentHTML('beforeend', bookIcon(name));
    }
    initBookNavigation(layout);
    initReadingFolios();
    initExerciseFolios();
    initChatFolios();
    initWritingFolios();
    initDictionaryFolios();
    initDesk(layout, sidebar);
    initWorldPortal(layout);
    bindMagicInteractions();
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
