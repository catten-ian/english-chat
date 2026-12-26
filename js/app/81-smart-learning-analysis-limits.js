/* ============================================================
   App module: Shared resource budgets for learning analysis.
   Used unchanged in the page, the local worker and the admin service.
   ============================================================ */
'use strict';

const LEARNING_ANALYSIS_BUDGETS = Object.freeze({
  light: Object.freeze({ milliseconds: 850, memoryMiB: 16, calls: 4, rows: 400,
    code: 6000, input: 56000, output: 6000, nodes: 6500, depth: 12 }),
  standard: Object.freeze({ milliseconds: 6000, memoryMiB: 64, calls: 12, rows: 8192,
    code: 16000, input: 3 * 1024 * 1024, output: 24000, nodes: 300000, depth: 20 }),
  extended: Object.freeze({ milliseconds: 20000, memoryMiB: 128, calls: 20, rows: 16384,
    code: 20000, input: 6 * 1024 * 1024, output: 40000, nodes: 600000, depth: 24 })
});

function learningAnalysisLimits(budget = 'standard') {
  return typeof budget === 'string' && Object.hasOwn(LEARNING_ANALYSIS_BUDGETS, budget)
    ? LEARNING_ANALYSIS_BUDGETS[budget] : null;
}

// Measure JSON data in the same way on both hosts. Omitting an undefined
// property mirrors JSON.stringify. Visit depth first so deep inputs are
// rejected before serialisation, including when estimating a page of rows.
function learningAnalysisInputSize(data, limits, depth = 0) {
  let nodes = 0;
  function visit(value, level) {
    if (++nodes > limits.nodes || level > limits.depth) return false;
    if (typeof value === 'number') return Number.isFinite(value);
    if (value == null || typeof value === 'boolean' || typeof value === 'string') return true;
    if (typeof value !== 'object') return false;
    if (Array.isArray(value)) {
      if (value.length > limits.nodes - nodes) return false;
      for (const item of value) if (!visit(item, level + 1)) return false;
    } else for (const key of Object.keys(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) return false;
      if (value[key] !== undefined && !visit(value[key], level + 1)) return false;
    }
    return true;
  }
  if (!visit(data, depth)) return null;
  const chars = JSON.stringify(data ?? null).length;
  return chars <= limits.input ? { chars, nodes } : null;
}

// Account for both ASCII and Chinese text without keeping a second encoded
// copy of an input in memory. The HTTP route also checks the actual byte count.
function learningAnalysisBodyLimit(budget) {
  const limits = learningAnalysisLimits(budget);
  return (limits.input + limits.code) * 3 + 16384;
}

// A sequence of successful calculations should not exhaust the ordinary
// search/read budget. Each analysis batch earns one follow-up, capped by the
// existing 32-call and transcript limits. Errors never extend the loop.
function learningToolRoundLimit(rounds) {
  let more = 0;
  for (const batch of rounds) {
    if (Array.isArray(batch) && batch.some(entry =>
      ['run_javascript', 'run_python', 'summarize_learning'].includes(entry?.name) &&
      entry.output && !entry.output.error && Object.hasOwn(entry.output, 'result'))) more++;
  }
  return 10 + Math.min(more, 16);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { learningAnalysisLimits, learningAnalysisBodyLimit, learningAnalysisInputSize, learningToolRoundLimit };
}
