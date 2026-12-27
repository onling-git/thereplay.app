import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { renderLiveMatchHtml } from './liveMatchHtml.mjs';

const matchUrl = 'https://thereplay.app/southampton/match/19729063/live';
const graph = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'SportsEvent', '@id': `${matchUrl}#event`, name: '</script><script>test</script>' },
] };
const context = (path) => ({
  request: new Request(`https://thereplay.app${path}`), env: {},
  next: async () => new Response('<html><head><title>Match</title></head><body></body></html>', {
    headers: { 'content-type': 'text/html', 'X-Robots-Tag': 'noindex', etag: 'old', 'content-encoding': 'gzip' },
  }),
});

test('live paths render the canonical server graph in initial HTML', async () => {
  for (const path of ['/southampton/match/19729063/live', '/portsmouth/match/19729063/live']) {
    const fetchSchema = mock.fn(async () => Response.json({ graph, matchUrl }));
    const response = await renderLiveMatchHtml(context(path), fetchSchema);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(`href="${matchUrl}"`));
    assert.ok(html.includes(`property="og:url" data-live-match-og content="${matchUrl}"`));
    assert.ok(html.includes('type="application/ld+json"'));
    assert.ok(!html.includes('</script><script>test'));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('etag'), null);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.match(fetchSchema.mock.calls[0].arguments[0], /\/schema$/);
  }
});

test('other routes do not request match schema', async () => {
  const fetchSchema = mock.fn();
  for (const path of ['/southampton', '/southampton/match/19729063', '/southampton/match/19729063/report', '/static/main.js']) {
    const response = await renderLiveMatchHtml(context(path), fetchSchema);
    assert.equal(response.status, 200);
  }
  assert.equal(fetchSchema.mock.calls.length, 0);
});

test('replaces stale canonical and Open Graph tags in the initial HTML', async () => {
  const ctx = context('/southampton/match/19729063/live');
  ctx.next = async () => new Response('<html><head><link rel="canonical" href="https://old.example/"><meta property="og:url" content="https://old.example/"></head></html>', {
    headers: { 'content-type': 'text/html' },
  });
  const response = await renderLiveMatchHtml(ctx, async () => Response.json({ graph, matchUrl }));
  const html = await response.text();
  assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
  assert.equal((html.match(/property="og:url"/g) || []).length, 1);
  assert.ok(!html.includes('old.example'));
});

test('uses the configured Pages API base for server requests', async () => {
  const ctx = context('/southampton/match/19729063/live');
  ctx.env.API_BASE = 'https://api.example.com/';
  const fetchSchema = mock.fn(async () => Response.json({ graph, matchUrl }));
  await renderLiveMatchHtml(ctx, fetchSchema);
  assert.equal(fetchSchema.mock.calls[0].arguments[0], 'https://api.example.com/api/southampton/match/19729063/schema');
});

test('uses the environment-specific API override for live metadata', async () => {
  const ctx = context('/southampton/match/19729063/live');
  ctx.env = { API_BASE: 'https://fallback.example', PRODUCTION_API_BASE: 'https://production.example', STAGING_API_BASE: 'https://staging.example' };
  const fetchSchema = mock.fn(async () => Response.json({ graph, matchUrl }));
  await renderLiveMatchHtml(ctx, fetchSchema);
  assert.match(fetchSchema.mock.calls[0].arguments[0], /^https:\/\/production\.example\//);
  ctx.request = new Request('https://preview.pages.dev/southampton/match/19729063/live');
  await renderLiveMatchHtml(ctx, fetchSchema);
  assert.match(fetchSchema.mock.calls[1].arguments[0], /^https:\/\/staging\.example\//);
});

test('missing matches and server failures are not returned as successful match pages', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const [upstream, expected] of [[404, 404], [500, 503]]) {
    const response = await renderLiveMatchHtml(context('/southampton/match/19729063/live'),
      async () => new Response('Failure', { status: upstream }));
    assert.equal(response.status, expected);
  }
  const invalid = await renderLiveMatchHtml(context('/southampton/match/19729063/live'),
    async () => Response.json({ schema: 'old schema' }));
  assert.equal(invalid.status, 503);
  for (const badUrl of [
    'https://thereplay.app/southampton/match/19729063',
    'https://thereplay.app/southampton/match/19729064/live',
    `${matchUrl}?source=test`,
  ]) {
    const result = await renderLiveMatchHtml(context('/southampton/match/19729063/live'),
      async () => Response.json({ graph, matchUrl: badUrl }));
    assert.equal(result.status, 503);
  }
});
