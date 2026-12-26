# Anki Native Local Migration Checklist

This checklist is for the local two-process implementation only. It does not
authorize cloud deployment or claim official Anki interoperability.

## 1. Runtime

- [ ] Python 3.9+ is installed and `scheduler/requirements.txt` is installed.
- [ ] Node.js meets `package.json` (`>=24.0.0`) and `npm ci` installed the pinned FSRS worker dependency.
- [ ] `AI_EN_SCHEDULER_SECRET` is a non-default, locally stored secret.
- [ ] `AI_EN_SCHEDULER_DB` points to a dedicated scheduler database directory.
- [ ] `AI_EN_DATA_DIR` and `AI_EN_DB_PATH` point to the intended local app data.
- [ ] For legacy single-database mode, health reports `storage_mode=sqlite-single-writer`.
- [ ] Do not start multiple scheduler instances against one SQLite file.

For the local sharded rehearsal, configure `AI_EN_SCHEDULER_SHARD_ROOT` and
`AI_EN_SCHEDULER_SHARD_COUNT` instead of `AI_EN_SCHEDULER_DB`; health must report
`sqlite-user-sharded` and `horizontal-ready-user-sharding`. Multiple instances
may share the shard directory on one host, but the directory is not a
cross-host replication mechanism.

## 2. Start and smoke test

Run from the repository root:

```powershell
.\scripts\run-local-native-anki.ps1 `
  -SchedulerSecret $env:AI_EN_SCHEDULER_SECRET
```

Check both endpoints before opening the app:

```powershell
Invoke-WebRequest http://127.0.0.1:8092/health
Invoke-WebRequest http://127.0.0.1:8091/api/health
```

For a repeatable process-level rehearsal using temporary ports and data, run:

```powershell
.\scripts\verify-local-native-anki.ps1
```

The script prints JSON for both health responses and a `dual_e2e` result that
executes the authenticated gateway flow (create card, due query, four-rating
preview, answer, idempotent replay, and a second-user isolation check). It then
prints a second JSON object confirming whether both listeners disappeared after
shutdown. The verifier clears inherited PostgreSQL/libpq, API-key, proxy, sync,
and backup-path variables and restores the caller's process environment before
returning. This is HTTP/process evidence only; it does not satisfy the real
browser review gate below.

The scripts force the scheduler host to `127.0.0.1` for the local run, even if
the invoking shell inherited a different host setting.

The scheduler must remain reachable only through the local Node gateway. Do
not expose port `8092` to a LAN or browser.

## 3. Data and recovery

- [x] Stop the scheduler before replacing its live database.
- [x] Stop writes, then create a verified backup with `python -m scheduler.backup_cli backup <db> <backup>`.
- [x] Run `python -m scheduler.backup_cli verify` on the backup.
- [x] Rehearse restore with a rollback path before importing real data.
- [x] In sharded mode, back up and verify every shard, then rehearse a
      per-shard restore with a rollback root.
- [x] If changing shard count, stop all writers and run offline `reshard` into a
      new destination; verify users, cards, revlog and event-id replay before
      switching configuration.
- [ ] Validate snapshots before commit; never skip preview/validation.
- [ ] Keep `scheduler-json-v1` snapshots and native JSON-in-ZIP packages labeled
      as project-owned formats.

## 4. Review acceptance

- [x] Create a card through the authenticated app.
- [x] Query due cards and preview all four ratings.
- [x] Submit an answer and verify the returned card state before advancing.
- [x] Repeat the same event and verify an identical response and one revlog row.
- [x] Use two authenticated users and confirm card/deck isolation.
- [x] Restart the scheduler and confirm card/revlog state remains available.
- [x] Perform the same flow in a real browser. Evidence is recorded in
      `docs/anki-browser-acceptance-blocker.md`; HTTP tests alone are not
      browser acceptance evidence.

The 2026-10-31 disposable handoff rehearsal backed up and verified both SQLite
shards, restored both shards with a rollback root, and resharded 2→3 shards.
It preserved Alice's one card plus one revlog row after restore and reshard,
kept Bob's card in his own namespace, and removed its temporary root afterward.

## 5. Future cloud migration gate

Do not migrate until the target design supplies a shared transactional store or
an explicit user-sharding router. The same-host sharded mode is implemented,
but SQLite files must not be shared across hosts without an independently
validated locking/storage layer. Review internal authentication, backups,
monitoring, capacity and rollback, and run an isolated migration rehearsal
first. Official client import/export and sync-server compatibility remain
separate project gates; the local `anki-apkg-v1` boundary is documented in
`docs/anki-official-apkg.md`.

## 6. Handoff record

The current local handoff is intentionally a source-and-test package, not a
deployment artifact. Before cloud migration, attach all of the following to
the migration change review:

The detailed local runbook is `docs/anki-local-operations.md`.

- the scheduler schema/data version and active FSRS profile;
- a verified snapshot plus backup/restore and rollback output;
- the exact Node gateway and scheduler configuration, with secrets omitted;
- a replacement storage design that removes `sqlite-single-writer` or routes
  users explicitly to independent scheduler shards;
- browser acceptance evidence from the target local build;
- a separate official-Anki interoperability report if `.apkg` is required.
