"""CLI for verified native scheduler backup and restore operations."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .backup import (backup_database, backup_shards, restore_database, restore_shards,
                     verify_database, verify_shards)
from .reshard import reshard


def main() -> None:
    parser = argparse.ArgumentParser(description="native scheduler SQLite backup tools")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("backup", "verify"):
        cmd = sub.add_parser(name)
        cmd.add_argument("path", type=Path)
        if name == "backup":
            cmd.add_argument("destination", type=Path)
    restore = sub.add_parser("restore")
    restore.add_argument("source", type=Path)
    restore.add_argument("destination", type=Path)
    restore.add_argument("--rollback", type=Path)
    shard_backup = sub.add_parser("backup-shards")
    shard_backup.add_argument("root", type=Path)
    shard_backup.add_argument("destination", type=Path)
    shard_backup.add_argument("--count", type=int, required=True)
    shard_verify = sub.add_parser("verify-shards")
    shard_verify.add_argument("root", type=Path)
    shard_verify.add_argument("--count", type=int, required=True)
    shard_restore = sub.add_parser("restore-shards")
    shard_restore.add_argument("source", type=Path)
    shard_restore.add_argument("destination", type=Path)
    shard_restore.add_argument("--count", type=int, required=True)
    shard_restore.add_argument("--rollback", type=Path)
    move = sub.add_parser("reshard")
    move.add_argument("source", type=Path)
    move.add_argument("destination", type=Path)
    move.add_argument("--source-count", type=int, required=True)
    move.add_argument("--destination-count", type=int, required=True)
    args = parser.parse_args()
    if args.command == "backup":
        result = backup_database(args.path, args.destination)
    elif args.command == "verify":
        result = verify_database(args.path)
    elif args.command == "backup-shards":
        result = backup_shards(args.root, args.destination, args.count)
    elif args.command == "verify-shards":
        result = verify_shards(args.root, args.count)
    elif args.command == "restore-shards":
        result = restore_shards(args.source, args.destination, args.count, args.rollback)
    elif args.command == "reshard":
        result = reshard(args.source, args.source_count, args.destination, args.destination_count)
    else:
        result = restore_database(args.source, args.destination, args.rollback)
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
