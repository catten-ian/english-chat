'use strict';
const { execFileSync } = require('node:child_process');
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const branches = ['codex/beta','codex/dev','main','codex/old'];
for (const [i,target] of branches.entries()) {
  if (!i) continue;
  const source = branches[i-1];
  if (!git('branch','--list',target)) { console.log(target, '尚未建立'); continue; }
  const [ahead,behind] = git('rev-list','--left-right','--count',source+'...'+target).split(/\s+/).map(Number);
  console.log(source,'→',target,'待发布',ahead,'目标独有',behind,
    '晋升必须使用发布前线上快照，以上仅为 Git 差异统计');
}
if (git('status','--porcelain','--untracked-files=no')) console.log('工作树有未提交修改，统计仅包含提交。');
