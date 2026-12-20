const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
process.env.OPENAI_API_KEY = 'test-only';
const Team = require('./models/Team');
const router = require('./routes/adminTeamRoutes');

test('admin can switch report generation with an activation cutoff and idempotent writes', async t => {
  const previous = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = 'test-admin-key';
  t.after(() => {
    if (previous === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = previous;
  });
  let team = { report_generation_enabled: false, report_generation_started_at: null };
  t.mock.method(Team, 'findOneAndUpdate', async (filter, update) => {
    const shouldUpdate = filter.report_generation_enabled === true
      ? team.report_generation_enabled === true
      : team.report_generation_enabled !== true;
    if (!shouldUpdate) return null;
    team = { ...team, ...update.$set };
    return team;
  });
  t.mock.method(Team, 'findById', async () => team);
  const app = express();
  app.use(express.json(), router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/teams/123/report-generation`;
  const put = (body, authenticated = true) => fetch(url, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...(authenticated ? { 'x-api-key': 'test-admin-key' } : {}) },
    body: JSON.stringify(body)
  });
  assert.equal((await put({ enabled: true }, false)).status, 401);
  assert.equal((await put({ enabled: 'true' })).status, 400);
  const first = await (await put({ enabled: true })).json();
  assert.equal(first.report_generation_enabled, true);
  assert.ok(first.report_generation_started_at);
  const again = await (await put({ enabled: true })).json();
  assert.equal(again.report_generation_started_at, first.report_generation_started_at);
  const off = await (await put({ enabled: false })).json();
  assert.equal(off.report_generation_enabled, false);
  assert.equal(off.report_generation_started_at, first.report_generation_started_at);
  const reenabled = await (await put({ enabled: true })).json();
  assert.equal(reenabled.report_generation_enabled, true);
  assert.ok(new Date(reenabled.report_generation_started_at) >= new Date(first.report_generation_started_at));
});
