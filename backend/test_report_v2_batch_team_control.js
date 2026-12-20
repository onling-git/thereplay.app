process.env.OPENAI_API_KEY = 'test-only';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Match = require('./models/Match');
const Report = require('./models/Report');

test('V2 batch saves an eligible side even when the other side is disabled', async t => {
  const fixture = {
    match_id: 123, home_team_slug: 'home', away_team_slug: 'away',
    home_team: 'Home', away_team: 'Away',
    teams: { home: { team_id: 1, team_slug: 'home' }, away: { team_id: 2, team_slug: 'away' } },
    score: { home: 1, away: 0 }
  };
  t.mock.method(Match, 'findOne', () => ({ lean: async () => fixture }));
  t.mock.method(Match, 'updateOne', async () => ({}));
  t.mock.method(Report, 'findOne', async () => null);
  const created = [];
  t.mock.method(Report, 'create', async doc => {
    created.push(doc);
    return { _id: 'report-id', toObject: () => doc };
  });
  const pipelinePath = require.resolve('./services/reportPipeline');
  const controllerPath = require.resolve('./controllers/reportControllerV2');
  const previousPipeline = require.cache[pipelinePath];
  const previousController = require.cache[controllerPath];
  require.cache[pipelinePath] = {
    id: pipelinePath, filename: pipelinePath, loaded: true,
    exports: { generateReportPipeline: async ({ teamSlug }) => {
      if (teamSlug === 'home') throw Object.assign(new Error('Report generation disabled'), { code: 'REPORT_TEAM_NOT_ELIGIBLE' });
      return { report: { team_slug: teamSlug, headline: 'Report', summary_paragraphs: [], meta: {} }, metadata: {} };
    } }
  };
  delete require.cache[controllerPath];
  t.after(() => {
    if (previousPipeline) require.cache[pipelinePath] = previousPipeline;
    else delete require.cache[pipelinePath];
    if (previousController) require.cache[controllerPath] = previousController;
    else delete require.cache[controllerPath];
  });
  const { batchGenerateReports } = require(controllerPath);
  const res = { json(body) { this.body = body; return this; }, status() { return this; } };
  await batchGenerateReports({ body: { matchIds: [123] } }, res);
  assert.equal(created.length, 1);
  assert.equal(created[0].team_slug, 'away');
  assert.equal(res.body.results[0].away, 'away');
  assert.equal(res.body.results[0].home, null);
  assert.match(res.body.errors[0].error, /home: Report generation disabled/);
  assert.deepEqual(res.body.summary, { total: 1, successful: 1, failed: 0 });
});
