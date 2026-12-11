const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('./models/User');
const Comment = require('./models/CreatorComment');
const Report = require('./models/Report');
const ReportStaging = require('./models/ReportStaging');
const coverage = require('./services/coveragePolicy');
const locks = require('./services/reportGenerationLock');

test('comment editing checks author and report state, and keeps previous text', async () => {
  const flag = process.env.CREATOR_COMMENTARY_ENABLED;
  const secret = process.env.JWT_SECRET;
  process.env.CREATOR_COMMENTARY_ENABLED = 'true';
  process.env.JWT_SECRET = 'test-secret';
  const userId = new mongoose.Types.ObjectId();
  const id = new mongoose.Types.ObjectId();
  const document = { _id: id, author_id: userId, status: 'published', match_id: 123, team_id: 42, text: 'Original', createdAt: new Date() };
  let report = false;
  let draft = false;
  let busy = false;
  let user = { _id: userId, role: 'super_admin', is_active: true, changedPasswordAfter: () => false };
  let history;
  mock.method(User, 'findById', async () => user);
  mock.method(coverage, 'assertPublicMatch', async () => ({ teams: {
    home: { team_id: 42, team_slug: 'home' }, away: { team_id: 43, team_slug: 'away' }
  } }));
  mock.method(coverage, 'assertPublicTeam', async () => {});
  mock.method(locks, 'withReportGenerationLock', async (_id, _slug, callback) => {
    if (busy) throw Object.assign(new Error('busy'), { status: 409 });
    return callback(async () => {});
  });
  mock.method(Comment, 'findOne', query => ({ lean: async () =>
    String(query._id) === String(id) && String(query.author_id) === String(document.author_id) && document.status === query.status ? { ...document } : null
  }));
  mock.method(Comment, 'findOneAndUpdate', async (query, update) => {
    if (document.text !== query.text || document.status !== query.status) return null;
    history = update.$push.edit_history;
    document.text = update.$set.text;
    return { ...document };
  });
  mock.method(Comment, 'find', query => ({ select: () => ({ lean: async () =>
    String(query.author_id) === String(document.author_id) && document.status === query.status ? [{ _id: id, team_id: 42 }] : []
  }) }));
  mock.method(Report, 'exists', async () => report);
  mock.method(ReportStaging, 'exists', async () => draft);
  mock.method(Report, 'find', () => ({ select: () => ({ lean: async () => report ? [{ team_id: 42, team_slug: 'home' }] : [] }) }));
  mock.method(ReportStaging, 'find', () => ({ select: () => ({ lean: async () => draft ? [{ team_slug: 'home' }] : [] }) }));
  delete require.cache[require.resolve('./routes/creatorCommentRoutes')];
  const app = express();
  app.use(express.json());
  app.use('/api/creator', require('./routes/creatorCommentRoutes'));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/creator`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ id: String(userId) }, process.env.JWT_SECRET)}` };
  const edit = (text, original = 'Original') => fetch(`${base}/comments/${id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ text, original_text: original })
  });
  const editable = async () => (await (await fetch(`${base}/matches/123/editable-comments`, { headers })).json()).comment_ids;
  try {
    assert.deepEqual(await editable(), [String(id)]);
    assert.equal((await edit(' ')).status, 400);
    assert.equal((await edit('x'.repeat(2001))).status, 400);
    busy = true;
    assert.equal((await edit('Fixed')).status, 409);
    busy = false;
    draft = true;
    assert.deepEqual(await editable(), []);
    assert.equal((await edit('Fixed')).status, 409);
    draft = false;
    report = true;
    assert.equal((await edit('Fixed')).status, 409);
    report = false;
    const response = await edit(' Fixed ');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).comment.text, 'Fixed');
    assert.equal(history.text, 'Original');
    assert.equal(String(history.edited_by), String(userId));
    assert.equal((await edit('Stale edit')).status, 409);
    document.author_id = new mongoose.Types.ObjectId();
    assert.equal((await edit('Other author', 'Fixed')).status, 404);
    user = { ...user, role: 'user' };
    assert.equal((await edit('No access', 'Fixed')).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    mock.restoreAll();
    delete require.cache[require.resolve('./routes/creatorCommentRoutes')];
    if (flag === undefined) delete process.env.CREATOR_COMMENTARY_ENABLED;
    else process.env.CREATOR_COMMENTARY_ENABLED = flag;
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  }
});
