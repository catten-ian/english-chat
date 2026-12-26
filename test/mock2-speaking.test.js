'use strict';

const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { chivoxCore, chivoxMockRequest } = require('../server/services/chivox-mock');
const { iseText } = require('../server/services/speaking-assessment');

const root = path.resolve(__dirname, '..');
const settings = new Map();
const ctx = vm.createContext({
  window: { addEventListener() {} }, registerAction() {}, renderTrBankPanel() {}, esc: String,
  getSetting: (key, fallback) => settings.get(key) ?? fallback,
  setSetting: (key, value) => settings.set(key, value), switchGameTab() {},
  SHANGHAI_LISTENING_BANK: [], AbortSignal, setTimeout, clearTimeout
});
for (const file of ['shanghai-practice-bank', 'app/39-question-banks', 'app/45-listening-player',
  'speaking-paper-bank', 'app/46-speaking', 'app/49-speaking-combined']) {
  vm.runInContext(readFileSync(path.join(root, 'js', file + '.js'), 'utf8'), ctx);
}
const bank = ctx.window.SHANGHAI_PRACTICE_BANK;
const groups = bank.speaking.filter(row => row.sourceType === 'mock2' && [2025, 2026].includes(row.year));
const tasks = (district, section) => groups
  .filter(row => row.paperTitle.endsWith(' · ' + district) && (!section || row.speakingSection === section))
  .flatMap(row => ctx.speakingTasks(row));
const xuhui = 'speaking-paper:' + encodeURIComponent('2026 二模 · 徐汇');

test('second-mock papers retain original questions and illustrations without leaking answer keys', () => {
  assert.equal(groups.length, 21);
  const all = groups.flatMap(row => ctx.speakingTasks(row));
  assert.equal(new Set(all.map(t => t.id)).size, 41);
  assert.equal(new Set(all.map(t => t.scenario)).size, 41);
  assert.equal(all.filter(t => t.references.length > 0).length, 35);
  for (const task of all) {
    assert.doesNotMatch(task.scenario, /参考答案|Questions \d~\d|→|【听力文字】/);
    assert.ok(task.scenario.trim() && task.directions.startsWith('Directions:'));
    if (task.section !== 'A' && task.section !== 'B') {
      assert.ok(task.references.every(answer => !task.scenario.includes(answer)));
    }
    if (task.section === 'D') {
      const markup = ctx.speakingPromptMarkup(task, false);
      const images = Array.from(markup.matchAll(/src="(img\/exam-assets\/[^"]+)"/g));
      assert.equal(images.length, 1);
      assert.ok(statSync(path.join(root, images[0][1])).size > 1024);
    }
  }
  assert.equal(all.filter(t => t.section === 'D').length, 3);
  assert.equal(tasks('松江').length, 5);
  assert.ok(tasks('松江', 'C').every(t => !t.references.length));
  for (const district of ['奉贤', '闵行', '徐汇']) {
    assert.equal(tasks(district).length, 12);
    const [f1, f2] = tasks(district, 'F');
    assert.equal(chivoxCore(f1), 'en.scne.exam');
    assert.equal(chivoxMockRequest(f1).coreType, 'en.scne.exam');
    assert.equal(chivoxCore(f2), 'en.prtl.exam');
    for (const task of [tasks(district, 'D')[0], f2]) {
      assert.ok(!task.keywords && !task.keypoints && !task.iseReference);
      if (district !== '徐汇') assert.equal(task.references.length, 0);
      else {
        assert.equal(task.referenceAnswers.length, 2);
        assert.doesNotMatch(iseText({ ...task, prompt: task.scenario }, { includeKeypoints: true }), /\[key/);
      }
    }
  }
});

test('section-only papers stay selectable for individual practice and never enter a full exam', () => {
  const papers = ctx.speakingPaperGroups(groups);
  assert.equal(papers.length, 4);
  const source = ctx.speakingPracticeSources(groups, 'A').find(s => s.label === '2025 二模');
  assert.equal(source.papers.length, 3);
  const picker = ctx.speakingPaperSelectMarkup(groups, xuhui);
  assert.match(picker, /2026 二模 · 徐汇/);
  assert.doesNotMatch(picker, /2025 二模/);
  assert.equal(ctx.combinedListeningEntries().filter(item => item.practiceOnly).length, 0);
  assert.ok(ctx.combinedListeningEntries().some(item => item.paperTitle === '2026 二模 · 徐汇'));
  for (const paper of papers.filter(p => p.id !== xuhui)) {
    assert.equal(ctx.speakingPaperTasks(bank.speaking, paper.id).length, 0);
    assert.equal(ctx.examListeningForPaper(bank.listening, paper.id), null);
  }
});

test('opening any of the new 21 question groups overrides a stale full-paper or section selection', () => {
  const all = ctx.questionBankEntries('speaking');
  for (const row of groups) {
    settings.set('speakingPracticeMode', 'combined');
    ctx.selectQuestionGameBankItem('speaking', row);
    const selected = ctx.speakingPracticeSelection(all, []);
    assert.equal(settings.get('speakingPracticeMode'), 'practice');
    assert.equal(selected.section, row.speakingSection);
    assert.equal(selected.paper.title, row.paperTitle);
    assert.equal(selected.task.groupId, row.id);
  }
  settings.clear();
});

test('Xuhui full paper has 20 listening questions, 12 oral tasks and only original audio', () => {
  const listening = ctx.examListeningForPaper(bank.listening, xuhui);
  assert.equal(listening?.paperTitle, '2026 二模 · 徐汇');
  assert.equal(listening.questions.length, 20);
  const cues = ctx.examListeningCues(listening);
  assert.deepEqual(Array.from(cues.blocks, b => b.questions.length), [10, 3, 3, 4]);
  assert.equal(cues.openingEnd, cues.blocks[0].intro[0]);
  for (let i = 0; i < listening.questions.length; i++) {
    const material = ctx.listeningReportMaterial(listening, i);
    assert.match(material.question, /\?$/);
    assert.ok(material.transcript.length > 80);
    assert.ok(material.audio.startsWith(listening.audioFile + '#t='));
    if (i >= 10) assert.ok(material.passageAudio.startsWith(listening.audioFile + '#t='));
  }
  const paper = ctx.speakingPaperTasks(bank.speaking, xuhui);
  assert.equal(Array.from(paper, t => t.section).join(''), 'AABCCDEEEEFF');
  assert.ok(paper.every(task => task.references.length));
  assert.equal(paper.filter(task => task.intro).length, 6);
  assert.equal(paper.filter(task => task.introVideo).length, 6);
  assert.ok(paper.filter(task => task.section === 'E').every(task => task.hidePrompt && task.audio.length === 1));
  const videos = paper.flatMap(task => [task.introVideo, task.promptVideo]).filter(Boolean);
  assert.equal(new Set(videos).size, 10);
  const pictures = paper.find(task => task.section === 'D').examFigures;
  assert.equal(new Set(pictures).size, 5);
  for (const file of [...videos, ...pictures]) assert.ok(statSync(path.join(root, file)).size > 1024);
  assert.deepEqual({ ...paper[0].examOpening }, { file: paper[0].intro.file, end: 3.8 });
  const [f1, f2] = paper.slice(-2);
  assert.equal(f1.audio.length, 2);
  assert.equal(f1.audio[0].file, f2.reportPassage);
  assert.match(f1.transcript, /^In today's digital age/);
  const clips = paper.flatMap(t => [t.intro, ...t.audio].filter(Boolean));
  assert.equal(new Set(clips.map(c => c.file)).size, 16);
  for (const clip of clips) {
    assert.ok(!clip.ttsText && clip.file && statSync(path.join(root, clip.file)).size > 1024);
  }
});

test('the Xuhui exam uses the source video sequence, including story frames and the shared F passage', async () => {
  const paper = ctx.speakingPaperTasks(bank.speaking, xuhui);
  const original = readFileSync(path.join(root, 'js/speaking-full-exam.js'), 'utf8');
  const source = original.slice(original.indexOf('  async function runOral('), original.indexOf('  function renderStoryFrame('));
  const events = [];
  const record = event => (...args) => events.push([event, ...args]);
  const ignore = () => {};
  const run = vm.createContext({
    paper, latest: { paperId: '2027' }, esc: String,
    content: { insertAdjacentHTML: ignore, querySelectorAll: () => [] },
    setScreen: ignore, title: ignore, setPhase: ignore, partTitle: ignore,
    speakingThrowIfAborted: ignore, renderStoryFrame: record('figure'),
    playOralDirections: (_, file) => events.push(['video', file]),
    playSpeakingClips: (_, clips) => events.push(['opening', ...clips]),
    playRecordedAudio: (_, files) => events.push(['audio', ...files]),
    async countdown(_, label, seconds) { events.push([label, seconds]); },
    playExamPrompt: ignore, speakingCapture: () => ({ result: Promise.resolve({ size: 1 }) }),
    storeSpeakingAnswer: async () => ({ row: { audio: 'answer' } }),
    queueSpeakingExamGrade: ignore, saveRun: ignore, AbortController,
    SPEAKING_START_SOUND: 'start', SPEAKING_STOP_SOUND: 'stop'
  });
  vm.runInContext(source, run);
  const stream = { getAudioTracks: () => [{ readyState: 'live' }] };
  const view = { paperId: xuhui, paper, nextOral: 0, controller: new AbortController(), stream, sourceStream: stream, answers: [] };
  await run.runOral(view);
  assert.deepEqual(events[0], ['opening', paper[0].examOpening]);
  assert.equal(view.answers.length, 12);
  assert.deepEqual(events.filter(([kind]) => kind === 'video').map(([, file]) => file),
    Array.from(paper.flatMap(task => [task.introVideo, task.promptVideo]).filter(Boolean)));
  const story = paper.find(task => task.section === 'D');
  assert.deepEqual(events.filter(([kind]) => kind === 'figure').map(([, file]) => file), [...story.examFigures, story.examFigures[0]]);
  assert.equal(events.filter(([kind, seconds]) => kind === '请等待' && seconds === 10).length, 5);
  const [f1, f2] = paper.slice(-2);
  const fAudio = [f1.audio[0].file, f1.audio[1].file, f2.audio[0].file];
  assert.deepEqual(events.filter(([kind]) => kind === 'audio').slice(-3).map(([, file]) => file), fAudio);
  events.length = 0;
  await run.runOral({ ...view, nextOral: 11, answers: [] });
  assert.deepEqual(events.filter(([kind]) => kind === 'audio').map(([, file]) => file), [fAudio[0], fAudio[2]]);
});

test('missing source audio is marked, synthesized on demand, reused on repeat and cancelled on exit', async () => {
  const requests = [], played = [], released = [];
  Object.assign(ctx, {
    BACKEND_URL: '', ELEVEN_VOICE_ID: 'example', ELEVEN_MODEL: 'tts', authHeaders: () => ({}),
    async fetch(url, options) {
      assert.equal(url, '/api/proxy/tts/example');
      const { text } = JSON.parse(options.body);
      requests.push(text);
      return { ok: true, blob: async () => new Blob([text], { type: 'audio/mpeg' }) };
    },
    URL: { createObjectURL: () => 'blob:' + requests.length, revokeObjectURL: url => released.push(url) },
    Audio: class extends EventTarget {
      async play() { played.push(this.src); this.dispatchEvent(new Event('ended')); }
      pause() {}
      load() {}
      removeAttribute() {}
    }
  });
  const view = { root: { querySelector: () => null }, controller: new AbortController(), mode: 'practice' };
  const unstaged = task => ({ ...task, audio: Array.from(task.audio, ({ file, ...clip }) => clip) });
  const f1 = unstaged(tasks('闵行', 'F')[0]);
  assert.match(ctx.speakingPromptMarkup(f1, false), /按需使用 ElevenLabs 合成朗读/);
  assert.equal(requests.length, 0);
  await ctx.playSpeakingClips(view, f1.audio);
  assert.deepEqual(requests, [f1.transcript, f1.scenario]);
  assert.deepEqual(played, ['blob:1', 'blob:1', 'blob:2']);
  assert.deepEqual(released, played);
  const quick = unstaged(tasks('奉贤', 'E')[0]);
  await assert.rejects(ctx.playSpeakingClips({ ...view, mode: 'exam' }, quick.audio), /分项练习/);
  view.controller.abort();
  await assert.rejects(ctx.playSpeakingClips(view, quick.audio), { name: 'AbortError' });
  assert.equal(requests.length, 2);
});

test('the fourteen reviewed Fengxian and Minhang audio files use the printed prompts and play locally', async () => {
  const scoredVoices = new Set(), recordings = new Set();
  const played = [];
  Object.assign(ctx, {
    async fetch() { throw new Error('A fixed recording must not request synthesis'); },
    Audio: class extends EventTarget {
      async play() { played.push(this.src); this.dispatchEvent(new Event('ended')); }
      pause() {}
      load() {}
      removeAttribute() {}
    }
  });
  const view = { root: { querySelector: () => null }, controller: new AbortController(), mode: 'practice' };
  for (const district of ['奉贤', '闵行']) {
    const [f1, f2] = tasks(district, 'F');
    assert.deepEqual(Array.from(f1.audio, clip => clip.ttsText), [f1.transcript, f1.transcript, f1.scenario]);
    assert.equal(f1.audio[0].file, f1.audio[1].file);
    assert.equal(f1.audio[0].file, f2.reportPassage);
    for (const task of [...tasks(district, 'E'), f1, f2]) {
      assert.match(ctx.speakingPromptMarkup(task, false), /按原卷文字合成/);
      for (const clip of task.audio) {
        assert.ok([task.scenario, task.transcript].includes(clip.ttsText));
        assert.equal(clip.provider, 'elevenlabs');
        assert.ok(statSync(path.join(root, clip.file)).size > 1024);
        scoredVoices.add(clip.voice);
        recordings.add(clip.file);
      }
    }
    played.length = 0;
    await ctx.playSpeakingClips(view, f1.audio);
    assert.deepEqual(played, Array.from(f1.audio, clip => clip.file));
    await assert.rejects(ctx.playSpeakingClips({ ...view, mode: 'exam' }, f1.audio), /分项练习/);
  }
  assert.equal(scoredVoices.size, 4);
  assert.equal(recordings.size, 14);
});
