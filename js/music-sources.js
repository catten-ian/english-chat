
/* Custom music sources are stored in this browser. Local audio is read through
   the user's file handles or file picker and is never sent through the API. */
const musicSources = (() => {
  'use strict';

  const sources = new Map();
  const audioFile = /\.(?:mp3|m4a|ogg|oga|wav|webm|flac|opus|aac|aiff?|mp4)$/i;
  const selectionKey = 'ai_en_music_source';
  let selected = 'all';
  try { selected = localStorage.getItem(selectionKey) || 'all'; } catch (_) {}
  let database;
  let initialized;
  let notice = '';

  function storage(mode, operation) {
    database ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('ai-english-music', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('sources', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Music source database is blocked'));
    });
    return database.then(db => new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction('sources', mode);
        const request = operation(transaction.objectStore('sources'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      } catch (error) { reject(error); }
    }));
  }

  function track(source, file, relativePath) {
    return {
      file: 'local:' + source.id + ':' + relativePath,
      name: relativePath.split('/').at(-1).replace(audioFile, ''),
      relativePath,
      source: source.id,
      localFile: file.kind === 'file' ? () => file.getFile() : () => file
    };
  }

  async function scan(source) {
    const tracks = [];
    const folders = [[source.handle, '']];
    while (folders.length) {
      const [folder, prefix] = folders.pop();
      for await (const entry of folder.values()) {
        const path = prefix + entry.name;
        if (entry.kind === 'directory') folders.push([entry, path + '/']);
        else if (audioFile.test(entry.name)) tracks.push(track(source, entry, path));
      }
    }
    source.tracks = tracks.sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-CN', { numeric: true }));
    source.locked = false;
  }

  function directUrl(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('请输入 HTTPS 音频直链。');
    url.hash = '';
    return url;
  }

  function finishChange(message) {
    if (message) notice = message;
    musicRebuildLibrary();
  }

  function setSource(id) {
    selected = id;
    try { localStorage.setItem(selectionKey, id); } catch (_) {}
  }

  async function init() {
    initialized ||= (async () => {
      let saved;
      try {
        saved = await storage('readonly', store => store.getAll());
      } catch (_) {
        notice ||= '浏览器无法保存音乐来源，本次打开期间仍可播放。';
        return;
      }
      await Promise.all(saved.map(async source => {
        sources.set(source.id, source);
        if (!source.handle) return;
        source.locked = true;
        try {
          if (await source.handle.queryPermission({ mode: 'read' }) === 'granted') await scan(source);
        } catch (_) {}
      }));
      if (selected !== 'all' && selected !== 'builtin' && !sources.has(selected)) setSource('all');
    })();
    await initialized;
  }

  async function save(source, message) {
    if (!source.temporary) {
      const { tracks, locked, ...record } = source;
      try { await storage('readwrite', store => store.put(record)); }
      catch (_) {
        source.temporary = true;
        message += ' 浏览器未能保存此来源，刷新后需重新添加。';
      }
    }
    sources.set(source.id, source);
    setSource(source.id);
    musicUseAllTracks();
    finishChange(message);
  }

  async function pickFolder(root) {
    if (typeof window.showDirectoryPicker !== 'function') {
      root.querySelector('[data-music-folder]').click();
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'english-music', mode: 'read', startIn: 'music' });
      await init();
      let source;
      for (const previous of sources.values()) {
        if (previous.handle && await handle.isSameEntry(previous.handle)) {
          source = { ...previous, handle };
          break;
        }
      }
      source ||= { id: crypto.randomUUID(), name: handle.name, kind: 'folder', handle };
      await scan(source);
      if (!source.tracks.length) return showNotice('此文件夹没有可识别的音频文件。');
      await save(source, '已添加 ' + source.tracks.length + ' 首本地曲目。');
    } catch (error) {
      if (error.name !== 'AbortError') {
        showNotice('浏览器未能打开文件夹。可使用下方的“导入文件夹”或“选音频文件”。');
        root.querySelector('[data-music-import]').hidden = false;
      }
    }
  }

  async function importFiles(input, folder) {
    const files = Array.from(input.files);
    input.value = '';
    if (!files.length) return;
    await init();
    const name = (folder && files[0].webkitRelativePath.split('/')[0]) || '本地文件';
    const source = { id: crypto.randomUUID(), name, kind: 'folder', temporary: true };
    source.tracks = files.filter(file => audioFile.test(file.name) || file.type.startsWith('audio/'))
      .map(file => track(source, file, file.webkitRelativePath.split('/').slice(1).join('/') || file.name));
    source.tracks.sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-CN', { numeric: true }));
    if (!source.tracks.length) return showNotice('没有可识别的音频文件。');
    await save(source, '已导入 ' + source.tracks.length + ' 首本地曲目，本次页面有效。');
  }

  async function addLink(root) {
    const input = root.querySelector('[data-music-url]');
    const title = root.querySelector('[data-music-name]');
    let url;
    try { url = directUrl(input.value.trim()); }
    catch (_) { return showNotice('请输入可直接播放的 HTTPS 音频地址。'); }
    await init();
    const existing = [...sources.values()].find(source => source.url === url.href);
    if (existing) {
      setSource(existing.id);
      musicUseAllTracks();
      return finishChange('已切换到此音频链接。');
    }
    const filename = url.pathname.split('/').filter(Boolean).at(-1) || url.hostname;
    let name = filename;
    try { name = decodeURIComponent(filename); } catch (_) {}
    const source = { id: crypto.randomUUID(), kind: 'link', name: title.value.trim() || name.replace(audioFile, ''), url: url.href };
    await save(source, '已加入音频链接。选择曲目即可播放。');
    input.value = '';
    title.value = '';
  }

  async function manage(action, id) {
    const source = sources.get(id);
    if (!source) return;
    try {
      if (action === 'remove') {
        if (!source.temporary) await storage('readwrite', store => store.delete(id));
        sources.delete(id);
        if (selected === id) setSource('all');
        finishChange('已移除此来源。');
      } else if (source.handle) {
        const permission = source.locked ? await source.handle.requestPermission({ mode: 'read' }) : 'granted';
        if (permission !== 'granted') return showNotice('请授权读取此文件夹，或重新添加来源。');
        await scan(source);
        finishChange('已刷新 ' + source.tracks.length + ' 首曲目。');
      }
    } catch (_) {
      showNotice(action === 'remove' ? '无法移除来源，请重试。' : '文件夹不可读，请重新添加来源。');
    }
  }

  function choose(id) {
    if (id !== 'all' && id !== 'builtin' && !sources.has(id)) return;
    if (selected === id) return;
    setSource(id);
    musicRebuildLibrary();
  }

  function picker(id) {
    return '<label class="music-source-picker"><span>音乐来源</span><select id="' + id +
      '" data-action="music-set-source"></select></label>';
  }

  function markup() {
    return picker('setMusicSource') +
      '<details id="setMusicSources" class="music-sources"><summary>添加或管理来源</summary>' +
      '<div class="music-source-buttons">' +
        '<button type="button" class="a-btn small" data-music-command="folder">添加本地文件夹</button>' +
        '<button type="button" class="a-btn small" data-music-command="import" data-music-import hidden>导入文件夹</button>' +
        '<button type="button" class="a-btn small" data-music-command="files">选音频文件</button>' +
        '<input type="file" data-music-folder webkitdirectory multiple hidden>' +
        '<input type="file" data-music-files accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac,.webm" multiple hidden>' +
      '</div><p>本地文件由浏览器直接播放。支持目录授权的浏览器可以记住文件夹。</p>' +
      '<div class="music-source-link">' +
        '<label>音频直链<input type="url" data-music-url inputmode="url" maxlength="4096" placeholder="https://…"></label>' +
        '<label>曲目名称（可选）<input type="text" data-music-name maxlength="120"></label>' +
        '<button type="button" class="a-btn small" data-music-command="link">添加链接</button>' +
      '</div><ul data-music-entries class="music-source-entries"></ul><p data-music-notice role="status"></p></details>';
  }

  function showNotice(message) {
    notice = message;
    const status = document.querySelector('[data-music-notice]');
    if (status) status.textContent = notice;
  }

  function render() {
    for (const id of ['setMusicSource', 'musicPopSource']) {
      const select = document.getElementById(id);
      if (!select) continue;
      select.replaceChildren(new Option('全部来源', 'all'), new Option('站点音乐', 'builtin'),
        ...[...sources.values()].map(source => new Option(source.name + (source.locked ? '（需授权）' : ''), source.id)));
      select.value = selected;
    }
    const entries = document.querySelector('[data-music-entries]');
    if (entries) {
      entries.innerHTML = [...sources.values()].map(source => {
        const detail = source.kind === 'link' ? '音频直链' : source.locked ? '需要重新授权' :
          (source.tracks?.length || 0) + ' 首' + (source.temporary ? ' · 本次页面有效' : '');
        const button = (command, label) => '<button type="button" class="a-btn small" data-music-command="' + command +
          '" data-id="' + esc(source.id) + '" aria-label="' + esc(label + ' ' + source.name) + '">' + label + '</button>';
        return '<li><span><strong>' + esc(source.name) + '</strong><small>' + detail + '</small></span>' +
          (source.handle ? button('refresh', source.locked ? '授权' : '刷新') : '') + button('remove', '移除') + '</li>';
      }).join('');
      entries.hidden = !sources.size;
    }
    showNotice(notice);
  }

  function bind() {
    const root = document.getElementById('setMusicSources');
    if (!root) return;
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-music-command]');
      if (!button) return;
      const action = button.dataset.musicCommand;
      if (action === 'folder') void pickFolder(root);
      else if (action === 'files' || action === 'import') root.querySelector(action === 'files' ? '[data-music-files]' : '[data-music-folder]').click();
      else if (action === 'link') void addLink(root);
      else void manage(action, button.dataset.id);
    });
    root.querySelector('[data-music-folder]').addEventListener('change', event => void importFiles(event.target, true));
    root.querySelector('[data-music-files]').addEventListener('change', event => void importFiles(event.target, false));
    root.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !event.target.matches('[data-music-url],[data-music-name]')) return;
      event.preventDefault();
      event.stopPropagation();
      void addLink(root);
    });
    render();
  }

  function items() {
    return [...sources.values()].flatMap(source => source.kind === 'link'
      ? [{ file: 'link:' + source.id, name: source.name, source: source.id, url: source.url }]
      : source.locked ? [] : (source.tracks || []));
  }

  return { init, items, choose, picker, markup, bind, render,
    includes: item => selected === 'all' || selected === (item.source || 'builtin') };
})();

