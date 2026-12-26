'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildMountedIndex } = require('./build-dev-index');

function injectBetaAppearance(html) {
  const intro = '<link rel="stylesheet" href="css/beta-appearance.css?v=5">\n' +
    '<link rel="stylesheet" href="css/fluent2.css?v=2">\n' +
    '<script defer src="js/beta-appearance.js?v=5"></script>\n';
  if (!html.includes('</head>') || !html.includes('<div class="home-grid">') ||
      !html.includes('<p class="login-sub">')) throw new Error('Missing Beta homepage insertion point');
  const featured = '<a id="beta-full-exam-home" class="home-card home-card-featured home-card-link" href="speaking-exam.html?version=beta" aria-label="查看上海高考英语听说全真模拟题型和试卷">\n' +
    '        <div class="home-ico home-exam-mark" aria-hidden="true">高考<br>全真</div>\n' +
    '        <div class="home-name">上海听说全真模拟</div>\n' +
    '        <div class="home-desc">按完整试卷体验听力与口语流程。现在即可查看题型与试卷，登录后开始练习。</div>\n' +
    '      </a>\n\n';
  const preview = '<a id="beta-full-exam-preview" class="login-preview-link" href="speaking-exam.html?version=beta">\n' +
    '      先预览全真模拟题型与试卷内容 <span aria-hidden="true">→</span>\n' +
    '    </a>\n';
  let output = html
    .replace(/<link rel="stylesheet" href="css\/(?:beta-appearance|fluent2)\.css\?v=[^"\s]+">\r?\n/g, '')
    .replace(/<script defer src="js\/beta-appearance\.js\?v=[^"\s]+"><\/script>\r?\n/g, '');
  if (!output.includes('id="beta-full-exam-home"')) {
    output = output.replace('<div class="home-grid">', '<div class="home-grid">\n\n      ' + featured.trimStart());
  }
  if (!output.includes('id="beta-full-exam-preview"')) {
    output = output.replace(/<p class="login-sub">[^<]*<\/p>/, line => line + '\n\n    ' + preview.trimEnd());
  }
  return output
    .replace('</head>', intro + '</head>');
}

function buildBetaIndex(html, root) {
  return buildMountedIndex(injectBetaAppearance(html), '/english-beta/', root);
}

if (require.main === module) {
  const destination = process.argv[2];
  if (!destination) throw new Error('Pass an output HTML path outside the stable checkout');
  const root = path.join(__dirname, '..');
  fs.writeFileSync(destination, buildBetaIndex(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), root));
}

module.exports = { buildBetaIndex, injectBetaAppearance };
