/* Shanghai speaking paper groups, task metadata and original audio ranges. */
'use strict';

// Keep the speaking renderer independent from the question-bank module.  The
// imported Shanghai papers use this marker for inline figures, and speaking
// tasks must still be constructible when the bank module is a versioned build.
const SPEAKING_EXAM_IMAGE_MARKER = /\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g;

// Boundaries in the original Baoshan MP3, shared by the exam and report.
// Cuts are in silence. Section B material includes both readings.
const legacyListeningOpeningEnd = 3.65;
const legacyListeningBlocks = [
  {
    title: 'I-Section A', from: 0, to: 10, preview: 100, intro: [legacyListeningOpeningEnd, 38.8],
    questions: [[38.8, 55.5], [62, 75.55], [81.95, 95.15], [101.8, 113.95], [120.4, 132.9],
      [139.4, 152.4], [158.8, 174], [180.45, 194.6], [201.25, 218.8], [225.25, 240.7]]
  },
  {
    title: 'I-Section B', from: 10, to: 13, preview: 30, intro: [247.2, 289.65], passage: [289.65, 474.5],
    questions: [[474.5, 480.05], [486.55, 492.65], [499.2, 503.9]]
  },
  {
    title: 'I-Section B', from: 13, to: 16, preview: 30, intro: [510.3, 519.1], passage: [519.1, 707.6],
    questions: [[707.6, 713.4], [719.95, 724.8], [731.25, 736.6]]
  },
  {
    title: 'I-Section B', from: 16, to: 20, preview: 40, intro: [743.15, 752.6], passage: [752.6, 900.6],
    questions: [[900.6, 906.7], [913.2, 918.35], [924.85, 928.65], [935.15]]
  }
];

function listeningReportMaterial(exam, index) {
  const item = exam.questions[index];
  const material = { question: item.question || '', transcript: item.transcript || '',
    audio: item.audio, passageAudio: item.passageAudio };
  if (exam.audioFile !== 'img/listening/exams/4be7cadb24e36781.mp3') return material;
  const block = legacyListeningBlocks.find(group => index >= group.from && index < group.to);
  if (!block) return material;

  const fragment = ([start, end]) => exam.audioFile + '#t=' + start + (end == null ? '' : ',' + end);
  material.audio = fragment(block.questions[index - block.from]);
  if (block.passage) material.passageAudio = fragment(block.passage);

  const number = index + 1;
  const script = (exam.script || '').replace(/\r\n/g, '\n');
  if (block.passage) {
    const headings = [...script.matchAll(/^Questions (\d+) through \d+ [^\n]*\n/gm)];
    const groupIndex = headings.findIndex(heading => Number(heading[1]) === block.from + 1);
    const heading = headings[groupIndex];
    const group = heading ? script.slice(heading.index + heading[0].length, headings[groupIndex + 1]?.index) : '';
    const questionsHeading = group.search(/^Questions\s*$/m);
    material.question = group.match(new RegExp('^' + number + '\\.\\s+(.+)$', 'm'))?.[1]?.trim() || material.question;
    if (questionsHeading >= 0) material.transcript = group.slice(0, questionsHeading).replace(/\nNow listen again\.\s*$/i, '').trim();
  } else {
    const cue = new RegExp('^' + number + '\\. [\\s\\S]*?(?=^' + (number + 1) + '\\. |^Section B\\s*$)', 'm');
    material.transcript = script.match(cue)?.[0]?.trim() || material.transcript;
    material.question = material.transcript.match(/^Q:\s*(.+)$/m)?.[1]?.trim() || material.question;
  }
  return material;
}

// The Baoshan source combines A–D and F in one recording. Segment boundaries
// follow the original narration. Section E has four separate source files.
const BAOSHAN_SPEAKING = new Map([
  ['5c982b7786f7ce7f', { media: [[0, 16.1], null], timing: [[30, 15], [30, 15]] }],
  ['20036f47b8ca073d', { media: [[47.5, 57.3]], timing: [[60, 30]] }],
  ['4d0a148c5def21e5', { media: [[100, 123], [130, 139.4]], timing: [[0, 20], [0, 20]], refs: [
    'What time does the train leave? Does the train stop at any stations along the way?',
    'When does the debate club usually meet? Is there a membership fee for joining the club?'
  ] }],
  ['cbbade9736835ce3', { media: [[146.4, 164.1]], timing: [[60, 60]], refs: [
    'It was a Saturday morning. Jun was playing basketball with his friends in the park. Suddenly it started to rain. The children took shelter under a tree. Jun rescued a puppy from the rain. The children dried it, and the puppy wagged its tail.'
  ] }],
  ['12d9c8029fab0560', { intro: [171, 182.4], timing: [[0, 5], [0, 5], [0, 5], [0, 5]], refs: [
    'That’s great! Morning exercise can really help.', 'Oh no, that must have been tiring.',
    'Sure, let’s go through it together.', 'Yes, I went last week. It’s really nice.'
  ] }],
  ['acd0b2f2d3f32506', { media: [[189.2, 434.2], [441, 449.3]], timing: [[30, 30], [60, 60]], refs: [
    'Practicing memory frees the mind to focus on higher goals, helps knowledge stay longer, and builds mental strength and flexibility. Give two of these points.',
    'I began writing down new English words every day and repeating them aloud. After a few weeks I could remember and use them much more easily.'
  ] }]
]);
const BAOSHAN_SPEAKING_AUDIO = 'img/listening/exams/5676fb77fbe9c3fc.mp3';
const BAOSHAN_MEMORY_RETELL_ISE = {
  topic: 'Why does memory practice matter?',
  references: [
    'Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer. Recalling information builds mental strength and flexibility.',
    'Training our memory makes it easier to reach important goals. We remember what we learn for longer. It also prepares our brains to handle new challenges.',
    'Remembering information lets us focus on more important things. The knowledge stays with us. It helps us adapt to new problems.'
  ],
  keypoints: [
    'Memory practice lets us focus on and achieve more important goals.',
    'It helps us retain knowledge for a longer time.',
    'It trains our brains to handle new challenges.'
  ]
};
// Reference answers from the accompanying 2026 mock-exam answer sheets.
const SPEAKING_REFERENCES = {
  'ddfdc5889f1db71b': [
    ['How many guests are coming to the dinner party? What time are the guests arriving?',
      'Are we having a specific theme for the party? What dishes are we serving for dinner?'],
    ['What was the cartoon movie about? Did you like the characters in the movie?',
      'What was your favorite part of the movie? Would you recommend it to others?']
  ],
  db06926506051d4a: [
    "This year, Ming Qi Middle School's spring outing took a different turn. Students discussed traditional handicrafts in ancient towns before the trip. A student interviewed a local craftsman and took notes. The students worked together to prepare a report with photos and descriptions. Later a student presented the project at school."
  ],
  '12cce61beb057db6': ["Yeah, I'm just a little tired. Thanks for asking.", 'Got it, thanks for the update!',
    "That's exciting. Good luck with the application!", 'Sounds fun! Count me in.'],
  c839a5b1df5a1c82: ['It helps children feel safe and understand the world better. It helps them grow into honest and confident adults.',
    'My role model is my mother. She is kind, patient, and always helps others. She stays calm during difficult times and never gives up.'],
  '4d0a148c5def21e5': [
    ['What time does the train leave? Does the train stop at any stations along the way?',
      'How much is a ticket to the other city? Can I buy the ticket online in advance?'],
    ['When does the debate club usually meet? Is there a membership fee for joining the club?',
      'What do members need to prepare before meetings? Can new members take part in competitions right away?']
  ],
  '12d9c8029fab0560': [[], ["Oh no, that must have been tiring.", "Oh, that's too bad!"]],
  acd0b2f2d3f32506: [
    ['Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer.',
      'Practicing memory frees the mind to focus on higher goals. Successfully recalling something trains the brain to handle challenges.',
      'Memory practice helps knowledge stay longer. Successfully recalling something trains the brain to handle challenges.'],
    'When I first started learning vocabulary, I forgot words quickly. I wrote them down and repeated them daily. After a few weeks I could remember them and use them without hesitation.'
  ],
  f86cdc13e6909cf4: [
    ['Where did you adopt the puppy? What does it look like?', 'How old is the puppy? What breed is it?'],
    ['Who will give the lecture? Where will it be held?', 'How long will the lecture last? What is its theme?']
  ],
  b46a0b8a8eb87a55: [
    'It was Saturday evening. Mom took Lingling to the theatre to watch Beijing opera. Lingling dreamed of performing it herself. Her mother sent her to opera school. She practiced hard and several years later she performed on stage.'
  ],
  '279334ab06eacbf9': [
    ['Sure, no problem.', "Sorry, I'm occupied for the moment."], ["That's all right.", 'Never mind.'],
    ['Thank you for the warning.', 'Thanks. I should look both ways first.'],
    ['Of course you should. I believe in you.', 'Just have a try!']
  ],
  '4f2c46f92cb97102': ['Control what you can and take action on small things first. See change as an opportunity instead of a disaster.',
    "Personally, I don't like the lying-flat attitude. We should strive for a better life. If we do nothing, we may gradually lose the ability to live independently."],
  ca58969fb8acf1b6: [
    ['Where is the rock-climbing club? How much is the membership fee?', 'How long has the club been running? How does it keep members safe?'],
    ['Where will the party be held? What present have you bought for Grandpa?', 'Does Grandpa know about the party? Should I buy a birthday cake?']
  ],
  d949c035b7dae1ba: [
    'It was Sunday morning. Dongdong and his father saw young people practicing martial arts in the park. Dongdong imitated their movements. His father found him a teacher. Dongdong practiced hard and eventually won a martial arts competition.'
  ],
  '501cff1e123db504': [
    ['The pleasure is mine.', "I'm glad you had a great time."], ['Of course not.', 'Not at all.'],
    ['Thank you for warning me.', "Got it. I'll be more careful."], ["That's great!", 'Congratulations! You deserve it!']
  ],
  '719393260a649552': ['Wear good sunglasses that block ultraviolet rays. Take regular screen breaks and follow the twenty-twenty-twenty rule.',
    'I think eye exercises can help relieve tired eyes. They relax the eye muscles after long periods of reading. It is important to follow the instructions.']
};

function speakingClip(range) {
  return range ? { file: BAOSHAN_SPEAKING_AUDIO, start: range[0], end: range[1] } : null;
}

function speakingTasks(group) {
  if (Array.isArray(group.timedTasks)) return group.timedTasks;
  const isImported = Boolean(group.speakingSection);
  const [directions, ...body] = isImported ? group.prompt.split(/\n\s*\n/) : ['', group.title];
  const quick = /quick responses/i.test(directions);
  const passage = /hear a short passage/i.test(directions);
  const asking = /ask two questions/i.test(directions);
  const sentence = /read aloud the following (?:two )?sentences/i.test(directions);
  const paragraph = /read aloud the following passage/i.test(directions);
  const pieces = sentence || quick || passage || asking
    ? body.filter(text => /^(?:\d+\.|Questions?\s+\d)/i.test(text))
      .map(text => text.replace(/^(?:\d+\.\s*|Questions?\s+\d+\s*[~–-]\s*\d+:?\s*)/i, ''))
    : [body.join('\n\n')];
  const sourceId = group.id.split(':').at(-1);
  const original = BAOSHAN_SPEAKING.get(sourceId);
  const tracks = group.recordings || [];
  return (pieces.length ? pieces : [body.join('\n\n')]).map((prompt, index, list) => {
    const mapped = original?.media ? speakingClip(original.media[index]) : null;
    const passageAudio = passage && !original ? tracks.find(track => !track.provider && / · M$/.test(track.label)) : null;
    const questionAudio = passage && !original ? tracks.find(track => new RegExp(' · ' + (index + 1) + '(?:-|$)').test(track.label)) : null;
    const importedPassageAudio = passage && group.sourceType === 'speaking-pdf'
      ? tracks.find(track => new RegExp(' · ' + (index + 1) + '$').test(track.label)) : null;
    const audio = mapped ? [mapped] : quick && tracks.length === list.length ? [tracks[index]]
      : importedPassageAudio ? [importedPassageAudio]
      : [index === 0 ? passageAudio : null, index === 0 ? passageAudio : null, questionAudio].filter(Boolean);
    const [prepare, duration] = original?.timing[index] || (sentence ? [30, 15] : paragraph ? [60, 30]
      : quick ? [0, 5] : asking ? [0, 20] : passage && index === 0 ? [30, 30] : [60, 60]);
    const kind = sentence ? 'sentence' : paragraph ? 'paragraph' : quick || asking ? 'scenario'
      : passage ? (index === 0 ? 'retell' : 'topic') : /picture/i.test(directions) ? 'picture' : 'topic';
    const reference = SPEAKING_REFERENCES[sourceId]?.[index] ?? group.references?.[index];
    const references = [].concat(reference?.length ? reference : original?.refs?.[index] ||
      (sentence || paragraph ? prompt.replace(SPEAKING_EXAM_IMAGE_MARKER, '').trim() : [])).filter(Boolean);
    return {
      id: list.length > 1 ? group.id + ':' + (index + 1) : group.id,
      groupId: group.id,
      source: group.paperTitle || group.category,
      label: list.length > 1 ? '第 ' + (index + 1) + ' 小题' : '整题',
      title: group.title + (list.length > 1 ? ' · 第 ' + (index + 1) + ' 小题' : ''),
      scenario: prompt, directions, kind, prepare, duration, audio,
      intro: index === 0 ? speakingClip(original?.intro) : null,
      references,
      iseReference: sourceId === 'acd0b2f2d3f32506' && kind === 'retell' ? BAOSHAN_MEMORY_RETELL_ISE : undefined,
      hidePrompt: quick,
      needsAudio: quick || (passage && index === 0)
    };
  });
}

function speakingPaperGroups(groups) {
  const map = new Map();
  for (const group of groups || []) {
    // Imported PDF sections carry the complete paper name in paperTitle while
    // title includes the individual Section. Group by the paper identity so a
    // full practice run never presents Section A as a standalone paper.
    const title = String(group.paperTitle || group.title || group.category || '口语试卷')
      .replace(/\s+·\s+(?:II|III)\s+Section\s+[A-F]\s*$/i, '');
    const key = title || group.id;
    if (!map.has(key)) map.set(key, { id: 'speaking-paper:' + encodeURIComponent(key), title, groups: [] });
    map.get(key).groups.push(group);
  }
  return [...map.values()].filter(item => item.groups.some(group => group.speakingSection));
}

function speakingPaperTasks(groups, paperId = '') {
  const paperGroups = speakingPaperGroups(groups);
  const selected = paperGroups.find(item => item.id === paperId) ||
    paperGroups.find(item => /宝山/.test(item.title) && item.groups.some(group => group.speakingSection === 'F')) ||
    paperGroups[0];
  if (!selected) return [];
  const tasks = selected.groups
    .sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-CN'))
    .flatMap(group => speakingTasks(group));
  return tasks.every(task => !task.needsAudio || task.audio.length) ? tasks : [];
}

function speakingPaperSelectMarkup(groups, selectedId, action = 'speaking-paper-selection') {
  const papers = speakingPaperGroups(groups);
  return '<label>整套试卷 <select data-action="' + action + '" aria-label="整套试卷"' +
    (papers.length ? '' : ' disabled') + '>' + papers.map(paper =>
      '<option value="' + esc(paper.id) + '"' + (paper.id === selectedId ? ' selected' : '') + '>' +
      esc(paper.title + ' · ' + paper.groups.length + ' 个部分') + '</option>').join('') +
    '</select></label>';
}
