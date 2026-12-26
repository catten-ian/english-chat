'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const staging = process.env.MOCK2_WRITTEN_STAGE;
const sandbox = { window: {}, esc: String, registerAction() {}, renderTrBankPanel() {} };
for (const module of ['39-question-banks', '44-beta-paper']) {
  vm.runInNewContext(readFileSync(path.join(root, 'js/app', module + '.js'), 'utf8'), sandbox);
}
if (!staging) {
  vm.runInNewContext(readFileSync(path.join(root, 'js/shanghai-practice-bank.js'), 'utf8'), sandbox);
}
const bank = staging
  ? JSON.parse(readFileSync(path.join(staging, 'written.json'), 'utf8'))
  : sandbox.window.SHANGHAI_PRACTICE_BANK;
const expected = { grammar: 32, 'eleven-ten': 32, cloze: 32, reading: 96,
  'six-four': 32, summary: 32, translate: 128, writing: 31 };
const written = Object.fromEntries(Object.keys(expected).map(kind => [kind,
  bank[kind].filter(row => row.sourceType === 'mock2' && [2025, 2026].includes(row.year))
]));
const entry = (kind, year, district, article) => written[kind].find(row =>
  row.paperTitle === `${year} 二模 · ${district}` && (!article || row.readingType === article));

test('2025–26 second mock written bank has one source per district and all available answer slots', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(written).map(([kind, rows]) => [kind, rows.length])), expected);
  const rows = Object.values(written).flat();
  assert.equal(new Set(rows.map(row => row.id)).size, 415);
  assert.equal(rows.reduce((total, row) => total + (row.questions?.length ?? row.answers?.length ?? 1), 0), 1791);
  const papers = sandbox.betaPaperBank(written);
  assert.equal(papers.length, 32);
  for (const paper of papers) {
    const missing = Array.from(paper.missing).filter(label => label !== '听力');
    if (paper.title === '2026 二模 · 杨浦') assert.deepEqual(missing, ['作文']);
    else assert.deepEqual(missing, [], paper.title);
  }
});

test('金山扫描卷第 6–9 页的表格、跨页段落和第 11 页答案一致', () => {
  const b = entry('reading', 2026, '金山', 'B'), c = entry('reading', 2026, '金山', 'C');
  const six = entry('six-four', 2026, '金山');
  assert.match(b.passage, /2aa819f4d26af532\.png/);
  assert.match(b.passage, /Friday \| 3D art gallery/);
  assert.match(c.passage, /finding turned out to be the case even for individuals/);
  const answers = [...b.questions, ...c.questions].map(q => q.answer).concat(Array.from(six.answers));
  assert.equal(answers.map(index => 'ABCDEF'[index]).join(''), 'BCBDDCAECFD');
  assert.deepEqual(six.passage.match(/\[\d+\]/g), ['[1]', '[2]', '[3]', '[4]']);
});

test('supplementary original answer files resolve known second mock discrepancies', () => {
  const pudong = entry('grammar', 2026, '浦东新区');
  assert.equal(pudong.questions[1].answer, 'what/all');
  const sample = { ...pudong.questions[1], number: 2, kind: 'inline-text' };
  sandbox.betaReadingNormalize = text => text.trim().toLowerCase();
  assert.ok(sandbox.betaPaperGrade([{ questions: [sample] }], { 2: 'all' })[0].correct);
  assert.equal(entry('reading', 2026, '浦东新区', 'A').questions[2].answer, 3);
  assert.deepEqual(entry('grammar', 2026, '崇明').questions[3].answer.split('/'),
    ['Having traveled', 'Having travelled', 'Traveling', 'Travelling']);
  assert.deepEqual(entry('grammar', 2025, '奉贤').questions[8].answer.split('/'), ['rather than', 'instead of']);
  const fengxian = entry('summary', 2025, '奉贤');
  assert.equal(fengxian.referenceVariants.length, 2);
  assert.match(fengxian.taskPrompt, /main point\(s\)/);
  for (const item of written.summary) assert.doesNotMatch(item.passage, /第\s*[IⅠⅡ]+\s*卷/);
});

test('all written figures match the source content hash and paired photos render in order', () => {
  const assets = new Set(Array.from(JSON.stringify(written).matchAll(/\[\[exam-image:([^\]]+)\]\]/g), m => m[1]));
  assert.equal(assets.size, 68);
  for (const asset of assets) {
    const bytes = readFileSync(path.join(staging || root, 'img', 'exam-assets', asset));
    assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 16), asset.split('.')[0]);
  }
  const songjiang = entry('writing', 2025, '松江');
  const html = sandbox.renderImportedExamText(songjiang.prompt, true);
  assert.match(html, /61247092cb36a944\.png[^>]+><\/div><div>Ne Zha<\/div>.*7543b12d65adbcd5\.png[^>]+><\/div><div>Mulan<\/div>/);
  const steps = entry('reading', 2025, '松江', 'B').passage;
  assert.match(steps, /Step 5\n\n\[\[exam-image:a59feafc34d8eea6\.png\]\]\n\nStep 5: Homebuyers complete/);
  assert.match(entry('reading', 2026, '黄浦', 'B').passage, /Adulthood \| 32-66 \| Brain activity becomes steady/);
  assert.match(entry('reading', 2026, '奉贤', 'B').passage, /The list of what you bought/);
});
