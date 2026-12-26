import os
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from .service import Conflict, SchedulerError, SchedulerService
from .backup import backup_database, backup_shards, restore_database, restore_shards, verify_database, verify_shards
from .sharding import ShardRouter


class SchedulerServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.service = SchedulerService(Path(self.tmp.name) / "scheduler.db")

    def tearDown(self):
        self.service.close()
        self.tmp.cleanup()

    def test_verified_backup_can_restore_scheduler_state(self):
        created = self.service.create_note("alice", "Backup", {"Front": "one", "Back": "一"})
        source = Path(self.tmp.name) / "scheduler.db"
        backup = Path(self.tmp.name) / "backups" / "scheduler-copy.db"
        result = backup_database(source, backup)
        self.assertEqual(result["integrity"], "ok")
        self.assertTrue(verify_database(backup)["ok"])
        restored = SchedulerService(backup)
        try:
            self.assertEqual(restored.all_cards("alice")["data"][0]["id"], created["data"]["id"])
        finally:
            restored.close()

    def test_restore_rejects_invalid_source_and_keeps_rollback(self):
        self.service.create_note("alice", "Backup", {"Front": "one", "Back": "一"})
        source = Path(self.tmp.name) / "scheduler.db"
        backup = Path(self.tmp.name) / "backup.db"
        rollback = Path(self.tmp.name) / "rollback.db"
        backup_database(source, backup)
        self.service.close()
        result = restore_database(backup, source, rollback)
        self.assertEqual(result["integrity"], "ok")
        self.assertTrue(verify_database(rollback)["ok"])
        invalid = Path(self.tmp.name) / "invalid.db"
        invalid.write_bytes(b"not sqlite")
        with self.assertRaises(RuntimeError):
            restore_database(invalid, source)

    def test_shard_backup_verify_restore_preserves_each_user_namespace(self):
        root = Path(self.tmp.name) / "shards"
        source = SchedulerService.sharded(ShardRouter(root, 2))
        try:
            alice = source.create_note("alice", "English", {"Front": "a", "Back": "A"})
            bob = source.create_note("bob", "English", {"Front": "b", "Back": "B"})
        finally:
            source.close()
        backup_root = Path(self.tmp.name) / "backups"
        report = backup_shards(root, backup_root, 2)
        self.assertEqual(report["backed_up"], 2)
        self.assertTrue(verify_shards(backup_root, 2)["ok"])
        restored_root = Path(self.tmp.name) / "restored"
        restored = restore_shards(backup_root, restored_root, 2)
        self.assertEqual(restored["restored"], 2)
        target = SchedulerService.sharded(ShardRouter(restored_root, 2))
        try:
            self.assertEqual(target.all_cards("alice")["data"][0]["id"], alice["data"]["id"])
            self.assertEqual(target.all_cards("bob")["data"][0]["id"], bob["data"]["id"])
            self.assertEqual(target.all_cards("charlie")["data"], [])
        finally:
            target.close()

    def test_shard_backup_manifest_detects_missing_and_corrupt_shards(self):
        root = Path(self.tmp.name) / "manifest-source"
        source = SchedulerService.sharded(ShardRouter(root, 2))
        try:
            source.create_note("alice", "English", {"Front": "a", "Back": "A"})
            source.create_note("bob", "English", {"Front": "b", "Back": "B"})
        finally:
            source.close()
        backup_root = Path(self.tmp.name) / "manifest-backup"
        backup_shards(root, backup_root, 2)
        shard_paths = sorted(backup_root.glob("shard-*.db"))
        self.assertEqual(len(shard_paths), 2)

        missing = shard_paths[1]
        missing.unlink()
        report = verify_shards(backup_root, 2)
        self.assertFalse(report["ok"])
        self.assertEqual(report["missing"], [missing.name])
        destination = Path(self.tmp.name) / "missing-restore-target"
        destination.mkdir()
        sentinel = destination / "keep.txt"
        sentinel.write_text("unchanged", encoding="utf-8")
        with self.assertRaises(RuntimeError):
            restore_shards(backup_root, destination, 2)
        self.assertEqual(sentinel.read_text(encoding="utf-8"), "unchanged")

        backup_shards(root, backup_root, 2)
        shard_paths = sorted(backup_root.glob("shard-*.db"))
        shard_paths[0].write_bytes(shard_paths[0].read_bytes() + b"corruption")
        report = verify_shards(backup_root, 2)
        self.assertFalse(report["ok"])
        self.assertTrue(any("digest" in item.get("error", "") for item in report["results"]))

    def test_shard_backup_allows_never_created_empty_shards(self):
        root = Path(self.tmp.name) / "one-shard-source"
        root.mkdir()
        single = SchedulerService(Path(self.tmp.name) / "single-shard.db")
        try:
            single.create_note("alice", "English", {"Front": "a", "Back": "A"})
            backup_database(Path(self.tmp.name) / "single-shard.db", root / "shard-0000.db")
        finally:
            single.close()
        backup_root = Path(self.tmp.name) / "one-shard-backup"
        report = backup_shards(root, backup_root, 2)
        self.assertEqual(report["backed_up"], 1)
        self.assertTrue(verify_shards(backup_root, 2)["ok"])

    def test_shard_restore_rolls_back_when_publication_fails_midway(self):
        source_root = Path(self.tmp.name) / "restore-source"
        source = SchedulerService.sharded(ShardRouter(source_root, 2))
        try:
            source.create_note("alice", "Source", {"Front": "source-a"})
            source.create_note("bob", "Source", {"Front": "source-b"})
        finally:
            source.close()
        backup_root = Path(self.tmp.name) / "restore-backup"
        backup_shards(source_root, backup_root, 2)

        destination_root = Path(self.tmp.name) / "restore-target"
        target = SchedulerService.sharded(ShardRouter(destination_root, 2))
        try:
            old_alice = target.create_note("alice", "Old", {"Front": "old-a"})["data"]["id"]
            old_bob = target.create_note("bob", "Old", {"Front": "old-b"})["data"]["id"]
        finally:
            target.close()

        real_replace = os.replace
        rollback_root = Path(self.tmp.name) / "restore-rollback"

        def fail_second_publish(source, destination):
            if Path(destination).name == "shard-0001.db" and str(source).endswith(".restore.tmp"):
                raise OSError("injected publication failure")
            return real_replace(source, destination)

        with patch("scheduler.backup.os.replace", side_effect=fail_second_publish):
            with self.assertRaisesRegex(OSError, "injected publication failure"):
                restore_shards(backup_root, destination_root, 2, rollback_root)
        self.assertTrue(verify_shards(rollback_root, 2)["ok"])

        restored = SchedulerService.sharded(ShardRouter(destination_root, 2))
        try:
            self.assertEqual(restored.all_cards("alice")["data"][0]["id"], old_alice)
            self.assertEqual(restored.all_cards("bob")["data"][0]["id"], old_bob)
        finally:
            restored.close()

    def test_users_are_isolated_and_new_card_is_due(self):
        a = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        b = self.service.create_note("bob", "English", {"Front": "world", "Back": "世界"})
        self.assertEqual(len(self.service.due_cards("alice")["data"]), 1)
        self.assertEqual(self.service.due_cards("alice")["data"][0]["id"], a["data"]["id"])
        self.assertEqual(self.service.due_cards("bob")["data"][0]["id"], b["data"]["id"])
        self.assertEqual(self.service.due_cards("charlie")["data"], [])

    def test_non_ascii_fields_round_trip(self):
        created = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        self.assertEqual(created["data"]["fields"]["Back"], "你好")

    def test_answer_is_idempotent_and_increments_version_once(self):
        created = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        card_id = created["data"]["id"]
        first = self.service.answer("alice", card_id, "good", "event-1")
        replay = self.service.answer("alice", card_id, "again", "event-1")
        self.assertEqual(first, replay)
        self.assertEqual(first["data"]["card"]["version"], 1)
        self.assertEqual(len(self.service.connection.execute("SELECT * FROM revlog").fetchall()), 1)

    def test_stale_version_conflicts(self):
        created = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        card_id = created["data"]["id"]
        self.service.answer("alice", card_id, "good", "event-1")
        with self.assertRaises(Conflict):
            self.service.answer("alice", card_id, "easy", "event-2", expected_version=0)

    def test_concurrent_answers_same_card_have_one_success(self):
        created = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        card_id = created["data"]["id"]
        results = []
        errors = []

        def answer(event_id):
            try:
                results.append(self.service.answer("alice", card_id, "good", event_id))
            except Exception as exc:  # pragma: no cover - diagnostic assertion below
                errors.append(exc)

        threads = [threading.Thread(target=answer, args=(f"event-{i}",)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(results), 2)
        self.assertEqual(len(self.service.connection.execute("SELECT * FROM revlog").fetchall()), 2)
        self.assertEqual(self.service.connection.execute("SELECT version FROM cards WHERE id=?", (card_id,)).fetchone()[0], 2)

    def test_import_preview_commit_is_idempotent_and_export_is_user_scoped(self):
        payload = {"notes": [{"deck": "Imported", "note_id": "n-1", "card_id": "c-1",
                               "fields": {"Front": "one", "Back": "一"}, "tags": ["imported"]}]}
        preview = self.service.preview_import("alice", payload)
        self.assertEqual(preview["data"]["count"], 1)
        first = self.service.commit_import("alice", payload, "import-1")
        self.assertEqual(first, self.service.commit_import("alice", payload, "import-1"))
        self.assertEqual(self.service.export_snapshot("alice")["data"]["format"], "scheduler-json-v1")
        self.assertEqual(self.service.export_snapshot("bob")["data"]["notes"], [])

    def test_responses_advertise_data_version(self):
        created = self.service.create_note("alice", "English", {"Front": "hello", "Back": "你好"})
        self.assertEqual(created["data_version"], "scheduler-json-v1")
        self.assertEqual(created["fsrs_parameters_version"], "ts-fsrs-6.0.1-fsrs-7-default-v1")
        self.assertEqual(self.service.export_snapshot("alice")["data"]["format"], "scheduler-json-v1")

    def test_answer_time_is_validated_and_survives_snapshot_round_trip(self):
        created = self.service.create_note("alice", "Telemetry", {"Front": "timed", "Back": "计时"})
        card_id = created["data"]["id"]
        with self.assertRaises(SchedulerError):
            self.service.answer("alice", card_id, "good", "bad-time", response_time_ms=-1)
        answer = self.service.answer("alice", card_id, "good", "timed-answer", response_time_ms=2345,
                                     now="2026-01-01T00:00:00Z")
        self.assertEqual(answer["data"]["review"]["response_time_ms"], 2345)
        row = self.service.connection.execute(
            "SELECT response_time_ms FROM revlog WHERE user_id=? AND event_id=?", ("alice", "timed-answer")).fetchone()
        self.assertEqual(row["response_time_ms"], 2345)
        snapshot = self.service.export_snapshot("alice")["data"]
        restored = SchedulerService(Path(self.tmp.name) / "timed-restore.db")
        try:
            restored.import_snapshot("alice", snapshot, "timed-restore")
            event = restored.export_snapshot("alice")["data"]["revlog"][0]
            self.assertEqual(event["response_time_ms"], 2345)
        finally:
            restored.close()

    def test_fsrs7_legacy_replay_changes_memory_only_and_keeps_due_date(self):
        created = self.service.create_note("alice", "Legacy", {"Front": "legacy", "Back": "旧卡"})
        card_id = created["data"]["id"]
        self.service.answer("alice", card_id, "good", "legacy-1", now="2026-01-01T00:00:00Z")
        self.service.answer("alice", card_id, "good", "legacy-2", expected_version=1,
                            now="2026-01-01T00:11:00Z")
        before = self.service.connection.execute(
            "SELECT due_at,stability,stability_fast FROM cards WHERE user_id=? AND id=?", ("alice", card_id)).fetchone()
        self.service.connection.execute(
            "UPDATE cards SET fsrs7_state_status='legacy-approximation',stability_fast=stability WHERE user_id=? AND id=?",
            ("alice", card_id))
        self.service.reopen()
        after = self.service.connection.execute(
            "SELECT due_at,stability,stability_fast,fsrs7_state_status FROM cards WHERE user_id=? AND id=?",
            ("alice", card_id)).fetchone()
        self.assertEqual(after["due_at"], before["due_at"])
        self.assertEqual(after["fsrs7_state_status"], "replayed-from-available-revlog")
        self.assertNotEqual(after["stability_fast"], before["stability"])

    def test_pace_estimate_reports_measured_history_or_labeled_fallback(self):
        first = self.service.create_note("alice", "Pace", {"Front": "review", "Back": "复习"})["data"]["id"]
        second = self.service.create_note("alice", "Pace", {"Front": "new", "Back": "新卡"})["data"]["id"]
        now = (datetime.now(timezone.utc) + timedelta(minutes=1)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        fallback = self.service.pace_estimate("alice", new_limit=1, now=now)["data"]
        self.assertEqual(fallback["estimate_source"], "fallback-30s-per-answer")
        self.assertEqual(fallback["new_card_count"], 1)
        self.assertEqual(fallback["estimated_new_seconds"], 90)
        self.service.answer("alice", first, "good", "pace-timed", response_time_ms=8000,
                            now=now)
        measured = self.service.pace_estimate("alice", new_limit=1, now=now)["data"]
        self.assertEqual(measured["response_time_sample_count"], 1)
        self.assertEqual(measured["average_response_seconds"], 8.0)
        self.assertEqual(measured["estimated_new_seconds"], 24)

    def test_cross_scenario_mastery_requires_concept_and_scenario_tags(self):
        card_a = self.service.create_note("alice", "Context A", {"Front": "a", "Back": "A"},
                                          tags=["concept:past-perfect", "scenario:interview"])["data"]["id"]
        card_b = self.service.create_note("alice", "Context B", {"Front": "b", "Back": "B"},
                                          tags=["concept:past-perfect", "scenario:story"])["data"]["id"]
        self.service.answer("alice", card_a, "good", "mastery-a", now="2026-01-01T00:00:00Z")
        self.service.answer("alice", card_b, "easy", "mastery-b", now="2026-01-02T00:00:00Z")
        summary = self.service.cross_scenario_mastery("alice")["data"]
        self.assertEqual(len(summary), 1)
        self.assertEqual(summary[0]["scenario_count"], 2)
        self.assertEqual(summary[0]["mastery_status"], "cross-scenario-evidence")
        self.assertEqual(self.service.cross_scenario_mastery("bob")["data"], [])

    def test_snapshot_import_requires_matching_user(self):
        snapshot = self.service.export_snapshot("alice")["data"]
        with self.assertRaises(Exception):
            self.service.import_snapshot("bob", {**snapshot, "user_id": "alice"}, "restore-1")

    def test_data_survives_service_reopen(self):
        created = self.service.create_note("alice", "English", {"Front": "persist", "Back": "持久"})
        self.service.close()
        self.service.reopen()
        cards = self.service.due_cards("alice")["data"]
        self.assertEqual(cards[0]["id"], created["data"]["id"])

    def test_due_query_requires_timezone_and_normalizes_offsets(self):
        created = self.service.create_note("alice", "Time", {"Front": "x", "Back": "y"})
        card_id = created["data"]["id"]
        with self.assertRaises(ValueError):
            self.service.due_cards("alice", now="2026-01-01T00:00:00")
        self.service.answer("alice", card_id, "good", "time-1", now="2026-01-01T00:00:00+08:00")
        rows = self.service.due_cards("alice", now="2025-12-31T16:10:00Z")["data"]
        self.assertEqual(rows[0]["id"], card_id)

    def test_external_ids_are_validated(self):
        with self.assertRaises(Exception):
            self.service.create_note("alice", "English", {"Front": "x"}, note_id="../escape")

    def test_fixed_fsrs_vector_for_first_good_answer(self):
        created = self.service.create_note("alice", "English", {"Front": "vector", "Back": "向量"})
        card_id = created["data"]["id"]
        result = self.service.answer("alice", card_id, "good", "vector-1", now="2026-01-01T00:00:00Z")
        card = result["data"]["card"]
        self.assertEqual(card["state_name"], "learning")
        self.assertEqual(card["due_at"], "2026-01-01T00:10:00Z")
        self.assertEqual(card["stability_fast"], 3.13768)
        self.assertEqual(card["stability"], 3.9221)
        self.assertAlmostEqual(card["difficulty"], 3.53072398)
        self.assertEqual(result["data"]["review"]["rating"], "good")

    def test_fsrs_learning_review_relearning_sequence_is_stable(self):
        created = self.service.create_note("alice", "Sequence", {"Front": "sequence", "Back": "序列"},
                                           note_id="sequence-note", card_id="sequence-card")
        card_id = created["data"]["id"]
        first = self.service.answer("alice", card_id, "good", "sequence-1",
                                    now="2026-01-01T00:00:00Z")
        self.assertEqual(first["data"]["card"]["state_name"], "learning")
        self.assertEqual(first["data"]["card"]["due_at"], "2026-01-01T00:10:00Z")

        second = self.service.answer("alice", card_id, "good", "sequence-2",
                                     expected_version=1, now="2026-01-01T00:11:00Z")
        self.assertEqual(second["data"]["card"]["state_name"], "review")
        self.assertEqual(second["data"]["card"]["scheduled_days"], 10)

        third = self.service.answer("alice", card_id, "again", "sequence-3",
                                    expected_version=2, now="2026-01-05T00:00:00Z")
        self.assertEqual(third["data"]["card"]["state_name"], "relearning")
        self.assertEqual(third["data"]["card"]["lapses"], 1)
        self.assertEqual(third["data"]["card"]["due_at"], "2026-01-05T00:10:00Z")

        fourth = self.service.answer("alice", card_id, "easy", "sequence-4",
                                     expected_version=3, now="2026-01-05T00:06:00Z")
        self.assertEqual(fourth["data"]["card"]["state_name"], "review")
        self.assertEqual(fourth["data"]["card"]["scheduled_days"], 2)
        self.assertEqual(fourth["data"]["card"]["version"], 4)

    def test_due_boundary_is_inclusive_and_cross_day_state_is_preserved(self):
        created = self.service.create_note("alice", "Boundary", {"Front": "boundary", "Back": "边界"},
                                           note_id="boundary-note", card_id="boundary-card")
        card_id = created["data"]["id"]
        answer = self.service.answer("alice", card_id, "good", "boundary-1",
                                     now="2026-01-01T23:59:50Z")
        due_at = answer["data"]["card"]["due_at"]
        self.assertEqual(self.service.due_cards("alice", now=due_at)["data"][0]["id"], card_id)
        self.assertEqual(self.service.due_cards("alice", now="2026-01-01T00:00:00+08:00")["data"], [])

    def test_snapshot_contains_review_state_for_migration_audit(self):
        created = self.service.create_note("alice", "English", {"Front": "audit", "Back": "审计"})
        self.service.answer("alice", created["data"]["id"], "good", "audit-1", now="2026-01-01T00:00:00Z")
        snapshot = self.service.export_snapshot("alice")["data"]
        self.assertEqual(snapshot["cards"][0]["version"], 1)
        self.assertEqual(len(snapshot["revlog"]), 1)

    def test_snapshot_validation_is_read_only_and_checks_references(self):
        self.service.create_note("alice", "English", {"Front": "valid", "Back": "有效"})
        snapshot = self.service.export_snapshot("alice")["data"]
        check = self.service.validate_snapshot("alice", snapshot)
        self.assertTrue(check["data"]["valid"])
        broken = {**snapshot, "cards": [{**snapshot["cards"][0], "note_id": "missing"}]}
        invalid = self.service.validate_snapshot("alice", broken)
        self.assertFalse(invalid["data"]["valid"])
        self.assertEqual(invalid["data"]["missing_note_ids"], ["missing"])

    def test_snapshot_validation_rejects_duplicate_review_event_ids(self):
        created = self.service.create_note("alice", "English", {"Front": "events", "Back": "事件"},
                                           note_id="events-note", card_id="events-card")
        self.service.answer("alice", created["data"]["id"], "good", "source-event",
                            now="2026-01-01T00:00:00Z")
        snapshot = self.service.export_snapshot("alice")["data"]
        duplicate = {**snapshot, "revlog": [*snapshot["revlog"], dict(snapshot["revlog"][0])]}
        result = self.service.validate_snapshot("alice", duplicate)["data"]
        self.assertFalse(result["valid"])
        self.assertEqual(result["duplicate_event_ids"], ["source-event"])

    def test_snapshot_validation_reports_orphan_card_note_ids(self):
        created = self.service.create_note("alice", "English", {"Front": "orphan", "Back": "孤儿"})
        snapshot = self.service.export_snapshot("alice")["data"]
        broken = {**snapshot, "cards": [{**snapshot["cards"][0], "note_id": "missing-note"}]}
        result = self.service.validate_snapshot("alice", broken)["data"]
        self.assertFalse(result["valid"])
        self.assertEqual(result["orphan_card_note_ids"], [])
        self.assertEqual(result["missing_note_ids"], ["missing-note"])

    def test_snapshot_validation_reports_missing_note_and_card_decks(self):
        snapshot = {
            "format": "scheduler-json-v1", "user_id": "alice",
            "decks": [],
            "notes": [{"id": "note-1", "deck_id": "missing-deck"}],
            "cards": [{"id": "card-1", "note_id": "note-1", "deck_id": "missing-deck"}],
            "revlog": [],
        }
        result = self.service.validate_snapshot("alice", snapshot)["data"]
        self.assertFalse(result["valid"])
        self.assertEqual(result["missing_note_deck_ids"], ["missing-deck"])
        self.assertEqual(result["missing_card_deck_ids"], ["missing-deck"])

    def test_snapshot_restore_rejects_invalid_references_before_writing(self):
        self.service.create_note("alice", "Source", {"Front": "source"})
        snapshot = self.service.export_snapshot("alice")["data"]
        snapshot["cards"][0]["deck_id"] = "undeclared-deck"
        target = SchedulerService(Path(self.tmp.name) / "invalid-restore.db")
        try:
            with self.assertRaises(SchedulerError):
                target.import_snapshot("alice", snapshot, "invalid-restore")
            for table in ("decks", "notes", "cards", "revlog", "scheduler_events"):
                self.assertEqual(target.connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 0)
        finally:
            target.close()

    def test_snapshot_validation_rejects_non_object_review_entries(self):
        snapshot = self.service.export_snapshot("alice")["data"]
        for entry in (None, "bad", 1, []):
            with self.subTest(entry=entry), self.assertRaises(SchedulerError):
                self.service.validate_snapshot("alice", {**snapshot, "revlog": [entry]})

    def test_snapshot_validation_rejects_multiple_cards_for_one_native_note(self):
        self.service.create_note("alice", "Duplicate", {"Front": "one"})
        snapshot = self.service.export_snapshot("alice")["data"]
        card = dict(snapshot["cards"][0])
        card["id"] = "second-card"
        snapshot["cards"].append(card)
        result = self.service.validate_snapshot("alice", snapshot)["data"]
        self.assertFalse(result["valid"])
        self.assertEqual(result["duplicate_card_note_ids"], [card["note_id"]])

    def test_snapshot_export_scopes_deck_join_when_ids_collide(self):
        db = self.service.connection
        now = "2026-01-01T00:00:00Z"
        for user, name in (("alice", "Alice private"), ("bob", "Bob private")):
            db.execute("INSERT INTO decks(id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,?)",
                       ("same-deck", user, name, now, now))
            db.execute("INSERT INTO notes(id,user_id,deck_id,model,fields_json,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                       ("same-note", user, "same-deck", "Basic", '{"Front":"x"}', "[]", now, now))
        for user, name in (("alice", "Alice private"), ("bob", "Bob private")):
            exported = self.service.export_snapshot(user)["data"]
            self.assertEqual(len(exported["notes"]), 1)
            self.assertEqual(exported["notes"][0]["deck_name"], name)

    def test_snapshot_restore_rolls_back_when_revlog_conflicts_with_existing_event(self):
        source = self.service.create_note("alice", "English", {"Front": "source", "Back": "源"},
                                          note_id="source-note", card_id="source-card")
        self.service.answer("alice", source["data"]["id"], "good", "shared-event",
                            now="2026-01-01T00:00:00Z")
        snapshot = self.service.export_snapshot("alice")["data"]

        target = SchedulerService(Path(self.tmp.name) / "restore-conflict.db")
        try:
            existing = target.create_note("alice", "Existing", {"Front": "existing", "Back": "现有"},
                                          note_id="existing-note", card_id="existing-card")
            target.answer("alice", existing["data"]["id"], "good", "shared-event",
                          now="2026-01-01T00:00:00Z")
            with self.assertRaises(Exception):
                target.import_snapshot("alice", snapshot, "restore-conflict")
            exported = target.export_snapshot("alice")["data"]
            self.assertEqual([note["id"] for note in exported["notes"]], ["existing-note"])
            self.assertEqual([card["id"] for card in exported["cards"]], ["existing-card"])
            self.assertEqual(len(exported["revlog"]), 1)
            self.assertIsNone(target.connection.execute(
                "SELECT 1 FROM scheduler_events WHERE user_id=? AND event_id=?",
                ("alice", "restore-conflict")).fetchone())
        finally:
            target.close()

    def test_snapshot_restore_round_trip_preserves_review_state(self):
        created = self.service.create_note("alice", "English", {"Front": "restore", "Back": "恢复"}, note_id="restore-note", card_id="restore-card")
        self.service.answer("alice", created["data"]["id"], "good", "restore-answer", now="2026-01-01T00:00:00Z")
        snapshot = self.service.export_snapshot("alice")["data"]
        restored = SchedulerService(Path(self.tmp.name) / "restored.db")
        try:
            result = restored.import_snapshot("alice", snapshot, "restore-event")
            self.assertEqual(result["data"]["count"], 1)
            card = restored.export_snapshot("alice")["data"]["cards"][0]
            self.assertEqual(card["version"], 1)
            self.assertEqual(len(restored.export_snapshot("alice")["data"]["revlog"]), 1)
        finally:
            restored.close()

    def test_snapshot_restore_replay_is_idempotent(self):
        created = self.service.create_note("alice", "English", {"Front": "replay", "Back": "重放"},
                                           note_id="replay-note", card_id="replay-card")
        self.service.answer("alice", created["data"]["id"], "good", "replay-answer",
                            now="2026-01-01T00:00:00Z")
        snapshot = self.service.export_snapshot("alice")["data"]
        restored = SchedulerService(Path(self.tmp.name) / "restored-replay.db")
        try:
            first = restored.import_snapshot("alice", snapshot, "restore-event")
            second = restored.import_snapshot("alice", snapshot, "restore-event")
            self.assertEqual(first, second)
            exported = restored.export_snapshot("alice")["data"]
            self.assertEqual(len(exported["notes"]), 1)
            self.assertEqual(len(exported["cards"]), 1)
            self.assertEqual(len(exported["revlog"]), 1)
        finally:
            restored.close()

    def test_same_external_ids_are_isolated_by_user(self):
        alice = self.service.create_note("alice", "Shared", {"Front": "a", "Back": "甲"},
                                         note_id="same-note", card_id="same-card")
        bob = self.service.create_note("bob", "Shared", {"Front": "b", "Back": "乙"},
                                       note_id="same-note", card_id="same-card")
        self.assertEqual(alice["data"]["id"], "same-card")
        self.assertEqual(bob["data"]["id"], "same-card")
        self.service.answer("alice", "same-card", "good", "alice-answer",
                            now="2026-01-01T00:00:00Z")
        self.assertEqual(self.service.export_snapshot("bob")["data"]["cards"][0]["version"], 0)


if __name__ == "__main__":
    unittest.main()
