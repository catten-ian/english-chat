'use strict';

function studyDayStart(now, timeZone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' });
  const parts = time => Object.fromEntries(format.formatToParts(time).map(({type,value}) => [type,Number(value)]));
  const {year,month,day,hour} = parts(new Date(now));
  const local = Date.UTC(year,month-1,day - Number(hour < 4),4);
  let instant = local;
  for (let i = 0; i < 3; i++) {
    const p = parts(instant);
    instant += local - Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
  }
  return new Date(instant).toISOString().replace(/\.\d{3}Z$/,'Z');
}

function remaining(db, user, deckId, options, now) {
  const limits = { new:options.new_per_day, review:options.reviews_per_day };
  if (limits.new === null && limits.review === null) return limits;
  const since = studyDayStart(now,options.time_zone);
  const used = db.prepare(`SELECT r.state_before state, count(DISTINCT r.card_id) n
    FROM revlog r JOIN cards c ON c.user_id=r.user_id AND c.id=r.card_id
    WHERE r.user_id=? AND c.deck_id=? AND r.reviewed_at>=? AND r.reviewed_at<=?
    AND r.state_before IN (0,2) GROUP BY r.state_before`).all(user,deckId,since,now);
  for (const {state,n} of used) {
    const key = state === 0 ? 'new' : 'review';
    if (limits[key] !== null) limits[key] = Math.max(0,limits[key]-n);
  }
  return limits;
}

function dueQueue(db,user,now,deckName) {
  const caps = db.prepare(`SELECT o.deck_id,o.options_json FROM deck_schedule_options o
    JOIN decks d ON d.user_id=o.user_id AND d.id=o.deck_id WHERE o.user_id=?${deckName ? ' AND d.name=?' : ''}`)
    .all(...(deckName ? [user,deckName] : [user])).flatMap(row => {
      const options = JSON.parse(row.options_json).options;
      if (options.new_per_day == null && options.reviews_per_day == null) return [];
      return [{id:row.deck_id,...remaining(db,user,row.deck_id,options,now)}];
    });
  const eligible = `c.user_id=? AND julianday(c.due_at)<=julianday(?)
    AND NOT EXISTS (SELECT 1 FROM card_suspensions s WHERE s.user_id=c.user_id AND s.card_id=c.id)`;
  if (!caps.length) return {
    sql:`SELECT c.id FROM cards c WHERE ${eligible}`, args:[user,now]
  };
  return {
    sql:`SELECT id FROM (
      SELECT c.id,c.state,ROW_NUMBER() OVER (PARTITION BY c.deck_id,c.state ORDER BY c.due_at,c.id) AS position,
        json_extract(j.value,'$.new') AS new_cap,json_extract(j.value,'$.review') AS review_cap
      FROM cards c LEFT JOIN json_each(?) j ON json_extract(j.value,'$.id')=c.deck_id
      WHERE ${eligible}
    ) WHERE (state<>0 OR new_cap IS NULL OR position<=new_cap)
      AND (state<>2 OR review_cap IS NULL OR position<=review_cap)`,
    args:[JSON.stringify(caps),user,now]
  };
}

module.exports = { dueQueue, remaining };
