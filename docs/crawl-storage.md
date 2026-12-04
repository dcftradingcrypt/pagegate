# Large-crawl state and storage

## Recovering old omissions and exposing incomplete results in v0.6.12

Removing the old cumulative limit did not restore URLs that older versions had discarded. The old UI also replaced the loss reason with a generic discovery message and could announce completion when the known pending queue was empty. The AI findings export omitted the discovery warnings entirely. These were separate correctness defects.

On Resume, the web app now reads the affected saved results one at a time, starting with the latest. It stops at a matching result that explicitly proves the loss warning had not yet occurred. Missing, corrupt, finding-only, and unknown-status records remain explicit evidence gaps. Missing stretches are recorded as batch ranges rather than allocating an entry for each missing batch.

The recovery builder restores recorded in-scope navigation and resource references, preserving their roles and skipping completed identities. It requeues affected sitemap sources once; when old source evidence is incomplete, it requeues the recorded reviewed sitemaps. User settings remain authoritative: disabled sitemap discovery stays disabled, with the recovered maps visibly pending. Completed HTML pages are not fetched again merely because of recovery.

The repaired checkpoint and its `crawlRecovery` receipt are committed with the next actual result in the existing atomic transaction. Recovery alone does not rewrite saved progress. Stop, storage failure, or another tab changing the session leave the prior saved queue and reports intact; retry saves the same completed report. A valid committed receipt prevents repeated history reconstruction or sitemap requeueing on later resumes. Backup restoration rekeys the receipt with its session while retaining evidence.

The receipt records the source and applied batches, restored counts, missing-evidence ranges, and per-batch provenance. It retains `unknownOmittedUrls: true`: recovering recorded candidates does not establish that every historically discarded destination is known. The main report, Improvements view, history, Markdown, and HTML explicitly identify the PageGate loss. A zero known-pending count with unresolved discovery evidence remains incomplete, including in completion notifications.

AI JSONL schema version 2 adds one `inspection-context` per attempted batch. The context includes original coverage, discovery issues and notes, cumulative progress, missing/corrupt availability, finding-only evidence, and the recovery receipt. `exportComplete` describes delivery of the available findings/evidence; `crawlComplete` is true, false, or unknown (`null`) for the latest expected crawl state. `complete` is true only when both are true. Missing latest evidence cannot borrow an older completion flag. Ordinary earlier partial batches do not prevent a later verified completion.

Imported diagnostic snapshots now retain all accepted rows when merged; the former one-million-row slice/fallback no longer silently discards incoming evidence. Whole-file byte validation and atomic storage failures remain explicit. Regression coverage includes a real 1,000,001-row diagnostic merge exported and reimported in both diagnostic formats, affected-suffix reads in a 7,000-batch history, exact missing ranges across a million batch numbers, and the shipped hosted UI/Worker/IndexedDB recovery path with failed-save retry and subsequent reload.

## Cumulative URL limit removed in v0.6.11

The old implementation treated all audited, processed, pending, and checked-resource identities as a single one-million-entry budget. A redirect could turn one pending identity into both a completed destination and a redirect alias, crossing that budget after the network work had finished. The crawler then threw before returning the report. Separately, discovery discarded new identities at the same boundary, and the checkpoint journal rejected cumulative counts or a full identity array above it.

The crawler and journal now retain the entire cumulative ledger without a fixed URL-count cap. Each batch still bounds requests, retained references, sitemap input, and report evidence. Automatic saves append the changed identities and update small counts; they do not rewrite the full ledger. Full checkpoints are validated once on explicit import or resume, and cumulative counts must be non-negative safe integers.

Existing saved reports and pending identities remain available. If an old report already says that additional URLs were not retained, that warning remains an incomplete-discovery record: removing the cap cannot reconstruct destinations that the old version never saved. The update does not falsely mark that crawl complete.

Regression coverage includes a checkpoint with more than one million audited URLs, legacy storage with more than one million checked resources, and the shipped hosted UI/Worker/storage path crossing the old boundary after a redirect. The UI regression saves the new report, reloads the exact journal, invokes Resume, and checks that completed pages are not fetched again and newly discovered links are retained. It fails against v0.6.10 with the reported error.

## Defects addressed in v0.6.5

The previous web runner accepted and returned a full continuation for every batch. It rebuilt cumulative identity sets, allocated tasks for the entire pending frontier, serialized completed and pending URLs again, and replaced the full IndexedDB checkpoint. Session metadata also appended to and rewrote the complete batch index. These operations grew with all earlier work even when a batch inspected only a few pages. Separating historical report rendering from saving did not remove these costs.

A separate semantic defect lost the purpose of deferred requests. Unfinished internal image, script, and stylesheet requests were saved in the same string-only queue as page navigation. Resume treated every queued URL as a page. A resource returning an HTML fallback could therefore start a new chain of relative links after a pause, even when a single uninterrupted crawl would never follow them.

## Running state

`createCrawlSession` validates an imported checkpoint once and returns an opaque handle. Private sets track audited pages, pending URLs, pending resource roles, checked resources, sitemap work, and terminal observations. Changes are recorded when a set or map mutates; a batch does not obtain its delta by comparing two complete snapshots.

`scanSite(..., {session, checkpointMode: 'delta'})` reuses that state. A lazy iterator draws existing pending work as request slots become available. New links and sitemap locations still have the existing per-batch discovery and evidence budgets. HTML pages and resources retain distinct purposes. A resource response alone never authorizes navigation; an actual navigation link or eligible sitemap location can promote the same URL to a page.

The default stateless API remains compatible and returns a complete continuation. Explicit web resume/import validates the full checkpoint once and stores one normalized post-batch snapshot; later automatic batches use the retained runtime and deltas. This preserves normalization of older or hand-edited checkpoint files without basing a delta on different raw identities.

An entry-only interrupted crawl can discover a redirect to a different effective origin on resume. That exceptional transition emits a full snapshot with an explicit transition marker. Storage accepts it only against the matching untouched entry checkpoint, never as a general permission to change a running crawl's scope.

## Durable records

The `pagegate-history` database upgrades additively to version 4 in v0.6.8. Existing reports and checkpoints remain available. Version 4 adds a `checks.createdAt` index for bounded legacy-history browsing and prevents an already-open version 3 writer from reopening after deletion support is enabled.

| Record | Contents | Normal automatic batch behavior |
| --- | --- | --- |
| `crawlBatches` | One original report per batch | Add the current report |
| `crawlBatchMetadata` | Finding counts and other small metadata per batch | Add one record |
| `crawlSessions` | Small current totals and bounded navigation samples | Replace a bounded record |
| `crawlCheckpointHeads` | Current batch, scope, counts, baseline reference | Replace a bounded record |
| `crawlCheckpointDeltas` | Changed identities in one batch | Add one record |
| `crawlCheckpointBases` | Full checkpoint at an explicit snapshot boundary | Unchanged |
| `crawlCheckpoints` | Existing legacy full checkpoints | Unchanged |

The report, batch metadata, delta, head, and session totals commit in the same transaction. A failure cannot commit progress without its report or a report without its progress. Parent batch, scope, changed URL validity, and count transitions are checked before commit. A per-result commit identity makes retries idempotent while rejecting a different tab's same-numbered batch; a batch number alone does not identify the same frontier. A missing or inconsistent journal entry is an error when reading saved progress; it is never silently skipped to produce a shorter queue.

Legacy batch metadata is migrated once when a session is first saved with the new format. Full checkpoint reconstruction and complete batch-index reads occur when requested for resume, export, or result browsing. They are not part of the ordinary automatic save path. Detailed report browsing remains limited to the displayed batch group; this does not delete the other reports.

## Deleting one saved crawl

Direct deletion locks the selected IDs before its first asynchronous read, captures fresh `updatedAt`, `latestBatch`, and saved batch counts, and checks those values inside one write transaction. A bulk selection can contain crawl sessions and standalone reports; every live target is checked before any delete is queued. If another tab has appended a result or storage fails, the entire selection remains saved. Native key-range deletes remove this session’s batch reports, batch metadata, bases, and deltas; scalar deletes remove its legacy checkpoint and journal head. No crawl report bodies or large URL inventories are loaded to perform deletion. Transaction failure rolls back the whole operation.

The session record becomes a tiny `{id, deleted, deletedAt}` marker without a URL or `updatedAt`, so it no longer appears in history. Saves and imports check that marker in their write transactions. Checkpoint readers do not replace a deleted record with a cached runtime or imported fallback. Deliberately reopening a backup that was deleted before import began creates a new session ID while preserving its evidence and checkpoint. A deletion that wins against an in-flight import aborts that import. Legacy `checks` entries are deleted independently by record ID, never by matching site URL.

Direct row buttons and the selected-entry toolbar are blocked for a matching active scan, pending save, or AI export. After commit, all selected targets’ cached reports, resume pointers, and findings views are cleared before any UI render. A post-commit display error cannot report the committed deletion as a storage failure. History can reveal earlier entries ten at a time without loading historical crawl report bodies. Visible-only selection never loads or deletes unseen older IDs, and selection is stable when more rows are revealed.

## Recovery

An unsaved batch is retained independently from the report currently selected in the UI. Browsing history cannot replace its findings. Retry saves the same report without another crawl. Resume, imports, and a new scan first persist that pending result. A recovery download can use the in-memory report and live checkpoint without opening IndexedDB.

The local web server accepts exact session/batch cursors after the initial request. It rejects stale cursors, changed configurations, and concurrent attempts to advance the same runtime. Full JSON checkpoints are produced only for explicit exports of the matching completed job. A later runtime checkpoint is never attached to an older job's export.

## Regression evidence

The tests exercise the shipped implementations, including the hosted browser bundle, Worker transport, UI loop, and fake IndexedDB transactions. Website responses in these tests are synthetic; the tests do not assert production browser timings.

- `test/crawl-session.test.mjs` compares uninterrupted and batched crawling of a resource returning an HTML fallback. Both inspect the same real pages, and the resource does not create a repeated relative-link tree. Genuine navigation and sitemap promotion remain supported.
- The same file imports 272,726 waiting URLs and 1,013 audited URLs. Subsequent live batches validate and serialize their changed entries instead of rewalking the historical frontier.
- `test/ui-incremental-save.test.mjs` starts with 543,814 audited URLs, 32,780 pending URLs, and 2,567 previous batch metadata entries. After migration, the next save performs two small reads and five writes, with no old queue read/write, no previous report-body read, and no history enumeration. The deliberately small test report plus progress records total about 24 KB; this is an operation-size regression, not the expected size of every production report.
- `test/checkpoint-journal.test.mjs` verifies exact replay, resource roles, partial-write rollback, stale or missing batches, full imports, and the narrow entry redirect transition. Its 100,000-URL fixture writes 24,216 delta/head bytes for 250 changed URLs instead of a 4,823,662-byte full checkpoint.
- `test/ui-hosted-journal.test.mjs` runs the built hosted code through the real UI loop and storage, checks resource roles after reload, and tests normalized imports plus save-failure recovery.
- `test/ui-delta-recovery.test.mjs` covers browsing after a failed save, retry, portable recovery export while storage is unavailable, and preserving pending evidence before resume or a new scan.
- `test/ui-integration-review.test.mjs` verifies concurrent-tab conflicts, exact retry identities, same-batch evidence imports, and complete session identity after importing a legacy full report.

The structural performance guarantee applies to automatic batches in the hosted and local web apps. CLI `--all` continues writing full portable checkpoint files. All runners share the corrected resource/page semantics. URL validity and scope checks, per-batch work/evidence limits, import/export byte bounds, and available memory/storage still apply. Cumulative checkpoint arrays and counts have no fixed URL-count cap.
