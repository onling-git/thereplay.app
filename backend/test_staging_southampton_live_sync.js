const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const { assertStaging, syncMatches } = require('./services/stagingSouthamptonLiveSync');

const now = new Date('2026-12-05T15:00:00Z');
const fixture = {
  _id: 'source-id', match_id: 123, match_info: { starting_at: now },
  teams: { home: { team_id: 65 }, away: { team_id: 2 } },
  score: { home: 2, away: 1 }, comments: [{ comment: 'Goal' }],
  reports: { home: 'production-report' }, creator_comments: ['private'], unrelated: 'ignored',
  structured_data: { report: 'production' }, potm: { home: { player: 'production' } }
};

function dbs(matches, existing = []) {
  const operations = [];
  let filter;
  const source = { databaseName: 'fulltime', collection: () => ({
    find(query) { filter = query; return { limit(n) { assert.equal(n, 9); return { toArray: async () => matches }; } }; }
  }) };
  const target = { databaseName: 'fulltime-staging', collection: () => ({
    find: () => ({ limit: () => ({ toArray: async () => existing }) }),
    updateOne: async (query, update) => { operations.push({ op: 'update', query, update }); },
    insertOne: async document => { operations.push({ op: 'insert', document }); }
  }) };
  return { source, target, operations, get filter() { return filter; } };
}

test('requires staging environment and staging destination, even with production NODE_ENV on Railway', () => {
  assert.doesNotThrow(() => assertStaging({ NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'staging' }, { databaseName: 'fulltime-staging' }));
  assert.throws(() => assertStaging({ NODE_ENV: 'staging', RAILWAY_ENVIRONMENT_NAME: 'production' }, { databaseName: 'fulltime-staging' }), /restricted to staging/);
  assert.throws(() => assertStaging({ NODE_ENV: 'production' }, { databaseName: 'fulltime-staging' }), /restricted to staging/);
  assert.throws(() => assertStaging({ NODE_ENV: 'staging' }, { databaseName: 'fulltime' }), /destination/);
});

test('copies only Southampton match fields into existing staging fixture, never report or creator data', async () => {
  const pair = dbs([fixture], [{ _id: 'staging-id', teams: fixture.teams, reports: { home: 'staging-report' } }]);
  assert.deepEqual(await syncMatches(pair.source, pair.target, now), { matches: 1 });
  assert.equal(pair.filter['match_info.starting_at'].$gte.toISOString(), '2026-12-05T09:00:00.000Z');
  assert.equal(pair.filter['match_info.starting_at'].$lte.toISOString(), '2026-12-05T16:00:00.000Z');
  assert.deepEqual(pair.filter.$or[0]['teams.home.team_id'].$in, [65, '65']);
  const update = pair.operations[0];
  assert.deepEqual(update.query, { _id: 'staging-id', match_id: 123 });
  assert.deepEqual(update.update.$set.score, { home: 2, away: 1 });
  assert.deepEqual(update.update.$set.comments, [{ comment: 'Goal' }]);
  assert.equal(update.update.$set.reports, undefined);
  assert.equal(update.update.$set.creator_comments, undefined);
  assert.equal(update.update.$set.unrelated, undefined);
  assert.equal(update.update.$set.structured_data, undefined);
  assert.equal(update.update.$set.potm, undefined);
  assert.ok(update.update.$set.updatedAt instanceof Date);
});

test('does not write or trigger updates when match data is unchanged', async () => {
  const pair = dbs([fixture], [{ ...fixture, _id: 'staging-id' }]);
  await syncMatches(pair.source, pair.target, now);
  assert.equal(pair.operations.length, 0);
});

test('removes stale provider fields without touching staging-owned data', async () => {
  const pair = dbs([fixture], [{ ...fixture, _id: 'staging-id', events: [{ minute: 5 }] }]);
  await syncMatches(pair.source, pair.target, now);
  assert.deepEqual(pair.operations[0].update.$unset, { events: '' });
  assert.equal(pair.operations[0].update.$unset.reports, undefined);
  assert.equal(pair.operations[0].update.$unset.structured_data, undefined);
});

test('adds missing fixtures without production report references', async () => {
  const pair = dbs([fixture]);
  await syncMatches(pair.source, pair.target, now);
  assert.equal(pair.operations[0].op, 'insert');
  assert.notEqual(String(pair.operations[0].document._id), 'source-id');
  assert.equal(pair.operations[0].document.reports, undefined);
  const second = dbs([fixture]);
  await syncMatches(second.source, second.target, now);
  assert.equal(String(pair.operations[0].document._id), String(second.operations[0].document._id));
});

test('rejects invalid database targets, duplicate fixtures, team mismatches and oversized batches', async () => {
  const pair = dbs([fixture]);
  await assert.rejects(syncMatches({ ...pair.source, databaseName: 'fulltime-staging' }, pair.target, now), /fulltime source/);
  await assert.rejects(syncMatches(pair.source, { ...pair.target, databaseName: 'fulltime' }, now), /destination/);
  const duplicate = dbs([fixture], [{}, {}]);
  await assert.rejects(syncMatches(duplicate.source, duplicate.target, now), /Duplicate staging match/);
  const mismatch = dbs([fixture], [{ _id: 'x', teams: { home: { team_id: 65 }, away: { team_id: 3 } } }]);
  await assert.rejects(syncMatches(mismatch.source, mismatch.target, now), /Team mismatch/);
  const tooMany = dbs(Array(9).fill(fixture));
  await assert.rejects(syncMatches(tooMany.source, tooMany.target, now), /Unexpected number/);
  const wrongTeam = dbs([{ ...fixture, teams: { home: { team_id: 1 }, away: { team_id: 2 } } }]);
  await assert.rejects(syncMatches(wrongTeam.source, wrongTeam.target, now), /Team mismatch/);
  assert.equal(duplicate.operations.length + mismatch.operations.length + tooMany.operations.length + wrongTeam.operations.length, 0);
});

test('job is not scheduled when the opt-in flag is disabled', async () => {
  const savedFlag = process.env.STAGING_SOUTHAMPTON_LIVE_SYNC;
  const savedCron = process.env.ENABLE_CRON;
  process.env.STAGING_SOUTHAMPTON_LIVE_SYNC = 'false';
  process.env.ENABLE_CRON = 'false';
  const cron = require('node-cron');
  const service = require('./services/stagingSouthamptonLiveSync');
  const jobs = require('./cron/index');
  const scheduled = [];
  mock.method(cron, 'schedule', expression => { scheduled.push(expression); return { stop() {} }; });
  mock.method(require('./services/tweetRetention'), 'purgeExpiredTweets', async () => ({}));
  const run = mock.method(service, 'runLiveSync', async () => ({}));
  try {
    jobs.startCrons();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(scheduled, ['* * * * *']);
    assert.equal(run.mock.callCount(), 0);
  } finally {
    await jobs.stopCrons();
    mock.restoreAll();
    for (const [key, value] of Object.entries({ STAGING_SOUTHAMPTON_LIVE_SYNC: savedFlag, ENABLE_CRON: savedCron })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('job runs when separately enabled and normal cron jobs are disabled', async () => {
  const savedFlag = process.env.STAGING_SOUTHAMPTON_LIVE_SYNC;
  const savedCron = process.env.ENABLE_CRON;
  process.env.STAGING_SOUTHAMPTON_LIVE_SYNC = 'true';
  process.env.ENABLE_CRON = 'false';
  const cron = require('node-cron');
  const service = require('./services/stagingSouthamptonLiveSync');
  const jobs = require('./cron/index');
  const scheduled = [];
  mock.method(cron, 'schedule', (expression, callback) => {
    scheduled.push({ expression, callback });
    return { stop() {} };
  });

  mock.method(require('./services/tweetRetention'), 'purgeExpiredTweets', async () => ({}));
  let release;
  const run = mock.method(service, 'runLiveSync', () => new Promise(resolve => { release = resolve; }));
  try {
    jobs.startCrons();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(scheduled.map(item => item.expression), ['* * * * *', '*/2 * * * *']);
    assert.equal(run.mock.callCount(), 1);
    await scheduled[1].callback();
    assert.equal(run.mock.callCount(), 1);
    release({ matches: 1 });
    await new Promise(resolve => setImmediate(resolve));
    const next = scheduled[1].callback();
    assert.equal(run.mock.callCount(), 2);
    release({ matches: 1 });
    await next;
  } finally {
    await jobs.stopCrons();
    mock.restoreAll();
    for (const [key, value] of Object.entries({ STAGING_SOUTHAMPTON_LIVE_SYNC: savedFlag, ENABLE_CRON: savedCron })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('logs a failed sync and retries on the next tick', async () => {
  const savedFlag = process.env.STAGING_SOUTHAMPTON_LIVE_SYNC;
  const savedCron = process.env.ENABLE_CRON;
  process.env.STAGING_SOUTHAMPTON_LIVE_SYNC = 'true';
  process.env.ENABLE_CRON = 'false';
  const cron = require('node-cron');
  const service = require('./services/stagingSouthamptonLiveSync');
  const jobs = require('./cron/index');
  const scheduled = [];
  mock.method(cron, 'schedule', (expression, callback) => {
    scheduled.push({ expression, callback });
    return { stop() {} };
  });
  mock.method(require('./services/tweetRetention'), 'purgeExpiredTweets', async () => ({}));
  const log = mock.method(console, 'error', () => {});
  let attempts = 0;
  const run = mock.method(service, 'runLiveSync', async () => {
    attempts++;
    if (attempts === 1) throw new Error('STAGING_PRODUCTION_READ_URI is required for Southampton live sync');
    return { matches: 0 };
  });
  try {
    jobs.startCrons();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(log.mock.calls[0].arguments[1], /STAGING_PRODUCTION_READ_URI/);
    await scheduled[1].callback();
    assert.equal(run.mock.callCount(), 2);
  } finally {
    await jobs.stopCrons();
    mock.restoreAll();
    for (const [key, value] of Object.entries({ STAGING_SOUTHAMPTON_LIVE_SYNC: savedFlag, ENABLE_CRON: savedCron })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
