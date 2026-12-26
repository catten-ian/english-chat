# Browser Acceptance Status

The local native scheduler browser gate passed on 2026-10-06 using the Codex
in-app browser against a temporary two-process environment.

## Evidence attempted

- The in-app browser reached the local gateway over loopback.
- The local Node gateway and Python scheduler both started successfully.
- `/api/health` and scheduler `/health` returned HTTP 200.
- Browser accessibility state was used for the UI assertions and actions.

## Observed flow

- Logged in as `test`.
- Enabled `本地 FSRS` in the settings UI.
- Created a card in `英语学习::test` through the authenticated page context.
- Opened web review, revealed the answer, and observed all four rating buttons.
- Submitted `良好`; the completion view reported `1/1`.
- Reloaded the page and confirmed `state=learning`, `reps=1`, and `version=1`.
- Confirmed the sidebar and study center display `网页 FSRS`, not `Anki 未连接`.

The temporary Node gateway and Python scheduler were stopped by their exact
process IDs; no test port remained in `LISTENING` state. `TIME_WAIT` sockets
are expected after shutdown.

## Repeat on 2026-10-24

The flow was repeated in the existing in-app browser tab at
`http://127.0.0.1:19791/`, using isolated app and scheduler data under
`D:\temp\ai-en-anki-browser-20261024` and scheduler user-sharding configured
with two local SQLite shards. The Node gateway listened only on
`127.0.0.1:19791` (PID `42780`); the Python scheduler listened on
`127.0.0.1:19792` (PID `41344`). Both health checks returned HTTP 200.

- Logged into the temporary `test` account and enabled `本地 FSRS` in Settings.
- The app reported `网页 FSRS`; native scheduler health and card queries
  returned successfully while AnkiConnect was unavailable.
- The dictionary lookup control returned HTTP 401 because no translation API
  key was configured. A temporary note was therefore created through the
  authenticated local native-note gateway in the disposable test database.
- Opened the real review modal, verified the English prompt `transient`,
  revealed `短暂的；仅持续很短时间`, and observed all four rating buttons.
- Selected `良好`; the browser displayed `复习完成`, `共 1 题 · 正确 1 题`,
  and `正确率 100%`.
- Reloaded the page. The `test` account and `网页 FSRS` mode returned; the
  authenticated scheduler export contained 3 temporary cards and 3 revlog
  rows. The reviewed card had `state=Learning`, `reps=1`, `version=1`, and a
  future due time.
- Stopped both foreground sessions and their exact process IDs. Ports
  `19791` and `19792` had no remaining `LISTENING` sockets. The unrelated
  `TIME_WAIT`/`FIN_WAIT_2` entries were connection cleanup only.

The acceptance database contained two extra diagnostic cards while validating
the vocabulary deck/field contract; all test data was isolated from the user's
existing app database and Anki profile.

## PostgreSQL shared-store repeat on 2026-10-24

The in-app browser used the PostgreSQL-backed local stack at
`http://127.0.0.1:19793/` with isolated app data under
`D:\temp\ai-en-browser-pg-29a17f6d92fa457baba98d02156a9d35\app`. The app
gateway was on port `19793`, the scheduler on `19794`, and PostgreSQL was
loopback-only on `55433`. Scheduler health reported `postgresql-shared`.

- The `test` account saw one PostgreSQL-backed card in the learning center.
- The first review attempt exposed a bug: the native card's test deck name was
  compared with the legacy AnkiConnect account-deck prefix, so the UI showed a
  misleading foreign-deck warning. `webReviewDeckMatches()` now skips that
  legacy name check in native mode; the authenticated scheduler scopes cards by
  user. A focused regression test verifies native names are accepted while
  AnkiConnect mode still rejects other-account and unrelated decks.
- After refreshing the page, the card opened in the review modal. Revealing it
  displayed its answer; selecting `良好` completed `1/1` at `100%`.
- A full page reload then showed zero due/new cards for that one-card deck,
  confirming the grade persisted through the scheduler and PostgreSQL.
- The gateway log recorded the answer and post-review card queries as HTTP 200;
  there were no service-log `ERROR` entries. The browser runtime also reported
  two generic `Object` errors at the app origin during the initial reload, with
  no useful detail attached; these remain unclassified console noise.
- This repeat used one browser account only. Scheduler integration tests cover
  user isolation, but the separate-session browser isolation gate remains open.

The official Anki source at `F:\my_doc\code\toki\anki-25.09.2` was read-only
during this work. Its 25.09.2 package importer prefers `collection.anki21` and
falls back to `collection.anki2`, and reads the package's `media` map. No
official Anki GUI import/export was attempted in this repeat; the known
isolated-profile .NET failure remains the blocker.

Cleanup: the test gateway, scheduler, and PostgreSQL processes were stopped;
ports `19793`, `19794`, and `55433` had no remaining listeners. The one browser
acceptance schema was dropped, and the temporary Python dependency directory
created for these tests was removed. No cloud services, the main worktree, or
the user's Anki profile were touched.

## Repeat on 2026-10-25

The browser repeat used the temporary SQLite-sharded stack at
`http://127.0.0.1:19795/`, with the gateway and scheduler isolated under
`D:\temp\anki-browser-live-9c44fe5044c54d2aaad63c94e35882b7`. The gateway
ran as PID `8424` and the scheduler as PID `31924`; both were stopped after the
run and ports `19795`/`19796` had no remaining listeners.

- Logged into `test` and `catten` during the UI pass and enabled `本地 FSRS`.
- The page reported `网页 FSRS`; the second account displayed its own
  `待复习 1` card in the study center.
- The scheduler health page reported `sqlite-user-sharded` with
  `horizontal-ready-user-sharding`.

This repeat did not close the browser account-isolation gate. Chrome extension
tabs shared one profile and therefore shared `localStorage`; opening another
tab replaced the prior login context. No claim is made that two independent
browser sessions observed separate accounts, or that a browser-visible 200/409
same-card conflict was completed. The remaining browser gate requires two
independent Chrome profiles/incognito contexts, each with its own login, and a
same-card review race observed in the UI.

The official Anki source used for read-only cross-checking is
`F:\my_doc\code\toki\anki-25.09.2`. It was not modified. The isolated
Anki GUI `.apkg` check remains blocked by the known .NET startup failure, so the
legacy `collection.anki2`/`collection.anki21` compatibility documented in
`docs/anki-official-apkg.md` must not be presented as full official GUI
interop.

The temporary browser tabs were agent-created verification tabs. Their browser
automation cleanup was attempted; the extension backend timed out while closing
them, so they may remain visible in the Chrome extension session. No unrelated
GitHub tab or user profile was closed.

## Further repeat on 2026-10-25

A fresh local stack was started with a temporary `fsrs` dependency directory
because the active Anaconda interpreter did not have the scheduler dependency
installed. The scheduler initially exposed correct sharded health metadata, but
business responses still inherited `sqlite-single-writer` metadata from the
per-shard child service. That mismatch was fixed in the router and covered by
the two-process sharded test; a live post-restart `/api/native-anki/cards/due`
response then reported `sqlite-user-sharded` and
`horizontal-ready-user-sharding`.

The attempt to establish the second independent Chrome context was stopped by
the Windows browser-control safety check because it could not determine the
active browser URL with sufficient confidence. Therefore this run still does
not provide browser-visible separate-account or same-card 200/409 evidence.
The temporary Node/Python PIDs `18256` and `32840` were stopped, ports
`19795`/`19796` had no listeners afterward, and the temporary dependency/data
directories were removed. `TIME_WAIT` entries were ordinary socket cleanup.

## Same-card browser race repeat on 2026-10-25

After replacing timestamp-only review event IDs with UUIDs, a fresh local
SQLite user-sharded stack was used with gateway origins
`http://127.0.0.1:19865/` and `http://127.0.0.1:19866/`, sharing scheduler
port `19862`. The temporary root was
`D:\temp\anki-browser-2ae5fd57e75e485a979a34381c90e11a`. Two Chrome tabs
logged into the disposable `catten` account, enabled web FSRS, opened the same
card at version 0, revealed it, then submitted Good and Hard concurrently.

- Browser-visible result: one review completed; the losing tab displayed
  `这张卡已在其他窗口更新，正在刷新待复习队列。`
- Gateway logs recorded HTTP 200 and HTTP 409 for the same card.
- The scheduler export contained one revlog row, one repetition, and card
  version 1. The persisted event ID contained a UUID.
- A prior run before the event-ID change returned two HTTP 200 responses when
  both tabs generated the same millisecond timestamp. That observation drove
  the UUID fix and the regression test in `test/mode-switch.test.js`.
- Full Node tests passed: 259 tests, 256 pass, 3 expected skips. Python
  scheduler tests passed: 73 tests, 5 expected skips without a configured
  PostgreSQL integration database.

This verifies the concurrent review UI flow. The separate-account exercise
used `test` and `catten` on distinct localhost ports, which are different
browser origins in the same Chrome profile. Same-origin account isolation in
independent browser profiles remains open.

Cleanup stopped the exact service PIDs and removed the temporary data root.
No listener remained on ports `19862`, `19865`, or `19866`; only ordinary
`TIME_WAIT` sockets remained. The Anki source at
`F:\my_doc\code\toki\anki-25.09.2` was read-only.

## Same-origin independent browser-session repeat on 2026-10-26

A new isolated SQLite user-sharded stack used one origin,
`http://127.0.0.1:19874/`, with gateway PID `6880`, scheduler PID `37872`,
and two shards under
`D:\temp\anki-profile-isolation-a7cc0e36a89a4e4699f131b5bafea0ce`.
Before opening the browser sessions, the authenticated local gateway created
one uniquely marked card for `test` and one for `catten`. Both sessions used the
same URL but separate browser storage contexts: the installed Chrome extension
browser and the Codex in-app browser.

- The Chrome session remained logged in as `test` and showed
  `profile marker test` in its web-review modal.
- The in-app browser independently logged in as `catten` and showed
  `profile marker catten` in its web-review modal.
- Both sessions independently enabled web FSRS and showed the native scheduler
  review UI. Their local session state did not overwrite each other's login.
- Both URLs had the same origin, `http://127.0.0.1:19874`.
- This demonstrates isolation between these two browser contexts at the same
  origin. It does not specifically test two named Chrome profiles.

Cleanup stopped only gateway PID `6880` and scheduler PID `37872`; ports
`19874` and `19875` were verified free, and the temporary root was removed.
No cloud service, production database, or Anki profile was used.

## Future repeat

Repeat the same flow after material frontend or scheduler changes. Do not use a
cloud browser or deploy the services remotely just to satisfy this local gate.
