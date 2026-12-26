/* Language Arcade: server-backed B2-C1 games. */
(function () {
  'use strict';
  const sessions = new Map();
  const voiceState = new Map();
  const escText = value => typeof esc === 'function' ? esc(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const api = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async response => { const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`); return data; });
  const content = game => document.getElementById(game + 'Content');
  const gameTitle = game => game === 'lie-detector' ? 'Who Is Lying?' : game === 'emergency-command' ? 'Emergency Command Center' : 'Teach Me Human';
  const stateFor = game => sessions.get(game);
  function render(game) {
    const session = stateFor(game); const root = content(game); if (!root || !session) return;
    const state = session.state;
    const turns = game === 'lie-detector' ? (state.turns || []).map(t => `<div class="language-turn"><b>You</b><p>${escText(t.text)}</p><b>Suspect response</b><p>${escText(t.reply)}</p></div>`).join('')
      : game === 'emergency-command' ? (state.turnLog || []).map(t => `<div class="language-turn"><b>Command</b><p>${escText(t.text)}</p><b>Dispatch</b><p>${escText(t.reply)}</p></div>`).join('')
      : (state.memory || []).map(t => `<div class="language-turn"><b>You</b><p>${escText(t.text)}</p><b>Robot</b><p>${escText(t.reply)}</p></div>`).join('');
    const status = game === 'lie-detector' ? `Questions ${state.questions || 0} / ${state.maxQuestions}` : game === 'emergency-command' ? `People safe ${state.status.peopleSafe} · Supplies ${state.status.supplies} · Minutes ${state.status.minutes} · Risk ${state.status.risk}` : `Stage ${Math.min((state.turn || 0) + 1, state.stages.length)} / ${state.stages.length}`;
    const controls = game === 'emergency-command' ? `<div class="language-mode-row"><button class="a-btn small ${session.mode === 'text' ? 'primary' : ''}" data-action="language-game-mode" data-arg1="emergency-command" data-arg2="text">Text mode</button><button class="a-btn small ${session.mode === 'voice' ? 'primary' : ''}" data-action="language-game-mode" data-arg1="emergency-command" data-arg2="voice">Voice mode</button>${session.mode === 'voice' ? '<button class="a-btn small" data-action="language-game-voice-listen" data-arg1="emergency-command">🎙️ Speak</button>' : ''}</div>` : game === 'lie-detector' ? `<div class="language-accuse"><b>Accuse a suspect when you are ready</b><div>${state.suspects.map(name => `<button class="a-btn small ${session.accused === name ? 'primary' : ''}" data-action="language-game-accuse" data-arg1="${escText(name)}">${escText(name)}</button>`).join('')}</div></div>` : '';
    root.innerHTML = `<div class="language-status">${escText(status)}</div>${controls}<div class="language-transcript">${turns || '<p class="language-empty">The session is ready.</p>'}</div><div class="language-composer"><textarea id="${game}-Input" rows="3" maxlength="4000" placeholder="Write in English..."></textarea><div><button class="a-btn primary" data-action="language-game-send" data-arg1="${game}">Send</button><button class="a-btn" data-action="language-game-finish" data-arg1="${game}">Finish</button></div></div>`;
  }
  window.languageGameStart = async function (game) {
    const root = content(game); if (!root) return;
    root.innerHTML = '<p class="language-loading">Starting session…</p>';
    try { const data = await api('/api/language-games/start', { game }); sessions.set(game, { ...data, mode: 'text', startedAt: Date.now() }); render(game); }
    catch (error) { root.innerHTML = `<p class="language-error">${escText(error.message)}</p>`; }
  };
  window.languageGameSend = async function (game) {
    const session = stateFor(game); const input = document.getElementById(game + '-Input'); const text = input?.value.trim(); if (!session || !text) return;
    input.disabled = true;
    const voiceConfigured = game === 'emergency-command' && session.mode === 'voice' && getSetting('gameVoiceEnabled', false) === true;
    try { const data = await api('/api/language-games/turn', { sessionId: session.sessionId, text, provider: voiceConfigured ? getSetting('gameVoiceProvider', 'qwen') : getSetting('llmProvider', 'aihub8'), model: voiceConfigured ? getSetting('gameVoiceModel', 'qwen-audio-3.1-realtime-flash') : getSetting('llmTextModel', ''), mode: session.mode }); session.state = data.state; render(game); }
    catch (error) { input.disabled = false; if (typeof toastMsg === 'function') toastMsg(error.message || 'The game service could not be reached.'); }
  };
  window.languageGameFinish = async function (game) {
    const session = stateFor(game); if (!session) return;
    const state = session.state;
    try { const result = await api('/api/language-games/finish', { sessionId: session.sessionId, durationMs: Date.now() - session.startedAt, accused: session.accused || null }); const correctAccusation = game === 'lie-detector' && result.accused === result.truth; content(game).innerHTML = `<div class="language-result"><h3>Session complete</h3><strong>${result.score} / 100</strong>${game === 'lie-detector' ? `<p>The liar was ${escText(result.truth)}. Your accusation was ${correctAccusation ? 'correct' : 'incorrect'}.</p>` : ''}<p>Your result has been saved to the leaderboard.</p><button class="a-btn" data-action="language-game-start" data-arg1="${game}">Play again</button></div>`; sessions.delete(game); }
    catch (error) { if (typeof toastMsg === 'function') toastMsg(error.message || 'Could not finish the session.'); }
  };
  window.languageGameAccuse = function (name) {
    const session = stateFor('lie-detector'); if (!session) return;
    session.accused = name; render('lie-detector');
  };
  window.languageGameSetMode = function (game, mode) {
    const session = stateFor(game); if (!session) return;
    if (mode === 'voice') { session.mode = 'voice'; void languageGameVoiceConnect(game); }
    else session.mode = 'text';
    render(game);
  };
  window.languageGameVoiceConnect = async function (game) {
    const session = stateFor(game); if (!session || voiceState.has(game)) return;
    try {
      const ticket = await api('/api/language-games/voice-token', {});
      const peer = new RTCPeerConnection();
      const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      media.getTracks().forEach(track => peer.addTrack(track, media));
      const remote = document.createElement('audio'); remote.autoplay = true; remote.playsInline = true; remote.hidden = true; document.body.appendChild(remote);
      peer.ontrack = event => { remote.srcObject = event.streams[0]; void remote.play().catch(() => {}); };
      const channel = peer.createDataChannel('oai-events');
      const connection = { peer, media, remote, channel, connected: false };
      voiceState.set(game, connection);
      channel.onopen = () => {
        channel.send(JSON.stringify({ type: 'session.update', session: {
          modalities: ['text', 'audio'], voice: 'longanqian_v3.1',
          instructions: 'You are the English-speaking emergency dispatcher in a B2-C1 language game. Speak naturally and concisely. Keep track of the incident. When the player issues a command that changes the incident, call dispatch_command with the command, a short spoken reply, and plausible integer state changes. Never claim that game state changed until the tool confirms it.',
          turn_detection: { type: 'server_vad', threshold: 0.5, silence_duration_ms: 700 },
          input_audio_transcription: { language: 'en' },
          tools: [{ type: 'function', name: 'dispatch_command', description: 'Apply the player command to the current emergency incident state.', parameters: { type: 'object', properties: { command: { type: 'string' }, reply: { type: 'string' }, peopleSafeDelta: { type: 'integer' }, suppliesDelta: { type: 'integer' }, minutesDelta: { type: 'integer' }, riskDelta: { type: 'integer' } }, required: ['command', 'reply', 'peopleSafeDelta', 'suppliesDelta', 'minutesDelta', 'riskDelta'] } }]
        } }));
        session.mode = 'voice'; render(game);
      };
      channel.onmessage = async event => {
        let message; try { message = JSON.parse(event.data); } catch (_) { return; }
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
      const answer = await fetch(ticket.websocketUrl.replace(/^wss:/, 'https:').replace('/api-ws/v1/realtime?model=', '/api/v1/webrtc/realtime?model='), {
        method: 'POST', headers: { Authorization: `Bearer ${ticket.token}`, 'Content-Type': 'application/sdp' }, body: peer.localDescription.sdp
      });
      if (!answer.ok) throw new Error(`Realtime connection failed (${answer.status}).`);
      await peer.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
      connection.connected = true;
    } catch (error) {
      languageGameVoiceClose(game); const session = stateFor(game); if (session) session.mode = 'text'; render(game);
      if (typeof toastMsg === 'function') toastMsg(error.message || 'Could not start the realtime voice session.');
    }
  };
  window.languageGameVoiceClose = function (game) {
    const connection = voiceState.get(game); if (!connection) return;
    connection.channel.close(); connection.peer.close(); connection.media.getTracks().forEach(track => track.stop());
    connection.remote.srcObject = null; connection.remote.remove(); voiceState.delete(game);
  };
  window.languageGameVoiceListen = async function (game) {
    const connection = voiceState.get(game); if (!connection?.connected) return;
    if (typeof toastMsg === 'function') toastMsg('Realtime voice is listening. Speak your command in English.');
  };
})();
