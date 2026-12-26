# Official Anki Package Boundary

The native scheduler has two deliberately different package formats:

- `native-anki-apkg-v1` is the project-owned JSON-in-ZIP migration format. It
  is deterministic and is not an Anki Desktop package.
- `anki-apkg-v1` is a standard Anki package shape containing a collection
  member (`collection.anki2` or `collection.anki21`, with SQLite tables `col`,
  `notes`, `cards`, `revlog`, and `graves`) and the required `media` manifest.
  The importer also recognizes Anki 25.09.2's modern `meta` protobuf with
  version 3, reads `collection.anki21b`, and zstd-decompresses the collection.
  This modern path currently covers the no-media Basic subset; the media map
  and media payloads remain outside the scheduler's interchange model and a
  non-empty media manifest is rejected instead of being silently discarded.
  The local gateway exposes it at
  `GET /api/native-anki/export/official-apkg` and accepts it at
  `POST /api/native-anki/import/official-apkg` with an `event_id`.

The official boundary intentionally maps the scheduler's Basic `Front` and
`Back` fields into Anki's Basic note model. It maps New/Learning/Review/
Relearning card states to Anki card type and queue values, and imports note,
card, deck, due, interval, repetition, and lapse fields back into the local
snapshot format. The import is user-scoped and committed transactionally by
the scheduler.

This is not a claim of full Anki sync compatibility. The current scheduler has
one card per note and does not yet import/export arbitrary note models,
templates, media files, filtered decks, or complete revlog history. Those are
separate compatibility milestones. Do not expose the scheduler's SQLite file
to Anki clients or call the native migration package an official `.apkg`.

Verification:

- `scheduler/test_official_apkg.py` verifies the standard ZIP entries,
  SQLite integrity, schema-11 deck config fields, Basic model fields, Chinese
  note content, New/Learning/Review card types and queues, revlog rows, and a
  modern `meta` + zstd `collection.anki21b` import fixture, plus rejection of
  legacy packages carrying media.
- `scheduler/test_http.py` verifies export followed by authenticated import
  into a second user namespace. Both modules passed together on 2026-10-24
  (13 tests).
- `scripts/verify-official-anki-apkg.ps1` now runs a disposable official Anki
  `25.09.2` Python-library round trip. It imports the scheduler package with
  `anki.importing.apkg.AnkiPackageImporter`, exports it with
  `anki.exporting.AnkiPackageExporter`, and imports that result back into the
  scheduler. The 2026-10-25 run created one note and one card in official
  Anki, preserved the Chinese `Back` field, and re-imported one note and one
  card. The script creates a temporary venv/cache and removes them before it
  exits; it never opens a profile, starts a GUI, or contacts AnkiWeb.
- Official Anki Desktop interoperability remains unverified. Anki 26.8.1 was
  started with an isolated profile under
  `D:\temp\anki-gui-acceptance-20261023\profile-clean`; after startup the GUI
  raised an unhandled Microsoft .NET Framework exception and opened the
  Windows real-time debugger. The import menu did not open, and no export or
  official-client round-trip was completed. The user's existing profile was
  not selected or modified.

- Follow-up attempt (2026-10-24): generated a one-note package with the current
  branch exporter and started Anki 26.8.1 using a new `--base` directory and
  the package path as its positional import argument (avoiding the file picker).
  The same unhandled .NET exception appeared during startup. After closing only
  the Anki PID started for this attempt, a read-only query of its disposable
  collection found zero notes and no test marker, so import did not complete.
  No export or round-trip was attempted. The disposable directory is
  `D:\temp\anki-gui-interop-20261024`; no real Anki profile was used.

Read-only source cross-check (2026-10-24): the Anki 25.09.2 source at
`F:\my_doc\code\toki\anki-25.09.2` checks for `collection.anki21` first and
falls back to `collection.anki2`; `.anki21` selects the v2-scheduler import
path. It reads the package's `media` map. The local importer now accepts both
collection member names, but media payloads remain outside the scheduler's
current interchange model. Its CLI accepts a separate base directory and a
positional file-to-import argument, which was used for the follow-up attempt
above.
The current scheduler exporter intentionally emits only the legacy
`collection.anki2` + empty-media, Basic-note subset, which remains accepted by
the Anki 25.09.2 importer as its fallback path. Modern package import requires
the optional `zstandard` dependency from `scheduler/requirements.txt`. This
confirms the package entry names and compatibility direction, but source
inspection is not GUI acceptance and the checkout was not modified.


Fresh repeat on 2026-10-25 used the read-only source checkout
`F:\my_doc\code\toki\anki-25.09.2` and a disposable Python 3.9 environment.
The Anki 25.09.2 importer read the scheduler's `collection.anki2` package;
the official exporter emitted `collection.anki2`, `collection.anki21`, and
`media`; the scheduler re-imported one note and one card with the Chinese
`Back` value intact. The verifier removed its temporary venv/cache on exit.
This is official-library interoperability, not Anki Desktop GUI acceptance.

The official-library round trip is stronger evidence than SQLite/schema
inspection, but it is still headless library interoperability. It does not
close the separate desktop GUI gate below.

Fresh local verification on 2026-10-31 repeated the official-library package
check using the read-only `F:\my_doc\code\toki\anki-25.09.2` checkout and a
disposable Python environment. The scheduler tests passed the modern
`collection.anki21b` + zstd fixture, and the official-library round trip again
preserved one note, one card, and the Chinese `Back` field. The disposable
environment was removed after the run; this remains headless evidence and does
not close the Desktop GUI gate.

Desktop retry on 2026-10-31 used the installed Anki executable at
`C:\Users\lth75\AppData\Local\Programs\Anki\Anki.exe`, a new base/profile,
`--safemode`, and a newly generated one-note package. The exact Anki PID
`14208` exited before creating a profile collection; the isolated directory
contained only `prefs21.db` and the input package, so no GUI import occurred.
The directory was removed afterward. The existing user Anki process and profile
were not touched, and the GUI gate remains open.
