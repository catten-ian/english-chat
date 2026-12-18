"""SQLite and PostgreSQL connection management for the scheduler."""

from __future__ import annotations

import sqlite3
import re
from pathlib import Path
from typing import Any


SCHEMA_VERSION = 2
_POSTGRES_PREFIXES = ("postgres://", "postgresql://")
_POSTGRES_SCHEMA_INIT_LOCK = 0x414E4B495F534348


def is_postgres_url(value: str | Path) -> bool:
    if not isinstance(value, str):
        return False
    normalized = value.strip().lower()
    # psycopg's make_conninfo emits ``user=... host=...`` key/value form.
    return normalized.startswith(_POSTGRES_PREFIXES) or bool(
        re.match(r"^[a-z_][a-z0-9_]*\s*=", normalized)
    )


def open_database(path: str | Path) -> sqlite3.Connection:
    """Open the SQLite compatibility store with concurrent-reader defaults."""
    if is_postgres_url(path):
        raise ValueError("use open_postgres_pool for a PostgreSQL URL")
    db_path = Path(path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=15.0, isolation_level=None,
                           check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    conn.execute("PRAGMA synchronous = NORMAL")
    apply_schema(conn)
    return conn


def apply_schema(conn: sqlite3.Connection) -> None:
    schema_path = Path(__file__).with_name("schema.sql")
    conn.executescript(schema_path.read_text(encoding="utf-8"))
    _migrate_schema(conn)
    _validate_schema_version(conn.execute(
        "SELECT value FROM scheduler_meta WHERE key = 'schema_version'"
    ).fetchone())


def _migrate_schema(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT value FROM scheduler_meta WHERE key='schema_version'").fetchone()
    version = int(row[0]) if row else 0
    if version >= SCHEMA_VERSION:
        return
    if version != 1:
        raise RuntimeError(f"unsupported scheduler schema migration: {version} -> {SCHEMA_VERSION}")
    with conn:
        card_columns = {item[1] for item in conn.execute("PRAGMA table_info(cards)")}
        if "stability_fast" not in card_columns:
            conn.execute("ALTER TABLE cards ADD COLUMN stability_fast REAL NOT NULL DEFAULT 0")
            conn.execute("UPDATE cards SET stability_fast=stability")
        if "fsrs7_state_status" not in card_columns:
            conn.execute("ALTER TABLE cards ADD COLUMN fsrs7_state_status TEXT NOT NULL DEFAULT 'legacy-approximation'")
            conn.execute("UPDATE cards SET fsrs7_state_status='legacy-approximation'")
        if "learning_step" not in card_columns:
            conn.execute("ALTER TABLE cards ADD COLUMN learning_step INTEGER NOT NULL DEFAULT 0")
        revlog_columns = {item[1] for item in conn.execute("PRAGMA table_info(revlog)")}
        if "response_time_ms" not in revlog_columns:
            conn.execute("ALTER TABLE revlog ADD COLUMN response_time_ms INTEGER")
        conn.execute("UPDATE scheduler_meta SET value=? WHERE key='schema_version'", (str(SCHEMA_VERSION),))


def _validate_schema_version(row: Any) -> None:
    if row is None:
        raise RuntimeError("scheduler schema version is missing")
    try:
        version = int(row[0])
    except (TypeError, ValueError) as exc:
        raise RuntimeError("invalid scheduler schema version") from exc
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"unsupported future scheduler schema version: {version}")
    if version < SCHEMA_VERSION:
        raise RuntimeError(f"scheduler schema migration required: {version} -> {SCHEMA_VERSION}")


def _qmark_to_pyformat(sql: str) -> str:
    """Translate DB-API qmark parameters without touching quoted SQL text."""
    output: list[str] = []
    quote: str | None = None
    line_comment = False
    block_comment = False
    index = 0
    while index < len(sql):
        char = sql[index]
        pair = sql[index:index + 2]
        if line_comment:
            output.append(char)
            line_comment = char != "\n"
        elif block_comment:
            output.append(char)
            if pair == "*/":
                output.append("/")
                index += 1
                block_comment = False
        elif quote is None and pair == "--":
            output.extend(pair)
            index += 1
            line_comment = True
        elif quote is None and pair == "/*":
            output.extend(pair)
            index += 1
            block_comment = True
        elif quote:
            output.append(char)
            if char == quote:
                if index + 1 < len(sql) and sql[index + 1] == quote:
                    output.append(sql[index + 1])
                    index += 1
                else:
                    quote = None
        elif char in ("'", '"'):
            quote = char
            output.append(char)
        elif char == "?":
            output.append("%s")
        else:
            output.append(char)
        index += 1
    return "".join(output)


class _HybridRow(dict):
    """Mapping row that also preserves sqlite3.Row's integer indexing."""

    def __init__(self, values: dict[str, Any], names: list[str]):
        super().__init__(values)
        self._values = [values[name] for name in names]

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)


class _Cursor:
    def __init__(self, cursor: Any):
        self._cursor = cursor
        self._names = [column.name for column in (cursor.description or [])]

    @property
    def rowcount(self) -> int:
        return self._cursor.rowcount

    def _row(self, row: Any) -> _HybridRow | None:
        if row is None:
            return None
        return _HybridRow(dict(row), self._names)

    def fetchone(self) -> _HybridRow | None:
        return self._row(self._cursor.fetchone())

    def fetchall(self) -> list[_HybridRow]:
        return [self._row(row) for row in self._cursor.fetchall()]


class PostgresConnection:
    supports_row_locks = True

    def __init__(self, pool: Any, raw: Any):
        self._pool = pool
        self._raw = raw
        self._released = False

    def execute(self, sql: str, parameters: Any = ()) -> _Cursor:
        if self._released:
            raise RuntimeError("PostgreSQL connection has been released")
        if sql.strip().upper() == "BEGIN IMMEDIATE":
            sql = "BEGIN"
        return _Cursor(self._raw.execute(_qmark_to_pyformat(sql), parameters or ()))

    def release(self) -> None:
        if not self._released:
            self._released = True
            self._pool.putconn(self._raw)


class PostgresPool:
    """Small process-local pool; durable coordination is provided by PostgreSQL."""

    def __init__(self, url: str, min_size: int = 1, max_size: int = 12,
                 timeout: float = 10.0):
        from psycopg_pool import ConnectionPool
        from psycopg.rows import dict_row

        self._pool = ConnectionPool(
            conninfo=url,
            min_size=min_size,
            max_size=max_size,
            timeout=timeout,
            kwargs={"autocommit": True, "row_factory": dict_row},
            open=True,
        )
        self._pool.wait(timeout=timeout)

    def acquire(self, timeout: float = 10.0) -> PostgresConnection:
        return PostgresConnection(self._pool, self._pool.getconn(timeout=timeout))

    def close(self) -> None:
        self._pool.close()


def open_postgres_pool(url: str, max_size: int = 12) -> PostgresPool:
    """Open PostgreSQL, serialize schema initialization, and verify its version."""
    if not is_postgres_url(url):
        raise ValueError("a PostgreSQL URL is required")
    pool = PostgresPool(url, max_size=max_size)
    try:
        schema_path = Path(__file__).with_name("schema.postgres.sql")
        connection = pool.acquire()
        try:
            # Serialize only startup DDL; review transactions remain concurrent.
            connection.execute("SELECT pg_advisory_lock(?)", (_POSTGRES_SCHEMA_INIT_LOCK,))
            for statement in schema_path.read_text(encoding="utf-8").split(";"):
                if statement.strip():
                    connection.execute(statement)
            row = connection.execute(
                "SELECT value FROM scheduler_meta WHERE key = 'schema_version'"
            ).fetchone()
            version = int(row[0]) if row else 0
            if version == 1:
                card_columns = {item[0] for item in connection.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_name='cards'").fetchall()}
                if "stability_fast" not in card_columns:
                    connection.execute("ALTER TABLE cards ADD COLUMN stability_fast DOUBLE PRECISION NOT NULL DEFAULT 0")
                    connection.execute("UPDATE cards SET stability_fast=stability")
                if "fsrs7_state_status" not in card_columns:
                    connection.execute("ALTER TABLE cards ADD COLUMN fsrs7_state_status TEXT NOT NULL DEFAULT 'legacy-approximation'")
                    connection.execute("UPDATE cards SET fsrs7_state_status='legacy-approximation'")
                if "learning_step" not in card_columns:
                    connection.execute("ALTER TABLE cards ADD COLUMN learning_step INTEGER NOT NULL DEFAULT 0")
                revlog_columns = {item[0] for item in connection.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_name='revlog'").fetchall()}
                if "response_time_ms" not in revlog_columns:
                    connection.execute("ALTER TABLE revlog ADD COLUMN response_time_ms INTEGER")
                connection.execute("UPDATE scheduler_meta SET value=? WHERE key='schema_version'", (str(SCHEMA_VERSION),))
                row = connection.execute("SELECT value FROM scheduler_meta WHERE key='schema_version'").fetchone()
            _validate_schema_version(row)
        finally:
            try:
                connection.execute("SELECT pg_advisory_unlock(?)", (_POSTGRES_SCHEMA_INIT_LOCK,))
            finally:
                connection.release()
    except Exception:
        pool.close()
        raise
    return pool
