'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildMountedIndex } = require('./build-dev-index');

function injectBetaAppearance(html) {
  const intro = '<link rel="stylesheet" href="css/beta-appearance.css?v=3">\n' +
    '<script defer src="js/beta-appearance.js?v=3"></script>\n';
  if (!html.includes('</head>')) throw new Error('Missing beta head closing tag');
  return html.replace(/<link rel="stylesheet" href="css\/beta-appearance\.css\?v=[^"\s]+">\r?\n<script defer src="js\/beta-appearance\.js\?v=[^"\s]+"><\/script>\r?\n/g, '')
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
