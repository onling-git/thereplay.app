const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
process.env.OPENAI_API_KEY = 'test-only';
const Trace = require('./models/ReportGenerationTrace');
const pipeline = require('./services/reportPipeline');
const interpretation = require('./services/matchInterpretation');
const writer = require('./services/matchReportWriterV4');
const dossierBuilder = require('./services/reportEvidenceDossierV4');
const creatorEvidenceService = require('./services/creatorReportEvidence');

afterEach(() => mock.restoreAll());

function loadPipeline({ tweets = [], usableTweets = [], creatorEvidence = [], creatorQuote = null, prepareError, writerError, coverageWarnings = [] } = {}) {
  const snapshots = [];
  let writtenDossier;
  let interpretedComments;
  mock.method(Trace.prototype, 'save', async function () {
    snapshots.push(this.toObject());
    return this;
  });
  mock.method(pipeline, 'prepareMatchData', async () => {
    if (prepareError) throw prepareError;
    return { match: { match_id: 123 }, team: { id: 1 }, teamFocus: 'Home', teamSide: 'home', tweets, competitionContext: {} };
  });
  mock.method(creatorEvidenceService, 'loadCreatorEvidence', async (matchId, teamId, cutoff) => {
    assert.equal(matchId, 123);
    assert.equal(teamId, 1);
    assert.ok(cutoff instanceof Date);
    return creatorEvidence;
  });
  mock.method(pipeline, 'validateAuthoritativeMatchData', () => ({ validation_warnings: [] }));
  mock.method(pipeline, 'determinePOTM', () => ({}));
  mock.method(pipeline, 'enrichReport', ({ report }) => ({ ...report, embedded_tweets: [] }));
  mock.method(interpretation, 'interpretMatch', async ({ trace, creatorComments }) => {
    interpretedComments = creatorComments;
    trace.model = 'gpt-4o-mini';
    trace.requests.push({ kind: 'initial', usage: { prompt_tokens: 10, completion_tokens: 5 } });
    return { creator_observations: creatorComments.map(comment => ({ source_id: comment.id, observation: comment.text })) };
  });
  mock.method(dossierBuilder, 'buildEditorialDossierV4', () => ({ supported_observations: { reporter_facts: usableTweets } }));
  mock.method(writer, 'writeMatchReportV4', async ({ trace, dossier }) => {
    writtenDossier = dossier;
    trace.requests.push({ kind: 'initial', usage: { input_tokens: 100, output_tokens: 25, cache_read_input_tokens: 200 } });
    trace.coverage_warnings = coverageWarnings;
    if (writerError) throw writerError;
    return { meta: { writer_provider: 'claude' }, summary_paragraphs: ['Match story', 'Conclusion'], creator_quote: creatorQuote };
  });
  const path = require.resolve('./services/reportPipelineV4');
  const previous = require.cache[path];
  delete require.cache[path];
  return {
    generate: require(path).generateReportPipelineV4,
    snapshots,
    get writtenDossier() { return writtenDossier; },
    get interpretedComments() { return interpretedComments; },
    restore() {
      if (previous) require.cache[path] = previous;
      else delete require.cache[path];
    }
  };
}

test('dismissal coverage warnings persist in the generation trace for admin review', async () => {
  const loaded = loadPipeline({ coverageWarnings: ['Check dismissal in the main summary.'] });
  try {
    await loaded.generate({ matchId: 123, teamSlug: 'home' });
    const saved = loaded.snapshots.at(-1);
    assert.deepEqual(saved.validation.warnings, ['Check dismissal in the main summary.']);
    assert.deepEqual(saved.run2.coverage_warnings, ['Check dismissal in the main summary.']);
  } finally { loaded.restore(); }
});

test('creator evidence reaches the writer, adds an exact attributed quote and records possible sources', async () => {
  const creatorEvidence = [
    { id: 'one', author: 'Alex Taylor', text: 'A terrific pass opened the defence.' },
    { id: 'two', author: 'Alex Taylor', text: 'The crowd is loud.' }
  ];
  const loaded = loadPipeline({ creatorEvidence, creatorQuote: { source_id: 'one', quote: 'terrific pass', after_paragraph: 0 } });
  try {
    const result = await loaded.generate({ matchId: 123, teamSlug: 'home' });
    assert.deepEqual(loaded.interpretedComments, creatorEvidence);
    assert.deepEqual(loaded.writtenDossier.creator_comments, creatorEvidence);
    assert.deepEqual(loaded.writtenDossier.creator_observations.map(item => item.source_id), ['one', 'two']);
    assert.deepEqual(result.report.creator_comment_ids, ['one', 'two']);
    assert.deepEqual(result.report.summary_paragraphs, ['Match story', 'Alex Taylor said: “terrific pass”', 'Conclusion']);
    assert.equal(result.report.creator_quote, undefined);
    assert.deepEqual(loaded.snapshots.at(-1).run2.output.assembled_report.creator_comment_ids, ['one', 'two']);
  } finally { loaded.restore(); }
});

test('invented creator quote selections are discarded without blocking the report', async () => {
  const loaded = loadPipeline({
    creatorEvidence: [{ id: 'one', author: 'Creator', text: 'A terrific pass.' }],
    creatorQuote: { source_id: 'one', quote: 'invented text', after_paragraph: 0 }
  });
  try {
    const result = await loaded.generate({ matchId: 123, teamSlug: 'home' });
    assert.deepEqual(result.report.summary_paragraphs, ['Match story', 'Conclusion']);
    assert.match(loaded.snapshots.at(-1).validation.warnings[0], /Creator quotation discarded/);
    assert.equal(loaded.snapshots.at(-1).status, 'completed');
  } finally { loaded.restore(); }
});

test('a report with no usable tweets is flagged, not delayed or regenerated', async () => {
  const loaded = loadPipeline({ tweets: [{ tweet_id: 'irrelevant' }] });
  try {
    const result = await loaded.generate({ matchId: 123, teamSlug: 'home', options: { trigger: 'cron-finished' } });
    assert.deepEqual(result.report.meta.social_evidence, {
      available_tweets: 1, usable_tweets: 0, embedded_tweets: 0, generated_without_usable_tweets: true
    });
    assert.equal(result.report.meta.generation_trigger, 'cron-finished');
    const saved = loaded.snapshots.at(-1);
    assert.equal(saved.status, 'completed');
    assert.equal(saved.run1.requests[0].usage.prompt_tokens, 10);
    assert.equal(saved.run2.requests[0].usage.cache_read_input_tokens, 200);
    assert.equal(saved.trigger, 'cron-finished');
    assert.equal(writer.writeMatchReportV4.mock.callCount(), 1);
  } finally { loaded.restore(); }
});

test('usable evidence is distinct from whether the writer embeds a tweet', async () => {
  const loaded = loadPipeline({ tweets: [{}], usableTweets: [{ source_id: 'reporter' }] });
  try {
    const result = await loaded.generate({ matchId: 123, teamSlug: 'home', options: { force: true, trigger: 'manual' } });
    assert.equal(result.report.meta.social_evidence.generated_without_usable_tweets, false);
    assert.equal(result.report.meta.social_evidence.embedded_tweets, 0);
    assert.equal(loaded.snapshots.at(-1).forced, true);
  } finally { loaded.restore(); }
});

test('writer failures retain both runs usage and mark the trace failed', async () => {
  const loaded = loadPipeline({ writerError: new Error('invalid writer JSON') });
  try {
    await assert.rejects(loaded.generate({ matchId: 123, teamSlug: 'home' }), /invalid writer JSON/);
    const saved = loaded.snapshots.at(-1);
    assert.equal(saved.status, 'failed');
    assert.equal(saved.run1.requests.length, 1);
    assert.equal(saved.run2.requests.length, 1);
    assert.equal(saved.run2.error, 'invalid writer JSON');
  } finally { loaded.restore(); }
});

test('preparation failures are traced before either paid run starts', async () => {
  const loaded = loadPipeline({ prepareError: new Error('match unavailable') });
  try {
    await assert.rejects(loaded.generate({ matchId: 123, teamSlug: 'home' }), /match unavailable/);
    const saved = loaded.snapshots.at(-1);
    assert.equal(saved.status, 'failed');
    assert.equal(saved.run1.requests.length, 0);
    assert.equal(saved.run2.requests.length, 0);
  } finally { loaded.restore(); }
});

test('loss of generation ownership stops before starting paid AI work', async () => {
  const loaded = loadPipeline();
  try {
    await assert.rejects(loaded.generate({
      matchId: 123, teamSlug: 'home',
      options: { assertOwnership: async () => { throw new Error('lease lost'); } }
    }), /lease lost/);
    assert.equal(interpretation.interpretMatch.mock.callCount(), 0);
    assert.equal(writer.writeMatchReportV4.mock.callCount(), 0);
  } finally { loaded.restore(); }
});

test('Report schema persists the social flag and generation trigger', () => {
  const Report = require('./models/Report');
  const report = new Report({ meta: { generation_trigger: 'manual', social_evidence: { available_tweets: 0, usable_tweets: 0, embedded_tweets: 0, generated_without_usable_tweets: true } } });
  assert.equal(report.toObject().meta.social_evidence.generated_without_usable_tweets, true);
  assert.equal(report.toObject().meta.generation_trigger, 'manual');
});

test('preparation never collects or reads reporter tweets for either team', async () => {
  mock.method(require('./services/coveragePolicy'), 'assertReportTeam', async (_match, team) => team);
  const readiness = require('./services/reportMatchReadiness');
  const history = require('./services/reportHistoricalContext');
  const statistics = require('./services/reportStatisticalContext');
  const league = require('./services/reportLeagueContext');
  const Team = require('./models/Team');
  const Tweet = require('./models/Tweet');
  const twitter = require('./utils/twitterService');
  const Report = require('./models/Report');
  const kickoff = new Date(Date.now() - 110 * 60 * 1000);
  const match = {
    match_id: 123, date: kickoff, match_info: { starting_at: kickoff, league: { name: 'Premier League' } },
    home_team: 'Home', away_team: 'Away', home_team_slug: 'home', away_team_slug: 'away',
    teams: { home: { team_id: 1 }, away: { team_id: 2 } }, score: { home: 0, away: 0 }
  };
  const originalKey = process.env.TWITTERAPI_KEY;
  process.env.TWITTERAPI_KEY = 'test-only';
  mock.method(readiness, 'loadReportMatch', async () => match);
  mock.method(history, 'loadHistoricalContext', async () => null);
  mock.method(statistics, 'loadXgContext', async () => ({ available: false, reason: 'unavailable' }));
  mock.method(league, 'loadLeagueContext', async () => ({ available: false }));
  mock.method(Team, 'findOne', filter => ({
    lean: async () => {
      const id = filter.id || (filter.slug === 'home' ? 1 : 2);
      return { id, country_id: 462, report_generation_enabled: true, name: id === 1 ? 'Home' : 'Away', slug: id === 1 ? 'home' : 'away', twitter: { reporters: [{ handle: `reporter${id}` }] } };
    }
  }));
  const findTweets = mock.method(Tweet, 'find', () => assert.fail('Reporter tweets must not be read'));
  const search = mock.method(twitter, 'searchByUser', async () => ({ tweets: [] }));
  mock.method(Report, 'updateOne', async () => assert.fail('Tweet gathering must not modify saved reports'));
  const path = require.resolve('./services/reportPipeline');
  const previous = require.cache[path];
  delete require.cache[path];
  try {
    const { prepareMatchData } = require(path);
    const prepared = await Promise.all([prepareMatchData(123, 'home'), prepareMatchData(123, 'away')]);
    assert.equal(search.mock.callCount(), 0);
    assert.equal(findTweets.mock.callCount(), 0);
    assert.deepEqual(prepared.map(item => item.tweets), [[], []]);
  } finally {
    require.cache[path] = previous;
    if (originalKey === undefined) delete process.env.TWITTERAPI_KEY;
    else process.env.TWITTERAPI_KEY = originalKey;
  }
});
