"""Verify the scheduler package against the official Anki Python library.

This is a disposable, headless compatibility check.  It intentionally does
not open a user profile, contact AnkiWeb, or start the Anki GUI.
"""
from __future__ import annotations

import argparse
import json
import sys
import zipfile
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--app-root", required=True, type=Path)
    parser.add_argument("--anki-source", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    args = parser.parse_args()

    sys.path.insert(0, str(args.app_root))
    from scheduler.official_apkg import export_package, import_package

    import anki.lang
    from anki.collection import Collection
    from anki.exporting import AnkiPackageExporter
    from anki.importing.apkg import AnkiPackageImporter

    anki.lang.set_lang("en_US")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    source_package = args.output_dir / "scheduler-export.apkg"
    imported_collection = args.output_dir / "official-import.anki2"
    official_package = args.output_dir / "official-export.apkg"

    snapshot = {
        "format": "scheduler-json-v1",
        "user_id": "official-interop",
        "decks": [{"id": "deck-1", "name": "Interop"}],
        "notes": [{
            "id": "note-1", "deck_name": "Interop",
            "fields": {"Front": "official hello", "Back": "官方互操作"},
            "tags": ["interop"],
        }],
        "cards": [{
            "id": "card-1", "note_id": "note-1",
            "due_at": "2026-10-25T00:00:00Z", "state": 0,
            "scheduled_days": 0, "reps": 0, "lapses": 0,
        }],
        "revlog": [],
    }

    source_package.write_bytes(export_package(snapshot))
    collection = Collection(str(imported_collection))
    try:
        AnkiPackageImporter(collection, str(source_package)).run()
        official_notes = int(collection.db.scalar("select count(*) from notes"))
        official_cards = int(collection.db.scalar("select count(*) from cards"))
        official_fields = str(collection.db.scalar("select flds from notes"))
    finally:
        collection.close()

    exported = Collection(str(imported_collection))
    try:
        AnkiPackageExporter(exported).exportInto(str(official_package))
    finally:
        exported.close()

    roundtrip = import_package(official_package.read_bytes(), "roundtrip-user")
    back = roundtrip["notes"][0]["fields"]["Back"]
    if back != "官方互操作":
        raise RuntimeError(f"Unicode field was not preserved: {back!r}")
    if official_notes != 1 or official_cards != 1:
        raise RuntimeError("official Anki importer did not create one note and card")

    source_version = "unknown"
    version_file = args.anki_source / ".version"
    if version_file.exists():
        source_version = version_file.read_text(encoding="utf-8").strip()

    with zipfile.ZipFile(source_package) as archive:
        source_members = sorted(archive.namelist())
    with zipfile.ZipFile(official_package) as archive:
        official_members = sorted(archive.namelist())

    print(json.dumps({
        "ok": True,
        "anki_source": str(args.anki_source),
        "anki_source_version": source_version,
        "official_import": {
            "notes": official_notes,
            "cards": official_cards,
            "fields_unicode_escape": official_fields.encode("unicode_escape").decode(),
        },
        "scheduler_package_members": source_members,
        "official_export_members": official_members,
        "scheduler_reimport": {
            "notes": len(roundtrip["notes"]),
            "cards": len(roundtrip["cards"]),
            "front": roundtrip["notes"][0]["fields"]["Front"],
            "back_unicode_escape": back.encode("unicode_escape").decode(),
        },
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
