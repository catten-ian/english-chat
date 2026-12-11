'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const [liveDirArg, outputArg] = process.argv.slice(2);
if (!liveDirArg || !outputArg) throw new Error('Usage: node prepare-beta-listening-deploy.js <downloaded-beta-root> <staging-dir>');
const liveDir = path.resolve(liveDirArg);
const outDir = path.resolve(outputArg);
const repo = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(liveDir, file), 'utf8').replace(/\r\n/g, '\n');
const write = (file, contents) => {
  const dest = path.join(outDir, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, contents);
};
const countOf = (text, needle) => text.split(needle).length - 1;
function replaceOnce(text, from, to, label) {
  if (countOf(text, from) !== 1) throw new Error('Unexpected beta baseline in ' + label);
  return text.replace(from, to);
}
function extract(source, start, end) {
  const left = source.indexOf(start);
  const right = source.indexOf(end, left + start.length);
  if (left < 0 || right <= left) throw new Error('Cannot extract ' + start);
  return source.slice(left, right);
}

for (const file of ['css/style.css', 'js/app/01-core.js', 'js/app/15-modes.js', 'js/app/39-question-banks.js', 'server/app.js']) write(file, read(file));

let style = read('css/style.css');
const localStyle = fs.readFileSync(path.join(repo, 'css/style.css'), 'utf8').replace(/\r\n/g, '\n');
const listeningStyles = extract(localStyle, '.qg-listening-sources,.qg-listening-controls,.qg-listening-jump', '\n.qg-feedback');
style = replaceOnce(style, '.qg-play-audio { display:block; margin:8px auto 16px; }', listeningStyles.trim(), 'listening desktop styles');
const mobileStyles = extract(localStyle, '  .qg-listening-player { padding:10px 12px; }', '\n}');
style = replaceOnce(style, '  .qg-gap select { max-width:130px; }',
  '  .qg-gap select { max-width:130px; }\n' + mobileStyles, 'listening mobile styles');
write('css/style.css', style);

let core = read('js/app/01-core.js');
const localCore = fs.readFileSync(path.join(repo, 'js/app/01-core.js'), 'utf8');
core = replaceOnce(core, '    try { URL.revokeObjectURL(s.url); } catch (e) {}',
  '    if (s.url) { try { URL.revokeObjectURL(s.url); } catch (e) {} }', 'AudioManager');
const playerMethods = extract(localCore, '  // The listening player owns its source and position.', '  return { speakBlob, stopSpeech, isSpeaking, claimPlayer, releasePlayer };');
core = replaceOnce(core, '  return { speakBlob, stopSpeech, isSpeaking };', playerMethods + '  return { speakBlob, stopSpeech, isSpeaking, claimPlayer, releasePlayer };', 'AudioManager export');
write('js/app/01-core.js', core);

let modes = read('js/app/15-modes.js');
modes = replaceOnce(modes, 'function showHome() {', 'function showHome() {\n  if (typeof stopListeningPlayer === \'function\') stopListeningPlayer();', 'showHome');
modes = replaceOnce(modes, '  if (!gameTabs.includes(game)) game = \'charade\';',
  '  if (!gameTabs.includes(game)) game = \'charade\';\n  if (game !== \'listening\' && typeof stopListeningPlayer === \'function\') stopListeningPlayer();', 'game switch');
modes = replaceOnce(modes, '  if (currentMode === mode && !force && !onHome) return;',
  '  if (currentMode === mode && !force && !onHome) return;\n  if (mode !== \'game\' && typeof stopListeningPlayer === \'function\') stopListeningPlayer();', 'mode switch');
write('js/app/15-modes.js', modes);

let bank = read('js/app/39-question-banks.js');
const localBank = fs.readFileSync(path.join(repo, 'js/app/39-question-banks.js'), 'utf8');
// Preserve the exact JSON source by replacing the full prompt line.
const promptStart = localBank.indexOf("    listening: '");
const promptEnd = localBank.indexOf("'\n  };", promptStart);
const newPrompt = localBank.slice(promptStart, promptEnd + 1);
const oldPromptStart = bank.indexOf("    listening: '");
const oldPromptEnd = bank.indexOf("'\n  };", oldPromptStart) + 1;
if (oldPromptStart < 0 || oldPromptEnd <= oldPromptStart) throw new Error('Listening prompt not found');
bank = bank.slice(0, oldPromptStart) + newPrompt + bank.slice(oldPromptEnd);

const originalNew = extract(localBank, 'async function questionGameNew(game) {', '\nfunction loadElevenTenBankItem');
bank = replaceOnce(bank, extract(bank, 'async function questionGameNew(game) {', '\nfunction loadElevenTenBankItem'), originalNew, 'questionGameNew');
const listeningBranch = `  if (!root) return;
  if (game === 'speaking') { renderSpeakingGame(root); return; }
  if (game === 'listening') {
    const saved = getSetting('questionGameListening', null);
    const exercise = isValidListeningExercise(saved) ? saved : SHANGHAI_LISTENING_BANK[0];
    renderListeningExercise(root, exercise);
    return;
  }`;
bank = replaceOnce(bank, `  if (!root) return;
  if (game === 'speaking') { renderSpeakingGame(root); return; }`, listeningBranch, 'listening mode entry');
const listeningHelpers = extract(localBank, 'function listeningAudioText(exercise) {', '\nfunction renderSixFourExercise');
bank = replaceOnce(bank, 'function renderSixFourExercise', listeningHelpers + '\nfunction renderSixFourExercise', 'listening schema helpers');
const listeningUi = extract(localBank, 'function renderListeningExercise(root, exercise) {', '\nfunction renderSpeakingGame');
const oldListeningUi = extract(bank, 'function renderListeningExercise(root, exercise) {', '\nfunction renderSpeakingGame');
bank = replaceOnce(bank, oldListeningUi, listeningUi, 'listening player UI');
bank = replaceOnce(bank, `registerAction('listening-play', function () { playListeningAudio(); });`,
  `registerAction('listening-toggle', function () { toggleListeningPlayback(); });
registerAction('listening-jump', (_event, seconds) => jumpListeningAudio(seconds));
registerAction('listening-generate', function () { generateListeningExercise(); });
registerAction('listening-original', function () {
  if (!listeningSession) return;
  renderListeningExercise(listeningSession.root, SHANGHAI_LISTENING_BANK[0]);
});`, 'listening actions');
bank = replaceOnce(bank, 'let questionGameListening = null;',
  'let questionGameListening = null;\nlet listeningSession = null;', 'listening state');
write('js/app/39-question-banks.js', bank);

for (const file of ['js/listening-bank.js', 'img/listening/shanghai-2023-autumn.mp3']) {
  const source = path.join(repo, file);
  const dest = path.join(outDir, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(source, dest);
}

let app = read('server/app.js');
app = replaceOnce(app, 'serveStatic(res, pathname, baseHref ? { baseHref } : null);',
  'serveStatic(res, pathname, { baseHref, request: req });', 'static request context');
write('server/app.js', app);

let staticRoute = read('server/routes/static.js');
const currentStatic = fs.readFileSync(path.join(repo, 'server/routes/static.js'), 'utf8');
const rangeHandler = extract(currentStatic, 'function sendListeningRecording(req, res, abs) {', '\nfunction serveStatic(res, pathname, opts) {');
staticRoute = replaceOnce(staticRoute, 'function serveStatic(res, pathname, opts) {',
  rangeHandler + '\nfunction serveStatic(res, pathname, opts) {', 'range handler');
staticRoute = replaceOnce(staticRoute,
  '    // Music URLs include the source file version, so audio can be kept in the\n' +
  '    // browser cache for a long time without serving a stale replacement.\n' +
  "    sendFile(res, abs, prefix === '/music/' ? 'public, max-age=31536000, immutable' : undefined);",
  "    if (prefix === '/img/' && /^\\/img\\/listening\\/[a-z0-9-]+\\.mp3$/.test(decoded)) {\n" +
  '      sendListeningRecording(opts?.request, res, abs);\n      return;\n    }\n' +
  '    // Music URLs include the source file version, so audio can be kept in the\n' +
  '    // browser cache for a long time without serving a stale replacement.\n' +
  "    sendFile(res, abs, prefix === '/music/' ? 'public, max-age=31536000, immutable' : undefined);", 'listening asset route');
write('server/routes/static.js', staticRoute);

let html = read('index.html');
const assets = ['css/style.css', 'js/app/01-core.js', 'js/app/15-modes.js', 'js/app/39-question-banks.js'];
for (const file of assets) {
  const absolute = path.join(outDir, file);
  const digest = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex').slice(0, 16);
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp('((?:src|href)="' + escaped + ')\\?v=[^"\\s]+"');
  if (!expression.test(html)) throw new Error('Beta entry is missing ' + file);
  html = html.replace(expression, '$1?v=' + digest + '"');
}
const bankTag = /<script src="js\/app\/39-question-banks\.js\?v=[^"]+"><\/script>/;
if (!bankTag.test(html) || html.includes('js/listening-bank.js')) throw new Error('Unexpected beta listening script tags');
html = html.replace(bankTag, '<script src="js/listening-bank.js?v=' +
  crypto.createHash('sha256').update(fs.readFileSync(path.join(outDir, 'js/listening-bank.js'))).digest('hex').slice(0, 16) +
  '"></script>\n$&');
write('index.html', html);
console.log('Prepared listening player release:', outDir);
