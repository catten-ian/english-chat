/* Shanghai speaking paper groups, task metadata and original audio ranges. */
'use strict';

function speakingAppVersion(url = location) {
  const mount = /^\/english-(dev|beta|old)\//.exec(url.pathname);
  const version = new URLSearchParams(url.search).get('version');
  return mount?.[1] || (['dev', 'beta', 'old'].includes(version) ? version : 'stable');
}

// Keep the speaking renderer independent from the question-bank module.  The
// imported Shanghai papers use this marker for inline figures, and speaking
// tasks must still be constructible when the bank module is a versioned build.
const SPEAKING_EXAM_IMAGE_MARKER = /\[\[exam-image:([a-f0-9]{16}\.(?:png|jpe?g|webp|gif))\]\]/g;

function speakingReferenceAnswers(task) {
  const answers = task?.referenceAnswers || task?.references;
  return Array.isArray(answers) ? answers.filter(answer => typeof answer === 'string' && answer.trim()) : [];
}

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

// The district sources are continuous recordings. Boundaries use the imported
// MP3 clock, with short guards inside the measured answer gaps.
const legacyListeningById = {
  'sh-exam:listening:4be7cadb24e36781': { openingEnd: legacyListeningOpeningEnd, blocks: legacyListeningBlocks },
  'sh-exam:listening:329006f9d06f2b8d': {
    openingEnd: 3.55,
    blocks: [
      { title: 'I-Section A', from: 0, to: 10, preview: 100, intro: [3.55, 41.6],
        questions: [[41.6, 55.35], [61.85, 78.7], [85.2, 98.7], [104.85, 118.95], [125.75, 144.55],
          [151.15, 167.65], [174.05, 187.1], [193.65, 206.55], [213.1, 226.45], [233.05, 245.85]] },
      { title: 'I-Section B', from: 10, to: 13, preview: 30, intro: [252.7, 297.15], passage: [297.15, 470],
        questions: [[470, 474.7], [481.15, 488.55], [494.55, 500.55]] },
      { title: 'I-Section B', from: 13, to: 16, preview: 30, intro: [507.05, 517.55], passage: [517.55, 709.4],
        questions: [[709.4, 714.55], [721.35, 725], [731.9, 737.55]] },
      { title: 'I-Section B', from: 16, to: 20, preview: 40, intro: [744.55, 755.7], passage: [755.7, 911.45],
        questions: [[911.45, 917.1], [922.95, 928.25], [934.55, 940.9], [947.25]] }
    ]
  },
  'sh-exam:listening:b4cafa1b3865a9f7': {
    openingEnd: 21.3,
    blocks: [
      { title: 'I-Section A', from: 0, to: 10, preview: 100, intro: [21.3, 54.75],
        questions: [[54.75, 75.15], [79.7, 101.6], [106.25, 127.2], [131.85, 153.65], [158.35, 178],
          [182.55, 203.75], [208.4, 232.5], [237.15, 257.9], [262.55, 287.2], [291.8, 320.7]] },
      { title: 'I-Section B', from: 10, to: 13, preview: 30, intro: [326.4, 367.45], passage: [367.45, 574.3],
        questions: [[574.3, 582.85], [587.4, 592.75], [597.4, 602.6]] },
      { title: 'I-Section B', from: 13, to: 16, preview: 30, intro: [607.65, 617.65], passage: [617.65, 845.15],
        questions: [[845.15, 853.65], [858.25, 864.4], [868.95, 874.9]] },
      { title: 'I-Section B', from: 16, to: 20, preview: 40, intro: [880.6, 890.4], passage: [890.4, 1115.5],
        questions: [[1115.5, 1124.1], [1128.65, 1133.4], [1137.95, 1144.45], [1149, 1155.5]] }
    ]
  }
};
const PUDONG_SPEAKING_TITLE = '2026 一模 · 浦东新区';
const PUDONG_SPEAKING_HISTORY_ID = 'speaking-paper:' + encodeURIComponent(PUDONG_SPEAKING_TITLE);

function examListeningCues(exam) {
  return exam ? legacyListeningById[exam.id] || exam.cues || null : null;
}

function examListeningForPaper(listeningPapers, paperId) {
  const ids = new Map([
    ['speaking-paper:' + encodeURIComponent('2026 二模 · 徐汇'), 'sh-exam:listening:55413588526b19d9'],
    ['speaking-paper:' + encodeURIComponent('2026 一模 · 宝山'), 'sh-exam:listening:4be7cadb24e36781'],
    ['speaking-paper:' + encodeURIComponent('2026 一模 · 奉贤'), 'sh-exam:listening:329006f9d06f2b8d'],
    [PUDONG_SPEAKING_HISTORY_ID, 'sh-exam:listening:b4cafa1b3865a9f7'],
    [PUDONG_SPEAKING_HISTORY_ID + encodeURIComponent(' · 卷1'), 'sh-exam:listening:b4cafa1b3865a9f7'],
    [PUDONG_SPEAKING_HISTORY_ID + encodeURIComponent(' · 卷2'), 'sh-exam:listening:b4cafa1b3865a9f7'],
    ['speaking-paper:' + encodeURIComponent('2027 年 1 月 · 上海听说在线模拟卷'), 'sh-exam:listening:shanghai-2027-1']
  ]);
  const id = ids.get(paperId);
  return listeningPapers.find(exam => exam.id === id) || null;
}

function listeningReportMaterial(exam, index) {
  const item = exam.questions[index];
  const material = { question: item.question || '', transcript: item.transcript || '',
    audio: item.audio, passageAudio: item.passageAudio };
  const block = examListeningCues(exam)?.blocks.find(group => index >= group.from && index < group.to);
  if (!block || !exam.audioFile) return material;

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
    const questionsHeading = /^Questions:?[ \t]*$/m.exec(group);
    if (questionsHeading) {
      const questions = group.slice(questionsHeading.index + questionsHeading[0].length).trim().split(/\n+/);
      const numbered = questions.find(line => line.startsWith(number + '.'));
      const question = numbered || (questions.length === block.to - block.from ? questions[index - block.from] : '');
      material.question = question?.replace(/^\d+\.\s*/, '').trim() || material.question;
      material.transcript = group.slice(0, questionsHeading.index).replace(/\nNow listen again\.\s*$/i, '').trim();
    }
  } else {
    const section = script.split(/^Section B[ \t]*$/m)[0];
    const questionLines = [...section.matchAll(/^Q:\s*(.+)$/gm)];
    const line = questionLines[index];
    if (line && questionLines.length === block.to - block.from) {
      const previous = questionLines[index - 1];
      const start = previous ? previous.index + previous[0].length : 0;
      const dialog = section.slice(start, line.index).match(/^(?:\d+\.[ \t]*)?[MW]:[\s\S]+/m)?.[0];
      if (dialog) {
        material.transcript = dialog.trim() + '\n' + line[0];
        material.question = line[1].trim();
      }
    }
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
const FENGXIAN_SPEAKING_AUDIO = 'img/listening/exams/c4bcf5221ae11d3d.mp3';
const FENGXIAN_SPEAKING = new Map([
  ['0a4162314ef546e5', { intro: [0, 15.4] }],
  ['c51d23926b232b2a', { intro: [22.45, 32.95] }],
  ['ddfdc5889f1db71b', { intro: [39.95, 52.7], media: [[54.15, 64.15], [71.0, 80.65]] }],
  ['db06926506051d4a', { intro: [87.55, 100.85], media: [[103.85, 108.55]] }],
  ['12cce61beb057db6', { intro: [115.25, 129.65] }],
  ['c839a5b1df5a1c82', { intro: [137.0, 171.25], passage: [172.8, 377.5], media: [[379.05, 388.85], [395.55, 399.8]] }]
]);
// Reading script accompanying the 2026 Fengxian oral paper, part III B.
const FENGXIAN_RETELL_TEXT = [
  'Raising children is a big responsibility. One important part of being a good parent is setting a good example. Children learn not only from what parents say, but also from what they do. If parents want their children to be kind, honest, or polite, they should try to show these behaviors in daily life.',
  'For example, if a parent tells a child not to lie, but then the child sees the parent lying to someone else, the child becomes confused. They may start to think lying is okay. This can make children feel unsure about what is right or wrong.',
  'Children watch their parents closely. They notice how parents talk to others, how they solve problems, and how they treat people. These actions have a strong effect on a child’s values and behavior. Parents don’t have to be perfect, but they should try to act in a way that matches what they teach.',
  'Being a good example helps children feel safe and understand the world better. It also helps them grow into honest and confident adults. So, instead of only giving rules or advice, parents should lead by example. In this way, children learn in a natural and positive way, by watching the people they trust the most.'
].join('\n\n');
const PUDONG_RETELL_TEXT = {
  '4f2c46f92cb97102': [
    'Does change frighten you? It’s a natural reaction. Our brains are wired to be curious about change, associating it with the uncertainty and danger our ancestors faced. While modern changes are rarely life-or-death, our bodies still react with a "fight or flight" response. The good news is that we can learn to manage this reaction. Here’re two key tips for dealing with change so you can face new challenges with confidence.',
    'You should always learn to control what you can. Even in the toughest situations, there are elements within your control. Make a list of these things, no matter how small they seem, and start taking action on them. The simple act of clearing the minor tasks off your list will make even the most uncontrollable problem feel much more manageable.',
    'Regarding change as an opportunity, not a disaster really matters too in face of an obstacle. Suppose a rejected university application or missing-out on a dream job—a natural response is to see it as a tragedy. However, this achieves nothing and only brings you down. Studies show that people who train themselves to see change as a potential opportunity, rather than a disaster, cope with it far more effectively.'
  ].join('\n\n'),
  '719393260a649552': [
    'We watch our salt and fat levels to protect our heart. We exercise and take milk to protect our bones. But what about our eyes? We asked experts what lifestyle steps people should be taking to safeguard our vision. There seem to be quite a lot.',
    'The easiest way is to invest in quality sunglasses. Protecting your eyes from UV light is one of the most critical steps for long-term eye health. UV exposure from sunlight can significantly harm your sight. For the best protection, choose glasses that are guaranteed to block 99-100% of UVA and UVB rays. Note that dark sunglasses are not necessarily the most effective.',
    'As a 7/24 generation, it is also advisable to take regular screen breaks. Screen light has not been proven to cause permanent damage, but staring at a screen can leave eyes tired and vision cloudy. To avoid this, follow the recommended "20-20-20" rule: every 20 minutes, look at something 20 feet away for 20 seconds. Glasses that block blue light do not seem to do the trick according to multiple studies.',
    'While diet and environment play a role, consistently applying these two practical tips is sure to benefit your precious eyesight.'
  ].join('\n\n')
};
const BAOSHAN_MEMORY_RETELL_ISE = {
  topic: 'Why does memory practice matter?',
  references: [
    'Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer. Recalling information builds mental strength and flexibility.',
    'Training our memory makes it easier to reach important goals. We remember what we learn for longer. It also prepares our brains to handle new challenges.',
    'Remembering information lets us focus on more important things. The knowledge stays with us. It helps us adapt to new problems.'
  ],
  keypoints: [
    'Practicing memory frees the mind to focus on higher goals.',
    'It helps knowledge stay longer.',
    'Recalling information builds mental strength and flexibility.'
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
  'db06926506051d4a': [
    'This year, Ming Qi Middle School’s spring outing took a different turn. Before the trip, students gathered in the classroom to discuss their research topic, “Traditional Handicrafts in Ancient Towns,” with notebooks and papers spread out on their desks. During the outing, one student carefully interviewed a local craftsman in a Jiangnan town, writing down detailed notes. They observed handmade works and learned how each piece carried history and skill. After returning to school, several students worked together to organize their findings and create a report filled with photos and descriptions. Later, one student stood in front of the class to present their project, while the screen behind displayed the title “Traditional Handicrafts in Ancient Towns.” It was a meaningful experience that helped them see learning in a new way.'
  ],
  '12cce61beb057db6': [
    'Yeah, I’m just a little tired. Thanks for asking.', 'Got it, thanks for the update!',
    'That’s exciting—good luck with the application!', 'Sounds fun! Count me in.'
  ],
  'c839a5b1df5a1c82': [
    'It helps children feel safe and understand the world better. It also helps them grow into honest and confident adults.',
    'My role model in life is my mother. She is kind, patient, and always helps others, even when she is busy. I admire how she stays calm during difficult times and never gives up. Her strong values and caring heart inspire me to be a better person every day.'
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

function speakingClip(range, file) {
  return range ? { file, start: range[0], end: range[1] } : null;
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
  const fengxian = FENGXIAN_SPEAKING.get(sourceId);
  const original = fengxian || BAOSHAN_SPEAKING.get(sourceId);
  const originalFile = fengxian ? FENGXIAN_SPEAKING_AUDIO : BAOSHAN_SPEAKING_AUDIO;
  const tracks = group.recordings || [];
  const pudong = group.paperTitle === PUDONG_SPEAKING_TITLE;
  return (pieces.length ? pieces : [body.join('\n\n')]).map((prompt, index, list) => {
    const mapped = speakingClip(original?.media?.[index], originalFile);
    const originalPassage = index === 0 ? speakingClip(original?.passage, originalFile) : null;
    const passageAudio = passage && !original ? tracks.find(track => !track.provider && / · M$/.test(track.label)) : null;
    const repeatAudio = passageAudio ? tracks.find(track => !track.provider && / · W$/.test(track.label)) || passageAudio : null;
    const questionAudio = passage && !original ? tracks.find(track => new RegExp(' · ' + (index + 1) + '(?:-|$)').test(track.label)) : null;
    const sceneAudio = pudong && asking ? tracks.find(track => track.label === '原卷录音 · ' + (index + 1))
      : pudong && group.speakingSection === 'D' ? tracks.find(track => track.label === '原卷录音') : null;
    const importedPassageAudio = passage && group.sourceType === 'speaking-pdf'
      ? tracks.find(track => new RegExp(' · ' + (index + 1) + '$').test(track.label)) : null;
    const audio = mapped ? [originalPassage, mapped].filter(Boolean) : quick && tracks.length === list.length ? [tracks[index]]
      : importedPassageAudio ? [importedPassageAudio]
      : [index === 0 ? passageAudio : null, index === 0 ? repeatAudio : null, questionAudio, sceneAudio].filter(Boolean);
    const transcript = originalPassage && fengxian ? FENGXIAN_RETELL_TEXT : index === 0 ? PUDONG_RETELL_TEXT[sourceId] : '';
    const [prepare, duration] = original?.timing?.[index] || (sentence ? [30, 15] : paragraph ? [60, 30]
      : quick ? [0, 5] : asking ? [0, 20] : passage && index === 0 ? [30, 30] : [60, 60]);
    const kind = sentence ? 'sentence' : paragraph ? 'paragraph' : quick || asking ? 'scenario'
      : passage ? (index === 0 ? 'retell' : 'topic') : /picture/i.test(directions) ? 'picture' : 'topic';
    const reference = SPEAKING_REFERENCES[sourceId]?.[index] ?? group.references?.[index];
    const references = [].concat(reference?.length ? reference : original?.refs?.[index] ||
      (sentence || paragraph ? prompt.replace(SPEAKING_EXAM_IMAGE_MARKER, '').trim() : [])).filter(Boolean);
    return {
      id: group.taskIds?.[index] || (list.length > 1 ? group.id + ':' + (index + 1) : group.id),
      groupId: group.id,
      source: group.paperTitle || group.category,
      label: list.length > 1 ? '第 ' + (index + 1) + ' 小题' : '整题',
      title: group.title + (list.length > 1 ? ' · 第 ' + (index + 1) + ' 小题' : ''),
      scenario: prompt, directions, kind, prepare, duration, audio,
      part: group.speakingPart, section: group.speakingSection,
      intro: index === 0 ? speakingClip(original?.intro, originalFile) : null,
      ...(transcript ? { transcript } : {}),
      sourcePassageMissing: passage && index === 0 && group.sourceType === 'speaking-pdf' && !transcript,
      references,
      iseReference: sourceId === 'acd0b2f2d3f32506' && kind === 'retell' ? BAOSHAN_MEMORY_RETELL_ISE : undefined,
      hidePrompt: quick,
      needsAudio: quick || (passage && index === 0)
    };
  });
}

function speakingTaskForExercise(groups, exerciseId) {
  if (typeof exerciseId !== 'string') return null;
  const group = groups.find(entry => exerciseId === entry.id || exerciseId.startsWith(entry.id + ':'));
  if (!group) return null;
  const tasks = speakingTasks(group);
  return tasks.find(task => task.id === exerciseId) || (group.id === exerciseId ? tasks[0] : null);
}

function speakingPaperGroups(groups) {
  const map = new Map();
  for (const group of groups || []) {
    // Imported PDF sections carry the complete paper name in paperTitle while
    // title includes the individual Section. Group by the paper identity so a
    // full practice run never presents Section A as a standalone paper.
    const baseTitle = String(group.paperTitle || group.title || group.category || '口语试卷')
      .replace(/\s+·\s+(?:II|III)\s+Section\s+[A-F]\s*$/i, '');
    const volumeTitle = /^(.+ · 卷\d+)\s+·\s+(?:II|III)\s+Section\s+[A-F]\s*$/i.exec(group.title || '')?.[1];
    const title = volumeTitle || baseTitle;
    const key = title || group.id;
    if (!map.has(key)) map.set(key, { id: 'speaking-paper:' + encodeURIComponent(key), title, groups: [] });
    map.get(key).groups.push(group);
  }
  return [...map.values()].filter(item => item.groups.some(group => group.speakingSection));
}

function speakingPracticeControls(view) {
  const { sections, section, sources, source, paper, tasks, task, filterError } = view.picker;
  const range = ['new', 'old', 'all'].includes(getSetting('qgSpeakingRange', 'all')) ? getSetting('qgSpeakingRange', 'all') : 'all';
  const random = getSetting('qgSpeakingRandom', false) === true || String(getSetting('qgSpeakingRandom', false)).toLowerCase() === 'true';
  const option = (value, label, selected) => '<option value="' + esc(value) + '"' + (selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  const taskLabel = item => paper.tasks.some(other => other.id !== item.id && other.label === item.label)
    ? item.part + ' · ' + item.label : item.label;
  return '<div class="qg-speaking-picker-controls" role="group" aria-label="口语分项题库选择">' +
    '<label>题库类型 <select data-action="speaking-section" aria-label="口语题库类型">' +
    sections.map(item => option(item, 'Section ' + item, item === section)).join('') + '</select></label>' +
    '<label>题库来源 <select data-action="speaking-source" aria-label="口语题库来源">' +
    sources.map(item => option(item.id, item.label, item === source)).join('') + '</select></label>' +
    '<label>试卷 <select data-action="speaking-practice-paper" aria-label="口语专项试卷">' +
    (source?.papers || []).map(item => option(item.id, item.title, item === paper)).join('') + '</select></label>' +
    '<label>选择题目 <select data-action="speaking-task" aria-label="口语题目"' + (tasks.length ? '' : ' disabled') + '>' +
    (tasks.length ? tasks.map(item => option(item.id, taskLabel(item), item === task)).join('') : option('', '没有符合条件的题目', true)) + '</select></label>' +
    '<label>题目范围 <select data-action="speaking-range" aria-label="口语题目范围"><option value="new"' + (range === 'new' ? ' selected' : '') + '>只做未做过</option><option value="old"' + (range === 'old' ? ' selected' : '') + '>只做做过的</option><option value="all"' + (range === 'all' ? ' selected' : '') + '>全部题目</option></select></label>' +
    '<label>正则筛选 <input type="search" maxlength="150" data-speaking-regex value="' + esc(getSetting('qgSpeakingRegex', '')) + '" aria-label="口语题目正则筛选"></label>' +
    '<button type="button" class="dict-btn" data-action="speaking-regex">应用筛选</button>' +
    '<label class="qg-speaking-random"><input type="checkbox" data-action="speaking-random"' + (random ? ' checked' : '') + '> 随机换题</label>' +
    '<button type="button" class="dict-btn" data-action="speaking-next-task">下一题</button>' +
    (filterError ? '<span role="status">' + esc(filterError) + '</span>' : '') + '</div>';
}

function speakingPracticeSources(groups, section) {
  const sources = new Map();
  for (const paper of speakingPaperGroups(groups)) {
    const sectionGroups = paper.groups.filter(group => group.speakingSection === section);
    for (const group of sectionGroups) {
      const category = group.category || String(group.year || '其他题库');
      const id = [group.year || '', group.sourceType || '', category].join(':');
      const label = group.sourceType === 'official-simulation' ? group.year + ' 年 · ' + category : category;
      if (!sources.has(id)) sources.set(id, { id, label, papers: [] });
      const source = sources.get(id);
      let entry = source.papers.find(item => item.id === paper.id);
      if (!entry) {
        entry = { id: paper.id, title: paper.title, groups: [], tasks: [] };
        source.papers.push(entry);
      }
      entry.groups.push(group);
      entry.tasks.push(...speakingTasks(group));
    }
  }
  return [...sources.values()];
}

// A direct click in the question bank picks a section, not a whole paper.
// Update all picker coordinates so saved defaults cannot reopen another test.
function selectSpeakingPracticeGroup(group) {
  const source = speakingPracticeSources([group], group.speakingSection)[0];
  const paper = source?.papers[0];
  if (!paper?.tasks.length) return;
  setSetting('speakingPracticeMode', 'practice');
  setSetting('questionGameSpeakingSection', group.speakingSection);
  setSetting('qgSpeakingSource', source.id);
  setSetting('qgSpeakingPracticePaper', paper.id);
  setSetting('questionGameSpeakingTask', paper.tasks[0].id);
}

function speakingQuestionFilter(tasks, history, range, expression) {
  let pattern;
  try {
    if (expression) pattern = new RegExp(expression, 'iu');
  } catch (error) {
    return { tasks: [], error: '正则表达式无效' };
  }
  const answered = new Set(history.map(row => row.exerciseId));
  return { tasks: tasks.filter(task => {
    const done = answered.has(task.id) || (task.id.endsWith(':1') && answered.has(task.groupId));
    return (range !== 'new' || !done) && (range !== 'old' || done) &&
      (!pattern || pattern.test([task.title, task.scenario].join('\n')));
  }), error: '' };
}

function speakingPracticeSelection(groups, history) {
  const sections = [...new Set(groups.map(group => group.speakingSection).filter(Boolean))].sort();
  const savedSection = getSetting('questionGameSpeakingSection', 'A');
  const section = sections.includes(savedSection) ? savedSection : sections[0];
  const sources = speakingPracticeSources(groups, section);
  const legacyGroup = getSetting('questionGameSpeakingSelection', '');
  const legacyPaper = source => source.papers.find(paper => paper.groups.some(group => group.id === legacyGroup));
  const source = sources.find(item => item.id === getSetting('qgSpeakingSource', '')) || sources.find(legacyPaper) || sources[0];
  const paper = source?.papers.find(item => item.id === getSetting('qgSpeakingPracticePaper', '')) || (source && legacyPaper(source)) || source?.papers[0];
  const { tasks, error: filterError } = speakingQuestionFilter(paper?.tasks || [], history,
    getSetting('qgSpeakingRange', 'all'), getSetting('qgSpeakingRegex', ''));
  const task = tasks.find(item => item.id === getSetting('questionGameSpeakingTask', '')) || tasks[0];
  return { sections, section, sources, source, paper, tasks, task, filterError };
}

function speakingNextQuestion(source, currentId, history) {
  if (!source) return {};
  const all = source.papers.flatMap(paper => paper.tasks);
  const { tasks, error } = speakingQuestionFilter(all, history, getSetting('qgSpeakingRange', 'all'), getSetting('qgSpeakingRegex', ''));
  if (!tasks.length) return { error };
  const random = String(getSetting('qgSpeakingRandom', false)).toLowerCase() === 'true';
  const currentIndex = all.findIndex(task => task.id === currentId);
  const other = tasks.filter(task => task.id !== currentId);
  const task = random && other.length ? other[Math.floor(Math.random() * other.length)] :
    tasks.find(task => all.indexOf(task) > currentIndex) || tasks[0];
  return { task, paper: source.papers.find(paper => paper.tasks.includes(task)) };
}

function speakingPaperRecordGroup(groups, paperId) {
  const papers = speakingPaperGroups(groups);
  const exact = papers.find(item => item.id === paperId);
  if (exact || paperId !== PUDONG_SPEAKING_HISTORY_ID) return exact || null;
  // Older versions stored both Pudong volumes under one ID. Reconstruct the
  // original 24-question sequence when opening those existing records.
  const combinedGroups = papers.filter(item => item.title.startsWith(PUDONG_SPEAKING_TITLE + ' · 卷'))
    .flatMap(item => item.groups);
  return combinedGroups.length ? { id: paperId, title: PUDONG_SPEAKING_TITLE, groups: combinedGroups } : null;
}

function speakingPaperTasks(groups, paperId = '') {
  const paperGroups = speakingPaperGroups(groups);
  const selected = speakingPaperRecordGroup(groups, paperId) ||
    paperGroups.find(item => /宝山/.test(item.title) && item.groups.some(group => group.speakingSection === 'F')) ||
    paperGroups.find(item => !item.groups.some(group => group.practiceOnly));
  // Partial source papers and those requiring on-demand synthesis belong only
  // in the section picker. Never charge for speech while preloading a mock.
  if (!selected || selected.groups.some(group => group.practiceOnly)) return [];
  const tasks = [...selected.groups]
    .sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-CN'))
    .flatMap(group => speakingTasks(group));
  return tasks.every(task => !task.needsAudio || task.audio.length) ? tasks : [];
}

function speakingPaperSelectMarkup(groups, selectedId, action = 'speaking-paper-selection') {
  const papers = speakingPaperGroups(groups).filter(item => !item.groups.some(group => group.practiceOnly));
  return '<label>整套试卷 <select data-action="' + action + '" aria-label="整套试卷"' +
    (papers.length ? '' : ' disabled') + '>' + papers.map(paper => {
      const available = speakingPaperTasks(groups, paper.id).length > 0;
      return '<option value="' + esc(paper.id) + '"' + (paper.id === selectedId ? ' selected' : '') +
        (available ? '' : ' disabled') + '>' + esc(paper.title + ' · ' + paper.groups.length + ' 个部分' +
          (available ? '' : ' · 缺少原题音频')) + '</option>';
    }).join('') +
    '</select></label>';
}

const speakingEngineNames = { xfyun: '讯飞', chivox: '驰声' };
const speakingNativeScoreNames = {
  total_score: '总分', accuracy_score: '准确度', fluency_score: '流利度', integrity_score: '完整度',
  standard_score: '标准度', phone_score: '发音准确度', content_score: '内容', grammar_score: '语法', vocabulary_score: '词汇'
};

function speakingScoreTranscript(provider, result) {
  return (result?.transcriptSource === provider || provider === 'chivox') &&
    typeof result?.transcript === 'string' ? result.transcript.trim() : '';
}

function speakingClipBounds(item) {
  const { startMs, endMs } = item || {};
  return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && endMs > startMs
    ? { start: startMs / 1000, end: endMs / 1000 } : null;
}

function speakingClipAttributes(item) {
  const range = speakingClipBounds(item);
  return range ? ' data-action="speaking-score-clip" data-score-start="' + range.start + '" data-score-end="' + range.end + '"' : '';
}

// Offsets are trustworthy only if they select the exact word. When the engine
// supplies no text offsets, align an unambiguous sequence of whole words.
function speakingAlignedWords(text, words) {
  if (!text || text.includes('[[exam-image:') || !words?.length) return [];
  const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").trim();
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+(?:['’‘-][\p{L}\p{N}]+)*/gu)].map(match => ({
    start: match.index, end: match.index + match[0].length, token: normalize(match[0])
  }));
  const direct = words.flatMap(word => {
    if (!Number.isInteger(word.textStartIndex) || !Number.isInteger(word.textEndIndex)) return [];
    const token = tokens.find(item => item.start === word.textStartIndex &&
      (item.end === word.textEndIndex || item.end === word.textEndIndex + 1) && item.token === normalize(word.text));
    return token ? [{ ...token, word }] : [];
  });
  if (direct.length) {
    const unique = new Map(direct.map(range => [range.start, range]));
    return [...unique.values()].sort((a, b) => a.start - b.start);
  }
  const spoken = words.filter(word => ![32, 64].includes(Number(word.flags?.dp_message)) &&
    /^[\p{L}\p{N}]+(?:['’‘-][\p{L}\p{N}]+)*$/u.test(word.text || ''));
  if (!spoken.length) return [];
  const matchingStarts = tokens.map((_, start) => start).filter(start =>
    spoken.every((word, offset) => tokens[start + offset]?.token === normalize(word.text)));
  return matchingStarts.length === 1 ? spoken.map((word, offset) => ({ ...tokens[matchingStarts[0] + offset], word })) : [];
}

function speakingScoreText(item) {
  return Number.isFinite(item?.score) ? String(item.score) + (Number.isFinite(item.scoreMax) ? '/' + item.scoreMax : '') : '';
}

// XFYUN ISE English result fields: https://www.xfyun.cn/doc/Ise/IseAPI.html
function speakingReadingIssue(provider, item) {
  if (provider !== 'xfyun') return '';
  const { dp_message: alignment, serr_msg: syllable } = item.flags || {};
  const issue = { 16: '漏读', 32: '增读', 64: '回读', 128: '错读（替换）' }[Number(alignment)];
  return issue || ({ 1: '音节读错', 2049: '音节和重音读错' }[Number(syllable)] || '');
}

function speakingScoreWordMarkup(text, words, provider, escape, canPlay) {
  const ranges = speakingAlignedWords(text, words);
  let output = '', cursor = 0;
  for (const { start, end, word } of ranges) {
    const score = speakingScoreText(word);
    const fraction = word.score / word.scoreMax;
    const issue = speakingReadingIssue(provider, word);
    const severity = issue ? 'low' : !score || !Number.isFinite(fraction) ? 'unknown' : fraction < .65 ? 'low' : fraction < .85 ? 'mid' : 'high';
    const title = escape([speakingEngineNames[provider], text.slice(start, end), issue, score].filter(Boolean).join(' · '));
    const clip = canPlay && issue !== '漏读' && speakingClipAttributes(word);
    const content = escape(text.slice(start, end));
    output += escape(text.slice(cursor, start)) + '<mark class="speaking-score-word report-word-mark report-word-mark-' + severity + '" title="' + title + '">' +
      (clip ? '<button type="button"' + clip + ' aria-label="回听 ' + title + '">' + content + '</button>' : content) + '</mark>';
    cursor = end;
  }
  return (output + escape(text.slice(cursor))).replace(/\r?\n/g, '<br>');
}

function speakingEngineEvidenceMarkup(provider, result, escape, canPlay) {
  const native = Object.entries(result?.nativeScores || {}).filter(([, value]) => Number.isFinite(value));
  const nativeRows = native.map(([field, value]) => '<span>' + escape(speakingNativeScoreNames[field] || field) +
    ' <code title="' + escape(field) + '">' + value + '</code></span>').join('');
  const evidence = (item, type) => {
    const range = speakingClipBounds(item);
    const issue = speakingReadingIssue(provider, item);
    const clip = canPlay && issue !== '漏读' && speakingClipAttributes(item);
    const text = escape(item.text || type);
    const score = speakingScoreText(item);
    const flags = Object.entries(item.flags || {}).map(([key, value]) => escape(key) + '=' + escape(String(value))).join(' · ');
    return (clip ? '<button type="button"' + clip + ' aria-label="回听' + type + ' ' + text + '">' + text + '</button>' : '<b>' + text + '</b>') +
      (score ? '<span>' + escape(score) + '</span>' : '') +
      (issue ? '<strong>' + issue + '</strong>' : '') +
      (range ? '<small>' + range.start.toFixed(2) + '–' + range.end.toFixed(2) + ' 秒</small>' : '') +
      (flags ? '<small class="speaking-engine-flags">引擎标记 ' + flags + '</small>' : '') +
      Object.entries(item.nativeScores || {}).filter(([key, value]) => key !== 'score' && Number.isFinite(value) &&
        (!score || !['total_score', 'syll_score'].includes(key))).map(([key, value]) => '<small>' + escape(key) + ' ' + value + '</small>').join('');
  };
  const words = Array.isArray(result?.words) ? result.words : [];
  const wordRows = words.map(word => '<li>' + evidence(word, '词') + (word.syllables?.length ? '<ul aria-label="音节明细">' +
    word.syllables.map(syllable => '<li><span>音节</span> ' + evidence(syllable, '音节') +
      (syllable.phones?.length ? '<ul aria-label="音素明细">' + syllable.phones.map(phone =>
        '<li><span>音素</span> ' + evidence(phone, '音素') + '</li>').join('') + '</ul>' : '') + '</li>').join('') + '</ul>' : '') + '</li>').join('');
  const transcript = speakingScoreTranscript(provider, result);
  return (nativeRows ? '<div class="speaking-native-scores" aria-label="引擎原始评分">' + nativeRows + '</div>' : '') +
    (wordRows ? '<div class="speaking-word-evidence"><h4>词级明细</h4><ul>' + wordRows + '</ul></div>' : '') +
    (transcript ? '<details><summary>识别到的作答</summary><p>' + escape(transcript) + '</p></details>' : '');
}

const speakingClipPlayback = new WeakMap();

function speakingChivoxProfileMarkup(score) {
  const meta = score?.nativeMeta;
  if (meta?.assessmentProfile === 'mock-compatible') {
    const precision = meta.precision === 0.5 ? '回包确认 0.5 分精度' : '请求已发送 0.5 分精度，回包未确认';
    return '<p>驰声 API Key 评测：' + precision + '。统一分项以服务端回包为准。</p>';
  }
  return '';
}

function stopSpeakingScoreClip(audio) {
  speakingClipPlayback.get(audio)?.();
}

async function playSpeakingScoreClip(audio, start, end) {
  if (!audio || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return false;
  stopSpeakingScoreClip(audio);
  if (Number.isFinite(audio.duration)) end = Math.min(end, audio.duration);
  if (end <= start) return false;
  let frame;
  const clear = () => {
    if (frame != null) cancelAnimationFrame(frame);
    audio.removeEventListener('timeupdate', stopAtEnd);
    for (const event of ['pause', 'ended', 'emptied', 'error']) audio.removeEventListener(event, clear);
    speakingClipPlayback.delete(audio);
  };
  const stopAtEnd = () => {
    if (audio.currentTime < end) return;
    audio.pause();
    audio.currentTime = end;
    clear();
  };
  const watch = () => {
    stopAtEnd();
    if (speakingClipPlayback.get(audio) === clear) frame = requestAnimationFrame(watch);
  };
  speakingClipPlayback.set(audio, clear);
  audio.addEventListener('timeupdate', stopAtEnd);
  for (const event of ['pause', 'ended', 'emptied', 'error']) audio.addEventListener(event, clear);
  try {
    audio.currentTime = start;
    await audio.play();
    if (speakingClipPlayback.get(audio) === clear && typeof requestAnimationFrame === 'function') watch();
    return true;
  }
  catch (_) {
    if (speakingClipPlayback.get(audio) === clear) clear();
    return false;
  }
}
