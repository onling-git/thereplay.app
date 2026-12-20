const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const Team = require('./models/Team');
const policy = require('./services/reportGenerationPolicy');

afterEach(() => mock.restoreAll());

test('staging blocks automatic generation, including Railway when NODE_ENV is production', () => {
  assert.match(policy.generationDisabledReason({ NODE_ENV: 'staging' }), /staging/);
  assert.match(policy.generationDisabledReason({ NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'staging' }), /staging/);
  assert.match(policy.generationDisabledReason({ REPORT_GENERATION_ENABLED: 'false' }), /disabled/);
  assert.equal(policy.generationDisabledReason({ NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' }), null);
});

test('manual draft permission is scoped to its asynchronous operation and respects the kill switch', async () => {
  const previous = { NODE_ENV: process.env.NODE_ENV, RAILWAY_ENVIRONMENT_NAME: process.env.RAILWAY_ENVIRONMENT_NAME, REPORT_GENERATION_ENABLED: process.env.REPORT_GENERATION_ENABLED };
  process.env.NODE_ENV = 'production';
  process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
  delete process.env.REPORT_GENERATION_ENABLED;
  try {
    let resume;
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    const wait = new Promise(resolve => { resume = resolve; });
    const draft = policy.withManualDraftGeneration(async () => {
      policy.assertGenerationEnabled();
      started();
      await wait;
      policy.assertGenerationEnabled();
      assert.match(policy.generationDisabledReason(), /staging/);
    });
    await ready;
    assert.throws(() => policy.assertGenerationEnabled(), { code: 'REPORT_GENERATION_DISABLED' });
    resume();
    await draft;
    assert.throws(() => policy.assertGenerationEnabled(), { code: 'REPORT_GENERATION_DISABLED' });
    process.env.REPORT_GENERATION_ENABLED = 'false';
    assert.throws(() => policy.withManualDraftGeneration(() => policy.assertGenerationEnabled()), { code: 'REPORT_GENERATION_DISABLED' });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('report eligibility delegates to selected club and competition coverage', async () => {
  mock.method(require('./services/coveragePolicy'), 'assertReportTeam', async (_match, team) => {
    if (team.id !== 1) throw Object.assign(new Error('Outside selected coverage'), { code: 'REPORT_TEAM_NOT_ELIGIBLE' });
    return team;
  });
  mock.method(Team, 'findOne', query => ({ lean: async () => ({
    id: query.id, country_id: query.id === 1 ? 462 : 32, report_generation_enabled: true
  }) }));
  const match = { match_id: 123, teams: {
    home: { team_id: 1, team_slug: 'english-club' },
    away: { team_id: 2, team_slug: 'spanish-club' }
  } };
  await policy.assertEnglishReportTeam(match, 'english-club');
  await assert.rejects(policy.assertEnglishReportTeam(match, 'spanish-club'), { code: 'REPORT_TEAM_NOT_ELIGIBLE' });
});

test('team switch fails closed and automatic activation excludes historical fixtures', async () => {
  mock.method(require('./services/coveragePolicy'), 'assertReportTeam', async (_match, team) => team);
  let team = { id: 1, report_generation_enabled: false };
  mock.method(Team, 'findOne', () => ({ lean: async () => team }));
  const match = { match_id: 123, date: new Date('2026-10-20T15:00:00Z'), teams: {
    home: { team_id: 1, team_slug: 'southampton' }
  } };
  await assert.rejects(policy.assertEnglishReportTeam(match, 'southampton'), { code: 'REPORT_TEAM_NOT_ELIGIBLE' });
  team = { ...team, report_generation_enabled: true, report_generation_started_at: new Date('2026-10-21T08:00:00Z') };
  assert.equal(await policy.assertEnglishReportTeam(match, 'southampton'), team);
  assert.match(policy.automaticTeamSkipReason(match, team), /historical backfill/);
  assert.equal(policy.automaticTeamSkipReason({ ...match, date: new Date('2026-10-22') }, team), null);
  assert.match(policy.automaticTeamSkipReason(match, { ...team, report_generation_started_at: null }), /historical backfill/);
});

test('unknown teams and missing country metadata fail closed', async () => {
  mock.method(Team, 'findOne', () => ({ lean: async () => null }));
  await assert.rejects(policy.assertEnglishReportTeam({}, 'unknown'), { status: 403 });
});

test('automatic eligibility rejects unconfirmed, missing, contradictory and future results', () => {
  const match = { date: new Date(Date.now() - 2 * 60 * 60 * 1000), match_status: { state: 'FT' }, score: { home: 1, away: 0 } };
  assert.equal(policy.automaticMatchSkipReason(match), null);
  for (const change of [
    { match_status: { state: 'NS' } }, { score: { home: null, away: null } },
    { date: new Date(Date.now() + 60 * 60 * 1000) },
    { events: [{ type: 'goal', minute: 90, result: '2-0' }] }
  ]) assert.match(policy.automaticMatchSkipReason({ ...match, ...change }), /confirmed/);
});

test('activation does not schedule a historical paid-report backlog', async () => {
  mock.method(require('./models/League'), 'findOne', () => ({
    select() { return this; }, lean: async () => ({ reports_start_at: new Date('2026-10-21T08:00:00Z') })
  }));
  const match = { date: new Date('2026-10-20T15:00:00Z'), match_info: { league: { id: 8 } }, match_status: { state: 'FT' }, score: { home: 1, away: 0 } };
  assert.match(await policy.automaticReportSkipReason(match), /predates report activation/);
});

test('switching generation off does not remove a published report from the sitemap', () => {
  const { entriesFor } = require('./utils/sitemap');
  const team = { slug: 'southampton', name: 'Southampton', report_generation_enabled: false };
  const match = { teams: { home: { team_slug: team.slug } }, reports: { home: 'report-1' } };
  const reports = [{ _id: 'report-1', match_id: 123, team_slug: team.slug, headline: 'Match report', match }];
  const entries = entriesFor('reports', { teams: [team], reports });
  assert.equal(entries.length, 1);
  assert.ok(entries[0].loc.endsWith('/southampton/match/123/report'));
  assert.equal(entriesFor('reports', { teams: [team], reports: [] }).length, 0);
});
