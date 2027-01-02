const MAX_CHUNK = 640;
const sentenceSizes = new Set([1, 2, 3, 5, 10]);
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function practiceSections(paragraphs) {
  return paragraphs.flatMap((paragraph, index) => {
    const text = paragraph.replace(/\s+/gu, ' ').trim();
    const sections = [];
    let continued = '';
    let separator = '';
    for (const { segment, index: offset } of sentenceSegmenter.segment(text)) {
      const sentence = continued + segment;
      if (offset + segment.length < text.length && /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Rev|Sgt|Lt|Gen)\.\s+$/iu.test(sentence)) {
        continued = sentence;
        continue;
      }
      continued = '';
      let remaining = sentence.trim();
      while (remaining.length > MAX_CHUNK) {
        const prefix = remaining.slice(0, MAX_CHUNK);
        const space = prefix.lastIndexOf(' ');
        const cut = space > MAX_CHUNK / 2 ? space : prefix.replace(/[\uD800-\uDBFF]$/, '').length;
        sections.push({ text: remaining.slice(0, cut), paragraph: index, separator });
        const tail = remaining.slice(cut);
        separator = /^\s/u.test(tail) ? ' ' : '';
        remaining = tail.trimStart();
      }
      if (remaining) sections.push({ text: remaining, paragraph: index, separator });
      separator = /\s$/u.test(sentence) ? ' ' : '';
    }
    return sections;
  });
}

export function practiceRounds(sections, size) {
  const limit = sentenceSizes.has(size) ? size : 1;
  const rounds = [];
  let round;
  for (const [index, section] of sections.entries()) {
    const separator = section.paragraph === sections[index - 1]?.paragraph ? section.separator : '\n\n';
    const sameRound = round && round.text.length + section.text.length + separator.length <= MAX_CHUNK &&
      (size === 'paragraph' ? section.paragraph === round.paragraph : round.end - round.start < limit);
    if (!sameRound) {
      round = { start: index, end: index + 1, paragraph: section.paragraph, text: section.text };
      rounds.push(round);
    } else {
      round.text += separator + section.text;
      round.end = index + 1;
    }
  }
  return rounds;
}

function normalize(text) {
  return text.normalize('NFC').replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"').replace(/\s/gu, ' ');
}

export function compareTyping(reference, answer) {
  const characters = text => Array.from(graphemeSegmenter.segment(text), item => item.segment);
  const expected = characters(reference.replace(/\s+/gu, ' '));
  const typed = characters(answer);
  const runs = [];
  let correct = 0;
  for (const [index, char] of expected.entries()) {
    const kind = index >= typed.length ? 'pending' : normalize(typed[index]) === normalize(char) ? 'correct' : 'wrong';
    if (kind === 'correct') correct++;
    if (runs.at(-1)?.kind === kind) runs.at(-1).text += char;
    else runs.push({ kind, text: char });
  }
  const extra = Math.max(0, typed.length - expected.length);
  return { runs, correct, total: expected.length, extra, complete: !extra && correct === expected.length };
}

function recallTokens(text) {
  return normalize(text).match(/\p{Script=Han}|[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*|[^\s]/gu) || [];
}

export function compareRecall(reference, answer) {
  const expected = recallTokens(reference);
  const typed = recallTokens(answer);
  const distances = Array.from({ length: expected.length + 1 }, () => new Uint16Array(typed.length + 1));
  for (let i = 0; i <= expected.length; i++) distances[i][0] = i;
  for (let j = 0; j <= typed.length; j++) distances[0][j] = j;
  for (let i = 1; i <= expected.length; i++) {
    for (let j = 1; j <= typed.length; j++) {
      distances[i][j] = Math.min(distances[i - 1][j] + 1, distances[i][j - 1] + 1,
        distances[i - 1][j - 1] + Number(expected[i - 1] !== typed[j - 1]));
    }
  }

  const changes = [];
  let i = expected.length;
  let j = typed.length;
  const errors = distances[i][j];
  while (i || j) {
    const match = expected[i - 1] === typed[j - 1];
    if (i && j && distances[i][j] === distances[i - 1][j - 1] + Number(!match)) {
      if (!match) changes.push({ kind: 'wrong', expected: expected[i - 1], typed: typed[j - 1] });
      i--;
      j--;
    } else if (i && distances[i][j] === distances[i - 1][j] + 1) {
      changes.push({ kind: 'missing', expected: expected[--i], typed: '' });
    } else {
      changes.push({ kind: 'extra', expected: '', typed: typed[--j] });
    }
  }
  return { errors, changes: changes.reverse() };
}
