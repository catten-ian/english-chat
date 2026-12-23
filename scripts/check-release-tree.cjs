'use strict';

/* Fail before installing dependencies when a promoted Git candidate is
 * missing its own scripts, workspace packages or versioned static resources. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
function checkReleaseTree(base = root, { built = false } = {}) {
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: base, encoding: 'utf8' }).split('\0'));
  const errors = new Set();
  // The Vite workspace explicitly emits these bundles; source Git must not commit them.
  const generated = new Set(['js/cards/browser.js','js/cards/vocabulary.js','js/cards/reading.js','js/cards/translation.js']);
  const requireFile = (relative) => {
    const absolute = path.resolve(base, relative);
    if (!absolute.startsWith(path.resolve(base) + path.sep) || !tracked.has(relative) ||
        !fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
      errors.add('Missing tracked release file: ' + relative);
      return false;
    }
    return true;
  };
  const manifest = relative => {
    if (!requireFile(relative)) return null;
    try { return JSON.parse(fs.readFileSync(path.join(base, relative), 'utf8')); }
    catch (_) { errors.add('Invalid JSON manifest: ' + relative); return null; }
  };
  ['pnpm-lock.yaml','pnpm-workspace.yaml','index.html','scripts/build-dev-index.js','scripts/build-beta-index.js',
    'scripts/responses-fallback-deploy.cjs','scripts/check-release-tree.cjs','apps/web/package.json','services/scheduler/package.json',
    'game/package.json','packages/fsrs/index.cjs','packages/fsrs/optimizer.cjs','packages/fsrs/package.json'].forEach(requireFile);

  const manifests = new Map();
  const packageManifestPaths = [...tracked].filter(relative =>
    relative === 'package.json' || /^(apps|packages|services)\/[^/]+\/package\.json$/.test(relative));
  for (const relative of packageManifestPaths) {
    const data = manifest(relative);
    if (!data) continue;
    manifests.set(relative, data);
  }
  const workspaces = new Map([...manifests].filter(([relative]) => relative !== 'package.json')
    .map(([relative, data]) => [data.name, relative]));
  for (const [relative, data] of manifests) {
    const dir = path.posix.dirname(relative);
    const dependencies = {...data.dependencies, ...data.devDependencies, ...data.optionalDependencies, ...data.peerDependencies};
    for (const [name, spec] of Object.entries(dependencies)) {
      if (typeof spec !== 'string' || !spec.startsWith('workspace:')) continue;
      const target = workspaces.get(name);
      if (!target) { errors.add(relative + ': Missing workspace dependency ' + name); continue; }
      const targetData = manifests.get(target);
      if (targetData?.main) requireFile(path.posix.join(path.posix.dirname(target), targetData.main));
    }
    for (const command of Object.values(data.scripts || {})) {
      // Direct script entrypoints only; compound commands are covered by verify.
      const direct = /^node\s+([\w./-]+\.(?:js|cjs|mjs))(?:\s|$)/.exec(command);
      if (direct) requireFile(path.posix.join(dir, direct[1]));
    }
  }
  // The tracked Stable source must be mount-agnostic; release scripts inject the actual mount.
  if (requireFile('index.html')) {
    const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
    if (!/<base href="\.\/"\s*>/.test(html)) errors.add('index.html: expected relative public base marker');
    for (const [, relative] of html.matchAll(/(?:src|href)="([^"?]+)\?v=[^"\s]+"/g)) {
      if (!generated.has(relative)) requireFile(relative);
    }
  }
  if (built) for (const relative of generated) {
    const absolute = path.join(base, relative);
    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile() || fs.statSync(absolute).size === 0) {
      errors.add('Missing generated release asset: ' + relative);
    }
  }
  return [...errors];
}

if (require.main === module) {
  const errors = checkReleaseTree(root, { built: process.argv.includes('--built') });
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else console.log('Release tree preflight passed.');
}
module.exports = { checkReleaseTree };
