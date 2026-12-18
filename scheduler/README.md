# Local scheduler

This package is the first local implementation of the native web scheduler described in `docs/anki-project-plan.md`.

## Local run

Install Python dependencies in Python 3.9+ and install the root Node dependency
with Node.js >=24 (required by `ts-fsrs` 6.0.1):

```powershell
python -m pip install -r scheduler/requirements.txt
npm ci
$env:AI_EN_SCHEDULER_SECRET = 'local-development-secret'
python -m scheduler
```

The service binds to `127.0.0.1:8092` by default. It is an internal service: every non-health request needs `X-Scheduler-Secret` and `X-Scheduler-User` headers supplied by the trusted application gateway. The scheduler must never be exposed directly to browsers; the user header is an authenticated gateway context, not a client identity field.

For the shared transactional backend rehearsal, set
`AI_EN_SCHEDULER_DATABASE_URL` to a disposable PostgreSQL DSN. This selects
`storage_mode=postgresql-shared` and `scaling_status=horizontal-ready-shared-postgresql`;
the service creates its schema on startup, checks out bounded pool connections
per request thread, and uses PostgreSQL row locks plus `(user_id,event_id)`
constraints for answer transactions. Do not point this setting at a production
database or at an Anki `.anki2` file. `AI_EN_SCHEDULER_DATABASE_URL` cannot be
combined with SQLite sharding.

For the same-host multi-process mode, set `AI_EN_SCHEDULER_SHARD_ROOT` and
`AI_EN_SCHEDULER_SHARD_COUNT` (for example, `2`). Each authenticated user is
routed deterministically to one `shard-XXXX.db`; multiple scheduler processes
may share that directory through SQLite transactions. Changing the count is an
offline migration, and the directory must not be replicated across hosts while
active. Health then reports `sqlite-user-sharded`.

The local HTTP contract is intentionally small:

- `GET /health` is public and reports the scheduler/data protocol versions.
- Authenticated `GET /v1/decks` and `/v1/export` use the trusted user header.
- Authenticated `POST /v1/notes`, `/v1/cards/query-due`, `/v1/cards/preview`, and `/v1/cards/{id}/answer` provide review operations.
- Import is explicit: preview/commit for notes, plus read-only `/v1/import/validate` for migration snapshots.

All business responses include `scheduler_version`, `schema_version`, `data_version`, and `fsrs_parameters_version`. Callers must reject an unknown `data_version` or FSRS parameter profile instead of guessing at field semantics.

FSRS-7 calculations run in the persistent `scheduler/fsrs-node-worker.cjs`
process. Python remains the storage/API transaction boundary. Schema v2 adds
the FSRS-7 fast stability trace and measured response-time revlog field while
preserving existing due dates. v1 cards with history replay their available
chronological revlog to rebuild FSRS-7 memory values; cards without history or
with invalid history receive explicit statuses instead of fabricated memory.
No legacy due dates are changed by this replay. The service also exposes pace estimates and concept/scenario-tagged
cross-scenario evidence through `/v1/pace/estimate` and
`/v1/mastery/cross-scenario`.

Card preview returns note content and four read-only scheduling options. Pace
estimates use measured response-time history where available, disclose the
sample count and confidence, and otherwise label their 30-second fallback.
New-card estimates assume three learning exposures. Newly generated weak-point
questions tag their weak-point concept IDs and AI-generated English scenario
labels; existing cards without explicit tags are omitted until linked.
Cross-scenario summaries report coverage and are evidence summaries, not a
separate FSRS schedule or an assertion of mastery.

To migrate a verified disposable SQLite scheduler database or shard set into an
empty PostgreSQL schema, use the one-shot importer (with the same DSN in the
environment):

```powershell
$env:AI_EN_SCHEDULER_DATABASE_URL = 'postgresql://postgres@127.0.0.1:55432/scheduler'
python -m scheduler.migrate data/scheduler.db
```

The importer validates SQLite integrity, foreign keys, table shape, and unique
user ownership before opening the destination transaction. Row counts are
checked before commit; a conflict or write failure rolls back all copied rows.

For migration, `GET /v1/export/official-apkg` emits a standard-shaped
`collection.anki2` plus `media` package, and `POST /v1/import/official-apkg`
reads that package back into the authenticated user's namespace. This is a
Basic-note/card/revlog compatibility boundary, not full Anki sync; see
`docs/anki-official-apkg.md`.

Run the isolated Python tests from the repository root after installing the dependency:

```powershell
python -m unittest scheduler.test_scheduler scheduler.test_http scheduler.test_postgres_integration -v
```

Verified scheduler database backup and restore:

```powershell
python -m scheduler.backup_cli backup data/scheduler.db data/backups/scheduler.db
python -m scheduler.backup_cli verify data/backups/scheduler.db
python -m scheduler.backup_cli restore data/backups/scheduler.db data/scheduler.db --rollback data/backups/pre-restore.db
```

Sharded deployments use the per-shard commands instead:

```powershell
python -m scheduler.backup_cli backup-shards data/scheduler-shards data/backups/shards --count 2
python -m scheduler.backup_cli verify-shards data/backups/shards --count 2
python -m scheduler.backup_cli restore-shards data/backups/shards data/scheduler-shards --count 2 --rollback data/backups/pre-restore-shards
```

Changing the shard count is an offline operation. Stop all scheduler writers and
run the atomic reshard command with a new, non-existing destination:

```powershell
python -m scheduler.backup_cli reshard data/scheduler-shards data/scheduler-shards-v3 --source-count 2 --destination-count 3
```

The source remains untouched on failure; the destination is published only
after all rows and SQLite integrity checks pass.

Restore refuses an invalid source and can retain a verified rollback copy. Stop the scheduler before replacing its live database.
