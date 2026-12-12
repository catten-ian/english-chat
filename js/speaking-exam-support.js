'use strict';

// Shared practice scripts register actions for the main app. The exam page
// attaches its own controls directly and imports only the practice functions.
function registerAction() {}

// The standalone exam page loads the revision store without the main app's
// beta navigation module. Keep that page's optional revision hook explicit.
function betaPracticeEnabled() { return false; }

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const EXAM_IMAGE_MARKER = /\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g;

function renderImportedExamText(text) {
  return esc(text).replace(EXAM_IMAGE_MARKER, (_, name) =>
    '<img class="exam-figure" src="img/exam-assets/' + name + '" alt="试卷配图">');
}

function listeningQuestionPage(block, index) {
  return Math.floor((index - block.from) / 5);
}

function recordedListeningPages(blocks) {
  return blocks.flatMap(block => Array.from({ length: Math.ceil((block.to - block.from) / 5) }, (_, page) => ({
    block, page, from: block.from + page * 5, to: Math.min(block.to, block.from + (page + 1) * 5)
  })));
}

function recordedListeningNavigationDisabled(mode, index, block) {
  if (!mode) return index < block.from || index >= block.to;
  return mode === 'preview';
}

function fullExamCheckpoint(run, paper, listeningCount) {
  const point = run?.checkpoint;
  if (run?.complete || point?.version !== 1 ||
      !Number.isInteger(point.nextListening) || point.nextListening < 0 || point.nextListening > listeningCount ||
      !Number.isInteger(point.nextOral) || point.nextOral < 0 || point.nextOral > paper.length ||
      (paper[point.nextOral]?.id || null) !== point.nextOralTaskId) return null;
  return point;
}

function fullExamSavedChoices(view) {
  const boundary = view.listeningComplete ? view.choices.length : view.nextListening;
  return view.choices.map((choice, index) => index < boundary ? choice : null);
}

function mergeFullExamRuns(local, remote) {
  const byId = new Map();
  for (const run of [...remote, ...local]) {
    const previous = byId.get(run.id);
    if (!previous || (run.updatedAt || run.lastExitAt || run.timestamp) >=
        (previous.updatedAt || previous.lastExitAt || previous.timestamp)) byId.set(run.id, run);
  }
  return [...byId.values()].sort((a, b) =>
    (b.updatedAt || b.timestamp) - (a.updatedAt || a.timestamp));
}
