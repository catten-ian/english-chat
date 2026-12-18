'use strict';
const { execFileSync } = require('node:child_process');
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const branches = ['codex/dev','codex/beta','main'];
for (const [i,target] of branches.entries()) {
  if (!i) continue;
  const source = branches[i-1];
  const [ahead,behind] = git('rev-list','--left-right','--count',source+'...'+target).split(/\s+/).map(Number);
  console.log(source,'→',target,'待发布',ahead,'目标独有',behind,
    behind ? '请先合并目标独有提交并验证' : ahead ? '可快进' : '已同步');
}
if (git('status','--porcelain','--untracked-files=no')) console.log('工作树有未提交修改，统计仅包含提交。');
