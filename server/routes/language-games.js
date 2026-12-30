'use strict';

const crypto = require('node:crypto');
const { db } = require('../db');
const { readBody, sendJson } = require('../helpers');
const { resolveProvider } = require('../services/providers');
const { prepareChatPayload, executeChat } = require('./proxy');

const MAX_BODY = 96 * 1024;
const GAME_NAMES = new Set(['lie-detector', 'emergency-command', 'teach-human']);
const now = () => new Date().toISOString();

function parseInput(body) {
  try {
    const value = JSON.parse(body.toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (_) { return null; }
}

function loadSession(uid, id) {
  if (typeof id !== 'string') return null;
  const row = db.prepare('SELECT * FROM language_game_sessions WHERE id=? AND user_id=?').get(id, uid);
  if (!row) return null;
  try { return { ...row, state: JSON.parse(row.state) }; } catch (_) { return null; }
}

function publicState(game, state) {
  const copy = JSON.parse(JSON.stringify(state));
  if (game === 'lie-detector') {
    delete copy.liar;
    delete copy.clues;
  }
  return copy;
}

function scenario(game) {
  if (game === 'lie-detector') return {
    title: 'The Missing Prototype',
    brief: 'A research prototype disappeared from a locked laboratory last night. Five people entered the building.',
    maxQuestions: 15,
    suspects: ['Alex', 'Brooke', 'Casey', 'Drew', 'Morgan'],
    liar: 'Casey',
    clues: ['Casey said the east corridor camera was working, but the maintenance log shows it was offline.', 'Casey repeatedly avoids explaining why their access card was used at 23:42.']
  };
  if (game === 'emergency-command') return {
    title: 'Harbor Evacuation',
    objective: 'Guide a ferry crew and nearby residents to safety before the storm reaches the harbor.',
    turns: 0,
    status: { peopleSafe: 0, supplies: 3, minutes: 10, risk: 2 }
  };
  return {
    title: 'What Makes a Promise?',
    concept: 'promise',
    stages: ['definition', 'example', 'counterexample', 'judgment'],
    turn: 0,
    memory: []
  };
}

async function modelReply(req, res, input, system, history, text) {
  const messages = [{ role: 'system', content: system }];
  for (const turn of history.slice(-12)) {
    messages.push({ role: 'user', content: turn.text }, { role: 'assistant', content: turn.reply });
  }
  messages.push({ role: 'user', content: text });
  const prepared = prepareChatPayload({
    provider: typeof input.provider === 'string' ? input.provider : undefined,
    model: typeof input.model === 'string' ? input.model.trim().slice(0, 120) || undefined : undefined,
    temperature: 0.4,
    max_tokens: 700,
    messages
  }, req.uid, false, true);
  const result = await executeChat(req, res, prepared);
  if (result.error) throw Object.assign(new Error(result.error), { statusCode: result.status });
  if (result.response.status >= 400) {
    throw Object.assign(new Error('game_provider_error'), { statusCode: result.response.status });
  }
  let content;
  try {
    content = JSON.parse(result.response.data).choices?.[0]?.message?.content;
  } catch (_) {}
  const reply = typeof content === 'string' ? content.trim() : '';
  if (!reply) throw Object.assign(new Error('empty_game_reply'), { statusCode: 502 });
  return reply;
}

async function start(req, res) {
  const body = await readBody(req, MAX_BODY); if (!body) return sendJson(res, 413, { error: 'body too large' }, req);
  const input = parseInput(body); const game = input?.game;
  if (!GAME_NAMES.has(game)) return sendJson(res, 400, { error: 'invalid game' }, req);
  const id = crypto.randomUUID(); const state = scenario(game);
  db.prepare('INSERT INTO language_game_sessions(id,user_id,game,state) VALUES(?,?,?,?)').run(id, req.uid, game, JSON.stringify(state));
  return sendJson(res, 200, { sessionId: id, game, state: publicState(game, state) }, req);
}

async function turn(req, res) {
  const body = await readBody(req, MAX_BODY); if (!body) return sendJson(res, 413, { error: 'body too large' }, req);
  const input = parseInput(body); const session = loadSession(req.uid, input?.sessionId);
  if (!session || session.status !== 'active') return sendJson(res, 404, { error: 'session_not_active' }, req);
  const text = String(input?.text || '').trim();
  if (!text || text.length > 4000) return sendJson(res, 400, { error: 'invalid text' }, req);
  try {
    return await applyTextTurn(req, res, input, session, text);
  } catch (error) {
    if (!error.statusCode) throw error;
    return sendJson(res, error.statusCode, { error: error.message }, req);
  }
}

async function applyTextTurn(req, res, input, session, text) {
  const previous = JSON.stringify(session.state);
  const game = session.game; let system = ''; let reply = '';
  if (game === 'lie-detector') {
    if ((session.state.questions || 0) >= session.state.maxQuestions) return sendJson(res, 409, { error: 'question_limit_reached' }, req);
    system = `You are a suspect in an English detective game for a B2-C1 learner. Stay in character and answer the player's question in 1-3 natural English sentences. The hidden liar is ${session.state.liar}. Never reveal the liar directly. Case evidence: ${session.state.clues.join(' ')}. Suspects: ${session.state.suspects.join(', ')}. The player's question may address any suspect. Keep the case facts consistent.`;
    reply = await modelReply(req, res, input, system, session.state.turns || [], text);
    session.state.questions = (session.state.questions || 0) + 1;
    session.state.turns = [...(session.state.turns || []), { type: 'question', text, reply, at: Date.now() }];
  } else if (game === 'emergency-command') {
    system = `You are the dispatcher in a fictional harbor storm evacuation for a B2-C1 learner. Reply in concise natural English, describe the immediate consequence of the player's instruction, and return JSON with keys reply, peopleSafeDelta, suppliesDelta, minutesDelta, riskDelta. Use integers and keep changes plausible. Current state: ${JSON.stringify(session.state.status)}.`;
    reply = await modelReply(req, res, input, system, session.state.turnLog || [], text);
    let parsed; try { parsed = JSON.parse(reply); } catch (_) { parsed = { reply, peopleSafeDelta: 0, suppliesDelta: 0, minutesDelta: -1, riskDelta: 0 }; }
    session.state.status.peopleSafe += Number(parsed.peopleSafeDelta) || 0;
    session.state.status.supplies += Number(parsed.suppliesDelta) || 0;
    session.state.status.minutes += Number(parsed.minutesDelta) || -1;
    session.state.status.risk += Number(parsed.riskDelta) || 0;
    session.state.turns = (session.state.turns || 0) + 1;
    session.state.turnLog = [...(session.state.turnLog || []), { text, reply: parsed.reply || reply, at: Date.now() }];
    reply = parsed.reply || reply;
  } else {
    system = `You are a patient robot learning the concept ${session.state.concept} from a B2-C1 English learner. Ask one challenging follow-up question in natural English based on the player's explanation. Remember the explanation and do not give a lecture. Current exercise: ${session.state.stages[session.state.turn % session.state.stages.length]}.`;
    reply = await modelReply(req, res, input, system, session.state.memory, text);
    session.state.memory.push({ text, reply, stage: session.state.stages[session.state.turn % session.state.stages.length], at: Date.now() });
    session.state.turn += 1;
  }
  const { changes } = db.prepare("UPDATE language_game_sessions SET state=?, updated_at=? WHERE id=? AND user_id=? AND status='active' AND state=?")
    .run(JSON.stringify(session.state), now(), session.id, req.uid, previous);
  if (!changes) return sendJson(res, 409, { error: 'game_session_changed' }, req);
  return sendJson(res, 200, { reply, state: publicState(game, session.state) }, req);
}

async function finish(req, res) {
  const body = await readBody(req, MAX_BODY); if (!body) return sendJson(res, 413, { error: 'body too large' }, req);
  const input = parseInput(body); const session = loadSession(req.uid, input?.sessionId);
  if (!session) return sendJson(res, 404, { error: 'session_not_found' }, req);
  const isLieDetector = session.game === 'lie-detector';
  const result = score => ({
    score, status: 'finished',
    ...(isLieDetector ? { truth: session.state.liar, accused: session.state.accused } : {})
  });
  if (session.status === 'finished') return sendJson(res, 200, result(session.score), req);
  if (isLieDetector && !session.state.suspects.includes(input?.accused)) {
    return sendJson(res, 400, { error: 'select_a_suspect' }, req);
  }
  if (isLieDetector) session.state.accused = input.accused;
  const score = session.game === 'lie-detector'
    ? (String(input?.accused || '') === String(session.state.liar || '') ? Math.max(0, 100 - Number(session.state.questions || 0) * 4) : 0)
    : session.game === 'emergency-command'
      ? Math.max(0, Math.min(100, Number(session.state.status?.peopleSafe || 0) * 20 + Number(session.state.status?.supplies || 0) * 5 - Number(session.state.status?.risk || 0) * 5))
      : Math.min(100, Number(session.state.turn || 0) * 25);
  const finishedAt = now();
  const elapsed = Date.parse(finishedAt) - Date.parse(session.created_at.replace(' ', 'T') + 'Z');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE language_game_sessions SET status='finished', state=?, finished_at=?, updated_at=?, score=? WHERE id=? AND user_id=?")
      .run(JSON.stringify(session.state), finishedAt, finishedAt, score, session.id, req.uid);
    db.prepare('INSERT INTO language_game_attempts(user_id,game,score,duration_ms) VALUES(?,?,?,?)')
      .run(req.uid, session.game, score, Math.max(0, elapsed));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return sendJson(res, 200, result(score), req);
}

async function voiceSdp(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' }, req);
  const body = await readBody(req, MAX_BODY); if (!body) return sendJson(res, 413, { error: 'body too large' }, req);
  const input = parseInput(body); const session = loadSession(req.uid, input?.sessionId);
  const offerSdp = String(input?.offerSdp || '');
  if (!session || session.game !== 'emergency-command' || session.status !== 'active') return sendJson(res, 404, { error: 'session_not_active' }, req);
  if (!offerSdp.startsWith('v=0') || offerSdp.length > 80000) return sendJson(res, 400, { error: 'invalid_offer_sdp' }, req);
  const own = require('../services/provider-credentials').readProviderConfig(req.uid, 'qwen');
  if (req.role !== 'admin' && !own?.key) return sendJson(res, 403, { error: 'configure_personal_qwen_credentials' }, req);
  const provider = resolveProvider('qwen', req.uid);
  if (!provider.configured) return sendJson(res, 503, { error: 'qwen_provider_not_configured' }, req);
  const base = new URL(provider.base);
  const apiRoot = `${base.protocol}//${base.host}`;
  // Only the one-time SDP handshake passes through this endpoint. RTP audio and
  // the WebRTC data channel remain a direct browser-to-Bailian connection.
  const response = await fetch(`${apiRoot}/api/v1/webrtc/realtime?model=qwen-audio-3.1-realtime-flash`, {
    method: 'POST', headers: { Authorization: `Bearer ${provider.key}`, 'Content-Type': 'application/sdp' },
    body: offerSdp, redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  const answerSdp = await response.text();
  if (!response.ok) return sendJson(res, response.status, { error: 'realtime_sdp_exchange_failed', detail: answerSdp.slice(0, 1200) }, req);
  res.writeHead(200, { 'Content-Type': 'application/sdp; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(answerSdp);
}

async function dispatchCommand(req, res) {
  const body = await readBody(req, MAX_BODY); if (!body) return sendJson(res, 413, { error: 'body too large' }, req);
  const input = parseInput(body); const session = loadSession(req.uid, input?.sessionId);
  if (!session || session.game !== 'emergency-command' || session.status !== 'active') return sendJson(res, 404, { error: 'session_not_active' }, req);
  const action = input?.action;
  if (!action || typeof action !== 'object' || Array.isArray(action)) return sendJson(res, 400, { error: 'invalid_action' }, req);
  const bounded = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0));
  const status = session.state.status;
  status.peopleSafe = bounded(status.peopleSafe + bounded(action.peopleSafeDelta, -5, 5), 0, 100);
  status.supplies = bounded(status.supplies + bounded(action.suppliesDelta, -3, 3), 0, 10);
  status.minutes = bounded(status.minutes + bounded(action.minutesDelta, -5, 0), 0, 10);
  status.risk = bounded(status.risk + bounded(action.riskDelta, -3, 3), 0, 10);
  session.state.turns = (session.state.turns || 0) + 1;
  const command = String(action.command || '').trim().slice(0, 800);
  session.state.turnLog = [...(session.state.turnLog || []), { text: command || 'Voice command', reply: String(action.reply || 'Command received.').slice(0, 1000), at: Date.now() }];
  db.prepare('UPDATE language_game_sessions SET state=?, updated_at=? WHERE id=? AND user_id=?').run(JSON.stringify(session.state), now(), session.id, req.uid);
  return sendJson(res, 200, { state: publicState(session.game, session.state) }, req);
}

function leaderboard(req, res) {
  const game = new URL(req.url, 'http://localhost').searchParams.get('game');
  if (!GAME_NAMES.has(game)) return sendJson(res, 400, { error: 'invalid_game' }, req);
  const rows = db.prepare(`WITH best AS (
    SELECT user_id, score, duration_ms, ROW_NUMBER() OVER (
      PARTITION BY user_id ORDER BY score DESC, duration_ms ASC, id ASC
    ) AS attempt_rank
    FROM language_game_attempts WHERE game=?
  )
  SELECT u.username, best.score, best.duration_ms AS durationMs
  FROM best JOIN users u ON u.id=best.user_id
  WHERE best.attempt_rank=1 AND u.soft_deleted_at IS NULL
  ORDER BY score DESC, durationMs ASC, u.id ASC LIMIT 50`).all(game);
  return sendJson(res, 200, { game, entries: rows.map((row, index) => ({ rank: index + 1,
    username: row.username, score: Number(row.score) || 0, durationMs: Number(row.durationMs) || 0 })) }, req);
}

module.exports = { start, turn, finish, voiceSdp, dispatchCommand, leaderboard };
