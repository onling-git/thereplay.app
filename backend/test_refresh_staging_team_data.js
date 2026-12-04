const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ObjectId } = require('mongodb');
const { buildPlan, applyPlan } = require('./scripts/refresh_staging_team_data');

function fixture() {
  const stageReportId = new ObjectId();
  const otherReportId = new ObjectId();
  const existing = { _id: stageReportId, updatedAt: new Date('2026-01-01'), updated_at: new Date('2026-01-01') };
  const source = {
    _id: new ObjectId(), match_id: 123,
    teams: { home: { team_id: 65 }, away: { team_id: 77 } },
    reports: { home: new ObjectId(), away: new ObjectId() },
    score: { home: 2, away: 1 }
  };
  const report = {
    side: 'home', teamId: 65, existing,
    source: { _id: source.reports.home, match_id: 123, team_id: 65, headline: 'Production',
      x_publication: { state: 'pending', mode: 'live' }, creator_comment_ids: ['production-only'] }
  };
  return {
    plan: { matches: [{ source, existing: { reports: { home: stageReportId, away: otherReportId } }, reports: [report] }] },
    stageReportId, otherReportId
  };
}

function targetMock() {
  const writes = [];
  return {
    databaseName: 'fulltime-staging', writes,
    collection(name) {
      return {
        async replaceOne(filter, value) { writes.push({ name, op: 'replace', filter, value }); return { matchedCount: 1 }; },
        async insertOne(value) { writes.push({ name, op: 'insert', value }); },
        async updateOne(filter, value, options) { writes.push({ name, op: 'update', filter, value, options }); }
      };
    }
  };
}

test('requires explicitly named production and staging databases before reading', async () => {
  const forbidden = { databaseName: 'fulltime', collection() { assert.fail('must not read or write'); } };
  await assert.rejects(buildPlan(forbidden, forbidden), /source database fulltime and target database fulltime-staging/);
  await assert.rejects(applyPlan(forbidden, fixture().plan, async () => 'replace'), /only write to fulltime-staging/);
});

test('keeping a staging report preserves both report links while refreshing match data', async () => {
  const { plan, stageReportId, otherReportId } = fixture();
  const target = targetMock();
  const result = await applyPlan(target, plan, async () => 'keep');
  assert.deepEqual(result, { matches: 1, reportsCopied: 0, reportsKept: 1 });
  assert.equal(target.writes.length, 1);
  assert.equal(String(target.writes[0].value.$set.reports.home), String(stageReportId));
  assert.equal(String(target.writes[0].value.$set.reports.away), String(otherReportId));
  assert.deepEqual(target.writes[0].value.$set.score, { home: 2, away: 1 });
});

test('replacing a report keeps its staging ID, omits production publication state and preserves opponent link', async () => {
  const { plan, stageReportId, otherReportId } = fixture();
  const target = targetMock();
  const result = await applyPlan(target, plan, async () => 'replace');
  assert.equal(result.reportsCopied, 1);
  const report = target.writes[0];
  assert.equal(report.op, 'replace');
  assert.equal(String(report.value._id), String(stageReportId));
  assert.equal(report.value.x_publication, undefined);
  assert.equal(report.value.creator_comment_ids, undefined);
  assert.deepEqual(report.filter.updatedAt, plan.matches[0].reports[0].existing.updatedAt);
  assert.equal(String(target.writes[1].value.$set.reports.away), String(otherReportId));
});

test('new reports get staging IDs and never carry production publication state', async () => {
  const { plan } = fixture();
  plan.matches[0].reports[0].existing = null;
  const target = targetMock();
  await applyPlan(target, plan, async () => assert.fail('No conflict'));
  assert.equal(target.writes[0].op, 'insert');
  assert.notEqual(String(target.writes[0].value._id), String(plan.matches[0].reports[0].source._id));
  assert.equal(target.writes[0].value.x_publication, undefined);
  assert.equal(String(target.writes[1].value.$set.reports.home), String(target.writes[0].value._id));
});

test('cancelling any conflict produces no writes', async () => {
  const { plan } = fixture();
  const target = targetMock();
  await assert.rejects(applyPlan(target, plan, async () => 'quit'), /cancelled before any writes/);
  assert.equal(target.writes.length, 0);
});

test('a concurrent report update is detected before replacement', async () => {
  const { plan } = fixture();
  const target = targetMock();
  target.collection = () => ({ replaceOne: async () => ({ matchedCount: 0 }) });
  await assert.rejects(applyPlan(target, plan, async () => 'replace'), /changed during refresh/);
});
