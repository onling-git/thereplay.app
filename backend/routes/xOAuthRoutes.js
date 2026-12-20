const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, restrictTo } = require('../middleware/auth');
const oauth = require('../services/xOAuth');

const router = express.Router();
const limit = rateLimit({ windowMs: 60_000, max: 10 });
const safeErrors = new Set([
  'X OAuth configuration is incomplete',
  'X OAuth redirect URI must be an HTTPS callback URL',
  'X OAuth encryption key must be 32 bytes encoded as base64',
  'Invalid expected X username',
  'Disable simple-oauth2 client debug logging before using X OAuth',
  'X authorization has expired or was already used',
  'X did not return a usable access token and refresh token',
  'X did not grant the required permissions',
  'Authorized X account does not match the configured account'
]);

function logFailure(action, error) {
  const detail = safeErrors.has(error.message) ? error.message : `${error.name} (provider or database error)`;
  console.error(`[x-oauth] ${action}: ${detail}`);
}

router.get('/status', protect, restrictTo('super_admin'), async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json(await oauth.connectionStatus());
  } catch (error) {
    logFailure('Could not load connection status', error);
    res.status(500).json({ error: 'Could not load X connection status' });
  }
});

router.post('/authorize', protect, restrictTo('super_admin'), limit, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ url: await oauth.beginAuthorization() });
  } catch (error) {
    logFailure('Could not start authorization', error);
    res.status(500).json({ error: 'Could not start X authorization; check server configuration' });
  }
});

router.get('/callback', limit, async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
  try {
    if (req.query.error) throw new Error('X authorization was declined');
    await oauth.finishAuthorization(req.query.state, req.query.code);
    res.type('text').send('X account connected. You may close this page. Automatic publishing remains separately controlled.');
  } catch (error) {
    logFailure('Authorization failed', error);
    res.status(400).type('text').send('X authorization failed. Return to the admin panel and try again.');
  }
});

module.exports = router;
