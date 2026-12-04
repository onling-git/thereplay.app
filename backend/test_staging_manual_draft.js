const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const express = require('express');
const axios = require('axios');

process.env.OPENAI_API_KEY = 'test-only';
process.env.CLAUDE_API_KEY = 'test-only';
process.env.X_REPORT_PUBLISH_MODE = 'off';

test('authenticated staging V4 draft runs both mocked AI stages and never publishes', async () => {
  const savedEnv = { ...process.env };
  process.env.NODE_ENV = 'production';
  process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
  process.env.ADMIN_API_KEY = 'test-admin-key';
  process.env.CLAUDE_API_KEY = 'test-only';
  delete process.env.REPORT_GENERATION_ENABLED;
  delete process.env.INTERPRETATION_MODEL;
  const Report = require('./models/Report');
  const Match = require('./models/Match');
  const ReportStaging = require('./models/ReportStaging');
  const Trace = require('./models/ReportGenerationTrace');
  const Lock = require('./models/ReportGenerationLock');
  const prep = require('./services/reportPipeline');
  const evidence = require('./services/creatorReportEvidence');
  const dossier = require('./services/reportEvidenceDossierV4');
  const { client } = require('./utils/openai');
  const pipelinePath = require.resolve('./services/reportPipelineV4');
  const controllerPath = require.resolve('./controllers/reportControllerV4');
  const routePath = require.resolve('./routes/reportsV4');
  const previous = [pipelinePath, controllerPath, routePath].map(path => require.cache[path]);
  let server;
  try {
    mock.method(Lock, 'findOneAndUpdate', async () => ({}));
    mock.method(Lock, 'exists', async () => true);
    mock.method(Lock, 'deleteOne', async () => ({}));
    mock.method(Trace.prototype, 'save', async function () { return this; });
    mock.method(Trace, 'updateOne', async () => ({ matchedCount: 1 }));
    mock.method(prep, 'prepareMatchData', async () => {
      require('./services/reportGenerationPolicy').assertGenerationEnabled();
      return {
        match: { match_id: 123, score: { home: 0, away: 0 } },
        team: { id: 65 }, teamFocus: 'Home', teamSide: 'home', tweets: [], competitionContext: {}
      };
    });
    mock.method(prep, 'validateAuthoritativeMatchData', () => ({ validation_warnings: [] }));
    mock.method(prep, 'determinePOTM', () => ({}));
    mock.method(prep, 'enrichReport', ({ report }) => ({ ...report, team_name: 'Home', embedded_tweets: [] }));
    mock.method(evidence, 'loadCreatorEvidence', async () => [{ id: 'one', author: 'Creator', text: 'The crowd was loud.' }]);
    mock.method(dossier, 'buildEditorialDossierV4', () => ({
      focused_club: { name: 'Home' }, authoritative_facts: { final_score: { home: 0, away: 0 }, scoring_events: [] },
      prohibited_or_unsupported_claims: [], supported_observations: { reporter_facts: [], potm: {} }
    }));
    const openai = mock.method(client.chat.completions, 'create', async () => ({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ creator_observations: [{ source_id: 'one', observation: 'The crowd was loud.' }] }) } }]
    }));
    const claude = mock.method(axios, 'post', async (_url, body) => {
      assert.match(body.messages[0].content[1].text, /The crowd was loud/);
      return { data: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({
        headline: 'A 0-0 draw', summary_paragraphs: ['The match ended 0-0.'],
        player_of_the_match: { player: 'Player', reason: 'Rating' }
      }) }] } };
    });
    const createReport = mock.method(Report, 'create', async () => assert.fail('Draft must not create a public report'));
    let staged;
    const saveDraft = mock.method(ReportStaging, 'findOneAndUpdate', async (_filter, update) => {
      staged = { report: update.$set.report, metadata: update.$set.metadata };
      return staged;
    });
    for (const path of [pipelinePath, controllerPath, routePath]) delete require.cache[path];
    const app = express();
    app.use(express.json());
    app.use('/api/reports/v4', require(routePath));
    server = await new Promise(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}/api/reports/v4`;
    const request = (url, authenticated) => fetch(base + url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(authenticated ? { 'x-api-key': 'test-admin-key' } : {}) },
      body: JSON.stringify({ writerProvider: 'claude' })
    });
    assert.equal((await request('/staging/123/home', false)).status, 401);
    assert.equal(openai.mock.callCount(), 0);
    assert.equal((await request('/generate/123/home', true)).status, 403);
    const response = await request('/staging/123/home?debug=true', true);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.staging, true);
    assert.equal(result.report.headline, 'A 0-0 draw');
    assert.equal(openai.mock.callCount(), 1);
    assert.equal(claude.mock.callCount(), 1);
    assert.equal(saveDraft.mock.callCount(), 1);
    assert.deepEqual(saveDraft.mock.calls[0].arguments[1].$set.report.creator_comment_ids, ['one']);
    assert.equal(createReport.mock.callCount(), 0);
    mock.method(ReportStaging, 'findOne', async () => staged);
    mock.method(Match, 'findOne', () => ({ lean: async () => ({
      match_id: 123, home_team: 'Home', away_team: 'Away',
      teams: { home: { team_id: 65, team_slug: 'home' }, away: { team_id: 2, team_slug: 'away' } },
      score: { home: 0, away: 0 }, events: []
    }) }));
    mock.method(Match, 'updateOne', async () => ({ matchedCount: 1 }));
    mock.method(Report, 'findOne', async () => null);
    createReport.mock.mockImplementation(async document => new Report(document));
    const promoted = await request('/staging/123/home/promote', true);
    assert.equal(promoted.status, 200);
    assert.equal((await promoted.json()).promoted, true);
    assert.equal(createReport.mock.callCount(), 1);
    assert.equal(createReport.mock.calls[0].arguments[0].x_publication, undefined);
    process.env.REPORT_GENERATION_ENABLED = 'false';
    assert.equal((await request('/staging/123/home', true)).status, 403);
    assert.equal(openai.mock.callCount(), 1);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    [pipelinePath, controllerPath, routePath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
    mock.restoreAll();
    process.env = savedEnv;
  }
});
