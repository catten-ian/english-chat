'use strict';
const { summarize } = require('../../packages/learning');
const { createLearningEvent } = require('../../packages/learning/events.cjs');
const { check, atomic, reviewTimestamp } = require('./cards');
const { dueQueue } = require('./due-queue');
function insights(db, uid, deck) {
  function record(p) {
    if (!Array.isArray(p.events)) return recordOne(p);
    check(p.events.length > 0 && p.events.length <= 32, '每批需要 1 到 32 条记录');
    return atomic(db, () => ({
      recorded_count: p.events.reduce((n,event) => n + Number(recordOne(event).recorded),0)
    }));
  }
  function recordOne(p) {
    check(p && typeof p === 'object','无效的学习记录');
    let event;
    try { event = createLearningEvent(p); }
    catch (error) { check(false, error.message === 'unknown source' ? '未知来源' : '无效的学习记录'); }
    const {event_id,concept_id,source,scenario,ability,success,response_time_ms:ms} = event;
    const result = db.prepare('INSERT INTO learning_events(user_id,event_id,concept_id,source,scenario,ability,success,response_time_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,event_id) DO NOTHING')
      .run(uid,event_id,concept_id,source,scenario,ability,Number(success),ms,new Date().toISOString());
    if (!result.changes) {
      const previous = db.prepare('SELECT * FROM learning_events WHERE user_id=? AND event_id=?').get(uid,event_id);
      check(previous.concept_id === concept_id && previous.source === source && previous.scenario === scenario &&
        previous.ability === ability && previous.success === Number(success) && previous.response_time_ms === ms,
      '记录标识冲突',409);
    }
    return { recorded:result.changes === 1 };
  }
  const deckJoin = deck ? ` JOIN cards c ON r.card_id=c.id AND r.user_id=c.user_id
    JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id` : '';
  const filter = deck ? ' AND d.name=?' : '';
  const args = deck ? [uid,deck] : [uid];
  function pace(limit = 20, now) {
    check(Number.isInteger(limit) && limit >= 0, '新卡数量必须是非负整数');
    const queue = dueQueue(db,uid,reviewTimestamp(now),deck);
    const counts = db.prepare(`SELECT count(*) total, count(CASE WHEN c.state=0 THEN 1 END) fresh
      FROM cards c JOIN decks d ON d.user_id=c.user_id AND d.id=c.deck_id
      WHERE c.user_id=? AND c.id IN (${queue.sql})` + filter).get(uid,...queue.args,...args.slice(1));
    const samples = db.prepare('SELECT r.response_time_ms ms,r.state_before state FROM revlog r' + deckJoin + ' WHERE r.user_id=?' + filter +
      ' AND r.response_time_ms BETWEEN 250 AND 600000 ORDER BY r.id DESC LIMIT 200').all(...args);
    const mean = rows => rows.length ? rows.reduce((sum,r) => sum+r.ms,0)/rows.length/1000 : null;
    const avg = mean(samples);
    const review = mean(samples.filter(r => r.state !== 0)) || avg || 30;
    const fresh = (mean(samples.filter(r => r.state === 0)) || avg || 30) * 3;
    const newCount = Math.min(counts.fresh,limit,2000);
    const due = Math.round((counts.total-counts.fresh)*review);
    const learn = Math.round(newCount*fresh);
    return { due_review_count: counts.total-counts.fresh, new_card_count:newCount, new_cards_available:counts.fresh,
      response_time_sample_count:samples.length, average_response_seconds:avg, new_card_learning_exposures_assumed:3,
      estimate_source:avg ? 'recent-measured-response-times' : 'fallback-30s-per-answer',
      confidence:samples.length >= 50 ? 'high' : samples.length >= 10 ? 'medium' : 'low',
      review_seconds_per_card:review, new_seconds_per_card:fresh,
      estimated_due_seconds:due, estimated_new_seconds:learn, estimated_total_seconds:due+learn };
  }
  function mastery() {
    // The saved rating response contains the tags in use at the time. Imported
    // history may have only a revlog row, so fall back to the original note.
    const rows = db.prepare(`SELECT r.card_id,r.rating,r.response_time_ms,
      coalesce(json_extract(e.response_json,'$.data.card.tags'),n.tags_json) AS tags_json
      FROM revlog r JOIN cards c ON r.card_id=c.id AND r.user_id=c.user_id
      JOIN notes n ON n.id=c.note_id AND n.user_id=c.user_id
      LEFT JOIN scheduler_events e ON e.user_id=r.user_id AND e.event_id=r.event_id AND e.kind='answer'
      ${deck ? 'JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id' : ''}
      WHERE r.user_id=?` + filter).iterate(...args);
    function* evidence() {
      if (!deck) yield* db.prepare('SELECT concept_id, scenario, ability, success, response_time_ms FROM learning_events WHERE user_id=?').iterate(uid);
      for (const row of rows) {
        const tags = JSON.parse(row.tags_json);
        const scenario = tags.find(t => t.startsWith('scenario:'))?.slice(9);
        const ability = tags.find(t => t.startsWith('ability:'))?.slice(8);
        for (const tag of new Set(tags)) if (tag.startsWith('concept:')) {
          yield { concept_id:tag.slice(8), scenario, ability, success:row.rating >= 3,
            card_id:row.card_id, rating:row.rating, response_time_ms:row.response_time_ms };
        }
      }
    }
    return summarize(evidence());
  }
  return {pace, mastery, record};
}
module.exports = { insights };
