import assert from 'node:assert/strict';
import test from 'node:test';
import { app, config, report, checkpoint, url } from './helpers/ui-app.mjs';

test('opening a saved crawl defers its URL ledger and explicit inventories replace an older in-memory checkpoint', async () => {
  for (const action of ['openCoverage', 'openCrawlDetails']) {
    const ui = app(), id = `lazy-${action}`;
    await ui.call('saveCrawlBatch', report(id, 1, 1), config, true);
    await ui.call('saveCrawlBatch', report(id, 2, 0), config, true);
    // A paused earlier result can remain in memory while a later batch was
    // saved elsewhere. Its queue must not masquerade as the latest inventory.
    ui.state.checkpoint = checkpoint(id, 1);
    await ui.call('openSession', id);
    assert.equal(ui.state.coverageCheckpoint, null, 'opening findings does not replay the complete URL ledger');
    assert.equal(ui.call('currentCoverageCheckpoint'), null, 'a stale checkpoint is not considered current');
    await ui.call(action);
    assert.equal(ui.call('currentCoverageCheckpoint').batch, 2);
    const model = ui.call(action === 'openCoverage' ? 'coverageModel' : 'crawlViewModel');
    assert.deepEqual(Array.from(model.rows.filter(row => row.state === 'unvisited'), row => row.url).sort(), [url(2), url(3)]);
  }
});

test('a deletion in another tab after evidence loads prevents a lazy session open from showing deleted results', async () => {
  const ui = app(), id = 'deleted-during-lazy-open';
  await ui.call('saveCrawlBatch', report(id, 1, 1), config, true);
  const otherTab = app(ui.database);
  let ready, release;
  const reached = new Promise(resolve => { ready = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  ui.context.__holdLoadedFindings = async summary => { ready(); await blocked; return summary; };
  ui.run('const readSessionFindings = collectSessionFindings; collectSessionFindings = async (...args) => __holdLoadedFindings(await readSessionFindings(...args));');

  const opening = ui.call('openSession', id);
  await reached;
  await otherTab.call('deleteHistoryEntries', [{ kind: 'session', id }]);
  release();
  await assert.rejects(opening, error => error.code === 'PAGEGATE_SESSION_DELETED');
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, true);
  assert.equal(ui.state.report, null, 'the delayed reader does not publish its deleted in-memory report');
  assert.equal(ui.state.sessionFindings, null);
  assert.equal(ui.state.coverageCheckpoint, null);
});
