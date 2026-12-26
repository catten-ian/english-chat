'use strict';

// Resolve only the public, content-addressed figures in this build of the
// Shanghai bank. Never follow a URL or accept an attachment from a tutor call.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const base = path.resolve(__dirname, '../..');
const limit = 6 * 1024 * 1024;
const markers = value => [...String(value || '').matchAll(/\[\[exam-image:([0-9a-f]{16}\.(?:png|jpeg))\]\]/g)].map(m => m[1]);
let indexPromise;

async function catalogue() {
  const text = await fs.readFile(path.join(base, 'js/shanghai-practice-bank.js'), 'utf8');
  const bank = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const index = new Map();
  for (const rows of Object.values(bank)) for (const row of rows) {
    const names = markers(JSON.stringify([row.passage, row.prompt, row.taskPrompt, row.options, row.questions]));
    if (names.length) index.set(row.id, new Set(names));
  }
  return index;
}

async function attachLearningFigures(payload, input) {
  if (!payload || !['tutor', 'feedback'].includes(input.action) ||
      !/^(?:gpt-(?:4o|4\.1|[5-9])|o[34](?:-|$)|gemini-|claude-|qwen.*(?:vl|omni))/i.test(payload.model)) return 0;
  const user = payload.messages.find(m => m.role === 'user');
  if (!user || typeof user.content !== 'string') return 0;
  const requested = new Map();
  const add = (id, fields) => {
    if (typeof id !== 'string') return;
    for (const file of markers(JSON.stringify(fields))) {
      if (requested.size >= 12) break;
      if (!requested.has(file)) requested.set(file, id);
    }
  };
  const task = input.action === 'feedback' ? input.context.activity : input.context.activeActivity;
  if (task?.passageId) add(task.passageId, [task.material, task.prompt, task.fields, task.options]);
  for (const round of (input.toolRounds || []).slice().reverse()) {
    for (const step of round) if (step.name === 'read_bank_passage' && step.output?.id) {
      const r = step.output;
      add(r.id, [r.material, r.questions, r.sharedOptions]);
    }
  }
  if (!requested.size) return 0;
  let catalogueIndex;
  try { catalogueIndex = await (indexPromise ||= catalogue()); }
  catch { indexPromise = null; return 0; }
  const parts = [{ type: 'text', text: user.content }];
  let count = 0, remaining = limit;
  for (const [file, id] of requested) {
    if (!catalogueIndex.get(id)?.has(file) || count >= 8) continue;
    try {
      const target = path.join(base, 'img/exam-assets', file);
      const info = await fs.lstat(target);
      if (!info.isFile() || info.size > remaining) continue;
      const bytes = await fs.readFile(target);
      if (bytes.length > remaining || createHash('sha256').update(bytes).digest('hex').slice(0, 16) !== file.slice(0, 16)) continue;
      const type = path.extname(file).slice(1);
      parts.push({ type: 'text', text: '本轮题库原图 [[exam-image:' + file + ']]' },
        { type: 'image_url', image_url: { url: 'data:image/' + type + ';base64,' + bytes.toString('base64') } });
      remaining -= bytes.length;
      count++;
    } catch { /* Missing assets leave the text and tool protocol intact. */ }
  }
  if (count) user.content = parts;
  return count;
}

module.exports = { attachLearningFigures };
