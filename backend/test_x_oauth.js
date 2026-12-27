const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
const axios = require('axios');
const { AuthorizationCode } = require('simple-oauth2');
const State = require('./models/XOAuthState');
const Connection = require('./models/XOAuthConnection');
const oauth = require('./services/xOAuth');

const keys = ['X_OAUTH_CLIENT_ID', 'X_OAUTH_CLIENT_SECRET', 'X_OAUTH_REDIRECT_URI',
  'X_OAUTH_ENCRYPTION_KEY', 'X_OAUTH_EXPECTED_USERNAME'];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
function setup() {
  Object.assign(process.env, {
    X_OAUTH_CLIENT_ID: 'test-client',
    X_OAUTH_CLIENT_SECRET: 'test-secret',
    X_OAUTH_REDIRECT_URI: 'https://test.example.com/api/x-oauth/callback',
    X_OAUTH_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64'),
    X_OAUTH_EXPECTED_USERNAME: 'thereplay_app'
  });
}
afterEach(() => {
  mock.restoreAll();
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

test('authorization uses PKCE, required scopes and an encrypted, expiring verifier', async () => {
  setup();
  let saved;
  mock.method(State, 'create', async value => { saved = value; });
  const url = new URL(await oauth.beginAuthorization());
  assert.equal(url.origin, 'https://x.com');
  assert.equal(url.searchParams.get('redirect_uri'), process.env.X_OAUTH_REDIRECT_URI);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.deepEqual(url.searchParams.get('scope').split(' '), ['tweet.read', 'tweet.write', 'users.read', 'offline.access']);
  assert.notEqual(saved._id, url.searchParams.get('state'));
  assert.ok(saved.expires_at > new Date());
  assert.equal(saved.verifier.split('.').length, 3);
});

test('callback consumes state, verifies account and stores encrypted tokens', async () => {
  setup();
  let pending;
  mock.method(State, 'create', async value => { pending = value; });
  const state = new URL(await oauth.beginAuthorization()).searchParams.get('state');
  mock.method(State, 'findOneAndDelete', filter => {
    assert.equal(filter._id, pending._id);
    return { lean: async () => pending };
  });
  const getToken = mock.method(AuthorizationCode.prototype, 'getToken', async () => ({
    token: { access_token: 'access-value', refresh_token: 'refresh-value', expires_at: new Date(Date.now() + 7200000) }
  }));
  mock.method(axios, 'get', async (_url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer access-value');
    return { data: { data: { id: '123', username: 'TheReplay_App' } } };
  });
  let saved;
  mock.method(Connection, 'findOneAndUpdate', async (_filter, update) => { saved = update.$set; });
  assert.equal(await oauth.finishAuthorization(state, 'code'), 'TheReplay_App');
  assert.equal(getToken.mock.calls[0].arguments[0].code_verifier.length, 43);
  assert.equal(saved.account_id, '123');
  assert.ok(!saved.token.includes('access-value'));
  assert.ok(!saved.token.includes('refresh-value'));
  assert.equal(saved.refresh_claim, null);
});

test('expired or reused state is rejected before exchanging a code', async () => {
  setup();
  mock.method(State, 'findOneAndDelete', () => ({ lean: async () => null }));
  const getToken = mock.method(AuthorizationCode.prototype, 'getToken', async () => assert.fail('Unexpected exchange'));
  await assert.rejects(oauth.finishAuthorization('a'.repeat(43), 'code'), /expired or was already used/);
  assert.equal(getToken.mock.callCount(), 0);
});

test('a different X account is never saved', async () => {
  setup();
  let pending;
  mock.method(State, 'create', async value => { pending = value; });
  const state = new URL(await oauth.beginAuthorization()).searchParams.get('state');
  mock.method(State, 'findOneAndDelete', () => ({ lean: async () => pending }));
  mock.method(AuthorizationCode.prototype, 'getToken', async () => ({
    token: { access_token: 'access-value', refresh_token: 'refresh-value', expires_at: new Date(Date.now() + 7200000) }
  }));
  mock.method(axios, 'get', async () => ({ data: { data: { id: '123', username: 'another_account' } } }));
  const save = mock.method(Connection, 'findOneAndUpdate', async () => assert.fail('Unexpected save'));
  await assert.rejects(oauth.finishAuthorization(state, 'code'), /does not match/);
  assert.equal(save.mock.callCount(), 0);
});

test('expired access tokens are refreshed once and the rotated tokens are encrypted', async () => {
  setup();
  let pending;
  mock.method(State, 'create', async value => { pending = value; });
  const state = new URL(await oauth.beginAuthorization()).searchParams.get('state');
  mock.method(State, 'findOneAndDelete', () => ({ lean: async () => pending }));
  mock.method(AuthorizationCode.prototype, 'getToken', async () => ({
    token: { access_token: 'old-access', refresh_token: 'old-refresh', expires_at: new Date(Date.now() - 1000) }
  }));
  mock.method(axios, 'get', async () => ({ data: { data: { id: '123', username: 'thereplay_app' } } }));
  let connection;
  mock.method(Connection, 'findOneAndUpdate', (...args) => {
    if (args[2].upsert) {
      connection = { ...args[1].$set };
      return Promise.resolve(connection);
    }
    if (connection.refresh_claim || args[0].token !== connection.token) return { lean: async () => null };
    connection.refresh_claim = args[1].$set.refresh_claim;
    return { lean: async () => connection };
  });
  await oauth.finishAuthorization(state, 'code');
  mock.method(Connection, 'findById', () => ({ lean: async () => ({ ...connection }) }));
  let refreshes = 0;
  mock.method(AuthorizationCode.prototype, 'createToken', token => {
    assert.equal(token.refresh_token, 'old-refresh');
    return { refresh: async () => {
      refreshes += 1;
      await new Promise(resolve => setTimeout(resolve, 50));
      return { token: { access_token: 'new-access', refresh_token: 'new-refresh', expires_at: new Date(Date.now() + 7200000) } };
    } };
  });
  mock.method(Connection, 'updateOne', async (filter, update) => {
    assert.equal(filter.refresh_claim, connection.refresh_claim);
    Object.assign(connection, update.$set);
    return { matchedCount: 1 };
  });
  assert.deepEqual(await Promise.all([oauth.getAccessToken(), oauth.getAccessToken()]), ['new-access', 'new-access']);
  assert.equal(refreshes, 1);
  assert.equal(connection.refresh_claim, null);
  assert.ok(!connection.token.includes('new-refresh'));
  assert.equal(await oauth.getAccessToken(), 'new-access');
});

test('an ambiguous refresh failure remains claimed and requires reconnection', async () => {
  setup();
  let pending;
  mock.method(State, 'create', async value => { pending = value; });
  const state = new URL(await oauth.beginAuthorization()).searchParams.get('state');
  mock.method(State, 'findOneAndDelete', () => ({ lean: async () => pending }));
  mock.method(AuthorizationCode.prototype, 'getToken', async () => ({
    token: { access_token: 'old-access', refresh_token: 'old-refresh', expires_at: new Date(Date.now() - 1000) }
  }));
  mock.method(axios, 'get', async () => ({ data: { data: { id: '123', username: 'thereplay_app' } } }));
  let connection;
  mock.method(Connection, 'findOneAndUpdate', (...args) => {
    if (args[2].upsert) {
      connection = { ...args[1].$set };
      return Promise.resolve(connection);
    }
    connection.refresh_claim = args[1].$set.refresh_claim;
    return { lean: async () => connection };
  });
  await oauth.finishAuthorization(state, 'code');
  mock.method(Connection, 'findById', () => ({ lean: async () => ({ ...connection }) }));
  mock.method(AuthorizationCode.prototype, 'createToken', () => ({
    refresh: async () => { throw new Error('timeout'); }
  }));
  await assert.rejects(oauth.getAccessToken(), /reconnect/);
  assert.ok(connection.refresh_claim);
  assert.equal((await oauth.connectionStatus()).needs_reconnection, true);
});
