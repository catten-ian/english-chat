"""Verified SQLite backup and restore helpers for the native scheduler."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import uuid
from pathlib import Path

from .sharding import ShardRouter


_SHARD_MANIFEST = ".shards-manifest.json"


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _read_shard_manifest(root: Path, shard_count: int) -> tuple[dict[str, str] | None, str | None]:
    manifest_path = root / _SHARD_MANIFEST
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if not isinstance(manifest, dict) or manifest.get("format") != "scheduler-shards-v1":
            raise ValueError("unsupported shard manifest format")
        if manifest.get("shard_count") != shard_count:
            raise ValueError("shard count does not match manifest")
        shards = manifest.get("shards")
        if not isinstance(shards, dict):
            raise ValueError("manifest shards must be an object")
        for name, digest in shards.items():
            if not isinstance(name, str) or not isinstance(digest, str):
                raise ValueError("invalid shard manifest entry")
            if not name.startswith("shard-") or not name.endswith(".db"):
                raise ValueError("invalid shard filename in manifest")
            try:
                index = int(name[6:-3])
            except ValueError as exc:
                raise ValueError("invalid shard filename in manifest") from exc
            if index < 0 or index >= shard_count or name != f"shard-{index:04d}.db":
                raise ValueError("shard filename is outside configured shard count")
            if len(digest) != 64 or any(char not in "0123456789abcdef" for char in digest):
                raise ValueError("invalid shard digest in manifest")
        return shards, None
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
        return None, str(exc)


def backup_database(source: str | Path, destination: str | Path) -> dict[str, object]:
    """Create an atomic SQLite backup and verify its integrity."""
    source = Path(source)
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    source = source.resolve()
    destination = destination.resolve()
    if not source.exists():
        raise FileNotFoundError(f"scheduler database does not exist: {source}")
    if source == destination:
        raise ValueError("source and destination must differ")
    temporary = destination.with_name(destination.name + ".tmp")
    if temporary.exists():
        temporary.unlink()
    src = sqlite3.connect(str(source), timeout=15)
    dst = sqlite3.connect(str(temporary), timeout=15)
    try:
        src.backup(dst)
        dst.commit()
        result = dst.execute("PRAGMA integrity_check").fetchone()[0]
        if result != "ok":
            raise RuntimeError(f"scheduler backup integrity check failed: {result}")
    finally:
        dst.close()
        src.close()
    temporary.replace(destination)
    return {"path": str(destination), "integrity": result}


def verify_database(path: str | Path) -> dict[str, object]:
    path = Path(path)
    conn = None
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=15)
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        tables = conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
        return {"path": str(path), "integrity": integrity, "tables": tables, "ok": integrity == "ok" and tables > 0}
    except (OSError, sqlite3.DatabaseError) as exc:
        return {"path": str(path), "integrity": None, "tables": 0, "ok": False, "error": str(exc)}
    finally:
        if conn is not None:
            conn.close()


def restore_database(source: str | Path, destination: str | Path,
                     rollback: str | Path | None = None) -> dict[str, object]:
    """Restore a verified scheduler backup, retaining an optional rollback copy."""
    source = Path(source)
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    checked = verify_database(source)
    if not checked["ok"]:
        raise RuntimeError("refusing to restore an invalid scheduler backup")
    if rollback is not None and destination.exists():
        backup_database(destination, rollback)
    temporary = destination.with_name(destination.name + ".restore.tmp")
    backup_database(source, temporary)
    temporary.replace(destination)
    return {"restored": str(destination), "rollback": str(rollback) if rollback else None,
            "integrity": verify_database(destination)["integrity"]}


def backup_shards(shard_root: str | Path, destination_root: str | Path,
                  shard_count: int) -> dict[str, object]:
    """Back up existing shards and publish a manifest that identifies them."""
    router = ShardRouter(shard_root, shard_count)
    destination = Path(destination_root)
    destination.mkdir(parents=True, exist_ok=True)
    results = []
    for index in range(router.shard_count):
        source = router.root / f"shard-{index:04d}.db"
        if not source.exists():
            continue
        target = destination / source.name
        results.append(backup_database(source, target))
    shards = {Path(item["path"]).name: _sha256(Path(item["path"])) for item in results}
    manifest = {"format": "scheduler-shards-v1", "shard_count": router.shard_count,
                "shards": shards}
    manifest_path = destination / _SHARD_MANIFEST
    temporary = destination / f"{_SHARD_MANIFEST}.{uuid.uuid4().hex}.tmp"
    temporary.write_text(json.dumps(manifest, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(manifest_path)
    return {"shard_count": router.shard_count, "backed_up": len(results),
            "results": results, "manifest": str(manifest_path)}


def verify_shards(shard_root: str | Path, shard_count: int) -> dict[str, object]:
    router = ShardRouter(shard_root, shard_count)
    expected, manifest_error = _read_shard_manifest(router.root, router.shard_count)
    results = []
    actual = {path.name for path in router.root.glob("shard-*.db") if path.is_file()}
    for index in range(router.shard_count):
        source = router.root / f"shard-{index:04d}.db"
        if source.exists():
            result = verify_database(source)
            if expected is not None:
                try:
                    matches = expected.get(source.name) == _sha256(source)
                except OSError:
                    matches = False
                if not matches:
                    result = {**result, "ok": False, "error": "shard digest does not match manifest"}
            results.append(result)
    listed = set(expected or {})
    missing = sorted(listed - actual)
    unexpected = sorted(actual - listed) if expected is not None else []
    ok = expected is not None and not missing and not unexpected and all(item["ok"] for item in results)
    return {"shard_count": router.shard_count, "verified": len(results),
            "ok": ok, "results": results, "missing": missing, "unexpected": unexpected,
            "manifest_error": manifest_error, "manifest_shards": expected}


def restore_shards(source_root: str | Path, destination_root: str | Path,
                   shard_count: int, rollback_root: str | Path | None = None) -> dict[str, object]:
    """Restore a complete verified shard set, rolling back partial publication."""
    source_router = ShardRouter(source_root, shard_count)
    destination_router = ShardRouter(destination_root, shard_count)
    rollback_router = ShardRouter(rollback_root, shard_count) if rollback_root else None
    checked = verify_shards(source_router.root, source_router.shard_count)
    if not checked["ok"]:
        raise RuntimeError("refusing to restore an incomplete or invalid shard backup")

    destination_router.root.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex
    staged: dict[str, Path] = {}
    original_shards = {path.name for path in destination_router.root.glob("shard-*.db") if path.is_file()}
    saved_originals: dict[str, Path] = {}
    if rollback_router is not None:
        backup_shards(destination_router.root, rollback_router.root, shard_count)
    results = []
    manifest_shards = checked["manifest_shards"]
    assert isinstance(manifest_shards, dict)
    try:
        for name in sorted(original_shards):
            source = destination_router.root / name
            internal = destination_router.root / f".{name}.{token}.rollback.tmp"
            backup_database(source, internal)
            saved_originals[name] = internal
        for name in sorted(manifest_shards):
            source = source_router.root / name
            temporary = destination_router.root / f".{name}.{token}.restore.tmp"
            backup_database(source, temporary)
            staged[name] = temporary
            if _sha256(temporary) != manifest_shards[name]:
                raise RuntimeError(f"shard changed after backup verification: {name}")
        for name in sorted(staged):
            os.replace(staged[name], destination_router.root / name)
            results.append({"restored": str(destination_router.root / name), "integrity": "ok"})
        for name in sorted(original_shards - set(staged)):
            (destination_router.root / name).unlink()
    except Exception:
        rollback_errors = []
        for name in reversed(sorted(original_shards | set(staged))):
            target = destination_router.root / name
            saved = saved_originals.get(name)
            if saved is not None and saved.exists():
                try:
                    os.replace(saved, target)
                except OSError as exc:
                    rollback_errors.append(str(exc))
            elif name not in original_shards and target.exists():
                try:
                    target.unlink()
                except OSError as exc:
                    rollback_errors.append(str(exc))
        if rollback_errors:
            raise RuntimeError("shard restore failed and rollback was incomplete: " + "; ".join(rollback_errors))
        raise
    finally:
        for temporary in staged.values():
            temporary.unlink(missing_ok=True)
        for temporary in saved_originals.values():
            temporary.unlink(missing_ok=True)
    return {"shard_count": source_router.shard_count, "restored": len(results), "results": results}
