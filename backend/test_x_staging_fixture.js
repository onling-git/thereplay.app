const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
const axios = require('axios');

process.env.OPENAI_API_KEY = 'test-only';
const Match = require('./models/Match');
const Report = require('./models/Report');
const Team = require('./models/Team');
const coverage = require('./services/coveragePolicy');
const { saveReportToDatabase } = require('./controllers/reportControllerV2');

const envKeys = [
  'NODE_ENV', 'RAILWAY_ENVIRONMENT_NAME', 'REPORTER_TWEET_PROVIDER',
  'X_API_BEARER_TOKEN', 'X_REPORTER_FALLBACK_ENABLED', 'TWITTERAPI_KEY',
  'X_REPORT_PUBLISH_MODE', 'X_REPORT_ALLOWED_TEAM_IDS', 'X_REPORT_SITE_URL'
];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));

afterEach(() => {
  mock.restoreAll();
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('staging fixture saves a report and produces a dry-run post after linking the match', async () => {
  process.env.NODE_ENV = 'staging';
  process.env.X_REPORT_PUBLISH_MODE = 'dry-run';
  process.env.X_REPORT_ALLOWED_TEAM_IDS = '1';
  process.env.X_REPORT_SITE_URL = 'https://staging.example.com';
  const match = {
    match_id: 123, home_team: 'Fixture Team', away_team: 'Visitors',
    teams: { home: { team_id: 1, team_slug: 'fixture-team' }, away: { team_id: 2, team_slug: 'visitors' } },
    score: { home: 2, away: 1 }, events: [], reports: {}
  };
  const team = { id: 1, twitter: { hashtag: '#FIXTURE' } };
  const report = {
    team_slug: 'fixture-team', team_name: 'Fixture Team', headline: 'Fixture Team win',
    summary_paragraphs: ['A fixture report.'], key_moments: [], commentary: [],
    creator_comment_ids: ['creator-fixture'],
    sources: [], embedded_tweets: [], meta: {}
  };
  let stored;
  let finish;
  const completed = new Promise(resolve => { finish = resolve; });
  mock.method(Match, 'findOne', () => ({ lean: async () => match }));
  mock.method(Match, 'updateOne', async (_filter, update) => {
    match.reports.home = update.$set['reports.home'];
    return { matchedCount: 1 };
  });
  mock.method(Report, 'findOne', async () => null);
  mock.method(Report, 'create', async document => {
    stored = new Report(document);
    return stored;
  });
  mock.method(Report, 'findOneAndUpdate', filter => ({
    lean: async () => {
      assert.equal(filter['x_publication.mode'], 'dry-run');
      assert.equal(String(match.reports.home), String(stored._id));
      return stored.toObject();
    }
  }));
  mock.method(coverage, 'publicMatchFilter', async () => ({}));
  mock.method(Team, 'findOne', () => ({ lean: async () => team }));
  mock.method(Report, 'updateOne', async (_filter, update) => {
    finish(update.$set);
    return { matchedCount: 1 };
  });
  mock.method(axios, 'post', async () => assert.fail('Dry run must not contact X'));
  mock.method(axios, 'get', async () => assert.fail('Unexpected outbound GET'));

  const saved = await saveReportToDatabase({
    report, matchId: 123, teamSlug: 'fixture-team', metadata: { competition: 'Fixture', stage: 'Test' }
  });
  const publication = await Promise.race([
    completed,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Dry-run publication did not complete')), 1000))
  ]);
  assert.equal(String(saved._id), String(match.reports.home));
  assert.deepEqual(saved.creator_comment_ids, ['creator-fixture']);
  assert.equal(publication['x_publication.state'], 'dry_run');
  assert.equal(publication['x_publication.text'], 'Fixture Team win\n\n#FIXTURE\nhttps://staging.example.com/fixture-team/match/123/report');
});

test('updating a report replaces tracked creator evidence', async () => {
  const match = {
    match_id: 123,
    teams: { home: { team_id: 1, team_slug: 'fixture-team' }, away: { team_id: 2, team_slug: 'visitors' } }
  };
  const historicalTweet = { tweet_id: 'old-post', text: 'Old post', created_at: new Date() };
  const existing = new Report({
    match_id: 123, team_id: 1, team_slug: 'fixture-team', creator_comment_ids: ['old'],
    embedded_tweets: [historicalTweet], generated: { embedded_tweets: [historicalTweet] }
  });

  mock.method(Match, 'findOne', () => ({ lean: async () => match }));
  mock.method(Report, 'findOne', async () => existing);
  mock.method(existing, 'save', async () => existing);
  mock.method(Report, 'findById', () => ({ lean: async () => existing.toObject() }));
  const report = {
    team_slug: 'fixture-team', headline: 'Updated', summary_paragraphs: ['Updated report.'],
    key_moments: [], commentary: [], sources: [], embedded_tweets: [], creator_comment_ids: ['new'], meta: {}
  };
  const saved = await saveReportToDatabase({ report, matchId: 123, teamSlug: 'fixture-team', metadata: {} });
  assert.deepEqual(saved.creator_comment_ids, ['new']);
  assert.equal(saved.embedded_tweets[0].tweet_id, 'old-post');
  assert.equal(saved.generated.embedded_tweets[0].tweet_id, 'old-post');
  delete report.creator_comment_ids;
  const cleared = await saveReportToDatabase({ report, matchId: 123, teamSlug: 'fixture-team', metadata: {} });
  assert.deepEqual(cleared.creator_comment_ids, []);
});

test('other teams and invalid X settings never prevent saving reports or enqueue posts', async () => {
  process.env.X_REPORT_PUBLISH_MODE = 'live';
  process.env.X_REPORT_ALLOWED_TEAM_IDS = '65';
  const match = {
    match_id: 123, home_team: 'Fixture Team', away_team: 'Visitors',
    teams: { home: { team_id: 1, team_slug: 'fixture-team' }, away: { team_id: 2, team_slug: 'visitors' } },
    score: { home: 2, away: 1 }, events: []
  };
  const report = { team_slug: 'fixture-team', team_name: 'Fixture Team', headline: 'Win',
    summary_paragraphs: ['Report.'], key_moments: [], commentary: [], sources: [], embedded_tweets: [], meta: {} };
  mock.method(Match, 'findOne', () => ({ lean: async () => match }));
  mock.method(Match, 'updateOne', async () => ({ matchedCount: 1 }));
  mock.method(Report, 'findOne', async () => null);
  const create = mock.method(Report, 'create', async document => new Report(document));
  await saveReportToDatabase({ report, matchId: 123, teamSlug: 'fixture-team', metadata: {} });
  assert.equal(create.mock.calls[0].arguments[0].x_publication, undefined);
  process.env.X_REPORT_ALLOWED_TEAM_IDS = 'invalid';
  await saveReportToDatabase({ report, matchId: 123, teamSlug: 'fixture-team', metadata: {} });
  assert.equal(create.mock.calls[1].arguments[0].x_publication, undefined);
});
