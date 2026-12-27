const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
const axios = require('axios');
const Report = require('./models/Report');
const Match = require('./models/Match');
const Team = require('./models/Team');
const TestPost = require('./models/XStagingTestPost');
const coverage = require('./services/coveragePolicy');
const oauth = require('./services/xOAuth');
const stagingTest = require('./services/xStagingTestPost');

const keys = ['NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME', 'X_STAGING_TEST_POST_ENABLED',
  'X_STAGING_TEST_SITE_URL', 'X_REPORT_PUBLISH_MODE', 'X_REPORT_ALLOWED_TEAM_IDS'];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
function setup() {
  Object.assign(process.env, {
    NODE_ENV: 'staging', RAILWAY_ENVIRONMENT_NAME: 'staging',
    X_STAGING_TEST_POST_ENABLED: 'true', X_REPORT_PUBLISH_MODE: 'dry-run',
    X_STAGING_TEST_SITE_URL: 'https://test.thereplay-app.pages.dev',
    X_REPORT_ALLOWED_TEAM_IDS: '65'
  });
  mock.method(Report, 'findOne', () => ({ lean: async () => ({
    _id: 'report-id', match_id: 123, team_slug: 'southampton', team_id: 65, headline: 'A report'
  }) }));
  mock.method(Match, 'findOne', () => ({ lean: async () => ({ reports: { home: 'report-id' } }) }));
  mock.method(Team, 'findOne', () => ({ lean: async () => ({ twitter: { hashtag: '#saintsfc' } }) }));
  mock.method(coverage, 'publicMatchFilter', async () => ({}));
  mock.method(TestPost, 'findById', () => ({ lean: async () => null }));
}
afterEach(() => {
  mock.restoreAll();
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

test('requires staging, explicit opt-in, dry-run or off mode, and a preview URL', async () => {
  setup();
  for (const [key, value] of [
    ['NODE_ENV', 'production'],
    ['RAILWAY_ENVIRONMENT_NAME', 'production'],
    ['X_STAGING_TEST_POST_ENABLED', 'false'],
    ['X_REPORT_PUBLISH_MODE', 'live'],
    ['X_STAGING_TEST_SITE_URL', 'https://thereplay.app']
  ]) {
    const before = process.env[key];
    process.env[key] = value;
    await assert.rejects(stagingTest.preview(123));
    process.env[key] = before;
  }
});

test('preview is explicitly labelled and includes the team hashtag and staging link', async () => {
  setup();
  const result = await stagingTest.preview(123);
  assert.equal(result.text, 'TEST POST - A report\n\n#saintsfc\nhttps://test.thereplay-app.pages.dev/southampton/match/123/report');
  assert.equal(result.prior, null);
});

test('explicit confirmation posts once and stores its X ID', async () => {
  setup();
  const create = mock.method(TestPost, 'create', async () => ({}));
  const update = mock.method(TestPost, 'updateOne', async () => ({ matchedCount: 1 }));
  mock.method(oauth, 'getAccessToken', async () => 'user-token');
  const call = mock.method(axios, 'post', async (_url, body, options) => {
    assert.match(body.text, /^TEST POST - /);
    assert.equal(options.headers.Authorization, 'Bearer user-token');
    return { data: { data: { id: '123456' } } };
  });
  await assert.rejects(stagingTest.post(123, ''), /confirmation/);
  assert.equal(create.mock.callCount(), 0);
  const result = await stagingTest.post(123, 'POST TEST');
  assert.equal(result.state, 'published');
  assert.equal(update.mock.calls[0].arguments[1].$set.post_id, '123456');
  assert.equal(call.mock.callCount(), 1);
});

test('duplicate claims never contact X and timeouts are marked uncertain', async () => {
  setup();
  const create = mock.method(TestPost, 'create', async () => { throw Object.assign(new Error('duplicate'), { code: 11000 }); });
  const call = mock.method(axios, 'post', async () => { throw new Error('timeout'); });
  await assert.rejects(stagingTest.post(123, 'POST TEST'), /already attempted/);
  assert.equal(call.mock.callCount(), 0);
  create.mock.mockImplementation(async () => ({}));
  mock.method(oauth, 'getAccessToken', async () => 'user-token');
  const update = mock.method(TestPost, 'updateOne', async () => ({ matchedCount: 1 }));
  await assert.rejects(stagingTest.post(123, 'POST TEST'), /uncertain/);
  assert.equal(update.mock.calls[0].arguments[1].$set.state, 'uncertain');
});
