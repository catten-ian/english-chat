import sqlite3
import unittest

from .db import _HybridRow, _qmark_to_pyformat, apply_schema, is_postgres_url
from .migrate import _copy_table


class DatabaseAdapterTests(unittest.TestCase):
    def test_qmark_translation_ignores_quoted_text_and_comments(self):
        query = "SELECT '?', \"?\", ? -- ?\n, ? /* ? */"
        self.assertEqual(
            _qmark_to_pyformat(query),
            "SELECT '?', \"?\", %s -- ?\n, %s /* ? */",
        )

    def test_hybrid_row_supports_mapping_and_sqlite_integer_access(self):
        row = _HybridRow({"id": 42, "name": "card"}, ["id", "name"])
        self.assertEqual(dict(row), {"id": 42, "name": "card"})
        self.assertEqual(row[0], 42)
        self.assertEqual(row["name"], "card")

    def test_postgres_url_and_libpq_conninfo_are_recognized(self):
        self.assertTrue(is_postgres_url("postgresql://localhost/scheduler"))
        self.assertTrue(is_postgres_url("host=127.0.0.1 dbname=scheduler"))
        self.assertFalse(is_postgres_url("data/scheduler.db"))

    def test_cards_deck_foreign_key_index_is_created_for_existing_databases(self):
        connection = sqlite3.connect(":memory:")
        try:
            apply_schema(connection)
            connection.execute("DROP INDEX idx_cards_user_deck")
            apply_schema(connection)

            indexes = connection.execute("PRAGMA index_list(cards)").fetchall()
            self.assertIn("idx_cards_user_deck", [row[1] for row in indexes])
            columns = connection.execute(
                "PRAGMA index_info(idx_cards_user_deck)"
            ).fetchall()
            self.assertEqual([row[2] for row in columns], ["user_id", "deck_id"])
        finally:
            connection.close()

    def test_schema_v1_upgrade_preserves_schedule_and_marks_legacy_memory(self):
        connection = sqlite3.connect(":memory:")
        try:
            apply_schema(connection)
            connection.execute("INSERT INTO decks VALUES('d','u','Deck','t','t')")
            connection.execute("INSERT INTO notes VALUES('n','u','d','Basic','{}','[]','t','t')")
            connection.execute("INSERT INTO cards(id,user_id,note_id,deck_id,due_at,stability,difficulty,elapsed_days,scheduled_days,reps,lapses,last_review_at,created_at,updated_at) VALUES('c','u','n','d','2026-01-02T00:00:00Z',4.5,5,3,8,2,1,'2026-01-01T00:00:00Z','t','t')")
            connection.execute("ALTER TABLE revlog DROP COLUMN response_time_ms")
            connection.execute("ALTER TABLE cards DROP COLUMN stability_fast")
            connection.execute("ALTER TABLE cards DROP COLUMN fsrs7_state_status")
            connection.execute("ALTER TABLE cards DROP COLUMN learning_step")
            connection.execute("UPDATE scheduler_meta SET value='1' WHERE key='schema_version'")
            apply_schema(connection)
            row = connection.execute("SELECT due_at,stability_fast,fsrs7_state_status,learning_step FROM cards WHERE id='c'").fetchone()
            self.assertEqual(row, ("2026-01-02T00:00:00Z", 4.5, "legacy-approximation", 0))
            version = connection.execute("SELECT value FROM scheduler_meta WHERE key='schema_version'").fetchone()[0]
            self.assertEqual(version, "2")
        finally:
            connection.close()

    def test_sqlite_v1_copy_supplies_explicit_fsrs7_legacy_defaults(self):
        source = sqlite3.connect(":memory:")
        target = sqlite3.connect(":memory:")
        try:
            source.row_factory = sqlite3.Row
            apply_schema(source)
            apply_schema(target)
            source.execute("INSERT INTO decks VALUES('d','u','Deck','t','t')")
            source.execute("INSERT INTO notes VALUES('n','u','d','Basic','{}','[]','t','t')")
            source.execute("INSERT INTO cards(id,user_id,note_id,deck_id,due_at,stability,difficulty,elapsed_days,scheduled_days,reps,lapses,last_review_at,created_at,updated_at) VALUES('c','u','n','d','2026-01-02T00:00:00Z',4.5,5,3,8,2,1,'2026-01-01T00:00:00Z','t','t')")
            source.execute("ALTER TABLE cards DROP COLUMN stability_fast")
            source.execute("ALTER TABLE cards DROP COLUMN fsrs7_state_status")
            source.execute("ALTER TABLE cards DROP COLUMN learning_step")
            source.execute("ALTER TABLE revlog DROP COLUMN response_time_ms")
            source.execute("UPDATE scheduler_meta SET value='1' WHERE key='schema_version'")
            for table in ("decks", "notes", "cards", "revlog", "scheduler_events"):
                _copy_table(source, target, table)
            row = target.execute("SELECT due_at,stability_fast,fsrs7_state_status,learning_step FROM cards WHERE id='c'").fetchone()
            self.assertEqual(row, ("2026-01-02T00:00:00Z", 4.5, "legacy-approximation", 0))
        finally:
            source.close()
            target.close()


if __name__ == "__main__":
    unittest.main()
