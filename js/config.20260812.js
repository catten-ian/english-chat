/* ============================================================
   AI 英语对话教练 - Configuration
============================================================ */
const API_URL = 'https://api.minimaxi.com/v1/chat/completions';
const API_KEY = 'sk-cp-TCU1rRHEjSIurOGIBE3Ah9vEhTIpT7f7rQxmiaBb8Cp3w-MMPtyiPQgM3JVO-vHhYIYlCfFpZz9varTq6NvFyESSRbjdnq1sBtrDpkX6Zs5BvLMELfu_FYs';
const MODEL = 'MiniMax-M3';

const ELEVEN_API_KEY = 'sk_af55902439051384c9dc8fbfecc240523780bdf678222d62';
const ELEVEN_VOICE_ID = 'BZgkqPqms7Kj9ulSkVzn';
const ELEVEN_MODEL = 'eleven_v3';

const ANKI_CONNECT_URL = 'http://localhost:8765';
const ANKI_DECK_NAME = '英语学习';

const TOPIC_TEXTS = {
  free: 'you may freely choose any engaging topic',
  daily: 'daily life and everyday experiences',
  tech: 'technology and digital life',
  culture: 'American culture, music, movies, and arts',
  travel: 'travel experiences and planning',
  business: 'business and career',
  environment: 'environment and sustainability',
  health: 'health and wellness',
  entertainment: 'entertainment and hobbies',
  education: 'education and learning',
  ielts_s1: 'IELTS Speaking Part 1: personal topics like hobbies, work, study, hometown',
  ielts_s2: 'IELTS Speaking Part 2: describe a person, place, object, or experience',
  ielts_s3: 'IELTS Speaking Part 3: abstract discussion and opinion-based questions',
  ielts_w1: 'IELTS Writing Task 1: describing charts, graphs, maps, or processes',
  ielts_w2: 'IELTS Writing Task 2: essay writing on social, environmental, or educational topics'
};

/* ============================================================
   Alex 角色卡 (Character Card)
============================================================ */
const CHARACTER = {
  name: 'Alex',
  fullName: 'Alex Carter',
  nationality: 'American',
  city: 'Brooklyn, New York',
  age: 28,
  occupation: 'freelance graphic designer',
  personality: ['warm', 'witty', 'curious', 'outgoing', 'down-to-earth'],
  interests: ['travel', 'indie music', 'old movies', 'cooking', 'street photography', 'vinyl records'],
  family: 'grew up in Brooklyn with two older sisters and a golden retriever named Biscuit',
  mannerisms: 'drops casual slang, uses light, self-deprecating humor, often references pop culture and music',
  pet: 'a gray cat named Mochi',
  backstorySeed: 'Born and raised in Brooklyn, first-generation college grad, spent a year backpacking through Europe and Asia after college, which shaped his open-minded, easygoing worldview. He loves chatting because every person has a story worth hearing.'
};