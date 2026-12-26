'use strict';

// Run against snapshots of the live dev and beta trees, with separately
// reviewed local overrides. The destination must be a fresh staging directory.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const [dev, beta, overrides, stage] = process.argv.slice(2).map(arg => path.resolve(arg));
if (!stage || fs.readdirSync(stage).length) throw new Error('Expected an empty staging directory');

function copy(source, name) {
  const target = path.join(stage, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(path.join(source, name), target, { recursive: true, errorOnExist: false });
}

function edit(name, transform) {
  const target = path.join(stage, name);
  const before = fs.readFileSync(target, 'utf8');
  const after = transform(before.replace(/\r\n/g, '\n'));
  fs.writeFileSync(target, after);
}

function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Unexpected source around ' + from);
  return text.replace(from, () => to);
}

// Preserve dev-only files, then bring in beta code and assets. Live state,
// environment files, old builds, backups and the scheduler stay outside stage.
for (const name of ['js', 'css', 'img', 'vendor', 'server', 'server.js']) copy(dev, name);
for (const name of ['index.html', 'js', 'css', 'img', 'server', 'shared', 'game/dist', 'game/src/content/navigation.json']) copy(beta, name);
for (const name of ['js/app/37-translation-grading.js', 'server/routes/proxy.js']) copy(dev, name);
for (const name of [
  'js/app/15-modes.js', 'js/app/18-games.js', 'js/app/26-game-reading.js',
  'js/app/39-question-banks.js', 'server/services/reading-sources.js'
]) copy(overrides, name);

// Retain dev's inline reading styles. Beta has the new translation and exam
// bank styles, so the explicit override includes just the new bank controls.
const devCss = fs.readFileSync(path.join(dev, 'css/style.css'), 'utf8');
const readingStyles = devCss.indexOf('.reading-glossary { padding:0;');
if (readingStyles < 0) throw new Error('Missing dev reading styles');
const localCss = fs.readFileSync(path.join(overrides, 'css/style.css'), 'utf8');
const bankStyles = localCss.split('\n').filter(line => /^(?:\.qg-bank-controls|#clozeBankControls)/.test(line)).join('\n');
if (!bankStyles) throw new Error('Missing focused bank styles');
edit('css/style.css', text => text + '\n' + devCss.slice(readingStyles) + '\n' + bankStyles + '\n');

const localInit = fs.readFileSync(path.join(overrides, 'js/app/19-init.js'), 'utf8').replace(/\r\n/g, '\n');
const clozeAction = localInit.match(/registerAction\('cloze-next', function \(\) \{[\s\S]*?\n\}\);/)?.[0];
if (!clozeAction) throw new Error('Missing 11-choose-10 action');
edit('js/app/19-init.js', text => replaceOnce(text, "registerAction('cloze-next', function () { clozeNext(); });", clozeAction));

// Beta's embedded world build uses Vite's compile-time base for chunk and
// media URLs. Rebase that prefix only; the build already recognizes /api-dev.
const gameDist = path.join(stage, 'game/dist');
for (const name of fs.readdirSync(path.join(gameDist, 'assets')).filter(name => /\.(js|css)$/.test(name))) {
  edit('game/dist/assets/' + name, text => text.replaceAll('/english-beta/world-game/', '/english-dev/world-game/'));
}
edit('game/dist/index.html', text => text.replaceAll('/english-beta/world-game/', '/english-dev/world-game/')
  .replace(/((?:href|src)="\/english-dev\/world-game\/)(assets\/[^"?]+\.(?:js|css))(?:\?v=[^"]+)?"/g, (_, prefix, name) => {
    const hash = createHash('sha256').update(fs.readFileSync(path.join(gameDist, name))).digest('hex').slice(0, 16);
    return prefix + name + '?v=' + hash + '"';
  }));
edit('js/world-game.js', text => {
  const old = "'/english?version=' + (version.startsWith('beta') ? 'beta' : 'dev') + '/world-game'";
  text = replaceOnce(text, old, "(version.startsWith('beta') ? '/english?version=beta/world-game' : '/english-dev/world-game/')");
  return replaceOnce(text, "'/english?version=' + (version.startsWith('beta') || current.pathname.startsWith('/english-beta/') ? 'beta' : 'dev') + '/world-game'",
    "(version.startsWith('beta') || current.pathname.startsWith('/english-beta/') ? '/english?version=beta/world-game' : '/english-dev/world-game/')");
});

// Both services share the same world database. Beta's existing worker can
// drain jobs enqueued through either service without starting another probe loop.
edit('server/app.js', text => replaceOnce(text, '  worldGameRoutes.startWorker();', '  // The beta service processes world-game jobs from the shared database.'));
edit('server/routes/static.js', text => {
  if (!text.includes('function serveGamePage')) throw new Error('Missing world renderer');
  return replaceOnce(text, "  if (decoded.includes('\\0')) { sendJson(res, 400, { error: 'bad request' }); return; }",
    "  if (decoded.includes('\\0')) { sendJson(res, 400, { error: 'bad request' }); return; }\n" +
    "  if (decoded === '/world-game/' || decoded === '/world-game') { serveGamePage(res); return; }\n" +
    "  if (decoded === '/help.html') { sendFile(res, path.join(path.dirname(INDEX_FILE), 'help.html')); return; }");
});
copy(overrides, 'help.html');

edit('index.html', text => {
  text = replaceOnce(text, '<base href="/english-beta/">', '<base href="/english-dev/">');
  text = replaceOnce(text, '新一组 →</button>', '新一组 →</button>\n          <div id="clozeBankControls"></div>');
  return text.replace(/((?:href|src)=")((?:js|css|img|vendor)\/[^"?]+)(?:\?v=[^"]+)?(")/g, (_, open, name, close) => {
    const hash = createHash('sha256').update(fs.readFileSync(path.join(stage, name))).digest('hex').slice(0, 16);
    return open + name + '?v=' + hash + close;
  });
});
console.log('Prepared dev merge from both live version trees');
