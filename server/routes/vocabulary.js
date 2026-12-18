'use strict';
const {db} = require('../db');
const {readBody, sendJson} = require('../helpers');
const {MAX_USER_DATA} = require('../config');

let lemmatize;
// A standalone client can add a selection without downloading or replacing
// the user's vocabulary. Retried requests cannot duplicate an existing entry.
async function addSelection(req,res) {
  const reply = (status,body) => sendJson(res,status,body,req);
  const raw = await readBody(req,8192);
  if (!raw) return reply(413,{error:'too_large'});
  let input;
  try { input = JSON.parse(raw.toString('utf8')); }
  catch { return reply(400,{error:'invalid_json'}); }
  const selected = typeof input?.word === 'string' ? input.word.trim() : '';
  const context = typeof input?.context === 'string' ? input.context.trim() : '';
  if (!selected || selected.length > 200 || context.length > 640) return reply(400,{error:'invalid_selection'});
  if (!lemmatize) {
    const [{createLemmatizer},{lexicon}] = await Promise.all([
      import('../../packages/learning/lemma.mjs'),import('../../packages/learning/lexicon.mjs')
    ]);
    lemmatize = createLemmatizer(lexicon);
  }
  const read = db.prepare('SELECT value FROM user_data WHERE user_id=? AND key=?');
  db.exec('BEGIN IMMEDIATE');
  try {
    const settings = JSON.parse(read.get(req.uid,'settings')?.value ?? '{}');
    const rows = JSON.parse(read.get(req.uid,'vocab')?.value ?? '[]');
    const word = lemmatize(selected,context,settings?.vocabAutoLemma !== false);
    const added = !rows.some(item => String(item?.word || '').toLowerCase() === word.toLowerCase());
    if (added) {
      rows.push({word,context:context || selected,meanings:[],senses:[],translation:'',
        direction:'meaning-to-word',added:new Date().toISOString().slice(0,10),meaningStatus:'pending'});
      const updated = JSON.stringify(rows);
      if (Buffer.byteLength(updated)>MAX_USER_DATA) {
        db.exec('ROLLBACK');
        return reply(413,{error:'vocabulary_full'});
      }
      db.prepare(`INSERT INTO user_data(user_id,key,value,updated_at) VALUES(?,'vocab',?,datetime('now'))
        ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).run(req.uid,updated);
    }
    db.exec('COMMIT');
    return reply(200,{word,added});
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
module.exports = {addSelection};
