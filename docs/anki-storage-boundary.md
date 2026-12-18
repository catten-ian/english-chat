# Native Scheduler Storage Boundary

## Current local implementation

The local scheduler defaults to a SQLite database and reports
`storage_mode=sqlite-single-writer`. The database file is local process state
and must not be shared by multiple scheduler hosts.

The local user-sharded mode is implemented and reports
`storage_mode=sqlite-user-sharded` with
`scaling_status=horizontal-ready-user-sharding`. It routes each authenticated
user to one deterministic shard file and allows independent scheduler processes
on the same host to coordinate through SQLite transactions. The shard root must
remain on storage with SQLite locking semantics; this is not a cross-host file
replication protocol.

The Node gateway depends only on the scheduler HTTP contract and version fields.
It must not read scheduler tables directly.

## Horizontal-scaling contract

Before cloud migration, choose one of these explicit deployment modes:

1. A shared transactional database (for example PostgreSQL) with row-level
   locking on `(user_id, card_id)` and a unique `(user_id, event_id)` key; or
2. The implemented user-sharding router that guarantees all writes for one user
   reach one transactional shard and that backup/restore is performed per shard.

The replacement must preserve:

- `scheduler-json-v1` snapshot semantics;
- `user_id` scoping and trusted gateway identity;
- answer idempotency and optimistic card versions;
- atomic card, revlog, and scheduler-event writes;
- the advertised FSRS parameter profile.

Changing storage mode is a migration gate, not a runtime toggle. A service must
reject an unknown storage mode rather than silently treating a local SQLite file
as horizontally shared state.

## Migration evidence required

Do not deploy the cloud variant until the migration review includes a shared
transaction test, two scheduler instances writing concurrently, per-user
isolation, backup/restore, and a rollback rehearsal. The local suite now
includes the first four for same-host user sharding. This is not evidence for a
cloud deployment: cross-host storage, routing, monitoring, capacity limits, and
rollback still require separate review.
