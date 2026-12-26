import tempfile
import threading
import unittest
from pathlib import Path

from .service import SchedulerService


class SchedulerIsolationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.service = SchedulerService(Path(self.tmp.name) / "scheduler.db")

    def tearDown(self):
        self.service.close()
        for path in Path(self.tmp.name).glob("*.db"):
            try: path.unlink()
            except OSError: pass
        self.tmp.cleanup()

    def test_same_note_and_card_ids_are_scoped_by_user(self):
        first = self.service.create_note("alice", "English", {"Front": "A", "Back": "甲"}, note_id="n", card_id="c")
        second = self.service.create_note("bob", "English", {"Front": "B", "Back": "乙"}, note_id="n", card_id="c")
        self.assertEqual(first["data"]["fields"]["Front"], "A")
        self.assertEqual(second["data"]["fields"]["Front"], "B")
        self.assertEqual(self.service.due_cards("alice")["data"][0]["fields"]["Front"], "A")
        self.assertEqual(self.service.due_cards("bob")["data"][0]["fields"]["Front"], "B")

    def test_two_service_instances_share_sqlite_transaction_safely(self):
        path = Path(self.tmp.name) / "scheduler.db"
        first = SchedulerService(path)
        second = SchedulerService(path)
        try:
            created = first.create_note("alice", "English", {"Front": "A", "Back": "甲"})
            card_id = created["data"]["id"]
            results, errors = [], []

            def answer(service, event_id):
                try:
                    results.append(service.answer("alice", card_id, "good", event_id))
                except Exception as exc:
                    errors.append(exc)

            threads = [threading.Thread(target=answer, args=(first, "p-1")),
                       threading.Thread(target=answer, args=(second, "p-2"))]
            for thread in threads: thread.start()
            for thread in threads: thread.join()
            self.assertEqual(len(results), 2)
            self.assertEqual(len(errors), 0)
            self.assertEqual(first.connection.execute("SELECT version FROM cards WHERE user_id=? AND id=?", ("alice", card_id)).fetchone()[0], 2)
            self.assertEqual(first.connection.execute("SELECT COUNT(*) FROM revlog WHERE user_id=? AND card_id=?", ("alice", card_id)).fetchone()[0], 2)
        finally:
            first.close()
            second.close()
            for suffix in ("-wal", "-shm"):
                try: Path(str(path) + suffix).unlink()
                except OSError: pass

    def test_two_instances_can_create_same_deck_name_without_duplicate(self):
        path = Path(self.tmp.name) / "decks.db"
        first = SchedulerService(path)
        second = SchedulerService(path)
        try:
            results = []
            def create(service):
                results.append(service.create_note("alice", "Shared", {"Front": "x"}))
            threads = [threading.Thread(target=create, args=(first,)), threading.Thread(target=create, args=(second,))]
            for thread in threads: thread.start()
            for thread in threads: thread.join()
            self.assertEqual(len(results), 2)
            self.assertEqual(first.connection.execute("SELECT COUNT(*) FROM decks WHERE user_id='alice' AND name='Shared'").fetchone()[0], 1)
        finally:
            first.close()
            second.close()

    def test_create_note_rolls_back_deck_if_card_id_conflicts(self):
        path = Path(self.tmp.name) / "rollback.db"
        service = SchedulerService(path)
        try:
            service.create_note("alice", "Existing", {"Front": "one"}, note_id="n1", card_id="c1")
            with self.assertRaises(Exception):
                service.create_note("alice", "Must rollback", {"Front": "two"}, note_id="n2", card_id="c1")
            names = [row[0] for row in service.connection.execute("SELECT name FROM decks WHERE user_id='alice'").fetchall()]
            self.assertEqual(names, ["Existing"])
        finally:
            service.close()

    def test_concurrent_imports_do_not_create_partial_decks_or_notes(self):
        path = Path(self.tmp.name) / "import-concurrency.db"
        first = SchedulerService(path)
        second = SchedulerService(path)
        payload_a = {"notes": [{"deck": "A", "note_id": "na", "card_id": "ca", "fields": {"Front": "a"}}]}
        payload_b = {"notes": [{"deck": "B", "note_id": "nb", "card_id": "cb", "fields": {"Front": "b"}}]}
        results = []
        errors = []
        try:
            def commit(service, payload, event_id):
                try:
                    results.append(service.commit_import("alice", payload, event_id))
                except Exception as exc:
                    errors.append(exc)
            threads = [threading.Thread(target=commit, args=(first, payload_a, "ia")), threading.Thread(target=commit, args=(second, payload_b, "ib"))]
            for thread in threads: thread.start()
            for thread in threads: thread.join()
            self.assertEqual(len(results), 2)
            self.assertEqual(len(errors), 0)
            self.assertEqual(first.connection.execute("SELECT COUNT(*) FROM notes WHERE user_id='alice'").fetchone()[0], 2)
            self.assertEqual(first.connection.execute("SELECT COUNT(*) FROM decks WHERE user_id='alice'").fetchone()[0], 2)
        finally:
            first.close()
            second.close()


if __name__ == "__main__":
    unittest.main()
