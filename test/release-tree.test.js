'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {checkReleaseTree} = require('../scripts/check-release-tree.cjs');

test('candidate preflight rejects missing tracked workspace, script, and public asset', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'learning-release-tree-'));
  const put = (file, data='fixture') => {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), {recursive:true});
    fs.writeFileSync(absolute, data);
  };
  try {
    execFileSync('git', ['init', '-q'], {cwd:root});
    for (const file of [
      'pnpm-lock.yaml','pnpm-workspace.yaml','scripts/build-dev-index.js','scripts/build-beta-index.js',
      'scripts/responses-fallback-deploy.cjs','scripts/check-release-tree.cjs','scripts/check-syntax.js',
      'packages/fsrs/index.cjs','packages/fsrs/optimizer.cjs','js/icon.js'
    ]) put(file);
    put('index.html','<base href="./"><script src="js/icon.js?v=fixture"></script>');
    put('package.json', JSON.stringify({scripts:{check:'node scripts/check-syntax.js'}}));
    put('apps/web/package.json', JSON.stringify({name:'@english/web'}));
    put('game/package.json', '{}');
    put('services/scheduler/package.json', JSON.stringify({name:'@english/scheduler',dependencies:{'@english/fsrs':'workspace:*'}}));
    put('packages/fsrs/package.json', JSON.stringify({name:'@english/fsrs',main:'index.cjs'}));
    execFileSync('git',['add','.'],{cwd:root});
    assert.deepEqual(checkReleaseTree(root),[]);
    assert.match(checkReleaseTree(root,{built:true}).join('\n'),/Missing generated release asset/);
    for (const file of ['js/cards/browser.js','js/cards/vocabulary.js','js/cards/reading.js','js/cards/translation.js']) put(file);
    assert.deepEqual(checkReleaseTree(root,{built:true}),[]);
    execFileSync('git',['rm','--cached','-r','-f','packages/fsrs'],{cwd:root});
    fs.unlinkSync(path.join(root,'scripts/check-syntax.js'));
    fs.unlinkSync(path.join(root,'js/icon.js'));
    put('index.html','<base href="/english/"><script src="js/icon.js?v=fixture"></script>');
    const errors = checkReleaseTree(root).join('\n');
    assert.match(errors,/Missing workspace dependency @english\/fsrs/);
    assert.match(errors,/Missing tracked release file: scripts\/check-syntax.js/);
    assert.match(errors,/Missing tracked release file: js\/icon.js/);
    assert.match(errors,/expected relative public base marker/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
