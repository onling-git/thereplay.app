const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('./models/User');
const oauth = require('./services/xOAuth');
const stagingTest = require('./services/xStagingTestPost');
const router = require('./routes/xOAuthRoutes');

const originalSecret = process.env.JWT_SECRET;
afterEach(() => {
  mock.restoreAll();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});

test('only an authenticated super admin can initiate X authorization', async () => {
  process.env.JWT_SECRET = 'test-secret';
  mock.method(User, 'findById', async id => ({
    _id: id, is_active: true, role: id, changedPasswordAfter: () => false
  }));
  const start = mock.method(oauth, 'beginAuthorization', async () => 'https://x.com/i/oauth2/authorize?state=test');
  const app = express();
  app.use('/api/x-oauth', router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/x-oauth`;
  try {
    const request = token => fetch(`${base}/authorize`, {
      method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    assert.equal((await request()).status, 401);
    assert.equal((await request(jwt.sign({ id: 'admin' }, process.env.JWT_SECRET))).status, 403);
    const response = await request(jwt.sign({ id: 'super_admin' }, process.env.JWT_SECRET));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).url, 'https://x.com/i/oauth2/authorize?state=test');
    assert.equal(start.mock.callCount(), 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('callback returns generic no-store errors without leaking authorization codes', async () => {
  const finish = mock.method(oauth, 'finishAuthorization', async () => { throw new Error('sensitive provider detail'); });
  const app = express();
  app.use('/api/x-oauth', router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/x-oauth/callback?state=test&code=secret`);
    const text = await response.text();
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.ok(!text.includes('secret'));
    assert.equal(finish.mock.callCount(), 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('only super admins can preview or submit a staging post', async () => {
    process.env.JWT_SECRET = 'test-secret';
    mock.method(User, 'findById', async id => ({
      _id: id, is_active: true, role: id, changedPasswordAfter: () => false
    }));
    const preview = mock.method(stagingTest, 'preview', async () => ({ text: 'TEST POST', prior: null }));
    const post = mock.method(stagingTest, 'post', async (_id, confirmation) => {
      assert.equal(confirmation, 'POST TEST');
      return { state: 'published' };
    });
    const app = express();
    app.use(express.json());
    app.use('/api/x-oauth', router);
    const server = await new Promise(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const url = `http://127.0.0.1:${server.address().port}/api/x-oauth/staging-test/123`;
    try {
      const token = role => jwt.sign({ id: role }, process.env.JWT_SECRET);
      const request = (method, role) => fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${token(role)}` } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify({ confirmation: 'POST TEST' }) } : {})
      });
      assert.equal((await request('GET')).status, 401);
      assert.equal((await request('POST', 'admin')).status, 403);
      assert.equal((await request('GET', 'super_admin')).status, 200);
      assert.equal((await request('POST', 'super_admin')).status, 200);
      assert.equal(preview.mock.callCount(), 1);
      assert.equal(post.mock.callCount(), 1);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
});
