const crypto = require('crypto');
const axios = require('axios');
const { AuthorizationCode } = require('simple-oauth2');
const XOAuthState = require('../models/XOAuthState');
const XOAuthConnection = require('../models/XOAuthConnection');

const CONNECTION_ID = 'report-publisher';
const SCOPES = 'tweet.read tweet.write users.read offline.access';

function config() {
  const { X_OAUTH_CLIENT_ID: id, X_OAUTH_CLIENT_SECRET: secret,
    X_OAUTH_REDIRECT_URI: redirectUri, X_OAUTH_ENCRYPTION_KEY: encodedKey,
    X_OAUTH_EXPECTED_USERNAME: username } = process.env;
  if (!id || !secret || !redirectUri || !encodedKey || !username) {
    throw new Error('X OAuth configuration is incomplete');
  }
  if (['simple-oauth2:client', 'simple-oauth2:request-options'].some(namespace => require('debug').enabled(namespace))) {
    throw new Error('Disable simple-oauth2 client debug logging before using X OAuth');
  }
  const uri = new URL(redirectUri);
  if (uri.protocol !== 'https:' || uri.username || uri.password || uri.search || uri.hash ||
      uri.pathname !== '/api/x-oauth/callback') {
    throw new Error('X OAuth redirect URI must be an HTTPS callback URL');
  }
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encodedKey) {
    throw new Error('X OAuth encryption key must be 32 bytes encoded as base64');
  }
  if (!/^[A-Za-z0-9_]{1,15}$/.test(username)) throw new Error('Invalid expected X username');
  const client = new AuthorizationCode({
    client: { id, secret },
    auth: { tokenHost: 'https://api.x.com', tokenPath: '/2/oauth2/token',
      authorizeHost: 'https://x.com', authorizePath: '/i/oauth2/authorize' },
    http: { timeout: 10000 }
  });
  return { client, redirectUri, key, username: username.toLowerCase() };
}

function seal(value, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64')).join('.');
}

function unseal(value, key) {
  const parts = String(value).split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted X OAuth data');
  const [iv, tag, body] = parts.map(part => Buffer.from(part, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'));
}

function tokenData(token) {
  const value = token.token;
  const expiresAt = new Date(value.expires_at);
  if (!value.access_token || !value.refresh_token || !Number.isFinite(expiresAt.getTime())) {
    throw new Error('X did not return a usable access token and refresh token');
  }
  if (value.scope && !SCOPES.split(' ').every(scope => String(value.scope).split(/\s+/).includes(scope))) {
    throw new Error('X did not grant the required permissions');
  }
  return { access_token: value.access_token, refresh_token: value.refresh_token, expires_at: expiresAt };
}

async function beginAuthorization() {
  const { client, redirectUri, key } = config();
  const state = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  await XOAuthState.create({
    _id: crypto.createHash('sha256').update(state).digest('hex'),
    verifier: seal(verifier, key), expires_at: new Date(Date.now() + 10 * 60 * 1000)
  });
  return client.authorizeURL({
    redirect_uri: redirectUri, scope: SCOPES, state,
    code_challenge: challenge, code_challenge_method: 'S256'
  });
}

async function finishAuthorization(state, code) {
  const { client, redirectUri, key, username } = config();
  if (typeof state !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(state) ||
      typeof code !== 'string' || !code || code.length > 4096) {
    throw new Error('Invalid X authorization response');
  }
  const pending = await XOAuthState.findOneAndDelete({
    _id: crypto.createHash('sha256').update(state).digest('hex'),
    expires_at: { $gt: new Date() }
  }).lean();
  if (!pending) throw new Error('X authorization has expired or was already used');
  const verifier = unseal(pending.verifier, key);
  const token = tokenData(await client.getToken({ code, redirect_uri: redirectUri, code_verifier: verifier }));
  const response = await axios.get('https://api.x.com/2/users/me', {
    headers: { Authorization: `Bearer ${token.access_token}` }, timeout: 10000
  });
  const account = response.data?.data;
  if (!account?.id || String(account.username || '').toLowerCase() !== username) {
    throw new Error('Authorized X account does not match the configured account');
  }
  await XOAuthConnection.findOneAndUpdate({ _id: CONNECTION_ID }, {
    $set: { account_id: String(account.id), username: account.username,
      token: seal(token, key), expires_at: token.expires_at, refresh_claim: null }
  }, { upsert: true, new: true });
  return account.username;
}

async function getAccessToken(retry = 0) {
  const { client, key, username } = config();
  let connection;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    connection = await XOAuthConnection.findById(CONNECTION_ID).lean();
    if (!connection || connection.username.toLowerCase() !== username) throw new Error('X account is not connected');
    if (!connection.refresh_claim) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (connection.refresh_claim) throw new Error('X token refresh requires reconciliation or reconnection');
  const token = unseal(connection.token, key);
  if (new Date(connection.expires_at).getTime() > Date.now() + 120000) return token.access_token;
  const claim = crypto.randomUUID();
  const claimed = await XOAuthConnection.findOneAndUpdate({
    _id: CONNECTION_ID, token: connection.token, refresh_claim: null
  }, { $set: { refresh_claim: claim } }, { new: true }).lean();
  if (!claimed) {
    if (retry >= 2) throw new Error('X connection changed repeatedly during token refresh');
    return getAccessToken(retry + 1);
  }
  let refreshed;
  try {
    refreshed = tokenData(await client.createToken(token).refresh());
  } catch (error) {
    console.error('[x-oauth] Token refresh failed; reconnection is required.');
    throw new Error('X token refresh failed; reconnect the account');
  }
  const saved = await XOAuthConnection.updateOne({ _id: CONNECTION_ID, refresh_claim: claim }, {
    $set: { token: seal(refreshed, key), expires_at: refreshed.expires_at, refresh_claim: null }
  });
  if (saved.matchedCount !== 1) throw new Error('X connection changed during token refresh');
  return refreshed.access_token;
}

async function connectionStatus() {
  const { username } = config();
  const connection = await XOAuthConnection.findById(CONNECTION_ID).lean();
  return connection ? { connected: true, username: connection.username,
    expires_at: connection.expires_at,
    needs_reconnection: Boolean(connection.refresh_claim) || connection.username.toLowerCase() !== username } : { connected: false };
}

module.exports = { beginAuthorization, finishAuthorization, getAccessToken, connectionStatus };
