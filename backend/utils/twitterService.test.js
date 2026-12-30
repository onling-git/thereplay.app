const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

function load(t, key) {
  const before = process.env;
  process.env = { ...before, TWITTERAPI_KEY: 'legacy', BLIPBIRD_API_KEY: key };
  const path = require.resolve('./twitterService');
  delete require.cache[path];
  t.after(() => {
    process.env = before;
    delete require.cache[path];
  });
  return require(path).forFeed();
}

test('team hashtag search keeps the query and next cursor on the selected host', async t => {
  const service = load(t, ' new-key ');
  const get = t.mock.method(axios, 'get', async () => ({
    data: { tweets: [{ id: '123' }], has_next_page: true, next_cursor: 'page-2' }
  }));
  assert.equal(service.source, 'blipbird');
  assert.equal(require('./twitterService').apiKey, 'legacy');
  assert.equal(require('./twitterService').source, 'twitterapi.io');
  const result = await service.searchByHashtag('SaintsFC', { cursor: 'page-1' });
  const [url, options] = get.mock.calls[0].arguments;
  assert.equal(url, 'https://api.blipbird.com/twitter/tweet/advanced_search');
  assert.equal(options.headers['X-API-Key'], 'new-key');
  assert.equal(options.maxRedirects, 0);
  assert.deepEqual(options.params, { query: '#SaintsFC', queryType: 'Latest', cursor: 'page-1' });
  assert.equal(result.nextCursor, 'page-2');
  assert.equal(result.hasNextPage, true);
  assert.equal(result.tweets[0].id, '123');
});

test('profile lookup uses the supported info route and strips @', async t => {
  const service = load(t, 'new-key');
  const get = t.mock.method(axios, 'get', async () => ({ data: { data: { id: '42' } } }));
  const result = await service.getUserInfo('@club');
  assert.equal(result.data.id, '42');
  const [url, options] = get.mock.calls[0].arguments;
  assert.equal(url, 'https://api.blipbird.com/twitter/user/info');
  assert.equal(options.params.userName, 'club');
});

test('a blank opt-in leaves the existing host and key paired', async t => {
  const service = load(t, ' ');
  const get = t.mock.method(axios, 'get', async () => ({ data: { tweets: [] } }));
  await service.searchTweets('club');
  const [url, options] = get.mock.calls[0].arguments;
  assert.equal(url, 'https://api.twitterapi.io/twitter/tweet/advanced_search');
  assert.equal(options.headers['X-API-Key'], 'legacy');
});

test('a provider error cannot turn into a successful empty page or a second billable call', async t => {
  const service = load(t, 'new-key');
  t.mock.method(console, 'error', () => {});
  const get = t.mock.method(axios, 'get', async () => ({ data: { status: 'error', msg: 'quota' } }));
  await assert.rejects(service.searchTeamTweets({ twitter: { hashtag: 'club' } }), /quota/);
  assert.equal(get.mock.callCount(), 1);
});
