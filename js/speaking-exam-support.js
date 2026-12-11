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

function recordedListeningQuestionLocked(mode, index, activeQuestion) {
  return mode === 'preview' || mode === 'mark' && (activeQuestion == null || index > activeQuestion);
}

function recordedListeningNavigationDisabled(mode, index, block) {
  if (!mode) return index < block.from || index >= block.to;
  if (mode === 'preview') return true;
  const sectionFrom = block.from < 10 ? 0 : 10;
  return mode === 'mark' && (index < sectionFrom || index >= sectionFrom + 10);
}
