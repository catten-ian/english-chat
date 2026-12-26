# ADR: Native multi-user scheduler boundary

## Status

Accepted for the local implementation phase. Cloud deployment and AnkiWeb
integration are explicitly out of scope.

## Decision

The web application uses a user-scoped scheduler service as the online source
of truth. The service stores normalized notes, cards, decks, and revlog data.
Scheduling uses the public `ts-fsrs` Node package through a long-lived local
Node worker. The existing Python scheduler remains responsible for trusted
user context, transactions, and persistence. The Node application is the only
browser gateway.

Anki Desktop/AnkiConnect remains an explicit compatibility mode. AnkiWeb is
not an online API dependency; private AnkiWeb endpoints are not reverse
engineered or called.

## Interoperability boundary

`scheduler-json-v1` is the canonical migration snapshot. The
`native-anki-apkg-v1` package remains a project-owned JSON-in-ZIP transport and
is **not** an official Anki `.apkg`.

The local gateway also exposes a separate `anki-apkg-v1` boundary that writes a
standard `collection.anki2` plus `media` package and maps Basic notes, cards,
deck state, and basic revlog rows. This boundary is documented separately in
`docs/anki-official-apkg.md`; it is not a full Anki sync implementation.

## Local-only rollout

The first rollout is the Node gateway on `8091` and scheduler API on `8092`,
with an explicit localhost URL and shared secret. The scheduler owns a
long-lived Node FSRS worker child. No cloud host, production database, or
remote proxy is modified by this work.

## Data and consistency rules

- Every business query is scoped by authenticated `user_id`.
- Answers are transactional and idempotent by `user_id + event_id`.
- Card versions provide optimistic conflict detection.
- Revlog and scheduler event records are written with the card update.
- Database backup/restore is performed with the scheduler stopped and verified
  before replacement.
- The active FSRS profile is advertised as
  `ts-fsrs-6.0.1-fsrs-7-default-v1`; changing it is a versioned scheduling
  migration.

## FSRS-7 and review telemetry extension

- Pin `ts-fsrs` 6.0.1 and require Node.js >=24 for the local scheduler runtime.
- Keep answer commit, event idempotency, optimistic card versioning, and
  revlog insertion in the existing database transaction. The Node worker is a
  deterministic calculator, not a second persistence authority.
- Add FSRS-7's `stability_fast` state and response-time milliseconds through a
  schema migration. Existing due dates and intervals are preserved by the
  migration. For legacy reviewed cards, reconstruct FSRS-7 memory state from
  chronological review ratings where possible; record a migration status for
  cards whose history is insufficient instead of silently fabricating history.
- Persist actual answer time (question display to submitted rating), excluding
  background-tab time where the browser can observe it. Keep missing or
  untrusted timing as null rather than synthesizing a measurement.
- Pace estimates report their inputs, sample count, and uncertainty. Use the
  user's recent observed seconds/card, due review counts, and new-card counts;
  new-card estimates also account for configured learning steps. Estimates are
  not guarantees.
- Cross-scenario mastery is an evidence summary over cards linked by explicit
  concept/mastery tags and scenario tags. It is not a new FSRS schedule and
  must expose evidence count and scenario coverage so one easy card cannot
  masquerade as mastery. Newly generated weak-point questions receive concept
  tags from their weak-point IDs and scenario tags from the generated context
  label; legacy cards without these tags are excluded until explicitly linked.
- Card preview is read-only: return rendered note fields and four rating
  intervals without changing card state or creating revlog entries.

## Acceptance for this extension

1. Node worker tests match pinned FSRS-7 vectors for new, learning, review,
   lapse, and preview cases; worker failure does not partially commit answers.
2. SQLite schema v1 upgrades to v2 without changing card due dates, revlog
   chronology, ownership, or event uniqueness. PostgreSQL startup migration and
   SQLite shard copy/reshard paths carry all added fields.
3. Browser answer timing is submitted idempotently and survives snapshots;
   invalid/negative/oversized durations are rejected or stored as null.
4. Pace estimate tests cover empty history, observed history, learning steps,
   and bounded counts; mastery tests require multiple linked scenarios and
   preserve user isolation.
5. Card preview is read-only and displays content plus Again/Hard/Good/Easy
   timing in the UI. Development tests use disposable databases only.

## Branch/worktree note

Implementation work is isolated in the Anki worktree. The requested local
`anki` branch now exists and the Anki worktree is checked out on it. The main
worktree was not switched or overwritten.

## Phase gates

The local native phase has passed scheduler/API tests, dual-process rehearsal,
recovery rehearsal, and a real browser review flow. Official `.apkg`
interoperability remains a separate compatibility gate until an installed Anki
client imports and exports the resulting package in an isolated test profile.

## Migration contract

The local service is deliberately shaped as a replaceable storage boundary:
the Node gateway depends on the HTTP protocol and version fields, not on
SQLite tables. Before cloud migration, keep the scheduler API and snapshot
format stable while replacing the storage adapter with a shared transactional
database or an explicit user-sharding router. Do not horizontally replicate
the current `sqlite-single-writer` process or share its database file between
hosts.
