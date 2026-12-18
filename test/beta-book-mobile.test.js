'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const css = readFileSync(path.join(__dirname, '../css/beta-appearance.css'), 'utf8');
const script = readFileSync(path.join(__dirname, '../js/beta-appearance.js'), 'utf8');

test('the online Beta mobile folio uses one leaf and reserves space for the desk tools', () => {
  assert.match(css, /@media \(max-width: 767px\) \{\s*\[data-beta-layout="book"\] \{[^}]*--book-margin: 10px;[^}]*--book-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.beta-book-jacket > span:nth-of-type\(2\) \{ display: none; \}/);
  assert.match(css, /\.beta-desk-left, \[data-beta-layout="book"\] \.beta-desk-right \{[^}]*flex-direction: row;/);
  assert.match(css, /\.main-area \{ padding-top: 61px; \}/);
  assert.match(css, /:has\(\.beta-desk-card:not\(\[hidden\]\)\) \.main-area \{ padding-top: 132px; \}/);
});

test('book setup decorates chapter cards without treating the full-exam link as a chapter', () => {
  assert.match(script, /const mode = icon\.closest\('\[data-mode\]'\)\?\.dataset\.mode;\s*const name = mode \? modeIcons\[mode\] : null;\s*if \(name\)/);
  assert.match(script, /const grid = home\.querySelector\('\.home-grid'\);[\s\S]*?secondPage\.append\(heading, grid\)/);
  const index = readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(index, /class="home-grid"[\s\S]*?id="beta-full-exam-home"[^>]*href="speaking-exam\.html\?version=beta"/);
});

test('the online Beta desk keeps the lookup card hidden until a word is available', () => {
  assert.match(script, /class="beta-desk-right"[\s\S]*?class="beta-desk-tool beta-desk-quill"[\s\S]*?class="beta-desk-card" hidden[\s\S]*?class="beta-desk-tool beta-desk-vocab"/);
  assert.match(script, /lookup = \{ \.\.\.event\.detail \};\s*card\.hidden = false;\s*card\.firstElementChild\.textContent = lookup\.word;/);
  assert.match(script, /document\.addEventListener\('beta-desk-lookup', updateIndexCard\);/);
});
