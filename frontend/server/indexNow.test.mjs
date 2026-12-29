import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/_middleware.js';

const request = (url, env, method = 'GET') => onRequest({
  request: new Request(url, { method }), env,
  next: async () => new Response('fallback'),
});

test('serves the configured IndexNow key only on the canonical production host', async () => {
  const env = { INDEXNOW_KEY: 'valid-test-key' };
  const response = await request('https://thereplay.app/indexnow-key.txt', env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), env.INDEXNOW_KEY);
  assert.match(response.headers.get('content-type'), /text\/plain/);
  assert.equal(await (await request('https://thereplay.app/indexnow-key.txt', env, 'HEAD')).text(), '');
  const preview = await request('https://staging.thereplay-app.pages.dev/indexnow-key.txt', env);
  assert.equal(preview.status, 404);
  assert.equal(preview.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await request('https://thereplay.app/indexnow-key.txt', {})).status, 404);
});

test('rejects a malformed key rather than publishing it', async t => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await request('https://thereplay.app/indexnow-key.txt', { INDEXNOW_KEY: 'invalid key' })).status, 503);
});
