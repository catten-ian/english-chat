'use strict';

const crypto = require('node:crypto');
const mqtt = require('mqtt');
const { ANKI_MQTT_URL, ANKI_MQTT_USERNAME, ANKI_MQTT_PASSWORD, ANKI_MQTT_SECRET, ANKI_MQTT_SERVERNAME } = require('../config');

const REQUEST_TOPIC = 'ai-en/anki/v1/request';
const RESPONSE_PREFIX = 'ai-en/anki/v1/response/';
const STATUS_TOPIC = 'ai-en/anki/v1/status';
const MAX_MESSAGE = 16 * 1024 * 1024;

function sign(message) {
  return crypto.createHmac('sha256', ANKI_MQTT_SECRET).update(JSON.stringify(message)).digest('hex');
}

function verify(message) {
  if (!message || typeof message.mac !== 'string' || !/^[a-f0-9]{64}$/.test(message.mac)) return false;
  const { mac, ...body } = message;
  return crypto.timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(sign(body), 'hex'));
}

function connect(role, extra) {
  return mqtt.connect(ANKI_MQTT_URL, {
    username: ANKI_MQTT_USERNAME || undefined,
    password: ANKI_MQTT_PASSWORD || undefined,
    clientId: 'ai-en-anki-' + role + '-' + crypto.randomBytes(8).toString('hex'),
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 10000,
    ...(ANKI_MQTT_SERVERNAME ? { servername: ANKI_MQTT_SERVERNAME } : {}),
    // Commands and replies must never be retained or queued for an offline Anki.
    queueQoSZero: false,
    ...extra
  });
}

class AnkiMqttClient {
  constructor() {
    this.pending = new Map();
    this.ready = false;
    this.bridgeOnline = false;
    this.responseTopic = RESPONSE_PREFIX + crypto.randomBytes(16).toString('hex');
    this.client = connect('server');
    this.client.on('connect', () => {
      this.client.subscribe([this.responseTopic, STATUS_TOPIC], { qos: 1 }, (err) => { this.ready = !err; });
    });
    this.client.on('close', () => { this.ready = false; this.bridgeOnline = false; });
    this.client.on('error', () => { this.ready = false; this.bridgeOnline = false; });
    this.client.on('message', (topic, raw) => {
      if (raw.length > MAX_MESSAGE) return;
      let message;
      try { message = JSON.parse(raw.toString('utf8')); } catch (e) { return; }
      if (!verify(message)) return;
      if (topic === STATUS_TOPIC) {
        this.bridgeOnline = message.online === true;
        return;
      }
      if (topic !== this.responseTopic || message.replyTo !== this.responseTopic) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve(message.result);
    });
  }

  async call(payload, timeoutMs, username) {
    if (!this.ready) {
      const deadline = Date.now() + 5000;
      while ((!this.ready || !this.bridgeOnline) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!this.ready) return { ok: false, err: 'mqtt broker unavailable' };
    if (!this.bridgeOnline) return { ok: false, err: 'mqtt bridge unavailable' };
    if (payload.length > MAX_MESSAGE - 1024) return { ok: false, err: 'mqtt request too large' };
    const id = crypto.randomUUID();
    const body = { id, replyTo: this.responseTopic, issuedAt: Date.now(), username, payload: payload.toString('utf8') };
    const message = JSON.stringify({ ...body, mac: sign(body) });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, err: 'mqtt bridge timeout' });
      }, Math.max(45000, timeoutMs || 0));
      this.pending.set(id, { resolve, timer });
      this.client.publish(REQUEST_TOPIC, message, { qos: 1, retain: false }, (err) => {
        if (!err || !this.pending.has(id)) return;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, err: 'mqtt publish failed' });
      });
    });
  }

  close() {
    this.ready = false;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, err: 'mqtt shutting down' });
      this.pending.delete(id);
    }
    this.client.end(true);
  }
}

module.exports = { AnkiMqttClient, REQUEST_TOPIC, RESPONSE_PREFIX, STATUS_TOPIC, MAX_MESSAGE, sign, verify, connect };
