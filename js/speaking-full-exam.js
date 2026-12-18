'use strict';

(() => {
  const bank = window.SHANGHAI_PRACTICE_BANK;
  const latest = window.SHANGHAI_2027_EXAM;
  const listeningForPaper = paperId => paperId === latest?.paperId
    ? bank.listening.find(item => item.id === latest.listeningId) : examListeningForPaper(bank.listening, paperId);
  const paperGroups = speakingPaperGroups(window.SHANGHAI_PRACTICE_BANK.speaking);
  const content = document.querySelector('#exam-content');
  const progress = document.querySelector('#exam-progress');
  const phase = document.querySelector('#exam-phase');
  const trialCountdown = document.querySelector('#exam-trial-countdown');
  const clockPanel = document.querySelector('#exam-clock');
  const position = document.querySelector('#exam-position');
  const timer = document.querySelector('#exam-timer');
  const wave = document.querySelector('#exam-wave');
  const waveRemaining = document.querySelector('#exam-wave-remaining');
  const level = document.querySelector('#exam-level span');
  const screen = document.querySelector('#exam-screen');
  const volume = document.querySelector('#exam-volume');
  const volumeLabel = document.querySelector('.exam-volume-label');
  const trialControls = document.querySelector('#exam-trial-controls');
  const micVolume = document.querySelector('#exam-mic-volume');
  const outputVolume = document.querySelector('#exam-output-volume');
  const returnLink = document.querySelector('#exam-return');
  const exit = document.querySelector('#exam-exit');
  const exitDialog = document.querySelector('#exam-exit-dialog');
  const exitDescription = document.querySelector('#exam-exit-description');
  const readyDialog = document.querySelector('#exam-ready-dialog');
  const submitDialog = document.querySelector('#exam-submit-dialog');
  const historyKey = 'fullSpeakingExamRuns';
  const query = new URLSearchParams(location.search);
  const requestedMode = query.get('part');
  const defaultMode = ['listening', 'speaking'].includes(requestedMode) ? requestedMode : 'full';
  const selectablePapers = paperGroups.filter(item => speakingPaperTasks(bank.speaking, item.id).length &&
    (defaultMode === 'speaking' || listeningForPaper(item.id)?.questions.length === 20));
  const paperSelectionKey = 'questionGameSpeakingPaperSelection';
  const requestedPaper = query.get('paper') || readExamSetting(paperSelectionKey);
  let selectedPaperId = selectablePapers.some(item => item.id === requestedPaper)
    ? requestedPaper : latest?.paperId || selectablePapers[0]?.id || '';
  let paper;
  let listening;
  function selectPaper(paperId) {
    selectedPaperId = paperId;
    paper = speakingPaperTasks(bank.speaking, paperId);
    listening = defaultMode === 'speaking' ? null : listeningForPaper(paperId);
  }
  selectPaper(selectedPaperId);
  let previewOnly = false;
  const trialSeconds = 10;
  const oralVideos = ['a', 'b', 'c', 'd', 'e', 'f']
    .map(section => 'img/exam-assets/speaking-section-' + section + '.mp4');
  // In this paper A and B use their first audio clip for directions only.
  // C–F also contain question material, so keep their original question audio.
  const videoReplacesFirstAudio = new Set([0, 1]);
  const navigatorPanel = document.querySelector('#exam-navigation');
  const appVersion = /^(beta|dev)$/.test(new URLSearchParams(location.search).get('version') || '')
    ? new URLSearchParams(location.search).get('version')
    : location.pathname.startsWith('/english-dev/') ? 'dev' : 'beta';
  let setup;
  let live;
  let trialOutput;
  let activeMicGain = null;
  let promptAudio = null;
  let elementOutput = null;
  const numberButtons = [];
  const SPEAKING_START_SOUND = 'img/exam-assets/official-speaking-start.mp3';
  const SPEAKING_STOP_SOUND = 'img/exam-assets/official-speaking-stop.mp3';
  const micVolumeKey = 'speakingExamMicVolume';
  const outputVolumeKey = 'speakingExamOutputVolume';

  function readExamSetting(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function openExamDialog(dialog) {
    dialog.returnValue = '';
    if (typeof dialog.showModal === 'function') { dialog.showModal(); return; }
    dialog.setAttribute('data-exam-dialog-fallback', '');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('open', '');
    document.body.classList.add('exam-dialog-fallback-open');
    (dialog.querySelector('[autofocus]') || dialog.querySelector('button') || dialog).focus();
  }

  function closeExamDialog(dialog, value = '') {
    if (!dialog.hasAttribute('data-exam-dialog-fallback')) { dialog.close(value); return; }
    dialog.returnValue = value;
    dialog.removeAttribute('open');
    dialog.removeAttribute('data-exam-dialog-fallback');
    document.body.classList.remove('exam-dialog-fallback-open');
    dialog.dispatchEvent(new Event('close'));
  }

  function storedRange(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      const value = Number(raw);
      return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : fallback;
    } catch (_) { return fallback; }
  }

  function setRangeFill(input) {
    if (!input) return;
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const value = Number(input.value || 0);
    const progressValue = max > min ? (value - min) / (max - min) * 100 : 0;
    input.style.setProperty('--range-progress', progressValue + '%');
    input.closest('.exam-official-slider')?.style.setProperty('--range-progress', progressValue + '%');
  }

  function saveRange(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (_) {}
  }

  function outputGain() { return Number(outputVolume.value) / 100; }

  const savedMicVolume = storedRange(micVolumeKey, 75);
  const savedOutputVolume = storedRange(outputVolumeKey, 75);
  micVolume.value = String(savedMicVolume);
  volume.value = String(savedOutputVolume);
  outputVolume.value = String(savedOutputVolume);
  setRangeFill(micVolume);
  setRangeFill(outputVolume);
  setRangeFill(volume);

  function beginInterruption(view) {
    if (!view || view.interruptionStartedAt) return;
    view.interruptionStartedAt = Date.now();
  }

  function endInterruption(view) {
    if (!view?.interruptionStartedAt) return;
    const endedAt = Date.now();
    const startedAt = view.interruptionStartedAt;
    view.interruptions = Array.isArray(view.interruptions) ? view.interruptions : [];
    view.interruptions.push({ startedAt, endedAt, duration: Math.max(0, endedAt - startedAt) });
    view.interruptionStartedAt = null;
  }

  function interruptionSummary(view) {
    const rows = Array.isArray(view?.interruptions) ? view.interruptions : [];
    const active = view?.interruptionStartedAt ? Date.now() - view.interruptionStartedAt : 0;
    const total = rows.reduce((sum, row) => sum + Number(row.duration || (row.endedAt - row.startedAt) || 0), 0) + active;
    return rows.length + (active ? 1 : 0) + ' 次 · 共 ' + Math.round(total / 60000 * 10) / 10 + ' 分钟';
  }
  for (let index = 0; index < 20; index++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = String(index + 1);
    button.setAttribute('aria-label', '第 ' + (index + 1) + ' 题');
    button.addEventListener('click', () => {
      if (!live?.block || button.disabled) return;
      if (live.listeningMode === 'mark') {
        if (live.flaggedQuestions.has(index)) live.flaggedQuestions.delete(index);
        else live.flaggedQuestions.add(index);
        updateListeningNavigation(live);
        return;
      }
      const nextPage = listeningQuestionPage(live.block, index);
      if (live.listeningMode === 'review') {
        const page = live.listeningPages.findIndex(entry => index >= entry.from && index < entry.to);
        if (page < 0) return;
        live.activeListeningQuestion = index;
        showRecordedListeningPage(live, page);
        button.focus();
      } else if (live.page !== nextPage) {
        live.page = nextPage;
        renderListening(live);
        button.focus();
      }
      content.querySelector('#exam-question-' + index)?.scrollIntoView();
    });
    document.querySelector(index < 10 ? '#exam-section-a' : '#exam-section-b').append(button);
    numberButtons.push(button);
  }

  returnLink.href = /^\/english(?:-(?:beta|dev))?\//.test(location.pathname)
    ? '/english/?version=' + appVersion + '#speaking' : './?version=' + appVersion + '#speaking';

  function report(message) {
    const status = content.querySelector('#exam-status');
    if (status) status.textContent = message;
  }

  function setScreen(stage, label) {
    document.body.dataset.examScreen = stage;
    volumeLabel.hidden = !['opening', 'listening', 'listen-intro', 'oral', 'break', 'result'].includes(stage);
    trialControls.hidden = stage !== 'trial';
    micVolume.closest('label').hidden = stage === 'trial' && setup?.mode === 'listening';
    document.body.classList.toggle('exam-listening', stage === 'listening');
    document.body.classList.toggle('exam-oral', stage === 'oral');
    screen.textContent = label;
    navigatorPanel.hidden = stage !== 'listening';
  }

  function setPhase(label = '', signal = '') {
    phase.textContent = label;
    progress.dataset.signal = signal;
    trialCountdown.hidden = true;
    clockPanel.hidden = true;
    clockPanel.classList.remove('exam-clock-short');
    level.style.width = '0%';
    if (!label || signal !== 'record') {
      waveRemaining.hidden = true;
      waveRemaining.textContent = '';
    }
  }

  function previewPaperMarkup() {
    const listeningPreview = defaultMode !== 'speaking' && listening?.questions?.length
      ? '<details><summary>预览听力题目</summary><ol>' + listening.questions.map(question =>
        '<li>' + (question.question ? '<p>' + esc(question.question) + '</p>' : '') + '<ol type="A">' +
        question.options.map(option => '<li>' + esc(option) + '</li>').join('') + '</ol></li>').join('') + '</ol></details>' : '';
    const speakingPreview = defaultMode !== 'listening' && paper.length
      ? '<details><summary>预览口语题目</summary><ol>' + paper.map(task =>
        '<li><strong>' + esc(task.directions || task.title) + '</strong><p>' + renderImportedExamText(task.scenario) + '</p>' +
        (task.figures || []).map((figure, index) => '<img class="exam-figure" loading="lazy" src="' +
          esc(figure) + '" alt="故事配图 ' + (index + 1) + '">').join('') + '</li>').join('') + '</ol></details>' : '';
    return '<div class="exam-paper-preview">' + listeningPreview + speakingPreview + '</div>';
  }

  function cancelTrialPreload() {
    const preload = setup?.preload;
    if (!preload || preload === live) return;
    preload.controller.abort();
    for (const url of preload.videoUrls.values()) URL.revokeObjectURL(url);
    if (preload.sound && preload.sound.state !== 'closed') void preload.sound.close().catch(() => {});
    setup.preload = null;
    setup.preloadPromise = null;
  }

  function beginTrialPreload() {
    cancelTrialPreload();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const controller = new AbortController();
    let sound;
    try { sound = new AudioCtx(); } catch (_) { return; }
    const preload = {
      controller, sound, owner: currentUser(), mode: setup.mode, paperId: selectedPaperId,
      media: new Map(), videoUrls: new Map(), loadedImages: new Set(), failedMedia: []
    };
    setup.preload = preload;
    setup.preloadPromise = loadSpeakingExamMedia(preload, percent => {
      const status = content.querySelector('#exam-status');
      if (status && document.body.dataset.examScreen === 'trial' &&
          (!status.textContent || status.textContent.startsWith('正在预加载试卷资源 '))) {
        status.textContent = percent === 100 ? '试卷资源已预加载' : '正在预加载试卷资源 ' + percent + '%';
      }
    }).catch(error => {
      if (!controller.signal.aborted) preload.error = error;
    });
  }

  function renderSetup() {
    cancelTrialPreload();
    selectPaper(selectablePapers.some(item => item.id === selectedPaperId) ? selectedPaperId
      : latest?.paperId || selectablePapers[0]?.id || '');
    setScreen('setup', '选择试卷');
    setPhase();
    setup = { checked: false, busy: false, mode: defaultMode, stage: 'paper' };
    const history = betaRevisionRows(historyKey).filter(run => !run.discardedAt);
    const suspended = !previewOnly && history.find(run => run.paperId === selectedPaperId &&
      !run.abandonedAt && (run.mode || 'full') === defaultMode && (defaultMode === 'speaking' || run.listeningId === listening?.id) &&
      fullExamCheckpoint(run, paper, listening?.questions.length || 0));
    const modeLinks = '<nav class="exam-mode-switch" aria-label="模拟范围">' +
      [['full', '听力＋口语'], ['listening', '只模拟听力'], ['speaking', '只模拟口语']].map(([mode, label]) =>
        '<a class="' + (defaultMode === mode ? 'active' : '') + '" href="speaking-exam.html?version=' + appVersion + (mode === 'full' ? '' : '&part=' + mode) + '">' + label + '</a>').join('') + '</nav>';
    const historyMarkup = history.length ? '<details><summary>模拟记录 · ' + history.length + '</summary><div class="exam-actions">' + history.map(run =>
      '<button type="button" class="exam-secondary" data-exam-history="' + esc(run.id) + '">' +
        esc(new Date(run.timestamp).toLocaleString()) + (run.submissionKind === 'partial' ? ' · 中途交卷' : run.complete ? ' · 已交卷' :
          run.abandonedAt ? ' · 未完成（已另开新作答）' : run.checkpoint ? ' · 已保存进度' : ' · 未完成') +
      (run.interruptionCount ? ' · 中断 ' + run.interruptionCount + ' 次' : '') + '</button>').join('') + '</div></details>' : '';
    const paperPicker = '<div class="exam-paper-picker"><label>选择试卷 ' +
      '<select id="exam-paper-select" aria-label="选择试卷">' + selectablePapers.map(item =>
        '<option value="' + esc(item.id) + '"' + (item.id === selectedPaperId ? ' selected' : '') + '>' + esc(item.title) + '</option>').join('') +
      '</select></label></div>';
    content.innerHTML = '<div class="exam-trial">' + modeLinks +
      '<h1 id="exam-title">选择试卷</h1>' +
      paperPicker + (previewOnly ? '<p class="exam-preview-note">当前为访客预览：可以查看题型和试卷内容，登录后才能录音、评分和保存记录。</p>' : '') +
      '<p class="exam-paper-note">' + (defaultMode === 'listening' ? '此模式只播放听力，无需麦克风。听力来源：' + esc(listening.title) :
        defaultMode === 'speaking' ? '本卷共录音 ' + paper.length + ' 次。' :
        '本卷包含 ' + listening.questions.length + ' 道听力题，共录音 ' + paper.length + ' 次。听力来源：' + esc(listening.title)) + '</p>' +
      (previewOnly ? previewPaperMarkup() : '') +
      (suspended ? '<p class="exam-paper-note">上次作答未完成。' +
        (defaultMode !== 'speaking' ? '听力进度 ' + suspended.checkpoint.nextListening + '/20 题。' : '') +
        (defaultMode !== 'listening' ? '已保存口语录音 ' + (suspended.recordings?.length || 0) + '/' + paper.length + ' 题。' : '') +
        (suspended.skippedOral?.length ? '已跳过口语 ' + suspended.skippedOral.length + ' 题。' : '') + '</p>' +
        '<div class="exam-trial-buttons"><button id="exam-resume" type="button">继续上次作答</button>' +
        '<button id="exam-restart" type="button">不接着，重新开始</button></div>' :
        '<div class="exam-trial-buttons"><button id="enter-trial" type="button">进入试音</button></div>') +
      '<p id="exam-status" role="status"></p>' +
      historyMarkup + '</div>';
    content.querySelector('#enter-trial')?.addEventListener('click', renderTrial);
    content.querySelector('#exam-resume')?.addEventListener('click', () => {
      setup.resumeId = suspended.id;
      renderTrial();
    });
    content.querySelector('#exam-restart')?.addEventListener('click', () => {
      setup.closeRunId = suspended.id;
      renderTrial();
    });
    content.querySelector('#exam-paper-select')?.addEventListener('change', event => {
      selectPaper(event.target.value);
      saveRange(paperSelectionKey, selectedPaperId);
      renderSetup();
    });
    content.querySelectorAll('[data-exam-history]').forEach(button => button.addEventListener('click', () => {
      const run = history.find(item => item.id === button.dataset.examHistory);
      if (run) void restore(run);
    }));
  }

  function renderTrial() {
    setup.stage = 'trial';
    setup.checked = setup.mode === 'listening';
    setup.busy = false;
    document.body.dataset.trialState = 'idle';
    setScreen('trial', '试音');
    setPhase();
    content.innerHTML = '<div class="container"><div class="flow">' +
      '<p class="text1">请按照图示佩戴耳机</p>' +
      '<img class="exam-headset-guide" src="img/exam-assets/exam-headset-guide.png?v=e4b4c9d9965c3a3a" width="615" height="161" alt="话筒略低于嘴巴，距离嘴巴 2–3 厘米。录音时请勿触碰话筒，距离不宜过远或过近。">' +
      '<p class="text1">' + (setup.mode === 'listening' ? '放音测试' : '录音、放音测试') + '</p>' +
      '<p class="text2">' + (setup.mode === 'listening'
        ? '请播放试音内容，并在界面右下角调节放音音量。'
        : '朗读任意一段试音内容，并在界面右下角调节录（放）音音量。') + '</p>' +
      '<div class="content"><div>' +
      '<p class="text3">生活就像海洋，只有意志坚强的人，才能到达彼岸。</p>' +
      '<p class="text3" lang="en">This is an apple, I like apples. Apples are good for our health.</p>' +
      '</div><div><button id="output-test" class="play-btn" type="button" aria-label="播放试音"></button></div></div>' +
      '<div class="btns">' + (setup.mode === 'listening'
        ? '<button id="exam-start" class="btn" type="button">开始听力模拟</button>'
        : '<button id="input-test" class="btn" type="button">开始录音</button>' +
        '<button id="exam-start" class="btn" type="button" hidden disabled>清晰</button>' +
        '<button id="retry-test" class="btn" type="button" hidden>不清晰</button>' +
        '<button id="replay-test" class="btn" type="button" hidden>录音回放</button>') + '</div>' +
      '<audio id="speakingPreview" hidden></audio><p id="exam-status" role="status"></p></div></div>';
    setRangeFill(micVolume);
    setRangeFill(outputVolume);
    content.querySelector('#output-test').addEventListener('click', playTest);
    content.querySelector('#input-test')?.addEventListener('click', recordTest);
    content.querySelector('#replay-test')?.addEventListener('click', () => void replayTrial());
    content.querySelector('#retry-test')?.addEventListener('click', () => {
      speakingPreview({ root: content }, null);
      setup.checked = false;
      setup.trialWave = null;
      document.body.dataset.trialState = 'idle';
      updateTrial();
      content.querySelector('#input-test').focus();
    });
    content.querySelector('#exam-start').addEventListener('click', () => {
      if (setup.mode === 'listening') void start();
      else openExamDialog(readyDialog);
    });
    updateTrial();
    beginTrialPreload();
    void playTrialGuidance();
  }

  function updateTrial() {
    const playButton = content.querySelector('#output-test');
    if (!playButton) return;
    const playing = Boolean(setup.trialPlayback);
    playButton.disabled = setup.busy && !playing;
    playButton.classList.toggle('disabled', playButton.disabled);
    playButton.classList.toggle('playing', playing);
    playButton.setAttribute('aria-label', playing ? '停止试音' : '播放试音');
    if (setup.mode === 'listening') {
      content.querySelector('#exam-start').disabled = setup.busy;
      content.querySelector('#exam-start').classList.toggle('disabled', setup.busy);
      return;
    }
    content.querySelector('#input-test').disabled = setup.busy;
    content.querySelector('#exam-start').disabled = !setup.checked || setup.busy;
    content.querySelector('#replay-test').disabled = setup.busy;
    content.querySelector('#retry-test').disabled = setup.busy;
    const hasRecording = content.querySelector('#speakingPreview').hasAttribute('src');
    content.querySelector('#input-test').hidden = hasRecording;
    for (const id of ['exam-start', 'retry-test', 'replay-test']) content.querySelector('#' + id).hidden = !hasRecording;
    for (const id of ['input-test', 'exam-start', 'retry-test', 'replay-test']) {
      const button = content.querySelector('#' + id);
      button?.classList.toggle('disabled', button.disabled);
    }
  }

  function audioView(controller, existingSound = null) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('浏览器无法播放考场音频');
    const sound = existingSound || new AudioCtx();
    const output = sound.createGain();
    output.gain.value = outputGain();
    const stopMeter = watchPlaybackLevel(sound, output);
    return { sound, output, controller, media: new Map(), stopMeter };
  }

  async function unlockExamAudio(sound) {
    let timer;
    try {
      await Promise.race([sound.resume(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('浏览器未允许播放考试音频。请点击重试，或在系统浏览器中打开。')), 5000);
      })]);
    } finally { clearTimeout(timer); }
  }

  function watchPlaybackLevel(context, output) {
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    output.connect(analyser).connect(context.destination);
    const samples = new Float32Array(analyser.fftSize);
    let frame;
    let envelope = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      const rms = Math.sqrt(energy / samples.length);
      envelope = Math.max(envelope * 0.83, rms);
      if (progress.dataset.signal === 'sound') {
        level.style.width = Math.min(100, Math.round(envelope * 430)) + '%';
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      analyser.disconnect();
      level.style.width = '0%';
    };
  }

  function connectPlaybackElement(media, view = live) {
    if (view?.sound) {
      const source = view.sound.createMediaElementSource(media);
      source.connect(view.output);
      media.volume = 1;
      const connection = { media, output: view.output };
      elementOutput = connection;
      return () => {
        source.disconnect();
        if (elementOutput === connection) elementOutput = null;
      };
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return () => {};
    let context;
    try {
      context = new AudioCtx();
      const output = context.createGain();
      output.gain.value = outputGain();
      context.createMediaElementSource(media).connect(output);
      media.volume = 1;
      const stopMeter = watchPlaybackLevel(context, output);
      const connection = { media, output };
      elementOutput = connection;
      void context.resume().catch(() => {});
      return () => {
        stopMeter();
        if (elementOutput === connection) elementOutput = null;
        void context.close().catch(() => {});
      };
    } catch (_) {
      if (context) void context.close().catch(() => {});
      return () => {};
    }
  }

  async function playExamPrompt(file, signal) {
    if (signal?.aborted) throw signal.reason || new DOMException('已取消', 'AbortError');
    const audio = new Audio(file);
    audio.preload = 'auto';
    audio.volume = outputGain();
    promptAudio = audio;
    const detachMeter = connectPlaybackElement(audio);
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error); else resolve();
      };
      const onEnded = () => finish();
      const onError = () => finish(new Error('录音提示音无法播放，请检查扬声器。'));
      const onAbort = () => { audio.pause(); finish(signal.reason || new DOMException('已取消', 'AbortError')); };
      audio.addEventListener('ended', onEnded, { once: true });
      audio.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
      audio.play().catch(onError);
    }).finally(() => {
      detachMeter();
      audio.pause();
      audio.currentTime = 0;
      if (promptAudio === audio) promptAudio = null;
    });
  }

  async function createMicCapture(sourceStream) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return { stream: sourceStream, close() {} };
    let context;
    try {
      context = new AudioCtx();
      await context.resume();
      const source = context.createMediaStreamSource(sourceStream);
      const gain = context.createGain();
      const destination = context.createMediaStreamDestination();
      gain.gain.value = Number(micVolume.value) / 100;
      source.connect(gain).connect(destination);
      const pipeline = {
        stream: destination.stream,
        gain,
        close() {
          if (activeMicGain === gain) activeMicGain = null;
          source.disconnect();
          gain.disconnect();
          void context.close().catch(() => {});
        }
      };
      activeMicGain = gain;
      return pipeline;
    } catch (_) {
      if (context) void context.close().catch(() => {});
      return { stream: sourceStream, close() {} };
    }
  }

  async function reinitializeMic(view, deviceId = '') {
    const constraints = { audio: deviceId ? { deviceId: { exact: deviceId } } : true };
    const source = await navigator.mediaDevices.getUserMedia(constraints);
    let pipeline;
    try {
      speakingThrowIfAborted(view.controller.signal);
      pipeline = await createMicCapture(source);
      speakingThrowIfAborted(view.controller.signal);
    } catch (error) {
      pipeline?.close();
      pipeline?.stream.getTracks().forEach(track => track.stop());
      source.getTracks().forEach(track => track.stop());
      throw error;
    }
    const previousSource = view.sourceStream;
    const previousPipeline = view.micPipeline;
    const previousStream = view.stream;
    view.sourceStream = source;
    view.micPipeline = pipeline;
    view.stream = pipeline.stream;
    previousPipeline?.close();
    previousStream?.getTracks().forEach(track => track.stop());
    previousSource?.getTracks().forEach(track => track.stop());
  }

  async function waitForMicRecovery(view, task, cause) {
    const options = ['<option value="">系统默认麦克风</option>'];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const [index, device] of devices.filter(item => item.kind === 'audioinput').entries()) {
        options.push('<option value="' + esc(device.deviceId) + '">' + esc(device.label || '麦克风 ' + (index + 1)) + '</option>');
      }
    } catch (_) { /* The default device remains available as a retry. */ }
    content.insertAdjacentHTML('beforeend', '<section class="exam-mic-recovery" role="alert">' +
      '<h2>本题录音没有完成</h2><p>此前已经完成的题目和录音已保存。请重新连接麦克风并重做本题，或跳过本题继续。</p>' +
      '<p class="exam-mic-error">' + esc(cause?.message || '录音设备已中断') + '</p>' +
      '<label>麦克风设备 <select id="exam-mic-device">' + options.join('') + '</select></label>' +
      '<div class="exam-actions"><button id="exam-mic-retry" type="button">重新连接并重试本题</button>' +
      '<button id="exam-mic-skip" class="exam-secondary" type="button">跳过本题，继续考试</button></div></section>');
    setPhase('录音设备异常');
    return new Promise(resolve => {
      const panel = content.querySelector('.exam-mic-recovery');
      const signal = view.controller.signal;
      const cleanup = result => {
        signal.removeEventListener('abort', onAbort);
        panel?.remove();
        resolve(result);
      };
      const onAbort = () => cleanup('abort');
      const retry = panel?.querySelector('#exam-mic-retry');
      const skip = panel?.querySelector('#exam-mic-skip');
      retry?.addEventListener('click', async () => {
        retry.disabled = true;
        skip.disabled = true;
        try {
          await reinitializeMic(view, panel.querySelector('#exam-mic-device')?.value || '');
          cleanup('retry');
        } catch (error) {
          const message = panel?.querySelector('.exam-mic-error');
          if (message) message.textContent = error.message || '麦克风无法连接，请选择其他设备后重试。';
          retry.disabled = false;
          skip.disabled = false;
        }
      });
      skip?.addEventListener('click', () => cleanup('skip'));
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function playTrialGuidance() {
    const controller = new AbortController();
    setup.busy = true;
    document.body.dataset.trialState = 'waiting';
    updateTrial();
    try {
      trialOutput = audioView(controller);
      // Start the audio context inside the click that enters the trial.
      const unlocked = unlockExamAudio(trialOutput.sound);
      void unlocked.catch(() => {});
      await countdown(trialOutput, '请等待', 5, controller.signal, 'number');
      await unlocked;
      document.body.dataset.trialState = 'guidance';
      setPhase('听语音', 'sound');
      await playSpeakingClips(trialOutput, [{ file: latest.cue('BJ_GUIDE_PDEJ') }]);
    } catch (_) {
      if (!controller.signal.aborted) report('未能播放佩戴耳机指引，请手动播放试音并确认扬声器。');
    } finally {
      trialOutput?.stopMeter();
      void trialOutput?.sound.close().catch(() => {});
      trialOutput = null;
      setPhase();
      document.body.dataset.trialState = 'idle';
      setup.busy = false;
      updateTrial();
    }
  }

  async function playTest() {
    if (setup.trialPlayback) {
      setup.trialPlayback.abort();
      return;
    }
    const controller = new AbortController();
    setup.trialPlayback = controller;
    setup.busy = true;
    updateTrial();
    try {
      report('');
      document.body.dataset.trialState = 'playing';
      setPhase('听语音', 'sound');
      await playExamPrompt(latest.cue('BJ_GUIDE_SAMPLE'), controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) report(error.message);
    }
    finally {
      trialOutput?.stopMeter();
      void trialOutput?.sound.close().catch(() => {});
      trialOutput = null;
      setPhase();
      document.body.dataset.trialState = content.querySelector('#speakingPreview').hasAttribute('src') ? 'review' : 'idle';
      setup.busy = false;
      setup.trialPlayback = null;
      updateTrial();
    }
  }

  async function recordTest() {
    if (previewOnly) { report('请先登录，登录后才能测试录音。'); return; }
    setup.busy = true;
    setup.checked = false;
    updateTrial();
    const preview = content.querySelector('#speakingPreview');
    preview.onended = null;
    speakingPreview({ root: content }, null);
    preview.hidden = true;
    updateTrial();
    let stream;
    let captureStream;
    let micPipeline;
    try {
      speakingCheckSupport();
      report('');
      setup.trialWave = null;
      document.body.dataset.trialState = 'instruction';
      setPhase('听指令', 'sound');
      // Some app browsers only accept a microphone request during the click.
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      try { await playExamPrompt(latest.cue('BK_START')); }
      catch (_) { /* Continue if a browser blocks the prompt audio. */ }
      micPipeline = await createMicCapture(stream);
      captureStream = micPipeline.stream;
      const trial = { controller: new AbortController() };
      report('');
      document.body.dataset.trialState = 'recording';
      setPhase('录音中', 'record');
      const capture = speakingCapture(captureStream, trial.controller.signal, trialSeconds * 1000, stream);
      const stopWave = showExamWave(captureStream, left => {
        waveRemaining.hidden = false;
        waveRemaining.textContent = '剩余' + Math.max(0, Math.ceil(left)) + '秒';
      }, trialSeconds);
      const recording = await capture.result.finally(() => {
        setup.trialWave = wave.getContext('2d')?.getImageData(0, 0, wave.width, wave.height);
        trial.controller.abort();
        stopWave();
      });
      await speakingWav(recording);
      speakingPreview({ root: content }, recording);
      preview.hidden = true;
    } catch (error) { report(error.name === 'NotAllowedError' ? '需要允许麦克风权限才能开考。' : error.message); }
    finally {
      micPipeline?.close();
      stream?.getTracks().forEach(track => track.stop());
      setPhase();
      document.body.dataset.trialState = preview.hasAttribute('src') ? 'review' : 'idle';
      setup.busy = false;
      updateTrial();
    }
    if (preview.hasAttribute('src')) await replayTrial();
  }

  async function replayTrial() {
    const preview = content.querySelector('#speakingPreview');
    setup.busy = true;
    updateTrial();
    document.body.dataset.trialState = 'replay';
    setPhase('听语音', 'sound');
    preview.currentTime = 0;
    preview.volume = outputGain();
    let frame;
    if (setup.trialWave) {
      const ctx = wave.getContext('2d');
      wave.hidden = false;
      const drawReplay = () => {
        ctx.putImageData(setup.trialWave, 0, 0);
        if (Number.isFinite(preview.duration) && preview.duration > 0) {
          ctx.fillStyle = '#827552';
          const x = Math.min(wave.width - 2, Math.floor(wave.width * preview.currentTime / preview.duration));
          ctx.fillRect(x, 0, 2, wave.height);
        }
        frame = requestAnimationFrame(drawReplay);
      };
      drawReplay();
    }
    const finish = checked => {
      cancelAnimationFrame(frame);
      wave.hidden = true;
      document.body.dataset.trialState = 'review';
      setPhase();
      setup.busy = false;
      setup.checked ||= checked;
      updateTrial();
      if (checked) report('');
    };
    preview.onended = () => finish(true);
    preview.onerror = () => { finish(false); report('回放未完成，请重试。'); };
    try { await preview.play(); }
    catch (_) { finish(false); report('请点击「录音回放」试听。'); }
  }

  function showExamWave(stream, onTick = null, duration = 0) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = wave.getContext('2d');
    if (!AudioCtx || !ctx) return () => {};
    const audio = new AudioCtx();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    void audio.resume().catch(() => {});
    const data = new Uint8Array(analyser.fftSize);
    const started = performance.now();
    // One fixed bin represents one horizontal time slice.  Keep completed
    // bins in place so the waveform grows from left to right instead of
    // becoming a scrolling "latest samples" window.
    const maxBins = Math.max(1, wave.width);
    const bins = Array.from({ length: maxBins }, () => ({ min: 128, max: 128, seen: false }));
    let frame;
    wave.hidden = false;
    waveRemaining.hidden = !duration;
    if (duration) waveRemaining.textContent = '剩余' + Math.ceil(duration) + '秒';
    ctx.clearRect(0, 0, wave.width, wave.height);
    function draw() {
      const { width, height } = wave;
      analyser.getByteTimeDomainData(data);
      const elapsed = Math.max(0, (performance.now() - started) / 1000);
      const progress = duration ? Math.min(1, elapsed / duration) : Math.min(1, elapsed / 60);
      const bin = Math.min(maxBins - 1, Math.floor(progress * maxBins));
      let min = 255;
      let max = 0;
      for (const value of data) {
        if (value < min) min = value;
        if (value > max) max = value;
      }
      const slot = bins[bin];
      slot.min = Math.min(slot.min, min);
      slot.max = Math.max(slot.max, max);
      slot.seen = true;
      ctx.fillStyle = '#060107';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#23383d';
      ctx.beginPath();
      for (let column = 1; column < 6; column++) {
        const x = Math.round(column * width / 6) + 0.5;
        ctx.moveTo(x, 0); ctx.lineTo(x, height);
      }
      for (const row of [1, 2]) {
        const y = Math.round(row * height / 3) + 0.5;
        ctx.moveTo(0, y); ctx.lineTo(width, y);
      }
      ctx.stroke();
      ctx.strokeStyle = '#56bf7f';
      ctx.beginPath();
      ctx.moveTo(0, height / 2); ctx.lineTo(width, height / 2);
      ctx.stroke();
      for (let index = 0; index <= bin; index++) {
        const item = bins[index];
        if (!item.seen) continue;
        const x = index + 0.5;
        const top = item.min * height / 256;
        const bottom = item.max * height / 256;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, Math.max(top + 1, bottom));
        ctx.stroke();
      }
      if (duration && onTick) onTick(Math.max(0, duration - elapsed));
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      wave.hidden = true;
      waveRemaining.hidden = true;
      waveRemaining.textContent = '';
      void audio.close().catch(() => {});
    };
  }

  async function countdown(view, label, seconds, signal = view.controller.signal, showClock = true) {
    setPhase(label, label === '录音中' ? 'record' : '');
    const numberOnly = showClock === 'number';
    trialCountdown.hidden = !numberOnly;
    clockPanel.hidden = !showClock || numberOnly || seconds < 1;
    clockPanel.classList.toggle('exam-clock-short',
      label === '请确认作答' || label === '答题准备' && document.body.classList.contains('exam-listening'));
    timer.max = seconds;
    const end = performance.now() + seconds * 1000;
    return new Promise((resolve, reject) => {
      let tick;
      const cancel = () => { clearTimeout(tick); reject(signal.reason); };
      if (signal.aborted) return cancel();
      signal.addEventListener('abort', cancel, { once: true });
      function update() {
        const left = Math.max(0, (end - performance.now()) / 1000);
        const elapsed = Math.min(seconds, Math.max(0, seconds - left));
        timer.value = elapsed;
        const remaining = Math.ceil(left);
        if (remaining !== lastRemaining) {
          if (numberOnly) trialCountdown.textContent = String(remaining);
          else position.innerHTML = '<b>' + Math.ceil(elapsed) + '</b> / ' + seconds;
          lastRemaining = remaining;
        }
        if (left > 0) tick = setTimeout(update, Math.min(left * 1000, 100));
        else { signal.removeEventListener('abort', cancel); resolve(); }
      }
      let lastRemaining;
      update();
    });
  }

  function title(heading) {
    content.innerHTML = '<header class="exam-section-title"><h1 id="exam-title">' + esc(heading) + '</h1></header>';
    content.scrollTop = 0;
  }

  function partTitle(heading) {
    content.innerHTML = '<div class="exam-part-title"><h1 id="exam-title">' + esc(heading) + '</h1></div>';
    content.scrollTop = 0;
  }

  function renderListening(view) {
    const { block, page } = view;
    title(block.title);
    content.dataset.listeningMode = view.listeningMode || '';
    const from = block.from + page * 5;
    const to = Math.min(from + 5, block.to);
    const items = listening.questions.slice(from, to);
    const directions = block.from === 0
      ? 'In Section A, you will hear ten short conversations between two speakers.'
      : 'In Section B, you will hear passages and a longer conversation.';
    const recorded = view.paperId === latest?.paperId;
    const reviewing = view.listeningMode === 'review';
    const showDirections = !recorded && view.listeningMode === 'preview';
    const recordedPages = view.listeningPages;
    const pageIndex = recordedPages ? view.listeningPageIndex : page;
    const pageCount = recordedPages ? recordedPages.length : recorded ? 0 : Math.ceil((block.to - block.from) / 5);
    if (recorded || reviewing) {
      const relation = reviewing ? 'beforebegin' : 'afterend';
      content.querySelector('.exam-section-title').insertAdjacentHTML(relation, '<p class="exam-listening-directions" id="exam-listening-directions"></p>');
    }
    content.insertAdjacentHTML('beforeend',
      '<div class="exam-list exam-list-recorded ' + (block.from === 0 ? 'exam-list-section-a' : 'exam-list-section-b') + '">' +
      (showDirections ? '<p class="exam-directions"><b>Directions:</b> ' + directions + '</p>' : '') +
      items.map((item, offset) => {
        const index = from + offset;
        const finalInSection = index === block.to - 1;
        return '<div class="exam-question' + (view.activeListeningQuestion === index ? ' is-current' : '') + (finalInSection ? ' is-section-last' : '') + '" id="exam-question-' + index + '" role="group" aria-labelledby="exam-question-label-' + index + '"><span class="exam-question-number" id="exam-question-label-' + index + '">' + (index + 1) + '.</span>' +
        item.options.map((option, answer) => '<label class="exam-option"><input type="radio" name="listen-' + index + '" value="' + answer +
          '" data-listen="' + index + '"' + (view.choices[index] === answer ? ' checked' : '') + '> ' +
          '<span>' + String.fromCharCode(65 + answer) + '. ' + renderImportedExamText(option) + '</span></label>').join('') + '</div>';
    }).join('') + '</div>' + (pageCount > 1 && view.listeningMode !== 'review'
      ? '<div class="exam-page-controls"><button id="exam-prev-page" type="button"' + (pageIndex === 0 ? ' disabled' : '') + '>上一页</button>' +
        '<button id="exam-next-page" type="button"' + (pageIndex + 1 === pageCount ? ' disabled' : '') + '>下一页</button></div>' : ''));
    for (const [id, step] of [['exam-prev-page', -1], ['exam-next-page', 1]]) {
      content.querySelector('#' + id)?.addEventListener('click', () => {
        if (recordedPages) showRecordedListeningPage(view, pageIndex + step);
        else { view.page += step; renderListening(view); }
        const same = content.querySelector('#' + id);
        (same?.disabled ? content.querySelector(step === 1 ? '#exam-prev-page' : '#exam-next-page') : same)?.focus();
      });
    }
    updateRecordedListeningDirection(view);
    updateListeningNavigation(view);
  }

  function showRecordedListeningPage(view, index) {
    const entry = view.listeningPages[index];
    if (!entry) return;
    view.listeningPageIndex = index;
    view.block = entry.block;
    view.page = entry.page;
    renderListening(view);
  }

  function updateRecordedListeningDirection(view) {
    const node = content.querySelector('#exam-listening-directions');
    if (!node) return;
    const text = view.listeningDirection || '';
    node.hidden = !text;
    node.classList.toggle('exam-listening-review-tip', view.listeningMode === 'review');
    node.innerHTML = /^(In Section |At the end |After you |Now you |The passages |When you )/.test(text)
      ? '<b>Directions:</b> ' + esc(text) : esc(text);
  }

  function updateListeningNavigation(view) {
    navigatorPanel.hidden = !view.block;
    if (navigatorPanel.hidden) return;
    document.querySelector('#exam-answered').textContent = '已答 ' + view.choices.filter(value => value !== null).length + '/20';
    numberButtons.forEach((button, index) => {
      const mode = view.listeningMode;
      button.disabled = recordedListeningNavigationDisabled(mode, index, view.block);
      button.classList.toggle('exam-answered', view.choices[index] !== null);
      button.classList.toggle('exam-flagged', view.flaggedQuestions.has(index));
      if (mode === 'mark') {
        button.setAttribute('aria-pressed', String(view.flaggedQuestions.has(index)));
        button.setAttribute('aria-label', '标记第 ' + (index + 1) + ' 题');
      } else {
        button.removeAttribute('aria-pressed');
        button.setAttribute('aria-label', '第 ' + (index + 1) + ' 题');
      }
      if (mode === 'review' && index === view.activeListeningQuestion) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
  }

  function setPageTurning(view, visible) {
    view.pageTurning = visible;
    content.querySelector('.exam-page-controls')?.toggleAttribute('hidden', !visible);
  }

  async function runListening(view) {
    setScreen('listening', '听力');
    if (view.paperId === latest?.paperId) {
      await runRecordedListening(view);
      return;
    }
    const { blocks } = examListeningCues(listening);
    const playLegacyClip = ([start, end], label = '放音') => {
      setPhase(label, 'sound');
      return playSpeakingClips(view, [{ file: listening.audioFile, start, end }]);
    };
    for (const block of blocks) {
      if (block.to <= view.nextListening) continue;
      const firstQuestion = Math.max(block.from, view.nextListening);
      view.block = block;
      view.page = listeningQuestionPage(block, firstQuestion);
      if (firstQuestion === block.from && view.listeningStage !== 'question') {
        view.listeningMode = 'preview';
        renderListening(view);
        await playLegacyClip(block.intro);
        await countdown(view, '答题准备', block.preview);
        view.listeningStage = 'question';
        saveRun(view);
      }
      view.listeningMode = 'mark';
      view.activeListeningQuestion = null;
      renderListening(view);
      setPageTurning(view, false);
      if (block.passage) await playLegacyClip(block.passage);
      for (let index = firstQuestion; index < block.to; index++) {
        view.activeListeningQuestion = index;
        view.page = listeningQuestionPage(block, index);
        renderListening(view);
        setPageTurning(view, false);
        content.querySelector('#exam-question-' + index)?.scrollIntoView();
        await playLegacyClip(block.questions[index - block.from], block.passage ? '听问题' : '放音');
        await countdown(view, '请选择', 7);
        view.nextListening = index + 1;
        view.listeningStage = view.nextListening === block.to ? 'preview' : 'question';
        saveRun(view);
      }
      view.activeListeningQuestion = null;
    }
    view.listeningMode = 'review';
    view.listeningPages = recordedListeningPages(blocks);
    view.listeningDirection = '请检查选择题答案，点击右侧题号直接进入该题答题界面';
    showRecordedListeningPage(view, 0);
    if (latest) await playRecordedAudio(view, [latest.cue('tlksjs')], '听指令');
    await countdown(view, '请确认作答', 80);
    view.listeningMode = null;
    view.listeningPages = null;
    view.block = null;
    view.listeningComplete = true;
    updateListeningNavigation(view);
    saveRun(view);
    if (view.mode === 'full' && latest) await recordedRest(view, 30);
  }

  function playRecordedAudio(view, files, label = '放音') {
    setPhase(label, 'sound');
    return playSpeakingClips(view, files.map(file => ({ file })));
  }

  async function runRecordedListening(view) {
    const [sectionA, ...sectionB] = latest.listeningBlocks;
    const pagesA = recordedListeningPages([sectionA]);
    const pagesB = recordedListeningPages(sectionB);
    const playDirections = async (files, lines) => {
      for (const [index, file] of files.entries()) {
        view.listeningDirection = lines[index];
        updateRecordedListeningDirection(view);
        await playRecordedAudio(view, [file]);
      }
    };
    if (view.nextListening === 0 && view.listeningStage !== 'question') {
      setScreen('listen-intro', '');
      partTitle('Ⅰ. Listening Comprehension');
      await playRecordedAudio(view, [latest.cue('beikong/LC_begin')], '');
    }
    setScreen('listening', '听力');
    for (const block of latest.listeningBlocks) {
      if (block.to <= view.nextListening) continue;
      const firstQuestion = Math.max(block.from, view.nextListening);
      const previewBlock = firstQuestion === block.from && view.listeningStage !== 'question';
      view.listeningMode = 'preview';
      view.listeningDirection = '';
      if (previewBlock && (block === sectionA || block === sectionB[0])) {
        const isA = block === sectionA;
        view.listeningPages = isA ? pagesA : pagesB;
        showRecordedListeningPage(view, 0);
        await playDirections(isA ? block.intro : latest.listeningIntroB, isA
          ? latest.listeningDirectionsA : latest.listeningDirectionsB);
      }
      if (previewBlock && block !== sectionA) {
        view.listeningPages = null;
        view.listeningDirection = '';
        view.block = block;
        view.page = 0;
        renderListening(view);
        await playDirections(block.intro, [block.direction]);
      }
      if (previewBlock) await countdown(view, '答题准备', block.preview);
      view.listeningMode = 'mark';
      if (previewBlock) {
        view.listeningStage = 'question';
        saveRun(view);
        updateListeningNavigation(view);
        await playRecordedAudio(view, [latest.cue('du')], '听指令');
      }
      view.block = block;
      view.page = listeningQuestionPage(block, firstQuestion);
      view.listeningPages = null;
      view.listeningDirection = '';
      renderListening(view);
      setPageTurning(view, false);
      if (block.passage) await playRecordedAudio(view, [block.passage]);
      for (let index = firstQuestion; index < block.to; index++) {
        view.activeListeningQuestion = index;
        view.block = block;
        view.page = listeningQuestionPage(block, index);
        renderListening(view);
        setPageTurning(view, false);
        content.querySelector('#exam-question-' + index)?.scrollIntoView();
        await playRecordedAudio(view, [listening.questions[index].audio], block.passage ? '听问题' : '放音');
        await countdown(view, '请选择', 7);
        view.nextListening = index + 1;
        view.listeningStage = view.nextListening === block.to ? 'preview' : 'question';
        saveRun(view);
      }
      view.activeListeningQuestion = null;
    }
    view.listeningMode = 'review';
    view.activeListeningQuestion = null;
    view.listeningPages = [...pagesA, ...pagesB];
    view.listeningDirection = '请检查选择题答案，点击右侧题号直接进入该题答题界面';
    showRecordedListeningPage(view, 0);
    await playRecordedAudio(view, [latest.cue('tlksjs')], '听指令');
    await countdown(view, '请确认作答', 80);
    view.listeningMode = null;
    view.listeningPages = null;
    view.block = null;
    view.listeningComplete = true;
    updateListeningNavigation(view);
    saveRun(view);
    if (view.mode === 'full') await recordedRest(view, 30);
  }

  async function recordedRest(view, seconds) {
    const file = seconds === 30 ? 'break30' : 'break';
    setScreen('break', seconds === 10 ? '听说' : '');
    content.replaceChildren();
    content.scrollTop = 0;
    const image = document.createElement('img');
    image.className = 'exam-rest-image';
    image.id = 'exam-title';
    image.alt = '休息提示';
    image.src = 'img/exam-assets/shanghai-2027-1/oralstu-examination/beikong/' + (seconds === 30 ? 'break3' : 'break') + '.png';
    content.append(image);
    const audio = playSpeakingClips(view, [{ file: latest.cue(file), end: seconds }]);
    await Promise.all([audio, countdown(view, '请等待', seconds)]);
  }

  async function playOralDirections(view, file, { keepFrame = false, showClock = false } = {}) {
    const video = document.createElement('video');
    video.className = 'exam-directions-video';
    video.playsInline = true;
    video.volume = outputGain();
    video.src = view.videoUrls.get(file) || file;
    content.append(video);
    view.video = video;
    const signal = view.controller.signal;
    setPhase('播放视频', 'sound');
    const detachMeter = connectPlaybackElement(video);
    const updateVideoClock = () => {
      if (!Number.isFinite(video.duration)) return;
      clockPanel.hidden = false;
      timer.max = video.duration;
      timer.value = video.currentTime;
      position.innerHTML = '<b>' + Math.round(video.currentTime) + '</b> / ' + Math.round(video.duration);
    };
    if (showClock) {
      video.addEventListener('loadedmetadata', updateVideoClock, { once: true });
      video.addEventListener('timeupdate', updateVideoClock);
    }
    try {
      await playExamVideoWithRecovery(view, video, file, signal);
    } finally {
      video.removeEventListener('loadedmetadata', updateVideoClock);
      video.removeEventListener('timeupdate', updateVideoClock);
      detachMeter();
      video.pause();
      if (!keepFrame || signal.aborted) {
        video.remove();
        view.video = null;
      }
    }
  }

  async function playExamVideoWithRecovery(view, video, file, signal) {
    const retries = [
      { label: '立即重试', reload: 'load' },
      { label: '下一次界面更新后重试', reload: 'frame' },
      { label: '1 秒后重试', delay: 1000, reload: 'refresh' },
      { label: '5 秒后重试', delay: 5000, reload: 'refresh' }
    ];
    const status = document.createElement('p');
    status.className = 'exam-media-recovery';
    status.setAttribute('role', 'status');
    content.append(status);
    const delay = milliseconds => new Promise((resolve, reject) => {
      const timer = setTimeout(done, milliseconds);
      const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
      function done() { signal.removeEventListener('abort', abort); resolve(); }
      if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    });
    const nextFrame = () => new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      let frame;
      const finish = () => { signal.removeEventListener('abort', abort); resolve(); };
      const abort = () => {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        else clearTimeout(frame);
        signal.removeEventListener('abort', abort);
        reject(signal.reason);
      };
      frame = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(finish) : setTimeout(finish, 0);
      signal.addEventListener('abort', abort, { once: true });
    });
    const refreshVideoSource = async () => {
      const blob = await speakingWithTimeout(signal, 30000, async requestSignal => {
        const response = await fetch(file, { signal: requestSignal, cache: 'reload' });
        if (!response.ok) throw new Error('视频资源返回 HTTP ' + response.status);
        return response.blob();
      });
      const oldUrl = view.videoUrls.get(file);
      const newUrl = URL.createObjectURL(blob);
      view.videoUrls.set(file, newUrl);
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.src = newUrl;
      video.load();
      if (oldUrl?.startsWith('blob:')) URL.revokeObjectURL(oldUrl);
    };
    let lastError;
    try {
      for (let attempt = 0; attempt <= retries.length; attempt++) {
        speakingThrowIfAborted(signal);
        const retry = retries[attempt - 1];
        if (retry) {
          status.textContent = '视频播放中断，' + retry.label + '（' + attempt + '/' + retries.length + '）…';
          setPhase('重新载入视频');
          try {
            if (retry.delay) await delay(retry.delay);
            if (retry.reload === 'frame') await nextFrame();
            if (retry.reload === 'refresh') await refreshVideoSource();
          } catch (error) {
            if (signal.aborted) throw error;
            lastError = error;
            continue;
          }
        }
        try {
          await new Promise((resolve, reject) => {
            let timeout;
            const cleanup = () => {
              clearTimeout(timeout);
              signal.removeEventListener('abort', onAbort);
              video.removeEventListener('error', onError);
              video.removeEventListener('ended', onEnd);
            };
            const onAbort = () => { cleanup(); reject(signal.reason); };
            const onError = () => { cleanup(); reject(new Error(video.error?.message || '考场视频播放中断。')); };
            const onEnd = () => { cleanup(); resolve(); };
            timeout = setTimeout(onError, 45000);
            video.addEventListener('error', onError, { once: true });
            video.addEventListener('ended', onEnd, { once: true });
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
            if (retry?.reload === 'load' || retry?.reload === 'frame') video.load();
            video.play().catch(onError);
          });
          status.remove();
          return;
        } catch (error) {
          if (signal.aborted) throw error;
          lastError = error;
        }
      }
      throw new Error('考场视频重试 4 次后仍无法播放：' + (lastError?.message || '请退出并续做。'));
    } finally { status.remove(); }
  }

  async function runOral(view) {
    setScreen('oral', '听说');
    const recorded = view.paperId === latest?.paperId;
    const resumeAt = view.nextOral;
    if (recorded && resumeAt === 0) {
      partTitle('Ⅱ. Listening and Speaking');
      await playRecordedAudio(view, [latest.cue('beikong/LS_begin')], '');
    }
    let section = -1;
    let item = 0;
    for (const [index, task] of paper.entries()) {
      speakingThrowIfAborted(view.controller.signal);
      const firstInGroup = task.groupId !== paper[index - 1]?.groupId;
      if (firstInGroup) {
        if (index >= resumeAt) {
          if (recorded && index && index !== resumeAt) await recordedRest(view, 10);
          setScreen('oral', '听说');
        }
        section++;
        item = 0;
      }
      item++;
      if (index < resumeAt) continue;
      const heading = (task.part || 'II') + '-Section ' + (task.section || String.fromCharCode(65 + section));
      title(heading);
      if (recorded) {
        if (task.introVideo) await playOralDirections(view, task.introVideo, { showClock: task.introVideoHasDuration });
        await renderRecordedOralTask(view, task, heading, item, resumeAt > 0 && index === resumeAt);
      } else {
        if (firstInGroup && task.intro) {
          setPhase('听指令', 'sound');
          await playSpeakingClips(view, [task.intro]);
        } else if (firstInGroup && oralVideos[section]) await playOralDirections(view, oralVideos[section]);
        const clips = firstInGroup && videoReplacesFirstAudio.has(section) && /宝山/.test(task.source) ? [] : task.audio;
        if (clips.length) {
          setPhase('放音', 'sound');
          await playSpeakingClips(view, clips);
        }
        title(heading);
        if (!task.hidePrompt) {
          const prefix = section === 5 ? '<b>Questions:</b><br>' : '';
          const number = section === 0 || section === 5 ? '<span class="exam-item-number">' + item + '.</span>' : '';
          content.insertAdjacentHTML('beforeend', '<div class="exam-prompt" data-kind="' + task.kind + '">' +
            prefix + number + renderImportedExamText(task.scenario) + '</div>');
        }
        if (task.prepare) await countdown(view, '答题准备', task.prepare);
      }
      setPhase('听指令', 'sound');
      try { await playExamPrompt(recorded ? latest.cue('beikong/start') : SPEAKING_START_SOUND, view.controller.signal); }
      catch (error) {
        if (view.controller.signal.aborted) throw error;
        speakingCue(view);
      }
      if (!recorded) await countdown(view, '请等待', 0.22);
      let recording;
      let skipped = false;
      let retried = false;
      while (!recording && !skipped) {
        speakingThrowIfAborted(view.controller.signal);
        if (retried) {
          try { await playExamPrompt(recorded ? latest.cue('beikong/start') : SPEAKING_START_SOUND, view.controller.signal); }
          catch (error) { if (view.controller.signal.aborted) throw error; }
        }
        retried = true;
        try {
          if (!view.sourceStream?.getAudioTracks().some(track => track.readyState === 'live') ||
              !view.stream?.getAudioTracks().some(track => track.readyState === 'live')) {
            throw new Error('麦克风音轨已中断。');
          }
          const capture = speakingCapture(view.stream, view.controller.signal, task.duration * 1000, view.sourceStream);
          const clock = new AbortController();
          void countdown(view, '录音中', task.duration, clock.signal).catch(() => {});
          recording = await capture.result.finally(() => clock.abort());
          if (!recording.size) throw new Error('本题没有收到有效录音。');
        } catch (error) {
          if (view.controller.signal.aborted) throw error;
          const action = await waitForMicRecovery(view, task, error);
          if (action === 'abort') speakingThrowIfAborted(view.controller.signal);
          skipped = action === 'skip';
          if (skipped) {
            view.skippedOral = [...new Set([...(view.skippedOral || []), task.id])];
            view.nextOral = index + 1;
            saveRun(view);
            setPhase('已跳过本题');
          }
        }
      }
      if (skipped) continue;
      // An aborted MediaRecorder can still produce a partial blob.
      speakingThrowIfAborted(view.controller.signal);
      if (!recording.size) throw new Error('本题未收到有效录音，续做时会从本题重来。');
      const saved = storeSpeakingAnswer(view, task, recording).then(answer => {
        if (!answer.row.audio) throw new Error('本题录音保存失败，续做时会从本题重来。');
        view.answers.push(answer);
        view.nextOral = index + 1;
        queueSpeakingExamGrade(view, answer);
        saveRun(view);
      });
      void saved.catch(() => {});
      try {
        setPhase('听指令', 'sound');
        try { await playExamPrompt(recorded ? latest.cue('beikong/stop') : SPEAKING_STOP_SOUND, view.controller.signal); }
        catch (error) {
          if (view.controller.signal.aborted) throw error;
        }
      } finally {
        view.video?.remove();
        view.video = null;
        await saved;
      }
    }
  }

  async function renderRecordedOralTask(view, task, heading, item, resumed) {
    title(heading);
    if (task.promptVideo) {
      await playOralDirections(view, task.promptVideo, { keepFrame: true, showClock: true });
      return;
    }
    if (task.figures?.length) {
      renderStoryFrame(task.figures[0]);
      await playRecordedAudio(view, task.audio.map(clip => clip.file));
      await countdown(view, '答题准备', 10);
      for (const image of task.figures.slice(1)) {
        renderStoryFrame(image);
        await countdown(view, '答题准备', 5);
      }
      renderStoryFrame(task.figures[0]);
      await countdown(view, '答题准备', 30);
      return;
    }
    if (task.section === 'F') {
      const prompts = view.paper.filter(entry => entry.section === 'F');
      content.insertAdjacentHTML('beforeend', '<div class="exam-recorded-questions"><strong>Questions:</strong>' +
        prompts.map((entry, index) => '<div data-oral-question="' + (index + 1) + '"><span>' + (index + 1) +
          '.</span><p>' + esc(entry.scenario) + '</p></div>').join('') + '</div>');
      if (item === 1 || resumed) await playRecordedAudio(view, [prompts[0].audio[0].file]);
      for (const prompt of content.querySelectorAll('[data-oral-question]')) prompt.hidden = Number(prompt.dataset.oralQuestion) !== item;
    } else {
      content.insertAdjacentHTML('beforeend', '<div class="exam-prompt" data-kind="' + task.kind + '">' +
        (task.promptHeading ? '<span class="exam-prompt-heading">' + esc(task.promptHeading) + '</span>' : '') +
        (task.section === 'A' ? '<span class="exam-item-number">' + item + '.</span>' : '') + esc(task.scenario) + '</div>');
    }
    const audio = task.section === 'F' ? task.audio.slice(-1) : task.audio;
    if (audio.length) await playRecordedAudio(view, audio.map(clip => clip.file));
    if (task.prepare) await countdown(view, '答题准备', task.prepare);
  }

  function renderStoryFrame(file) {
    content.querySelector('.exam-story-frame')?.remove();
    const figure = document.createElement('img');
    figure.src = file;
    figure.alt = '故事配图';
    figure.className = 'exam-story-frame';
    content.append(figure);
  }

  async function start() {
    if (previewOnly) { report('请先登录，登录后才能开始录音和评分。'); return; }
    if (live || !setup.checked || setup.busy) return;
    const closeRun = setup.closeRunId ? speakingExamRestartGradeSource(betaRevisionRows(historyKey), setup.closeRunId,
      selectedPaperId, setup.mode, listening?.id ?? null, paper, listening?.questions.length || 0) : null;
    const resumed = betaRevisionRows(historyKey).find(run => run.id === setup.resumeId);
    const point = fullExamCheckpoint(resumed, paper, listening?.questions.length || 0);
    if (setup.resumeId && (!point || resumed.paperId !== selectedPaperId ||
        (setup.mode !== 'speaking' && resumed.listeningId !== listening?.id) || (resumed.mode || 'full') !== setup.mode)) {
      renderSetup();
      report('上次作答已更新，请重新选择。');
      return;
    }
    setup.busy = true;
    updateTrial();
    const preload = setup.preload && !setup.preload.controller.signal.aborted && setup.preload.owner === currentUser() &&
      setup.preload.paperId === selectedPaperId && setup.preload.mode === setup.mode ? setup.preload : null;
    report(preload ? '正在使用试音阶段预加载的试卷资源…' : '正在载入试卷音频和配图…');
    let view;
    let reason = '';
    try {
      const controller = preload?.controller || new AbortController();
      view = {
        ...audioView(controller, preload?.sound), root: content, owner: currentUser(),
        id: resumed?.id || betaRevisionId(), timestamp: resumed?.timestamp || Date.now(),
        savedAt: resumed?.updatedAt || 0, closeRunId: setup.closeRunId,
        mode: setup.mode, paperId: selectedPaperId, listeningId: listening?.id ?? null,
        scorer: resumed?.scorer || getSetting('speakingScorer', 'dual'),
        choices: Array.from({ length: listening?.questions.length || 0 }, (_, index) => resumed?.choices?.[index] ?? null),
        nextListening: point?.nextListening ?? 0, nextOral: point?.nextOral ?? 0, listeningComplete: Boolean(resumed?.listeningComplete),
        listeningStage: point?.listeningStage || 'preview',
        answers: [], recordingIds: resumed?.recordings || [], paper, videoUrls: new Map(),
        flaggedQuestions: new Set(resumed?.flaggedQuestions || []), skippedOral: [...(resumed?.skippedOral || [])], complete: false,
        sourceStream: null, micPipeline: null,
        interruptions: [...(resumed?.interruptions || [])], interruptionStartedAt: null, lastExitAt: resumed?.lastExitAt || null
      };
      speakingView = live = view;
      const preloading = preload && setup.preloadPromise;
      if (preload) {
        view.media = preload.media;
        view.videoUrls = preload.videoUrls;
        view.loadedImages = preload.loadedImages;
        setup.preload = null;
        setup.preloadPromise = null;
      }
      const audioReady = unlockExamAudio(view.sound);
      void audioReady.catch(() => {});
      if (view.mode !== 'listening') {
        speakingCheckSupport();
        view.sourceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        view.micPipeline = await createMicCapture(view.sourceStream);
        view.stream = view.micPipeline.stream;
      }
      if (setup.retryAssets && setup.retryAssets.owner === view.owner && setup.retryAssets.paperId === view.paperId && setup.retryAssets.mode === view.mode) {
        view.media = setup.retryAssets.media;
        view.videoUrls = setup.retryAssets.videoUrls;
        view.loadedImages = setup.retryAssets.loadedImages;
        view.failedMedia = setup.retryAssets.failedMedia || [];
        setup.retryAssets = null;
      }
      if (preload) {
        await preloading;
        view.failedMedia = preload.failedMedia || [];
      }
      if (!Object.prototype.hasOwnProperty.call(SPEAKING_SCORERS, view.scorer)) view.scorer = 'dual';
      await audioReady;
      setScreen('loading', '加载资源');
      setPhase();
      content.innerHTML = '<div class="exam-wait-screen"><h1 id="exam-title">加载资源</h1>' +
        '<p id="exam-load-status" class="exam-load-status" role="status">正在加载试题资源，请稍后</p><div class="exam-load"><progress max="100" value="0" aria-label="试题资源加载进度"></progress><span>0%</span></div></div>';
      let loadTip = 0;
      view.loadHintTimer = setInterval(() => {
        const status = content.querySelector('#exam-load-status');
        if (status) status.textContent = ['大文件正在载入，请稍候…', '图像解码完成后才会计入进度…',
          '已载入资源会保留，失败项会自动重试…'][loadTip++ % 3];
      }, 60000);
      await loadSpeakingExamMedia(view, percent => {
        const load = content.querySelector('.exam-load');
        if (!load) return;
        load.querySelector('progress').value = percent;
        load.querySelector('span').textContent = percent + '%';
      });
      if (view.recordingIds.length) view.answers = await loadStoredAnswers(view, view.recordingIds);
      let abandonedAnswers = [];
      if (closeRun?.recordings.length) {
        abandonedAnswers = await loadStoredAnswers(view, closeRun.recordings);
      }
      queueMissingExamGrades(view);
      document.body.classList.add('exam-running');
      returnLink.hidden = true;
      exit.hidden = false;
      setScreen('ready', '准备就绪');
      content.innerHTML = '<div class="exam-wait-screen"><h1 id="exam-title">试卷资源下载成功，考试准备就绪</h1>' +
        '<span class="exam-ready-mark" aria-hidden="true"></span><p class="exam-wait-note">不要再乱动耳机、键盘、鼠标等设备，请安静等待考试！</p></div>';
      await countdown(view, '', 1.5, view.controller.signal, false);
      view.started = true;
      saveRun(view);
      if (abandonedAnswers.length) queueMissingExamGrades(view, abandonedAnswers, closeRun.scorer || view.scorer);
      if (view.mode !== 'speaking' && !view.listeningComplete) {
        if (view.nextListening === 0 && view.listeningStage !== 'question') {
          const recordedOpening = view.paperId === latest?.paperId;
          setScreen('opening', '');
          const openingCopy = recordedOpening
            ? 'The Listening and Speaking test of 2027 College Entrance Examination<br>Shanghai English Paper now begins.'
            : 'The Listening and Speaking test of the Shanghai English Paper now begins.';
          content.innerHTML = '<div class="exam-wait-screen exam-announce"><h1 id="exam-title" lang="en">' +
            openingCopy + '</h1>' +
            '<p class="exam-wait-note"><span class="exam-announce-copy">请考生做好 <em>“听音”</em> 和 <em>“答题”</em> 准备</span></p></div>';
          if (recordedOpening) await countdown(view, '', 1, view.controller.signal, false);
          setPhase('请等待', 'sound');
          await playSpeakingClips(view, [recordedOpening
            ? { file: latest.cue('beikong/ExaminationBegins') }
            : { file: listening.audioFile, start: 0, end: examListeningCues(listening).openingEnd }]);
        }
        await runListening(view);
      }
      saveRun(view);
      if (view.mode !== 'listening') await runOral(view);
      setPhase('考试结束');
      const panelRect = document.querySelector('.exam-layout').getBoundingClientRect();
      const viewport = document.documentElement;
      submitDialog.style.setProperty('--exam-submit-inset', [panelRect.top, viewport.clientWidth - panelRect.right,
        viewport.clientHeight - panelRect.bottom, panelRect.left].map(value => Math.max(0, value) + 'px').join(' '));
      openExamDialog(submitDialog);
      view.complete = true;
      try {
        if (!saveRun(view)) throw new Error('作答记录已在其他页面更新。');
      } catch (error) {
        view.complete = false;
        throw new Error(error.name === 'QuotaExceededError' ? '交卷保存失败，浏览器存储空间不足。' : '交卷保存失败：' + error.message);
      }
      let deadline;
      const sync = flushSettingSync();
      view.submissionSynced = true === await Promise.race([sync, new Promise(resolve => {
        deadline = setTimeout(() => resolve(false), 6000);
      })]).finally(() => clearTimeout(deadline));
    } catch (error) {
      reason = view?.exitRequested ? '已保存完成的作答。下次将从中断的题目重新开始。'
        : error?.name === 'NotAllowedError' ? '需要允许麦克风权限才能开考。仅听力模拟不需要麦克风。'
        : error?.message || '未能开始模拟，请刷新页面后重试。';
    }
    finally {
      const retainAssets = Boolean(view && !view.started && !view.controller.signal.aborted &&
        ['trial', 'loading', 'ready'].includes(document.body.dataset.examScreen));
      if (retainAssets) setup.retryAssets = {
        owner: view.owner, paperId: view.paperId, mode: view.mode,
        media: view.media, videoUrls: view.videoUrls, loadedImages: view.loadedImages || new Set(),
        failedMedia: view.failedMedia || []
      };
      if (view?.loadHintTimer) clearInterval(view.loadHintTimer);
      if (view) {
        view.controller.abort();
        if (!retainAssets) for (const url of view.videoUrls.values()) URL.revokeObjectURL(url);
      }
      view?.micPipeline?.close();
      view?.sourceStream?.getTracks().forEach(track => track.stop());
      view?.stream?.getTracks().forEach(track => track.stop());
      if (view) view.stream = null;
      view?.stopMeter();
      if (view?.sound) void view.sound.close().catch(() => {});
      if (view) view.sound = null;
      live = null;
      exit.hidden = true;
      returnLink.hidden = false;
      document.body.classList.remove('exam-running');
      if (exitDialog.hasAttribute('open')) closeExamDialog(exitDialog);
      if (submitDialog.hasAttribute('open')) closeExamDialog(submitDialog);
      if (view?.started) {
        if (view.complete) renderResult(view);
        else {
          view.choices = fullExamSavedChoices(view);
          let saved = false;
          try {
            saved = saveRun(view);
            if (saved) flushSettingSync();
            else reason = '作答记录已在其他页面更新。请返回选卷查看最新记录。';
          } catch {
            reason = (reason ? reason + ' ' : '') + '浏览器未能保存最新进度，请返回选卷查看上一次保存。';
          }
          renderReview(view, reason, true, saved);
          queueMissingExamGrades(view);
        }
      }
      else {
        if (view && !retainAssets) for (const url of view.videoUrls.values()) URL.revokeObjectURL(url);
        if (document.body.dataset.examScreen === 'loading' || document.body.dataset.examScreen === 'ready') {
          setScreen('loading', '加载失败');
          setPhase();
          content.innerHTML = '<section class="exam-wait-screen"><h1 id="exam-title">加载失败</h1>' +
            '<p role="status">' + esc(reason || '试卷资源加载失败，请重试。') + '</p>' +
            (view?.failedMedia?.length ? '<p>已加载资源会保留；点击后仅重试尚未完成的资源。</p>' : '') +
            '<button type="button" class="exam-button" id="exam-load-retry">仅重试失败资源</button>' +
            '<button type="button" class="exam-button" id="exam-load-back">返回选卷</button></section>';
          setup.busy = false;
          content.querySelector('#exam-load-retry').addEventListener('click', () => {
            const retry = content.querySelector('#exam-load-retry');
            const back = content.querySelector('#exam-load-back');
            retry.disabled = true;
            back.disabled = true;
            void start();
          });
          content.querySelector('#exam-load-back').addEventListener('click', renderSetup);
        } else {
          setup.busy = false;
          updateTrial();
          report(reason);
        }
      }
    }
  }

  async function loadSpeakingExamMedia(view, onProgress) {
    const recorded = view.paperId === latest?.paperId;
    const recordedListening = recorded ? [
      latest.cue('beikong/ExaminationBegins'), latest.cue('beikong/LC_begin'), latest.cue('du'),
      latest.cue('tlksjs'), ...latest.listeningIntroB,
      ...latest.listeningBlocks.flatMap(block => [...block.intro, block.passage].filter(Boolean)),
      ...(listening?.questions || []).map(question => question.audio)
    ] : [];
    const files = new Set([
      ...(view.mode !== 'speaking' ? (recorded ? recordedListening : [listening.audioFile, latest.cue('tlksjs')]) : []),
      ...(view.mode !== 'listening' ? paper.flatMap(task => [task.intro, ...task.audio.filter(() => !task.promptVideo)].filter(Boolean).map(clip => clip.file)) : []),
      ...(recorded && view.mode !== 'listening' ? [latest.cue('beikong/LS_begin'), latest.cue('beikong/start'),
        latest.cue('beikong/stop'), latest.cue('break')] : []),
      ...(view.mode === 'full' && latest ? [latest.cue('break30')] : [])
    ]);
    const videos = new Set(recorded && view.mode !== 'listening'
      ? paper.flatMap(task => [task.introVideo, task.promptVideo]).filter(Boolean) : []);
    const images = new Set(view.mode === 'listening' ? [] : paper.flatMap(task => [
      ...(task.figures || []), ...Array.from(task.scenario.matchAll(EXAM_IMAGE_MARKER), match => 'img/exam-assets/' + match[1])
    ]));
    if (view.mode === 'full' && recorded) {
      images.add('img/exam-assets/shanghai-2027-1/oralstu-examination/beikong/break3.png');
      images.add('img/exam-assets/shanghai-2027-1/oralstu-examination/beikong/break.png');
    }
    const queue = [
      ...[...files].map(file => ({ file, kind: 'audio' })),
      ...[...videos].map(file => ({ file, kind: 'video' })),
      ...[...images].map(file => ({ file, kind: 'image' }))
    ];
    view.loadedImages ||= new Set();
    const loadedAlready = item => item.kind === 'audio' ? view.media.has(item.file) :
      item.kind === 'video' ? view.videoUrls.has(item.file) : view.loadedImages.has(item.file);
    let loaded = queue.filter(loadedAlready).length;
    let next = 0;
    const failures = [];
    const loadTips = ['资源加载超过 60 秒，正在继续重试未完成的文件…',
      '大文件正在载入，请稍候…', '图像解码完成后才会计入实际进度…'];
    let loadTipIndex = 0;
    const slowHint = setInterval(() => {
      const status = content.querySelector('.exam-load-status');
      if (status) status.textContent = loadTips[loadTipIndex++ % loadTips.length];
    }, 60000);
    const update = () => onProgress(Math.round(loaded * 100 / Math.max(queue.length, 1)));
    update();
    const abortableDelay = milliseconds => new Promise((resolve, reject) => {
      if (view.controller.signal.aborted) return reject(view.controller.signal.reason);
      const timer = setTimeout(done, milliseconds);
      const onAbort = () => { clearTimeout(timer); view.controller.signal.removeEventListener('abort', onAbort); reject(view.controller.signal.reason); };
      function done() { view.controller.signal.removeEventListener('abort', onAbort); resolve(); }
      view.controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    const cacheBusted = (file, attempt) => {
      if (!attempt) return file;
      const url = new URL(file, location.href);
      url.searchParams.set('exam-retry', String(attempt));
      return url.href;
    };
    const loadOne = async item => {
      for (let attempt = 0; attempt <= 3; attempt++) {
        speakingThrowIfAborted(view.controller.signal);
        try {
          if (item.kind === 'image') {
            const image = new Image();
            image.decoding = 'async';
            const src = cacheBusted(item.file, attempt);
            if (typeof image.decode === 'function') {
              image.src = src;
              await image.decode();
            } else {
              await new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error('图片无法加载：' + item.file));
                image.src = src;
              });
            }
            view.loadedImages.add(item.file);
          } else {
            await speakingWithTimeout(view.controller.signal, 90000, async signal => {
              const response = await fetch(cacheBusted(item.file, attempt), { signal });
              if (!response.ok) throw new Error('HTTP ' + response.status + '：' + item.file);
              if (item.kind === 'video') {
                const blob = await response.blob();
                speakingThrowIfAborted(signal);
                view.videoUrls.set(item.file, URL.createObjectURL(blob));
              } else {
                const audio = await view.sound.decodeAudioData(await response.arrayBuffer());
                speakingThrowIfAborted(signal);
                view.media.set(item.file, audio);
              }
            });
          }
          loaded++;
          update();
          return;
        } catch (error) {
          if (view.controller.signal.aborted) throw error;
          if (attempt === 3) { failures.push(item); return; }
          if (attempt) await abortableDelay(Math.min(attempt * 500, 1500));
        }
      }
    };
    const loadNext = async () => {
      while (next < queue.length) {
        const item = queue[next++];
        if (loadedAlready(item)) continue;
        await loadOne(item);
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(queue.length, 6) }, loadNext));
      view.failedMedia = failures;
      if (failures.length) throw new Error('以下资源自动重试 3 次后仍未载入，可只重试失败项：' +
        failures.map(item => item.file).join('、'));
    } finally { clearInterval(slowHint); }
  }

  function saveRun(view) {
    if (currentUser() !== view.owner) return false;
    if (view.interruptionStartedAt && view.complete) endInterruption(view);
    const history = betaRevisionRows(historyKey);
    const previous = history.find(item => item.id === view.id);
    if ((previous?.updatedAt || 0) > (view.savedAt || 0)) return false;
    const savedAt = Math.max(Date.now(), (view.savedAt || 0) + 1);
    const choices = Number.isInteger(view.nextListening) ? fullExamSavedChoices(view) : view.choices;
    const checkpoint = !view.complete && Number.isInteger(view.nextOral) ? {
      version: 1, nextListening: view.nextListening, nextOral: view.nextOral,
      nextOralTaskId: view.paper[view.nextOral]?.id || null,
      listeningStage: view.listeningStage
    } : null;
    const recordingIds = [...new Set([...(view.recordingIds || []), ...view.answers.filter(answer => answer.row.audio).map(answer => answer.row.id)])];
    const run = {
      id: view.id, timestamp: view.timestamp, updatedAt: savedAt, mode: view.mode || 'full', scorer: view.scorer, complete: view.complete,
      ...(view.submissionKind ? { submissionKind: view.submissionKind, submittedAt: view.submittedAt || savedAt } : {}),
      paperId: view.paperId || selectedPaperId, listeningId: view.listeningId || listening?.id || null,
      listeningComplete: view.listeningComplete, choices, checkpoint, recordings: recordingIds,
      flaggedQuestions: Array.from(view.flaggedQuestions || []),
      skippedOral: [...new Set(view.skippedOral || [])],
      recordingFailure: view.recordingFailure || null,
      lastExitAt: view.lastExitAt || null, interruptions: view.interruptions || [],
      interruptionCount: (view.interruptions || []).length,
      interruptedMs: (view.interruptions || []).reduce((sum, item) => sum + Number(item.duration || 0), 0)
    };
    const otherRuns = history.filter(item => item.id !== run.id).map(item => item.id === view.closeRunId
      ? { ...item, abandonedAt: savedAt, checkpoint: null, updatedAt: savedAt }
      : item);
    setSetting(historyKey, [run, ...otherRuns]);
    view.savedAt = savedAt;
    view.closeRunId = null;
    return true;
  }

  async function loadStoredAnswers(view, ids) {
    const rows = new Map(betaSpeakingRows().map(row => [row.id, row]));
    return (await Promise.all(ids.map(async id => {
      const row = rows.get(id);
      const task = view.paper.find(item => item.id === row?.exerciseId);
      if (!task) return null;
      const blob = await loadSpeakingRecording(view, row);
      return { row, task, blob };
    }))).filter(Boolean);
  }

  async function restore(run) {
    if (run.discardedAt) return;
    const owner = currentUser();
    const restoredGroup = speakingPaperRecordGroup(bank.speaking, run.paperId);
    const restoredPaperId = restoredGroup?.id || selectedPaperId;
    const restoredPaper = speakingPaperTasks(window.SHANGHAI_PRACTICE_BANK.speaking, restoredPaperId);
    const restoredListening = run.mode === 'speaking' ? null :
      bank.listening.find(item => item.id === run.listeningId) || listeningForPaper(restoredPaperId);
    const view = { ...run, owner, savedAt: run.updatedAt, paper: restoredPaper.length ? restoredPaper : paper,
      nextListening: run.checkpoint?.nextListening, nextOral: run.checkpoint?.nextOral,
      listeningStage: run.checkpoint?.listeningStage,
      recordingIds: run.recordings, flaggedQuestions: new Set(run.flaggedQuestions || []),
      skippedOral: [...(run.skippedOral || [])], recordingFailure: run.recordingFailure || null,
      paperId: restoredPaperId, listeningId: restoredListening?.id ?? null, root: content, controller: new AbortController() };
    selectedPaperId = restoredPaperId;
    paper = view.paper;
    listening = restoredListening;
    view.answers = await loadStoredAnswers(view, run.recordings || []);
    if (owner !== currentUser() || live) return;
    if (run.complete) {
      renderResult(view);
      const staleConfigAnswers = view.answers.filter(answer =>
        speakingExamGradeNeedsConfigRetry(speakingSavedGrade(answer, view.scorer), answer.row));
      if (staleConfigAnswers.length) queueMissingExamGrades(view, staleConfigAnswers);
    }
    else {
      renderReview(view, '', Boolean(run.checkpoint));
      queueMissingExamGrades(view);
    }
  }

  function queueMissingExamGrades(view, answers = view.answers, scorer = view.scorer) {
    if (view.mode === 'listening') return;
    for (const answer of answers || []) {
      const grade = speakingSavedGrade(answer, scorer);
      if (!Number.isFinite(grade?.overall)) queueSpeakingExamGrade(view, answer, scorer);
    }
  }

  function examReportHref(view) {
    return 'speaking-review.html?version=' + encodeURIComponent(appVersion) + '&run=' + encodeURIComponent(view.id);
  }

  function renderResult(view) {
    speakingView = view;
    setScreen('result', view.mode === 'listening' ? '听力' : '听说');
    setPhase();
    const listeningPart = view.mode === 'speaking' || !listening ? '' : (() => {
      const sections = [listening.questions.slice(0, 10), listening.questions.slice(10)];
      const counts = sections.map((questions, section) => {
        const correct = questions.filter((question, index) =>
          Number.isInteger(question.answer) && question.answer === view.choices[section * 10 + index]).length;
        const answered = questions.reduce((count, _, index) => count + Number(view.choices?.[section * 10 + index] != null), 0);
        return '<span>Section ' + (section === 0 ? 'A' : 'B') + '</span><span>' + correct + '/' + questions.length +
          ' 正答 · 作答 ' + answered + '</span>';
      });
      return '<div class="exam-result-part"><h2><img src="img/exam-assets/reference-ui/icon_listen.png" alt="">听力题</h2>' +
        '<div class="exam-result-counts"><p>正答数</p>' + counts.join('') + '</div></div>';
    })();
    const speakingPart = view.mode === 'listening' ? '' :
      '<div class="exam-result-part"><h2><img src="img/exam-assets/reference-ui/icon_mic.png" alt="">听说题</h2>' +
      '<div class="exam-result-assessment" role="status"><p id="exam-result-speaking-score" class="exam-result-grade"></p>' +
      '<p class="exam-result-status"><span class="exam-result-recordings"></span> <span class="exam-result-progress"></span></p></div></div>';
    const partial = view.submissionKind === 'partial';
    const completedListening = view.mode === 'speaking' ? 0 : partial
      ? (view.choices || []).filter(choice => choice != null).length
      : (view.checkpoint?.nextListening ?? view.nextListening ??
        (view.listeningComplete ? listening?.questions.length : view.choices?.filter(choice => choice != null).length) ?? 0);
    const completedOral = view.mode === 'listening' ? 0 : partial ? view.answers.length
      : (view.checkpoint?.nextOral ?? view.nextOral ?? view.answers.length);
    const progressText = partial
      ? (view.mode === 'speaking' ? '' : '听力已答 ' + completedListening + '/' + (listening?.questions.length || 0) + ' 题') +
        (view.mode === 'full' ? ' · ' : '') + (view.mode === 'listening' ? '' : '口语已录 ' + completedOral + '/' + view.paper.length + ' 题') +
        (view.skippedOral?.length ? ' · 已跳过口语 ' + view.skippedOral.length + ' 题' : '')
      : (view.mode === 'speaking' ? '' : '听力已完成 ' + completedListening + '/' + (listening?.questions.length || 0) + ' 题') +
        (view.mode === 'full' ? ' · ' : '') + (view.mode === 'listening' ? '' : '口语已完成 ' + completedOral + '/' + view.paper.length + ' 题');
    content.innerHTML = '<section class="exam-result' + (partial ? ' exam-result-partial' : '') + '"><h1 id="exam-title">' +
      (partial ? '已提交中途交卷记录' : '本次考试结束') + '</h1>' +
      '<p class="exam-result-paper">' + esc(speakingPaperRecordGroup(bank.speaking, view.paperId)?.title || '口语试卷') + '</p>' +
      (partial ? '<p class="exam-result-submitted">这是一份中途交卷版本。已保存的作答已提交，未完成的题目没有答案。</p>' : '') +
      '<p class="exam-result-completion">' + progressText + '</p>' +
      '<div class="exam-result-parts">' + listeningPart + speakingPart + '</div>' +
      '<div class="exam-result-actions"><button id="exam-reset" type="button">再考一次</button>' +
      '<a href="' + esc(returnLink.href) + '">结束考试</a></div>' +
      '<div class="exam-result-links"><a href="' + examReportHref(view) + '">打开完整答题报告</a>' +
      (view.answers.length ? '<button type="button" id="exam-result-replay">回听与评分</button>' : '') + '</div>' +
      (view.submissionSynced === false ? '<p class="exam-result-status" role="status">本次作答已保存在当前浏览器，云端同步尚未确认。</p>' : '') + '</section>';
    content.scrollTop = 0;
    content.querySelector('#exam-reset').addEventListener('click', () => { stopSpeakingPractice(); renderSetup(); });
    content.querySelector('#exam-result-replay')?.addEventListener('click', () => renderReview(view));
    const score = content.querySelector('#exam-result-speaking-score');
    if (!score) return;
    const recordings = content.querySelector('.exam-result-recordings');
    const progress = content.querySelector('.exam-result-progress');
    view.onReview = () => {
      if (!score.isConnected) return;
      const scores = view.answers.map(answer => speakingSavedGrade(answer, view.scorer)?.overall).filter(Number.isFinite);
      const complete = scores.length > 0 && scores.length === view.paper.length;
      score.textContent = scores.length ? (scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(1) + '/10' : '—';
      score.dataset.pending = String(!complete);
      recordings.textContent = '已录 ' + view.answers.length + '/' + view.paper.length + ' 题';
      progress.textContent = view.examGradePending ? '评分中' : complete ? (view.submissionKind === 'partial' ? '已完成题平均分' : '小题平均分') :
        scores.length ? '已评 ' + scores.length + '/' + view.paper.length +
          (view.submissionKind === 'partial' ? ' 题平均分' : '') : '待评分';
    };
    view.onReview();
  }

  function renderReview(view, reason = '', suspended = false, saved = true) {
    speakingView = view;
    const historicalIncomplete = Boolean(view.abandonedAt);
    setScreen('review', suspended ? '作答已暂停' : historicalIncomplete ? '未完成记录' : '考试结束');
    setPhase(suspended ? (saved ? '已保存进度' : '保存未完成') : historicalIncomplete ? '未完成' : '已交卷');
    title(suspended ? '作答已暂停' : historicalIncomplete ? '未完成记录（已另开新作答）' : '考试结束');
    const mode = view.mode || 'full';
    const questions = listening?.questions || [];
    const correct = questions.filter((item, index) => Number.isInteger(item.answer) && item.answer === view.choices[index]).length;
    const answers = questions.map((item, index) => '<li>第 ' + (index + 1) + ' 题 · 你的答案 ' +
      (view.choices[index] == null ? '未答' : String.fromCharCode(65 + view.choices[index])) + ' · 正确答案 ' +
      String.fromCharCode(65 + item.answer) + '</li>').join('');
    const skippedOral = view.skippedOral?.length || 0;
    const oralSummary = '已保存口语录音 <strong>' + view.answers.length + '/' + view.paper.length + '</strong>' +
      (skippedOral ? ' · 已跳过 ' + skippedOral + ' 题' : '');
    const listeningSummary = '听力答对 <strong>' + correct + '/' + questions.length + '</strong>';
    const summary = '<p>' + (mode === 'listening' ? listeningSummary : mode === 'speaking' ? oralSummary :
      listeningSummary + ' · ' + oralSummary) + '</p>';
    const reviewHref = examReportHref(view);
    content.insertAdjacentHTML('beforeend', (reason ? '<p role="status">' + esc(reason) + '</p>' : '') +
      '<p class="exam-paper-selected">' + esc(speakingPaperRecordGroup(bank.speaking, view.paperId)?.title || '口语试卷') + '</p>' +
      summary + '<p class="exam-interruption-summary">中断 ' + interruptionSummary(view) + (view.lastExitAt ? ' · 最近退出 ' + esc(new Date(view.lastExitAt).toLocaleString()) : '') + '</p>' +
      '<p><a class="exam-review-link" href="' + reviewHref + '">打开完整答题报告 · AI 讲解与生词本</a></p>' +
      (mode !== 'speaking' ? '<details><summary>查看听力作答</summary><ol>' + answers + '</ol></details>' : '') + (view.answers.length ?
      '<div class="exam-actions"><label>口语作答 <select id="exam-recordings">' + view.answers.map((answer, index) =>
        '<option value="' + index + '">' + esc(answer.task.title) + '</option>').join('') + '</select></label>' +
      '<label>评分方式 <select id="exam-scorer">' + Object.entries(SPEAKING_SCORERS).map(([key, label]) =>
        '<option value="' + key + '"' + (key === view.scorer ? ' selected' : '') + '>' + label + '</option>').join('') +
      '</select></label></div><audio id="speakingPreview" controls hidden></audio>' +
      '<div class="exam-actions"><button id="exam-grade" type="button">评分本题</button><button id="exam-grade-all" class="exam-secondary" type="button">评分全部口语</button></div>' +
      '<p id="exam-paper-score" role="status"></p><div id="exam-feedback" class="exam-score" aria-live="polite"></div>' : '') +
      '<div class="exam-actions">' + (suspended && saved && fullExamCheckpoint(view, view.paper, questions.length) &&
        (mode === 'speaking' || (view.paperId === latest?.paperId ? listening?.id === latest.listeningId : examListeningCues(listening)))
        ? '<button id="exam-history-resume" type="button">继续这次作答</button>' : '') +
      '<button id="exam-reset" class="exam-secondary" type="button">' +
      (suspended ? '返回选卷' : '返回模拟准备') + '</button></div>');
    content.querySelector('#exam-reset').addEventListener('click', () => { stopSpeakingPractice(); renderSetup(); });
    content.querySelector('#exam-history-resume')?.addEventListener('click', () => {
      stopSpeakingPractice();
      setup = { mode, resumeId: view.id };
      renderTrial();
    });
    if (!view.answers.length) return;
    const selection = content.querySelector('#exam-recordings');
    const scorer = content.querySelector('#exam-scorer');
    const one = content.querySelector('#exam-grade');
    const all = content.querySelector('#exam-grade-all');
    const feedback = content.querySelector('#exam-feedback');
    const total = content.querySelector('#exam-paper-score');
    let busy = false;
    view.onReview = () => {
      const saved = speakingSavedGrade(view.answer, view.scorer);
      const job = speakingJobs.get(speakingJobKey(view, view.answer));
      const grade = job?.grade || saved;
      feedback.innerHTML = job?.status === 'pending' ? '<p>评分中…</p>' : job?.status === 'error' ? '<p>' + esc(job.error) + '</p>' + (grade ? renderSpeakingGrade(grade) : '') :
        grade ? renderSpeakingGrade(grade) : view.answer.blob ? '' : '<p>录音保存在作答时使用的浏览器。</p>';
      one.disabled = busy || !view.answer.blob;
      all.disabled = busy || !view.answers.some(answer => answer.blob);
      scorer.disabled = busy;
      if (!busy) {
        const scores = view.answers.map(answer => (speakingJobs.get(speakingJobKey(view, answer, view.scorer))?.grade || speakingSavedGrade(answer, view.scorer))?.overall).filter(Number.isFinite);
        const pending = view.examGradePending || view.answers.some(answer => speakingJobs.get(speakingJobKey(view, answer, view.scorer))?.status === 'pending');
        total.textContent = scores.length || pending ? '已评 ' + scores.length + '/' + view.answers.length + (pending ? ' · 后台评分中…' : scores.length === paper.length ?
          ' · 小题平均 ' + (scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1) + '/10' : '') : '';
      }
    };
    const select = () => { view.answer = view.answers[Number(selection.value)]; speakingPreview(view, view.answer.blob); view.onReview(); };
    selection.addEventListener('change', select);
    scorer.addEventListener('change', () => {
      view.scorer = scorer.value;
      setSetting('speakingScorer', view.scorer);
      saveRun(view);
      view.onReview();
    });
    async function grade(batch) {
      busy = true;
      view.onReview();
      try {
        if (batch && view.examGradeQueue) await view.examGradeQueue;
        const targets = batch ? view.answers : [view.answer];
        for (const [index, answer] of targets.entries()) {
          if (speakingView !== view) break;
          if (!answer.blob || batch && speakingSavedGrade(answer, view.scorer)?.overall != null) continue;
          if (batch) total.textContent = '评测进度 · ' + (index + 1) + '/' + targets.length;
          await gradeSpeakingAnswer(view, answer);
        }
      } finally { busy = false; if (speakingView === view) view.onReview(); }
    }
    one.addEventListener('click', () => void grade(false));
    all.addEventListener('click', () => void grade(true));
    select();
  }

  content.addEventListener('change', event => {
    if (live && event.target.matches('[data-listen]')) {
      live.choices[Number(event.target.dataset.listen)] = Number(event.target.value);
      updateListeningNavigation(live);
    }
  });
  function syncOutputVolume(value) {
    const next = Math.max(0, Math.min(100, Number(value)));
    volume.value = String(next);
    outputVolume.value = String(next);
    setRangeFill(volume);
    setRangeFill(outputVolume);
    saveRange(outputVolumeKey, next);
    const gain = next / 100;
    const playback = live || trialOutput;
    if (playback) playback.output.gain.value = gain;
    if (elementOutput) elementOutput.output.gain.value = gain;
    if (live?.video && elementOutput?.media !== live.video) live.video.volume = gain;
    const preview = content.querySelector('#speakingPreview');
    if (preview) preview.volume = gain;
    if (promptAudio && elementOutput?.media !== promptAudio) promptAudio.volume = gain;
  }
  volume.addEventListener('input', () => syncOutputVolume(volume.value));
  outputVolume.addEventListener('input', () => syncOutputVolume(outputVolume.value));
  micVolume.addEventListener('input', () => {
    const next = Math.max(0, Math.min(100, Number(micVolume.value)));
    micVolume.value = String(next);
    setRangeFill(micVolume);
    saveRange(micVolumeKey, next);
    if (activeMicGain) activeMicGain.gain.value = next / 100;
  });
  function confirmExit(event) {
    event.preventDefault();
    if (exitDialog.hasAttribute('open')) return;
    exitDescription.textContent = live?.started
      ? '已完成的作答会保存。下次选同一套卷可以继续或重新开始，正在进行的题目需要重做。'
      : '退出后将返回口语练习页面。';
    openExamDialog(exitDialog);
  }
  exit.addEventListener('click', confirmExit);
  returnLink.addEventListener('click', confirmExit);
  readyDialog.querySelector('[value="start"]').addEventListener('click', event => {
    event.preventDefault();
    closeExamDialog(readyDialog);
    void start();
  });
  for (const dialog of [readyDialog, exitDialog]) {
    dialog.addEventListener('submit', event => {
      if (!dialog.hasAttribute('data-exam-dialog-fallback')) return;
      event.preventDefault();
      closeExamDialog(dialog, event.submitter?.value || 'stay');
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const dialog = document.querySelector('[data-exam-dialog-fallback][open]');
    if (!dialog) return;
    event.preventDefault();
    if (dialog !== submitDialog) closeExamDialog(dialog, 'stay');
  });
  submitDialog.addEventListener('cancel', event => event.preventDefault());
  exitDialog.addEventListener('close', () => {
    if (exitDialog.returnValue !== 'exit') return;
    if (!live?.started) {
      location.assign(returnLink.href);
      return;
    }
    beginInterruption(live);
    endInterruption(live);
    live.lastExitAt = Date.now();
    live.exitRequested = true;
    live.controller.abort();
  });
  window.addEventListener('pagehide', () => {
    cancelTrialPreload();
    trialOutput?.controller.abort();
    setup?.trialPlayback?.abort();
    if (!live?.started) { live?.controller.abort(); return; }
    if (!live.complete && !live.exitRequested) {
      beginInterruption(live);
      endInterruption(live);
      live.lastExitAt = Date.now();
    }
    saveRun(live);
    if (!live.complete) live.controller.abort();
    flushSettingSync();
  });

  async function init() {
    try {
      const user = isAuthed() && await apiMe();
      previewOnly = !user?.username;
      if (user?.username) {
        ensureCacheOwner(user.username);
        const settings = await apiLoad('settings');
        if (settings) {
          const runs = mergeFullExamRuns(betaRevisionRows(historyKey), Array.isArray(settings[historyKey]) ? settings[historyKey] : []);
          const versions = retainBetaSpeakingVersions(mergeFullExamRuns(betaSpeakingRows(),
            Array.isArray(settings.betaSpeakingVersions) ? settings.betaSpeakingVersions : []), { ...settings, [historyKey]: runs });
          const merged = { [historyKey]: runs, betaSpeakingVersions: versions };
          const snapshot = { ...settings, ...merged };
          saveSettingsBackup(snapshot);
          hydrateSettingsFromServer(getSetting(historyKey, null) ? merged : snapshot);
        }
      }
      const candidate = fullExamCandidateIdentity(user, {
        name: user?.username ? getSetting('speakingCandidateName', '') : '',
        numberId: user?.username ? getSetting('speakingCandidateNumberId', '') : ''
      });
      document.querySelector('#exam-user').textContent = candidate.name;
      document.querySelector('#exam-registration').textContent = candidate.numberId;
      if (!paper.length || (defaultMode !== 'speaking' && listening?.questions.length !== 20)) {
        throw new Error('这套试卷缺少配套题目或录音。');
      }
      renderSetup();
    } catch (error) { report(error.message || '开考准备失败，请刷新重试。'); }
  }
  void init();
})();
