import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { renderReportMatchHtml } from './reportMatchHtml.mjs';

const context = path => ({
  request: new Request(`https://thereplay.app${path}`),
  env: { API_BASE: 'https://api.example.com/' },
  next: async () => new Response(
    '<html><head><link rel="canonical" href="https://old.example/"><meta property="og:url" content="https://old.example/"></head><body><div id="root"></div></body></html>',
    { headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex', etag: 'old' } }
  ),
});

test('report initial HTML has one self-canonical and matching Open Graph URL', async () => {
  for (const team of ['southampton', 'portsmouth']) {
    const fetchReport = mock.fn(async () => Response.json({ match_id: 123, report: { headline: 'Report' } }));
    const response = await renderReportMatchHtml(context(`/${team}/match/123/report?source=test`), fetchReport);
    const html = await response.text();
    const canonical = `https://thereplay.app/${team}/match/123/report`;
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
    assert.equal((html.match(/property="og:url"/g) || []).length, 1);
    assert.ok(html.includes(`href="${canonical}"`));
    assert.ok(html.includes(`content="${canonical}"`));
    assert.equal(fetchReport.mock.calls[0].arguments[0], `https://api.example.com/api/${team}/match/123/report`);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('etag'), null);
  }
});

test('missing or unavailable reports do not become successful HTML pages', async t => {
  t.mock.method(console, 'error', () => {});
  for (const [status, expected] of [[404, 404], [500, 503]]) {
    const response = await renderReportMatchHtml(context('/southampton/match/123/report'),
      async () => new Response('Error', { status }));
    assert.equal(response.status, expected);
  }
  const invalid = await renderReportMatchHtml(context('/southampton/match/123/report'),
    async () => Response.json({ match_id: 999, report: {} }));
  assert.equal(invalid.status, 503);
});

test('bare and live routes do not request reports', async () => {
  const fetchReport = mock.fn();
  for (const path of ['/southampton/match/123', '/southampton/match/123/live']) {
    assert.equal((await renderReportMatchHtml(context(path), fetchReport)).status, 200);
  }
  assert.equal(fetchReport.mock.calls.length, 0);
});

test('Pages middleware serves report metadata and preserves preview noindex', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ match_id: 123, report: 'Report text' }));
  const { onRequest } = await import('../functions/_middleware.js');
  const ctx = context('/southampton/match/123/report');
  ctx.request = new Request('https://preview.pages.dev/southampton/match/123/report');
  const response = await onRequest(ctx);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await response.text(), /https:\/\/thereplay\.app\/southampton\/match\/123\/report/);
});
