"""Stable, filesystem-safe routing of authenticated users to SQLite shards."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path


USER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$")


class ShardRouter:
    """Map a validated user to one deterministic database path.

    The shard count is deployment configuration. Changing it changes mappings
    and therefore requires an offline migration; it is not a runtime toggle.
    """

    def __init__(self, root: str | Path, shard_count: int = 1):
        root_path = Path(root)
        if not str(root).strip() or root_path.name in {".", ".."}:
            raise ValueError("shard root is required")
        try:
            count = int(shard_count)
        except (TypeError, ValueError) as exc:
            raise ValueError("shard_count must be an integer") from exc
        if count < 1 or count > 1024:
            raise ValueError("shard_count must be between 1 and 1024")
        self.root = root_path
        self.shard_count = count

    @staticmethod
    def validate_user(user_id: str) -> str:
        if not isinstance(user_id, str) or not USER_ID_RE.fullmatch(user_id):
            raise ValueError("invalid user_id")
        return user_id

    def shard_index(self, user_id: str) -> int:
        value = self.validate_user(user_id)
        digest = hashlib.sha256(value.encode("utf-8")).digest()
        return int.from_bytes(digest[:8], "big") % self.shard_count

    def db_path(self, user_id: str) -> Path:
        return self.root / f"shard-{self.shard_index(user_id):04d}.db"

    def metadata(self) -> dict[str, object]:
        return {"shard_count": self.shard_count, "shard_hash": "sha256-prefix64-mod"}
