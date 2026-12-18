'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const revisionScript = readFileSync(path.join(__dirname, '../js/app/43-beta-revisions.js'), 'utf8');

function revisionContext(settings, snapshot = {}, speakingView = null) {
  const deleted = [];
  const context = vm.createContext({
    currentUser: () => 'student',
    getSetting: (key, fallback) => settings[key] ?? fallback,
    getSettingsBackup: () => snapshot,
    setSetting: (key, value) => { settings[key] = value; },
    speakingView,
    registerAction() {},
    document: { addEventListener() {} }
  });
  vm.runInContext(revisionScript, context);
  context.betaRevisionBlob = async (mode, key, value) => {
    assert.equal(mode, 'readwrite');
    assert.equal(value, null);
    deleted.push(JSON.parse(key));
  };
  return { context, deleted };
}

test('new speaking attempts preserve recordings referenced by reports or the active exam', () => {
  const pinned = ['mock-answer', 'paper-answer', 'combined-answer', 'active-answer', 'resumed-answer'];
  const recent = Array.from({ length: 72 }, (_, index) => ({ id: 'recent-' + index, audio: true }));
  const fallback = { speakingCombinedSession: { owner: 'student', recordings: ['combined-answer'] } };
  const settings = {
    fullSpeakingExamRuns: [{ recordings: ['mock-answer'] }, { owner: 'previous-student', recordings: ['other-answer'] }],
    speakingExamRuns: [{ recordings: ['paper-answer'] }],
    betaSpeakingVersions: recent.concat([...pinned, 'other-answer'].map(id => ({ id, audio: true })))
  };
  const view = { owner: 'student', answers: [{ row: { id: 'active-answer' } }], recordingIds: ['resumed-answer'] };
  const { context, deleted } = revisionContext(settings, fallback, view);

  context.saveBetaSpeakingVersion({ id: 'new-answer', audio: true });
  assert.deepEqual(Array.from(settings.betaSpeakingVersions, row => row.id),
    ['new-answer', ...recent.slice(0, 71).map(row => row.id), ...pinned]);
  assert.deepEqual(deleted, [['student', 'audio', 'recent-71'], ['student', 'audio', 'other-answer']]);
});

test('restoring server settings retains rows explicitly linked by the merged mock run list', () => {
  const settings = { fullSpeakingExamRuns: [{ recordings: ['previously-retained-answer'] }] };
  const { context } = revisionContext(settings);
  const rows = Array.from({ length: 72 }, (_, index) => ({ id: 'recent-' + index }));
  rows.push({ id: 'previously-retained-answer' }, { id: 'merged-answer' });
  const retained = context.retainBetaSpeakingVersions(rows, { fullSpeakingExamRuns: [{ recordings: ['merged-answer'] }] });
  assert.deepEqual(Array.from(retained, row => row.id), [...rows.slice(0, 72).map(row => row.id), 'merged-answer']);
});
