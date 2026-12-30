/* Language Arcade: server-backed B2-C1 games. */
(function () {
  'use strict';
  const sessions = new Map();
  const voiceState = new Map();
  const escText = value => typeof esc === 'function' ? esc(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const api = async (path, body) => {
    const options = { headers: authHeaders() };
    if (body !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await apiFetch(path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || ("Request failed (" + response.status + ")"));
    return data;
  };
  const content = game => document.getElementById(game + 'Content');
  const stateFor = game => sessions.get(game);
  function render(game) {
    const session = stateFor(game); const root = content(game); if (!root || !session) return;
    const state = session.state;
    const draft = document.getElementById(game + '-Input')?.value || '';
    const brief = state.brief || state.objective || ('Start by explaining the concept of a ' + state.concept + '.');
    const connection = voiceState.get(game);
    const voiceLabel = connection?.connected && session.mode === 'voice' ? 'Microphone connected. Speak when ready.' : 'Connecting microphone…';
    const turns = game === 'lie-detector' ? (state.turns || []).map(t => `<div class="language-turn"><b>You</b><p>${escText(t.text)}</p><b>Suspect response</b><p>${escText(t.reply)}</p></div>`).join('')
      : game === 'emergency-command' ? (state.turnLog || []).map(t => `<div class="language-turn"><b>Command</b><p>${escText(t.text)}</p><b>Dispatch</b><p>${escText(t.reply)}</p></div>`).join('')
      : (state.memory || []).map(t => `<div class="language-turn"><b>You</b><p>${escText(t.text)}</p><b>Robot</b><p>${escText(t.reply)}</p></div>`).join('');
    const status = game === 'lie-detector' ? `Questions ${state.questions || 0} / ${state.maxQuestions}` : game === 'emergency-command' ? `People safe ${state.status.peopleSafe} · Supplies ${state.status.supplies} · Minutes ${state.status.minutes} · Risk ${state.status.risk}` : `Stage ${Math.min((state.turn || 0) + 1, state.stages.length)} / ${state.stages.length}`;
    const controls = game === 'emergency-command' ? `<div class="language-mode-row"><button class="a-btn small ${session.mode === 'text' ? 'primary' : ''}" data-action="language-game-mode" data-arg1="emergency-command" data-arg2="text">Text mode</button><button class="a-btn small ${session.mode === 'voice' ? 'primary' : ''}" data-action="language-game-mode" data-arg1="emergency-command" data-arg2="voice">Voice mode</button>${session.mode === 'voice' ? '<span class="language-live-status" role="status">' + escText(voiceLabel) + '</span>' : ''}</div>` : game === 'lie-detector' ? `<div class="language-accuse"><b>Accuse a suspect when you are ready</b><div>${state.suspects.map(name => `<button class="a-btn small ${session.accused === name ? 'primary' : ''}" data-action="language-game-accuse" data-arg1="${escText(name)}">${escText(name)}</button>`).join('')}</div></div>` : '';
    root.innerHTML = `<div class="language-brief"><h3>${escText(state.title)}</h3><p>${escText(brief)}</p></div><div class="language-status">${escText(status)}</div>${controls}<div class="language-transcript">${turns || '<p class="language-empty">The session is ready.</p>'}</div><div class="language-composer"><textarea id="${game}-Input" rows="3" maxlength="4000" aria-label="Your English response" placeholder="Write in English...">${escText(draft)}</textarea><div><button class="a-btn primary" data-action="language-game-send" data-arg1="${game}">Send</button><button class="a-btn" data-action="language-game-finish" data-arg1="${game}">Finish</button></div></div>`;
  }
  window.languageGameStart = async function (game) {
    const root = content(game); if (!root) return;
    if (root.querySelector('.language-loading')) return;
    languageGameVoiceClose(game);
    sessions.delete(game);
    root.innerHTML = '<p class="language-loading" role="status">Starting session…</p>';
    try { const data = await api('/api/language-games/start', { game }); sessions.set(game, { ...data, mode: 'text', startedAt: Date.now() }); render(game); }
    catch (error) { root.innerHTML = `<p class="language-error">${escText(error.message)}</p>`; }
  };
  window.languageGameSend = async function (game) {
    const session = stateFor(game); const input = document.getElementById(game + '-Input'); const text = input?.value.trim(); if (!session || !text || session.sending || session.finishing) return;
    if (game === 'emergency-command' && session.mode === 'voice') {
      const connection = voiceState.get(game);
      if (!connection || connection.channel.readyState !== 'open') { if (typeof toastMsg === 'function') toastMsg('The voice connection is not ready yet.'); return; }
      connection.channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }));
      connection.channel.send(JSON.stringify({ type: 'response.create' }));
      session.state.turnLog = [...(session.state.turnLog || []), { text, reply: 'Dispatch is responding…', at: Date.now() }]; render(game); return;
    }
    session.sending = true;
    input.disabled = true;
    try {
      const data = await api('/api/language-games/turn', {
        sessionId: session.sessionId, text,
        provider: getSetting('llmProvider', 'aihub8'), model: getSetting('llmTextModel', '')
      });
      if (stateFor(game) !== session) return;
      input.value = '';
      session.state = data.state;
      render(game);
    } catch (error) {
      if (typeof toastMsg === 'function') toastMsg(error.message || 'The game service could not be reached.');
    } finally {
      session.sending = false;
      input.disabled = false;
    }
  };
  window.languageGameFinish = async function (game) {
    const session = stateFor(game);
    if (!session || session.sending || session.finishing) return;
    if (game === 'lie-detector' && !session.accused) {
      toastMsg('Select a suspect before finishing.');
      return;
    }
    session.finishing = true;
    try {
      const result = await api('/api/language-games/finish', {
        sessionId: session.sessionId, accused: session.accused || null
      });
      if (stateFor(game) !== session) return;
      languageGameVoiceClose(game);
      const verdict = game === 'lie-detector'
        ? '<p>The liar was ' + escText(result.truth) + '. Your accusation was ' + (result.accused === result.truth ? 'correct.' : 'incorrect.') + '</p>'
        : '';
      const root = content(game);
      root.innerHTML = '<div class="language-result"><h3>Session complete</h3><strong>' + result.score
        + ' / 100</strong>' + verdict + '<button class="a-btn" data-action="language-game-start" data-arg1="' + game
        + '">Play again</button><div class="language-leaderboard" aria-live="polite"></div></div>';
      sessions.delete(game);
      const leaderboard = root.querySelector('.language-leaderboard');
      try {
        const board = await api('/api/language-games/leaderboard?game=' + encodeURIComponent(game));
        leaderboard.innerHTML = '<h4>Leaderboard</h4><ol>' + board.entries.map(entry =>
          '<li><span>' + escText(entry.username) + '</span><span>' + entry.score + ' / 100</span></li>'
        ).join('') + '</ol>';
      } catch {
        leaderboard.textContent = 'Score saved. The leaderboard is temporarily unavailable.';
      }
    } catch (error) {
      if (typeof toastMsg === 'function') toastMsg(error.message || 'Could not finish the session.');
    } finally {
      session.finishing = false;
    }
  };
  window.languageGameAccuse = function (name) {
    const session = stateFor('lie-detector'); if (!session) return;
    session.accused = name; render('lie-detector');
  };
  window.languageGameSetMode = function (game, mode) {
    const session = stateFor(game); if (!session) return;
    if (mode === 'voice') { session.mode = 'voice'; void languageGameVoiceConnect(game); }
    else { if (game === 'emergency-command') languageGameVoiceClose(game); session.mode = 'text'; }
    render(game);
  };
  window.languageGameVoiceConnect = async function (game) {
    const session = stateFor(game); if (!session || voiceState.has(game)) return;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (stateFor(game) !== session || session.mode !== 'voice' || voiceState.has(game)) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      const peer = new RTCPeerConnection();
      media.getTracks().forEach(track => peer.addTrack(track, media));
      const remote = document.createElement('audio'); remote.autoplay = true; remote.playsInline = true; remote.hidden = true; document.body.appendChild(remote);
      peer.ontrack = event => { remote.srcObject = event.streams[0]; void remote.play().catch(() => {}); };
      const channel = peer.createDataChannel('oai-events');
      const connection = { peer, media, remote, channel, connected: false };
      voiceState.set(game, connection);
      channel.onopen = () => {
        channel.send(JSON.stringify({ type: 'session.update', session: {
          modalities: ['text', 'audio'], voice: 'longanqian_v3.1',
          instructions: 'You are the English-speaking dispatcher in a fictional harbor storm evacuation, a B2-C1 language game. Speak naturally and concisely. Keep track of the incident. When the player issues a command that changes the incident, call dispatch_command with the command, a short spoken reply, and plausible integer state changes. Never claim that game state changed until the tool confirms it.',
          turn_detection: { type: 'server_vad', threshold: 0.5, silence_duration_ms: 700 },
          input_audio_transcription: { language: 'en' },
          tools: [{ type: 'function', name: 'dispatch_command', description: 'Apply the player command to the current emergency incident state.', parameters: { type: 'object', properties: { command: { type: 'string' }, reply: { type: 'string' }, peopleSafeDelta: { type: 'integer' }, suppliesDelta: { type: 'integer' }, minutesDelta: { type: 'integer' }, riskDelta: { type: 'integer' } }, required: ['command', 'reply', 'peopleSafeDelta', 'suppliesDelta', 'minutesDelta', 'riskDelta'] } }]
        } }));
      };
      channel.onclose = () => {
        if (voiceState.get(game) !== connection) return;
        languageGameVoiceClose(game);
        session.mode = 'text';
        render(game);
      };
      channel.onmessage = async event => {
        if (voiceState.get(game) !== connection) return;
        let message; try { message = JSON.parse(event.data); } catch (_) { return; }
        if (message.type === 'session.updated') {
          connection.connected = true;
          render(game);
        }
        if (message.type === 'conversation.item.input_audio_transcription.completed' && message.transcript) {
          session.state.turnLog = [...(session.state.turnLog || []), { text: message.transcript, reply: '', at: Date.now() }]; render(game);
        }
        if (message.type === 'response.audio_transcript.done' && message.transcript) {
          session.state.turnLog = [...(session.state.turnLog || []), { text: '', reply: message.transcript, at: Date.now() }]; render(game);
        }
        if (message.type === 'response.function_call_arguments.done' && message.name === 'dispatch_command') {
          let action; try { action = JSON.parse(message.arguments || '{}'); } catch (_) { action = {}; }
          try {
            const result = await api('/api/language-games/dispatch-command', { sessionId: session.sessionId, action });
            session.state = result.state;
            channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: message.call_id, output: JSON.stringify({ ok: true, state: result.state.status }) } }));
            channel.send(JSON.stringify({ type: 'response.create' }));
            render(game);
          } catch (error) { channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: message.call_id, output: JSON.stringify({ ok: false, error: error.message }) } })); channel.send(JSON.stringify({ type: 'response.create' })); }
        }
        if (message.type === 'error') if (typeof toastMsg === 'function') toastMsg(message.error?.message || 'Realtime voice connection error.');
      };
      const offer = await peer.createOffer(); await peer.setLocalDescription(offer);
      if (peer.iceGatheringState !== 'complete') await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('ICE gathering timed out.')), 10000);
        const changed = () => { if (peer.iceGatheringState === 'complete') { clearTimeout(timeout); peer.removeEventListener('icegatheringstatechange', changed); resolve(); } };
        peer.addEventListener('icegatheringstatechange', changed);
      });
      if (voiceState.get(game) !== connection) return;
      const answer = await apiFetch('/api/language-games/voice-sdp', {
        method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.sessionId, offerSdp: peer.localDescription.sdp })
      });
      if (!answer.ok) {
        const data = await answer.json().catch(() => ({}));
        const detail = data.error === 'configure_personal_qwen_credentials'
          ? 'Add your Qwen API credentials in Settings to use voice mode.'
          : 'Realtime connection failed (' + answer.status + ').';
        throw new Error(detail);
      }
      await peer.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    } catch (error) {
      if (stateFor(game) !== session) return;
      languageGameVoiceClose(game);
      session.mode = 'text';
      render(game);
      if (typeof toastMsg === 'function') toastMsg(error.message || 'Could not start the realtime voice session.');
    }
  };
  window.languageGameVoiceClose = function (game) {
    const connection = voiceState.get(game); if (!connection) return;
    voiceState.delete(game);
    connection.channel.close(); connection.peer.close(); connection.media.getTracks().forEach(track => track.stop());
    connection.remote.srcObject = null; connection.remote.remove();
  };
  window.languageGameVoiceListen = async function (game) {
    const connection = voiceState.get(game); if (!connection?.connected) return;
    if (typeof toastMsg === 'function') toastMsg('Realtime voice is listening. Speak your command in English.');
  };
})();
