'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildDevIndex } = require('../scripts/build-dev-index');
const { buildBetaIndex } = require('../scripts/build-beta-index');
const root = path.join(__dirname, '..');

test('dev entry mounts every resource and fingerprints its actual content', () => {
  const html = buildDevIndex(fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
  assert.ok(html.includes('<base href="/english-dev/">'));
  assert.equal(buildDevIndex(html), html);
  for (const [, file, revision] of html.matchAll(/(?:src|href)="([^"?]+)\?v=([^"\s]+)/g)) {
    assert.equal(revision, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 16));
    assert.equal(new URL(file, 'https://www.catten.cyou/english-dev/').pathname, '/english-dev/' + file);
  }
});

test('beta entry isolates every resource under the beta mount and fingerprints content', () => {
  const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const html = buildBetaIndex(source);
  assert.ok(html.includes('<base href="/english-beta/">'));
  assert.equal(buildBetaIndex(html), html);
  assert.match(html, /href="css\/beta-appearance\.css\?v=[a-f0-9]{16}"/);
  assert.match(html, /<script defer src="js\/beta-appearance\.js\?v=[a-f0-9]{16}"/);
  assert.doesNotMatch(buildDevIndex(source), /beta-appearance\./);
  for (const [, file, revision] of html.matchAll(/(?:src|href)="([^"?]+)\?v=([^"\s]+)/g)) {
    assert.equal(revision, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 16));
    assert.equal(new URL(file, 'https://www.catten.cyou/english-beta/').pathname, '/english-beta/' + file);
  }
  const storage = fs.readFileSync(path.join(root, 'js/storage.js'), 'utf8');
  assert.match(storage, /_queryVersion === 'beta'.*\? '\/api-beta'/s);
});

test('homepage overflowing a short viewport remains reachable from its top', () => {
  const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  assert.match(css, /\.home-inner\s*\{[^}]*margin-block:\s*auto;[^}]*flex-shrink:\s*0;/);
});

test('both mobile drawers are above their shared backdrop', () => {
  const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  assert.match(css, /body\.drawer-open \.sidebar,\s*body\.drawer-open \.side-panel\s*\{\s*z-index:\s*1200;/);
  assert.match(css, /body\.drawer-open \.drawer-backdrop\s*\{[^}]*z-index:\s*1190;/);
});
