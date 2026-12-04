const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('./models/User');
const Comment = require('./models/CreatorComment');
const coverage = require('./services/coveragePolicy');
const Report = require('./models/Report');
const ReportStaging = require('./models/ReportStaging');

test('pilot is opt-in, restricted to super admins and checks match/team coverage', async () => {
  const saved = { flag: process.env.CREATOR_COMMENTARY_ENABLED, secret: process.env.JWT_SECRET };
  process.env.JWT_SECRET = 'test-secret';
  const userId = new mongoose.Types.ObjectId();
  const commentId = new mongoose.Types.ObjectId();
  const users = {
    super_admin: { _id: userId, role: 'super_admin', is_active: true, display_name: 'Match Analyst', changedPasswordAfter: () => false },
    user: { _id: userId, role: 'user', is_active: true, changedPasswordAfter: () => false },
  };
  let currentUser = users.super_admin;
  const stored = [];
  mock.method(User, 'findById', async () => currentUser);
  mock.method(coverage, 'assertPublicMatch', async (id) => {
    if (Number(id) !== 123) throw Object.assign(new Error('Match is not currently covered.'), { status: 404 });
    return { match_id: 123, teams: { home: { team_id: 42, team_slug: 'home' }, away: { team_id: 43, team_slug: 'away' } }, match_info: { minute: 70 } };
  });
  mock.method(coverage, 'assertPublicTeam', async (id) => {
    if (id !== 42) throw Object.assign(new Error('Team is not currently covered.'), { status: 404 });
  });
  mock.method(Comment, 'create', async (data) => {
    const doc = { ...data, _id: commentId, status: 'published', createdAt: new Date('2026-01-01T00:00:00Z') };
    stored.push(doc);
    return doc;
  });
  mock.method(Comment, 'find', (query) => ({
    sort: () => ({ lean: async () => stored.filter(c => c.match_id === query.match_id && c.status === query.status) }),
    select: () => ({ lean: async () => stored.filter(c => c.match_id === query.match_id && c.status === query.status) })
  }));
  mock.method(Report, 'find', query => ({ select: () => ({ lean: async () =>
    query.creator_comment_ids.$in.includes(String(commentId))
      ? [{ match_id: 123, team_slug: 'home', headline: 'A report', creator_comment_ids: [String(commentId)] }] : []
  }) }));
  mock.method(ReportStaging, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  mock.method(Comment, 'findOneAndUpdate', async (query, update) => {
    const doc = stored.find(c => String(c._id) === query._id && c.status === query.status);
    if (doc) Object.assign(doc, update.$set);
    return doc;
  });
  const app = express();
  app.use(express.json());
  app.use('/api/creator', require('./routes/creatorCommentRoutes'));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/creator`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ id: String(userId) }, process.env.JWT_SECRET)}` };
  const post = (body, extraHeaders = headers) => fetch(`${base}/matches/123/comments`, { method: 'POST', headers: extraHeaders, body: JSON.stringify(body) });
  try {
    delete process.env.CREATOR_COMMENTARY_ENABLED;
    assert.equal((await post({ team_slug: 'home', text: 'Example' })).status, 404);
    process.env.CREATOR_COMMENTARY_ENABLED = 'true';
    assert.equal((await post({ team_slug: 'home', text: 'Example' }, { 'Content-Type': 'application/json' })).status, 401);
    currentUser = users.user;
    assert.equal((await post({ team_slug: 'home', text: 'Example' })).status, 403);
    currentUser = users.super_admin;
    assert.equal((await post({ team_slug: 'home', text: ' ' })).status, 400);
    assert.equal((await post({ team_slug: 'not-in-match', text: 'Example' })).status, 400);
    assert.equal((await post({ team_slug: 'away', text: 'Example' })).status, 404);
    const created = await post({ team_slug: 'home', text: '  A good move.  ' });
    assert.equal(created.status, 201);
    const item = (await created.json()).comment;
    assert.equal(item.text, 'A good move.');
    assert.equal(item.minute, 70);
    assert.equal(item.author_name, 'Match Analyst');
    assert.equal(item.author_id, undefined);
    const listed = await fetch(`${base}/matches/123/comments`);
    assert.equal((await listed.json()).comments.length, 1);
    assert.equal((await fetch(`${base}/matches/999/comments`)).status, 404);
    const hidden = await fetch(`${base}/comments/${commentId}/hide`, { method: 'PATCH', headers });
    assert.equal(hidden.status, 200);
    assert.equal((await (await fetch(`${base}/matches/123/comments`)).json()).comments.length, 0);
    currentUser = users.user;
    assert.equal((await fetch(`${base}/matches/123/review`, { headers })).status, 403);
    currentUser = users.super_admin;
    const review = await fetch(`${base}/matches/123/review`, { headers });
    const reviewBody = await review.json();
    assert.equal(review.status, 200);
    assert.equal(reviewBody.reports[0].headline, 'A report');
    assert.deepEqual(reviewBody.reports[0].comment_ids, [String(commentId)]);
    assert.equal((await fetch(`${base}/comments/${commentId}/hide`, { method: 'PATCH', headers })).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    mock.restoreAll();
    if (saved.flag === undefined) delete process.env.CREATOR_COMMENTARY_ENABLED;
    else process.env.CREATOR_COMMENTARY_ENABLED = saved.flag;
    if (saved.secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = saved.secret;
  }
});
