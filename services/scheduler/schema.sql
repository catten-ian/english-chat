PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS scheduler_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Additive evidence store. No rewriting or rescheduling existing cards.
CREATE TABLE IF NOT EXISTS learning_events (
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  concept_id TEXT NOT NULL,
  source TEXT NOT NULL,
  scenario TEXT,
  ability TEXT NOT NULL,
  success INTEGER NOT NULL CHECK(success IN (0,1)),
  response_time_ms INTEGER,
  created_at TEXT NOT NULL,
  PRIMARY KEY(user_id,event_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_concept ON learning_events(user_id,concept_id);

INSERT INTO scheduler_meta(key, value) VALUES ('schema_version', '2')
  ON CONFLICT(key) DO NOTHING;

CREATE TABLE IF NOT EXISTS decks (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, name),
  UNIQUE(user_id, id),
  PRIMARY KEY(user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_decks_user ON decks(user_id, name);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  model TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, id),
  PRIMARY KEY(user_id, id),
  FOREIGN KEY(user_id, deck_id) REFERENCES decks(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notes_user_deck ON notes(user_id, deck_id);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  note_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL DEFAULT 0,
  due_at TEXT NOT NULL,
  stability_fast REAL NOT NULL DEFAULT 0,
  fsrs7_state_status TEXT NOT NULL DEFAULT 'native',
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  elapsed_days INTEGER NOT NULL DEFAULT 0,
  scheduled_days INTEGER NOT NULL DEFAULT 0,
  learning_step INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  last_review_at TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, id),
  FOREIGN KEY(user_id, note_id) REFERENCES notes(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY(user_id, deck_id) REFERENCES decks(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(user_id, due_at, deck_id);
CREATE INDEX IF NOT EXISTS idx_cards_user_deck ON cards(user_id, deck_id);
CREATE INDEX IF NOT EXISTS idx_cards_note ON cards(user_id, note_id);

CREATE TABLE IF NOT EXISTS deck_schedule_options (
  user_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  options_json TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(user_id,deck_id),
  FOREIGN KEY(user_id,deck_id) REFERENCES decks(user_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS card_suspensions (
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY(user_id,card_id),
  FOREIGN KEY(user_id,card_id) REFERENCES cards(user_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS card_fsrs_model (
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  weights_key TEXT NOT NULL,
  PRIMARY KEY(user_id,card_id),
  FOREIGN KEY(user_id,card_id) REFERENCES cards(user_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS revlog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  state_before INTEGER NOT NULL,
  state_after INTEGER NOT NULL,
  scheduled_days INTEGER NOT NULL,
  elapsed_days INTEGER NOT NULL,
  reviewed_at TEXT NOT NULL,
  old_version INTEGER NOT NULL,
  new_version INTEGER NOT NULL,
  response_time_ms INTEGER,
  UNIQUE(user_id, event_id),
  FOREIGN KEY(user_id, card_id) REFERENCES cards(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_revlog_card ON revlog(user_id, card_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_revlog_pace ON revlog(user_id, id DESC)
  WHERE response_time_ms BETWEEN 250 AND 600000;

CREATE TABLE IF NOT EXISTS scheduler_events (
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(user_id, event_id)
);
