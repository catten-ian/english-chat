"""Transactional, user-scoped FSRS scheduling operations."""

from __future__ import annotations

import json
import os
import re
import threading
import uuid
from contextlib import nullcontext
from pathlib import Path
from typing import Any

from .db import is_postgres_url, open_database, open_postgres_pool
from .sharding import ShardRouter
from .fsrs_adapter import (FSRS_PARAMETERS_VERSION, Rating, State, card_from_row, card_values, format_time, make_scheduler,
                           parse_time, rating_from_value, rating_name, replay_memory_state, state_name,
                           utc_now)


USER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$")
MAX_LIMIT = 200
MAX_IMPORT_NOTES = 200
MAX_ID_LENGTH = 128

_DATABASE_LOCKS: dict[str, threading.Lock] = {}
_DATABASE_LOCKS_GUARD = threading.Lock()


def _database_lock(path: Path) -> threading.Lock:
    key = str(path.resolve()).lower()
    with _DATABASE_LOCKS_GUARD:
        return _DATABASE_LOCKS.setdefault(key, threading.Lock())


class _SerializedConnection:
    def __init__(self, connection, gate):
        self._connection = connection
        self._gate = gate

    def execute(self, *args, **kwargs):
        return _SerializedCursor(self._connection, self._gate, args, kwargs)


class _SerializedCursor:
    def __init__(self, connection, gate, args, kwargs):
        self._result = None
        self._connection = connection
        self._gate = gate
        with gate:
            self._result = connection.execute(*args, **kwargs)

    def __getattr__(self, name):
        return getattr(self._result, name)


class SchedulerError(Exception):
    status = 400
    code = "scheduler_error"


class NotFound(SchedulerError):
    status = 404
    code = "not_found"


class Conflict(SchedulerError):
    status = 409
    code = "conflict"


class SchedulerService:
    """Owns the collection and serializes answers per user/card pair."""

    version = "0.1.0"
    data_version = "scheduler-json-v1"
    storage_mode = "sqlite-single-writer"
    scaling_status = "migration-ready-not-horizontal"

    def __init__(self, db_path: str | Path):
        self.is_postgres = is_postgres_url(db_path)
        self.database_url = str(db_path) if self.is_postgres else None
        self.db_path = None if self.is_postgres else Path(db_path)
        self._pool = (open_postgres_pool(
            self.database_url,
            max_size=max(2, int(os.environ.get("AI_EN_SCHEDULER_PG_POOL_MAX", "12"))),
        ) if self.is_postgres else None)
        self.db = None if self.is_postgres else open_database(self.db_path)
        self._db_local = threading.local()
        self._locks: dict[tuple[str, str], threading.Lock] = {}
        self._locks_guard = threading.Lock()
        self._connections: set[Any] = {self.db} if self.db is not None else set()
        self._connections_guard = threading.Lock()
        if self.is_postgres:
            self.storage_mode = "postgresql-shared"
            self.scaling_status = "horizontal-ready-shared-postgresql"
        self._rebuild_legacy_fsrs7_memory()

    @classmethod
    def sharded(cls, router: ShardRouter) -> "ShardedSchedulerService":
        return ShardedSchedulerService(router)

    def close(self) -> None:
        with self._connections_guard:
            connections = list(self._connections)
            self._connections.clear()
        for conn in connections:
            try:
                conn.release() if self.is_postgres else conn.close()
            except Exception:
                pass
        if self._pool is not None:
            self._pool.close()

    def reopen(self) -> None:
        """Reopen the primary connection after an intentional service restart test."""
        if self.is_postgres:
            with self._connections_guard:
                connections = list(self._connections)
                self._connections.clear()
            for conn in connections:
                conn.release()
            if self._pool is not None:
                self._pool.close()
            self._pool = open_postgres_pool(
                self.database_url,
                max_size=max(2, int(os.environ.get("AI_EN_SCHEDULER_PG_POOL_MAX", "12"))),
            )
            self._db_local = threading.local()
            self._rebuild_legacy_fsrs7_memory()
            return
        try:
            self.db.close()
        except Exception:
            pass
        self.db = open_database(self.db_path)
        self._db_local = threading.local()
        with self._connections_guard:
            self._connections = {self.db}
        self._rebuild_legacy_fsrs7_memory()

    def _connection(self):
        """Use a SQLite connection or a PostgreSQL pool checkout per worker thread."""
        if not self.is_postgres:
            return self.db
        connection = getattr(self._db_local, "connection", None)
        if connection is None:
            connection = self._pool.acquire()
            self._db_local.connection = connection
            with self._connections_guard:
                self._connections.add(connection)
        return connection

    def release_thread_connection(self) -> None:
        """Return a request thread's PostgreSQL connection to the pool."""
        if not self.is_postgres:
            return
        connection = getattr(self._db_local, "connection", None)
        if connection is None:
            return
        self._db_local.connection = None
        with self._connections_guard:
            self._connections.discard(connection)
        connection.release()

    def _transaction_guard(self):
        return nullcontext() if self.is_postgres else _database_lock(self.db_path)

    def _read_transaction(self, db, user_id: str):
        db.execute("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" if self.is_postgres else "BEGIN")
        try:
            result = self._export_snapshot(user_id)
            db.execute("COMMIT")
            return result
        except Exception:
            db.execute("ROLLBACK")
            raise

    def _db(self):
        return self._connection()

    @staticmethod
    def validate_user(user_id: str) -> str:
        if not isinstance(user_id, str) or not USER_ID_RE.fullmatch(user_id):
            raise SchedulerError("invalid user_id")
        return user_id

    @staticmethod
    def validate_external_id(value: str | None, name: str) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str) or not USER_ID_RE.fullmatch(value):
            raise SchedulerError(f"invalid {name}")
        return value

    def _lock_for(self, user_id: str, card_id: str) -> threading.Lock:
        key = (user_id, card_id)
        with self._locks_guard:
            return self._locks.setdefault(key, threading.Lock())

    def _transaction_lock(self) -> threading.Lock:
        return self._locks.setdefault(("__database__", str(self.db_path)), threading.Lock())

    def _rebuild_legacy_fsrs7_memory(self) -> None:
        """Rebuild dual-trace memory from available history without rescheduling due dates."""
        db = self._db()
        try:
            db.execute("BEGIN IMMEDIATE")
            query = "SELECT id,user_id,stability FROM cards WHERE fsrs7_state_status='legacy-approximation' ORDER BY user_id,id"
            if self.is_postgres:
                query += " FOR UPDATE"
            cards = db.execute(query).fetchall()
            for card in cards:
                events = db.execute(
                    "SELECT rating,reviewed_at FROM revlog WHERE user_id=? AND card_id=? ORDER BY reviewed_at,id",
                    (card["user_id"], card["id"]),
                ).fetchall()
                if not events:
                    db.execute("UPDATE cards SET fsrs7_state_status='legacy-no-history' WHERE user_id=? AND id=?",
                               (card["user_id"], card["id"]))
                    continue
                history = []
                valid = True
                for event in events:
                    try:
                        rating_from_value(event["rating"])
                        if parse_time(event["reviewed_at"]) is None:
                            raise ValueError("review time is required")
                    except (TypeError, ValueError):
                        valid = False
                        break
                    history.append({"rating": int(event["rating"]), "reviewed_at": event["reviewed_at"]})
                if not valid:
                    db.execute("UPDATE cards SET fsrs7_state_status='legacy-invalid-history' WHERE user_id=? AND id=?",
                               (card["user_id"], card["id"]))
                    continue
                state, _count = replay_memory_state(str(card["id"]), history)
                db.execute(
                    "UPDATE cards SET stability_fast=?,stability=?,difficulty=?,fsrs7_state_status='replayed-from-available-revlog' "
                    "WHERE user_id=? AND id=? AND fsrs7_state_status='legacy-approximation'",
                    (state["stability_fast"], state["stability"], state["difficulty"], card["user_id"], card["id"]),
                )
            db.execute("COMMIT")
        except Exception:
            try:
                db.execute("ROLLBACK")
            except Exception:
                pass
            raise

    def _response(self, data: Any) -> dict[str, Any]:
        return {"scheduler_version": self.version, "schema_version": 2,
                "data_version": self.data_version, "fsrs_parameters_version": FSRS_PARAMETERS_VERSION,
                "storage_mode": self.storage_mode, "scaling_status": self.scaling_status,
                "data": data}

    @property
    def connection(self):
        return self._connection()

    def health_metadata(self) -> dict[str, str]:
        self._db().execute("SELECT 1")
        return {"database": "postgresql" if self.is_postgres else "sqlite"}

    def ensure_deck(self, user_id: str, name: str) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        name = str(name or "").strip()
        if not name or len(name) > 200:
            raise SchedulerError("deck name is required")
        now = format_time(utc_now())
        deck_id = str(uuid.uuid4())
        self._db().execute(
            "INSERT INTO decks(id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,?) "
            "ON CONFLICT(user_id,name) DO UPDATE SET updated_at=excluded.updated_at",
            (deck_id, user_id, name, now, now),
        )
        row = self._db().execute("SELECT * FROM decks WHERE user_id=? AND name=?", (user_id, name)).fetchone()
        return dict(row)

    def list_decks(self, user_id: str) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        rows = self._db().execute("SELECT * FROM decks WHERE user_id=? ORDER BY name", (user_id,)).fetchall()
        return self._response([dict(row) for row in rows])

    def create_note(self, user_id: str, deck_name: str, fields: dict[str, Any],
                    model: str = "Basic", tags: list[str] | None = None,
                    note_id: str | None = None, card_id: str | None = None) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        if not isinstance(fields, dict) or not fields:
            raise SchedulerError("fields must be a non-empty object")
        if len(fields) > 32 or any(len(str(k)) > 128 or len(str(v)) > 1_000_000 for k, v in fields.items()):
            raise SchedulerError("fields are too large")
        if tags is None:
            tags = []
        if not isinstance(tags, list) or len(tags) > 64:
            raise SchedulerError("tags must be an array with at most 64 entries")
        now = format_time(utc_now())
        note_id = self.validate_external_id(note_id, "note_id") or str(uuid.uuid4())
        card_id = self.validate_external_id(card_id, "card_id") or str(uuid.uuid4())
        db = self._db()
        with self._transaction_guard():
            db.execute("BEGIN IMMEDIATE")
            try:
                deck = self._ensure_deck_in_transaction(db, user_id, deck_name, now)
                db.execute(
                    "INSERT INTO notes(id,user_id,deck_id,model,fields_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                    (note_id, user_id, deck["id"], str(model or "Basic"), json.dumps(fields, ensure_ascii=False),
                     json.dumps([str(t) for t in tags], ensure_ascii=False), now, now, ),
                )
                db.execute(
                    "INSERT INTO cards(id,user_id,note_id,deck_id,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                    (card_id, user_id, note_id, deck["id"], now, now, now),
                )
                db.execute("COMMIT")
            except Exception:
                db.execute("ROLLBACK")
                raise
        return self._response(self._card_payload(user_id, card_id))

    def _ensure_deck_in_transaction(self, db, user_id: str, name: str, now: str) -> dict[str, Any]:
        """Resolve a deck using the caller's transaction connection."""
        name = str(name or "").strip()
        if not name or len(name) > 200:
            raise SchedulerError("deck name is required")
        deck_id = str(uuid.uuid4())
        db.execute("INSERT INTO decks(id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,?) "
                   "ON CONFLICT(user_id,name) DO UPDATE SET updated_at=excluded.updated_at",
                   (deck_id, user_id, name, now, now))
        row = db.execute("SELECT * FROM decks WHERE user_id=? AND name=?", (user_id, name)).fetchone()
        return dict(row)

    def _reserve_event(self, db, user_id: str, event_id: str,
                       kind: str, now: str) -> dict[str, Any] | None:
        """Claim an idempotency key inside the caller's transaction."""
        inserted = db.execute(
            "INSERT INTO scheduler_events(user_id,event_id,kind,response_json,created_at) "
            "VALUES(?,?,?,?,?) ON CONFLICT(user_id,event_id) DO NOTHING",
            (user_id, event_id, kind, "{}", now),
        )
        if inserted.rowcount == 1:
            return None
        existing = db.execute(
            "SELECT response_json FROM scheduler_events WHERE user_id=? AND event_id=?",
            (user_id, event_id),
        ).fetchone()
        if existing is None:
            raise SchedulerError("idempotency record disappeared")
        db.execute("COMMIT")
        return json.loads(existing[0])

    def _validate_import(self, user_id: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
        self.validate_user(user_id)
        if not isinstance(payload, dict) or not isinstance(payload.get("notes"), list):
            raise SchedulerError("import payload must contain a notes array")
        notes = payload["notes"]
        if not notes or len(notes) > MAX_IMPORT_NOTES:
            raise SchedulerError(f"notes must contain 1..{MAX_IMPORT_NOTES} items")
        for item in notes:
            if not isinstance(item, dict) or not isinstance(item.get("fields"), dict) or not item.get("fields"):
                raise SchedulerError("each imported note needs non-empty fields")
            if not isinstance(item.get("deck"), str) or not item["deck"].strip():
                raise SchedulerError("each imported note needs a deck")
            if item.get("tags") is not None and not isinstance(item["tags"], list):
                raise SchedulerError("imported tags must be an array")
            self.validate_external_id(item.get("note_id"), "note_id")
            self.validate_external_id(item.get("card_id"), "card_id")
        return notes

    def preview_import(self, user_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        notes = self._validate_import(user_id, payload)
        db = self._db()
        conflicts = []
        for item in notes:
            note_id = item.get("note_id")
            if note_id:
                row = db.execute("SELECT id, model, fields_json FROM notes WHERE user_id=? AND id=?", (user_id, str(note_id))).fetchone()
                if row:
                    conflicts.append({"note_id": str(note_id), "reason": "note_exists"})
        return self._response({"count": len(notes), "conflicts": conflicts, "requires_commit": True})

    def commit_import(self, user_id: str, payload: dict[str, Any], event_id: str) -> dict[str, Any]:
        notes = self._validate_import(user_id, payload)
        if not isinstance(event_id, str) or not event_id or len(event_id) > 128:
            raise SchedulerError("event_id is required")
        db = self._db()
        now = format_time(utc_now())
        created = []
        with self._transaction_guard():
            db.execute("BEGIN IMMEDIATE")
            try:
                replay = self._reserve_event(db, user_id, event_id, "import", now)
                if replay is not None:
                    return replay
                for item in notes:
                    note_id = str(item.get("note_id") or uuid.uuid4())
                    card_id = str(item.get("card_id") or uuid.uuid4())
                    deck = self._ensure_deck_in_transaction(db, user_id, item["deck"], now)
                    if db.execute("SELECT 1 FROM notes WHERE user_id=? AND id=?", (user_id, note_id)).fetchone():
                        raise Conflict(f"note already exists: {note_id}")
                    db.execute(
                        "INSERT INTO notes(id,user_id,deck_id,model,fields_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                        (note_id, user_id, deck["id"], str(item.get("model") or "Basic"), json.dumps(item["fields"], ensure_ascii=False),
                         json.dumps(item.get("tags") or [], ensure_ascii=False), now, now),
                    )
                    db.execute(
                        "INSERT INTO cards(id,user_id,note_id,deck_id,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                        (card_id, user_id, note_id, deck["id"], now, now, now),
                    )
                    created.append(card_id)
                response = self._response({"created_card_ids": created, "count": len(created)})
                db.execute("UPDATE scheduler_events SET response_json=? WHERE user_id=? AND event_id=?",
                           (json.dumps(response, ensure_ascii=False), user_id, event_id))
                db.execute("COMMIT")
                return response
            except Exception:
                db.execute("ROLLBACK")
                raise

    def export_snapshot(self, user_id: str) -> dict[str, Any]:
        with self._transaction_guard():
            return self._read_transaction(self._db(), user_id)

    def _export_snapshot(self, user_id: str) -> dict[str, Any]:
        self.validate_user(user_id)
        db = self._db()
        decks = [dict(row) for row in db.execute("SELECT * FROM decks WHERE user_id=? ORDER BY name", (user_id,)).fetchall()]
        notes = []
        for row in db.execute("SELECT n.*, d.name AS deck_name FROM notes n JOIN decks d ON d.id=n.deck_id AND d.user_id=n.user_id WHERE n.user_id=? ORDER BY n.created_at", (user_id,)).fetchall():
            item = dict(row)
            item["fields"] = json.loads(item.pop("fields_json"))
            item["tags"] = json.loads(item.pop("tags_json"))
            notes.append(item)
        cards = [dict(row) for row in db.execute("SELECT * FROM cards WHERE user_id=? ORDER BY created_at", (user_id,)).fetchall()]
        revlog = [dict(row) for row in db.execute("SELECT * FROM revlog WHERE user_id=? ORDER BY id", (user_id,)).fetchall()]
        return self._response({"format": self.data_version, "user_id": user_id, "decks": decks, "notes": notes, "cards": cards, "revlog": revlog})

    def import_snapshot(self, user_id: str, snapshot: dict[str, Any], event_id: str) -> dict[str, Any]:
        """Restore a scheduler-json-v1 snapshot without importing another user's namespace."""
        with self._transaction_guard():
            return self._import_snapshot(user_id, snapshot, event_id)

    def _import_snapshot(self, user_id: str, snapshot: dict[str, Any], event_id: str) -> dict[str, Any]:
        self.validate_user(user_id)
        if not isinstance(event_id, str) or not event_id or len(event_id) > 128:
            raise SchedulerError("event_id is required")
        if not isinstance(snapshot, dict) or snapshot.get("format") != self.data_version:
            raise SchedulerError("unsupported snapshot format")
        if snapshot.get("user_id") not in (None, user_id):
            raise SchedulerError("snapshot user does not match authenticated user")
        validation = self.validate_snapshot(user_id, snapshot)
        if not validation["data"]["valid"]:
            raise SchedulerError("snapshot contains invalid references or review events")
        notes = snapshot.get("notes")
        if not isinstance(notes, list) or len(notes) > MAX_IMPORT_NOTES:
            raise SchedulerError(f"snapshot notes must contain 0..{MAX_IMPORT_NOTES} items")
        db = self._db()
        db.execute("BEGIN IMMEDIATE")
        try:
            replay = self._reserve_event(db, user_id, event_id, "snapshot_restore", format_time(utc_now()))
            if replay is not None:
                return replay

            now = format_time(utc_now())
            snapshot_cards = snapshot.get("cards", [])
            cards_by_note = {str(card["note_id"]): card for card in snapshot_cards}
            target_cards: dict[str, str] = {}
            imported = 0
            for item in notes:
                note_id = str(item["id"])
                source_card = cards_by_note.get(note_id)
                card_id = str(source_card["id"]) if source_card else str(uuid.uuid4())
                deck_name = str(item.get("deck_name") or item.get("deck") or "").strip()
                deck = self._ensure_deck_in_transaction(db, user_id, deck_name, now)
                if db.execute("SELECT 1 FROM notes WHERE user_id=? AND id=?", (user_id, note_id)).fetchone():
                    raise Conflict(f"note already exists: {note_id}")
                fields = item.get("fields")
                tags = item.get("tags") or []
                if not isinstance(fields, dict) or not fields:
                    raise SchedulerError("each snapshot note needs non-empty fields")
                db.execute(
                    "INSERT INTO notes(id,user_id,deck_id,model,fields_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                    (note_id, user_id, deck["id"], str(item.get("model") or "Basic"),
                     json.dumps(fields, ensure_ascii=False), json.dumps(tags, ensure_ascii=False), now, now),
                )
                db.execute(
                    "INSERT INTO cards(id,user_id,note_id,deck_id,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                    (card_id, user_id, note_id, deck["id"], now, now, now),
                )
                target_cards[note_id] = card_id
                imported += 1

            # A snapshot restore is one transaction: content, schedule state,
            # review history, and the idempotency record either all commit or
            # all roll back.
            source_to_target = {str(card.get("id")): target_cards.get(str(card.get("note_id"))) for card in snapshot_cards}
            for source in snapshot_cards:
                card_id = source_to_target.get(str(source.get("id")))
                if not card_id:
                    continue
                db.execute("UPDATE cards SET state=?,due_at=?,stability_fast=?,stability=?,fsrs7_state_status=?,difficulty=?,elapsed_days=?,scheduled_days=?,learning_step=?,reps=?,lapses=?,last_review_at=?,version=?,updated_at=? WHERE user_id=? AND id=?",
                           (source.get("state", 0), source.get("due_at"), source.get("stability_fast", source.get("stability", 0)), source.get("stability", 0), source.get("fsrs7_state_status", "legacy-approximation"), source.get("difficulty", 0), source.get("elapsed_days", 0), source.get("scheduled_days", 0), source.get("learning_step", 0), source.get("reps", 0), source.get("lapses", 0), source.get("last_review_at"), source.get("version", 0), source.get("updated_at") or now, user_id, card_id))
            for entry in snapshot.get("revlog", []):
                target_card_id = source_to_target.get(str(entry["card_id"]), str(entry["card_id"]))
                db.execute("INSERT INTO revlog(user_id,card_id,event_id,rating,state_before,state_after,scheduled_days,elapsed_days,reviewed_at,old_version,new_version,response_time_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                           (user_id, target_card_id, entry["event_id"], entry["rating"], entry["state_before"], entry["state_after"], entry["scheduled_days"], entry["elapsed_days"], entry["reviewed_at"], entry["old_version"], entry["new_version"], entry.get("response_time_ms")))
            restored = self._response({"imported": imported, "count": imported,
                                       "created_card_ids": list(target_cards.values())})
            db.execute("UPDATE scheduler_events SET response_json=? WHERE user_id=? AND event_id=?",
                       (json.dumps(restored, ensure_ascii=False), user_id, event_id))
            db.execute("COMMIT")
        except Exception:
            db.execute("ROLLBACK")
            raise
        self._rebuild_legacy_fsrs7_memory()
        return restored

    def validate_snapshot(self, user_id: str, snapshot: dict[str, Any]) -> dict[str, Any]:
        """Read-only migration check; it never mutates the collection."""
        self.validate_user(user_id)
        if not isinstance(snapshot, dict) or snapshot.get("format") != self.data_version:
            raise SchedulerError("unsupported snapshot format")
        if snapshot.get("user_id") not in (None, user_id):
            raise SchedulerError("snapshot user does not match authenticated user")
        notes = snapshot.get("notes", [])
        cards = snapshot.get("cards", [])
        revlog = snapshot.get("revlog", [])
        if not all(isinstance(x, list) for x in (notes, cards, revlog)):
            raise SchedulerError("snapshot collections must be arrays")
        if len(notes) > MAX_IMPORT_NOTES or len(cards) > MAX_IMPORT_NOTES or len(revlog) > MAX_IMPORT_NOTES * 10:
            raise SchedulerError("snapshot exceeds import limits")
        decks = snapshot.get("decks", [])
        if not isinstance(decks, list) or len(decks) > MAX_IMPORT_NOTES:
            raise SchedulerError("snapshot decks must be an array within import limits")

        def ids(items: list[dict[str, Any]], key: str, collection: str) -> set[str]:
            result: set[str] = set()
            for item in items:
                if not isinstance(item, dict):
                    raise SchedulerError(f"snapshot {collection} entries must be objects")
                value = self.validate_external_id(item.get(key), f"{collection}.{key}")
                if value is None or value in result:
                    raise SchedulerError(f"snapshot {collection} IDs must be present and unique")
                result.add(value)
            return result

        deck_ids = ids(decks, "id", "decks")
        note_ids = ids(notes, "id", "notes")
        card_ids = ids(cards, "id", "cards")
        event_ids: set[str] = set()
        duplicate_event_ids: list[str] = []
        for entry in revlog:
            if not isinstance(entry, dict):
                raise SchedulerError("snapshot revlog entries must be objects")
            event_id = self.validate_external_id(entry.get("event_id"), "revlog.event_id")
            if event_id in event_ids and event_id not in duplicate_event_ids:
                duplicate_event_ids.append(event_id)
            if event_id:
                event_ids.add(event_id)
        missing_decks = [item.get("deck_id") for item in notes if str(item.get("deck_id")) not in deck_ids]
        missing_notes = [item.get("note_id") for item in cards if str(item.get("note_id")) not in note_ids]
        missing_cards = [item.get("card_id") for item in revlog if str(item.get("card_id")) not in card_ids]
        missing_card_decks = [item.get("deck_id") for item in cards
                              if str(item.get("deck_id")) not in deck_ids]
        card_note_ids = [item.get("note_id") for item in cards]
        duplicate_card_note_ids = sorted({value for value in card_note_ids
                                          if value is not None and card_note_ids.count(value) > 1})
        missing_revlog_fields = [entry.get("event_id") for entry in revlog
                                 if self.validate_external_id(entry.get("event_id"), "revlog.event_id") is None]
        return self._response({"valid": not any((missing_decks, missing_notes, missing_cards, duplicate_event_ids, missing_card_decks, duplicate_card_note_ids, missing_revlog_fields)),
                               "notes": len(notes), "cards": len(cards), "revlog": len(revlog),
                               "missing_deck_ids": missing_decks, "missing_note_ids": missing_notes,
                               "missing_card_ids": missing_cards, "duplicate_event_ids": duplicate_event_ids,
                               # Keep the legacy field for callers that used
                               # it as a separate orphan diagnostic; the
                               # canonical missing-note list carries the ID.
                               "orphan_card_note_ids": [],
                               "missing_note_deck_ids": missing_decks,
                               "missing_card_deck_ids": missing_card_decks,
                               "duplicate_card_note_ids": duplicate_card_note_ids,
                               "missing_revlog_event_ids": missing_revlog_fields})

    def _card_payload(self, user_id: str, card_id: str) -> dict[str, Any]:
        row = self._db().execute(
            "SELECT c.*, n.model, n.fields_json, n.tags_json, d.name AS deck_name "
            "FROM cards c JOIN notes n ON n.id=c.note_id AND n.user_id=c.user_id "
            "JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
            "WHERE c.user_id=? AND c.id=?", (user_id, card_id)
        ).fetchone()
        if row is None:
            raise NotFound("card not found")
        payload = dict(row)
        payload["fields"] = json.loads(payload.pop("fields_json"))
        payload["tags"] = json.loads(payload.pop("tags_json"))
        payload["state_name"] = state_name(State(int(payload["state"])))
        payload.pop("user_id", None)
        return payload

    def due_cards(self, user_id: str, deck_name: str | None = None,
                  limit: int = 20, now: str | None = None) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        try:
            limit = max(1, min(MAX_LIMIT, int(limit)))
        except (TypeError, ValueError) as exc:
            raise SchedulerError("limit must be an integer") from exc
        at = parse_time(now) if now else utc_now()
        params: list[Any] = [user_id, format_time(at)]
        sql = ("SELECT c.*, n.model, n.fields_json, n.tags_json, d.name AS deck_name "
               "FROM cards c JOIN notes n ON n.id=c.note_id AND n.user_id=c.user_id "
               "JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
               "WHERE c.user_id=? AND c.due_at<=?")
        if deck_name:
            sql += " AND d.name=?"
            params.append(str(deck_name))
        sql += " ORDER BY c.due_at, c.created_at LIMIT ?"
        params.append(limit)
        rows = self._db().execute(sql, params).fetchall()
        return self._response([self._card_payload(user_id, row["id"]) for row in rows])

    def all_cards(self, user_id: str, deck_name: str | None = None,
                  limit: int = MAX_LIMIT) -> dict[str, Any]:
        """Return the authenticated user's card state, including non-due cards."""
        user_id = self.validate_user(user_id)
        try:
            limit = max(1, min(MAX_LIMIT, int(limit)))
        except (TypeError, ValueError) as exc:
            raise SchedulerError("limit must be an integer") from exc
        params: list[Any] = [user_id]
        sql = ("SELECT c.id FROM cards c JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
               "WHERE c.user_id=?")
        if deck_name:
            sql += " AND d.name=?"
            params.append(str(deck_name))
        sql += " ORDER BY c.updated_at DESC, c.created_at LIMIT ?"
        params.append(limit)
        rows = self._db().execute(sql, params).fetchall()
        return self._response([self._card_payload(user_id, row["id"]) for row in rows])

    def pace_estimate(self, user_id: str, deck_name: str | None = None,
                      new_limit: int = 20, now: str | None = None) -> dict[str, Any]:
        """Estimate today's due and new-card time from this user's measured reviews."""
        user_id = self.validate_user(user_id)
        try:
            new_limit = max(0, min(MAX_LIMIT, int(new_limit)))
        except (TypeError, ValueError) as exc:
            raise SchedulerError("new_limit must be an integer") from exc
        at = format_time(parse_time(now) if now else utc_now())
        params: list[Any] = [user_id, at]
        deck_filter = ""
        if deck_name:
            deck_filter = " AND d.name=?"
            params.append(str(deck_name))
        counts = self._db().execute(
            "SELECT c.state,COUNT(*) AS count FROM cards c JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
            "WHERE c.user_id=? AND c.due_at<=?" + deck_filter + " GROUP BY c.state", params).fetchall()
        due_counts = {int(row["state"]): int(row["count"]) for row in counts}
        review_count = sum(count for state, count in due_counts.items() if state != int(State.New))
        new_available = due_counts.get(int(State.New), 0)
        new_count = min(new_limit, new_available)
        time_params: list[Any] = [user_id]
        time_filter = ""
        if deck_name:
            time_filter = " AND d.name=?"
            time_params.append(str(deck_name))
        samples = [int(row[0]) for row in self._db().execute(
            "SELECT r.response_time_ms FROM revlog r JOIN cards c ON c.id=r.card_id AND c.user_id=r.user_id "
            "JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
            "WHERE r.user_id=? AND r.response_time_ms BETWEEN 250 AND 600000" + time_filter +
            " ORDER BY r.reviewed_at DESC LIMIT 200", time_params).fetchall()]
        average_ms = (sum(samples) / len(samples)) if samples else None
        # Pace Estimator-style fallback is intentionally labeled; learning cards
        # take multiple exposures, so new-card time is not treated as one answer.
        review_ms = average_ms if average_ms is not None else 30_000
        new_ms = average_ms if average_ms is not None else 30_000
        due_seconds = round(review_count * review_ms / 1000)
        new_seconds = round(new_count * new_ms / 1000 * 3)
        confidence = "high" if len(samples) >= 50 else "medium" if len(samples) >= 10 else "low"
        return self._response({
            "due_review_count": review_count, "new_card_count": new_count,
            "new_cards_available": new_available, "response_time_sample_count": len(samples),
            "average_response_seconds": round(average_ms / 1000, 1) if average_ms is not None else None,
            "estimate_source": "recent-measured-response-times" if samples else "fallback-30s-per-answer",
            "confidence": confidence, "new_card_learning_exposures_assumed": 3,
            "estimated_due_seconds": due_seconds, "estimated_new_seconds": new_seconds,
            "estimated_total_seconds": due_seconds + new_seconds,
        })

    def cross_scenario_mastery(self, user_id: str, deck_name: str | None = None) -> dict[str, Any]:
        """Aggregate review evidence linked by `concept:` and `scenario:` note tags."""
        user_id = self.validate_user(user_id)
        params: list[Any] = [user_id]
        deck_filter = ""
        if deck_name:
            deck_filter = " AND d.name=?"
            params.append(str(deck_name))
        rows = self._db().execute(
            "SELECT r.rating,r.card_id,r.reviewed_at,n.tags_json,d.name AS deck_name "
            "FROM revlog r JOIN cards c ON c.id=r.card_id AND c.user_id=r.user_id "
            "JOIN notes n ON n.id=c.note_id AND n.user_id=c.user_id "
            "JOIN decks d ON d.id=c.deck_id AND d.user_id=c.user_id "
            "WHERE r.user_id=?" + deck_filter + " ORDER BY r.reviewed_at", params).fetchall()
        concepts: dict[str, dict[str, Any]] = {}
        for row in rows:
            tags = json.loads(row["tags_json"] or "[]")
            concept_ids = {tag.split(":", 1)[1] for tag in tags if isinstance(tag, str) and tag.startswith("concept:") and tag.split(":", 1)[1]}
            scenario_ids = {tag.split(":", 1)[1] for tag in tags if isinstance(tag, str) and tag.startswith("scenario:") and tag.split(":", 1)[1]}
            for concept_id in concept_ids:
                item = concepts.setdefault(concept_id, {"concept_id": concept_id, "evidence_count": 0, "successful_reviews": 0, "ratings": [], "scenarios": set(), "cards": set()})
                item["evidence_count"] += 1
                item["successful_reviews"] += int(int(row["rating"]) >= int(Rating.Good))
                item["ratings"].append(int(row["rating"]))
                item["scenarios"].update(scenario_ids)
                item["cards"].add(str(row["card_id"]))
        result = []
        for item in concepts.values():
            coverage = len(item["scenarios"])
            result.append({
                "concept_id": item["concept_id"], "evidence_count": item["evidence_count"],
                "card_count": len(item["cards"]), "scenario_count": coverage,
                "scenario_ids": sorted(item["scenarios"]),
                "success_rate": round(item["successful_reviews"] / item["evidence_count"], 3),
                "average_rating": round(sum(item["ratings"]) / item["evidence_count"], 2),
                "mastery_status": "cross-scenario-evidence" if coverage >= 2 else "single-scenario-only" if coverage == 1 else "scenario-not-tagged",
            })
        return self._response(sorted(result, key=lambda item: item["concept_id"]))

    def preview(self, user_id: str, card_id: str, now: str | None = None) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        row = self._db().execute("SELECT * FROM cards WHERE user_id=? AND id=?", (user_id, card_id)).fetchone()
        if row is None:
            raise NotFound("card not found")
        at = parse_time(now) if now else utc_now()
        card = card_from_row(row)
        options = {}
        for rating, info in make_scheduler().repeat(card, at).items():
            options[rating_name(rating)] = {
                "due_at": format_time(info.card.due),
                "scheduled_days": info.card.scheduled_days,
                "state": state_name(info.card.state),
            }
        return self._response({"card": self._card_payload(user_id, card_id), "options": options})

    def answer(self, user_id: str, card_id: str, rating: Any, event_id: str,
               expected_version: int | None = None, now: str | None = None,
               response_time_ms: int | None = None) -> dict[str, Any]:
        user_id = self.validate_user(user_id)
        if not isinstance(event_id, str) or not event_id or len(event_id) > 128:
            raise SchedulerError("event_id is required")
        if response_time_ms is not None:
            if isinstance(response_time_ms, bool) or not isinstance(response_time_ms, int) or not 0 <= response_time_ms <= 3_600_000:
                raise SchedulerError("response_time_ms must be an integer from 0 to 3600000")
        rating_obj = rating_from_value(rating)
        # SQLite uses a file mutex; PostgreSQL coordinates workers with row locks.
        lock = self._transaction_guard()
        db = self._db()
        with lock:
            try:
                db.execute("BEGIN IMMEDIATE")
                replay = self._reserve_event(db, user_id, event_id, "answer", format_time(utc_now()))
                if replay is not None:
                    return replay
                query = "SELECT * FROM cards WHERE user_id=? AND id=?"
                if self.is_postgres:
                    query += " FOR UPDATE"
                row = db.execute(query, (user_id, card_id)).fetchone()
                if row is None:
                    raise NotFound("card not found")
                if expected_version is not None and int(expected_version) != int(row["version"]):
                    raise Conflict("card version has changed")
                at = parse_time(now) if now else utc_now()
                old_card = card_from_row(row)
                new_card, review_log = make_scheduler().review_card(old_card, rating_obj, at)
                values = card_values(new_card)
                old_version = int(row["version"])
                new_version = old_version + 1
                response = self._response({
                    "card": self._card_payload_after_values(user_id, card_id, values, new_version),
                    "review": {"rating": rating_name(rating_obj), "scheduled_days": review_log.scheduled_days,
                                "elapsed_days": review_log.elapsed_days, "reviewed_at": format_time(review_log.review),
                                "response_time_ms": response_time_ms},
                })
                updated = db.execute(
                    "UPDATE cards SET state=?,due_at=?,stability_fast=?,stability=?,difficulty=?,elapsed_days=?,scheduled_days=?,learning_step=?,fsrs7_state_status='native',"
                    "reps=?,lapses=?,last_review_at=?,version=?,updated_at=? WHERE user_id=? AND id=? AND version=?",
                    (values["state"], values["due_at"], values["stability_fast"], values["stability"], values["difficulty"], values["elapsed_days"],
                     values["scheduled_days"], values["learning_step"], values["reps"], values["lapses"], values["last_review_at"], new_version,
                     format_time(at), user_id, card_id, old_version),
                )
                if updated.rowcount != 1:
                    raise Conflict("card version has changed")
                db.execute(
                    "INSERT INTO revlog(user_id,card_id,event_id,rating,state_before,state_after,scheduled_days,elapsed_days,reviewed_at,old_version,new_version,response_time_ms) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                    (user_id, card_id, event_id, int(rating_obj), int(old_card["state"]), values["state"], review_log.scheduled_days,
                     review_log.elapsed_days, format_time(review_log.review), old_version, new_version, response_time_ms),
                )
                db.execute("UPDATE scheduler_events SET response_json=?,created_at=? WHERE user_id=? AND event_id=?",
                           (json.dumps(response, ensure_ascii=False), format_time(at), user_id, event_id))
                db.execute("COMMIT")
            except Exception:
                db.execute("ROLLBACK")
                raise
            return response

    def _card_payload_after_values(self, user_id: str, card_id: str, values: dict[str, Any], version: int) -> dict[str, Any]:
        payload = self._card_payload(user_id, card_id)
        payload.update(values)
        payload["version"] = version
        payload["state_name"] = state_name(State(int(values["state"])))
        return payload


class ShardedSchedulerService:
    """Request router that opens one normal service per user shard."""

    version = SchedulerService.version
    data_version = SchedulerService.data_version
    storage_mode = "sqlite-user-sharded"
    scaling_status = "horizontal-ready-user-sharding"

    def __init__(self, router: ShardRouter):
        self.router = router
        self._services: dict[Path, SchedulerService] = {}
        self._guard = threading.Lock()

    def _service(self, user_id: str) -> SchedulerService:
        path = self.router.db_path(user_id)
        with self._guard:
            service = self._services.get(path)
            if service is None:
                service = SchedulerService(path)
                self._services[path] = service
            return service

    def close(self) -> None:
        with self._guard:
            services = list(self._services.values())
            self._services.clear()
        for service in services:
            service.close()

    def release_thread_connection(self) -> None:
        """Release a worker-thread checkout from its active user shard."""
        with self._guard:
            services = list(self._services.values())
        for service in services:
            service.release_thread_connection()

    def health_metadata(self) -> dict[str, object]:
        return {**self.router.metadata(), "shard_root_configured": True}

    def _normalize_response(self, response: Any) -> Any:
        """Expose the router's storage mode on every routed business response.

        Each shard is backed by a normal ``SchedulerService`` instance, whose
        response metadata correctly describes that instance as single-writer
        SQLite.  At the HTTP boundary the router is the service that callers
        observe, so returning the child metadata would falsely advertise the
        deployment as non-horizontal even though user requests are routed to
        independent shards.
        """
        if not isinstance(response, dict) or response.get("data_version") != self.data_version:
            return response
        normalized = dict(response)
        normalized["storage_mode"] = self.storage_mode
        normalized["scaling_status"] = self.scaling_status
        return normalized

    def __getattr__(self, name: str):
        method = getattr(SchedulerService, name, None)
        if method is None or name.startswith("_"):
            raise AttributeError(name)
        if name in {"close", "reopen", "connection", "health_metadata"}:
            raise AttributeError(name)

        def routed(user_id, *args, **kwargs):
            response = getattr(self._service(user_id), name)(user_id, *args, **kwargs)
            return self._normalize_response(response)

        return routed
