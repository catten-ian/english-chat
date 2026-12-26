"""One-shot, atomic migration from disposable SQLite scheduler stores."""

from __future__ import annotations

import argparse
import os
import sqlite3
from pathlib import Path
from typing import Any

from .db import open_postgres_pool


TABLES = ("decks", "notes", "cards", "revlog", "scheduler_events")
_MIGRATION_BATCH = 500


def _source_connection(path: Path) -> sqlite3.Connection:
    if not path.is_file():
        raise FileNotFoundError(f"SQLite source does not exist: {path}")
    connection = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=15)
    connection.row_factory = sqlite3.Row
    integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
    if integrity != "ok":
        connection.close()
        raise ValueError(f"SQLite integrity check failed for {path}: {integrity}")
    violations = connection.execute("PRAGMA foreign_key_check").fetchmany(1)
    if violations:
        connection.close()
        raise ValueError(f"SQLite source has foreign-key violations: {path}")
    tables = {row[0] for row in connection.execute(
        "SELECT name FROM sqlite_master WHERE type='table'")}
    if not set(TABLES).issubset(tables):
        connection.close()
        raise ValueError(f"SQLite source is not a scheduler database: {path}")
    return connection


def _users(connection: sqlite3.Connection) -> set[str]:
    users: set[str] = set()
    for table in TABLES:
        users.update(str(row[0]) for row in connection.execute(
            f"SELECT DISTINCT user_id FROM {table}"))
    return users


def _copy_table(source: sqlite3.Connection, target: Any, table: str) -> int:
    source_columns = [row[1] for row in source.execute(f"PRAGMA table_info({table})")]
    columns = list(source_columns)
    if table == "revlog":
        # SQLite AUTOINCREMENT values are local to a shard; the durable
        # user/event key and reviewed_at carry identity and chronology.
        columns.remove("id")
    defaults = {
        "cards": {"stability_fast": "stability", "fsrs7_state_status": "legacy-approximation", "learning_step": 0},
        "revlog": {"response_time_ms": None},
    }.get(table, {})
    for name in defaults:
        if name not in columns:
            columns.append(name)
    names = ",".join(columns)
    placeholders = ",".join("?" for _ in columns)
    select_names = ",".join(name for name in columns if name in source_columns)
    cursor = source.execute(f"SELECT {select_names} FROM {table}")
    count = 0
    while rows := cursor.fetchmany(_MIGRATION_BATCH):
        for row in rows:
            target.execute(f"INSERT INTO {table}({names}) VALUES({placeholders})",
                           tuple(row[column] if column in source_columns else
                                 (row[defaults[column]] if defaults[column] == "stability" else defaults[column])
                                 for column in columns))
        count += len(rows)
    return count


def migrate_sqlite_to_postgres(sources: list[str | Path], database_url: str) -> dict[str, Any]:
    """Copy one SQLite DB or its user shards into an empty PostgreSQL schema.

    All sources are validated before target mutation. Data inserts share one
    PostgreSQL transaction, so conflicts or broken references roll back every
    copied row and leave the destination unpublished.
    """
    paths = [Path(path).resolve() for path in sources]
    if not paths:
        raise ValueError("at least one SQLite source is required")
    opened: list[sqlite3.Connection] = []
    pool = None
    try:
        seen_users: set[str] = set()
        expected: dict[str, int] = {table: 0 for table in TABLES}
        for path in paths:
            source = _source_connection(path)
            opened.append(source)
            overlap = seen_users.intersection(_users(source))
            if overlap:
                raise ValueError("a user appears in more than one SQLite source")
            seen_users.update(_users(source))
            for table in TABLES:
                expected[table] += int(source.execute(
                    f"SELECT COUNT(*) FROM {table}").fetchone()[0])

        pool = open_postgres_pool(database_url)
        target = pool.acquire()
        try:
            target.execute("BEGIN")
            for table in TABLES:
                count = int(target.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
                if count:
                    raise ValueError("PostgreSQL destination must be empty before migration")
            actual: dict[str, int] = {table: 0 for table in TABLES}
            for source in opened:
                for table in TABLES:
                    actual[table] += _copy_table(source, target, table)
            for table in TABLES:
                if actual[table] != expected[table]:
                    raise RuntimeError(f"migration row count mismatch for {table}")
            target.execute("COMMIT")
        except Exception:
            target.execute("ROLLBACK")
            raise
        finally:
            target.release()
        return {"source_count": len(paths), "user_count": len(seen_users),
                "rows": actual, "destination": "postgresql"}
    finally:
        for source in opened:
            source.close()
        if pool is not None:
            pool.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="+", type=Path,
                        help="SQLite scheduler DBs or shard files; never a live Anki collection")
    args = parser.parse_args()
    database_url = os.environ.get("AI_EN_SCHEDULER_DATABASE_URL", "").strip()
    if not database_url:
        parser.error("AI_EN_SCHEDULER_DATABASE_URL must target an empty disposable PostgreSQL database")
    result = migrate_sqlite_to_postgres(args.sources, database_url)
    print(result)


if __name__ == "__main__":
    main()
