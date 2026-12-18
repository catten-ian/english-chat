#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const tls = require('node:tls');
const aedes = require('aedes')();

const port = Number(process.env.MQTT_PORT || 8883);
const user = process.env.MQTT_USERNAME || '';
const pass = process.env.MQTT_PASSWORD || '';
const cert = process.env.MQTT_CERT || '/etc/ssl/certs/catten.cyou.crt';
const key = process.env.MQTT_KEY || '/etc/ssl/private/catten.cyou.key';
if (!user || !pass || !fs.existsSync(cert) || !fs.existsSync(key)) {
  console.error('MQTT_USERNAME, MQTT_PASSWORD, MQTT_CERT and MQTT_KEY are required');
  process.exit(1);
}

aedes.authenticate = (client, username, password, cb) => {
  const ok = username && password && username.toString() === user && password.toString() === pass;
  cb(null, !!ok);
};
aedes.authorizeSubscribe = (client, sub, cb) => {
  const ok = sub.topic === 'ai-en/anki/v1/request' ||
    sub.topic === 'ai-en/anki/v1/status' ||
    /^ai-en\/anki\/v1\/response\/[a-f0-9]{32}$/.test(sub.topic);
  cb(null, ok ? sub : new Error('subscription denied'));
};
aedes.authorizePublish = (client, packet, cb) => {
  const topic = packet.topic;
  const ok = topic === 'ai-en/anki/v1/request' || topic === 'ai-en/anki/v1/status' ||
    /^ai-en\/anki\/v1\/response\/[a-f0-9]{32}$/.test(topic);
  if (!ok || (topic !== 'ai-en/anki/v1/status' && packet.retain)) return cb(new Error('publish denied'));
  cb(null);
};

const server = tls.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, aedes.handle);
server.listen(port, '0.0.0.0', () => console.log('Anki MQTT broker listening on TLS port ' + port));
process.on('SIGTERM', () => { server.close(() => aedes.close(() => process.exit(0))); });
process.on('SIGINT', () => { server.close(() => aedes.close(() => process.exit(0))); });
