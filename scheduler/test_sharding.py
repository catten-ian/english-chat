import tempfile
import unittest
from pathlib import Path

from .sharding import ShardRouter


class ShardRouterTests(unittest.TestCase):
    def test_mapping_is_stable_and_safe(self):
        with tempfile.TemporaryDirectory() as tmp:
            router = ShardRouter(Path(tmp) / "shards", 8)
            first = router.db_path("alice")
            self.assertEqual(first, router.db_path("alice"))
            self.assertEqual(first.parent, Path(tmp) / "shards")
            self.assertRegex(first.name, r"^shard-\d{4}\.db$")

    def test_invalid_configuration_and_user_are_rejected(self):
        with self.assertRaises(ValueError):
            ShardRouter("", 2)
        with self.assertRaises(ValueError):
            ShardRouter("shards", 0)
        with self.assertRaises(ValueError):
            ShardRouter("shards", 1025)
        router = ShardRouter("shards", 2)
        with self.assertRaises(ValueError):
            router.db_path("../escape")

    def test_metadata_declares_hash_algorithm(self):
        router = ShardRouter("shards", 3)
        self.assertEqual(router.metadata(), {"shard_count": 3, "shard_hash": "sha256-prefix64-mod"})


if __name__ == "__main__":
    unittest.main()
