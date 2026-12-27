import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagesApiBase } from './pagesApiBase.mjs';
import { renderPageMetadata } from './metadataHtml.mjs';
import { renderNewsHtml } from './newsHtml.mjs';
import { renderReportMatchHtml } from './reportMatchHtml.mjs';

test('environment-specific and fallback API base precedence', () => {
  const env = {
    PRODUCTION_API_BASE: 'https://production.example',
    STAGING_API_BASE: 'https://staging.example',
    API_BASE: 'https://shared.example',
    REACT_APP_API_BASE: 'https://react.example',
  };
  assert.equal(pagesApiBase(env, true), env.PRODUCTION_API_BASE);
  assert.equal(pagesApiBase(env, false), env.STAGING_API_BASE);
  assert.equal(pagesApiBase({ API_BASE: env.API_BASE, REACT_APP_API_BASE: env.REACT_APP_API_BASE }, false), env.API_BASE);
  assert.equal(pagesApiBase({ REACT_APP_API_BASE: env.REACT_APP_API_BASE }, true), env.REACT_APP_API_BASE);
  assert.equal(pagesApiBase({}, true), 'https://virtuous-exploration-production.up.railway.app');
  assert.equal(pagesApiBase({}, false), 'https://virtuous-exploration-staging.up.railway.app');
});

test('metadata, news and report rendering use the matching environment API', async () => {
  const env = {
    PRODUCTION_API_BASE: 'https://production.example',
    STAGING_API_BASE: 'https://staging.example',
    API_BASE: 'https://shared.example',
  };
  for (const [host, base] of [['thereplay.app', env.PRODUCTION_API_BASE], ['preview.pages.dev', env.STAGING_API_BASE]]) {
    const ctx = path => ({
      request: new Request(`https://${host}${path}`), env,
      next: async () => new Response('<html><head></head><body><div id="root"></div></body></html>', {
        headers: { 'content-type': 'text/html' },
      }),
    });
    const metadata = await renderPageMetadata(ctx('/southampton'), async url => {
      assert.equal(url, `${base}/api/teams/coverage`);
      return Response.json({ teams: [{ slug: 'southampton', name: 'Southampton' }] });
    });
    assert.equal(metadata.status, 200);
    const news = await renderNewsHtml(ctx('/news'), async url => {
      assert.equal(url, `${base}/api/news?limit=20`);
      return Response.json([]);
    });
    assert.equal(news.status, 200);
    const report = await renderReportMatchHtml(ctx('/southampton/match/123/report'), async url => {
      assert.equal(url, `${base}/api/southampton/match/123/report`);
      return Response.json({ match_id: 123, report: { headline: 'Report' } });
    });
    assert.equal(report.status, 200);
  }
});
