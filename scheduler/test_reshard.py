import tempfile
import unittest
from pathlib import Path

from .reshard import reshard
from .service import SchedulerService
from .sharding import ShardRouter


class ReshardTests(unittest.TestCase):
    def test_offline_reshard_preserves_users_review_state_and_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            source_root = Path(tmp) / "source"
            source = SchedulerService.sharded(ShardRouter(source_root, 2))
            try:
                alice = source.create_note("alice", "English", {"Front": "a", "Back": "A"},
                                           note_id="alice-note", card_id="alice-card")
                bob = source.create_note("bob", "English", {"Front": "b", "Back": "B"},
                                         note_id="bob-note", card_id="bob-card")
                source.answer("alice", alice["data"]["id"], "good", "alice-event", now="2026-01-01T00:00:00Z")
                source.answer("bob", bob["data"]["id"], "hard", "bob-event", now="2026-01-01T00:00:00Z")
                before = {user: source.export_snapshot(user)["data"] for user in ("alice", "bob")}
            finally:
                source.close()
            destination = Path(tmp) / "destination"
            result = reshard(source_root, 2, destination, 3)
            self.assertEqual(result["users"], 2)
            target = SchedulerService.sharded(ShardRouter(destination, 3))
            try:
                for user in ("alice", "bob"):
                    after = target.export_snapshot(user)["data"]
                    self.assertEqual(len(after["notes"]), 1)
                    self.assertEqual(after["notes"][0]["id"], before[user]["notes"][0]["id"])
                    self.assertEqual(after["cards"][0]["version"], before[user]["cards"][0]["version"])
                    self.assertEqual([item["event_id"] for item in after["revlog"]],
                                     [item["event_id"] for item in before[user]["revlog"]])
                replay = target.answer("alice", "alice-card", "again", "alice-event")
                self.assertEqual(replay["data"]["card"]["version"], 1)
            finally:
                target.close()

    def test_destination_must_be_new_and_roots_must_not_overlap(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"
            service = SchedulerService.sharded(ShardRouter(source, 1))
            service.create_note("alice", "D", {"Front": "x"})
            service.close()
            destination = Path(tmp) / "destination"
            destination.mkdir()
            with self.assertRaises(FileExistsError):
                reshard(source, 1, destination, 2)
            with self.assertRaises(ValueError):
                reshard(source, 1, source / "nested", 2)

    def test_invalid_source_does_not_publish_partial_destination(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"
            source.mkdir()
            (source / "shard-0000.db").write_bytes(b"not sqlite")
            destination = Path(tmp) / "destination"
            with self.assertRaises(RuntimeError):
                reshard(source, 1, destination, 2)
            self.assertFalse(destination.exists())
            self.assertEqual(list(Path(tmp).glob(".destination.reshard-*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
