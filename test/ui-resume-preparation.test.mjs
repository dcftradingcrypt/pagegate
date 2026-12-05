import test from 'node:test';
import assert from 'node:assert/strict';
import { app, checkpoint, config, report } from './helpers/ui-app.mjs';

test('resume owns the controls before reading the journal, cannot duplicate it, and Stop cancels preparation', async () => {
  const ui = app();
  ui.context.__config = config;
  ui.run(`
    globalThis.__reads = 0;
    availableSession = async () => ({id:'prepare-once',config:__config});
    latestCheckpoint = (id, fallback, options) => {
      globalThis.__reads++;
      globalThis.__signal = options.signal;
      options.onProgress({batch:8,latestBatch:24});
      return new Promise((resolve,reject) => options.signal.addEventListener('abort',
        () => reject(Object.assign(new Error('Stopped'),{name:'AbortError'})),{once:true}));
    };
    beginScan = async () => { throw new Error('Stopped preparation must not start a check'); };
  `);
  const first = ui.call('resumeSession', 'prepare-once');
  assert.equal(ui.state.running, true, 'the operation is claimed before the first await');
  assert.equal(ui.node('#start-button').disabled, true);
  assert.match(ui.node('#progress-panel').innerHTML, /再開する準備/);
  assert.match(ui.node('#progress-panel').innerHTML, /data-cancel/);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.context.__reads, 1);
  await ui.call('resumeSession', 'prepare-once');
  assert.equal(ui.context.__reads, 1, 'another click cannot allocate another copy of the ledger');
  ui.call('renderProgress');
  assert.match(ui.node('#progress-url').textContent, /8 \/ 24/);
  await ui.call('cancelScan');
  await first;
  assert.equal(ui.context.__signal.aborted, true);
  assert.equal(ui.state.running, false);
  assert.equal(ui.state.resumePreparation, null);
  assert.equal(ui.state.job.state, 'cancelled');
  assert.equal(ui.node('#start-button').disabled, false);
  assert.match(ui.state.pauseReason, /保存した結果は残っています/);
});

test('checkpoint cancellation cannot fall back to a full in-memory ledger and continue', async () => {
  const ui = app(), fallback = checkpoint('read-cancelled', 1);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(ui.call('latestCheckpoint', fallback.sessionId, fallback, {signal:controller.signal}), error => error.name === 'AbortError');
});

test('hosted initialization receives progress and cancellation and always releases its controller', async () => {
  const ui = app(), input = checkpoint('initialize-cancelled', 1);
  ui.state.running = true;
  ui.context.__runner = {
    createHostedCrawlSession(current, continuation, options) {
      assert.equal(continuation, input);
      assert.ok(options.signal);
      options.onProgress({phase:'resuming',processed:50,total:100});
      return new Promise((resolve,reject) => options.signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('Stopped'), {name:'AbortError'}));
      }, {once:true}));
    },
    runHostedCheck() { throw new Error('An uninitialized session cannot fetch pages'); },
  };
  ui.run('hostedRunnerPromise = Promise.resolve(__runner);');
  const running = ui.call('executeBatch', {current:config,baseline:null,continuation:input});
  await new Promise(resolve => setTimeout(resolve, 0));
  ui.call('renderProgress');
  assert.equal(ui.state.job.phase, 'resuming');
  assert.match(ui.node('#progress-url').textContent, /50 \/ 100/);
  await ui.call('cancelScan');
  await assert.rejects(running, error => error.name === 'AbortError');
  assert.equal(ui.state.hostedController, null);
});

test('ordinary hosted resumes request deltas and release the copied input after initialization', async () => {
  const ui = app(), input = checkpoint('resume-delta', 1), output = report(input.sessionId, 2);
  const payload = {current:config,baseline:null,continuation:input};
  const session = {};
  ui.context.__runner = {
    async createHostedCrawlSession(current, continuation) { assert.equal(continuation,input);return session; },
    async runHostedCheck(value, options) {
      assert.equal(options.session,session);
      assert.equal(options.checkpointMode,'delta');
      assert.equal(value.continuation,null);
      return output;
    },
    exportHostedCrawlCheckpoint() { return input; },
  };
  ui.run('hostedRunnerPromise = Promise.resolve(__runner);');
  await ui.call('executeBatch',payload);
  assert.equal(payload.continuation,null);
  assert.equal(ui.state.runtimeProgress.audited,undefined,'the runtime pointer keeps small progress totals, not another full snapshot');
  assert.equal(ui.state.hostedController,null);
});

test('local cancellation before the first report stops preparation without polling the terminal job again', async () => {
  const ui = app(), input = checkpoint('local-prepare-cancelled',1);
  ui.state.mode = 'local';
  ui.run(`
    globalThis.__polls = 0;
    apiRequest = async path => {
      if(path==='jobs')return {id:'local-prepare'};
      globalThis.__polls++;
      return {state:'cancelled',phase:'current',progress:{stage:'resuming',processed:10,total:100},report:null,error:'Preparation cancelled.'};
    };
  `);
  await ui.call('beginScan',{current:config,baseline:null,continuation:input},true);
  assert.equal(ui.context.__polls,1);
  assert.equal(ui.state.job.state,'cancelled');
  assert.equal(ui.state.running,false);
  assert.equal(ui.state.persistenceError,false);
  assert.equal(ui.state.runtimeBaseCheckpoint,input,'the unconsumed imported queue remains available');
});

test('local terminal failures before a report do not enter a successful-GET retry loop', async () => {
  const ui = app();
  ui.state.mode = 'local';
  ui.run(`
    globalThis.__polls = 0;
    apiRequest = async path => {
      if(path==='jobs')return {id:'local-failed'};
      globalThis.__polls++;
      if(globalThis.__polls>1)throw new Error('A terminal job was polled again');
      return {state:'error',report:null,error:'Saved progress could not be restored.'};
    };
  `);
  await ui.call('beginScan',{current:config,baseline:null},true);
  assert.equal(ui.context.__polls,1);
  assert.equal(ui.state.job.state,'error');
  assert.equal(ui.state.job.error,'Saved progress could not be restored.');
  assert.equal(ui.state.running,false);
});

test('a successful save releases UI copies of the full ledger but a failed save retains recovery evidence', async () => {
  const ui = app(), scan = report('released-snapshot', 1, 3), input = scan.continuation;
  ui.state.report = scan;
  ui.state.job = {state:'saving',report:scan};
  ui.state.runtimeBaseCheckpoint = input;
  ui.state.importedCheckpoint = {checkpoint:input,current:config};
  ui.state.pendingSave = {report:scan,config,automatic:true,baseCheckpoint:input};
  await ui.call('persistPendingSave');
  assert.equal(ui.state.report.continuation,undefined);
  assert.equal(ui.state.job.report.continuation,undefined);
  assert.equal(ui.state.checkpoint.audited,undefined);
  assert.equal(ui.state.lastSavedCheckpoint.pending,undefined);
  assert.equal(ui.state.importedCheckpoint,null);
  assert.equal(ui.state.runtimeBaseCheckpoint,null);
  assert.equal(ui.state.pendingSave,null);
  assert.equal((await ui.call('latestCheckpoint',input.sessionId)).pending.length,input.pending.length);
  assert.equal(scan.continuation,input,'the caller-owned report is not mutated');

  const failed = report('retained-snapshot',1,3), pending = {report:failed,config,automatic:true,baseCheckpoint:failed.continuation};
  ui.state.pendingSave = pending;
  ui.state.report = failed;
  ui.state.runtimeBaseCheckpoint = failed.continuation;
  ui.run('stageCheckpointWrite = async () => { throw new Error("Data cannot be cloned, out of memory."); };');
  await assert.rejects(ui.call('persistPendingSave'),/out of memory/);
  assert.equal(ui.state.pendingSave,pending);
  assert.equal(ui.state.report,failed);
  assert.equal(ui.state.runtimeBaseCheckpoint,failed.continuation);
  assert.match(ui.call('storageFailureMessage',new Error('Data cannot be cloned, out of memory.')),/今回の結果は、まだ保存できていません/);
});

test('large-save progress stays visible and Stop waits for the atomic saved batch', async () => {
  const ui = app(), scan = report('staged-save-stop',1,3);
  ui.state.pendingSave = {report:scan,config,automatic:true,baseCheckpoint:null};
  ui.state.running = true;
  ui.state.job = {state:'saving',report:scan,progress:{}};
  ui.run(`
    const originalStageForProgress = stageCheckpointWrite;
    stageCheckpointWrite = async (...args) => {
      args[2].onProgress({phase:'checkpoint-staging',chunks:2,field:'pending',completed:50});
      await new Promise(resolve=>{globalThis.__finishStage=resolve;});
      return originalStageForProgress(...args);
    };
  `);
  const saving = ui.call('persistPendingSave');
  while(!ui.context.__finishStage)await new Promise(resolve=>setTimeout(resolve,0));
  ui.call('renderProgress');
  assert.match(ui.node('#progress-url').textContent,/データを2個/);
  assert.doesNotMatch(ui.node('#progress-url').textContent,/50/,'a field offset is not a count of all saved URLs');
  await ui.call('cancelScan');
  assert.equal(ui.state.stopRequested,true);
  assert.ok(ui.state.pendingSave,'Stop cannot discard the result while its save is being prepared');
  ui.context.__finishStage();
  await saving;
  assert.equal(ui.state.pendingSave,null);
  assert.equal((await ui.call('databaseGet','crawlSessions',scan.continuation.sessionId)).latestBatch,1);
  assert.deepEqual((await ui.call('databaseGet','crawlBatches',[scan.continuation.sessionId,1])).report.findings,scan.findings);
});
