'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(require.resolve('../js/book-renderer.js'), 'utf8');

test('bookmarks cross the spine in chapter order and reverse on returning', () => {
  const { document } = parseHTML('<div id="layout"><nav>' +
    '<button class="mode-btn"></button>'.repeat(6) +
    '<button class="beta-world-bookmark"></button></nav></div>');
  const layout = document.getElementById('layout');
  const nav = layout.querySelector('nav');
  const buttons = Array.from(nav.children);
  const context = { document, layout, nav, performance, pi: Math.PI, active: () => true,
    cancelAnimationFrame() {}, reduced: { matches: true }, paint() {}, shadeRibbon() {} };
  vm.runInNewContext('let position = .08; const dyes = []; const silk = new WeakMap();' +
    source.slice(source.indexOf('function ribbon('), source.indexOf('let position =')) +
    source.slice(source.indexOf('let frame, last'), source.indexOf('function reset()')), context);
  for (const index of [0, 2, 5, 1, 6, 0]) {
    buttons.forEach((button, i) => button.classList.toggle('active', i === index));
    layout.classList.toggle('beta-world-open', index === 6);
    context.arrange();
    buttons.forEach((button, i) => {
      assert.equal(parseFloat(button.style.left) < 50, i < index);
      assert.equal(button.hasAttribute('data-current'), i === index);
      assert.equal(button.querySelectorAll('canvas').length, 1);
    });
  }
});

test('the pen follows the entire transcript and restores its classic position', () => {
  const { document } = parseHTML('<div><div id="messages"><p>one</p><p>reply</p></div><aside></aside>' +
    '<div class="input-area"><textarea id="userInput"></textarea></div></div>');
  const bootstrap = fs.readFileSync(require.resolve('../js/beta-appearance.js'),'utf8');
  const preferences = { layout: 'book' };
  let update;
  const context = { document, preferences, byId: id => document.getElementById(id),
    matchMedia: () => ({matches:true,addEventListener(){}}),
    MutationObserver: class { constructor(fn){ update=fn; } observe(){} },
    bindPaperFolios: () => () => {} };
  vm.runInNewContext(bootstrap.slice(bootstrap.indexOf('  function initChatFolios'),bootstrap.indexOf('  function initDictionaryFolios')),context);
  context.initChatFolios();
  const input = document.querySelector('.input-area');
  const messages = document.getElementById('messages');
  update();
  assert.equal(messages.nextElementSibling,input);
  assert.equal(messages.children.length,2);
  preferences.layout = 'classic';
  update();
  assert.equal(input.previousElementSibling.localName,'aside');
  assert.equal(document.querySelector('.book-dialogue'),null);
});
