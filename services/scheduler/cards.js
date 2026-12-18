'use strict';
const { randomUUID,createHash } = require('node:crypto');
const { dueQueue, remaining } = require('./due-queue');
const { optionsFor, schedulerFor, refreshMemory, weightsKey, isLeech, previewWithPolicy, reviewWithPolicy, validate } = require('./policy');
const { fit } = require('../../packages/fsrs/optimizer.cjs');
const states = ['new', 'learning', 'review', 'relearning'];
const grades = ['', 'again', 'hard', 'good', 'easy'];
const select = `SELECT c.*, n.model, n.fields_json, n.tags_json, d.name AS deck_name,
  EXISTS (SELECT 1 FROM card_suspensions s WHERE s.user_id=c.user_id AND s.card_id=c.id) AS suspended
  FROM cards c JOIN notes n ON n.user_id=c.user_id AND n.id=c.note_id
  JOIN decks d ON d.user_id=c.user_id AND d.id=c.deck_id WHERE c.user_id=?`;

function check(condition, message, statusCode = 400) {
  if (!condition) throw Object.assign(Error(message), { statusCode });
}

function reviewTimestamp(input) {
  if (input != null) {
    check(typeof input === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(input), '时间须包含时区');
  }
  const time = new Date(input ?? Date.now());
  check(Number.isFinite(time.getTime()), '无效的时间');
  return time.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function atomic(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function unpack({fields_json, tags_json, user_id, suspended, ...card}) {
  return { ...card, suspended:Boolean(suspended), state_name: states[card.state], fields: JSON.parse(fields_json), tags: JSON.parse(tags_json) };
}

function validateNote({ fields, tags = [] }) {
  check(fields && typeof fields === 'object' && !Array.isArray(fields) &&
    Object.values(fields).every(v => typeof v === 'string') &&
    Object.values(fields).some(v => v.trim()), '卡片字段不能为空');
  check(Object.keys(fields).length <= 32 && Object.keys(fields).every(k => k.length <= 128 && fields[k].length <= 1000000),'字段过大');
  check(Array.isArray(tags) && tags.length <= 64 && tags.every(t => typeof t === 'string' && t.length <= 256), '标签格式无效');
}

function cardsFor(db, uid) {
  const get = id => {
    check(typeof id === 'string' && !!id, '需要卡片 ID');
    const row = db.prepare(select + ' AND c.id=?').get(uid, id);
    check(row, '找不到卡片', 404);
    return unpack(row);
  };
  function browse({q, deck_name, state, limit = 50, offset = 0, tag, now}, due = false) {
    const params = [uid];
    let sql = select;
    if (deck_name) { sql += ' AND d.name=?'; params.push(deck_name); }
    if (state === 'due' || due) {
      const queue = dueQueue(db,uid,reviewTimestamp(now),deck_name);
      sql += ' AND c.id IN (' + queue.sql + ')';
      params.push(...queue.args);
    }
    else if (state === 'suspended') sql += ' AND suspended=1';
    else if (state) { sql += ' AND c.state=?'; params.push(states.indexOf(state)); }
    if (tag) {
      sql += ' AND EXISTS(SELECT 1 FROM json_each(n.tags_json) WHERE value=?)';
      params.push(tag);
    }
    if (q) {
      sql += ' AND (instr(lower(n.fields_json),lower(?)) OR instr(lower(n.tags_json),lower(?)) OR instr(lower(d.name),lower(?)))';
      params.push(q,q,q);
    }
    check(Number.isInteger(limit) && Number.isInteger(offset) && offset >= 0, '分页参数无效');
    const total = db.prepare('SELECT count(*) AS n FROM (' + sql + ')').get(...params).n;
    const order = due ? ' ORDER BY c.due_at, c.id' : ' ORDER BY c.created_at DESC, c.id';
    const cards = db.prepare(sql + order + ' LIMIT ? OFFSET ?')
      .all(...params, Math.min(2000, Math.max(1, limit)), offset).map(unpack);
    return { cards, total };
  }
  function counts(due,deck,now) {
    const params = [uid];
    let sql = 'SELECT c.state,count(*) n FROM cards c JOIN decks d ON d.user_id=c.user_id AND d.id=c.deck_id WHERE c.user_id=?';
    if (due) {
      const queue = dueQueue(db,uid,reviewTimestamp(now),deck);
      sql += ' AND c.id IN (' + queue.sql + ')';
      params.push(...queue.args);
    }
    if (deck) { sql += ' AND d.name=?'; params.push(deck); }
    const counts = {new:0,learn:0,review:0};
    for (const row of db.prepare(sql + ' GROUP BY c.state').all(...params)) {
      counts[['new','learn','review','learn'][row.state]] += row.n;
    }
    return { counts,total:counts.new+counts.learn+counts.review,data:[] };
  }
  const decks = () => db.prepare('SELECT * FROM decks WHERE user_id=? ORDER BY name').all(uid);
  const create = p => atomic(db, () => {
    validateNote(p);
    const now = reviewTimestamp();
    const name = String(p.deck_name ?? p.deck ?? '').trim();
    check(name && name.length <= 200, '请输入有效的牌组名称');
    db.prepare('INSERT INTO decks VALUES (?,?,?,?,?) ON CONFLICT(user_id,name) DO NOTHING')
      .run(randomUUID(),uid,name,now,now);
    const deck = db.prepare('SELECT id FROM decks WHERE user_id=? AND name=?').get(uid,name).id;
    // Simultaneous imports on two devices can both pass the client's existing-word check.
    const concept = p.model === '英语学习-词汇' && p.tags?.includes('vocabulary') &&
      p.tags.find(t=>t.startsWith('concept:word:'));
    const key = concept && !p.note_id && !p.card_id
      ? 'vocab-' + createHash('sha256').update(JSON.stringify([deck,concept])).digest('hex') : null;
    if (key && db.prepare('SELECT id FROM cards WHERE user_id=? AND id=?').get(uid,key)) {
      return {...get(key),duplicate:true};
    }
    const note = key ?? p.note_id ?? randomUUID(), id = key ?? p.card_id ?? randomUUID();
    check([note,id].every(key => typeof key === 'string' && /^[a-z0-9_.:-]{1,128}$/i.test(key)),'无效的卡片或笔记标识');
    db.prepare('INSERT INTO notes(id,user_id,deck_id,model,fields_json,tags_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(note,uid,deck,p.model || 'Basic',JSON.stringify(p.fields),JSON.stringify(p.tags || []),now,now);
    db.prepare('INSERT INTO cards(id,user_id,note_id,deck_id,due_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(id,uid,note,deck,now,now,now);
    return get(id);
  });
  const edit = p => atomic(db, () => {
    const card = get(p.card_id);
    check(card.version === p.expected_version, '卡片已在其他位置更新，请先复制草稿再重新加载', 409);
    validateNote(p);
    check(JSON.stringify(Object.keys(card.fields).sort()) === JSON.stringify(Object.keys(p.fields).sort()), '请保留原有字段');
    const now = new Date().toISOString();
    db.prepare('UPDATE notes SET fields_json=?, tags_json=?, updated_at=? WHERE user_id=? AND id=?')
      .run(JSON.stringify(p.fields),JSON.stringify(p.tags || card.tags),now,uid,card.note_id);
    db.prepare('UPDATE cards SET version=version+1, updated_at=? WHERE user_id=? AND note_id=?')
      .run(now,uid,card.note_id);
    return get(card.id);
  });
  const deckByName = name => {
    const deck = typeof name === 'string' && db.prepare('SELECT id,name FROM decks WHERE user_id=? AND name=?').get(uid,name);
    check(deck, '找不到牌组',404);
    return deck;
  };
  const readOptions = name => {
    const deck = deckByName(name);
    return { ...optionsFor(db,uid,deck.id), deck_name:deck.name };
  };
  const saveOptions = (deck, data, expected) => atomic(db, () => {
    const current = optionsFor(db,uid,deck.id);
    check(current.revision === expected, '牌组设置已更新，请重新加载',409);
    const { revision, deck_name, ...preset } = data;
    db.prepare(`INSERT INTO deck_schedule_options(user_id,deck_id,options_json,revision) VALUES(?,?,?,?)
      ON CONFLICT(user_id,deck_id) DO UPDATE SET options_json=excluded.options_json,revision=excluded.revision`)
      .run(uid,deck.id,JSON.stringify(preset),current.revision+1);
    return { ...preset, revision:current.revision+1, deck_name:deck.name };
  });
  const updateOptions = p => {
    const deck = deckByName(p.deck_name);
    const current = optionsFor(db,uid,deck.id);
    const options = validate(p.options);
    const sameWeights = weightsKey(options.weights) === weightsKey(current.options.weights);
    return saveOptions(deck, sameWeights ? {...current,options} : {options,
      parameter_source:options.weights ? 'custom' : 'default', optimized_at:null, training_samples:0},p.expected_revision);
  };
  const optimize = async p => {
    const deck = deckByName(p.deck_name);
    const current = optionsFor(db,uid,deck.id);
    check(current.revision === p.expected_revision, '牌组设置已更新，请重新加载',409);
    const history = db.prepare(`SELECT r.card_id,r.rating,r.reviewed_at,r.state_before
      FROM revlog r JOIN cards c ON c.user_id=r.user_id AND c.id=r.card_id
      WHERE r.user_id=? AND c.deck_id=? AND r.rating BETWEEN 1 AND 4
      ORDER BY r.card_id,r.reviewed_at,r.id LIMIT 25000`).all(uid,deck.id);
    const {weights,samples} = await fit(history,current.options.relearning_steps.length);
    const options = validate({...current.options,weights});
    return saveOptions(deck, {options, parameter_source:'optimized', optimized_at:reviewTimestamp(),training_samples:samples},current.revision);
  };
  const suspend = p => atomic(db, () => {
    const card = get(p.card_id);
    check(card.version === p.expected_version, '卡片版本已变更，请重新加载',409);
    check(typeof p.suspended === 'boolean','无效的暂停状态');
    if (p.suspended === card.suspended) return card;
    if (p.suspended) db.prepare('INSERT INTO card_suspensions VALUES(?,?,?)').run(uid,card.id,'manual');
    else db.prepare('DELETE FROM card_suspensions WHERE user_id=? AND card_id=?').run(uid,card.id);
    db.prepare('UPDATE cards SET version=version+1,updated_at=? WHERE user_id=? AND id=?').run(reviewTimestamp(),uid,card.id);
    return get(card.id);
  });
  const preview = async (id,time) => {
    const card = get(id);
    const preset = optionsFor(db,uid,card.deck_id);
    const scheduler = await schedulerFor(preset.options);
    const options = previewWithPolicy(scheduler,refreshMemory(db,uid,card,scheduler,preset.options),reviewTimestamp(time),preset.options);
    for (const option of Object.values(options)) option.state = states[option.card.state];
    return {card, options, schedule_revision:preset.revision, parameter_source:preset.parameter_source};
  };
  const answer = async (id, p) => {
    const {event_id: event, response_time_ms: ms = null} = p;
    const rawRating = typeof p.rating === 'string' ? p.rating.trim().toLowerCase() : p.rating;
    const rating = typeof rawRating === 'number' || /^[1-4]$/.test(rawRating)
      ? Number(rawRating) : grades.indexOf(rawRating);
    check(typeof event === 'string' && event.length > 0 && event.length <= 128 &&
      Number.isInteger(rating) && rating >= 1 && rating <= 4,'评分参数无效');
    check(ms === null || (Number.isInteger(ms) && ms >= 0 && ms <= 3600000), '用时无效');
    const fromCache = () => {
      const cached = db.prepare('SELECT kind,response_json FROM scheduler_events WHERE user_id=? AND event_id=?').get(uid,event);
      if (!cached) return null;
      const data = JSON.parse(cached.response_json).data;
      check(cached.kind === 'answer' && data?.card?.id === id &&
        data.review?.rating === grades[rating] && (data.review.response_time_ms ?? null) === ms, '评分标识重复',409);
      return data;
    };
    const previous = fromCache();
    if (previous) return previous;
    const candidate = get(id);
    const preset = optionsFor(db,uid,candidate.deck_id);
    const scheduler = await schedulerFor(preset.options);
    return atomic(db, () => {
    const retry = fromCache();
    if (retry) return retry;
    const card = get(id);
    check(!card.suspended, '卡片已暂停，请在卡片浏览器恢复后复习',409);
    check(card.deck_id === candidate.deck_id && optionsFor(db,uid,card.deck_id).revision === preset.revision &&
      (p.schedule_revision == null || p.schedule_revision === preset.revision),
    '排程设置已更改，请重新打开复习',409);
    check(p.expected_version == null || (/^\d+$/.test(p.expected_version) && Number(p.expected_version) === card.version),
      '卡片版本已变更，请重新加载',409);
    const now = reviewTimestamp(p.now);
    if ((card.state === 0 && preset.options.new_per_day !== null) ||
        (card.state === 2 && preset.options.reviews_per_day !== null)) {
      const budget = remaining(db,uid,card.deck_id,preset.options,now);
      check((card.state === 0 ? budget.new : budget.review) !== 0, '这个牌组今天已达到学习上限',409);
    }
    const next = reviewWithPolicy(scheduler,refreshMemory(db,uid,card,scheduler,preset.options),now,preset.options,grades[rating]);
    const leeched = isLeech(card,next,preset.options.leech_threshold);
    if (leeched && !card.tags.includes('leech')) {
      db.prepare('UPDATE notes SET tags_json=?,updated_at=? WHERE user_id=? AND id=?')
        .run(JSON.stringify([...card.tags,'leech']),now,uid,card.note_id);
      db.prepare('UPDATE cards SET version=version+1,updated_at=? WHERE user_id=? AND note_id=? AND id<>?')
        .run(now,uid,card.note_id,id);
    }
    if (leeched && preset.options.leech_action === 'suspend') {
      db.prepare('INSERT INTO card_suspensions VALUES(?,?,?)').run(uid,id,'leech');
    }
    db.prepare(`INSERT INTO card_fsrs_model VALUES(?,?,?)
      ON CONFLICT(user_id,card_id) DO UPDATE SET weights_key=excluded.weights_key`).run(uid,id,weightsKey(preset.options.weights));
    db.prepare(`UPDATE cards SET state=?,due_at=?,stability_fast=?,stability=?,difficulty=?,elapsed_days=?,scheduled_days=?,
      learning_step=?,reps=?,lapses=?,last_review_at=?,version=version+1,updated_at=?,fsrs7_state_status='native'
      WHERE user_id=? AND id=?`).run(next.state,next.due_at,next.stability_fast,next.stability,next.difficulty,next.elapsed_days,
        next.scheduled_days,next.learning_step,next.reps,next.lapses,next.last_review_at,now,uid,id);
    db.prepare(`INSERT INTO revlog(user_id,card_id,event_id,rating,state_before,state_after,scheduled_days,elapsed_days,
      reviewed_at,old_version,new_version,response_time_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(uid,id,event,rating,card.state,next.state,next.scheduled_days,next.elapsed_days,now,card.version,card.version+1,ms);
    const data = { card:get(id), review:{ rating:grades[rating],reviewed_at:now,response_time_ms:ms,
      elapsed_days:next.elapsed_days,scheduled_days:next.scheduled_days,leeched } };
    db.prepare('INSERT INTO scheduler_events(user_id,event_id,kind,response_json,created_at) VALUES(?,?,?,?,?)')
      .run(uid,event,'answer',JSON.stringify({data_version:'scheduler-json-v1',data}),now);
    return data;
    });
  };
  return { get, browse, counts, decks, create, edit, preview, answer, suspend, readOptions, updateOptions, optimize };
}
module.exports = { cardsFor, check, atomic, reviewTimestamp };
