"""Interchange with Anki's documented-on-disk collection package shape.

This module intentionally stays at the package boundary.  It writes a small
standard SQLite collection (``collection.anki2`` plus ``media``) that Anki
Desktop can import, and reads the same tables back into the scheduler snapshot
format.  It does not depend on Anki Desktop or on Anki's private Python
package.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import sqlite3
import time
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Any

try:
    import zstandard as zstd
except ImportError:  # legacy packages remain usable without the optional decoder
    zstd = None


FORMAT = "anki-apkg-v1"
MAX_PACKAGE_BYTES = 16 * 1024 * 1024
MAX_COLLECTION_BYTES = 64 * 1024 * 1024
_MEDIA_NAME = "media"
_BASIC_MODEL_ID = 1700000000000
_BASIC_DECK_ID = 1


def _stable_id(value: str, salt: str) -> int:
    raw = hashlib.sha256((salt + ":" + value).encode("utf-8")).digest()[:8]
    result = int.from_bytes(raw, "big") & ((1 << 63) - 1)
    return result or 1


def _checksum(value: str) -> int:
    return int(hashlib.sha1(value.encode("utf-8")).hexdigest()[:8], 16)


def _timestamp(value: str | None) -> int:
    if not value:
        return int(time.time())
    try:
        return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp())
    except (ValueError, TypeError):
        return int(time.time())


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def _read_varint(raw: bytes, index: int) -> tuple[int, int]:
    value = 0
    shift = 0
    while index < len(raw) and shift <= 63:
        byte = raw[index]
        index += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, index
        shift += 7
    raise ValueError("invalid Anki package metadata protobuf")


def _package_version(archive: zipfile.ZipFile, members: set[str]) -> int:
    """Read Anki's one-field PackageMetadata protobuf without protobuf."""
    if "meta" not in members:
        return 2 if "collection.anki21" in members else 1
    raw = archive.read("meta")
    index = 0
    version = None
    while index < len(raw):
        key, index = _read_varint(raw, index)
        field = key >> 3
        wire = key & 7
        if field == 1 and wire == 0:
            version, index = _read_varint(raw, index)
            continue
        if wire == 0:
            _, index = _read_varint(raw, index)
        elif wire == 1:
            index += 8
        elif wire == 2:
            length, index = _read_varint(raw, index)
            index += length
        elif wire == 5:
            index += 4
        else:
            raise ValueError("unsupported Anki package metadata wire type")
        if index > len(raw):
            raise ValueError("truncated Anki package metadata")
    if version not in {1, 2, 3}:
        raise ValueError("unsupported Anki package metadata version")
    return int(version)


def _read_collection(archive: zipfile.ZipFile, name: str, version: int) -> bytes:
    collection = archive.read(name)
    if version == 3:
        if zstd is None:
            raise ValueError("modern Anki packages require the zstandard dependency")
        try:
            collection = zstd.ZstdDecompressor().decompress(collection, max_output_size=MAX_COLLECTION_BYTES)
        except Exception as exc:
            raise ValueError("invalid zstd-compressed Anki collection") from exc
    if len(collection) > MAX_COLLECTION_BYTES:
        raise ValueError("Anki collection is too large")
    return collection


def _assert_no_media(archive: zipfile.ZipFile, version: int, members: set[str]) -> None:
    """Reject media until the scheduler has a user-scoped media store."""
    if "media" not in members:
        raise ValueError("official package is missing media manifest")
    raw = archive.read("media")
    if version == 3:
        if zstd is None:
            raise ValueError("modern Anki packages require the zstandard dependency")
        try:
            raw = zstd.ZstdDecompressor().decompress(raw, max_output_size=4 * 1024 * 1024)
        except Exception as exc:
            raise ValueError("invalid zstd-compressed Anki media manifest") from exc
        if raw:
            # MediaEntries has one repeated length-delimited field, `entries`.
            key, _ = _read_varint(raw, 0)
            if key >> 3 == 1 and key & 7 == 2:
                raise ValueError("Anki media is unsupported by the scheduler")
            raise ValueError("invalid Anki media manifest")
        return
    try:
        media = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ValueError("invalid Anki media manifest") from exc
    if not isinstance(media, dict):
        raise ValueError("invalid Anki media manifest")
    if media:
        raise ValueError("Anki media is unsupported by the scheduler")


def _default_deck_config(now: int) -> dict[str, Any]:
    """Return a schema-11 deck configuration that Anki can deserialize."""
    return {
        "id": 1,
        "name": "Default",
        "mod": now,
        "usn": -1,
        "maxTaken": 60,
        "autoplay": True,
        "timer": 0,
        "replayq": True,
        "new": {
            "bury": True,
            "delays": [1, 10],
            "initialFactor": 2500,
            "ints": [1, 4],
            "order": 0,
            "perDay": 20,
            "separate": True,
        },
        "rev": {
            "bury": True,
            "ease4": 1.3,
            "fuzz": 0.05,
            "ivlFct": 1,
            "maxIvl": 36500,
            "perDay": 200,
        },
        "lapse": {
            "delays": [10],
            "leechAction": 0,
            "leechFails": 8,
            "minInt": 1,
            "mult": 0,
        },
    }


def _schema(db: sqlite3.Connection) -> None:
    db.executescript(
        """
        PRAGMA user_version = 11;
        CREATE TABLE col (
          id integer primary key, crt integer not null, mod integer not null,
          scm integer not null, ver integer not null, dty integer not null,
          usn integer not null, ls integer not null, conf text not null,
          models text not null, decks text not null, dconf text not null,
          tags text not null
        );
        CREATE TABLE notes (
          id integer primary key, guid text not null, mid integer not null,
          mod integer not null, usn integer not null, tags text not null,
          flds text not null, sfld text not null, csum integer not null,
          flags integer not null, data text not null
        );
        CREATE TABLE cards (
          id integer primary key, nid integer not null, did integer not null,
          ord integer not null, mod integer not null, usn integer not null,
          type integer not null, queue integer not null, due integer not null,
          ivl integer not null, factor integer not null, reps integer not null,
          lapses integer not null, left integer not null, odue integer not null,
          odid integer not null, flags integer not null, data text not null
        );
        CREATE TABLE revlog (
          id integer primary key, cid integer not null, usn integer not null,
          ease integer not null, ivl integer not null, lastIvl integer not null,
          factor integer not null, time integer not null, type integer not null
        );
        CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
        CREATE INDEX ix_notes_csum ON notes (csum);
        CREATE INDEX ix_cards_nid ON cards (nid);
        CREATE INDEX ix_cards_sched ON cards (did, queue, due);
        """
    )


def export_package(snapshot: dict[str, Any]) -> bytes:
    """Export a scheduler snapshot as an Anki-importable ``.apkg``."""
    if not isinstance(snapshot, dict) or snapshot.get("format") != "scheduler-json-v1":
        raise ValueError("unsupported scheduler snapshot")
    user_id = str(snapshot.get("user_id") or "user")
    now = int(time.time())
    collection_day = now // 86400
    decks = snapshot.get("decks") or []
    notes = snapshot.get("notes") or []
    cards = snapshot.get("cards") or []
    cards_by_note: dict[str, dict[str, Any]] = {}
    card_ids: dict[str, int] = {}
    for card in cards:
        cards_by_note.setdefault(str(card.get("note_id")), card)
        card_ids[str(card.get("id"))] = _stable_id(str(card.get("id")), "card")

    deck_ids: dict[str, int] = {}
    deck_json: dict[str, Any] = {}
    for deck in decks:
        name = str(deck.get("name") or "Default")
        did = _stable_id(str(deck.get("id") or name), "deck")
        deck_ids[name] = did
        deck_json[str(did)] = {
            "id": did, "name": name, "desc": "", "dyn": 0, "extendNew": 10,
            "conf": 1, "usn": -1,
            "extendRev": 50, "collapsed": False, "browserCollapsed": False,
            "mid": [_BASIC_MODEL_ID], "newToday": [0, 0], "revToday": [0, 0],
            "lrnToday": [0, 0], "timeToday": [collection_day, 0], "mod": now,
        }
    if not deck_ids:
        deck_ids["Default"] = _BASIC_DECK_ID
        deck_json[str(_BASIC_DECK_ID)] = {
            "id": _BASIC_DECK_ID, "name": "Default", "desc": "", "dyn": 0,
            "conf": 1, "usn": -1,
            "extendNew": 10, "extendRev": 50, "collapsed": False,
            "browserCollapsed": False, "mid": [_BASIC_MODEL_ID],
            "newToday": [0, 0], "revToday": [0, 0], "lrnToday": [0, 0],
            "timeToday": [collection_day, 0], "mod": now,
        }

    models = {str(_BASIC_MODEL_ID): {
        "id": _BASIC_MODEL_ID, "name": "Basic", "type": 0, "mod": now,
        "usn": 0, "sortf": 0, "did": deck_ids.get("Default", _BASIC_DECK_ID),
        "tmpls": [{"name": "Card 1", "ord": 0, "qfmt": "{{Front}}", "afmt": "{{FrontSide}}<hr id=answer>{{Back}}", "bqfmt": "", "bafmt": ""}],
        "flds": [{"name": "Front", "ord": 0, "sticky": False, "rtl": False, "font": "Arial", "size": 20},
                 {"name": "Back", "ord": 1, "sticky": False, "rtl": False, "font": "Arial", "size": 20}],
        "css": ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }",
        "latexPre": "", "latexPost": "", "req": [[0, "all", [0, 1]]], "vers": [], "tags": [], "did": None,
    }}

    output = io.BytesIO()
    db_bytes = io.BytesIO()
    db = sqlite3.connect(":memory:")
    _schema(db)
    db.execute("INSERT INTO col VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", (
        int(time.time() * 1000), now, now, now, 11, 0, -1, now * 1000,
        _json({"newSpread": 0}), _json(models), _json(deck_json), _json({"1": _default_deck_config(now)}), "{}"))
    for note in notes:
        nid = _stable_id(str(note.get("id")), "note")
        deck_name = str(note.get("deck_name") or "Default")
        did = deck_ids.get(deck_name, deck_ids.get("Default", next(iter(deck_ids.values()))))
        fields = note.get("fields") or {}
        front = str(fields.get("Front", fields.get("front", "")))
        back = str(fields.get("Back", fields.get("back", "")))
        flds = "\x1f".join((front, back))
        mod = _timestamp(note.get("updated_at"))
        db.execute("INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)", (
            nid, hashlib.sha1(str(note.get("id")).encode()).hexdigest()[:10], _BASIC_MODEL_ID,
            mod, -1, " " + " ".join(str(t) for t in note.get("tags", [])) + " ", flds, front,
            _checksum(front), 0, "{}"))
        card = cards_by_note.get(str(note.get("id"))) or {}
        cid = card_ids.get(str(card.get("id"))) or _stable_id(str(card.get("id") or note.get("id")), "card")
        due_at = card.get("due_at")
        try:
            due_timestamp = int(datetime.fromisoformat(str(due_at).replace("Z", "+00:00")).timestamp()) if due_at else now
        except (ValueError, TypeError):
            due_timestamp = now
        state = int(card.get("state", 0) or 0)
        # FSRS State values are New=0, Learning=1, Review=2,
        # Relearning=3.  Keep Anki's queue/type distinction intact.
        queue = {0: 0, 1: 1, 2: 2, 3: 1}.get(state, 0)
        card_type = {0: 0, 1: 1, 2: 2, 3: 3}.get(state, 0)
        ivl = int(card.get("scheduled_days", 0) or 0)
        due_value = 0 if queue == 0 else (due_timestamp if queue == 1 else due_timestamp // 86400 - collection_day)
        db.execute("INSERT INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            cid, nid, did, 0, mod, -1, card_type, queue, due_value, ivl, 2500,
            int(card.get("reps", 0) or 0), int(card.get("lapses", 0) or 0), 0, 0, 0, 0, "{}"))
    used_revlog_ids: set[int] = set()
    for index, entry in enumerate(snapshot.get("revlog") or []):
        cid = card_ids.get(str(entry.get("card_id")))
        if cid is None:
            continue
        revlog_id = _timestamp(entry.get("reviewed_at")) * 1000 + (index % 1000)
        while revlog_id in used_revlog_ids:
            revlog_id += 1
        used_revlog_ids.add(revlog_id)
        db.execute("INSERT INTO revlog VALUES (?,?,?,?,?,?,?,?,?)", (
            revlog_id, cid, -1, int(entry.get("rating", 0) or 0),
            int(entry.get("scheduled_days", 0) or 0), int(entry.get("elapsed_days", 0) or 0),
            2500, 0, 0))
    db.commit()
    for line in db.iterdump():
        db_bytes.write((line + "\n").encode())
    # iterdump is not a SQLite database; use backup into a temporary file.
    import tempfile
    handle = tempfile.NamedTemporaryFile(suffix=".anki2", delete=False)
    temp_path = handle.name
    handle.close()
    try:
        target = sqlite3.connect(temp_path)
        db.backup(target)
        target.close()
        with open(temp_path, "rb") as source:
            collection = source.read()
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            pass
    db.close()
    fixed = zipfile.ZipInfo("collection.anki2", date_time=(1980, 1, 1, 0, 0, 0)); fixed.compress_type = zipfile.ZIP_DEFLATED; fixed.create_system = 0; fixed.external_attr = 0
    media = zipfile.ZipInfo(_MEDIA_NAME, date_time=(1980, 1, 1, 0, 0, 0)); media.compress_type = zipfile.ZIP_DEFLATED; media.create_system = 0; media.external_attr = 0
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(fixed, collection)
        archive.writestr(media, "{}")
    result = output.getvalue()
    if len(result) > MAX_PACKAGE_BYTES:
        raise ValueError("package is too large")
    return result


def import_package(raw: bytes, user_id: str) -> dict[str, Any]:
    """Read an official Anki package into a user-scoped scheduler snapshot."""
    if not isinstance(raw, (bytes, bytearray)) or len(raw) > MAX_PACKAGE_BYTES:
        raise ValueError("package is too large")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        members = set(archive.namelist())
        version = _package_version(archive, members)
        collection_name = {
            1: "collection.anki2",
            2: "collection.anki21",
            3: "collection.anki21b",
        }[version]
        if collection_name not in members:
            raise ValueError(f"official package is missing {collection_name}")
        _assert_no_media(archive, version, members)
        collection = _read_collection(archive, collection_name, version)
    with sqlite3.connect(":memory:") as db:
        db.executescript("".join([]))
        with io.BytesIO(collection) as src:
            import tempfile
            handle = tempfile.NamedTemporaryFile(suffix=".anki2", delete=False)
            temp_path = handle.name
            try:
                handle.write(src.read()); handle.close()
                source = sqlite3.connect(temp_path)
                source.row_factory = sqlite3.Row
                try:
                    tables = {row[0] for row in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                    required = {"col", "notes", "cards"}
                    if not required.issubset(tables): raise ValueError("invalid Anki collection schema")
                    col = source.execute("SELECT crt FROM col LIMIT 1").fetchone()
                    crt = int(col[0]) if col else int(time.time())
                    collection_day = crt // 86400
                    decks_json = json.loads(source.execute("SELECT decks FROM col LIMIT 1").fetchone()[0])
                    models_json = json.loads(source.execute("SELECT models FROM col LIMIT 1").fetchone()[0])
                    notes: list[dict[str, Any]] = []; cards: list[dict[str, Any]] = []; revlog: list[dict[str, Any]] = []
                    seen_notes: set[int] = set()
                    for row in source.execute("SELECT * FROM notes ORDER BY id"):
                        model = models_json.get(str(row["mid"]), {})
                        names = [str(field.get("name")) for field in model.get("flds", [])]
                        values = row["flds"].split("\x1f")
                        fields = {name: values[index] if index < len(values) else "" for index, name in enumerate(names)}
                        if "Front" not in fields and values: fields["Front"] = values[0]
                        if "Back" not in fields and len(values) > 1: fields["Back"] = values[1]
                        notes.append({"id": str(row["id"]), "deck_name": "Default", "model": "Basic", "fields": fields, "tags": str(row["tags"]).split()})
                        seen_notes.add(int(row["id"]))
                    for row in source.execute("SELECT * FROM cards ORDER BY id"):
                        if int(row["nid"]) not in seen_notes: continue
                        deck = decks_json.get(str(row["did"]), {})
                        queue = int(row["queue"])
                        if queue == 1:
                            due_timestamp = max(0, int(row["due"]))
                        elif queue == 0:
                            due_timestamp = int(time.time())
                        else:
                            due_timestamp = max(0, collection_day + int(row["due"])) * 86400
                        due = datetime.fromtimestamp(due_timestamp, tz=timezone.utc).isoformat().replace("+00:00", "Z")
                        card_type = int(row["type"])
                        state = {0: 0, 1: 1, 2: 2, 3: 3}.get(card_type, 0 if queue == 0 else 2)
                        cards.append({"id": str(row["id"]), "note_id": str(row["nid"]), "deck_id": str(row["did"]), "due_at": due, "state": state, "scheduled_days": int(row["ivl"]), "reps": int(row["reps"]), "lapses": int(row["lapses"]), "version": 0})
                    if "revlog" in tables:
                        valid_card_ids = {card["id"] for card in cards}
                        for row in source.execute("SELECT * FROM revlog ORDER BY id"):
                            if str(row["cid"]) not in valid_card_ids:
                                continue
                            reviewed_at = datetime.fromtimestamp(int(row["id"]) / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z")
                            revlog.append({
                                "card_id": str(row["cid"]), "event_id": "anki-revlog-" + str(row["id"]),
                                "rating": int(row["ease"]), "state_before": 0, "state_after": 0,
                                "scheduled_days": int(row["ivl"]), "elapsed_days": int(row["lastIvl"]),
                                "reviewed_at": reviewed_at, "old_version": 0, "new_version": 0,
                            })
                    for note in notes:
                        matching = next((card for card in cards if card["note_id"] == note["id"]), None)
                        note["deck_id"] = matching.get("deck_id", "1") if matching else "1"
                        note["deck_name"] = decks_json.get(str(note["deck_id"]), {}).get("name", "Default")
                    decks = [{"id": str(key), "name": str(value.get("name") or "Default")} for key, value in decks_json.items() if not value.get("dyn")]
                    return {"format": "scheduler-json-v1", "user_id": user_id, "decks": decks, "notes": notes, "cards": cards, "revlog": revlog}
                finally:
                    source.close()
            finally:
                try:
                    os.unlink(temp_path)
                except OSError:
                    pass
