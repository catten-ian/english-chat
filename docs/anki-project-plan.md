# Anki Native Multi-User Scheduler: Local Delivery Plan

Updated: 2026-10-31
Execution branch/worktree: local `anki` worktree only
Scope: local development and acceptance. No cloud server, production database,
public proxy, GitHub remote, or real Anki profile may be modified.

## 1. Outcome

Deliver a web review system whose online source of truth is an application-owned
FSRS scheduler rather than Anki Desktop/AnkiConnect. Authenticated users can
create, review, export, and import their own cards without seeing another
user's data. Multiple scheduler workers must share durable transactions through
one local PostgreSQL rehearsal. Standard Anki interoperability is an explicit
`.apkg` boundary, not an AnkiWeb private API dependency.

## 2. Local topology

```text
Browser -> Node gateway (login/session/UI)
        -> Python scheduler API (transactions/review/import/export)
        -> persistent Node ts-fsrs worker (FSRS-7 calculations)
        -> shared PostgreSQL (decks/notes/cards/revlog/idempotency)
```

The gateway derives `user_id` from its authenticated session. The browser never
chooses the scheduler user header. The scheduler binds to loopback and requires
an internal secret plus trusted user context on business requests. SQLite stays
available for compatibility, migration, and fixed user-shard experiments; a
single SQLite file is not considered horizontal scaling.

## 3. Technical decisions

- Use pinned Node `ts-fsrs` 6.0.1 (FSRS-7) profile,
  `ts-fsrs-6.0.1-fsrs-7-default-v1`; Python owns storage transactions only.
  The read-only Anki source checkout
  `F:\my_doc\code\toki\anki-25.09.2` is a behavior reference; it uses Rust
  FSRS code, so exact interval parity is not claimed until a separate fixture
  comparison is completed.
- Store normalized user-scoped decks, notes, cards, revlog, and scheduler event
  records. Every answer is one transaction: idempotency reservation, row lock,
  optional expected-version check, FSRS transition, card update, revlog append,
  and event response persistence.
- PostgreSQL is the shared-worker rehearsal store. Initialization is serialized
  with an advisory lock; schema and migration checks reject unsupported future
  versions. PostgreSQL is disposable and must never be registered as a system
  service for this project.
- Official Anki support is limited to documented import/export experiments and
  must not use AnkiWeb private CRUD/sync endpoints or a live personal profile.

## 4. Phase gates

### Phase 0 — plan and environment audit (complete)

The dedicated `anki` worktree is separate from `main`; existing uncommitted
changes are preserved. Local-only boundaries, temporary database policy, the
Anki source reference, and the official GUI blocker are recorded here and in
the related ADR/checklist documents.

### Phase 1 — storage and migration (implemented; automated evidence present)

Implemented artifacts include the PostgreSQL schema/adapter, advisory-lock
startup path, SQLite-to-PostgreSQL migration, snapshot validation, backup/
restore validation, and fixed user-shard support. The migration path is tested
on disposable copies and does not publish partial destinations.

### Phase 2 — multi-worker correctness (implemented; integration evidence)

Two independent scheduler workers share one PostgreSQL database. Covered cases
include duplicate event replay, same-card stale-version races, cross-user same
IDs, worker restart, rollback, and simultaneous fresh-schema initialization.
The scheduler-level race result is one durable review for a duplicate key and a
single winning version transition.

### Phase 3 — gateway integration (implemented; automated evidence)

Node remains the only browser-facing service. Native scheduler operations are
explicitly configured and disabled by default; request timeouts, protocol and
scaling markers, authentication, request limits, and scheduler-unavailable
errors are covered by Node tests.

### Phase 4 — real browser acceptance (partial)

Already verified in disposable local runs: two accounts, two gateway origins,
two scheduler workers, PostgreSQL persistence across reload, account isolation,
web FSRS operation with Anki Desktop/AnkiConnect unavailable, and no false
legacy deck-mismatch rejection in native mode.

The same-card UI race was completed in two real browser tabs against separate
local gateway origins backed by one scheduler. Both tabs opened the same card
at version 0 and submitted different ratings; the gateway recorded one HTTP
200 and one HTTP 409. The losing tab displayed the stale-card message and
refreshed its queue. The scheduler snapshot contained one revlog row and card
version 1. Review event IDs now use UUIDs, preventing simultaneous clicks from
being mistaken for a replay of one idempotency key.

The same-origin independent-session check was completed on 2026-10-26 using
the installed Chrome extension browser and the Codex in-app browser. Both used
`http://127.0.0.1:19874/`, but retained separate login contexts. The `test`
session's web-review modal displayed `profile marker test`; the `catten`
session's modal displayed `profile marker catten`. Both independently enabled
web FSRS. This verifies account isolation across the two browser contexts at
one origin; specifically named Chrome profiles were not tested. Full evidence
and process cleanup are recorded in `docs/anki-browser-acceptance-blocker.md`.

The browser account-isolation gate is now passed for the tested contexts. The
desktop Anki GUI `.apkg` gate remains open, and operational handoff is still in
progress. Backend and gateway evidence alone do not close browser gates.
### Phase 5 — official Anki `.apkg` interoperability (library pass; GUI open)

The current branch has structural tests, a documented Basic/no-media subset,
and a disposable round trip through the official Anki 25.09.2 Python library.
The library imported the scheduler package, exported an official package, and
the scheduler re-imported the result with one note, one card, and the Chinese
field preserved.

An isolated Anki 26.8.1 GUI attempt failed with the same .NET startup/import
exception in two materially different launch paths, leaving the disposable
collection empty. Do not touch the real profile or weaken OS security. The
official GUI gate is therefore not claimed as passed.

On 2026-10-31 a further isolated retry used the installed Anki executable with
`--safemode`, a fresh base/profile, and a generated one-note package. PID
`14208` exited before creating a collection, leaving no import evidence; the
isolated directory was removed and the existing Anki profile was not touched.
The Desktop GUI gate remains open pending a functioning supported GUI runtime.

### Phase 6 — local operational handoff (in progress)

Keep repeatable start/stop, schema migration, backup/restore, monitoring,
private-network authentication, migration cutover, rollback, and capacity
assumptions documented. The local runbook is now consolidated in
`docs/anki-local-operations.md`. A future cloud migration is a separate
approval and change set; it is not part of this local phase.

## 5. Current verification record

- Node suite: 259 tests, 256 pass, 3 expected skips, 0 failures.
- Current Python scheduler rerun: 73 tests, 68 pass, 5 expected skips. Four
  PostgreSQL cases require the opt-in disposable test database; the modern
  Anki collection fixture requires the optional `zstandard` package.
- Separate PostgreSQL integration rerun on 2026-10-25: all 73 tests passed
  with 0 skips, using the temporary PostgreSQL runtime recorded below.
- Targeted native web-review regression suite: 18/18 pass.
- `npm run check`: 86/86 source files pass Node syntax checks.
- `git diff --check`: pass.
- Local SQLite user-sharded E2E repeat: gateway and scheduler healthy, four
  FSRS ratings exposed, answer replay idempotent, second user saw zero cards,
  and both temporary listeners were released during cleanup.
- Live disposable PostgreSQL gateway race: 200 + 409, final version 1, one
  revlog row; no listener remains after cleanup.
- Fresh local PostgreSQL integration rerun on 2026-10-25 used a temporary
  `pgserver` binary/data directory and `psycopg` dependency tree. The full
  73-test suite completed with 73 pass and 0 skips; the PostgreSQL worker
  cases covered migration, two-worker idempotency/version races, restart
  recovery, concurrent schema initialization, and index validation. The
  temporary PostgreSQL PID `13132` on port `58417` was stopped with `pg_ctl`
  and the port was verified released.
- A second fresh local rerun on 2026-10-25 used dependencies under
  `D:\\temp\\anki-local-verification-current\\pydeps` and a disposable
  PostgreSQL data directory. The 69 non-PostgreSQL scheduler tests plus all
  4 PostgreSQL worker tests completed with 73 pass and 0 skips. PostgreSQL
  ran as direct temporary PID `10596` on port `58419`; `pg_ctl stop` returned
  success and the port was verified released. No global Python packages or
  system service were changed.
- Local verifier rerun on 2026-10-26 used two SQLite user shards, gateway PID
  `38604` on `19984`, scheduler PID `34020` on `19985`, and temporary root
  `D:\temp\ai-en-native-5bd98fc7c2d34be0937e2de559a50f44`. Health reported
  `sqlite-user-sharded`; the authenticated flow created one due card, exposed
  all four ratings, replayed the answer idempotently, and returned zero cards
  to the second user. Both processes exited, both ports were free, and the
  temporary root was removed.
- An adversarial environment-isolation run on 2026-10-26 supplied sentinel
  PostgreSQL DSNs/libpq variables, API keys, sync settings, and a backup path.
  The verifier still used only temporary SQLite shards, reported both API keys
  disabled, left the sentinel backup path untouched, restored the caller's
  environment, exited gateway/scheduler PIDs `7816`/`38344`, released ports
  `19982`/`19983`, and removed its temporary root.
- A loopback override rerun on 2026-10-31 inherited
  `AI_EN_SCHEDULER_HOST=0.0.0.0` and a PostgreSQL DSN; the verifier forced
  loopback SQLite sharding, completed the same dual-user flow, exited gateway
  PID `25668` and scheduler PID `15012`, released ports `19986`/`19987`, and
  removed its temporary root.
- A disposable handoff rehearsal on 2026-10-31 backed up and verified both
  SQLite shards, restored both with a rollback root, and resharded 2→3 shards.
  Alice's reviewed card retained version 1 and one revlog row after restore and
  reshard; Bob retained one isolated card. The temporary root was removed in a
  `finally` cleanup.
- A fresh UTF-8 PostgreSQL rehearsal on 2026-10-31 ran the complete 73-test
  scheduler suite with 73 pass and 0 skips, including the four PostgreSQL
  worker/migration tests and the modern Anki zstd package fixture. The
  disposable PostgreSQL postmaster PID `35352` used port `58423`; it was
  stopped with `pg_ctl`, the listener was verified released, and the temporary
  database and dependency directories were removed.
- Sharded business-response metadata now matches the router's health metadata;
  the two-process sharding test asserts `sqlite-user-sharded` and
  `horizontal-ready-user-sharding` on create/query responses as well as
  `/health`.
- The base Anaconda environment still does not provide `psycopg`, PostgreSQL,
  or zstandard globally. The fresh evidence above installs those dependencies
  only into a disposable directory and starts PostgreSQL from a disposable
  data directory; no system service or global package was changed.

## 6. Immediate next actions

1. Decide whether FSRS-6 parity with Anki 25.09.2 is a product requirement;
   if yes, define versioned cross-engine fixtures before changing the adapter.
2. Retry official GUI `.apkg` acceptance only with a safe, materially different
   supported Anki environment; otherwise keep the blocker explicit.
3. Finish the local operational handoff: repeatable start/stop, migration,
   backup/restore, monitoring, private-network authentication, cutover,
   rollback, and capacity assumptions.
4. Before every local service run, record exact PID/port/temp directory; after
   it, stop only those PIDs and verify all target ports are released.
5. Do not push, deploy, restart cloud services, modify GitHub, or edit the main
   worktree during this local phase.
## 7. Acceptance rule

Do not mark the project complete until every phase gate above has current,
scope-matched evidence. In particular, local HTTP success does not substitute
for browser-visible evidence, and a project-owned JSON/ZIP package does not
substitute for official Anki GUI interoperability.
