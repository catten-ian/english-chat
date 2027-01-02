/* ============================================================
   AI 英语对话教练 — 设置面板、AnkiConnect 检测、登出、改密、头像、角色卡、斜杠命令
   由 js/app.js 拆分而来（原 4343-5141 行）。
   注意：这些脚本按 index.html 中的顺序加载，顺序不可调整
   （存在顶层 IIFE / 事件绑定 / const 声明的执行顺序依赖）。
============================================================ */
/* ---------- Settings Panel ---------- */
function getSavedCharacters() {
  const v = getSetting('characters', null) || [];
  // 合并内置角色与用户自定义角色
  const builtins = CHARACTERS.map(c => c.id);
  const customs = (Array.isArray(v) ? v : []).filter(c => c && c.id && !builtins.includes(c.id));
  return [...CHARACTERS, ...customs];
}
function settingsVersionSwitchMarkup() {
  const requested = new URLSearchParams(location.search).get('version') || location.pathname?.match(/^\/english-(beta|dev)\//)?.[1];
  const current = requested === 'dev' || requested === 'old' ? requested : requested && requested.startsWith('beta') ? 'beta' : 'stable';
  const versions = [
    ['dev', 'DEV', '/english/?version=dev'],
    ['beta', 'BETA', '/english/?version=beta'],
    ['stable', 'STABLE', '/english/?version=stable'],
    ['old', 'OLD', '/english/?version=old']
  ];
  return `<div data-section="version-switch" style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)">
    <div style="font-size:14px;font-weight:600;margin-bottom:8px">🧭 版本切换</div>
    <nav aria-label="版本切换" style="display:flex;gap:6px;padding:4px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">
      ${versions.map(([id, label, href]) => `<a href="${href}"${id === current ? ' aria-current="page"' : ''} style="flex:1;text-align:center;padding:7px 5px;border-radius:5px;text-decoration:none;font-size:12px;font-weight:600;color:${id === current ? '#fff' : 'var(--text)'};background:${id === current ? 'var(--primary)' : 'transparent'}">${label}</a>`).join('')}
    </nav>
  </div>`;
}
let settingsSpeakingMicTest = null;

function stopSpeakingSettingsMicTest(message = '尚未试音') {
  if (settingsSpeakingMicTest?.frame) cancelAnimationFrame(settingsSpeakingMicTest.frame);
  settingsSpeakingMicTest?.stream?.getTracks().forEach(track => track.stop());
  void settingsSpeakingMicTest?.context?.close?.().catch(() => {});
  settingsSpeakingMicTest = null;
  const status = document.getElementById('speakingSettingsMicStatus');
  if (status) status.textContent = message;
}

async function initSpeakingSettings(modal, targetSection = '') {
  const deviceSelect = modal.querySelector('#setSpeakingInputDevice');
  const storedDevice = String(getSetting('speakingInputDevice', '') || '');
  if (deviceSelect && navigator.mediaDevices?.enumerateDevices) {
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'audioinput');
      if (!deviceSelect.isConnected) return;
      devices.forEach((device, index) => {
        if (!device.deviceId) return;
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.textContent = device.label || '麦克风 ' + (index + 1);
        option.selected = device.deviceId === storedDevice;
        deviceSelect.appendChild(option);
      });
      deviceSelect.value = devices.some(device => device.deviceId === storedDevice) ? storedDevice : '';
    } catch (_) { /* Permission is requested only after the user starts the mic test. */ }
  }
  for (const [id, outputId] of [['setSpeakingRecordingVolume', 'setSpeakingRecordingVolumeValue'], ['setSpeakingPlaybackVolume', 'setSpeakingPlaybackVolumeValue']]) {
    const input = modal.querySelector('#' + id);
    const output = modal.querySelector('#' + outputId);
    input?.addEventListener('input', () => { if (output) output.value = input.value + '%'; });
  }
  const observer = new MutationObserver(() => {
    if (!modal.isConnected) { observer.disconnect(); stopSpeakingSettingsMicTest(); }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  if (targetSection) {
    const target = modal.querySelector('[data-section="' + CSS.escape(targetSection) + '"]');
    const details = target?.closest('details.settings-section');
    if (details) {
      details.dataset.requested = 'true';
      details.open = true;
    }
    setTimeout(() => target?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  }
}

async function toggleSpeakingSettingsMicTest() {
  if (settingsSpeakingMicTest) {
    stopSpeakingSettingsMicTest();
    const runningButton = document.querySelector('[data-action="speaking-settings-mic-test"]');
    if (runningButton) runningButton.textContent = '试音麦克风';
    return;
  }
  const status = document.getElementById('speakingSettingsMicStatus');
  const canvas = document.getElementById('speakingSettingsMicMeter');
  const deviceSelect = document.getElementById('setSpeakingInputDevice');
  const button = document.querySelector('[data-action="speaking-settings-mic-test"]');
  if (!navigator.mediaDevices?.getUserMedia || !canvas) {
    if (status) status.textContent = '当前浏览器不支持麦克风试音';
    return;
  }
  try {
    if (status) status.textContent = '正在请求麦克风权限…';
    const deviceId = String(document.getElementById('setSpeakingInputDevice')?.value || '');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('当前浏览器不支持音频分析');
    const context = new AudioCtx();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    context.createMediaStreamSource(stream).connect(analyser);
    settingsSpeakingMicTest = { stream, context, analyser, frame: 0 };
    if (deviceSelect?.isConnected) {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'audioinput');
      const selectedDevice = deviceSelect.value;
      deviceSelect.innerHTML = '<option value="">系统默认麦克风</option>';
      devices.forEach((device, index) => {
        if (!device.deviceId) return;
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.textContent = device.label || '麦克风 ' + (index + 1);
        deviceSelect.appendChild(option);
      });
      deviceSelect.value = devices.some(device => device.deviceId === selectedDevice) ? selectedDevice : '';
    }
    if (status) status.textContent = '请对着麦克风说话；10 秒后自动结束';
    if (button) button.textContent = '停止试音';
    const ctx = canvas.getContext('2d');
    const draw = () => {
      if (!settingsSpeakingMicTest) return;
      const width = canvas.width, height = canvas.height;
      const bytes = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(bytes);
      ctx.clearRect(0, 0, width, height);
      ctx.beginPath();
      for (let i = 0; i < bytes.length; i++) {
        const x = i / (bytes.length - 1) * width;
        const y = (bytes[i] / 255) * height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#4386c6';
      ctx.lineWidth = 2;
      ctx.stroke();
      settingsSpeakingMicTest.frame = requestAnimationFrame(draw);
    };
    draw();
    setTimeout(() => { if (settingsSpeakingMicTest?.stream === stream) { stopSpeakingSettingsMicTest('试音结束'); if (button?.isConnected) button.textContent = '试音麦克风'; } }, 10000);
  } catch (error) {
    stopSpeakingSettingsMicTest(error.name === 'NotAllowedError' ? '请在浏览器中允许麦克风权限' : (error.message || '麦克风不可用'));
    if (button) button.textContent = '试音麦克风';
  }
}

function openSettings(targetSection = '') {
  // Remove all stuck overlays/modals first
  removeAllModals();
  const old = document.getElementById('settingsModal');
  if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'settingsTitle');
  const modal = document.createElement('div');
  modal.id = 'settingsModal';
  modal.className = 'modal-card';
  modal.style.maxWidth = '560px';
  modal.style.padding = '0';
  const isAnki = getSetting('ankiAutoAdd', false);
  const isAuto = getSetting('autoRead', false);
  const isStream = getSetting('streamChat', true);
  const isStrategist = getSetting('strategistEnabled', true);
  const isExecutor = getSetting('executorEnabled', true);
  const isMusic = musicEnabled();
  const isMusicAutoNext = musicAutoNext();
  const musicVol = Math.max(0, Math.min(100, parseInt(localStorage.getItem('ai_en_music_vol') || '60', 10)));
  const isTtsDuck = getSetting('ttsDuckMusic', true) !== false;
  const ttsDuckRatio = Math.max(0, Math.min(100, parseInt(getSetting('ttsDuckRatio', 20), 10) || 0));
  const avatar = getSetting('avatar', '');
  const activeChar = getActiveCharacterId();
  const saveChars = getSavedCharacters();
  const charOptions = saveChars.map(c =>
    `<div role="button" tabindex="0" class="char-option ${c.id === activeChar ? 'active' : ''}" data-action="settings-select-char" data-arg1="${esc(c.id)}">
       <span class="char-flag">${esc(c.avatar || '🤖')}</span>
       <div class="char-info"><strong>${esc(c.name || c.fullName || c.id)}</strong><small>${esc(c.city || '')} · ${esc((c.interests || []).slice(0,2).join(', '))}</small></div>
     </div>`).join('');
  const strategistHistory = getSetting('strategistInstructions', []);
  const strategistItems = Array.isArray(strategistHistory) ? strategistHistory : [];
  const strategistHTML = strategistItems.length
    ? '<div id="strategistHistory" style="max-height:140px;overflow-y:auto;margin-top:6px">' + strategistItems.map((it, i) =>
        `<div style="display:flex;align-items:flex-start;gap:8px;padding:6px 8px;background:var(--bg);border-radius:8px;margin-bottom:6px;font-size:12px">
           <span style="flex:1;word-break:break-all">${esc(it.text)}</span>
           ${it.permanent ? '<span style="color:var(--amber);flex-shrink:0">📌 常驻</span>' : ''}
           <span style="color:var(--text2);flex-shrink:0;font-size:11px">${esc((it.time || '').slice(5, 16))}</span>
           <button data-action="delete-strategist-instruction" data-arg1="${i}" style="border:none;background:none;color:var(--text2);cursor:pointer;font-size:13px;flex-shrink:0" title="删除">×</button>
         </div>`).join('') + '</div>'
    : '<div class="empty" style="padding:8px 0;font-size:12px">暂无指令</div>';
  modal.innerHTML = `<div class="modal-header"><h3 id="settingsTitle">⚙️ 设置</h3><button class="modal-close" data-action="close-overlay" aria-label="关闭">×</button></div>
    <div class="modal-body">
    ${settingsVersionSwitchMarkup()}
    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="account">
      <div style="font-size:14px;font-weight:600;margin-bottom:10px">👤 账户</div>
      <div id="giftQuotaStatus" role="status" style="font-size:12px;margin-bottom:8px">正在读取赠送额度...</div>
      <button id="adminEntry" type="button" class="a-btn" data-action="open-admin" style="display:none" hidden>管理后台</button>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
        <div id="avatarPreview" style="width:52px;height:52px;border-radius:50%;background:var(--primary-bg);display:flex;align-items:center;justify-content:center;font-size:26px;overflow:hidden;border:1px solid var(--border)">${avatar ? '<img src="' + esc(avatar) + '" style="width:100%;height:100%;object-fit:cover">' : '👤'}</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          <span style="font-size:13px">当前账户：<strong>${esc(currentUser() || '')}</strong></span>
          <button data-action="click-avatar-file" style="padding:5px 12px;border-radius:6px;border:1px solid var(--border);background:#fff;font-size:12px;cursor:pointer">🖼️ 上传头像</button>
          <input type="file" id="avatarFile" accept="image/*" style="display:none" data-action="upload-avatar">
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-direction:column">
        <input id="setOldPw" type="password" placeholder="原密码" autocomplete="current-password" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
        <input id="setNewPw" type="password" placeholder="新密码（至少 4 位）" autocomplete="new-password" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
        <button data-action="change-password" style="padding:6px 14px;border-radius:6px;border:none;background:var(--amber);color:#fff;font-size:12px;cursor:pointer;align-self:flex-start">🔑 修改密码</button>
        <div id="pwMsg" style="font-size:12px;color:var(--green);min-height:16px"></div>
        <button data-action="delete-account" style="padding:6px 14px;border-radius:6px;border:1px solid #ef4444;background:#fff;color:#dc2626;font-size:12px;cursor:pointer;align-self:flex-start">🗑️ 删除账户</button>
      </div>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="help">
      <div style="font-size:14px;font-weight:600;margin-bottom:8px">❓ 帮助与反馈</div>
      <a href="help.html" class="settings-help-link">📘 打开帮助文档</a>
      <button data-action="open-feedback" class="settings-help-link" style="margin-left:6px;cursor:pointer">💬 提交反馈</button>
      <button data-action="export-debug" class="settings-help-link">导出调试快照</button>
    </div>

    <div class="settings-about" data-section="about">
      <div class="settings-about-heading">
        <span class="settings-about-mark" aria-hidden="true">EN</span>
        <div><div class="settings-about-title">AI 英语对话教练</div><div class="settings-about-subtitle">让英语练习融入每天的学习</div></div>
        <span class="settings-about-version">${new URLSearchParams(location.search).get('version')?.startsWith('beta') ? 'BETA' : '学习平台'}</span>
      </div>
      <section class="settings-about-block" aria-labelledby="settingsAboutUsTitle">
        <h4 id="settingsAboutUsTitle">关于我们</h4>
        <p>这是一个面向英语学习者的综合练习平台，围绕真实表达、持续练习和及时反馈，帮助你把英语学得更会用、记得更牢。</p>
      </section>
      <section class="settings-about-block" aria-labelledby="settingsAboutSoftwareTitle">
        <h4 id="settingsAboutSoftwareTitle">软件说明</h4>
        <p>平台提供 AI 对话、阅读与听说练习、翻译和写作反馈、词汇管理，以及基于 FSRS 的网页复习。你可以按需选择学习模块；账户数据和偏好会随登录账户同步，浏览器也会保留必要的本地缓存。</p>
        <a href="help.html" target="_blank" rel="noopener" class="settings-help-link">查看完整使用指南 ↗</a>
      </section>
      <section class="settings-about-block" aria-labelledby="settingsAboutChangelogTitle">
        <h4 id="settingsAboutChangelogTitle">更新日志</h4>
        <ul class="settings-about-changelog">
          <li><time datetime="2026-12-26">2026 年 12 月 26 日</time><span>Beta：Fluent 2 浅色登录、注册和经典首页上线，增加今日计划、AI 导师快捷入口及卡片用时预估。各学习页面改善窄屏排版和键盘操作。手机存储接近上限时优先保留最新草稿和学习记录。</span></li>
          <li><time datetime="2026-12-16">2026 年 12 月 16 日</time><span>改进 AI 服务异常时的备用提供商调用。</span></li>
          <li><time datetime="2026-12-12">2026 年 12 月 12 日</time><span>完善上海高考听说全真模拟的题型阶段、计时、评分和报告回看。</span></li>
          <li><time datetime="2026-12-12">2026 年 12 月 12 日</time><span>优化口语练习控制与可恢复作答流程，并让模拟考试报告关联练习记录。</span></li>
        </ul>
      </section>
      <div class="settings-about-footer">感谢你使用 AI 英语对话教练。欢迎通过「帮助与反馈」告诉我们你的想法。</div>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="characters">
      <div style="font-size:14px;font-weight:600;margin-bottom:10px">🎭 角色卡</div>
      <div style="display:flex;flex-direction:column;gap:6px">${charOptions}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:8px">
        <button data-action="choose-tavern-card" type="button" class="a-btn small">📥 导入 Tavern 角色卡</button>
        <input id="tavernCardFile" type="file" accept=".json,.png,application/json,image/png" data-action="import-tavern-card" style="display:none">
        <small style="color:var(--text2)">支持 V1/V2 JSON 和 PNG</small>
      </div>
      <button data-action="prompt-new-character" style="margin-top:8px;padding:6px 14px;border-radius:6px;border:1px dashed var(--primary);background:#fff;color:var(--primary);font-size:12px;cursor:pointer">＋ 新建角色</button>
      ${typeof chatModeMarkup === 'function' ? chatModeMarkup() : ''}
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="chat">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🧭 聊天偏好</div>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <input type="checkbox" id="setAnki" ${isAnki ? 'checked' : ''} style="width:17px;height:17px">
        <span style="font-size:14px">📚 自动添加到 Anki</span>
      </label>
      <div id="ankiDetail" style="display:${isAnki ? 'block' : 'none'};margin-left:26px;font-size:12px;color:var(--text2);padding:4px 0 6px">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiVocab" ${getSetting('ankiAutoVocab', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 生词</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiCorr" ${getSetting('ankiAutoCorr', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 纠错</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiExt" ${getSetting('ankiAutoExt', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 拓展知识</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiWeak" ${getSetting('ankiAutoWeak', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 薄弱点自动出题</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiAutoSync" ${getSetting('ankiAutoSync', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 自动同步复习数据（每次对话后）</label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:3px 0"><input type="checkbox" id="setAnkiAudio" ${getSetting('ankiAutoAudio', false) ? 'checked' : ''} style="width:15px;height:15px"> 🎵 生词卡片附带发音（ElevenLabs TTS）</label>
      </div>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <input type="checkbox" id="setAutoRead" ${isAuto ? 'checked' : ''} style="width:17px;height:17px">
        <span style="font-size:14px">🔊 自动朗读回复</span>
      </label>
      <div style="margin:4px 0 8px 26px;padding:8px 10px;background:var(--bg);border-radius:8px;font-size:12px;color:var(--text2)">
        TTS 语音、音量与背景音乐压低方式可在下方“背景音乐 / TTS”区域单独设置。
      </div>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <input type="checkbox" id="setStream" ${isStream ? 'checked' : ''} style="width:17px;height:17px">
        <span style="font-size:14px">⚡ 流式输出回复</span>
      </label>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <input type="checkbox" id="setStrategist" ${isStrategist ? 'checked' : ''} style="width:17px;height:17px">
        <span style="font-size:14px">🧠 策略师（回复前分析风格与意图）</span>
      </label>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <input type="checkbox" id="setExecutor" ${isExecutor ? 'checked' : ''} style="width:17px;height:17px">
        <span style="font-size:14px">🔎 执行者（需要时联网搜索）</span>
      </label>
      <label style="display:flex;align-items:center;gap:10px;cursor:pointer;padding:6px 0">
        <span style="font-size:14px">🔤 查词服务</span>
        <select id="setDictProvider" style="margin-left:auto;padding:5px 8px;border:1px solid var(--border);border-radius:6px">
          <option value="ai" ${getSetting('dictProvider', 'ai') === 'ai' ? 'selected' : ''}>AI 词典</option>
          <option value="dictionary" ${getSetting('dictProvider', 'ai') === 'dictionary' ? 'selected' : ''}>在线词典</option>
        </select>
      </label>
    </div>
    <div data-section="vocabulary">
      <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;padding:8px 0;font-size:14px;line-height:1.6">
        <input type="checkbox" id="setVocabAutoLemma" style="width:17px;height:17px;flex:none;margin-top:3px" ${getSetting('vocabAutoLemma', true) === false ? '' : 'checked'}>
        <span>加入生词本时自动还原原形<br><small>例如 cuts down → cut down，interesting 保持原样。手动添加、编辑和导入保留原文。</small></span>
      </label>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="music">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div style="font-size:14px;font-weight:600">🎵 背景音乐</div>
        <span id="setMusicStatus" style="font-size:11px;color:var(--text2)">${musicItems.length ? musicItems.length + ' 首曲目' : '正在读取 music/ 目录…'}</span>
      </div>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin-bottom:8px">
        <input type="checkbox" id="setMusicEnabled" ${isMusic ? 'checked' : ''} style="width:16px;height:16px"> 启用顶部音乐按钮
      </label>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin-bottom:8px">
        <input type="checkbox" id="setMusicAutoNext" ${isMusicAutoNext ? 'checked' : ''} style="width:16px;height:16px"> 播放结束自动切换下一首
      </label>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px;margin:8px 0">
        <span style="white-space:nowrap">听歌清单</span>
        <select id="setMusicFilter" data-action="music-set-filter" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px">
          <option value="all" ${musicFilter() === 'all' ? 'selected' : ''}>全部曲目</option>
          <option value="focus" ${musicFilter() === 'focus' ? 'selected' : ''}>无歌词专注</option>
          <option value="favorites" ${musicFilter() === 'favorites' ? 'selected' : ''}>我的收藏</option>
        </select>
      </label>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:var(--text2);line-height:1.5;margin:0 0 8px">
        <span>收藏和“不再推荐”只影响你的账户；专注清单只收录明确标注为纯音乐或伴奏的曲目。</span>
        <button type="button" id="setMusicRestoreHidden" data-action="music-restore-hidden" class="a-btn small" ${((musicLibraryPrefs().hidden || []).length ? '' : 'hidden')}>恢复推荐</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span style="font-size:12px;white-space:nowrap">播放模式</span>
        <button type="button" class="a-btn small" id="setMusicModeBtn" data-action="music-cycle-mode" style="flex:1" title="循环切换：列表循环 / 单曲循环 / 随机播放">${musicModeLabel()}</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span style="font-size:12px;white-space:nowrap">当前曲目</span>
        <select id="setMusicTrack" data-action="settings-music-select" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">${musicSettingsOptions()}</select>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span id="setMusicTime" style="font-size:11px;color:var(--text2);width:34px;text-align:right;font-variant-numeric:tabular-nums">0:00</span>
        <input type="range" id="setMusicSeek" min="0" max="100" step="0.1" value="0" data-action="music-seek" style="flex:1;accent-color:var(--primary)" aria-label="播放进度" title="拖动跳转">
        <span id="setMusicDur" style="font-size:11px;color:var(--text2);width:34px;font-variant-numeric:tabular-nums">--:--</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <span style="font-size:12px;white-space:nowrap">音量</span>
        <input type="range" id="setMusicVol" min="0" max="100" step="1" value="${musicVol}" data-action="set-music-vol" style="flex:1;accent-color:var(--primary)" aria-label="音量滑块">
        <input type="number" id="setMusicVolNum" min="0" max="100" step="1" value="${musicVol}" data-action="set-music-vol" style="width:48px;box-sizing:border-box;padding:4px 4px;border:1px solid var(--border);border-radius:6px;font-size:12px;outline:none;text-align:center;font-variant-numeric:tabular-nums" aria-label="音量百分比（0-100）">
        <span style="font-size:12px;color:var(--text2)">%</span>
      </div>
      <div style="display:flex;gap:8px">
        <button type="button" class="a-btn small" data-action="music-prev">⏮ 上一首</button>
        <button type="button" class="a-btn primary small" id="setMusicPlayBtn" data-action="settings-music-toggle">${(typeof musicAudio !== 'undefined' && musicAudio && !musicAudio.paused) ? '⏸ 暂停' : '▶ 播放'}</button>
        <button type="button" class="a-btn small" data-action="music-next">下一首 ⏭</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button type="button" class="a-btn small" id="setMusicFavoriteBtn" data-action="music-favorite" aria-pressed="${musicTrackFavorite(musicItems[musicIdx])}">${musicTrackFavorite(musicItems[musicIdx]) ? '♥ 已收藏' : '♡ 收藏'}</button>
        <button type="button" class="a-btn small" id="setMusicHideBtn" data-action="music-hide" aria-pressed="${musicTrackHidden(musicItems[musicIdx])}">${musicTrackHidden(musicItems[musicIdx]) ? '↺ 恢复推荐' : '− 不再推荐'}</button>
      </div>
    </div>
    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="tts">
        <div style="font-size:13px;font-weight:600;margin-bottom:8px">🔊 TTS 设置</div>
        ${renderVoicePicker()}
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin-bottom:8px">
          <input type="checkbox" id="setChatVoiceAutoTts" ${getSetting('chatVoiceAutoEnableTts', true) ? 'checked' : ''}> 进入 Chat 语音模式时自动开启朗读
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px">语音速度
          <input id="setTtsRate" type="range" min="0.6" max="1.4" step="0.05" value="${getSetting('ttsRate', 1)}" style="flex:1">
          <span id="setTtsRateValue" style="width:40px;text-align:right">${Number(getSetting('ttsRate', 1)).toFixed(2)}x</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin-bottom:8px">
          <input type="checkbox" id="setTtsDuck" ${isTtsDuck ? 'checked' : ''} style="width:16px;height:16px"> 朗读（TTS）时自动压低背景音乐
        </label>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <span style="font-size:12px;white-space:nowrap">朗读时音乐</span>
          <input type="range" id="setTtsDuckRatio" min="0" max="100" step="10" value="${ttsDuckRatio}" data-action="set-tts-duck-ratio" style="flex:1;accent-color:var(--primary)">
          <span id="setTtsDuckRatioValue" style="width:44px;text-align:right;font-size:12px;color:var(--text2)">${ttsDuckRatio === 0 ? '暂停' : ttsDuckRatio + '%'}</span>
        </div>
        <div style="font-size:11px;color:var(--text3)">朗读期间背景音乐压到该音量，结束后自动恢复；0 = 朗读时完全暂停音乐。</div>
    </div>
    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="speaking">
      <div style="font-size:13px;font-weight:600;margin-bottom:8px">🎙️ 口语练习与听说模拟</div>
      <div style="font-size:11px;color:var(--text2);line-height:1.5;margin-bottom:8px">练习录音、麦克风及全真模拟考生信息设置。设备和音量偏好会随账户同步。</div>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin:8px 0">
        <input type="checkbox" id="setSpeakingAllowPause" ${getSetting('speakingAllowPause', true) !== false ? 'checked' : ''}>
        口语练习时允许暂停录音
      </label>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;margin:8px 0">
        <input type="checkbox" id="setSpeakingAutoLimit" ${getSetting('speakingAutoLimit', false) ? 'checked' : ''}>
        分项练习默认按原题时限自动结束
      </label>
      <p style="font-size:12px;margin:8px 0">口语评分：讯飞＋驰声双评</p>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px;margin:8px 0">录音设备
        <select id="setSpeakingInputDevice" style="flex:1;min-width:0;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text)"><option value="">系统默认麦克风</option></select>
      </label>
      <div style="display:flex;align-items:center;gap:8px;margin:8px 0">
        <button type="button" class="dict-btn" data-action="speaking-settings-mic-test">试音麦克风</button>
        <canvas id="speakingSettingsMicMeter" width="180" height="20" aria-label="麦克风输入电平" style="flex:1;max-width:220px;height:20px"></canvas>
        <span id="speakingSettingsMicStatus" role="status" style="font-size:11px;color:var(--text2)">尚未试音</span>
      </div>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px;margin:8px 0">录音音量
        <input type="range" id="setSpeakingRecordingVolume" min="0" max="200" step="5" value="${Math.max(0, Math.min(200, Number(getSetting('speakingRecordingVolume', 100)) || 0))}" style="flex:1;accent-color:var(--primary)">
        <output id="setSpeakingRecordingVolumeValue" style="width:38px;text-align:right">${Math.max(0, Math.min(200, Number(getSetting('speakingRecordingVolume', 100)) || 0))}%</output>
      </label>
      <label style="display:flex;align-items:center;gap:8px;font-size:12px;margin:8px 0 12px">回放音量
        <input type="range" id="setSpeakingPlaybackVolume" min="0" max="100" step="5" value="${Math.max(0, Math.min(100, Number(getSetting('speakingPlaybackVolume', 75)) || 0))}" style="flex:1;accent-color:var(--primary)">
        <output id="setSpeakingPlaybackVolumeValue" style="width:38px;text-align:right">${Math.max(0, Math.min(100, Number(getSetting('speakingPlaybackVolume', 75)) || 0))}%</output>
      </label>
      <label style="display:block;font-size:12px;margin:6px 0">模拟考试姓名
        <input id="setSpeakingCandidateName" type="text" maxlength="60" autocomplete="off" value="${esc(String(getSetting('speakingCandidateName', '') || ''))}" placeholder="默认显示：模拟考生" style="width:100%;box-sizing:border-box;padding:7px;margin-top:3px">
      </label>
      <label style="display:block;font-size:12px;margin:6px 0 10px">模拟报名号
        <input id="setSpeakingCandidateNumberId" type="text" maxlength="40" autocomplete="off" value="${esc(String(getSetting('speakingCandidateNumberId', '') || ''))}" placeholder="默认显示：未填写" style="width:100%;box-sizing:border-box;padding:7px;margin-top:3px">
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:13px">
        <input type="checkbox" id="setSpeakingSyncRecordings" ${getSetting('speakingSyncRecordings', true) !== false ? 'checked' : ''}>
        <span>录音同步上传服务器
          <small style="display:block;color:var(--text3);line-height:1.5;margin-top:3px">开启后录音会在后台上传，练习可以继续进行；关闭后录音仅保存在当前浏览器。</small>
        </span>
      </label>
    </div>
    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="quiz">
      <div style="font-size:14px;font-weight:600;margin-bottom:8px">📝 薄弱点出题策略</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:8px">分析发现薄弱点后，AI 自动生成题目推送到 Anki 薄弱点牌组，利用 Anki 的原生排程（FSRS）复习。题组可能在同一道题中考察多个相关薄弱点。</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <span style="font-size:12px;white-space:nowrap">出题时机</span>
        <select id="setQuizStrategy" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
          <option value="instant" ${getSetting('ankiQuizStrategy', 'instant') === 'instant' ? 'selected' : ''}>⚡ 即时（发现即出题）</option>
          <option value="batch" ${getSetting('ankiQuizStrategy', 'instant') === 'batch' ? 'selected' : ''}>📦 积攒（攒够一批再出）</option>
        </select>
      </div>
      <div style="display:flex;gap:12px;margin-bottom:8px">
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;flex:1">
          积攒阈值
          <input type="number" id="setQuizBatchSize" value="${getSetting('ankiQuizBatchSize', 5)}" min="2" max="20" style="width:48px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:12px;outline:none"> 个
        </label>
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;flex:1">
          每薄弱点题数
          <input type="number" id="setQuizPerWp" value="${getSetting('ankiQuizPerWp', 2)}" min="1" max="5" style="width:44px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:12px;outline:none"> 道
        </label>
      </div>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px"><input type="checkbox" id="setQuizMultiWp" ${getSetting('ankiQuizMultiWp', true) === false ? '' : 'checked'} style="width:15px;height:15px"> 尽量一题多薄弱点（多轮 API 强化覆盖）</label>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="reading-practice">
      <div style="font-size:14px;font-weight:600;margin-bottom:8px">📚 阅读练习</div>
      <label>时文来源 <select id="setReadingRssSource">
        <optgroup label="全球新闻">
          <option value="bbc" ${getSetting('readingRssSource', 'bbc') === 'bbc' ? 'selected' : ''}>BBC News · 世界</option>
          <option value="guardian" ${getSetting('readingRssSource', 'bbc') === 'guardian' ? 'selected' : ''}>The Guardian · 世界</option>
          <option value="aljazeera" ${getSetting('readingRssSource', 'bbc') === 'aljazeera' ? 'selected' : ''}>Al Jazeera English</option>
          <option value="dw" ${getSetting('readingRssSource', 'bbc') === 'dw' ? 'selected' : ''}>DW</option>
          <option value="france24" ${getSetting('readingRssSource', 'bbc') === 'france24' ? 'selected' : ''}>France 24</option>
        </optgroup>
        <optgroup label="美国新闻">
          <option value="npr" ${getSetting('readingRssSource', 'bbc') === 'npr' ? 'selected' : ''}>NPR</option>
          <option value="pbs" ${getSetting('readingRssSource', 'bbc') === 'pbs' ? 'selected' : ''}>PBS NewsHour</option>
        </optgroup>
        <optgroup label="科学与环境">
          <option value="bbcScience" ${getSetting('readingRssSource', 'bbc') === 'bbcScience' ? 'selected' : ''}>BBC · 科学与环境</option>
          <option value="scienceDaily" ${getSetting('readingRssSource', 'bbc') === 'scienceDaily' ? 'selected' : ''}>ScienceDaily</option>
          <option value="nature" ${getSetting('readingRssSource', 'bbc') === 'nature' ? 'selected' : ''}>Nature</option>
        </optgroup>
      </select></label>
      <div style="font-size:11px;color:var(--muted);margin:4px 0 8px">来源依据 Feeder RSS 清单；能否提取全文取决于媒体当前的文章页面。</div>
      <label class="eye-option"><input id="setEyeCare" type="checkbox" ${getSetting('eyeCare',false) ? 'checked' : ''}> 护眼模式 · 降低白底亮度，使用暖色背景</label>
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px">
        <input type="checkbox" id="setReadingGlossary" ${getSetting('readingShowGlossary', true) === false ? '' : 'checked'} style="width:16px;height:16px">
        为超纲难词显示中文释义
      </label>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="topic">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🎯 你想谈论的主题</div>
      <input id="setUserTopic" type="text" value="${esc(getSetting('userTopic',''))}" placeholder="例：科幻电影、健身、心理咨询…（留空则不引导）"
        style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
      <div style="font-size:14px;font-weight:600;margin:12px 0 6px">📏 回复长度</div>
      <input id="setRespLen" type="text" value="${esc(getSetting('responseLengthGuide',''))}" placeholder="例：约 120 词 / 两三句话 / 用 1 个例句展开…"
        style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="answer">
      <div style="font-size:14px;font-weight:600;margin-bottom:8px">📝 作答设置（作文 / 翻译 / 描述作答框）</div>
      <div style="display:flex;gap:12px;margin-bottom:8px">
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;flex:1">
          字体大小
          <select id="setAnswerFontSize" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
            ${[13,14,15,16,17,18,20,22,24].map(v => '<option value="' + v + '"' + (getSetting('answerFontSize', 15) === v ? ' selected' : '') + '>' + v + 'px</option>').join('')}
          </select>
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;flex:1">
          字体样式
          <select id="setAnswerFontFamily" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
            <option value="inherit" ${getSetting('answerFontFamily','inherit') === 'inherit' ? 'selected' : ''}>默认（跟随系统）</option>
            <option value="Segoe UI, 'PingFang SC', 'Microsoft YaHei', sans-serif" ${getSetting('answerFontFamily','inherit') === "Segoe UI, 'PingFang SC', 'Microsoft YaHei', sans-serif" ? 'selected' : ''}>无衬线（系统）</option>
            <option value="Georgia, 'Times New Roman', serif" ${getSetting('answerFontFamily','inherit') === "Georgia, 'Times New Roman', serif" ? 'selected' : ''}>衬线 Serif</option>
            <option value="'Courier New', monospace" ${getSetting('answerFontFamily','inherit') === "'Courier New', monospace" ? 'selected' : ''}>等宽 Mono</option>
            <option value="'Comic Sans MS', 'Comic Neue', sans-serif" ${getSetting('answerFontFamily','inherit') === "'Comic Sans MS', 'Comic Neue', sans-serif" ? 'selected' : ''}>手写 Comic</option>
            <option value="'Segoe Script', cursive" ${getSetting('answerFontFamily','inherit') === "'Segoe Script', cursive" ? 'selected' : ''}>花体 Cursive</option>
          </select>
        </label>
      </div>
      <div style="font-size:12px;color:var(--text2)">作答框默认在左右留出较大边缘间距，内容变长后会自动缩短边缘留白以容纳更多文字。</div>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="trrules">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🌐 翻译规则版本（用于翻译题库 / AI 出题 / 评分）</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:8px">选择 AI 评分时使用哪套规则：</div>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;padding:6px 0">
        <input type="radio" name="setTrRule" value="gaokao" ${(getSetting('translationRuleVersion', null) || 'auto') === 'gaokao' ? 'checked' : ''} style="margin-top:3px">
        <div>
          <div style="font-size:13px;font-weight:600">🏫 高考版（默认）</div>
          <div style="font-size:11px;color:var(--text2);line-height:1.5">${esc(TRANSLATION_RULES.gaokao.desc)}</div>
        </div>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;padding:6px 0">
        <input type="radio" name="setTrRule" value="standard" ${getSetting('translationRuleVersion', null) === 'standard' ? 'checked' : ''} style="margin-top:3px">
        <div>
          <div style="font-size:13px;font-weight:600">📚 标准版</div>
          <div style="font-size:11px;color:var(--text2);line-height:1.5">${esc(TRANSLATION_RULES.standard.desc)}</div>
        </div>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;padding:6px 0">
        <input type="radio" name="setTrRule" value="legacy" ${getSetting('translationRuleVersion', null) === 'legacy' ? 'checked' : ''} style="margin-top:3px">
        <div>
          <div style="font-size:13px;font-weight:600">📜 旧版</div>
          <div style="font-size:11px;color:var(--text2);line-height:1.5">${esc(TRANSLATION_RULES.legacy.desc)}</div>
        </div>
      </label>
      <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;padding:6px 0">
        <input type="radio" name="setTrRule" value="" ${!getSetting('translationRuleVersion', null) ? 'checked' : ''} style="margin-top:3px">
        <div>
          <div style="font-size:13px;font-weight:600">🤖 自动</div>
          <div style="font-size:11px;color:var(--text2);line-height:1.5">选择题库自动判定（上海高考真题及一、二、三模 → 高考版，其他 → 标准版）。这是默认行为。</div>
        </div>
      </label>
      <div style="font-size:11px;color:var(--text3);margin-top:6px">注：「必用词」来自题目中的指定词。当前模拟题库共 460 道，另有春/秋季高考真题 49 道；来源待核的试卷会单独标注。</div>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="strategist">
      <div style="font-size:14px;font-weight:600;margin-bottom:4px">🤖 策略师指令（引导 Alex 的风格/角色）</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:8px">发送一条指令让策略师在每次回复前参考。可选「常驻」：写入系统提示词长期生效；不勾选则只对下一条消息生效一次。</div>
      <textarea id="setStrategistInstr" rows="2" placeholder="例：让 Alex 更幽默一点 / 扮演一个严格的面试官 / 多用俚语…" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none;resize:vertical"></textarea>
      <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px"><input type="checkbox" id="setInstrPermanent" style="width:16px;height:16px">📌 常驻（写入系统提示词）</label>
        <button data-action="send-strategist-instruction" style="padding:6px 16px;border-radius:6px;border:none;background:var(--primary);color:#fff;font-size:12px;cursor:pointer">发送指令</button>
      </div>
      <div style="font-size:12px;font-weight:600;margin-top:10px">📜 历史指令</div>
      ${strategistHTML}
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="keys">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🔌 服务与密钥</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:10px">密钥保存在服务端 <code>.env</code>（gitignored），页面只显示掩码，永不明文回传。保存后立即生效，无需重启。</div>
      <div id="keysStatusBox" style="font-size:12px;color:var(--text2)">⏳ 正在读取密钥状态…</div>
      <div id="keysEditor" style="display:none;margin-top:10px">
        <div style="margin-bottom:10px">
          <div style="font-size:12px;margin-bottom:4px">MiniMax（个人提供商 / 联网搜索）</div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <input id="setKeyMinimax" type="password" placeholder="粘贴新 key（留空不修改）" autocomplete="new-password"
              style="flex:1;min-width:180px;box-sizing:border-box;padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
            <button class="a-btn small" data-action="keys-rotate" data-arg1="minimax">保存</button>
            <button class="a-btn small ghost" data-action="keys-test" data-arg1="minimax">检测</button>
          </div>
          <div style="font-size:11px;color:var(--text3);margin-top:4px">上游地址：<span id="setMinimaxBaseTxt"></span>
            <span data-action="keys-edit-base" style="color:var(--primary);cursor:pointer">修改</span></div>
          <div id="setMinimaxBaseEdit" style="display:none;margin-top:6px">
            <div style="display:flex;gap:6px">
              <input id="setMinimaxBase" type="text" placeholder="https://api.minimaxi.com"
                style="flex:1;box-sizing:border-box;padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
              <button class="a-btn small" data-action="keys-save-base">保存</button>
            </div>
            <div style="font-size:11px;color:var(--text3);margin-top:4px">一般不用改；走反代/镜像时才需要。</div>
          </div>
        </div>
        <div>
          <div style="font-size:12px;margin-bottom:4px">ElevenLabs（语音朗读 / 卡片发音）</div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <input id="setKeyEleven" type="password" placeholder="粘贴新 key（留空不修改）" autocomplete="new-password"
              style="flex:1;min-width:180px;box-sizing:border-box;padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;outline:none">
            <button class="a-btn small" data-action="keys-rotate" data-arg1="eleven">保存</button>
            <button class="a-btn small ghost" data-action="keys-test" data-arg1="eleven">检测</button>
          </div>
        </div>
      <div id="keysMsg" style="font-size:12px;margin-top:8px;min-height:16px;line-height:1.6"></div>
    </div>
    </div>

    <div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border)" data-section="llm">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🤖 大模型与搜索偏好</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:8px">评分与赠送额度使用上方显示的平台模型。对话等其他功能可使用配有个人密钥的提供商。密钥由服务端保存。</div>
      <label style="display:block;font-size:12px;margin:6px 0">文本模型
        <select id="setLlmProvider" style="width:100%;padding:6px;margin-top:3px">
          ${Object.entries(LLM_PROVIDER_OPTIONS).map(([id, def]) => `<option value="${id}">${def.label}${id === 'aihub8' ? '（默认）' : ''}</option>`).join('')}
        </select>
      </label>
      <input id="setLlmTextModel" list="minimaxModelOptions" type="text" placeholder="文本模型，例如 gpt-6.1-terra" style="width:100%;box-sizing:border-box;padding:7px;margin-top:4px">
      <datalist id="minimaxModelOptions"><option value="MiniMax-M3"></option><option value="MiniMax-M3.1"></option></datalist>
      <label style="display:block;font-size:12px;margin-top:8px">多模态提供商
        <select id="setLlmVisionProvider" style="width:100%;padding:6px;margin-top:3px">
          <option value="same">与文本提供商相同</option>
          ${Object.entries(LLM_PROVIDER_OPTIONS).map(([id, def]) => `<option value="${id}">${def.label}</option>`).join('')}
        </select>
      </label>
      <input id="setLlmVisionModel" type="text" placeholder="多模态模型，例如 qwen-vl-plus 或 gpt-4o" style="width:100%;box-sizing:border-box;padding:7px;margin-top:6px">
      <label style="display:block;font-size:12px;margin-top:8px">搜索引擎
          <select id="setSearchProvider" style="width:100%;padding:6px;margin-top:3px"><option value="minimax">MiniMax 搜索（默认）</option><option value="bing">Bing</option><option value="brave">Brave</option><option value="tavily">Tavily</option><option value="serper">Google（Serper）</option><option value="none">关闭联网搜索</option></select>
        </label>
        <details style="margin-top:12px"><summary>我的 API 配置</summary>
          <label style="display:block;margin:8px 0">提供商
            <select id="setCredentialProvider" style="width:100%;padding:7px">${Object.entries(LLM_PROVIDER_OPTIONS).map(([id, def]) => `<option value="${id}">${esc(def.label)}</option>`).join('')}
              <option value="search:brave">Brave 搜索</option><option value="search:bing">Bing 搜索</option><option value="search:tavily">Tavily 搜索</option><option value="search:serper">Google / Serper 搜索</option>
            </select>
          </label>
          <label style="display:block;margin:8px 0">API Base URL<input id="setCredentialBase" type="url" style="width:100%;box-sizing:border-box;padding:7px"></label>
          <label style="display:block;margin:8px 0">默认模型<input id="setCredentialModel" type="text" style="width:100%;box-sizing:border-box;padding:7px"></label>
          <label style="display:block;margin:8px 0">API key<input id="setCredentialKey" type="password" autocomplete="new-password" placeholder="留空保留已保存密钥" style="width:100%;box-sizing:border-box;padding:7px"></label>
          <button type="button" class="a-btn" id="saveCredentialBtn">保存我的配置</button>
          <button type="button" class="a-btn" id="removeCredentialBtn">恢复站点配置</button>
          <div id="providerConfigStatus" role="status" style="font-size:12px;margin-top:8px"></div>
        </details>
    </div>

    <div data-section="connections">
    <div style="padding:8px 0;font-size:14px;display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span>📚 AnkiConnect</span>
      <button data-action="check-anki-connect" style="padding:5px 14px;border-radius:6px;border:1px solid var(--border);background:#fff;color:var(--text);font-size:12px;cursor:pointer">🔄 检测连接</button>
      <button data-action="reconnect-anki-connect" style="padding:5px 14px;border-radius:6px;border:none;background:var(--primary);color:#fff;font-size:12px;cursor:pointer;display:none" id="reconnectAnkiBtn">重连</button>
      <span id="ankiStatus" style="font-size:12px;color:var(--text2)">未检测</span>
    </div>
    <div style="padding:8px 0;font-size:12px;border-bottom:1px solid var(--border)"><div style="font-weight:600;margin-bottom:6px">Anki 连接偏好</div><select id="setAnkiPreference" style="padding:6px;width:100%"><option value="public" ${getSetting('ankiPreference','public') === 'public' ? 'selected' : ''}>优先公共 Anki（默认）</option><option value="private" ${getSetting('ankiPreference','public') === 'private' ? 'selected' : ''}>优先我的私有 Anki</option></select><label style="display:block;margin-top:6px"><input type="checkbox" id="setAnkiNeverPublic" ${getSetting('ankiNeverPublic',false) ? 'checked' : ''}> 私有连接失败时永不回退公共 Anki</label><input id="setAnkiPrivateUrl" value="${esc(getSetting('ankiPrivateUrl','http://127.0.0.1:8765'))}" placeholder="私有桥接地址（仅允许本机/受信桥接）" style="width:100%;box-sizing:border-box;margin-top:6px;padding:6px"></div>
    <div style="font-size:11px;color:var(--text2);padding:0 0 6px 0;line-height:1.6">
      当前薄弱点牌组：<code>${esc(ankiWeakDeck())}</code><br>
      笔记类型：<code>${esc(ANKI_QUIZ_MODEL)}</code>（Question/Answer/Explanation）
    </div>
    <div style="padding:8px 0;font-size:14px;display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span>💾 数据存储</span>
      <span id="storageStatus" style="font-size:12px;color:var(--text2)">${localStorage.getItem('ai_en_convs') ? '本地(有数据)' : '本地(空)'}</span>
    </div>
    <div style="padding:8px 0;font-size:14px;display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span>📡 后端服务器</span>
      <span id="backendStatus" style="font-size:12px;color:var(--text2)">检测中...</span>
    </div>
    <div style="padding:8px 0;font-size:14px;display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <span>💾 数据备份</span>
      <button data-action="backup-now" style="padding:5px 14px;border-radius:6px;border:none;background:var(--green);color:#fff;font-size:12px;cursor:pointer">立即备份</button>
      <span id="backupStatus" style="font-size:11px;color:var(--text2)"></span>
    </div>
    </div>
    </div>
    <div class="modal-footer">
      <button class="a-btn danger" data-action="logout-user">🚪 退出登录</button>
      <div style="display:flex;gap:8px">
        <button class="a-btn primary" data-action="save-settings">保存设置</button>
        <button class="a-btn" data-action="close-overlay">关闭</button>
      </div>
    </div>`;
  modal.addEventListener('keydown', event => {
    if (event.target.matches('.char-option') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.target.click();
    }
  });
  modal.querySelector('a.settings-help-link').addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const dialog = document.createElement('dialog');
    dialog.className = 'settings-guide';
    dialog.setAttribute('aria-label', '使用指南');
    const frame = document.createElement('iframe');
    frame.title = '使用指南';
    frame.src = event.currentTarget.href;
    frame.addEventListener('load', () => {
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.documentElement.dataset.layout = document.documentElement.dataset.betaLayout || 'classic';
      for (const link of doc.querySelectorAll('a[href="./"]')) {
        link.addEventListener('click', e => { e.preventDefault(); dialog.close(); });
      }
    });
    const close = document.createElement('button');
    close.textContent = '关闭指南';
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, frame);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    overlay.append(dialog);
    dialog.showModal();
  });
  overlay.appendChild(modal);
    document.body.appendChild(overlay);
    initProviderCredentials();
    initAdminAccountSettings(modal);
  const llmProviderEl = document.getElementById('setLlmProvider');
  const llmTextEl = document.getElementById('setLlmTextModel');
  const llmVisionEl = document.getElementById('setLlmVisionModel');
  const llmVisionProviderEl = document.getElementById('setLlmVisionProvider');
  const searchProviderEl = document.getElementById('setSearchProvider');
  if (llmProviderEl) llmProviderEl.value = getSetting('llmProvider', 'aihub8');
  if (llmVisionProviderEl) llmVisionProviderEl.value = getSetting('llmVisionProvider', 'same');
  if (llmTextEl) llmTextEl.value = getSetting('llmTextModel', 'gpt-6.1-terra');
  if (llmVisionEl) llmVisionEl.value = getSetting('llmVisionModel', '');
  if (llmProviderEl && llmTextEl) {
    let previousProvider = validLlmProvider(llmProviderEl.value);
    llmProviderEl.addEventListener('change', () => {
      if (!llmTextEl.value.trim() || llmTextEl.value.trim() === LLM_PROVIDER_OPTIONS[previousProvider].model) {
        llmTextEl.value = LLM_PROVIDER_OPTIONS[validLlmProvider(llmProviderEl.value)].model;
      }
      previousProvider = validLlmProvider(llmProviderEl.value);
    });
  }
  if (searchProviderEl) searchProviderEl.value = getSetting('searchProvider', 'minimax');
  // chatModeMarkup renders persisted values directly; keep this hook for
  // cached/older markup and for callers that inject the settings section.
  if (typeof chatModeSettingsValues === 'function') {
    const cv = chatModeSettingsValues();
    const cm = document.getElementById('setChatMode'); if (cm) cm.value = cv.mode;
    const cs = document.getElementById('setChatScenario'); if (cs) cs.value = cv.scenario;
    const cp = document.getElementById('setChatLlmProvider'); if (cp) cp.value = cv.provider;
    const ct = document.getElementById('setChatLlmTextModel'); if (ct) ct.value = cv.model;
    const cd = document.getElementById('setChatDebateSide'); if (cd) cd.value = cv.side;
  }
  // Check backend status
  const backendStatus = modal.querySelector('#backendStatus');
  if (backendStatus) {
    fetch(BACKEND_URL + '/api/health').then(r => r.json()).then(d => {
      const label = (d && d.status === 'ok') ? '✅ 在线' : ('⚠️ ' + ((d && d.status) || '未知'));
      backendStatus.textContent = label + ((d && d.minimax !== undefined) ? (' · MiniMax ' + (d.minimax ? '✓' : '✗')) : '');
    }).catch(() => {
      backendStatus.textContent = '❌ 离线 (需运行 node server.js)';
    });
  }
  // 服务与密钥：读取当前状态（掩码 + 来源）
  loadKeysStatus();
  // Auto-check AnkiConnect on settings open
  checkAnkiConnect(false);
  // Anki master toggle → 显示/隐藏细分选项
  const setAnkiEl = document.getElementById('setAnki');
  if (setAnkiEl) {
    setAnkiEl.addEventListener('change', function() {
      const detail = document.getElementById('ankiDetail');
      if (detail) detail.style.display = this.checked ? 'block' : 'none';
    });
  }
  // 出题策略联动：批量模式才需要显示积攒阈值
  const strategyEl = document.getElementById('setQuizStrategy');
  if (strategyEl) {
    const batchLabel = strategyEl.closest('div').nextElementSibling;
    function syncStrategyUI() {
      if (batchLabel) batchLabel.style.display = strategyEl.value === 'batch' ? 'flex' : 'none';
    }
    strategyEl.addEventListener('change', syncStrategyUI);
    syncStrategyUI();
  }
  // Show backup status
  const backup = latestLocalBackup();
  if (backup?.time) {
    document.getElementById('backupStatus').textContent = '上次: ' + new Date(backup.time).toLocaleTimeString();
  } else {
    document.getElementById('backupStatus').textContent = '暂无备份';
  }
  overlay.onclick = function(e) { if (e.target === overlay) overlay.remove(); };

  // 将设置内容按组折叠（DOM 重组，不破坏逻辑，只改视觉层级）
  restructureSettingsModal(modal);
  void initSpeakingSettings(modal, targetSection);
}

/* 把平铺的设置项按分组折叠到 <details> 里（首次打开设置时调用） */
function restructureSettingsModal(modal) {
  try {
    const body = modal.querySelector('.modal-body');
    if (!body) return;
    const sections = [
      { key: 'version-switch', title: '🧭 版本切换' },
      { key: 'account', title: '👤 账户' },
      { key: 'answer', title: '📝 作答设置' },
      { title: '📖 生词本', key: 'vocabulary' },
      { title: 'ℹ️ 关于我们', key: 'about' },
      { key: 'characters', title: '🎭 角色卡' },
      { key: 'trrules', title: '🌐 翻译规则' },
      { key: 'chat', title: '💬 聊天偏好' },
      { key: 'music', title: '🎵 背景音乐' },
      { key: 'tts', title: '🔊 TTS 设置' },
      { key: 'speaking', title: '🎙️ 口语练习与听说模拟' },
      { key: 'reading-practice', title: '📚 阅读练习' },
      { key: 'help', title: '❓ 帮助与反馈' },
      { key: 'llm', title: '🤖 模型与搜索' },
      { key: 'quiz', title: '🃏 薄弱点出题策略' },
      { key: 'topic', title: '🎯 主题与长度' },
      { key: 'strategist', title: '🤖 策略师指令' },
      { key: 'keys', title: '🔌 服务与密钥' },
      { key: 'connections', title: '🔌 连接与备份' }
    ];
    const children = Array.from(body.children);
    let openCount = 0;
    for (const {key, title} of sections) {
      const item = children.find(child => child.dataset.section === key);
      if (!item) continue;
      const heading = item.firstElementChild;
      if (heading?.tagName === 'DIV' && heading.textContent.trim() === title) heading.remove();
      const det = document.createElement('details');
      det.className = 'settings-section';
      // 前 3 组（版本 + 账户 + 作答设置）默认展开，方便首次打开即可调整作答字体
      if (openCount < 3) det.setAttribute('open', '');
      openCount++;
      const summary = document.createElement('summary');
      summary.textContent = title;
      det.appendChild(summary);
      const inner = document.createElement('div');
      inner.className = 'section-body';
      inner.append(item);
      det.appendChild(inner);
      body.appendChild(det);
    }
  } catch (e) { console.warn('[settings restructure] err:', e); }
}

/* ---------- AnkiConnect 检测/重连 ----------
   浏览器直连 AnkiConnect 会被 CORS 拒绝（AnkiConnect 默认只信任 Origin: http://localhost），
   所以一律走后端 /api/proxy/anki 代理（后端直连本机，无 CORS）。
   同时为兼容不同 Anki 配置：自动探测可用 model 与 deck 并缓存，避免 "model was not found" 错误。
*/
let ankiUrlWorking = null;            // 后端代理报告的工作地址（仅供参考显示）
let ankiModelCache = null;            // 探测到的笔记类型列表（首次 addNote 时探测并缓存）
let ankiDeckEnsured = false;          // 是否已确保 deck 存在

async function ankiPostCall(payload) {
  const r = await fetch((BACKEND_URL || '') + '/api/proxy/anki', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ ...payload, connectionPreference: getSetting('ankiPreference','public'), privateUrl: getSetting('ankiPrivateUrl','http://127.0.0.1:8765'), neverPublic: getSetting('ankiNeverPublic',false) })
  });
  if (!r.ok) {
    let friendly = 'proxy HTTP ' + r.status;
    try {
      const errBody = await r.json();
      if (errBody && errBody.error === 'ankiconnect unreachable') friendly = 'Anki 未运行或 AnkiConnect 未连接';
      else if (errBody && errBody.error) friendly = errBody.error;
    } catch (e) {}
    throw new Error(friendly);
  }
  return await r.json();
}

// 探测 Anki 可用的笔记类型（modelNames）和确保 deck 存在（兼容旧调用）
async function ankiProbeAndEnsureDeck() {
  if (ankiModelCache) return ankiModelCache;
  try {
    await ensureQuizModelAndDeck();
    const models = await ankiPostCall({ action: 'modelNames', version: 6 }).then(d => d.result && d.result.result).catch(() => null);
    if (Array.isArray(models) && models.length) {
      const preferred = [ANKI_BASIC_MODEL, 'Basic', 'Basic (and reversed card)', 'Front-Back'];
      ankiModelCache = preferred.find(m => models.includes(m)) || models[0];
    }
  } catch (e) { /* ignore */ }
  ankiDeckEnsured = true;
  return ankiModelCache;
}

/* ---------- 服务与密钥（设置面板「🔌 服务与密钥」） ----------
   后端 /api/keys/*：状态只回掩码；rotate 写 .env 并立即生效。 */
const SOURCE_LABELS = { env: '进程环境变量', file: '.env 文件', none: '未配置' };

async function loadKeysStatus() {
  const box = document.getElementById('keysStatusBox');
  const editor = document.getElementById('keysEditor');
  if (!box) return;
  try {
    const r = await fetch(BACKEND_URL + '/api/keys/status', { headers: authHeaders() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const row = (name, s) =>
      `<div style="display:flex;align-items:center;gap:8px;padding:3px 0">
        <span style="width:78px;flex-shrink:0">${name}</span>
        <span>${s.configured ? '✅ 已配置' : '❌ 未配置'}</span>
        <span style="color:var(--text2);font-variant-numeric:tabular-nums">${esc(s.masked || '—')}</span>
        <span style="font-size:11px;color:var(--text3)">来源: ${esc(SOURCE_LABELS[s.source] || s.source)}</span>
      </div>`;
    box.innerHTML = row('MiniMax', d.minimax) + row('ElevenLabs', d.eleven);
    const baseTxt = document.getElementById('setMinimaxBaseTxt');
    if (baseTxt) baseTxt.textContent = d.minimax.base || 'https://api.minimaxi.com';
    if (editor) editor.style.display = '';
  } catch (e) {
    box.innerHTML = '❌ 无法读取密钥状态（后端离线？）';
    if (editor) editor.style.display = 'none';
  }
}

async function rotateKey(service) {
  const msg = document.getElementById('keysMsg');
  const input = document.getElementById(service === 'minimax' ? 'setKeyMinimax' : 'setKeyEleven');
  if (!input || !msg) return;
  const key = input.value.trim();
  if (!key) { msg.textContent = '⚠️ 请先粘贴新 key（留空表示不修改）'; msg.style.color = 'var(--amber)'; return; }
  msg.textContent = '⏳ 保存中…'; msg.style.color = 'var(--text2)';
  try {
    const r = await fetch(BACKEND_URL + '/api/keys/rotate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ service, key })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
    input.value = '';
    msg.innerHTML = '✅ 已保存并立即生效（新掩码 ' + esc(d.masked) + '）' +
      (d.sourceWarning ? '<br><span style="color:var(--amber)">' + esc(d.sourceWarning) + '</span>' : '');
    msg.style.color = 'var(--green)';
    loadKeysStatus();
  } catch (e) {
    msg.textContent = '❌ 保存失败: ' + (e.message || e);
    msg.style.color = 'var(--red)';
  }
}

async function testKeyConn(service) {
  const msg = document.getElementById('keysMsg');
  if (!msg) return;
  msg.textContent = '⏳ 正在用当前密钥请求上游（最小成本）…';
  msg.style.color = 'var(--text2)';
  try {
    const r = await fetch(BACKEND_URL + '/api/keys/test/' + service, { method: 'POST', headers: authHeaders() });
    const d = await r.json();
    msg.textContent = (d.ok ? '✅ ' : '❌ ') + (d.detail || '');
    msg.style.color = d.ok ? 'var(--green)' : 'var(--red)';
  } catch (e) {
    msg.textContent = '❌ 检测失败: ' + (e.message || e);
    msg.style.color = 'var(--red)';
  }
}

function toggleBaseEditor() {
  const el = document.getElementById('setMinimaxBaseEdit');
  if (el) el.style.display = el.style.display === 'none' ? '' : 'none';
}

async function saveMinimaxBase() {
  const msg = document.getElementById('keysMsg');
  const input = document.getElementById('setMinimaxBase');
  if (!input || !msg) return;
  const base = input.value.trim();
  if (!base) { msg.textContent = '⚠️ 请输入上游地址'; msg.style.color = 'var(--amber)'; return; }
  try {
    const r = await fetch(BACKEND_URL + '/api/keys/rotate-base', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ base })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
    msg.textContent = '✅ 上游地址已更新: ' + d.base;
    msg.style.color = 'var(--green)';
    toggleBaseEditor();
    loadKeysStatus();
  } catch (e) {
    msg.textContent = '❌ 保存失败: ' + (e.message || e);
    msg.style.color = 'var(--red)';
  }
}

async function checkAnkiConnect(manual) {
  const statusEl = document.getElementById('ankiStatus');
  const reconnectBtn = document.getElementById('reconnectAnkiBtn');
  if (!statusEl) return;
  if (manual) statusEl.textContent = '⏳ 检测中…';
  try {
    const data = await ankiPostCall({ action: 'version', version: 6 });
    if (!data.ok) throw new Error(data.error || data.last || 'unreachable');
    const ver = data.result && data.result.result;
    ankiUrlWorking = data.url;
    statusEl.textContent = '✅ 已连接 (Anki ' + (ver || '') + ') · 通过 ' + data.url;
    statusEl.style.color = 'var(--green)';
    if (reconnectBtn) reconnectBtn.style.display = 'none';
    // 顺便探测 model/deck（静默失败不影响状态显示）
    try { await ensureQuizModelAndDeck(); } catch (e) {}
    try { renderAnkiSidebar(); } catch (e) {}
    return true;
  } catch (e) {
    statusEl.textContent = '❌ 未连接 — ' + (e.message || e);
    statusEl.style.color = 'var(--red)';
    if (reconnectBtn) reconnectBtn.style.display = manual ? '' : 'inline-block';
    if (manual) toastMsg('❌ AnkiConnect 连接失败：' + (e.message || ''));
    return false;
  }
}

async function reconnectAnkiConnect() {
  ankiModelCache = null; ankiDeckEnsured = false;   // 强制重新探测
  const ok = await checkAnkiConnect(true);
  if (!ok) toastMsg('请确认 Anki 已运行、AnkiConnect 插件已安装（默认 8765 端口），然后重新点击「重连」。');
}

/* ---------- 退出登录 ---------- */
async function logoutUser() {
  if (!confirm('退出登录？本机缓存将被清空，数据仍在服务器数据库中。')) return;
  if (typeof stopChatVoiceInput === 'function') stopChatVoiceInput();
  if (typeof stopChatSpeech === 'function') stopChatSpeech();
  try { await apiLogout(); } catch (e) {}
  // 退出前停掉所有后台任务，避免旧账户的分析结果写入下一个账户
  if (currentAbort) { try { currentAbort.abort(); } catch (e) {} }
  cancelAnalysisTasks();
  conversation = [];
  // 清空全部用户态缓存（含 ai_en_setting_* 偏好、阅读、词典历史、本地备份），
  // 否则下一个账户登录后可能读到上一个账户的设置与历史
  clearUserCache();
  try { localStorage.removeItem('ai_en_cache_owner'); } catch (e) {}
  const modal = document.getElementById('settingsModal');
  if (modal) modal.parentElement.remove();
  location.reload();
}

async function deleteAccount() {
  if (!confirm('确定删除账户？账户会立即停用，服务器保留 30 天后自动清理。')) return;
  try {
    await apiDeleteAccount();
    logoutLocal();
    clearUserCache();
    localStorage.removeItem('ai_en_cache_owner');
    location.reload();
  } catch (e) { alert(e.message || '删除账户失败'); }
}

function saveSettings() {
  const anki = document.getElementById('setAnki').checked;
  const autoRead = document.getElementById('setAutoRead').checked;
  const stream = document.getElementById('setStream').checked;
  const strategist = document.getElementById('setStrategist').checked;
  const executor = document.getElementById('setExecutor').checked;
  const dictProvider = document.getElementById('setDictProvider')?.value || 'ai';
  const llmProvider = document.getElementById('setLlmProvider')?.value || 'aihub8';
  const llmTextModel = (document.getElementById('setLlmTextModel')?.value || '').trim().slice(0, 120) || LLM_PROVIDER_OPTIONS[validLlmProvider(llmProvider)].model;
  const llmVisionProvider = document.getElementById('setLlmVisionProvider')?.value || 'same';
  const llmVisionModel = (document.getElementById('setLlmVisionModel')?.value || '').trim().slice(0, 120);
  const searchProvider = document.getElementById('setSearchProvider')?.value || 'minimax';
  const readingShowGlossary = document.getElementById('setReadingGlossary')?.checked !== false;
  const readingRssSourceOptions = ['bbc', 'guardian', 'aljazeera', 'npr', 'pbs', 'dw', 'france24', 'bbcScience', 'scienceDaily', 'nature'];
  const selectedReadingRssSource = document.getElementById('setReadingRssSource')?.value || 'bbc';
  const readingRssSource = readingRssSourceOptions.includes(selectedReadingRssSource) ? selectedReadingRssSource : 'bbc';
  const musicEnabledSetting = !!document.getElementById('setMusicEnabled')?.checked;
  const musicAutoNextSetting = !!document.getElementById('setMusicAutoNext')?.checked;
  const ttsDuckSetting = document.getElementById('setTtsDuck') ? !!document.getElementById('setTtsDuck').checked : true;
  const ttsDuckRatioSetting = Math.max(0, Math.min(100, parseInt(document.getElementById('setTtsDuckRatio')?.value, 10) || 0));
  const ttsRateSetting = Math.max(0.6, Math.min(1.4, parseFloat(document.getElementById('setTtsRate')?.value) || 1));
  const speakingSyncRecordings = document.getElementById('setSpeakingSyncRecordings')?.checked !== false;
  const speakingAllowPause = document.getElementById('setSpeakingAllowPause')?.checked !== false;
  const speakingAutoLimit = Boolean(document.getElementById('setSpeakingAutoLimit')?.checked);
  const speakingInputDevice = String(document.getElementById('setSpeakingInputDevice')?.value || '').slice(0, 512);
  const speakingRecordingVolume = Math.max(0, Math.min(200, Number(document.getElementById('setSpeakingRecordingVolume')?.value) || 0));
  const speakingPlaybackVolume = Math.max(0, Math.min(100, Number(document.getElementById('setSpeakingPlaybackVolume')?.value) || 0));
  const speakingCandidateName = (document.getElementById('setSpeakingCandidateName')?.value || '').trim().slice(0, 60);
  const speakingCandidateNumberId = (document.getElementById('setSpeakingCandidateNumberId')?.value || '').trim().slice(0, 40);
  const musicTrackSetting = parseInt(document.getElementById('setMusicTrack')?.value, 10);
  const musicVolumeSetting = parseInt(document.getElementById('setMusicVol')?.value, 10) || 0;
  const userTopic = (document.getElementById('setUserTopic').value || '').trim();
  const respLen = (document.getElementById('setRespLen').value || '').trim();
  // 作答字体设置
  const answerFontSize = parseInt(document.getElementById('setAnswerFontSize')?.value) || 15;
  const answerFontFamily = document.getElementById('setAnswerFontFamily')?.value || 'inherit';
  // Anki 细分开关
  const autoVocab = !!document.getElementById('setAnkiVocab')?.checked;
  const autoCorr = !!document.getElementById('setAnkiCorr')?.checked;
  const autoExt = !!document.getElementById('setAnkiExt')?.checked;
  const autoWeak = !!document.getElementById('setAnkiWeak')?.checked;
  const quizStrategy = document.getElementById('setQuizStrategy')?.value || 'instant';
  const quizBatchSize = parseInt(document.getElementById('setQuizBatchSize')?.value) || 5;
  const quizPerWp = parseInt(document.getElementById('setQuizPerWp')?.value) || 2;
  const quizMultiWp = !!document.getElementById('setQuizMultiWp')?.checked;
  const quizAutoSync = !!document.getElementById('setAnkiAutoSync')?.checked;
  const quizAudio = !!document.getElementById('setAnkiAudio')?.checked;
  const vocabAutoLemma = document.getElementById('setVocabAutoLemma')?.checked !== false;
  const ankiPreference = document.getElementById('setAnkiPreference')?.value || 'public';
  const ankiNeverPublic = !!document.getElementById('setAnkiNeverPublic')?.checked;
  const ankiPrivateUrl = document.getElementById('setAnkiPrivateUrl')?.value.trim() || 'http://127.0.0.1:8765';
  // 翻译规则版本
  const trRuleEl = document.querySelector('input[name="setTrRule"]:checked');
  const translationRuleVersion = trRuleEl ? (trRuleEl.value || '') : '';
  if (typeof saveChatModeSettings === 'function') saveChatModeSettings();
  ankiAutoAdd = anki;
  streamChatEnabled = stream;
  strategistEnabled = strategist;
  executorEnabled = executor;
  setSetting('ankiAutoAdd', anki);
  setSetting('ankiAutoVocab', autoVocab);
  setSetting('ankiAutoCorr', autoCorr);
  setSetting('ankiAutoExt', autoExt);
  setSetting('ankiAutoWeak', autoWeak);
  setSetting('ankiQuizStrategy', quizStrategy);
  setSetting('ankiQuizBatchSize', quizBatchSize);
  setSetting('ankiQuizPerWp', quizPerWp);
  setSetting('ankiQuizMultiWp', quizMultiWp);
  setSetting('ankiAutoSync', quizAutoSync);
  setSetting('ankiAutoAudio', quizAudio);
  setSetting('vocabAutoLemma', vocabAutoLemma);
  setSetting('ankiPreference', ankiPreference);
  setSetting('ankiNeverPublic', ankiNeverPublic && ankiPreference === 'private');
  setSetting('ankiPrivateUrl', /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(ankiPrivateUrl) ? ankiPrivateUrl : 'http://127.0.0.1:8765');
  setChatAutoRead(autoRead);
  const chatVoiceAutoEnableTts = document.getElementById('setChatVoiceAutoTts')?.checked ?? getSetting('chatVoiceAutoEnableTts', true);
  setSetting('chatVoiceAutoEnableTts', chatVoiceAutoEnableTts);
  setSetting('streamChat', stream);
  setSetting('strategistEnabled', strategist);
  setSetting('executorEnabled', executor);
  setSetting('dictProvider', dictProvider);
  setSetting('llmProvider', validLlmProvider(llmProvider));
  setSetting('llmTextModel', llmTextModel);
  setSetting('llmVisionModel', llmVisionModel);
  setSetting('llmVisionProvider', llmVisionProvider === 'same' ? 'same' : validLlmProvider(llmVisionProvider));
  setSetting('searchProvider', ['minimax', 'bing', 'brave', 'tavily', 'serper', 'none'].includes(searchProvider) ? searchProvider : 'minimax');
  setSetting('readingShowGlossary', readingShowGlossary);
  setSetting('readingRssSource', readingRssSource);
  setSetting('musicEnabled', musicEnabledSetting);
  setSetting('musicAutoNext', musicAutoNextSetting);
  setSetting('ttsDuckMusic', ttsDuckSetting);
  setSetting('ttsDuckRatio', ttsDuckRatioSetting);
  const {ttsVoice, eyeCare} = saveReadingPreferences();
  setSetting('ttsRate', ttsRateSetting);
  setSetting('speakingSyncRecordings', speakingSyncRecordings);
  setSetting('speakingAllowPause', speakingAllowPause);
  setSetting('speakingAutoLimit', speakingAutoLimit);
  setSetting('speakingInputDevice', speakingInputDevice);
  setSetting('speakingRecordingVolume', speakingRecordingVolume);
  setSetting('speakingPlaybackVolume', speakingPlaybackVolume);
  document.querySelectorAll('#speakingPreview').forEach(audio => { audio.volume = speakingPlaybackVolume / 100; });
  // Identity labels for full simulation intentionally stay in ai_en_setting_*
  // only; these keys are not in SYNCED_SETTING_KEYS or the server settings DTO.
  setSetting('speakingCandidateName', speakingCandidateName);
  setSetting('speakingCandidateNumberId', speakingCandidateNumberId);
  setMusicVol(musicVolumeSetting);
  if (Number.isInteger(musicTrackSetting) && musicTrackSetting >= 0) {
    localStorage.setItem('ai_en_music_idx', String(musicTrackSetting));
    musicIdx = musicTrackSetting;
  }
  setSetting('userTopic', userTopic);
  setSetting('responseLengthGuide', respLen);
  setSetting('answerFontSize', answerFontSize);
  setSetting('answerFontFamily', answerFontFamily);
  setSetting('activeCharacter', activeCharacterId);
  if (translationRuleVersion === '') {
    setSetting('translationRuleVersion', null);
  } else {
    setSetting('translationRuleVersion', translationRuleVersion);
  }
  const mergedSettings = {
    ...getSettingsBackup(),
    ankiAutoAdd: anki,
    ankiAutoVocab: autoVocab,
    ankiAutoCorr: autoCorr,
    ankiAutoExt: autoExt,
    ankiAutoWeak: autoWeak,
    ankiQuizStrategy: quizStrategy,
    ankiQuizBatchSize: quizBatchSize,
    ankiQuizPerWp: quizPerWp,
    ankiQuizMultiWp: quizMultiWp,
    ankiAutoSync: quizAutoSync,
    ankiAutoAudio: quizAudio,
    vocabAutoLemma,
    autoRead: autoRead,
    chatVoiceAutoEnableTts,
    streamChat: stream,
    strategistEnabled: strategist,
    executorEnabled: executor,
    readingShowGlossary,
    readingRssSource,
    musicEnabled: musicEnabledSetting,
    musicAutoNext: musicAutoNextSetting,
    musicMode: musicMode(),
    musicVolume: musicVolumeSetting,
    musicTrack: Number.isInteger(musicTrackSetting) ? musicTrackSetting : 0,
    ttsVoice, eyeCare, ttsRate: ttsRateSetting,
    ttsDuckMusic: ttsDuckSetting,
    ttsDuckRatio: ttsDuckRatioSetting,
    userTopic,
    responseLengthGuide: respLen,
    answerFontSize,
    answerFontFamily,
    activeCharacter: activeCharacterId,
    translationRuleVersion: translationRuleVersion || null,
    speakingSyncRecordings,
    speakingAllowPause,
    speakingAutoLimit,
    speakingInputDevice,
    speakingRecordingVolume,
    speakingPlaybackVolume
    ,llmProvider, llmTextModel, llmVisionModel, llmVisionProvider, searchProvider,
  };
  // 本地快照与服务端保持一致，避免后续 setCurrentConvId 用旧快照覆盖这次保存
  saveSettingsBackup(mergedSettings);
  apiSave('settings', mergedSettings);
  const aBtn = document.getElementById('ankiToggle');
  if (aBtn) aBtn.classList.toggle('active', anki);
  applyMusicEnabledUI();
  const settingsOverlay = document.getElementById('settingsModal')?.parentElement;
  if (document.documentElement.dataset.betaLayout === 'book' && settingsOverlay) {
    settingsOverlay.querySelector('#settingsModal').insertAdjacentHTML('beforeend', '<span class="beta-wax-seal" aria-hidden="true">✦</span>');
    settingsOverlay.classList.add('beta-wax-closing');
    setTimeout(() => settingsOverlay.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 460);
  } else {
    settingsOverlay?.remove();
  }
  applyAnswerFontSettings();
  if (anki) { syncAnkiReviewData({ force: true }).catch(() => {}); renderAnkiSidebar().catch(() => {}); }
}

/* ---------- 修改密码 ---------- */
async function changePassword() {
  const oldPw = document.getElementById('setOldPw').value;
  const newPw = document.getElementById('setNewPw').value;
  const msg = document.getElementById('pwMsg');
  if (!oldPw || !newPw) { msg.textContent = '请输入原密码和新密码'; msg.style.color = 'var(--red)'; return; }
  if (newPw.length < 4) { msg.textContent = '新密码至少 4 位'; msg.style.color = 'var(--red)'; return; }
  try {
    await apiChangePassword(oldPw, newPw);
    msg.textContent = '✅ 密码已修改';
    msg.style.color = 'var(--green)';
    document.getElementById('setOldPw').value = '';
    document.getElementById('setNewPw').value = '';
  } catch (e) {
    msg.textContent = '❌ ' + e.message;
    msg.style.color = 'var(--red)';
  }
}

/* ---------- 头像上传 ---------- */
function uploadAvatar(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { alert('头像图片不能超过 2MB'); return; }
  const reader = new FileReader();
  reader.onload = function(e) {
    const dataUrl = e.target.result;
    setSetting('avatar', dataUrl);
    apiSave('avatar', dataUrl);
    const preview = document.getElementById('avatarPreview');
    if (preview) preview.innerHTML = '<img src="' + esc(dataUrl) + '" style="width:100%;height:100%;object-fit:cover">';
    const badge = document.getElementById('userBadge');
    if (badge) {
      badge.textContent = currentUser() || '';
      badge.style.backgroundImage = 'url("' + dataUrl.replace(/"/g, '') + '")';
    }
    document.querySelectorAll('.msg.user .avatar').forEach(el => { el.innerHTML = userAvatarHTML(); });
    toastMsg('✅ 头像已更新');
  };
  reader.readAsDataURL(file);
}

function promptNewCharacter() {
  removeAllModals();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '新建角色');
  overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;';
  const modal = document.createElement('div');
  modal.style.cssText = 'background:#fff;border-radius:14px;padding:22px;max-width:440px;width:92%;max-height:85vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.3);';
  modal.innerHTML = `<h3 style="font-size:17px;font-weight:700;margin-bottom:14px">🎭 新建角色卡</h3>
    <div style="display:flex;flex-direction:column;gap:10px">
      <input id="ncName" placeholder="名字（如 Luna）" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
      <input id="ncFlags" placeholder="国籍 / 城市（如 American / Seattle）" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
      <input id="ncOcc" placeholder="职业 / 身份（如 high school teacher）" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
      <input id="ncEmoji" placeholder="头像 Emoji（如 🍀）" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none">
      <textarea id="ncPersona" rows="4" placeholder="性格 / 说话风格 / 兴趣爱好 / 背景故事…" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;outline:none;resize:vertical"></textarea>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button data-action="close-overlay" style="padding:7px 18px;border-radius:8px;border:1px solid var(--border);background:#fff;font-size:13px;cursor:pointer">取消</button>
      <button data-action="save-new-character" style="padding:7px 18px;border-radius:8px;border:none;background:var(--primary);color:#fff;font-size:13px;cursor:pointer">创建</button>
    </div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  overlay.onclick = function(e) { if (e.target === overlay) overlay.remove(); };
}

function saveNewCharacter() {
  const name = (document.getElementById('ncName').value || '').trim();
  if (!name) { alert('请输入角色名字'); return; }
  const id = 'custom_' + Date.now();
  const custom = {
    id: id,
    name: name,
    fullName: name,
    nationality: '',
    city: (document.getElementById('ncFlags').value || ''),
    age: 0,
    occupation: (document.getElementById('ncOcc').value || ''),
    personality: [],
    interests: [],
    family: '',
    mannerisms: (document.getElementById('ncPersona').value || '').trim(),
    pet: '',
    backstorySeed: (document.getElementById('ncPersona').value || '').trim(),
    avatar: (document.getElementById('ncEmoji').value || '🤖')
  };
  const existing = getSetting('characters', []) || [];
  existing.push(custom);
  setSetting('characters', existing);
  apiSave('characters', existing);
  document.querySelector('.modal-overlay')?.remove();
  toastMsg('✅ 已创建角色：' + name);
  openSettings();
}
