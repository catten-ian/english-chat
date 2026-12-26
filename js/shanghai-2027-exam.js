/* 2027 年 1 月在线模拟卷。题面来自本地导出的报告与录屏，音视频来自该卷。 */
'use strict';

(() => {
  const bank = window.SHANGHAI_PRACTICE_BANK;
  const title = '2027 年 1 月 · 上海听说在线模拟卷';
  const asset = 'img/exam-assets/shanghai-2027-1/';
  const media = (name, extension = 'mp3') => asset + 'bkres/' + name + '.' + extension;
  const cue = name => asset + 'oralstu-examination/' + name + '.mp3';
  const clip = file => ({ file });
  const listeningId = 'sh-exam:listening:shanghai-2027-1';
  const paperId = 'speaking-paper:' + encodeURIComponent(title);
  const meta = { year: 2027, sourceType: 'official-simulation', category: '上海在线模拟', paperTitle: title };

  const conversations = [
    ['1726632573895277', 2, 'W: Have you decided where to go during your holiday?\nM: I’ll first fly to Beijing, and then to Shenyang by train. After that, I’ll rent a car and drive to Dalian.', 'How will the man go from Shenyang to Dalian?', 'By train.|By bus.|By car.|By plane.'],
    ['1726712431145854', 0, 'M: So you didn’t get lost in Hangzhou?\nW: I did actually, but I met some friendly people. They showed me the way!', 'What can be learned from the conversation?', 'The woman found her way at last.|The man showed the woman the way.|The man got lost in Hangzhou.|The woman was familiar with Hangzhou.'],
    ['1726712543366917', 2, 'M: Mr. Smith seems like a tough guy!\nW: Actually, he’s the nicest person in the office, and full of ideas.', 'What does the woman think of Mr. Smith?', 'Tough.|Hard-working.|Creative.|Nice-looking.'],
    ['1726712714751192', 0, 'W: What happened to you yesterday? The professor waited long in his office.\nM: It was my fault. I fell over on the way to school, and broke my phone, so I couldn’t call him.', 'What can be learned about the man?', 'His phone was out of order.|He got injured on the way home.|His professor criticized him.|He failed to complete his schoolwork.'],
    ['1726712776252854', 0, 'M: The room looks perfect with the new furniture. What else shall we do?\nW: We need to have the wall re-painted and call the repairman for the air-conditioner.', 'What are the speakers mainly talking about?', 'What to do with the room.|How to install the air-conditioner.|Who to turn to for wall painting.|When to move into the room.'],
    ['1726712826135319', 2, 'M: This has been an unusually cold autumn.\nW: Uh huh! Can you imagine I’m even wearing a wool sweater?', 'What can be learned about the woman?', 'She thinks the man lacks imagination.|She loves cold autumns.|She agrees with the man.|She has knitted a sweater.'],
    ['1726712967826557', 2, 'M: Hey, I’ve got a ticket for tomorrow’s volleyball championship.\nW: That should be more exciting than watching it on TV, especially with so many famous players there.', 'Where will the man most probably go tomorrow?', 'To a TV shop.|To a cinema.|To a gymnasium.|To a fitness club.'],
    ['1726713238145820', 0, 'W: Yesterday, I had some delicious noodles in a lovely restaurant on Nanjing Road.\nM: I’d like to have a try tomorrow. What’s the name of the restaurant?', 'What does the man mean?', 'He plans to go to the restaurant.|He is eating noodles on Nanjing Road.|He knows the restaurant well.|He wants to have the noodles today.'],
    ['1726713283693543', 3, 'M: So, you taught Chinese in Africa for three months. How did you like your experience there?\nW: Once there, I was drawn to its unique culture. I felt three months was rather short for me.', 'What does the woman imply?', 'It was rather difficult for her to teach Africans Chinese.|It took her three months to get used to life in Africa.|She was glad to study in Africa.|She enjoyed her stay in Africa.'],
    ['1726713323340821', 0, 'M: Congratulations! You won the speech contest! You are the pride of our class!\nW: Thank you. I owe it to my team. Without their commitment, I wouldn’t have made it so far.', 'According to the woman, what contributed to her success in the contest?', 'Her team’s support.|Her self-confidence.|Her own commitment.|Her focused practice.']
  ];
  const listeningPassages = [
    {
      audio: '1726713414340404',
      transcript: 'Popcorn is a popular snack, but its origin dates back thousands of years. Back then, in North America, native people first discovered corn burst open when heated.\n\nIn 1519 when the Spanish army conquered some parts of North America, a soldier first saw popcorn when he met the native people. Popcorn was important to the natives as food, and as decorations for their headdresses on great occasions. Around 1612, French explorers around the Great Lakes in America met native people who used heated sand to make popcorn. Story has it that a native man brought a bag of popcorn to celebrate the big harvest in 1621.\n\nIn America, popcorn gained popularity at fairs starting from the late 19th century due to its affordability and ease of consumption on-the-go. The mass production and commercialization of popcorn began during the early 20th century with the invention of the device designed specifically for making this snack. However, popcorn didn’t become popular among movie goers until the mid-20th century. Today, it is enjoyed worldwide both in its traditional form and with various flavours.',
      questions: [
        ['1726713416554656', 2, 'What is the passage mainly about?', 'Benefits of popcorn.|Flavours of popcorn.|The history of popcorn.|The affordability of popcorn.'],
        ['1726713505168692', 1, 'According to the passage, what led to the mass production and commercialization of popcorn?', 'The wide use of popcorn as decorations.|The invention of the popcorn-making device.|The discovery of various ways to make popcorn.|The association of popcorn with harvests.'],
        ['1726713506719523', 1, 'When did popcorn become a popular snack in movie theatres?', 'In 1519.|In the mid-20th century.|In the late 19th century.|In 1621.']
      ]
    }, {
      audio: '1726713983789314',
      transcript: 'In today’s class, I’ll introduce the Scientific Method. It is a process used by scientists to explore the natural world and acquire new knowledge. It follows five steps: observing, proposing an explanation, experimenting, analysing and making conclusions.\n\nFirst, a scientist observes interesting things in the world. For example, he might notice that plants grow bigger when watered daily. Based on his observations, he then comes up with a possible explanation that needs to be proved. In our example, the scientist assumes that watering plants daily helps them grow larger.\n\nAfter that, he designs and carries out experiments to test this explanation. He might set up an experiment where some plants are watered daily while others are not, to see if there’s a difference in growth between the two groups.\n\nAfter collecting data from his experiments, the scientist analyzes it to determine whether his explanation is supported. In our example, the growth of both groups of plants would be measured and compared.\n\nFinally, the scientist draws a conclusion about what he has learned. If his explanation was correct, he might adjust it to be more specific or test it further. If it was incorrect, a new explanation would be needed for his observations. So if the watered plants didn’t grow larger, he would need to consider alternative explanations and test them instead.',
      questions: [
        ['1726713984605484', 2, 'What is the passage mainly about?', 'Who developed the Scientific Method.|How the Scientific Method evolved.|What the Scientific Method is.|Why the Scientific Method is important.'],
        ['1726713985311582', 2, 'According to the passage, what is the next step after a scientist comes up with an explanation for his observations?', 'Analyzing the data collected so far.|Adjusting the explanation to be more specific.|Designing and conducting an experiment.|Recording the observations of interesting things.'],
        ['1726713986550783', 1, 'If watering plants didn’t make them grow larger, what would the scientist need to do?', 'Re-test the original explanations.|Propose other explanations.|Check the accuracy of data.|Re-measure the plant growth.']
      ]
    }, {
      audio: '1726714389570209',
      transcript: 'W: Excuse me, does any bus go from the main campus to Sunshine Square?\nM: Sure.\nW: Nice. When does it run?\nM: The first bus leaves the main campus at 6 a.m. and the last one, 6 p.m. Wait, I think the schedule changed not long ago. Mmm, yes, now it runs till 8 at night.\nW: OK. Does it come at regular intervals?\nM: It runs every two hours.\nW: Is it the same on weekends?\nM: No, it runs from 7 to 7, and on a less frequent schedule, every three hours.\nW: I see. What are the pick-up points?\nM: The library, the health clinic, the community center, and the Happy Supermarket.\nW: Great! The Happy Supermarket is next to my apartment block. By the way, can I take my bike on the bus?\nM: I’m not sure. Maybe you could ask the driver. Or you might just ride your bike to the subway station and take the train instead.\nW: Right. Thanks for all your help.\nM: My pleasure.',
      questions: [
        ['1726714390235611', 2, 'What are the speakers mainly talking about?', 'Safety rules on the bus.|A bus tour.|A bus service.|Changes of the bus schedule.'],
        ['1726714391921257', 1, 'When does the last bus leave the main campus on Saturday?', '6 p.m.|7 p.m.|9 p.m.|10 p.m.'],
        ['1726714392432613', 2, 'Which pick-up point is closest to the woman’s apartment block?', 'The health clinic.|The community center.|The Happy Supermarket.|The library.'],
        ['1726714393176678', 0, 'What does the man suggest the woman ask the driver about?', 'Whether her bike can be taken on the bus.|Whether she can get a bus ride on weekends.|Whether the bus runs at regular intervals.|Whether the bus goes to the subway station.']
      ]
    }
  ];
  const questions = conversations.map(([audio, answer, transcript, question, options]) => ({
    audio: media(audio), answer, transcript, question, options: options.split('|')
  })).concat(listeningPassages.flatMap(passage => passage.questions.map(([audio, answer, question, options]) => ({
    audio: media(audio), passageAudio: media(passage.audio), answer, transcript: passage.transcript,
    question, options: options.split('|')
  }))));
  const script = conversations.map(([, , transcript, question], index) => (index + 1) + '. ' + transcript + '\nQ: ' + question)
    .concat(listeningPassages.map(passage => passage.transcript + '\n' + passage.questions.map(([, , question]) => 'Q: ' + question).join('\n')))
    .join('\n\n');
  bank.listening.push({ ...meta, id: listeningId, title, questions, script,
    audioFile: asset + 'listening-practice.mp3', detail: '20 道听力题 · 原音 · 原文' });

  const selfConceptTranscript = [
    'Listen to the following passage about building a positive self-concept.',
    'Who are you? You might answer with, “I’m a student.” Other responses might include, “I’m a kind-hearted person,” “I’m hardworking,” or “I’m easygoing.” In psychology, this sense of self has a specific term: self-concept. Having a positive view of yourself can be a big help in dealing with the ups and downs of your teenage years.',
    'A positive self-concept means accepting yourself for who you are. If most of the time you are unable to accept your shortcomings or find it hard to believe in yourself, you may need some help in building your self-concept.',
    'To begin with, you need to regularly remind yourself of your good qualities. It is advisable to start by listing things you like about yourself, such as qualities you’re proud of, things you have achieved, or things you would like others to notice about you. You may also add reasons why people like you and good things you did for others.',
    'Also, it is wise to start doing things that will help you feel good about yourself. You can help someone else or try out for the part in the play. The more you participate, the more you and others will recognize how valuable you are and how much you have to offer.'
  ].join('\n\n');

  // oralstu.shmeea.edu.cn.har: each question's Chivox start request, refText.lm.
  // Section C alternatives each contain two questions. Repeated F2 examples are listed once.
  const officialSpeakingAnswers = {
    C1: [
      "Do you have my address? On which day are you coming to my home?",
      "When will you come to my home, Mr. Feng? Would you like to have a meal with us?",
      "When are you going to come to my home? Mr. Feng, could you please tell me the purpose of your visit?",
      "What time would be convenient for you to arrive? Is there anything I can do to prepare for this visit?",
      "Could you tell me the time of your visit? What preparations should I make in advance?",
    ],
    C2: [
      "Were there many overseas tourists like you in the celebration? What activity impressed you most?",
      "When is the Chinese Lantern Festival? Were you interested in the riddles of the Lantern Festival?",
      "What activities did you participate in at the festival? Did you try any traditional food at the festival?",
      "What traditional food did you have at the festival? Did you make lanterns?",
      "What were your favourite activities during the festival? Can you recommend some festival food?",
    ],
    D1: [
      "There were some divers on a boat. They were going to dive when a dolphin emerged from the sea water. It was so cute. The divers couldn't help taking out their lunch. The girl wanted to give the dolphin her sandwich, and the boy was eager to feed his apple to the dolphin. However, another diver said no. He said it was not right to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the lovely dolphin.",
      "There were some divers on a boat. They were going to dive when a dolphin emerged from the sea water. It was so cute. The girl took out her lunch. She wanted to give the dolphin her sandwich. A boy was eager to feed his apple to the dolphin. However, another diver said no. He said it was not right to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the lovely dolphin.",
      "There were some divers on a boat. They were going to dive when a dolphin emerged from the sea water. It was so cute. The divers couldn't help taking out their lunch. The girl wanted to feed a sandwich to the dolphin, and the boy was eager to feed his apple to the dolphin. However, another diver said no. He said it was not right to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the lovely dolphin.",
      "There were some divers on a boat. As they were preparing to dive, a dolphin emerged from the sea water. It was really cute. The divers felt very excited. The girl wanted to offer her sandwich to the dolphin, and the boy was eager to feed his apple to the dolphin. However, another diver said no. He argued that it was not appropriate to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the adorable dolphin.",
    ],
    E1: [
      "Sorry, I forgot to bring it today.",
      "I'm sorry, I must have missed the deadline. I'll submit it as soon as possible.",
      "I apologize for the oversight. I'll get it to you right away.",
      "I apologize for the delay. I'll get it to you right away.",
      "I'm sorry I can't finish it because it's too difficult for me.",
    ],
    E2: [
      "I agree.",
      "Yeah, you are right.",
      "I think so.",
      "She really has a gift for singing.",
      "Her singing was incredibly moving.",
      "Her performance was truly impressive.",
      "She sang really well.",
    ],
    E3: [
      "Me too.",
      "The spirit of the games is certainly keeping you awake!",
      "You're not alone.",
      "I can't wait to watch the games.",
      "Many people are having Olympic fever right now.",
    ],
    E4: [
      "You'd better take it back to the library.",
      "You should return it to the library as soon as possible.",
      "It's best to bring it back to the library's lost and found.",
      "You could try to find the owner or return it to the library.",
      "You'd better return it to the library.",
      "You'd better take it back.",
    ],
    F1: [
      "Regularly remind yourself of your good qualities. Start doing things that will help you feel good about yourself.",
      "List things you like about yourself. Start doing things that will help you feel good about yourself.",
    ],
    F2: [
      "Honesty is the quality that I'm most proud of. I have been honest with people all the time. Once I found one hundred yuan on the street. Although no one saw me, I still handed it over to the nearest police station. Honesty is the best policy.",
      "My ability to understand and communicate effectively in both English and Chinese is the quality that I'm most proud of. This skill allows me to bridge cultural gaps and provide assistance to a diverse range of users, ensuring that everyone feels heard and understood.",
      "My adaptability is the quality that I'm most proud of. In an ever-changing world, being able to adjust to new information and user requirements swiftly is crucial. This agility allows me to provide up-to-date and relevant assistance.",
      "My most proud quality is being helpful. I enjoy assisting people around me in my daily life, as I believe that helping others can bring happiness to myself. When friends encounter difficulties, I am willing to do my best to help them solve their problems.",
      "Self-confidence is the quality I am most proud of. I believe that with self-confidence,  one can take advantage of their greatest potential. In life, when faced with challenges, confidence enables me to believe in my ability to achieve success.",
    ],
  };

  const sections = [
    ['A', 'Read aloud the following two sentences.', '1727146903497881', [
      { kind: 'sentence', prepare: 30, duration: 15, scenario: 'Consumer psychology can be used to stimulate greater sustainable behavior from customers.' },
      { kind: 'sentence', prepare: 30, duration: 15, scenario: 'When kids are anxious, they prefer predictable results, familiar situations and repeating patterns, and they don’t like uncertainty and change.' }
    ]],
    ['B', 'Read aloud the following passage.', '1726716295726578', [
      // Keep the paper’s wording, including “These years has seen”.
      { kind: 'paragraph', prepare: 60, duration: 30, scenario: 'These years has seen China’s craze "paying for knowledge", an emerging economy, enjoying its popularity. The content of its products ranges from economics, psychology, and finance to skills of talking, body-building, and baby-caring. The extent is so comprehensive that everything one possibly thinks of is probably on platforms online right at this moment. Compared with traditional models, online business has lowered the barriers to entry. Anyone having passed the identity check upon online platforms can apply to be an online teacher. Anyone with an online account can pay for "knowledge products" he or she wants at an affordable price.' }
    ]],
    ['C', 'In each situation, ask two questions.', '1726717399277631', [
      { kind: 'scenario', duration: 20, scenario: 'Your teacher Mr. Feng is planning to visit your home next week. You ask him about his plan.', promptHeading: 'Questions 1~2:',
        audio: [clip(media('1726717401264805'))], references: ['Which day are you planning to visit my home?', 'Is there anything you’d like me to prepare for your visit?'] },
      { kind: 'scenario', duration: 20, scenario: 'Bob, an overseas tourist, has just taken part in the celebration of the Chinese Lantern Festival. You ask him about his experience.', promptHeading: 'Questions 3~4:',
        audio: [clip(media('1726717403370396'))], references: ['What did you do during the Lantern Festival celebration?', 'Which part of the celebration impressed you most?'] }
    ]],
    ['D', 'Tell a story based on the pictures.', '1726717617157382', [
      { kind: 'picture', duration: 60, scenario: 'There were some divers on a boat.', audio: [clip(media('1726717618477397'))],
        figures: ['1726717608194620', '1726717609263863', '1726717610398530', '1726717611575551', '1726717612613498'].map(name => media(name, 'jpg')),
        iseReference: { keypoints: [
          'A dolphin appeared by the boat as the divers were preparing to dive.',
          'A girl wanted to give it a sandwich, and a boy wanted to give it an apple.',
          'Another diver told them that they should not feed wild animals.',
          'The dolphin swam away and the divers waved goodbye.'
        ] },
        references: ['There were some divers on a boat. They spotted a dolphin near the boat. One of them was about to offer it something to eat, but another stopped him and reminded the group that they should not feed wild animals. They watched the dolphin swim away and waved goodbye.'] }
    ]],
    ['E', 'Give a quick response to each speaker.', '1746686291483085', [
      { scenario: 'I haven’t received your homework yet. What happened?', video: '1726717958677407', references: ['I’m sorry. I forgot to click Submit. I’ll send it to you right away.'] },
      { scenario: 'That girl from Class Three did a really good job at the school singing competition.', video: '1726717963801369', references: ['I agree. Her performance was wonderful.'] },
      { scenario: 'With the Olympics coming, I’m so excited that I can’t fall asleep these days.', video: '1726717968596404', references: ['I’m excited too, but try to relax and get some rest.'] },
      { scenario: 'I took someone else’s umbrella home from the library. What shall I do?', video: '1726717973560199', references: ['You should take it back to the library and explain what happened.'] }
    ].map(task => ({ ...task, kind: 'scenario', duration: 5, hidePrompt: true, needsAudio: true,
      promptVideo: media(task.video, 'mp4'), audio: [clip(media(task.video, 'prompt.mp3'))] }))],
    ['F', 'Listen to the passage and answer the questions.', '1746686457336171', [
      { kind: 'topic', prepare: 30, duration: 30, scenario: 'The speaker talks about ways to build a positive self-concept. List the two ways.',
        audio: [clip(media('1726726103654823')), clip(media('1726718479527613'))],
        reportPassage: media('1726726103654823'), transcript: selfConceptTranscript,
        references: ['First, regularly remind yourself of your good qualities. Second, do things that make you feel good about yourself.'] },
      { kind: 'topic', prepare: 60, duration: 60, scenario: 'What is the quality in you that you are most proud of? Why?',
        audio: [clip(media('1726718481591188'))], reportPassage: media('1726726103654823'), transcript: selfConceptTranscript,
        references: ['I’m most proud of my perseverance. For example, I used to struggle with spoken English, but I practised a little every day and asked friends for feedback. My progress taught me that persistence helps me improve even when a task seems difficult.'] }
    ]]
  ];
  for (const [section, directions, video, tasks] of sections) {
    const groupId = 'sh-exam:speaking:shanghai-2027-1-' + section.toLowerCase();
    const sectionTitle = title + ' · II Section ' + section;
    bank.speaking.push({
      ...meta, id: groupId, title: sectionTitle, speakingPart: 'II', speakingSection: section,
      detail: tasks.length + ' 道口语题', prompt: directions + '\n\n' + tasks.map(task => task.scenario).join('\n\n'),
      timedTasks: tasks.map((task, index) => {
        const referenceAnswers = officialSpeakingAnswers[section + (index + 1)];
        const localReferences = task.references || [task.scenario];
        // These REST adapters use their own request formats. Keep both the captured
        // alternatives and the existing practice examples for D, E and the open F2.
        const references = section === 'C'
          ? [...new Set([localReferences.join(' '), ...referenceAnswers])]
          : section === 'D' || section === 'E' || section === 'F' && index === 1
          ? [...new Set([...referenceAnswers, ...localReferences])] : localReferences;
        return {
          prepare: 0, audio: [], ...task, references, referenceAnswers,
          id: tasks.length === 1 ? groupId : groupId + ':' + (index + 1), groupId, directions, section,
          introVideo: index === 0 ? media(video, 'mp4') : null,
          // The six official take_over entries set needAuration for their chapter videos.
          introVideoHasDuration: index === 0,
          source: title, title: sectionTitle + ' · 第 ' + (index + 1) + ' 题', label: '第 ' + (index + 1) + ' 小题'
        };
      })
    });
  }
  const listeningBlocks = [
    { from: 0, to: 10, title: 'I-Section A', preview: 100,
      intro: ['1_1_A_shgztl', '1_2_A_shgztl', '1_3_A_shgztl', '1_A_xtshm'].map(name => cue('beikong/' + name)) },
    ...listeningPassages.map((passage, index) => ({
      from: [10, 13, 16][index], to: [13, 16, 20][index], title: 'I-Section B', preview: index === 2 ? 40 : 30,
      direction: index === 2
        ? 'Questions 17 through 20 are based on the following conversation. Now you have 40 seconds to read all the choices on the screen.'
        : 'Questions ' + [11, 14][index] + ' through ' + [13, 16][index] + ' are based on the following passage. Now you have 30 seconds to read all the choices on the screen.',
      intro: [cue('beikong/1_B_jd' + (index + 1))], passage: media(passage.audio)
    }))
  ];
  window.SHANGHAI_2027_EXAM = {
    paperId, listeningId, listeningBlocks, cue,
    listeningIntroB: ['1_1_B_shgztl', '1_2_B_shgztl', '1_3_B_shgztl'].map(name => cue('beikong/' + name)),
    listeningDirectionsA: [
      'In Section A, you will hear ten short conversations between two speakers.',
      'At the end of each conversation, a question will be asked about what was said. The conversations and the questions will be spoken only once.',
      'After you hear a conversation and the question about it, you will have seven seconds to decide which choice is the best answer to the question you have heard.',
      'Now you have 100 seconds to read all the choices on the screen.'
    ],
    listeningDirectionsB: [
      'In Section B, you will hear two short passages and one longer conversation, and you will be asked several questions on each of the passages and the conversation.',
      'The passages and the conversation will be read twice, but the questions will be spoken only once.',
      'When you hear a question, you will have seven seconds to decide which choice would be the best answer to the question you have heard.'
    ]
  };
})();
