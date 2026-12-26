import io
import json
import sqlite3
import tempfile
import unittest
import zipfile
from pathlib import Path

from .official_apkg import export_package, import_package

try:
    import zstandard
except ImportError:
    zstandard = None


class OfficialApkgTests(unittest.TestCase):
    def snapshot(self):
        return {
            "format": "scheduler-json-v1", "user_id": "alice",
            "decks": [{"id": "deck-1", "name": "English"}],
            "notes": [
                {"id": "note-new", "deck_name": "English", "fields": {"Front": "hello", "Back": "你好"}, "tags": ["basic"]},
                {"id": "note-learning", "deck_name": "English", "fields": {"Front": "learning", "Back": "学习中"}, "tags": []},
                {"id": "note-review", "deck_name": "English", "fields": {"Front": "review", "Back": "复习中"}, "tags": ["review"]},
            ],
            "cards": [
                {"id": "card-new", "note_id": "note-new", "due_at": "2026-10-06T00:00:00Z", "state": 0, "scheduled_days": 0, "reps": 0, "lapses": 0},
                {"id": "card-learning", "note_id": "note-learning", "due_at": "2026-10-06T01:00:00Z", "state": 1, "scheduled_days": 0, "reps": 1, "lapses": 0},
                {"id": "card-review", "note_id": "note-review", "due_at": "2026-10-07T00:00:00Z", "state": 2, "scheduled_days": 1, "reps": 3, "lapses": 1},
            ],
            "revlog": [{"card_id": "card-review", "event_id": "review-1", "rating": 3, "state_before": 0, "state_after": 1, "scheduled_days": 1, "elapsed_days": 0, "reviewed_at": "2026-10-06T01:00:00Z", "old_version": 0, "new_version": 1}],
        }

    def test_writes_standard_collection_package(self):
        raw = export_package(self.snapshot())
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            self.assertEqual(set(archive.namelist()), {"collection.anki2", "media"})
            collection = archive.read("collection.anki2")
            self.assertTrue(collection.startswith(b"SQLite format 3"))
            self.assertEqual(archive.read("media"), b"{}")
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / "collection.anki2"
            db_path.write_bytes(collection)
            db = sqlite3.connect(db_path)
            try:
                with db:
                    self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
                    col = db.execute("SELECT dconf, decks, models FROM col").fetchone()
                    dconf, decks, models = (json.loads(value) for value in col)
                    self.assertIn("id", dconf["1"])
                    self.assertTrue({"new", "rev", "lapse", "name"}.issubset(dconf["1"]))
                    self.assertEqual(decks[next(key for key, value in decks.items() if value["name"] == "English")]["conf"], 1)
                    self.assertEqual(models[str(1700000000000)]["flds"][1]["name"], "Back")
                    self.assertEqual(db.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 3)
                    self.assertEqual(db.execute("SELECT COUNT(*) FROM cards").fetchone()[0], 3)
                    self.assertEqual(db.execute("SELECT COUNT(*) FROM revlog").fetchone()[0], 1)
                    card_states = set(db.execute("SELECT type, queue FROM cards").fetchall())
                    self.assertEqual(card_states, {(0, 0), (1, 1), (2, 2)})
                    self.assertEqual(db.execute("SELECT ease FROM revlog").fetchone()[0], 3)
            finally:
                db.close()

    def test_round_trip_into_scheduler_snapshot(self):
        imported = import_package(export_package(self.snapshot()), "alice")
        self.assertEqual(imported["format"], "scheduler-json-v1")
        self.assertEqual(imported["user_id"], "alice")
        notes_by_front = {note["fields"]["Front"]: note for note in imported["notes"]}
        self.assertEqual(notes_by_front["hello"]["fields"]["Back"], "你好")
        card_by_note_id = {card["note_id"]: card for card in imported["cards"]}
        self.assertEqual(len(card_by_note_id), 3)
        self.assertEqual(card_by_note_id[notes_by_front["hello"]["id"]]["state"], 0)
        self.assertEqual(card_by_note_id[notes_by_front["learning"]["id"]]["state"], 1)
        self.assertEqual(card_by_note_id[notes_by_front["review"]["id"]]["state"], 2)
        self.assertEqual(len(imported["revlog"]), 1)
        self.assertEqual(imported["revlog"][0]["rating"], 3)

    def test_imports_official_v2_collection_member(self):
        exported = export_package(self.snapshot())
        with zipfile.ZipFile(io.BytesIO(exported)) as archive:
            collection = archive.read("collection.anki2")
            media = archive.read("media")

        package = io.BytesIO()
        with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("collection.anki21", collection)
            archive.writestr("media", media)

        imported = import_package(package.getvalue(), "alice")
        self.assertEqual(len(imported["notes"]), 3)
        self.assertEqual(len(imported["cards"]), 3)
        notes_by_front = {note["fields"]["Front"]: note for note in imported["notes"]}
        self.assertEqual(notes_by_front["hello"]["fields"]["Back"], "你好")

    def test_rejects_legacy_media_until_media_store_exists(self):
        exported = export_package(self.snapshot())
        with zipfile.ZipFile(io.BytesIO(exported)) as source:
            collection = source.read("collection.anki2")
        package = io.BytesIO()
        with zipfile.ZipFile(package, "w") as archive:
            archive.writestr("collection.anki2", collection)
            archive.writestr("media", b'{"0":"sound.mp3"}')
            archive.writestr("0", b"audio")
        with self.assertRaisesRegex(ValueError, "media is unsupported"):
            import_package(package.getvalue(), "alice")

    @unittest.skipUnless(zstandard, "zstandard dependency is required for modern Anki package test")
    def test_imports_latest_meta_and_zstd_collection(self):
        exported = export_package(self.snapshot())
        with zipfile.ZipFile(io.BytesIO(exported)) as source:
            collection = source.read("collection.anki2")

        package = io.BytesIO()
        with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            # PackageMetadata { version = VERSION_LATEST (3) }.
            archive.writestr("meta", b"\x08\x03")
            archive.writestr("collection.anki21b", zstandard.ZstdCompressor().compress(collection))
            # The modern media map is a zstd-compressed MediaEntries protobuf;
            # an empty repeated field encodes as an empty message.
            archive.writestr("media", zstandard.ZstdCompressor().compress(b""))

        imported = import_package(package.getvalue(), "alice")
        self.assertEqual(imported["format"], "scheduler-json-v1")
        self.assertEqual(len(imported["notes"]), 3)
        self.assertEqual(len(imported["cards"]), 3)


if __name__ == "__main__":
    unittest.main()
