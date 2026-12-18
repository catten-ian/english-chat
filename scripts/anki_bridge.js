#!/usr/bin/env node
'use strict';

const { ANKI_MQTT_URL } = require('../server/config');
const { ankiGuard } = require('../server/validation');
const { localAnkiCall } = require('../server/services/anki');
const { connect, REQUEST_TOPIC, RESPONSE_PREFIX, STATUS_TOPIC, MAX_MESSAGE, sign, verify } = require('../server/services/anki-mqtt');

if (!ANKI_MQTT_URL) {
  console.error('AI_EN_ANKI_MQTT_URL is required for the Anki bridge');
  process.exit(1);
}

const instance = require('node:crypto').randomUUID();
function status(online) {
  const body = { online, instance };
  return JSON.stringify({ ...body, mac: sign(body) });
}
const client = connect('desktop', { will: { topic: STATUS_TOPIC, payload: status(false), qos: 1, retain: true } });
const seen = new Map();
const MAX_IN_FLIGHT = 8;
const ankiPort = Number(process.env.AI_EN_ANKI_CONNECT_PORT || 8765);
if (!Number.isSafeInteger(ankiPort) || ankiPort < 1 || ankiPort > 65535) {
  console.error('AI_EN_ANKI_CONNECT_PORT must be a valid TCP port');
  process.exit(1);
}
let inFlight = 0;

async function handle(message) {
  if (!verify(message) || typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/.test(message.id)) return;
  if (typeof message.replyTo !== 'string' || !new RegExp('^' + RESPONSE_PREFIX + '[a-f0-9]{32}$').test(message.replyTo)) return;
  if (!Number.isSafeInteger(message.issuedAt) || Math.abs(Date.now() - message.issuedAt) > 120000) return;
  if (typeof message.payload !== 'string' || Buffer.byteLength(message.payload) > MAX_MESSAGE - 1024) return;
  if (seen.has(message.id)) {
    const previous = await seen.get(message.id);
    client.publish(message.replyTo, previous, { qos: 1, retain: false });
    return;
  }
  if (inFlight >= MAX_IN_FLIGHT) return;
  let payload;
  try { payload = JSON.parse(message.payload); } catch (e) { return; }
  // The browser-facing server already guards requests. Check again on the desktop
  // so a broker credential alone cannot turn AnkiConnect into an open proxy.
  if (ankiGuard(payload, message.username || '')) return;
  inFlight++;
  const work = (async () => {
    let result;
    try { result = await localAnkiCall(ankiPort, payload.action, Buffer.from(message.payload), 30000); }
    catch (e) { result = { ok: false, err: 'AnkiConnect failed' }; }
    const body = { id: message.id, replyTo: message.replyTo, result };
    return JSON.stringify({ ...body, mac: sign(body) });
  })();
  seen.set(message.id, work);
  try {
    const reply = await work;
    client.publish(message.replyTo, reply, { qos: 1, retain: false });
  } finally {
    inFlight--;
    setTimeout(() => seen.delete(message.id), 120000).unref();
  }
}

client.on('connect', () => {
  client.subscribe(REQUEST_TOPIC, { qos: 1 }, (err) => {
    if (err) console.error('MQTT subscribe failed:', err.message);
    else client.publish(STATUS_TOPIC, status(true), { qos: 1, retain: true }, (publishErr) => {
      if (publishErr) console.error('MQTT status publish failed:', publishErr.message);
      else console.log('Anki MQTT bridge ready');
    });
  });
});
client.on('message', (topic, raw, packet) => {
  if (topic !== REQUEST_TOPIC || packet.retain || raw.length > MAX_MESSAGE) return;
  try { handle(JSON.parse(raw.toString('utf8'))).catch((e) => console.error('Anki bridge:', e.message)); }
  catch (e) { /* Ignore malformed broker messages. */ }
});
client.on('error', (e) => console.error('MQTT:', e.message));
function shutdown() {
  client.publish(STATUS_TOPIC, status(false), { qos: 1, retain: true }, () => client.end(false, () => process.exit(0)));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
