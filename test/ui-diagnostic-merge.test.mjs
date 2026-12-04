import assert from 'node:assert/strict';
import test from 'node:test';
import { validCrawlDiagnostics } from '../web/crawl-details.js';
import { app, report } from './helpers/ui-app.mjs';

test('accepted diagnostic unions retain every row past the former million-record limit and round-trip through the UI JSON path', async t => {
  const ui = app(), formerLimit = 1_000_000;
  // One actual boundary fixture exercises both shipped merge paths. Keep the
  // records small enough that each portable report fits the existing byte
  // allowance; the regression concerns silent count-based data loss.
  const rows = Array.from({ length: formerLimit }, (_, index) => ({ url: `https://e.test/p${index}`, state: 'unavailable', reason: '', kind: 'page' }));
  const tail = { url: 'https://e.test/new-tail', state: 'unavailable', reason: 'recorded failure', kind: 'page' };
  const enriched = { ...rows[0], status: 404, reason: 'recorded source detail' };
  const preservesEveryRow = merged => {
    assert.equal(merged.length, formerLimit + 1);
    assert.ok(rows.every((row, index) => merged[index].url === row.url), 'every earlier URL remains in its recorded position');
    assert.equal(merged.at(-1).url, tail.url, 'the new end record cannot be silently dropped');
    assert.equal(merged[0].status, 404, 'new evidence enriches a matching old record');
    assert.equal(rows[0].status, undefined, 'the earlier source record stays unchanged');
    assert.equal(rows.length, formerLimit);
  };
  const roundTrip = async (field, snapshot, selectRows) => {
    const exported = report('diagnostic-merge', 1, 0, { done: true });
    delete exported.continuation;
    exported[field] = snapshot;
    assert.equal(ui.call('validateReport', exported), true);
    const blob = await ui.call('portableJsonBlob', { report: exported });
    assert.ok(blob.size < 100 * 1024 * 1024, 'this accepted portable report fits the existing byte limit');
    const parsed = ui.call('parseReport', await blob.text());
    preservesEveryRow(selectRows(parsed[field]));
    assert.equal(ui.call('validateReport', parsed), true, 'the UI accepts its complete exported diagnostics again');
    // The harness holds the most recent call arguments; release that reference
    // before reusing the million-row fixture for the other merge path.
    ui.context.__args = [];
    t.diagnostic(`${field}: ${formerLimit + 1} retained rows; ${blob.size} portable JSON bytes.`);
  };

  {
    const previous = { version: 1, rows, auxiliary: [], exclusionsOmitted: 2 };
    const incoming = { version: 1, rows: [tail, enriched], auxiliary: [], exclusionsOmitted: 5 };
    assert.equal(ui.call('diagnosticSnapshotValid', previous), true);
    assert.equal(ui.call('diagnosticSnapshotValid', incoming), true);
    const merged = ui.call('mergeCoverageDiagnostics', previous, incoming);
    preservesEveryRow(merged.rows);
    assert.notEqual(merged, previous, 'a larger union cannot return the old snapshot while discarding the import');
    assert.equal(merged.exclusionsOmitted, 5, 'known omissions remain explicit');
    assert.equal(ui.call('diagnosticSnapshotValid', merged), true);
    await roundTrip('coverageDiagnostics', merged, value => value.rows);
  }

  {
    const snapshot = pages => ({ version: 1, pages: [], checks: [], discovery: { pages, sitemaps: [], excluded: [] } });
    const previous = snapshot(rows), incoming = snapshot([tail, enriched]);
    assert.equal(validCrawlDiagnostics(previous), true);
    assert.equal(validCrawlDiagnostics(incoming), true);
    const merged = ui.call('mergeCrawlDiagnostics', previous, incoming);
    preservesEveryRow(merged.discovery.pages);
    assert.equal(validCrawlDiagnostics(merged), true, 'the untruncated union remains a valid saved diagnostic snapshot');
    await roundTrip('crawlDiagnostics', merged, value => value.discovery.pages);
  }
});
