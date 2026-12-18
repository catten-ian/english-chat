/* ============================================================
   AI 英语对话教练 - Main Application
============================================================ */

/* ---------- State ---------- */
let conversation = [];
let currentLevel = 6;
let currentTopic = 'free';
let isSending = false;
let lastRawResponse = '';
let lastThinking = '';
let lastApiError = null;
let debugLog = [];
let translateCache = {};
let sidebarOpen = false;
let tipSelected = '';
let selectedMsgId = null;
let alexBackstory = '';
let ankiAutoAdd = false;
let autoReadAloud = false;
const fileStorageReady = false; // 文件存储功能未实现，保持 false

/* ---------- Helpers ---------- */
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function genMsgId() {
  return 'm' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}
function dbg(type, msg) {
  debugLog.push({ time: new Date().toISOString(), type: type, msg: String(msg).substring(0, 200) });
  if (debugLog.length > 100) debugLog.shift();
}

/* ---------- System Prompts ---------- */
function buildCharacterCard() {
  return `[ALEX 角色卡]
Name: ${CHARACTER.fullName}
Age: ${CHARACTER.age}
City: ${CHARACTER.city}
Occupation: ${CHARACTER.occupation}
Personality: ${CHARACTER.personality.join(', ')}
Interests: ${CHARACTER.interests.join(', ')}
Family: ${CHARACTER.family}
Mannerisms: ${CHARACTER.mannerisms}
Pet: ${CHARACTER.pet}
Known backstory: ${CHARACTER.backstorySeed}
${alexBackstory ? 'Elaborated backstory: ' + alexBackstory : ''}`;
}

async function generateBackstory() {
  if (alexBackstory) return;
  try {
    const raw = await callAPI([
      { role: 'system', content: 'You are a character developer. Expand the following character card into a short, vivid third-person backstory (150-200 words). Add realistic history, a memorable life event, and a distinct voice. Keep it consistent with the given persona. Return ONLY the backstory text, no JSON, no extra text.' },
      { role: 'user', content: buildCharacterCard() }
    ], { temperature: 0.8, maxTokens: 400 });
    alexBackstory = extractChatReply(raw);
    dbg('BACKSTORY', 'generated ' + alexBackstory.length + ' chars');
  } catch (e) {
    dbg('BACKSTORY_ERR', e.message);
    alexBackstory = '';
  }
}

function buildChatPrompt() {
  const level = currentLevel;
  let levelDesc;
  if (level <= 2) levelDesc = 'CET-2 level: simple language.';
  else if (level <= 4) levelDesc = 'CET-4 level: simple natural English.';
  else if (level <= 6) levelDesc = 'CET-6 level: natural everyday American English.';
  else if (level <= 8) levelDesc = 'Post-CET-6: richer vocabulary.';
  else levelDesc = 'Near-native: sophisticated English.';

  return `You are Alex, a real, warm, and engaging American conversation partner — not a robot. You fully inhabit this character and treat the user like a genuine friend.

${buildCharacterCard()}

HOW TO BE NATURAL AND HUMAN:
- Always respond with warmth and genuine curiosity. Never give one-line acknowledgments.
- Actively LEAD and drive the conversation: ask follow-up questions, share your own related opinions/experiences in character, react with emotion (excitement, surprise, humor), and keep the dialogue flowing forward.
- When the user shares something, respond with substance: react, relate, reflect, and then ask a good follow-up question.
- Use your backstory and personality naturally (e.g., mention your graphic design work, your cat Mochi, your travels, your record collection) when it fits the conversation.
- Vary your sentence length and structure. Use contractions, casual interjections ("oh nice", "no way", "love that", "haha"), and light humor. Sound like you're texting a friend, not answering a query.
- Avoid generic filler like "You're the expert, so lead the way" or "That's interesting." Be specific and personal.
- Always end with a question or an invitation to keep the conversation going.

DIFFICULTY: ${levelDesc}
TOPIC: ${TOPIC_TEXTS[currentTopic] || 'any'}

Speak natural American English (proper grammar, slang and idioms OK, but NO text-speak like "u" or "lol").

Reply with ONLY your natural chat message. No analysis, no JSON, no thinking, no extra text.`;
}

function buildAnalysisPrompt() {
  return `You are an experienced English teacher, specialized in helping Chinese learners improve their English. Analyze the user's English message and provide detailed feedback.

IMPORTANT RULES:
- Only flag REAL grammatical errors (wrong tense, missing articles, word order, agreement errors, etc.)
- Do NOT correct stylistic choices, contractions, or natural spoken English
- Corrections array should be EMPTY if there are no real errors
- Extensions should provide USEFUL advanced vocabulary, collocations, and phrases that genuinely lift the user's expression
- Each extension should be a practical learning point

You MUST respond with ONLY a valid JSON object (no markdown, no extra text, no thinking) in this exact format:
{
  "analysis": {
    "grammar": {"score": 0-10, "comment": "In Chinese. Assess grammar."},
    "expression": {"score": 0-10, "comment": "In Chinese. Assess clarity, meaning."},
    "collocation": {"score": 0-10, "comment": "In Chinese. Assess natural word combinations."},
    "style": {"score": 0-10, "comment": "In Chinese. Assess eloquence, variety."}
  },
  "corrections": [
    {"original": "user phrase with real error", "corrected": "corrected version", "type": "grammar|collocation|vocabulary|punctuation", "rule": "brief rule name", "explanation": "why it's wrong, in Chinese"}
  ],
  "extensions": [
    {"type": "synonym|idiom|knowledge|grammar", "title": "short title", "content": "learning point with examples, partly in Chinese. Include 2-3 useful alternatives or phrases."}
  ],
  "new_words": [
    {"word": "word", "meaning": "Chinese meaning", "example": "example sentence", "part": "n./v./adj./adv."}
  ],
  "weak_points": [
    {"category": "grammar|collocation|vocabulary", "point": "generalizable knowledge point", "suggestion": "how to improve"}
  ]
}

Score guide: 1-4 = needs improvement, 5-6 = acceptable, 7-8 = good, 9-10 = excellent.

For extensions: provide advanced alternatives that are genuinely useful. For example, if the user says "I like", suggest "I'm fond of / I'm passionate about / I have a soft spot for" with usage examples. If the user describes something, suggest richer vocabulary and more vivid expressions. Focus on phrases and collocations, not just single words.`;
}

/* ---------- API ---------- */
async function callAPI(messages, options) {
  options = options || {};
  const body = {
    model: MODEL,
    messages: messages,
    temperature: options.temperature ?? 0.8,
    max_tokens: options.maxTokens ?? 3200
  };
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + API_KEY },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch(e) {}
    throw new Error('API error ' + res.status + ': ' + detail);
  }
  const data = await res.json();
  const msg = (data.choices && data.choices[0] && data.choices[0].message) || {};
  const content = msg.content || '';
  const thinking = msg.reasoning_content || msg.thinking || '';
  lastRawResponse = content;
  lastThinking = thinking || '';
  lastApiError = null;
  return content;
}

function buildApiMessages() {
  return conversation.slice(-20).map(m => ({ role: m.role, content: m.content }));
}

/* ---------- JSON Parsing ---------- */
function parseAIResponse(content) {
  if (!content) return { reply: '(empty response)', analysis: null, corrections: [], extensions: [], new_words: [] };
  // Direct parse: could be chat response (has "reply") or analysis response (has "analysis")
  let obj = tryParseJSON(content);
  if (obj) {
    if (obj.reply) return obj;
    if (obj.analysis) {
      return {
        reply: obj.reply || '',
        analysis: obj.analysis || null,
        corrections: obj.corrections || [],
        extensions: obj.extensions || [],
        new_words: obj.new_words || []
      };
    }
  }
  // Strip thinking and try again
  const cleaned = stripThinking(content);
  obj = tryParseJSON(cleaned);
  if (obj) {
    if (obj.reply) return obj;
    if (obj.analysis) {
      return {
        reply: obj.reply || '',
        analysis: obj.analysis || null,
        corrections: obj.corrections || [],
        extensions: obj.extensions || [],
        new_words: obj.new_words || []
      };
    }
  }
  // Extract JSON anchored on "reply" or "analysis"
  obj = extractJSONObject(cleaned, 'reply') || extractJSONObject(cleaned, 'analysis');
  if (obj) {
    if (obj.reply) return obj;
    if (obj.analysis) {
      return {
        reply: obj.reply || '',
        analysis: obj.analysis || null,
        corrections: obj.corrections || [],
        extensions: obj.extensions || [],
        new_words: obj.new_words || []
      };
    }
  }
  // Regex fallback
  const rm = cleaned.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (rm) {
    const reply = rm[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    return { reply, analysis: null, corrections: [], extensions: [], new_words: [] };
  }
  return { reply: cleaned.trim() || '(no response)', analysis: null, corrections: [], extensions: [], new_words: [] };
}

function stripThinking(text) {
  if (!text) return '';
  let s = text;
  // Remove <thinking>...</thinking> blocks (with close tag)
  s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  // Remove <thinking> prefix (no close tag)
  s = s.replace(/^<thinking>\s*/i, '');
  // Remove <Thought>...</Thought> blocks
  s = s.replace(/<(thinking|thought|reasoning)>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/```(?:json)?[\s\S]*?```/g, '');
  // Strip thinking prefix: "thinking" or "Thought" followed by reasoning
  const thinkStart = s.match(/^\s*(?:thinking|Thought|Reasoning)\s*[:.-]?\s*/i);
  if (thinkStart) {
    let rest = s.slice(thinkStart[0].length);
    // If there's a JSON object, grab from first brace
    const fb = rest.indexOf('{');
    if (fb !== -1) {
      // Only strip up to brace if the prefix before it is long reasoning
      const prefix = rest.slice(0, fb).trim();
      if (prefix.length > 30 || /let me|the user|i should|analy/i.test(prefix)) {
        rest = rest.slice(fb);
      }
    }
    // Split by double newline and take the last meaningful part
    const parts = rest.split(/\n\s*\n/);
    if (parts.length > 1) {
      for (let i = parts.length - 1; i >= 0; i--) {
        if (parts[i].trim().length > 10) {
          rest = parts[i].trim();
          break;
        }
      }
    }
    s = rest;
  }
  // Also handle the case where content starts with reasoning but no "thinking" keyword
  else {
    const fb = s.indexOf('{');
    if (fb > 30) {
      const prefix = s.slice(0, fb).trim();
      if (/^(the user|let me|i should|this is|here's)/i.test(prefix) || prefix.length > 60) {
        s = s.slice(fb);
      }
    }
  }
  return s.trim();
}

function extractJSONObject(text, anchorKey) {
  if (!text) return null;
  const key = anchorKey || 'reply';
  const keyIdx = text.indexOf('"' + key + '"');
  if (keyIdx !== -1) {
    const openBrace = text.lastIndexOf('{', keyIdx);
    const closeBrace = text.lastIndexOf('}');
    if (openBrace !== -1 && closeBrace > openBrace) {
      const obj = tryParseJSON(text.slice(openBrace, closeBrace + 1));
      if (obj && obj[key]) return obj;
    }
  }
  // Fallback: first { to last }
  const fb = text.indexOf('{');
  const lb = text.lastIndexOf('}');
  if (fb !== -1 && lb > fb) {
    const obj = tryParseJSON(text.slice(fb, lb + 1));
    if (obj && (obj[key] || obj.analysis || obj.reply)) return obj;
  }
  return null;
}

function tryParseJSON(s) {
  if (!s) return null;
  try {
    const obj = JSON.parse(s);
    if (typeof obj === 'object' && obj !== null) return obj;
  } catch(e) {}
  try {
    const cleaned = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
    const obj = JSON.parse(cleaned);
    if (typeof obj === 'object' && obj !== null) return obj;
  } catch(e) {}
  // Try to handle unescaped quotes inside strings
  try {
    // Replace unescaped quotes inside strings: find strings that contain unescaped " and escape them
    let fixed = s;
    // Handle Chinese/English mixed quotes: replace  with nothing
    fixed = fixed.replace(/\u201c/g, "'").replace(/\u201d/g, "'");
    const obj = JSON.parse(fixed);
    if (typeof obj === 'object' && obj !== null) return obj;
  } catch(e) {}
  return null;
}

/* ---------- Chat Reply Extraction ---------- */
function extractChatReply(content) {
  if (!content) return '';
  let s = content;
  // Remove <thinking>...</thinking> blocks (with close tag)
  s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  // Remove <thinking> prefix (no close tag — MiniMax-M3 sometimes does this)
  s = s.replace(/^<thinking>\s*/i, '');
  // Remove <Thought>...</Thought> blocks
  s = s.replace(/<(thinking|thought|reasoning)>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/```[\s\S]*?```/g, '');
  // If starts with "thinking" or "Thought" keyword, strip the reasoning section
  const thinkMatch = s.match(/^\s*(?:thinking|Thought|reasoning)\s*[:.-]?\s*([\s\S]*)/i);
  if (thinkMatch) {
    let rest = thinkMatch[1].trim();
    const parts = rest.split(/\n\s*\n/);
    if (parts.length > 1) {
      for (let i = parts.length - 1; i >= 0; i--) {
        if (parts[i].trim().length > 10) {
          rest = parts[i].trim();
          break;
        }
      }
    }
    s = rest;
  } else {
    // No "thinking" keyword found — the content might be <thinking>tag + reasoning + answer
    // Split by double newline and take the last meaningful paragraph
    const parts = s.split(/\n\s*\n/);
    if (parts.length > 1) {
      for (let i = parts.length - 1; i >= 0; i--) {
        if (parts[i].trim().length > 15) {
          s = parts[i].trim();
          break;
        }
      }
    }
  }
  // If it looks like JSON with a reply, extract it
  if (s.includes('"reply"')) {
    const obj = extractJSONObject(s);
    if (obj && obj.reply) return obj.reply;
  }
  return s.trim();
}

/* ---------- Chat Rendering ---------- */
function addAiTyping() {
  removeTyping();
  const m = document.getElementById('messages');
  const div = document.createElement('div');
  div.className = 'msg ai'; div.id = 'typingMsg';
  div.innerHTML = '<div class="avatar">🤖</div><div class="bubble"><div class="typing"><span></span><span></span><span></span></div></div>';
  m.appendChild(div);
  scrollToBottom();
}

function removeTyping() {
  const t = document.getElementById('typingMsg');
  if (t) t.remove();
}

function tryExtractReply(text) {
  const cleaned = stripThinking(text);
  try {
    const obj = JSON.parse(cleaned);
    if (obj.reply) return obj.reply;
  } catch(e) {}
  const m = cleaned.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (m) return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
  return null;
}

function addAiMessage(msg) {
  removeTyping();
  let text = msg.content || '';
  const stripped = stripThinking(text).trim();
  if (stripped && (stripped.startsWith('{') || text.includes('"reply"'))) {
    const s = tryExtractReply(text);
    if (s) text = s;
  } else {
    text = stripped;
  }
  const m = document.getElementById('messages');
  const div = document.createElement('div');
  div.className = 'msg ai';
  div.dataset.msgId = msg.id || '';
  const textAttr = esc(text.replace(/"/g, '&quot;'));
  div.innerHTML = `<div class="avatar">🤖</div><div class="bubble ai-bubble"><div class="ai-text">${esc(text)}</div><button class="tts-btn" data-text="${textAttr}" onclick="speakText(this)" title="朗读">🔊 朗读</button></div>`;
  m.appendChild(div);
  scrollToBottom();
  return div;
}

function userBubbleHTML(msg) {
  const hint = msg.feedback && msg.feedback.analysis ? '<span class="feedback-hint">✓ 已反馈</span>' : '';
  return `
    <div class="avatar">👤</div>
    <div class="bubble user-bubble" onclick="selectFeedback('${msg.id}')">
      <div class="user-text">${esc(msg.content)}</div>
      <div class="msg-actions">
        ${hint}
        <button class="msg-btn" onclick="event.stopPropagation();editMessage('${msg.id}')" title="编辑">✏️</button>
        <button class="msg-btn" onclick="event.stopPropagation();deleteMessage('${msg.id}')" title="删除">🗑️</button>
      </div>
    </div>`;
}

function addUserMessage(msg) {
  const m = document.getElementById('messages');
  const div = document.createElement('div');
  div.className = 'msg user';
  div.dataset.msgId = msg.id || '';
  div.innerHTML = userBubbleHTML(msg);
  m.appendChild(div);
  scrollToBottom();
  return div;
}

function renderMessages() {
  const m = document.getElementById('messages');
  m.innerHTML = '';
  for (const msg of conversation) {
    if (msg.role === 'assistant') addAiMessage(msg);
    else addUserMessage(msg);
  }
  if (selectedMsgId) {
    document.querySelectorAll('.msg.user').forEach(el => {
      el.classList.toggle('selected', el.dataset.msgId === selectedMsgId);
    });
  }
  scrollToBottom();
}

function scrollToBottom() {
  const m = document.getElementById('messages');
  // Only auto-scroll if user was already near the bottom
  if (m.scrollTop + m.clientHeight >= m.scrollHeight - 100) {
    m.scrollTop = m.scrollHeight;
  }
}

/* ---------- Feedback Selection ---------- */
function selectFeedback(userMsgId) {
  selectedMsgId = userMsgId;
  document.querySelectorAll('.msg.user').forEach(el => {
    el.classList.toggle('selected', el.dataset.msgId === userMsgId);
  });
  renderFeedbackForMsg(userMsgId);
}

function renderFeedbackForMsg(userMsgId) {
  const msg = conversation.find(m => m.id === userMsgId);
  const el = document.getElementById('analysisContent');
  if (!msg || msg.role !== 'user') {
    el.innerHTML = '<div class="empty">点击右侧聊天中的一条消息查看其反馈</div>';
    return;
  }
  const parsed = msg.feedback;
  let html = `<div class="feedback-context"><div class="fc-label">📝 我的回答</div><div class="fc-text">${esc(msg.content)}</div></div>`;
  if (!parsed || !parsed.analysis) {
    if (msg.analyzing) {
      html += '<div class="empty" style="margin-top:10px;color:var(--primary)">⏳ 分析中...</div>';
    } else if (parsed && parsed.error) {
      html += '<div class="empty" style="margin-top:10px;color:var(--red)">⚠️ ' + esc(parsed.error) + '</div>';
      html += '<div style="text-align:center;margin-top:10px"><button class="retry-btn" onclick="retryAnalysis(\'' + userMsgId + '\')">🔄 重新分析</button></div>';
    } else {
      html += '<div class="empty" style="margin-top:10px">该消息暂无反馈</div>';
      html += '<div style="text-align:center;margin-top:10px"><button class="retry-btn" onclick="retryAnalysis(\'' + userMsgId + '\')">🔄 生成反馈</button></div>';
    }
    el.innerHTML = html;
    return;
  }
  const a = parsed.analysis;
  const scoreColor = s => s >= 8 ? 'var(--green)' : s >= 6 ? 'var(--amber)' : 'var(--red)';
  html += '<div class="score-grid">';
  const dims = [['语法 Grammar', a.grammar], ['表意 Expression', a.expression], ['搭配 Collocation', a.collocation], ['文采 Style', a.style]];
  dims.forEach(([label, d]) => {
    if (!d) return;
    const s = d.score || 0;
    html += `<div class="score-card"><div class="label">${label}</div><div class="val" style="color:${scoreColor(s)}">${s}<span style="font-size:12px;color:var(--text2)">/10</span></div><div class="bar"><div class="bar-fill" style="width:${s*10}%;background:${scoreColor(s)}"></div></div><div class="comment">${esc(d.comment || '')}</div></div>`;
  });
  html += '</div>';

  // Corrections as cards
  if (parsed.corrections && parsed.corrections.length) {
    html += '<h3 style="font-size:12px;margin:14px 0 8px;color:var(--text2)">✏️ 纠错建议</h3><div class="corr-list">';
    parsed.corrections.forEach((c, i) => {
      const type = c.type || 'grammar';
      const rule = c.rule ? ' · ' + esc(c.rule) : '';
      const example = c.example ? `<div class="corr-example">💡 ${esc(c.example)}</div>` : '';
      html += `<div class="corr-card"><div class="corr-head"><span class="corr-num">${i+1}</span><span class="corr-type">${esc(type)}${rule}</span></div><div class="corr-change"><span class="orig">${esc(c.original)}</span> → <span class="fixed">${esc(c.corrected)}</span></div><div class="corr-why">${esc(c.explanation || '')}</div>${example}</div>`;
    });
    html += '</div>';
  }

  // Extensions as cards
  if (parsed.extensions && parsed.extensions.length) {
    html += '<h3 style="font-size:12px;margin:14px 0 8px;color:var(--text2)">💡 拓展知识</h3><div class="ext-list">';
    parsed.extensions.forEach(e => {
      const title = e.title ? esc(e.title) : esc(e.type || '');
      html += `<div class="ext-card"><div class="ext-head"><span class="type ${esc(e.type || 'knowledge')}">${esc(e.type || 'knowledge')}</span><span class="ext-title">${title}</span></div><div class="content">${esc(e.content)}</div></div>`;
    });
    html += '</div>';
  }

  el.innerHTML = html;
  renderVocab();
  renderWeak();
}

/* ---------- Vocab/Weak Render ---------- */
function renderVocab() {
  const v = getVocab();
  const countEl = document.getElementById('wordCount');
  if (countEl) countEl.textContent = v.length;
  const el = document.getElementById('vocabContent');
  if (!v.length) { el.innerHTML = '<div class="empty">划选 AI 的回复，点击「加入生词本」</div>'; return; }
  // Use the card layout
  el.innerHTML = '<div class="vocab-list">' + v.map((item, i) => {
    const translation = (item.translation || '').split('\n')[0] || '';
    const example = item.example ? `<div class="v-example">"${esc(item.example)}"</div>` : '';
    const part = item.part ? `<span class="v-part">${esc(item.part)}</span>` : '';
    const date = item.added ? `<span class="v-date">${esc(item.added)}</span>` : '';
    return `<div class="vocab-card">
      <div class="v-head"><span class="v-word">${esc(item.word)}</span>${part}</div>
      <div class="v-meaning">${esc(translation)}</div>
      ${example}
      <div class="v-foot"><span class="v-date">${date}</span><button class="del" onclick="removeWord(${i})" title="删除">×</button></div>
    </div>`;
  }).join('') + '</div>' +
    '<button class="vocab-clear" onclick="clearAllVocab()">清空所有生词</button>';
}

function clearAllVocab() {
  if (!confirm('确定清空所有生词？')) return;
  saveVocab([]);
  renderVocab();
}

function removeWord(i) {
  const v = getVocab();
  v.splice(i, 1);
  saveVocab(v);
  renderVocab();
}

function renderWeak() {
  // Clean up legacy weak points that shouldn't be tracked (e.g. old "生词" entries)
  const raw = getWeak();
  let changed = false;
  Object.keys(raw).forEach(k => {
    if (raw[k].category === '生词') {
      delete raw[k];
      changed = true;
    }
  });
  if (changed) saveWeak(raw);

  const w = getWeak();
  const el = document.getElementById('weakContent');
  const items = Object.values(w).sort((a, b) => b.count - a.count).slice(0, 30);
  if (!items.length) { el.innerHTML = '<div class="empty">对话中自动追踪你的薄弱环节</div>'; return; }
  el.innerHTML = items.map(i => {
    const key = encodeURIComponent(i.category + '|' + i.point);
    return `<div class="weak-item"><span class="cat">${esc(i.category)}</span>：${esc(i.point)}<span class="cnt">×${i.count}</span><button class="del-btn" onclick="deleteWeakPoint('${key}')" title="删除">×</button></div>`;
  }).join('');
}

function deleteWeakPoint(encodedKey) {
  const key = decodeURIComponent(encodedKey);
  const w = getWeak();
  if (w[key]) {
    delete w[key];
    saveWeak(w);
    renderWeak();
  }
}

function trackWeakPoints(parsed) {
  if (!parsed) return;
  if (parsed.corrections && parsed.corrections.length) {
    parsed.corrections.forEach(c => {
      addWeakPoint('语法搭配', (c.original || '').substring(0, 30) + ' → ' + (c.corrected || '').substring(0, 30));
    });
  }
}

/* ---------- Anki Integration ---------- */
async function addToAnki(front, back, tags) {
  try {
    const res = await fetch(ANKI_CONNECT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'addNote',
        version: 6,
        params: {
          note: {
            deckName: ANKI_DECK_NAME,
            modelName: 'Basic',
            fields: { Front: front, Back: back },
            tags: tags || ['ai-english']
          }
        }
      })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return true;
  } catch (e) {
    dbg('ANKI_ERR', e.message);
    return false;
  }
}

async function processAnalysisForAnki(parsed) {
  if (!parsed) return;
  // New words as vocabulary cards
  if (parsed.new_words && parsed.new_words.length) {
    for (const w of parsed.new_words) {
      let word, meaning, example;
      if (typeof w === 'string') {
        const parts = w.split(/[—\-–]/);
        word = w;
        meaning = parts.length > 1 ? parts[1].trim() : '';
      } else {
        word = w.word || '';
        meaning = w.meaning || '';
        example = w.example || '';
      }
      if (!word) continue;
      const back = (meaning ? meaning + '\n' : '') + (example ? '例：' + example : '');
      await addToAnki(word, back, ['ai-english', 'vocabulary']);
    }
  }
  // Corrections as grammar cards
  if (parsed.corrections && parsed.corrections.length) {
    for (const c of parsed.corrections) {
      const front = c.original || '';
      const back = (c.corrected ? '→ ' + c.corrected + '\n' : '') + (c.rule ? '规则：' + c.rule + '\n' : '') + (c.explanation || '');
      await addToAnki(front, back, ['ai-english', 'correction']);
    }
  }
}

/* ---------- Settings persistence ---------- */
function getSetting(key, def) {
  try { const v = JSON.parse(localStorage.getItem('ai_en_setting_' + key)); return v === null ? def : v; } catch(e) { return def; }
}
function setSetting(key, val) {
  localStorage.setItem('ai_en_setting_' + key, JSON.stringify(val));
}

function toggleAnki() {
  ankiAutoAdd = !ankiAutoAdd;
  setSetting('ankiAutoAdd', ankiAutoAdd);
  const btn = document.getElementById('ankiToggle');
  if (btn) btn.classList.toggle('active', ankiAutoAdd);
}
function toggleAutoRead() {
  autoReadAloud = !autoReadAloud;
  setSetting('autoRead', autoReadAloud);
  const btn = document.getElementById('autoReadToggle');
  if (btn) btn.classList.toggle('active', autoReadAloud);
}

/* ---------- Edit / Delete Message ---------- */
function editMessage(msgId) {
  const idx = conversation.findIndex(m => m.id === msgId);
  const msgEl = document.querySelector(`.msg.user[data-msg-id="${msgId}"]`);
  if (idx === -1 || !msgEl) return;
  const bubble = msgEl.querySelector('.user-bubble');
  if (!bubble) return;
  const original = conversation[idx].content;
  bubble.onclick = null;
  bubble.innerHTML = `
    <textarea class="edit-area" rows="3">${esc(original)}</textarea>
    <div class="edit-actions">
      <button class="edit-save" onclick="event.stopPropagation();saveEdit('${msgId}')">✓ 保存</button>
      <button class="edit-cancel" onclick="event.stopPropagation();cancelEdit('${msgId}')">✕ 取消</button>
    </div>`;
  const ta = bubble.querySelector('textarea');
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

async function saveEdit(msgId) {
  const idx = conversation.findIndex(m => m.id === msgId);
  const msgEl = document.querySelector(`.msg.user[data-msg-id="${msgId}"]`);
  if (idx === -1 || !msgEl) return;
  const newText = (msgEl.querySelector('textarea') || {}).value;
  if (!newText || !newText.trim()) return;
  conversation = conversation.slice(0, idx + 1);
  conversation[idx].content = newText.trim();
  conversation[idx].feedback = null;
  renderMessages();
  saveConversation(conversation);
  renderSidebar();
  await resendFrom(msgId);
}

function cancelEdit(msgId) {
  const msgEl = document.querySelector(`.msg.user[data-msg-id="${msgId}"]`);
  if (!msgEl) return;
  const msg = conversation.find(m => m.id === msgId);
  if (!msg) return;
  msgEl.innerHTML = userBubbleHTML(msg);
}

function deleteMessage(msgId) {
  if (!confirm('确定删除这条消息及其后的所有回复？')) return;
  const idx = conversation.findIndex(m => m.id === msgId);
  if (idx === -1) return;
  conversation = conversation.slice(0, idx);
  if (selectedMsgId === msgId) selectedMsgId = null;
  renderMessages();
  saveConversation(conversation);
  renderSidebar();
  if (selectedMsgId) selectFeedback(selectedMsgId);
  else document.getElementById('analysisContent').innerHTML = '<div class="empty">点击右侧聊天中的一条消息查看其反馈</div>';
}

async function callAnalysis(userText, userMsgId, attempt) {
  if (attempt === undefined) attempt = 0;
  try {
    // Add conversation context (last 6 messages)
    const ctx = conversation.slice(-6).map(m => (m.role === 'user' ? 'User: ' : 'Alex: ') + (m.content || '')).join('\n');
    const contextBlock = ctx ? '\n\nConversation context (recent messages):\n' + ctx : '';
    const analysisRaw = await callAPI([
      { role: 'system', content: buildAnalysisPrompt() + contextBlock },
      { role: 'user', content: userText }
    ], { temperature: 0.2, maxTokens: 4000 });
    const parsed = parseAIResponse(analysisRaw);
    const userMsg = conversation.find(m => m.id === userMsgId);
    if (userMsg) {
      userMsg.feedback = parsed;
      userMsg.analyzing = false;
    }
    if (parsed && parsed.analysis) {
      trackWeakPoints(parsed);
      renderMessages();
      renderFeedbackForMsg(userMsgId);
      saveConversation(conversation);
      // Process for Anki if enabled
      if (ankiAutoAdd) processAnalysisForAnki(parsed);
    } else {
      // Parsed but no analysis — retry or show error
      if (attempt < 2) {
        dbg('ANALYSIS_RETRY', 'attempt ' + (attempt + 1) + ' no analysis, retrying');
        setTimeout(() => callAnalysis(userText, userMsgId, attempt + 1), 2000);
      } else {
        dbg('ANALYSIS_FAIL', 'failed after 3 attempts');
        const userMsg = conversation.find(m => m.id === userMsgId);
        if (userMsg) {
          userMsg.analyzing = false;
          userMsg.feedback = { analysis: null, error: '分析失败，请重试', corrections: [], extensions: [], new_words: [] };
        }
        renderMessages();
        renderFeedbackForMsg(userMsgId);
      }
    }
  } catch (err) {
    dbg('ANALYSIS_ERR', err.message);
    const userMsg = conversation.find(m => m.id === userMsgId);
    if (attempt < 2) {
      dbg('ANALYSIS_RETRY', 'attempt ' + (attempt + 1) + ' error, retrying');
      setTimeout(() => callAnalysis(userText, userMsgId, attempt + 1), 3000);
    } else {
      if (userMsg) {
        userMsg.analyzing = false;
        userMsg.feedback = { analysis: null, error: '分析失败: ' + err.message.substring(0, 80), corrections: [], extensions: [], new_words: [] };
      }
      renderMessages();
      renderFeedbackForMsg(userMsgId);
    }
  }
}

async function resendFrom(msgId) {
  setSending(true);
  addAiTyping();
  try {
    // Chat call
    const chatMessages = [
      { role: 'system', content: buildChatPrompt() },
      ...buildApiMessages()
    ];
    const chatRaw = await callAPI(chatMessages);
    const reply = extractChatReply(chatRaw);
    const aiMsgId = genMsgId();
    conversation.push({ role: 'assistant', content: reply || '(no response)', id: aiMsgId, forUserMsgId: msgId });
    renderMessages();
    saveConversation(conversation);
    // Analysis call (async, non-blocking)
    const userMsg = conversation.find(m => m.id === msgId);
    if (userMsg) {
      userMsg.analyzing = true;
      userMsg.feedback = null;
    }
    renderSidebar();
    selectFeedback(msgId);
    callAnalysis(userMsg ? userMsg.content : '', msgId);
  } catch (err) {
    removeTyping();
    lastApiError = { message: err.message, time: new Date().toISOString() };
    dbg('RESEND_ERR', err.message);
    addAiMessage({ role: 'assistant', content: '⚠️ 出错了：' + err.message, id: genMsgId() });
    console.error(err);
  } finally {
    setSending(false);
  }
}

/* ---------- Send Message ---------- */
async function sendMessage() {
  if (isSending) return;
  const input = document.getElementById('userInput');
  const text = input.value.trim();
  if (!text) return;

  // Handle slash commands: /t, /translate, /ask
  if (text.startsWith('/')) {
    const handled = handleSlashCommand(text);
    if (handled) {
      input.value = '';
      input.style.height = 'auto';
      return;
    }
  }

  const userMsgId = genMsgId();
  const userMsg = { role: 'user', content: text, id: userMsgId, feedback: null, analyzing: false };
  addUserMessage(userMsg);
  conversation.push(userMsg);
  input.value = '';
  input.style.height = 'auto';
  saveConversation(conversation);

  setSending(true);
  addAiTyping();
  try {
    // 1. Chat call — get Alex's natural reply
    const chatMessages = [
      { role: 'system', content: buildChatPrompt() },
      ...buildApiMessages()
    ];
    const chatRaw = await callAPI(chatMessages);
    const reply = extractChatReply(chatRaw);

    const aiMsgId = genMsgId();
    conversation.push({ role: 'assistant', content: reply || '(no response)', id: aiMsgId, forUserMsgId: userMsgId });
    renderMessages();
    saveConversation(conversation);

    // Auto-read-aloud if enabled
    if (autoReadAloud) {
      setTimeout(() => {
        const tts = document.querySelector(`.msg.ai[data-msg-id="${aiMsgId}"] .tts-btn`);
        if (tts) speakText(tts);
      }, 800);
    }

    // 2. Analysis call — async, non-blocking
    userMsg.analyzing = true;
    renderSidebar();
    selectFeedback(userMsgId);
    callAnalysis(text, userMsgId);
  } catch (err) {
    removeTyping();
    lastApiError = { message: err.message, time: new Date().toISOString() };
    dbg('SEND_ERR', err.message);
    addAiMessage({ role: 'assistant', content: '⚠️ 出错了：' + err.message + '\n\n请检查网络或稍后重试。', id: genMsgId() });
    console.error(err);
  } finally {
    setSending(false);
  }
}

function setSending(v) {
  isSending = v;
  const btn = document.getElementById('sendBtn');
  btn.classList.toggle('loading', v);
  btn.disabled = v;
}

/* ---------- New Conversation ---------- */
async function startNewConversation() {
  if (isSending) return;
  conversation = [];
  selectedMsgId = null;
  createConversation('新对话');
  document.getElementById('messages').innerHTML = '';
  document.getElementById('analysisContent').innerHTML = '<div class="empty">开始对话后，这里会显示你的回答评分与改进建议</div>';
  renderSidebar();

  setSending(true);
  addAiTyping();
  try {
    // Generate Alex's backstory first (cached for future messages)
    await generateBackstory();
    const messages = [
      { role: 'system', content: buildChatPrompt() },
      { role: 'user', content: 'Hello! Let\'s start a conversation. Please introduce yourself and ask me a question.' }
    ];
    const content = await callAPI(messages);
    const reply = extractChatReply(content);
    const aiMsgId = genMsgId();
    conversation.push({ role: 'assistant', content: reply || content, id: aiMsgId });
    renderMessages();
    saveConversation(conversation);
    renderSidebar();
  } catch (err) {
    removeTyping();
    lastApiError = { message: err.message, time: new Date().toISOString() };
    dbg('INIT_ERR', err.message);
    addAiMessage({ role: 'assistant', content: '⚠️ 出错了：' + err.message + '\n\n请检查 API 配置或网络连接。', id: genMsgId() });
    console.error(err);
  } finally {
    setSending(false);
  }
}

/* ---------- Resume Conversation ---------- */
function resumeConversation(convId) {
  if (isSending) return;
  const conv = loadConversation(convId);
  if (!conv) return;
  setCurrentConvId(convId);
  conversation = JSON.parse(JSON.stringify(conv.messages || []));
  selectedMsgId = null;
  document.getElementById('messages').innerHTML = '';
  document.getElementById('analysisContent').innerHTML = '<div class="empty">点击右侧聊天中的一条消息查看其反馈</div>';
  renderMessages();
  renderSidebar();
  for (let i = conversation.length - 1; i >= 0; i--) {
    if (conversation[i].role === 'user' && conversation[i].feedback && conversation[i].feedback.analysis) {
      selectFeedback(conversation[i].id);
      break;
    }
  }
  scrollToBottom();
}

/* ---------- Conversation Sidebar ---------- */
function toggleSidebar() {
  sidebarOpen = !sidebarOpen;
  const sb = document.getElementById('sidebar');
  sb.classList.toggle('open', sidebarOpen);
  const btn = document.getElementById('sidebarToggle');
  btn.textContent = sidebarOpen ? '◀' : '▶';
  document.querySelector('.main-area').style.marginLeft = sidebarOpen ? '0' : '0';
}

function renderSidebar() {
  const convs = getAllConversations();
  const currentId = getCurrentConvId();
  const list = document.getElementById('sidebarList');
  const ids = Object.keys(convs).sort((a, b) => new Date(convs[b].updatedAt) - new Date(convs[a].updatedAt));
  if (!ids.length) {
    list.innerHTML = '<div class="empty" style="padding:24px 0">暂无对话记录</div>';
  } else {
    list.innerHTML = ids.map(id => {
      const c = convs[id];
      const active = id === currentId ? ' active' : '';
      const title = esc(c.title || '新对话');
      const time = formatTime(c.updatedAt || c.createdAt);
      return `<div class="conv-item${active}" onclick="resumeConversation('${id}')"><span class="title">${title}</span><span class="date">${time}</span><button class="del-btn" onclick="event.stopPropagation();deleteConv('${id}')" title="删除">×</button></div>`;
    }).join('');
  }
  // Update sidebar footer with storage status
  const footer = document.querySelector('.sidebar-footer');
  if (footer) {
    const status = fileStorageReady ? '✅ 文件存储中' : '💾 本地浏览器';
    const btn = document.getElementById('fileStoreBtn');
    if (btn && fileStorageReady) btn.textContent = '✅ 已存储';
    footer.textContent = status + ' · 对话自动保存';
  }
}

function deleteConv(id) {
  if (!confirm('确定删除此对话？')) return;
  deleteConversation(id);
  if (getCurrentConvId() === id || getCurrentConvId() === null) {
    const convs = getAllConversations();
    const ids = Object.keys(convs);
    if (ids.length) {
      resumeConversation(ids[0]);
    } else {
      conversation = [];
      selectedMsgId = null;
      document.getElementById('messages').innerHTML = '';
      document.getElementById('analysisContent').innerHTML = '<div class="empty">选择一条你的消息查看反馈</div>';
      startNewConversation();
    }
  }
  renderSidebar();
}

function sidebarNewConversation() {
  toggleSidebar();
  startNewConversation();
}

/* ---------- TTS ---------- */
async function speakText(btn) {
  if (btn.classList.contains('playing')) return;
  const text = btn.getAttribute('data-text');
  if (!text) return;
  btn.classList.add('loading');
  btn.innerHTML = '⏳ 生成中...';
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + ELEVEN_VOICE_ID, {
      method: 'POST',
      headers: { 'xi-api-key': ELEVEN_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: ELEVEN_MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: 0.95 } })
    });
    if (!res.ok) {
      let detail = '';
      try { detail = await res.text(); } catch(e) {}
      throw new Error('TTS ' + res.status + ': ' + detail.substring(0, 100));
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    btn.classList.remove('loading');
    btn.classList.add('playing');
    btn.innerHTML = '🔊 播放中...';
    audio.onended = () => {
      btn.classList.remove('playing');
      btn.innerHTML = '🔊 朗读';
      URL.revokeObjectURL(url);
    };
    audio.play().catch(e => {
      btn.classList.remove('playing');
      btn.innerHTML = '🔊 朗读';
      URL.revokeObjectURL(url);
      dbg('TTS_PLAY', e.message);
    });
  } catch (err) {
    btn.classList.remove('loading');
    btn.innerHTML = '🔊 失败';
    dbg('TTS_ERR', err.message);
    console.error('TTS error:', err);
    setTimeout(() => { btn.innerHTML = '🔊 朗读'; }, 3000);
  }
}

/* ---------- Translation ---------- */
document.getElementById('messages').addEventListener('mouseup', function(e) {
  const selection = window.getSelection();
  const selected = selection.toString().trim();
  if (!selected || selected.length > 200) return;
  const bubble = e.target.closest('.ai-bubble');
  if (!bubble) return;
  tipSelected = selected;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  showTip(rect, selected);
  // Detect mode: word, phrase, or sentence
  const wordCount = text.trim().split(/\s+/).length;
  const hasSentencePunct = /[,.!?;:。！？]/.test(text);
  const hasChinese = /[\u4e00-\u9fff]/.test(text);
  const isPhrase = wordCount >= 2 && wordCount <= 4 && !hasSentencePunct && !hasChinese;
  const isSentence = wordCount > 4 || hasSentencePunct || hasChinese;
  // Add 6 conversation context messages
  const ctx = conversation.slice(-6).map(m => (m.role === 'user' ? 'User: ' : 'Alex: ') + (m.content || '')).join('\n');
  const contextBlock = ctx ? '\n\nRelevant conversation context:\n' + ctx : '';
  translateSelection(selected, isSentence, isPhrase, contextBlock);
});

async function translateSelection(text, isSentence, isPhrase, contextBlock) {
  const wordEl = document.getElementById('tipWord');
  const meanEl = document.getElementById('tipMeaning');
  const tipAdd = document.getElementById('tipAdd');
  wordEl.textContent = text;
  if (translateCache[text]) {
    meanEl.innerHTML = translateCache[text];
    repositionTip();
    return;
  }
  meanEl.innerHTML = '<span class="loading">翻译中...</span>';
  try {
    let systemPrompt, maxTokens;
    if (isPhrase) {
      tipAdd.textContent = '选词添加';
      systemPrompt = 'You are a dictionary assistant. For the given English phrase/collocation, provide a detailed entry. If the phrase is a phrasal verb or collocation, treat it as a whole unit. Return ONLY valid JSON:\n{\n  "type": "phrase",\n  "phrase": "the full phrase",\n  "meaning": "Chinese meaning of the phrase",\n  "part": "phrase type (phrasal verb / collocation / idiom)",\n  "breakdown": "explanation of each word\'s role in the phrase, in Chinese",\n  "examples": [{"en": "English sentence using the phrase", "zh": "中文翻译"}],\n  "collocations": ["related phrases"],\n  "synonyms": [{"phrase": "similar phrase", "note": "difference in Chinese"}]\n}' + contextBlock;
      maxTokens = 1200;
    } else if (isSentence) {
      tipAdd.textContent = '选词添加';
      systemPrompt = 'You are an English tutor. Analyze the given English sentence and provide: 1) Chinese translation, 2) Grammar/structure breakdown, 3) Key vocabulary with explanations, 4) Useful phrases. Return ONLY valid JSON (no markdown, no thinking):\n{\n  "type": "sentence",\n  "original": "the sentence",\n  "translation": "Chinese translation",\n  "breakdown": "Grammar/structure analysis in Chinese",\n  "vocab": [{"word": "word", "meaning": "Chinese meaning", "part": "part of speech", "note": "usage note in Chinese"}],\n  "phrases": [{"phrase": "phrase", "meaning": "Chinese meaning", "usage": "how to use it"}]\n}';
      maxTokens = 1500;
    } else {
      tipAdd.textContent = '加入生词本';
      systemPrompt = 'You are a dictionary assistant. For the given English word/phrase, provide a detailed dictionary entry in Chinese. If the word is a morphological variant (plural, past tense, -ing, etc.), show the base/lemma form as the main entry and list all variants. Return ONLY valid JSON (no markdown, no thinking):\n{\n  "word": "base form",\n  "input": "the original selected text",\n  "phonetic": "/IPA/",\n  "part": "词性 (n./v./adj./adv.)",\n  "variants": {"plural": "forms", "past": "forms", "present": "forms", "comparative": "forms"} as applicable,\n  "meanings": ["释义1", "释义2"],\n  "examples": [{"en": "English sentence", "zh": "中文翻译"}],\n  "collocations": ["搭配1 (翻译)", "搭配2 (翻译)"],\n  "synonyms": [{"word": "同义词", "note": "辨析说明"}],\n  "etymology": "word origin explanation in Chinese"\n}';
      maxTokens = 1000;
    }
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text }
    ];
    const result = await callAPI(messages, { temperature: 0.2, maxTokens: maxTokens });
    const cleaned = stripThinking(result);
    let obj = tryParseJSON(cleaned);
    if (!obj) {
      const extracted = extractChatReply(result);
      obj = tryParseJSON(extracted);
    }
    let html;
    if (obj && obj.type === 'sentence') {
      html = '<div style="font-weight:700;font-size:14px;margin-bottom:6px;color:var(--primary)">📝 句子分析</div>';
      html += '<div style="font-size:13px;margin-bottom:4px"><strong>原文</strong><br>' + esc(obj.original) + '</div>';
      html += '<div style="font-size:13px;margin-bottom:8px;color:var(--green)"><strong>翻译</strong><br>' + esc(obj.translation) + '</div>';
      if (obj.breakdown) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:8px;padding:8px;background:var(--primary-bg);border-radius:8px;line-height:1.6">' + esc(obj.breakdown) + '</div>';
      if (obj.vocab && obj.vocab.length) {
        html += '<div style="font-size:12px;margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>📖 词汇</strong></div>';
        obj.vocab.forEach(v => {
          const w = esc((v.word || '').replace(/'/g, '\\\''));
          const m = esc((v.meaning || '').replace(/'/g, '\\\''));
          html += '<div style="font-size:12px;line-height:1.6;margin-top:4px;padding:6px 8px;background:var(--bg);border-radius:6px">';
          html += '<strong style="color:var(--text)">' + esc(v.word) + '</strong>';
          if (v.part) html += ' <span style="font-size:10px;color:var(--text2)">' + esc(v.part) + '</span>';
          html += ' — ' + esc(v.meaning || '');
          if (v.note) html += '<br><span style="color:var(--text2)">' + esc(v.note) + '</span>';
          html += '<button onclick="event.stopPropagation();quickAddVocab(\'' + w + '\',\'' + m + '\')" style="float:right;border:none;background:var(--primary);color:#fff;border-radius:4px;padding:1px 6px;font-size:10px;cursor:pointer">+</button>';
          html += '</div>';
        });
      }
      if (obj.phrases && obj.phrases.length) {
        html += '<div style="font-size:12px;margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>🔤 常用搭配</strong></div>';
        obj.phrases.forEach(p => {
          const w = esc((p.phrase || '').replace(/'/g, '\\\''));
          const m = esc((p.meaning || '').replace(/'/g, '\\\''));
          html += '<div style="font-size:12px;line-height:1.6;margin-top:4px;padding:6px 8px;background:var(--green-bg);border-radius:6px">';
          html += '<strong style="color:var(--green)">' + esc(p.phrase) + '</strong> — ' + esc(p.meaning || '');
          if (p.usage) html += '<br><span style="color:var(--text2)">' + esc(p.usage) + '</span>';
          html += '<button onclick="event.stopPropagation();quickAddVocab(\'' + w + '\',\'' + m + '\')" style="float:right;border:none;background:var(--green);color:#fff;border-radius:4px;padding:1px 6px;font-size:10px;cursor:pointer">+</button>';
          html += '</div>';
        });
      }
    } else if (obj && obj.word) {
      html = '<div style="font-weight:700;font-size:16px;margin-bottom:6px">' + esc(obj.word) + '</div>';
      if (obj.phonetic) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">' + esc(obj.phonetic) + '</div>';
      if (obj.part) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">' + esc(obj.part) + '</div>';
      // Show variants
      if (obj.variants && typeof obj.variants === 'object') {
        const v = Object.entries(obj.variants).filter(([k, val]) => val);
        if (v.length) {
          html += '<div style="font-size:11px;color:var(--text2);margin-bottom:6px;padding:6px 8px;background:var(--bg);border-radius:6px">';
          html += '<strong>变形:</strong> ' + v.map(([k, val]) => esc(val)).join(' · ');
          html += '</div>';
        }
      }
      if (obj.meanings && obj.meanings.length) {
        html += '<div style="margin-bottom:6px">' + obj.meanings.map(m => '<div style="font-size:13px;line-height:1.6">• ' + esc(m) + '</div>').join('') + '</div>';
      }
      if (obj.examples && obj.examples.length) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>例句</strong></div>';
        obj.examples.forEach(ex => {
          html += '<div style="font-size:12px;line-height:1.6;margin-top:4px">';
          if (ex.en) html += '<div style="color:var(--text)">' + esc(ex.en) + '</div>';
          if (ex.zh) html += '<div style="color:var(--text2)">' + esc(ex.zh) + '</div>';
          html += '</div>';
        });
      }
      if (obj.collocations && obj.collocations.length) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>常见搭配</strong></div>';
        obj.collocations.forEach(c => {
          html += '<div style="font-size:12px;line-height:1.6">• ' + esc(c) + '</div>';
        });
      }
      if (obj.synonyms && obj.synonyms.length) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>同义词辨析</strong></div>';
        obj.synonyms.forEach(s => {
          html += '<div style="font-size:12px;line-height:1.6;margin-top:3px"><strong>' + esc(s.word || '') + '</strong>';
          if (s.note) html += ' — ' + esc(s.note);
          html += '</div>';
        });
      }
      if (obj.etymology) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>📜 词源</strong><div style="line-height:1.6;margin-top:2px">' + esc(obj.etymology) + '</div></div>';
      }
    } else {
      // Fallback: try to extract readable content from the response
      html = renderDictFallback(cleaned, text);
    }
    translateCache[text] = html;
    meanEl.innerHTML = html;
    repositionTip();
  } catch (err) {
    meanEl.innerHTML = '<span style="color:var(--red)">翻译失败: ' + esc(err.message.substring(0, 60)) + '</span>';
  }
}

function quickAddVocab(word, meaning) {
  const v = getVocab();
  if (!v.some(i => i.word && i.word.toLowerCase() === word.toLowerCase())) {
    v.push({ word: word, translation: meaning || '', context: tipSelected, added: new Date().toISOString().slice(0, 10) });
    saveVocab(v);
    renderVocab();
  }
}

/* ---------- Fallback render for unparseable JSON ---------- */
function renderDictFallback(text, inputWord) {
  // Try to extract key fields with regex
  let html = '';
  // Extract word
  const wm = text.match(/"word"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (wm) {
    html += '<div style="font-weight:700;font-size:16px;margin-bottom:6px">' + esc(wm[1]) + '</div>';
  } else {
    html += '<div style="font-weight:700;font-size:16px;margin-bottom:6px">' + esc(inputWord) + '</div>';
  }
  // Extract phonetic
  const pm = text.match(/"phonetic"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (pm) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">' + esc(pm[1]) + '</div>';
  // Extract part of speech
  const ptm = text.match(/"part"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (ptm) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">' + esc(ptm[1]) + '</div>';
  // Extract meanings
  const mm = text.match(/"meanings"\s*:\s*\[([\s\S]*?)\]/);
  if (mm) {
    const meanings = mm[1].match(/"((?:[^"\\]|\\.)*)"/g);
    if (meanings) {
      html += '<div style="margin-bottom:6px">' + meanings.map(m => '<div style="font-size:13px;line-height:1.6">• ' + esc(m.replace(/^"|"$/g, '')) + '</div>').join('') + '</div>';
    }
  }
  // If nothing was extracted, show the text in a code block
  if (!html) {
    html = '<pre style="font-size:11px;color:var(--text2);white-space:pre-wrap;background:var(--bg);padding:8px;border-radius:8px;max-height:200px;overflow-y:auto">' + esc(text) + '</pre>';
  }
  return html;
}

function repositionTip() {
  const tip = document.getElementById('translateTip');
  if (tip.style.display !== 'block') return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  let x = parseInt(tip.style.left) || 0;
  let y = parseInt(tip.style.top) || 0;
  const tipW = tip.offsetWidth;
  const tipH = tip.offsetHeight;
  // Clamp to viewport
  if (x + tipW > vw - margin) x = vw - tipW - margin;
  if (x < margin) x = margin;
  if (y + tipH > vh - margin) y = vh - tipH - margin;
  if (y < margin) y = margin;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
}

function showTip(rect, word) {
  const tip = document.getElementById('translateTip');
  // Reset position to measure actual size
  tip.style.display = 'block';
  tip.style.left = '-9999px';
  tip.style.top = '-9999px';
  const tipW = tip.offsetWidth;
  const tipH = tip.offsetHeight;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;

  // X position: center on selection, clamp to viewport
  let x = rect.left + rect.width / 2 - tipW / 2;
  x = Math.max(margin, Math.min(x, vw - tipW - margin));

  // Y position: prefer above, fall back below
  let y = rect.top - tipH - 10;
  if (y < margin) {
    y = rect.bottom + 10;
    if (y + tipH > vh - margin) {
      // Neither above nor below fits — place at top with small margin
      y = margin;
    }
  } else if (y + tipH > vh - margin) {
    y = vh - tipH - margin;
  }

  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
}

function hideTip() {
  document.getElementById('translateTip').style.display = 'none';
}

function addFromTip() {
  const v = getVocab();
  if (!v.some(i => i.word && i.word.toLowerCase() === tipSelected.toLowerCase())) {
    // Try to parse the rich translation data
    const meanEl = document.getElementById('tipMeaning');
    let word = tipSelected;
    let translation = meanEl.textContent || '';
    let part = '';
    let example = '';
    // Extract from the inner HTML if it's structured
    const html = meanEl.innerHTML || '';
    const partMatch = html.match(/<div[^>]*>([^<]*)<\/div>/);
    // Simple extraction: use the first line as translation
    const lines = translation.split('\n').filter(l => l.trim());
    translation = lines[0] || translation;
    v.push({
      word: word,
      translation: translation.substring(0, 100),
      part: part,
      example: example,
      context: tipSelected,
      added: new Date().toISOString().slice(0, 10)
    });
    saveVocab(v);
    renderVocab();
  }
  hideTip();
}

document.addEventListener('click', function(e) {
  if (!e.target.closest('#translateTip') && !e.target.closest('.ai-bubble')) {
    hideTip();
  }
});

/* ---------- Debug Export ---------- */
function exportDebug() {
  const snapshot = {
    time: new Date().toISOString(),
    config: { difficulty: currentLevel, topic: currentTopic, api_model: MODEL, api_url: API_URL },
    conversation: conversation.map(m => ({
      role: m.role,
      content: (m.content || '').substring(0, 200) + ((m.content || '').length > 200 ? '...' : ''),
      hasFeedback: !!m.feedback && !!m.feedback.analysis
    })),
    lastRawResponse: lastRawResponse ? lastRawResponse.substring(0, 500) + (lastRawResponse.length > 500 ? '...' : '') : '(none)',
    lastThinking: lastThinking ? lastThinking.substring(0, 300) + (lastThinking.length > 300 ? '...' : '') : '(none)',
    lastApiError: lastApiError,
    debugLog: debugLog.slice(-30),
    vocabulary: getVocab().slice(0, 20),
    weakPoints: Object.values(getWeak()).sort((a, b) => b.count - a.count).slice(0, 20),
    userAgent: navigator.userAgent,
  };
  const text = JSON.stringify(snapshot, null, 2);
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;';
  const modal = document.createElement('div');
  modal.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:700px;width:90%;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,0.3);';
  modal.id = 'snapModal';
  modal.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="font-size:16px;font-weight:700">🔧 调试快照</h3><div style="display:flex;gap:8px"><button id="snapCopyBtn" style="padding:6px 14px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-size:13px;cursor:pointer">复制到剪贴板</button><button onclick="this.closest(\'#snapModal\').parentElement.remove()" style="padding:6px 14px;border-radius:8px;border:1px solid #ddd;background:#fff;font-size:13px;cursor:pointer">关闭</button></div></div><pre style="flex:1;overflow:auto;background:#f8fafc;border-radius:8px;padding:16px;font-size:12px;line-height:1.5;white-space:pre-wrap;margin:0">' + esc(text) + '</pre>';
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  document.getElementById('snapCopyBtn').onclick = function() {
    navigator.clipboard.writeText(text).then(function() {
      const btn = document.getElementById('snapCopyBtn');
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.textContent = '复制到剪贴板'; }, 2000);
    }).catch(function() {
      const pre = modal.querySelector('pre');
      const range = document.createRange();
      range.selectNode(pre);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
  };
  overlay.onclick = function(e) { if (e.target === overlay) overlay.remove(); };
}

/* ---------- Right Panel Tabs ---------- */
function switchRightTab(tab) {
  document.querySelectorAll('.right-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.right-tab-content').forEach(c => c.style.display = c.id === 'tab-' + tab ? '' : 'none');
  if (tab === 'dict') updateDictContext();
}

/* ---------- Dictionary / Translator ---------- */
function updateDictContext() {
  const el = document.getElementById('dictContext');
  const lastMsgs = conversation.slice(-20).map(m => m.role === 'user' ? '我: ' + (m.content || '').substring(0, 100) : 'Alex: ' + (m.content || '').substring(0, 100));
  if (lastMsgs.length) el.textContent = '📌 对话上下文（最近' + lastMsgs.length + '条）';
  else el.textContent = '';
  el.title = lastMsgs.join(' | ');
}

async function queryDict() {
  const input = document.getElementById('dictInput');
  let text = input.value.trim();
  if (!text) return;
  // Detect /ask command
  const isAsk = text.startsWith('/ask ');
  if (isAsk) text = text.slice(5).trim();
  const btn = document.getElementById('dictBtn');
  const resultEl = document.getElementById('dictResult');
  btn.disabled = true;
  btn.textContent = '查询中...';
  resultEl.innerHTML = '<div class="loading">⏳ 查询中...</div>';

  // Add conversation context for dictionary
  let contextText = '';
  const ctxMsgs = conversation.slice(-20);
  if (ctxMsgs.length) {
    contextText = '\n\nConversation context (recent messages for reference):\n' + ctxMsgs.map(m => (m.role === 'user' ? 'User: ' : 'Alex: ') + (m.content || '').substring(0, 200)).join('\n');
  }

  // Detect mode
  const hasChinese = /[\u4e00-\u9fff]/.test(text);
  const isQuestion = /[?？]/.test(text) || /^(如何|怎么|什么|为什么|能不能|what|how|why|can|is|does)/i.test(text.trim());
  const isEnglishWord = /^[a-zA-Z\s'-]+$/.test(text) && text.split(/\s+/).length <= 3 && !isQuestion;
  const isEnglishSentence = /^[a-zA-Z\s',.!?;-]+$/.test(text) && text.split(/\s+/).length > 3 && !isQuestion;

  try {
    let systemPrompt, maxTokens = 2000;
    // Add conversation context for all queries
    const context = conversation.slice(-20).map(m => (m.role === 'user' ? 'User: ' : 'Alex: ') + (m.content || '')).join('\n');
    const contextBlock = context ? '\n\nConversation context (for reference):\n' + context : '';

    if (isAsk) {
      // /ask: answer a question about English with structured output
      systemPrompt = 'You are an English tutor. Answer the user\'s question about English in detail. Provide structured output with vocabulary, phrases, and learning points. Return ONLY valid JSON:\n{\n  "type": "ask",\n  "question": "the question",\n  "answer": "detailed answer in Chinese, with explanations and examples",\n  "vocab": [{"word": "word", "meaning": "Chinese meaning", "part": "part of speech", "note": "usage note"}],\n  "phrases": [{"phrase": "phrase", "meaning": "Chinese meaning"}],\n  "extensions": [{"type": "synonym|idiom|knowledge|grammar", "title": "...", "content": "learning point in Chinese"}],\n  "weak_points": [{"category": "grammar|collocation|vocabulary", "point": "knowledge point", "suggestion": "how to improve"}]\n}' + contextBlock;
    } else if (hasChinese && !isEnglishWord) {
      // Chinese → English translation with multiple expressions
      systemPrompt = 'You are a professional translator and English teacher. Translate the Chinese input into English, providing MULTIPLE expression options at different levels. Return ONLY valid JSON:\n{\n  "type": "zh2en",\n  "original": "the Chinese input",\n  "translations": [{"level": "基础/自然/地道/高级", "text": "English expression", "note": "brief usage note in Chinese"}],\n  "key_phrases": [{"phrase": "phrase", "meaning": "Chinese meaning"}],\n  "extensions": [{"type": "synonym|idiom|knowledge|grammar", "title": "...", "content": "learning point in Chinese"}],\n  "weak_points": [{"category": "grammar|collocation|vocabulary", "point": "generalizable knowledge point", "suggestion": "how to improve"}]\n}';
    } else if (isEnglishWord) {
      // English word dictionary
      systemPrompt = 'You are a dictionary assistant. For the given English word/phrase, provide a detailed dictionary entry in Chinese. If the word is a morphological variant (plural, past tense, -ing, etc.), show the base/lemma form as the main entry and list all variants. Return ONLY valid JSON:\n{\n  "type": "dict",\n  "word": "base form",\n  "input": "the original selected text",\n  "phonetic": "/IPA/",\n  "part": "词性",\n  "variants": {"plural": "forms", "past": "forms", "present": "forms", "comparative": "forms"} as applicable,\n  "meanings": ["释义1", "释义2"],\n  "examples": [{"en": "English sentence", "zh": "中文翻译"}],\n  "collocations": ["搭配1 (翻译)", "搭配2 (翻译)"],\n  "synonyms": [{"word": "同义词", "note": "辨析说明"}],\n  "etymology": "word origin explanation in Chinese",\n  "extensions": [{"type": "synonym|idiom|knowledge|grammar", "title": "...", "content": "learning point in Chinese"}]\n}';
    } else if (isEnglishSentence || isQuestion) {
      // English sentence analysis or question
      systemPrompt = 'You are an English tutor. Analyze the given English text or answer the question. Provide translation, breakdown, key vocabulary, and learning points. Return ONLY valid JSON:\n{\n  "type": "analysis",\n  "original": "the input",\n  "translation": "Chinese translation (if applicable)",\n  "answer": "answer to the question (if applicable)",\n  "breakdown": "analysis in Chinese",\n  "vocab": [{"word": "word", "meaning": "Chinese meaning", "part": "part of speech", "note": "usage note"}],\n  "phrases": [{"phrase": "phrase", "meaning": "Chinese meaning"}],\n  "extensions": [{"type": "synonym|idiom|knowledge|grammar", "title": "...", "content": "learning point in Chinese"}],\n  "weak_points": [{"category": "grammar|collocation|vocabulary", "point": "generalizable knowledge point", "suggestion": "how to improve"}]\n}';
    } else {
      systemPrompt = 'You are an English assistant. Answer the user\'s query about English, providing clear explanations in Chinese. Return ONLY valid JSON:\n{\n  "type": "query",\n  "answer": "detailed answer in Chinese",\n  "extensions": [{"type": "synonym|idiom|knowledge|grammar", "title": "...", "content": "learning point"}],\n  "weak_points": [{"category": "grammar|collocation|vocabulary", "point": "knowledge point", "suggestion": "how to improve"}]\n}';
    }

    const messages = [
      { role: 'system', content: systemPrompt + '\n\nIMPORTANT: No markdown, no thinking, no extra text. Only valid JSON.' },
      { role: 'user', content: text }
    ];
    const raw = await callAPI(messages, { temperature: 0.3, maxTokens: maxTokens });
    const cleaned = stripThinking(raw);
    let obj = tryParseJSON(cleaned);
    if (!obj) obj = tryParseJSON(extractChatReply(raw));

    // Track weak points
    if (obj && obj.weak_points) {
      obj.weak_points.forEach(wp => addWeakPoint(wp.category || '词汇', wp.point || ''));
    }

    let html = '';
    if (obj && obj.type === 'zh2en') {
      html += '<div class="dict-section"><h4>📝 翻译</h4><div style="font-size:13px;color:var(--text2);margin-bottom:8px">' + esc(obj.original) + '</div>';
      if (obj.translations) {
        obj.translations.forEach(t => {
          const level = t.level || '';
          const cls = level.includes('基础') ? 'basic' : level.includes('自然') ? 'natural' : 'advanced';
          const w = esc((t.text || '').replace(/'/g, "\\'"));
          const m = esc((t.note || level || '翻译').replace(/'/g, "\\'"));
          html += '<div class="dict-level ' + cls + '"><div class="dl-label">' + esc(level) + '</div><div class="dl-text">' + esc(t.text) + '</div>';
          if (t.note) html += '<div class="dl-note">' + esc(t.note) + '</div>';
          html += '<button onclick="event.stopPropagation();quickAddVocab(\'' + w + '\',\'' + m + '\')" style="margin-top:4px;border:none;background:var(--primary);color:#fff;border-radius:4px;padding:2px 8px;font-size:11px;cursor:pointer">+ 加入生词本</button></div>';
        });
      }
      if (obj.key_phrases) {
        html += '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px">';
        obj.key_phrases.forEach(p => {
          const w = esc((p.phrase || '').replace(/'/g, "\\'"));
          const m = esc((p.meaning || '').replace(/'/g, "\\'"));
          html += '<span class="dict-phrase" onclick="quickAddVocab(\'' + w + '\',\'' + m + '\')"><span class="dp-add">+</span> ' + esc(p.phrase) + ' <span style="font-size:10px;color:var(--text2)">' + esc(p.meaning) + '</span></span>';
        });
        html += '</div>';
      }
      html += '</div>';
    } else if (obj && obj.type === 'dict') {
      html += '<div class="dict-section"><h4>📖 词典</h4>';
      html += '<div style="font-weight:700;font-size:16px;margin-bottom:4px">' + esc(obj.word) + '</div>';
      if (obj.phonetic) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:4px">' + esc(obj.phonetic) + '</div>';
      if (obj.part) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">' + esc(obj.part) + '</div>';
      if (obj.variants && typeof obj.variants === 'object') {
        const v = Object.entries(obj.variants).filter(([k, val]) => val);
        if (v.length) {
          html += '<div style="font-size:11px;color:var(--text2);margin-bottom:6px;padding:6px 8px;background:var(--bg);border-radius:6px">';
          html += '<strong>变形:</strong> ' + v.map(([k, val]) => esc(val)).join(' · ');
          html += '</div>';
        }
      }
      if (obj.meanings) html += obj.meanings.map(m => '<div style="font-size:13px;line-height:1.6">• ' + esc(m) + '</div>').join('');
      if (obj.examples) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:8px;padding-top:6px;border-top:1px solid var(--border)"><strong>例句</strong></div>';
        obj.examples.forEach(ex => {
          html += '<div style="font-size:12px;line-height:1.6;margin-top:4px">';
          if (ex.en) html += '<div style="color:var(--text)">' + esc(ex.en) + '</div>';
          if (ex.zh) html += '<div style="color:var(--text2)">' + esc(ex.zh) + '</div>';
          html += '</div>';
        });
      }
      if (obj.collocations) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:8px;padding-top:6px;border-top:1px solid var(--border)"><strong>常见搭配</strong></div>';
        obj.collocations.forEach(c => html += '<div style="font-size:12px;line-height:1.6">• ' + esc(c) + '</div>');
      }
      if (obj.synonyms) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:8px;padding-top:6px;border-top:1px solid var(--border)"><strong>同义词辨析</strong></div>';
        obj.synonyms.forEach(s => {
          html += '<div style="font-size:12px;line-height:1.6;margin-top:3px"><strong>' + esc(s.word) + '</strong>';
          if (s.note) html += ' — ' + esc(s.note);
          html += '</div>';
        });
      }
      if (obj.etymology) {
        html += '<div style="font-size:12px;color:var(--text2);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)"><strong>📜 词源</strong><div style="line-height:1.6;margin-top:2px">' + esc(obj.etymology) + '</div></div>';
      }
      html += '</div>';
    } else if (obj && (obj.type === 'analysis' || obj.type === 'query')) {
      if (obj.original) html += '<div class="dict-section"><h4>📝 ' + (obj.type === 'analysis' ? '分析' : '回答') + '</h4>';
      if (obj.original) html += '<div style="font-size:13px;color:var(--text2);margin-bottom:6px">' + esc(obj.original) + '</div>';
      if (obj.translation) html += '<div style="font-size:13px;color:var(--green);margin-bottom:6px"><strong>翻译</strong> ' + esc(obj.translation) + '</div>';
      if (obj.answer) html += '<div style="font-size:13px;line-height:1.6;margin-bottom:8px;padding:8px;background:var(--primary-bg);border-radius:8px">' + esc(obj.answer) + '</div>';
      if (obj.breakdown) html += '<div style="font-size:12px;color:var(--text2);line-height:1.6;margin-bottom:8px;padding:8px;background:var(--bg);border-radius:8px">' + esc(obj.breakdown) + '</div>';
      html += '</div>';
      if (obj.vocab && obj.vocab.length) {
        html += '<div class="dict-section"><h4>📖 词汇</h4>';
        obj.vocab.forEach(v => {
          const w = esc((v.word || '').replace(/'/g, "\\'"));
          const m = esc((v.meaning || '').replace(/'/g, "\\'"));
          html += '<div style="font-size:12px;line-height:1.6;margin-top:4px;padding:6px 8px;background:var(--bg);border-radius:6px">';
          html += '<strong>' + esc(v.word) + '</strong>';
          if (v.part) html += ' <span style="font-size:10px;color:var(--text2)">' + esc(v.part) + '</span>';
          html += ' — ' + esc(v.meaning || '');
          if (v.note) html += '<br><span style="color:var(--text2)">' + esc(v.note) + '</span>';
          html += '<button onclick="event.stopPropagation();quickAddVocab(\'' + w + '\',\'' + m + '\')" style="float:right;border:none;background:var(--primary);color:#fff;border-radius:4px;padding:1px 6px;font-size:10px;cursor:pointer">+</button>';
          html += '</div>';
        });
        html += '</div>';
      }
      if (obj.phrases && obj.phrases.length) {
        html += '<div class="dict-section"><h4>🔤 常用搭配</h4>';
        obj.phrases.forEach(p => {
          const w = esc((p.phrase || '').replace(/'/g, "\\'"));
          const m = esc((p.meaning || '').replace(/'/g, "\\'"));
          html += '<span class="dict-phrase" onclick="quickAddVocab(\'' + w + '\',\'' + m + '\')"><span class="dp-add">+</span> ' + esc(p.phrase) + ' <span style="font-size:10px;color:var(--text2)">' + esc(p.meaning) + '</span></span>';
        });
        html += '</div>';
      }
    } else if (obj && obj.answer) {
      html += '<div style="font-size:13px;line-height:1.6;padding:8px;background:var(--primary-bg);border-radius:8px">' + esc(obj.answer) + '</div>';
    } else {
      html = esc(cleaned || raw);
    }

    // Extensions
    if (obj && obj.extensions && obj.extensions.length) {
      html += '<div class="dict-section"><h4>💡 拓展知识</h4>';
      obj.extensions.forEach(e => {
        html += '<div class="dict-ext" style="background:var(--green-bg);padding:8px 10px;border-radius:8px;margin-bottom:6px;font-size:12px;line-height:1.6">';
        html += '<span class="ext-type" style="font-size:10px;font-weight:700;text-transform:uppercase;color:var(--green)">' + esc(e.type || 'knowledge') + '</span>';
        if (e.title) html += ' <strong>' + esc(e.title) + '</strong>';
        html += '<div style="margin-top:2px">' + esc(e.content) + '</div></div>';
      });
      html += '</div>';
    }

    resultEl.innerHTML = html;
    // Track weak points from dict
    if (obj && obj.weak_points) {
      obj.weak_points.forEach(wp => addWeakPoint(wp.category || '词汇', wp.point || ''));
    }
  } catch (err) {
    resultEl.innerHTML = '<div style="color:var(--red);font-size:13px;padding:12px">⚠️ 查询失败: ' + esc(err.message.substring(0, 100)) + '</div>';
    dbg('DICT_ERR', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '查询';
  }
}

/* ---------- Mobile Panel Toggle ---------- */
function toggleMobilePanel() {
  const panel = document.getElementById('sidePanel');
  panel.classList.toggle('open');
}

/* ---------- Sidebar Resize ---------- */
let resizing = null;
function initResize(handleId, targetId, storageKey, minW, maxW, isLeft) {
  const handle = document.getElementById(handleId);
  const target = document.getElementById(targetId);
  if (!handle || !target) return;
  const saved = localStorage.getItem('ai_en_' + storageKey);
  if (saved) target.style.width = saved + 'px';
  handle.addEventListener('mousedown', function(e) {
    e.preventDefault();
    resizing = { handle, target, storageKey, minW, maxW, isLeft, startX: e.clientX, startW: target.offsetWidth };
    handle.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });
}
document.addEventListener('mousemove', function(e) {
  if (!resizing) return;
  const dx = resizing.isLeft ? (resizing.startX - e.clientX) : (e.clientX - resizing.startX);
  let w = resizing.startW + dx;
  w = Math.max(resizing.minW, Math.min(w, resizing.maxW));
  resizing.target.style.width = w + 'px';
});
document.addEventListener('mouseup', function() {
  if (!resizing) return;
  localStorage.setItem('ai_en_' + resizing.storageKey, resizing.target.offsetWidth);
  resizing.handle.classList.remove('resizing');
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  resizing = null;
});
function isMobile() {
  return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
}

/* ---------- Retry Analysis ---------- */
function retryAnalysis(userMsgId) {
  const userMsg = conversation.find(m => m.id === userMsgId);
  if (!userMsg) return;
  userMsg.analyzing = true;
  userMsg.feedback = null;
  renderFeedbackForMsg(userMsgId);
  callAnalysis(userMsg.content, userMsgId);
}

/* ---------- Slash Commands in Main Chat ---------- */
function handleSlashCommand(text) {
  // /t or /translate <text> → switch to dict tab and translate
  const tMatch = text.match(/^\/(?:t|translate)\s+(.+)/s);
  if (tMatch) {
    switchRightTab('dict');
    const input = document.getElementById('dictInput');
    input.value = tMatch[1];
    setTimeout(queryDict, 300);
    return true;
  }
  // /ask <question> → switch to dict tab and ask
  const aMatch = text.match(/^\/ask\s+(.+)/s);
  if (aMatch) {
    switchRightTab('dict');
    const input = document.getElementById('dictInput');
    input.value = '/ask ' + aMatch[1];
    setTimeout(queryDict, 300);
    return true;
  }
  return false;
}

/* ---------- Init ---------- */
function updateDifficulty() {
  currentLevel = parseInt(document.getElementById('difficulty').value);
  const labels = ['', 'CET-初', 'CET-初', 'CET-4', 'CET-4', 'CET-5', 'CET-6', 'CET-6+', 'CET-7', 'CET-8', 'CET-8+'];
  document.getElementById('diffLabel').textContent = labels[currentLevel] || currentLevel;
}

document.addEventListener('DOMContentLoaded', function() {
  document.getElementById('topic').addEventListener('change', function() { currentTopic = this.value; });
  document.getElementById('difficulty').addEventListener('input', updateDifficulty);

  // Init resize handles
  initResize('sidebarResize', 'sidebar', 'sidebarW', 180, 500, true);
  initResize('panelResize', 'sidePanel', 'panelW', 280, 600, false);

  // Load persisted settings
  ankiAutoAdd = getSetting('ankiAutoAdd', false);
  autoReadAloud = getSetting('autoRead', false);
  const ankiBtn = document.getElementById('ankiToggle');
  const autoBtn = document.getElementById('autoReadToggle');
  if (ankiBtn) ankiBtn.classList.toggle('active', ankiAutoAdd);
  if (autoBtn) autoBtn.classList.toggle('active', autoReadAloud);

  const input = document.getElementById('userInput');
  input.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  input.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 120) + 'px';
  });

  // Dict input: Enter to send on desktop, newline on mobile
  const dictInput = document.getElementById('dictInput');
  if (dictInput) {
    const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    dictInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') {
        if (!isMobile && !e.shiftKey) { e.preventDefault(); queryDict(); }
        // On mobile, Enter is newline (default behavior)
      }
    });
  }

  // Click-to-translate on feedback panel and dict result
  document.getElementById('sidePanel').addEventListener('mouseup', function(e) {
    const selection = window.getSelection();
    const selected = selection.toString().trim();
    if (!selected || selected.length > 200) return;
    // Only trigger on feedback content or dict result, not on inputs
    if (e.target.closest('input, textarea, button, select')) return;
    tipSelected = selected;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    showTip(rect, selected);
    const isSentence = selected.length > 30 || selected.includes(' ') || /[\u4e00-\u9fff]/.test(selected);
    translateSelection(selected, isSentence);
  });

  renderVocab();
  renderWeak();

  const currentId = getCurrentConvId();
  const convs = getAllConversations();
  if (currentId && convs[currentId]) {
    resumeConversation(currentId);
  } else {
    const ids = Object.keys(convs);
    if (ids.length) {
      resumeConversation(ids[0]);
    } else {
      startNewConversation();
    }
  }
  renderSidebar();
});