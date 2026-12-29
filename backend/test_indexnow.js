const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Report = require('./models/Report');
const Match = require('./models/Match');
const Team = require('./models/Team');
const policy = require('./services/coveragePolicy');
const indexNow = require('./services/indexNow');

const id = new mongoose.Types.ObjectId();
const report = {
  _id: id, match_id: 123, team_slug: 'southampton', headline: 'A report',
  match: { match_status: { short_name: 'FT' }, teams: { home: { team_slug: 'southampton' }, away: { team_slug: 'other' } }, reports: { home: id } },
};

function mockPublicData(t, publicReport = report) {
  t.mock.method(policy, 'getCoverage', async () => ({ teams: [{ slug: 'southampton' }], reportCompetitionIds: [9] }));
  t.mock.method(policy, 'publicMatchFilter', async () => ({}));
  t.mock.method(policy, 'publicTeamFilter', async () => ({}));
  t.mock.method(Team, 'find', () => ({ lean: async () => [{ slug: 'southampton', name: 'Southampton' }] }));
  t.mock.method(Report, 'aggregate', async () => publicReport ? [publicReport] : []);
}

test('IndexNow is opt-in and refuses staging or invalid configuration', () => {
  assert.equal(indexNow.enabled({}), false);
  assert.equal(indexNow.queueEnabled({ INDEXNOW_ENABLED: 'true', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'staging' }), false);
  assert.throws(() => indexNow.enabled({ INDEXNOW_ENABLED: 'true', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'staging' }), /production Railway/);
  assert.throws(() => indexNow.enabled({ INDEXNOW_ENABLED: 'true', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production', INDEXNOW_KEY: 'bad' }), /INDEXNOW_KEY/);
  assert.equal(indexNow.enabled({ INDEXNOW_ENABLED: 'true', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production', INDEXNOW_KEY: 'valid-test-key' }), true);
});

test('submits only the canonical public team report URL', async t => {
  mockPublicData(t);
  const oldKey = process.env.INDEXNOW_KEY;
  process.env.INDEXNOW_KEY = 'valid-test-key';
  t.after(() => { if (oldKey === undefined) delete process.env.INDEXNOW_KEY; else process.env.INDEXNOW_KEY = oldKey; });
  let request;
  await indexNow.submitReport(report, async (url, options) => {
    request = { url, ...options };
    return { status: 202 };
  });
  assert.equal(request.url, 'https://api.indexnow.org/indexnow');
  assert.deepEqual(JSON.parse(request.body), {
    host: 'thereplay.app', key: 'valid-test-key', keyLocation: 'https://thereplay.app/indexnow-key.txt',
    urlList: ['https://thereplay.app/southampton/match/123/report'],
  });
});

test('never submits a report excluded by the public sitemap rules', async t => {
  mockPublicData(t, { ...report, match: { ...report.match, reports: {} } });
  const send = t.mock.fn();
  await assert.rejects(indexNow.submitReport(report, send), /not publicly available/);
  assert.equal(send.mock.calls.length, 0);
});

test('never submits a report before the match is finished', async t => {
  mockPublicData(t, { ...report, match: { ...report.match, match_status: { short_name: 'NS' } } });
  const send = t.mock.fn();
  await assert.rejects(indexNow.submitReport(report, send), /not finished/);
  assert.equal(send.mock.calls.length, 0);
});

test('distinguishes rate limits from permanent key errors', async t => {
  mockPublicData(t);
  await assert.rejects(indexNow.submitReport(report, async () => ({ status: 429 })), error => error.permanent === false);
  await assert.rejects(indexNow.submitReport(report, async () => ({ status: 403 })), error => error.permanent === true);
});

test('new and regenerated reports are queued in production, not staging', async t => {
  const keys = ['INDEXNOW_ENABLED', 'NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME', 'X_REPORT_PUBLISH_MODE', 'OPENAI_API_KEY'];
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => keys.forEach(key => { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }));
  Object.assign(process.env, { INDEXNOW_ENABLED: 'true', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production', X_REPORT_PUBLISH_MODE: 'off', OPENAI_API_KEY: 'test-only' });
  const match = { match_id: 123, home_team: 'Southampton', away_team: 'Other',
    teams: { home: { team_id: 65, team_slug: 'southampton' }, away: { team_id: 1, team_slug: 'other' } }, score: {}, events: [] };
  const data = { team_slug: 'southampton', headline: 'Report', summary_paragraphs: ['Text'],
    key_moments: [], commentary: [], sources: [], meta: {} };
  t.mock.method(Match, 'findOne', () => ({ lean: async () => match }));
  t.mock.method(Match, 'updateOne', async () => ({}));
  let existing = null;
  t.mock.method(Report, 'findOne', async () => existing);
  t.mock.method(Report, 'create', async document => new Report(document));
  t.mock.method(Report, 'findById', () => ({ lean: async () => existing.toObject() }));
  const { saveReportToDatabase } = require('./controllers/reportControllerV2');
  const first = await saveReportToDatabase({ report: data, matchId: 123, teamSlug: 'southampton', metadata: {} });
  assert.equal(first.indexnow.state, 'pending');
  existing = new Report(first);
  t.mock.method(existing, 'save', async () => existing);
  const regenerated = await saveReportToDatabase({ report: data, matchId: 123, teamSlug: 'southampton', metadata: {} });
  assert.equal(regenerated.indexnow.state, 'pending');
  existing = null;
  process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
  const staged = await saveReportToDatabase({ report: data, matchId: 123, teamSlug: 'southampton', metadata: {} });
  assert.equal(staged.indexnow.state, undefined);
});

test('worker retries transient submission failures without losing a newer queue entry', async t => {
  const keys = ['INDEXNOW_ENABLED', 'INDEXNOW_KEY', 'NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME'];
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => keys.forEach(key => { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }));
  Object.assign(process.env, { INDEXNOW_ENABLED: 'true', INDEXNOW_KEY: 'valid-test-key', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' });
  mockPublicData(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(Report, 'updateMany', async () => ({}));
  t.mock.method(Report, 'find', () => ({ sort: () => ({ limit: () => ({ select: () => ({ lean: async () => [{ _id: id }] }) }) }) }));
  let claimedAt;
  t.mock.method(Report, 'findOneAndUpdate', (_filter, update) => {
    claimedAt = update.$set['indexnow.started_at'];
    return { lean: async () => ({ ...report, indexnow: { attempts: 1 } }) };
  });
  const updates = t.mock.method(Report, 'updateOne', async () => ({}));
  t.mock.method(globalThis, 'fetch', async () => ({ status: 429 }));
  await indexNow.processPendingReports();
  const [filter, update] = updates.mock.calls[0].arguments;
  assert.equal(filter['indexnow.state'], 'sending');
  assert.equal(filter['indexnow.started_at'], claimedAt);
  assert.equal(update.$set['indexnow.state'], 'pending');
  assert.match(update.$set['indexnow.error'], /429/);
  assert.ok(update.$set['indexnow.retry_at'] > new Date());
});

test('worker records a successful submission for the claimed report', async t => {
  const keys = ['INDEXNOW_ENABLED', 'INDEXNOW_KEY', 'NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME'];
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => keys.forEach(key => { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }));
  Object.assign(process.env, { INDEXNOW_ENABLED: 'true', INDEXNOW_KEY: 'valid-test-key', NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' });
  mockPublicData(t);
  t.mock.method(console, 'log', () => {});
  t.mock.method(Report, 'updateMany', async () => ({}));
  t.mock.method(Report, 'find', () => ({ sort: () => ({ limit: () => ({ select: () => ({ lean: async () => [{ _id: id }] }) }) }) }));
  t.mock.method(Report, 'findOneAndUpdate', () => ({ lean: async () => ({ ...report, indexnow: { attempts: 1 } }) }));
  const updates = t.mock.method(Report, 'updateOne', async () => ({}));
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => ({ status: 200 }));
  await indexNow.processPendingReports();
  assert.equal(fetchMock.mock.calls.length, 1);
  assert.equal(updates.mock.calls[0].arguments[1].$set['indexnow.state'], 'submitted');
});
