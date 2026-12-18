'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('speaking requests work with only basic AbortController and retain timeout and cancellation', async () => {
  const context = vm.createContext({ AbortController, DOMException, setTimeout, clearTimeout, registerAction() {} });
  const source = read('js/app/46-speaking.js');
  vm.runInContext(source.slice(source.indexOf('function speakingThrowIfAborted('),
    source.indexOf('function speakingViewActive(')), context);
  const timed = context.speakingWithTimeout;
  assert.equal(await timed(null, 100, async signal => !signal.aborted), true);
  const wait = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  await assert.rejects(timed(null, 5, wait), { name: 'TimeoutError' });
  const parent = new AbortController();
  const pending = timed(parent.signal, 1000, wait);
  parent.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(timed(parent.signal, 1000, () => assert.fail('cancelled work started')), { name: 'AbortError' });
});

test('all nine C–F tasks expose the official examples without changing the intro-video timer', () => {
  const context = vm.createContext({ window: { SHANGHAI_PRACTICE_BANK: { speaking: [], listening: [] } } });
  vm.runInContext(read('js/shanghai-2027-exam.js'), context);
  const sections = context.window.SHANGHAI_PRACTICE_BANK.speaking
    .filter(group => ['C', 'D', 'E', 'F'].includes(group.speakingSection));
  assert.equal(sections.length, 4);
  assert.deepEqual(Array.from(sections.flatMap(group => group.timedTasks), task => task.referenceAnswers.length),
    [5, 5, 4, 5, 7, 5, 6, 2, 5]);
  for (const task of sections.flatMap(group => group.timedTasks)) {
    assert.ok(task.referenceAnswers.every(reference => task.references.includes(reference)), task.id);
  }
  assert.ok(sections.every(group => group.timedTasks[0].introVideoHasDuration));
});

test('the mock uses trial resources and waits for the save after the stop cue, with a native review player', () => {
  const source = read('js/speaking-full-exam.js');
  assert.match(source, /updateTrial\(\);\s*beginTrialPreload\(\);\s*void playTrialGuidance\(\)/);
  assert.match(source, /view\.media = preload\.media/);
  const recording = source.slice(source.indexOf('const saved = storeSpeakingAnswer(view, task, recording)'));
  assert.match(recording, /const saved = storeSpeakingAnswer[\s\S]*?await playExamPrompt\(recorded \? latest\.cue\('beikong\/stop'\)[\s\S]*?finally \{[\s\S]*?await saved;/);
  assert.match(source, /<audio id="speakingPreview" controls hidden>/);
  assert.match(read('js/app/46-speaking.js'), /data-speaking-download hidden download>下载录音/);
});
