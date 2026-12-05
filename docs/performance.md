# Large saved crawls: v0.6.10

This page records the v0.6.10 changes. For the v0.6.15 memory and resume fix,
including the version 5 storage schema, see
[large-crawl recovery](large-crawl-recovery.md).

The performance changes preserve saved reports, findings, URL identity and the
append-only checkpoint journal. The history database remains version 4; there
is no bulk data migration or history deletion on upgrade.

## Work removed from common actions

| Action | Previous work | Current work |
| --- | --- | --- |
| Receive crawl progress | Replace the entire progress panel for every notification | Coalesce notifications to at most ten display updates per second and update text in existing controls. Stop/save/error transitions remain immediate. |
| Open a saved result | Replay the complete URL checkpoint before displaying findings | Load the bounded evidence window and saved totals. Read the URL ledger when the user opens its inventory, resumes, or exports it. |
| Select another finding | Rebuild and sort all entries in the visible evidence window | Reuse indexes tied to that immutable report/window. The original evidence/export order stays unchanged. |
| Inspect one URL | Build rows and identity sets for the complete URL inventory | Read the selected URL's evidence. An explicit control opens the complete inventory. |
| Page through filtered improvements | Search again from the first saved batch | Keep up to 32 small search positions for the same query/category/language and saved snapshot. Report bodies are not retained in this cache. |
| Refresh old standalone history | Decode every visible report body again | Read live date/ID keys and reuse up to 512 small display metadata records. Newly shown or changed-date entries are read once. |
| Delete standalone history | Decode report bodies to check ID/date | Check the live keys inside the existing atomic deletion transaction. |

Saving a new crawl batch still appends only the new report, batch metadata and
checkpoint delta. Reading a URL inventory and exporting complete results still
require the corresponding saved data. Delaying that work does not omit data
from the explicit operation.

## Additional defects found

- A declared sitemap returning an HTTP failure or invalid XML was removed from
  the pending queue but was not recorded as attempted. A later robots.txt read
  consequently added it again. Completed failed attempts are now retained in
  `reviewedSitemaps`; their failure state and discovery issue remain recorded,
  and they do not count as successfully read sitemaps. Cancelled and unstarted
  work remains pending. A new crawl can try the URL again.
- An older in-memory checkpoint must not override a newer saved batch. The
  detail views compare checkpoint batch numbers with the saved session before
  deciding whether the full ledger is already loaded.
- A late report read must not reopen a crawl deleted by another tab. Opening a
  result checks the small session deletion marker immediately before display.
- Standalone improvement details now open their saved crawl evidence without
  requiring a session ID.
- A URL observed in the latest report outside the current historical window
  retains that report's batch number when its detail is opened.

## Measurements

These measurements use synthetic data in Node with the shipped UI/module
functions. They establish the repeated work that was removed; they are not
measurements of a user's browser, its network, or browser layout time.

| Synthetic workload | Before | After |
| --- | --- | --- |
| Select a finding among 50,000 loaded findings, after initial preparation | 375–400 ms per render | 8–10 ms per render |
| Search ten 50-row pages across 7,494 saved batches | 2,760 report reads | 510 report reads |
| Same filtered search, Node wall time | 3,158 ms | 612 ms |
| Show settings with 543,814 audited and 335,591 pending URLs | 550 ms; about 132 MB of extra heap | 2 ms; no material checkpoint-index allocation |

The first findings view still builds its display index. Later row selections
reuse it. Search positions are invalidated when the query, category, language,
or immutable saved-history snapshot changes.

## Regression coverage

- `test/ui-performance.test.mjs` checks that a burst of 5,000 notifications
  queues one trailing display update, preserves the Stop control, displays the
  latest counts, and aborts immediately when Stop is pressed. It also opens a
  150,000-URL saved crawl without reading checkpoint stores, then verifies the
  complete pending inventory through its explicit action.
- `test/ui-crawl-performance.test.mjs` checks targeted detail/copy, batch
  provenance, standalone improvements, cached selection and unchanged export
  ordering.
- `test/ui-lazy-session.test.mjs` checks newer saved queues and concurrent
  deletion while findings are being read.
- `test/crawl-details.test.mjs` checks that settings and compact evidence do not
  traverse cumulative URL arrays, and that current queue state does not
  rewrite an earlier HTTP observation.
- `test/session-findings.test.mjs` covers continued forward/backward search,
  query changes, missing reports, cancellation and metadata mismatches.
- `test/session-store.test.mjs` and `test/history-deletion.test.mjs` cover live
  history keys, changed timestamps, same-date identities and atomic deletion.
- `test/crawl-session.test.mjs` checks failed sitemap attempts across batch
  boundaries and saved continuation, plus cancellation and unstarted work.
