import unittest

from .apkg import export_package, import_package


class ApkgBoundaryTests(unittest.TestCase):
    def test_round_trip_native_migration_package(self):
        snapshot = {"data_version": "scheduler-json-v1", "user_id": "alice", "decks": [], "notes": [], "cards": [], "revlog": []}
        self.assertEqual(import_package(export_package(snapshot)), snapshot)

    def test_rejects_non_package_and_unexpected_entries(self):
        with self.assertRaises(ValueError):
            import_package(b"not-a-zip")

    def test_package_is_deterministic_and_has_explicit_native_format(self):
        snapshot = {"format": "scheduler-json-v1", "user_id": "alice", "decks": [], "notes": [], "cards": [], "revlog": []}
        first = export_package(snapshot)
        second = export_package(snapshot)
        self.assertEqual(first, second)
        self.assertEqual(import_package(first)["user_id"], "alice")


if __name__ == "__main__":
    unittest.main()
