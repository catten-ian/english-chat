"""Offline migration between deterministic user-shard layouts."""

from __future__ import annotations

import os
import shutil
import sqlite3
import uuid
from pathlib import Path
from typing import Iterable

from .backup import verify_database
from .db import open_database
from .sharding import ShardRouter


_TABLES = {
    "decks": ("id", "user_id", "name", "created_at", "updated_at"),
    "notes": ("id", "user_id", "deck_id", "model", "fields_json", "tags_json", "created_at", "updated_at"),
    "cards": ("id", "user_id", "note_id", "deck_id", "ordinal", "state", "due_at", "stability_fast", "fsrs7_state_status", "stability", "difficulty", "elapsed_days", "scheduled_days", "learning_step", "reps", "lapses", "last_review_at", "version", "created_at", "updated_at"),
    "revlog": ("user_id", "card_id", "event_id", "rating", "state_before", "state_after", "scheduled_days", "elapsed_days", "reviewed_at", "old_version", "new_version", "response_time_ms"),
    "scheduler_events": ("user_id", "event_id", "kind", "response_json", "created_at"),
}
_COPY_ORDER = ("decks", "notes", "cards", "revlog", "scheduler_events")


def _is_nested(parent: Path, child: Path) -> bool:
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def _source_files(router: ShardRouter) -> list[Path]:
    if not router.root.is_dir():
        raise FileNotFoundError(f"shard root does not exist: {router.root}")
    return [router.root / f"shard-{index:04d}.db" for index in range(router.shard_count)
            if (router.root / f"shard-{index:04d}.db").exists()]


def _users_in_connection(conn: sqlite3.Connection) -> set[str]:
    users: set[str] = set()
    for table in _COPY_ORDER:
        for row in conn.execute(f"SELECT DISTINCT user_id FROM {table}"):
            users.add(str(row[0]))
    return users


def _validate_source_files(files: Iterable[Path]) -> dict[str, Path]:
    ownership: dict[str, Path] = {}
    for source in files:
        checked = verify_database(source)
        if not checked["ok"]:
            raise RuntimeError(f"invalid source shard: {source}")
        conn = None
        try:
            conn = sqlite3.connect(f"file:{source}?mode=ro", uri=True, timeout=15)
            conn.row_factory = sqlite3.Row
            for user_id in _users_in_connection(conn):
                ShardRouter.validate_user(user_id)
                previous = ownership.get(user_id)
                if previous is not None and previous != source:
                    raise ValueError(f"user appears in multiple source shards: {user_id}")
                ownership[user_id] = source
        except sqlite3.DatabaseError as exc:
            raise RuntimeError(f"invalid scheduler schema in source shard: {source}") from exc
        finally:
            if conn is not None:
                conn.close()
    return ownership


def _insert_rows(targets: dict[int, sqlite3.Connection], router: ShardRouter, source: Path) -> int:
    conn = sqlite3.connect(f"file:{source}?mode=ro", uri=True, timeout=15)
    conn.row_factory = sqlite3.Row
    copied = 0
    try:
        for table in _COPY_ORDER:
            columns = _TABLES[table]
            source_columns = {item[1] for item in conn.execute(f"PRAGMA table_info({table})")}
            defaults = {"stability_fast": "stability", "fsrs7_state_status": "legacy-approximation", "learning_step": 0} if table == "cards" else {"response_time_ms": None} if table == "revlog" else {}
            select_columns = [column for column in columns if column in source_columns]
            order = " ORDER BY id" if table in {"decks", "notes", "cards"} else " ORDER BY rowid"
            for row in conn.execute(f"SELECT {', '.join(select_columns)} FROM {table}{order}"):
                target_index = router.shard_index(str(row["user_id"]))
                target = targets[target_index]
                placeholders = ",".join("?" for _ in columns)
                values = tuple(row[column] if column in source_columns else
                               (row[defaults[column]] if defaults[column] == "stability" else defaults[column])
                               for column in columns)
                target.execute(
                    f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({placeholders})",
                    values,
                )
                copied += 1
    finally:
        conn.close()
    return copied


def reshard(source_root: str | Path, source_count: int, destination_root: str | Path,
            destination_count: int) -> dict[str, object]:
    """Rebuild a shard tree offline and atomically publish the new layout.

    The destination must not exist. Source files are read-only, and a failed
    migration removes only its temporary output tree.
    """
    source_router = ShardRouter(source_root, source_count)
    destination_router = ShardRouter(destination_root, destination_count)
    source_path = source_router.root.resolve()
    destination_path = destination_router.root.resolve()
    if source_path == destination_path or _is_nested(source_path, destination_path) or _is_nested(destination_path, source_path):
        raise ValueError("source and destination shard roots must be separate")
    if destination_path.exists():
        raise FileExistsError(f"destination shard root already exists: {destination_path}")
    files = _source_files(source_router)
    ownership = _validate_source_files(files)
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination_path.parent / f".{destination_path.name}.reshard-{uuid.uuid4().hex}.tmp"
    targets: dict[int, sqlite3.Connection] = {}
    copied = 0
    try:
        temporary.mkdir(parents=False)
        for index in range(destination_router.shard_count):
            target = open_database(temporary / f"shard-{index:04d}.db")
            target.execute("BEGIN IMMEDIATE")
            targets[index] = target
        for source in files:
            copied += _insert_rows(targets, destination_router, source)
        for target in targets.values():
            target.commit()
        for target in targets.values():
            target.close()
        targets.clear()
        for index in range(destination_router.shard_count):
            result = verify_database(temporary / f"shard-{index:04d}.db")
            if not result["ok"]:
                raise RuntimeError(f"resharded shard failed integrity check: {index}")
        if destination_path.exists():
            raise FileExistsError(f"destination shard root appeared during migration: {destination_path}")
        os.replace(temporary, destination_path)
        return {"source_shards": len(files), "destination_shards": destination_router.shard_count,
                "users": len(ownership), "rows": copied, "destination": str(destination_path)}
    except Exception:
        for target in targets.values():
            try:
                target.rollback()
            except Exception:
                pass
            try:
                target.close()
            except Exception:
                pass
        shutil.rmtree(temporary, ignore_errors=True)
        raise
