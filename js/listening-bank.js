'use strict';

// Options: 2023 Shanghai autumn Gaokao original paper. Key and transcript:
// the annotated edition in the same archive, checked against the original paper.
const SHANGHAI_LISTENING_BANK = [{
  id: 'shanghai-listening-2023-autumn',
  format: 'shanghai-gaokao-listening-original',
  title: '2023 上海秋季高考英语听力',
  category: '上海秋考真题',
  detail: '配套考试录音 · 20 题 / 25 分',
  audioFile: 'img/listening/shanghai-2023-autumn.mp3',
  questions: [
    ['When does the postman come?', ['Every morning at 6:00.', 'Every Thursday afternoon.', 'Every day at 6:00 p.m.', 'Every Tuesday morning.']],
    ['What does the man have to prepare by himself?', ['Dishwasher.', 'Dryer.', 'Kitchen appliances.', 'His own lamps.']],
    ['What can we learn about the woman?', ['She can bear walking dogs.', 'Rabbits suit her lifestyle most.', 'She prefers rabbits to cats.', "She doesn't like cats."]],
    ['Why does the man make this phone call?', ['The music in the next room disturbed his rest.', 'The room he lives in is leaking water.', 'He wants the front desk staff to help him order takeout.', 'He encountered danger in his own room.']],
    ['What has the man decided to do?', ['Take some guitar lessons.', 'Go to France.', 'Spend more time at work.', 'Eat more chocolates.']],
    ['What does the man imply?', ['Reading a book is better than seeing a movie.', "Seeing a movie doesn't deserve the money.", 'Joining a book club is economical.', "It's never too late to read books."]],
    ['What does the man suggest the woman do?', ['Eat more natural food.', 'Eat more packaged food.', 'Eat less vegetable sticks.', 'Eat more chips.']],
    ['What does the woman imply?', ["It's hot to have a spring outing now.", "It's strange to postpone the spring outing.", 'It is wise to postpone the spring outing.', 'It may be colder at the end of this month.']],
    ['What does the man mean?', ['They should have arrived an hour earlier.', "He doesn't enjoy the design of the fireworks.", 'The fireworks show started an hour later than planned.', 'The experience was far from satisfactory.']],
    ['What does the woman mean?', ['The man is worth the promotion.', "The man's work is finally recognized.", 'The man is the best fit for the position.', 'The man has been undervalued.']],
    ['Why was the kitchen located far away from other castle rooms and buildings?', ['To avoid fire accidents.', 'To avoid smoke and noise.', 'To accommodate more rubbish.', 'To make room for activities.']],
    ['What can be learned about the vegetables for meals in the castle?', ['They were usually stored underground to keep them fresh.', 'They were kept in refrigerators to prevent them going bad.', 'They were transported from the kitchen to save time.', 'They were picked fresh from the castle garden as needed.']],
    ['What is the talk mainly about?', ['Life in Europe.', 'The castle kitchen.', 'Food in the castle.', 'Developments of castles.']],
    ['Which of the following is a reason why digital advertising is growing into a big industry?', ['It is more economical and more efficient.', 'It is more popular and more effective.', 'It is more difficult and more valuable.', 'It is more complicated and more excellent.']],
    ['Which of the following will young viewers find most emotionally engaging?', ['Brand messages in online video ads.', 'Non-brand contents in online video ads.', 'Brand messages in TV ads.', 'Non-brand contents in TV ads.']],
    ['What is the talk mainly about?', ['The importance of brands.', 'A new e-book guide.', 'Digital advertising.', 'Strategies of advertising.']],
    ["According to the conversation, what is Jane's problem?", ['She is misunderstood by her friend.', "She isn't getting along well with her roommate.", 'She has trouble making new friends in new places.', "She doesn't want to be friends with Mary any more."]],
    ['What can be learned about Mary?', ["She doesn't like being friends with Jane.", 'She makes Jane feel bad on purpose.', 'She fails to do part of her duty.', 'She will surely change her behavior.']],
    ['Why does Jane choose not to talk to Mary about her thoughts?', ['She can still tolerate Mary.', "She doesn't think Mary will change.", 'She is afraid she will offend Mary.', 'She is afraid of losing this friend.']],
    ['What does the man suggest Jane do?', ['Forget about the trivial things.', 'Tell Mary through a third person.', 'Tell Mary directly about her feelings.', "Don't be friends with Mary any more."]]
  ].map(([question, options], index) => ({
    section: index < 10 ? 'A' : 'B',
    question,
    options,
    answer: 'BDCAACABDAADBBACBCDC'.charCodeAt(index) - 65,
    points: index < 10 ? 1 : 1.5
  })),
  audioSegments: [
    "M: Miss Wang, would you please tell me on which day the letters are delivered? And what time does the milkman call?\nW: Sure. The postman will be here every Thursday afternoon. The milk comes every morning at around six.",
    "M: So all the houses are equipped with a dishwasher and a dryer?\nW: Right! And also the kitchen appliances. But I'm afraid you are responsible for your own lamps.",
    "M: Why have you chosen a rabbit instead of, let's say, a dog or a cat as your pet?\nW: I can't stand walking dogs. Cats may suit my lifestyle more, but rabbits are my favorite.",
    "Reception: Reception, may I help you?\nLee: This is Lee in room 215. The people in the next room are playing music too loud and I can't sleep.",
    "Happy New Year, Ming Ming! Any good resolutions?\nI've registered for a guitar class. I'll take up French cooking, find a new job and no more chocolates.",
    "W: What do you think of joining a book club?\nM: If we join one, we can keep up with all the latest books. It isn't any more expensive than going to a movie.",
    "W: I'm putting on some weight. Should I go on a diet?\nM: You'd better eat more natural food rather than packaged food. Snack on vegetable sticks instead of chips.",
    "M: Doesn't it strike you as odd that our spring outing will be put off till the end of this month?\nW: Yes, it would be too hot then.",
    "W: How was the fireworks show last night?\nM: I really don't enjoy it. There was such a big crowd that we couldn't get very close, even though we got there an hour before it started.",
    "M: I'll be promoted to editor in chief, but I wonder whether I'm a good fit.\nW: Come on, you deserve it. Your work has been valued all these years.",
    "When people think of life in Europe hundreds of years ago, they often think of castles built of stones with huge towers. The kitchen, a very important place in a castle, was usually located a good distance away from other castle rooms and buildings, especially the great hall, which was a large room where people gathered for meals and other activities. This was because of the danger of fires. The kitchen staff needed to use fire for cooking. But since the kitchen was busy all day and every day, sometimes kitchen fires grew out of control, and could spread to other parts of the castle. Each kitchen also had a garden where vegetables were grown. Back then, food could not be kept in refrigerators like today. Some vegetables could be stored underground, but not for long, so most vegetables were picked fresh from the castle garden as they were needed. But of course, dinner in the castle consisted of many other things like bread, meat, and fish. So to prepare a full meal, many cooks were needed. The castle kitchen employed a whole team of people. Some of them made bread and others prepared desserts, or cooked meat dishes.",
    "Digital advertising is booming, and this year it has become a $72 billion industry. For the first time, more money has been spent on it than on TV ads. The explanation is simple: Online video ads are growing both in popularity for consumers and effectiveness for brands. To make video advertising easier for you, we published a new e-book, A Guide to Online Video Advertising, which features an in-depth look at the growing trends and the best opportunities for marketers. In general, people are watching more video than ever on their smartphones and tablets to consume content. Increasingly, consumers are turning their attention away from TV screens and towards digital brand messaging in the form of videos. Online video ads have proven to be more engaging than traditional TV buys, as viewers report heightened emotional response and a greater likelihood of taking action. In fact, young viewers show greater emotional engagement towards brand messages than non-branded content. This means that with brand messages, online video ads may produce a better emotional effect on the audience. So it is crucial for advertisers to develop a strategy for effectively and efficiently reaching audiences across multiple devices.",
    "M: Jane, it's already eight o'clock. Why are you still in the office?\nW: Oh, nothing. I just don't want to go back to my apartment yet.\nM: Uh-oh, what's wrong?\nW: Well, it's because of the girl I share my apartment with.\nM: You mean Mary, your friend since college?\nW: Yes, it's just some small things that make me feel bad. She forgets to close the fridge door after taking a cold drink. And she never cares to take the garbage out or fetch the mails.\nM: Well, if I were you, I would talk to Mary about what's bothering me.\nW: I can't do that. We've been friends for years.\nM: Are you afraid you will offend her or something?\nW: Yeah, perhaps. I still want to be friends with her.\nM: Better to get things out in the open. It's likely that she is just unaware of it. If you don't talk to her about how you feel, you could end up going your separate ways.\nW: I'll think about it."
  ].map((transcript, index) => ({ section: index < 10 ? 'A' : 'B', transcript }))
}];

