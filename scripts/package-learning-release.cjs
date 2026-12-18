'use strict';
// Run after the workspace and game builds. The same archive is staged in
// Beta and Stable; private data, .env, and dependencies are not bundled.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname,'..');
const git = (...args) => execFileSync('git',args,{cwd:root,encoding:'utf8'});
const tracked = [
  'server.js','server','css','js','vendor','img','index.html','help.html',
  'speaking-exam.html','speaking-review.html','scripts/build-beta-index.js',
  'scripts/build-dev-index.js','shared','game/src/content/navigation.json',
  'packages/learning','package.json','package-lock.json'
];
const assets = ['js/cards/browser.js','js/cards/vocabulary.js','js/cards/reading.js','js/cards/translation.js'];
if (!process.argv[2]) throw Error('Usage: node scripts/package-learning-release.cjs <output.tar.gz>');
const output = path.resolve(process.argv[2]);
const outputParent = fs.realpathSync(path.dirname(output));
if (!output.endsWith('.tar.gz') || outputParent === root || outputParent.startsWith(root + path.sep) || fs.existsSync(output)) {
  throw Error('Choose a new .tar.gz file outside the checkout');
}
if (git('status','--porcelain','--untracked-files=normal').trim()) throw Error('Commit the release source before packaging');
for (const name of [...assets,'game/dist/index.html','game/dist/assets/environment/bellweather-harbor-v6.glb']) {
  if (!fs.statSync(path.join(root,name)).isFile()) throw Error('Build output is missing: ' + name);
}
const files = git('ls-files','-z','--',...tracked).split('\0').filter(Boolean);
const exclude = /(?:^|\/)(?:\.env(?:\.[^/]+)?|node_modules|data)(?:\/|$)|\.(?:db|sqlite3?)(?:-(?:wal|shm))?$/i;
const entries = [...new Set([...files.filter(file => !exclude.test(file)),...assets,'game/dist'])];
if (entries.some(file => /[\r\n]/.test(file) || file.startsWith('-'))) throw Error('Unsupported release filename');
const outputFile = fs.openSync(output,'wx');
try {
  execFileSync('tar',['-czf','-','-T','-'],{
    cwd:root, input:entries.join('\n')+'\n', stdio:['pipe',outputFile,'inherit']
  });
} finally {
  fs.closeSync(outputFile);
}
(async () => {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(output)) hash.update(chunk);
  console.log(JSON.stringify({commit:git('rev-parse','HEAD').trim(), sha256:hash.digest('hex'), archive:output}));
})().catch(err => { console.error(err.message); process.exitCode=1; });
