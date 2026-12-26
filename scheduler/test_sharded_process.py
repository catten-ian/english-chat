"""OS-process evidence for the local user-sharded deployment mode.

The scheduler's HTTP server is deliberately started with ``subprocess.Popen``
here. Threads in one interpreter exercise the request layer, but cannot prove
that SQLite WAL locking, idempotency, and recovery work between independent
processes.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


PROJECT_ROOT = Path(__file__).resolve().parents[1]
SECRET = "process-secret"


class ShardedProcessTests(unittest.TestCase):
    def _request(self, base, path, user, body=None):
        payload = None if body is None else json.dumps(body).encode("utf-8")
        headers = {"X-Scheduler-Secret": SECRET, "X-Scheduler-User": user}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        method = "POST" if payload is not None else "GET"
        req = Request(base + path, data=payload, headers=headers, method=method)
        with urlopen(req, timeout=5) as response:
            return json.loads(response.read().decode("utf-8"))

    @staticmethod
    def _free_port():
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1", 0))
            return sock.getsockname()[1]

    @staticmethod
    def _port_is_closed(port):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.25)
            try:
                sock.connect(("127.0.0.1", port))
            except OSError:
                return True
            return False

    def _start(self, shard_root, port):
        env = os.environ.copy()
        python_path = [str(PROJECT_ROOT)]
        if env.get("PYTHONPATH"):
            python_path.append(env["PYTHONPATH"])
        env.update({
            "PYTHONPATH": os.pathsep.join(python_path),
            "AI_EN_SCHEDULER_HOST": "127.0.0.1",
            "AI_EN_SCHEDULER_PORT": str(port),
            "AI_EN_SCHEDULER_SECRET": SECRET,
            "AI_EN_SCHEDULER_SHARD_ROOT": str(shard_root),
            "AI_EN_SCHEDULER_SHARD_COUNT": "2",
        })
        return subprocess.Popen(
            [sys.executable, "-m", "scheduler"],
            cwd=str(PROJECT_ROOT),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )

    def _wait_healthy(self, process, base):
        deadline = time.monotonic() + 10
        last_error = None
        while time.monotonic() < deadline:
            if process.poll() is not None:
                output, _ = process.communicate(timeout=1)
                raise AssertionError(f"scheduler PID {process.pid} exited: {output}")
            try:
                health = self._request(base, "/health", "alice")
                self.assertEqual(health["storage_mode"], "sqlite-user-sharded")
                self.assertEqual(health["scaling_status"], "horizontal-ready-user-sharding")
                self.assertEqual(health["shard_count"], 2)
                return health
            except (OSError, URLError, TimeoutError, AssertionError) as exc:
                last_error = exc
                time.sleep(0.05)
        raise AssertionError(f"scheduler did not become healthy: {last_error}")

    def _stop(self, process, port):
        """Stop exactly the Popen PID and prove its listener was released."""
        pid = process.pid
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        self.assertIsNotNone(process.poll(), f"scheduler PID {pid} did not stop")
        if process.stdout is not None:
            process.stdout.read()
            process.stdout.close()
        self.assertTrue(self._port_is_closed(port),
                        f"scheduler port {port} remains open after PID {pid}")

    def test_independent_processes_share_shards_and_preserve_idempotency(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "shards"
            first_port, second_port = self._free_port(), self._free_port()
            first = self._start(root, first_port)
            second = self._start(root, second_port)
            first_base = f"http://127.0.0.1:{first_port}"
            second_base = f"http://127.0.0.1:{second_port}"
            try:
                self._wait_healthy(first, first_base)
                self._wait_healthy(second, second_base)
                created = self._request(first_base, "/v1/notes", "alice", {
                    "deck": "English", "fields": {"Front": "a"}})
                self.assertEqual(created["storage_mode"], "sqlite-user-sharded")
                self.assertEqual(created["scaling_status"], "horizontal-ready-user-sharding")
                card_id = created["data"]["id"]
                shared_cards = self._request(second_base, "/v1/cards/query-all", "alice", {})
                self.assertEqual(shared_cards["storage_mode"], "sqlite-user-sharded")
                self.assertEqual(shared_cards["scaling_status"], "horizontal-ready-user-sharding")
                self.assertEqual(len(shared_cards["data"]), 1)
                self.assertEqual(self._request(
                    second_base, "/v1/cards/query-all", "bob", {})["data"], [])

                answers = []
                errors = []

                def answer(base):
                    try:
                        answers.append(self._request(
                            base, f"/v1/cards/{card_id}/answer", "alice",
                            {"rating": "good", "event_id": "same-event"}))
                    except Exception as exc:  # pragma: no cover - asserted below
                        errors.append(exc)

                workers = [threading.Thread(target=answer, args=(base,))
                           for base in (first_base, second_base)]
                for worker in workers:
                    worker.start()
                for worker in workers:
                    worker.join(timeout=10)
                self.assertEqual(errors, [])
                self.assertEqual(len(answers), 2)
                self.assertEqual(answers[0], answers[1])
                snapshot = self._request(first_base, "/v1/export", "alice")
                self.assertEqual(len(snapshot["data"]["revlog"]), 1)

                self._stop(first, first_port)
                first = self._start(root, first_port)
                self._wait_healthy(first, first_base)
                restored = self._request(first_base, "/v1/cards/query-all", "alice", {})
                self.assertEqual(len(restored["data"]), 1)
                self.assertEqual(len(self._request(
                    first_base, "/v1/export", "alice")["data"]["revlog"]), 1)
            finally:
                self._stop(first, first_port)
                self._stop(second, second_port)

    def test_stale_version_conflict_is_preserved_across_processes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "shards"
            first_port, second_port = self._free_port(), self._free_port()
            first = self._start(root, first_port)
            second = self._start(root, second_port)
            first_base = f"http://127.0.0.1:{first_port}"
            second_base = f"http://127.0.0.1:{second_port}"
            try:
                self._wait_healthy(first, first_base)
                self._wait_healthy(second, second_base)
                created = self._request(first_base, "/v1/notes", "alice", {
                    "deck": "English", "fields": {"Front": "a"}})
                card_id = created["data"]["id"]
                self._request(first_base, f"/v1/cards/{card_id}/answer", "alice", {
                    "rating": "good", "event_id": "version-1"})
                with self.assertRaises(HTTPError) as failure:
                    self._request(second_base,
                                  f"/v1/cards/{card_id}/answer", "alice", {
                                      "rating": "easy", "event_id": "version-2",
                                      "expected_version": 0})
                self.assertEqual(failure.exception.code, 409)
            finally:
                self._stop(first, first_port)
                self._stop(second, second_port)


if __name__ == "__main__":
    unittest.main()
