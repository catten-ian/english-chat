'use strict';

const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const context = vm.createContext({ window: {} });
for (const file of ['shanghai-practice-bank.js', 'shanghai-2027-exam.js', 'speaking-paper-bank.js']) {
  vm.runInContext(readFileSync(path.join(root, 'js', file), 'utf8'), context);
}
const bank = context.window.SHANGHAI_PRACTICE_BANK;
const paperId = title => 'speaking-paper:' + encodeURIComponent(title);

test('Pudong volumes appear as individual 12-task papers and older 24-task records still resolve', () => {
  const title = '2026 一模 · 浦东新区';
  const papers = context.speakingPaperGroups(bank.speaking);
  const first = context.speakingPaperTasks(bank.speaking, paperId(title + ' · 卷1'));
  const second = context.speakingPaperTasks(bank.speaking, paperId(title + ' · 卷2'));
  assert.equal(first.length, 12);
  assert.equal(second.length, 12);
  assert.ok(first.every(task => task.title.includes(' · 卷1 · ')));
  assert.ok(second.every(task => task.title.includes(' · 卷2 · ')));
  const firstRetell = first.find(task => task.kind === 'retell');
  const secondRetell = second.find(task => task.kind === 'retell');
  assert.match(firstRetell.transcript, /control what you can/);
  assert.match(secondRetell.transcript, /quality sunglasses/);
  for (const task of [firstRetell, secondRetell]) {
    assert.equal(task.audio.length, 3);
    assert.notEqual(task.audio[0].file, task.audio[1].file);
    assert.ok(task.audio.every(clip => statSync(path.join(root, clip.file)).size > 0));
  }
  assert.ok(!papers.some(paper => paper.id === paperId(title)));
  assert.equal(context.speakingPaperRecordGroup(bank.speaking, paperId(title)).title, title);
  const historical = context.speakingPaperTasks(bank.speaking, paperId(title));
  assert.deepEqual(Array.from(historical, task => task.id), [...first, ...second].map(task => task.id));
});

test('combined district papers select their own listening audio and serve all 20 original questions', () => {
  const pairs = [
    ['2026 一模 · 宝山', '4be7cadb24e36781'],
    ['2026 一模 · 奉贤', '329006f9d06f2b8d'],
    ['2026 一模 · 浦东新区 · 卷1', 'b4cafa1b3865a9f7'],
    ['2026 一模 · 浦东新区 · 卷2', 'b4cafa1b3865a9f7']
  ];
  for (const [title, source] of pairs) {
    const exam = context.examListeningForPaper(bank.listening, paperId(title));
    assert.equal(exam.id, 'sh-exam:listening:' + source);
    assert.ok(statSync(path.join(root, exam.audioFile)).size > 0);
    const { blocks, openingEnd } = context.examListeningCues(exam);
    assert.equal(openingEnd, blocks[0].intro[0]);
    assert.deepEqual(Array.from(blocks, block => block.preview), [100, 30, 30, 40]);
    const clips = [];
    for (const block of blocks) {
      clips.push(block.intro);
      if (block.passage) clips.push(block.passage);
      assert.equal(block.questions.length, block.to - block.from);
      for (let index = block.from; index < block.to; index++) {
        const clip = block.questions[index - block.from];
        clips.push(clip);
        const material = context.listeningReportMaterial(exam, index);
        assert.match(material.question, /\?$/);
        assert.ok(material.transcript.length > 30);
        assert.equal(material.audio, exam.audioFile + '#t=' + clip.join(','));
        if (block.passage) assert.equal(material.passageAudio, exam.audioFile + '#t=' + block.passage.join(','));
      }
    }
    clips.forEach(([start, end], index) => {
      assert.ok(end == null ? index === clips.length - 1 : end > start);
      if (index) assert.ok(start >= clips[index - 1][1]);
    });
  }
  const latestTitle = '2027 年 1 月 · 上海听说在线模拟卷';
  assert.equal(context.examListeningForPaper(bank.listening, paperId(latestTitle)).id, 'sh-exam:listening:shanghai-2027-1');
  assert.equal(context.examListeningForPaper(bank.listening, paperId('口语试卷 PDF · 模拟 001')), null);
});

test('Fengxian serves twelve oral tasks with their correct III B passage and question audio', () => {
  const tasks = context.speakingPaperTasks(bank.speaking, paperId('2026 一模 · 奉贤'));
  assert.equal(tasks.length, 12);
  const [retell, followUp] = tasks.slice(-2);
  assert.equal(retell.part, 'III');
  assert.equal(retell.section, 'B');
  assert.match(retell.transcript, /honest and confident adults/);
  assert.equal(retell.audio.length, 2);
  assert.ok(retell.audio[0].end < retell.audio[1].start);
  assert.equal(followUp.audio.length, 1);
  for (const clip of [retell.intro, ...retell.audio, ...followUp.audio]) {
    assert.match(clip.file, /c4bcf5221ae11d3d\.mp3$/);
    assert.ok(clip.start < clip.end);
    assert.ok(statSync(path.join(root, clip.file)).size > 0);
  }
});
