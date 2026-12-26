"""Opt-in PostgreSQL migration and independent-worker acceptance tests.

Set AI_EN_SCHEDULER_TEST_DATABASE_URL to a disposable local database URL. The
tests create and drop a uniquely named schema; they never touch Anki profiles.
"""

from __future__ import annotations

import concurrent.futures
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from .migrate import migrate_sqlite_to_postgres
from .service import SchedulerService


TEST_DATABASE_URL = os.environ.get("AI_EN_SCHEDULER_TEST_DATABASE_URL", "").strip()
REPO_ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(TEST_DATABASE_URL, "requires disposable local PostgreSQL test database")
class PostgreSQLIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import psycopg

        from psycopg.conninfo import make_conninfo

        cls.psycopg = psycopg
        cls.make_conninfo = staticmethod(make_conninfo)
        cls.database_url = TEST_DATABASE_URL
        cls.admin = psycopg.connect(cls.database_url, autocommit=True)
        cls.sql = psycopg.sql

    @classmethod
    def tearDownClass(cls):
        cls.admin.close()

    def setUp(self):
        self.schema = "anki_test_" + uuid.uuid4().hex
        self.admin.execute(self.sql.SQL("CREATE SCHEMA {}").format(
            self.sql.Identifier(self.schema)))
        self.database_url = self.make_conninfo(
            TEST_DATABASE_URL, options=f"-c search_path={self.schema}")
        self.service = SchedulerService(self.database_url)

    def tearDown(self):
        self.service.close()
        self.admin.execute(self.sql.SQL("DROP SCHEMA {} CASCADE").format(
            self.sql.Identifier(self.schema)))

    def test_sqlite_shards_migrate_atomically_with_review_state(self):
        with tempfile.TemporaryDirectory(prefix="anki-pg-migrate-") as temporary:
            root = Path(temporary)
            sources = []
            for index, user in enumerate(("alice", "bob")):
                path = root / f"shard-{index:04d}.db"
                source = SchedulerService(path)
                source.create_note(user, "English", {"Front": "ephemeral", "Back": "短暂的"},
                                   note_id=f"note-{user}", card_id=f"card-{user}")
                if user == "alice":
                    source.answer(user, f"card-{user}", "good", "review-1")
                source.close()
                sources.append(path)

            report = migrate_sqlite_to_postgres(sources, self.database_url)
            self.assertEqual(report["user_count"], 2)
            self.assertEqual(report["rows"], {
                "decks": 2, "notes": 2, "cards": 2, "revlog": 1, "scheduler_events": 1,
            })
            alice = self.service.export_snapshot("alice")["data"]
            bob = self.service.export_snapshot("bob")["data"]
            self.assertEqual(alice["cards"][0]["version"], 1)
            self.assertEqual(alice["revlog"][0]["event_id"], "review-1")
            self.assertEqual(bob["cards"][0]["version"], 0)

    def test_cards_deck_foreign_key_has_leading_index(self):
        row = self.service.connection.execute(
            "SELECT indexdef FROM pg_indexes "
            "WHERE schemaname=current_schema() AND tablename='cards' "
            "AND indexname='idx_cards_user_deck'"
        ).fetchone()
        self.assertIsNotNone(row)
        self.assertIn("(user_id, deck_id)", row["indexdef"])

    def test_two_workers_can_initialize_a_fresh_schema_concurrently(self):
        schema = "anki_startup_" + uuid.uuid4().hex
        self.admin.execute(self.sql.SQL("CREATE SCHEMA {}").format(
            self.sql.Identifier(schema)))
        database_url = self.make_conninfo(
            TEST_DATABASE_URL, options=f"-c search_path={schema}")
        ports = (_free_port(), _free_port())
        workers = []
        try:
            workers = [_start_worker(database_url, port) for port in ports]
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                futures = [executor.submit(_wait_healthy, port, worker)
                           for port, worker in zip(ports, workers)]
                for future in futures:
                    future.result()
        finally:
            for worker in workers:
                _stop_worker(worker)
            self.admin.execute(self.sql.SQL("DROP SCHEMA {} CASCADE").format(
                self.sql.Identifier(schema)))

    def test_two_processes_share_idempotency_rows_and_survive_restart(self):
        self.service.create_note("alice", "English", {"Front": "shared", "Back": "共享"},
                                 note_id="same-note", card_id="same-card")
        self.service.create_note("bob", "English", {"Front": "shared", "Back": "共享"},
                                 note_id="same-note", card_id="same-card")
        self.service.create_note("alice", "English", {"Front": "race", "Back": "竞争"},
                                 note_id="race-note", card_id="race-card")
        ports = (_free_port(), _free_port())
        workers = []
        try:
            workers.extend(_start_worker(self.database_url, port) for port in ports)
            _wait_healthy(ports[0], workers[0])
            _wait_healthy(ports[1], workers[1])

            duplicate = {"rating": "good", "event_id": "shared-event", "expected_version": 0}
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                results = list(executor.map(
                    lambda port: _post(port, "alice", "/v1/cards/same-card/answer", duplicate), ports))
            self.assertEqual([status for status, _ in results], [200, 200])
            self.assertEqual(results[0][1], results[1][1])

            race = [
                {"rating": "good", "event_id": "race-event-a", "expected_version": 0},
                {"rating": "easy", "event_id": "race-event-b", "expected_version": 0},
            ]
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                outcomes = list(executor.map(
                    lambda item: _post(ports[item[0]], "alice", "/v1/cards/race-card/answer", item[1]),
                    enumerate(race)))
            self.assertEqual(sorted(status for status, _ in outcomes), [200, 409])

            alice = self.service.all_cards("alice")["data"]
            bob = self.service.all_cards("bob")["data"]
            alice_same = next(card for card in alice if card["id"] == "same-card")
            bob_same = next(card for card in bob if card["id"] == "same-card")
            self.assertEqual(alice_same["version"], 1)
            self.assertEqual(bob_same["version"], 0)
            self.assertEqual(self.service.connection.execute(
                "SELECT COUNT(*) FROM revlog WHERE user_id=? AND card_id=?",
                ("alice", "same-card")).fetchone()[0], 1)
            self.assertEqual(self.service.connection.execute(
                "SELECT COUNT(*) FROM revlog WHERE user_id=? AND card_id=?",
                ("alice", "race-card")).fetchone()[0], 1)

            _stop_worker(workers[1])
            workers[1] = _start_worker(self.database_url, ports[1])
            _wait_healthy(ports[1], workers[1])
            restored = _post(ports[1], "alice", "/v1/cards/query-all", {"limit": 20})
            self.assertEqual(restored[0], 200)
            self.assertEqual(len(restored[1]["data"]), 2)

            self.service.connection.execute(
                "CREATE FUNCTION fail_revlog() RETURNS trigger LANGUAGE plpgsql "
                "AS $$ BEGIN RAISE EXCEPTION 'forced rollback'; END $$")
            self.service.connection.execute(
                "CREATE TRIGGER fail_revlog_insert BEFORE INSERT ON revlog "
                "FOR EACH ROW EXECUTE FUNCTION fail_revlog()")
            failed = _post(ports[0], "alice", "/v1/cards/race-card/answer",
                           {"rating": "good", "event_id": "rollback-event", "expected_version": 1})
            self.assertEqual(failed[0], 500)
            version = self.service.connection.execute(
                "SELECT version FROM cards WHERE user_id=? AND id=?", ("alice", "race-card"),
            ).fetchone()[0]
            self.assertEqual(version, 1)
            self.assertIsNone(self.service.connection.execute(
                "SELECT 1 FROM scheduler_events WHERE user_id=? AND event_id=?",
                ("alice", "rollback-event")).fetchone())
        finally:
            for worker in workers:
                _stop_worker(worker)


def _free_port() -> int:
    with socket.socket() as server_socket:
        server_socket.bind(("127.0.0.1", 0))
        return int(server_socket.getsockname()[1])


def _start_worker(database_url: str, port: int) -> subprocess.Popen:
    environment = os.environ.copy()
    environment["AI_EN_SCHEDULER_DATABASE_URL"] = database_url
    environment["AI_EN_SCHEDULER_SECRET"] = "postgres-integration-test-secret"
    environment["AI_EN_SCHEDULER_PORT"] = str(port)
    environment["AI_EN_SCHEDULER_PG_POOL_MAX"] = "4"
    return subprocess.Popen(
        [sys.executable, "-m", "scheduler"], cwd=REPO_ROOT, env=environment,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )


def _wait_healthy(port: int, worker: subprocess.Popen, timeout: float = 12) -> None:
    deadline = time.monotonic() + timeout
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        if worker.poll() is not None:
            output = worker.communicate(timeout=2)[0]
            raise AssertionError(f"scheduler PID {worker.pid} exited: {output}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1) as response:
                payload = json.loads(response.read())
                if payload.get("storage_mode") != "postgresql-shared":
                    raise AssertionError(f"unexpected scheduler storage mode: {payload}")
                return
        except (OSError, urllib.error.URLError) as exc:
            last_error = exc
            time.sleep(0.1)
    raise AssertionError(f"scheduler did not become healthy: {last_error}")


def _post(port: int, user_id: str, path: str, body: dict) -> tuple[int, dict]:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Scheduler-Secret": "postgres-integration-test-secret",
            "X-Scheduler-User": user_id,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read())


def _stop_worker(worker: subprocess.Popen) -> None:
    if worker.poll() is None:
        worker.terminate()
        try:
            worker.wait(timeout=8)
        except subprocess.TimeoutExpired:
            worker.kill()
            worker.wait(timeout=5)
    if worker.stdout is not None:
        worker.stdout.close()


if __name__ == "__main__":
    unittest.main()
