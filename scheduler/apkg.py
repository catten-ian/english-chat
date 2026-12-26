"""Minimal, deterministic .apkg interchange boundary for native cards.

This module deliberately emits a documented JSON-in-ZIP package rather than
pretending to implement Anki's private collection schema. It is a migration
artifact until official Anki interoperability is validated separately.
"""
from __future__ import annotations

import io
import json
import zipfile
from typing import Any


FORMAT = "native-anki-apkg-v1"
MAX_PACKAGE_BYTES = 8 * 1024 * 1024


def export_package(snapshot: dict[str, Any]) -> bytes:
    if not isinstance(snapshot, dict) or snapshot.get("format", "scheduler-json-v1") != "scheduler-json-v1":
        raise ValueError("unsupported scheduler snapshot")
    payload = {"format": FORMAT, "snapshot": snapshot}
    output = io.BytesIO()
    # ZipFile otherwise embeds the current timestamp, making identical
    # snapshots produce different bytes and undermining checksum-based backup
    # verification. Use a fixed DOS timestamp and stable metadata.
    entry = zipfile.ZipInfo("native-scheduler.json", date_time=(1980, 1, 1, 0, 0, 0))
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.create_system = 0
    entry.external_attr = 0
    content = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(entry, content)
    result = output.getvalue()
    if len(result) > MAX_PACKAGE_BYTES:
        raise ValueError("package is too large")
    return result


def import_package(raw: bytes) -> dict[str, Any]:
    if not isinstance(raw, (bytes, bytearray)) or len(raw) > MAX_PACKAGE_BYTES:
        raise ValueError("package is too large")
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            names = archive.namelist()
            if names != ["native-scheduler.json"]:
                raise ValueError("unexpected package entries")
            payload = json.loads(archive.read("native-scheduler.json"))
    except (zipfile.BadZipFile, KeyError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid native package") from exc
    if not isinstance(payload, dict) or payload.get("format") != FORMAT or not isinstance(payload.get("snapshot"), dict):
        raise ValueError("unsupported native package")
    return payload["snapshot"]
