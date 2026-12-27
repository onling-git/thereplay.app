import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serveSitemap } from './sitemapProxy.mjs';

const context = (path, method = 'GET', hostname = 'thereplay.app', env = {}) => ({
  request: new Request(`https://${hostname}${path}`, { method }),
  env, next: () => new Response('SPA')
});
const xml = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';

test('all five public endpoints proxy backend XML instead of SPA HTML', async () => {
  for (const path of ['/sitemap.xml', ...['teams', 'matches', 'reports', 'pages'].map(type => `/sitemaps/${type}.xml`)]) {
    const response = await serveSitemap(context(path), async (url, options) => {
      assert.equal(url, `https://virtuous-exploration-production.up.railway.app/api${path}`);
      assert.equal(options.headers.Accept, 'application/xml');
      return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), xml);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  }
});

test('HEAD returns no body, configured API bases work and previews stay noindex', async () => {
  const response = await serveSitemap(context('/sitemap.xml', 'HEAD', 'preview.pages.dev', {
    API_BASE: 'https://backend.example/'
  }), async url => {
    assert.equal(url, 'https://backend.example/api/sitemap.xml');
    return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
  });
  assert.equal(await response.text(), '');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});

test('environment-specific API bases take priority for sitemap requests', async () => {
  const env = {
    PRODUCTION_API_BASE: 'https://production-api.example',
    STAGING_API_BASE: 'https://staging-api.example',
    API_BASE: 'https://fallback-api.example',
  };
  for (const [hostname, base] of [
    ['thereplay.app', env.PRODUCTION_API_BASE],
    ['preview.pages.dev', env.STAGING_API_BASE],
  ]) {
    const response = await serveSitemap(context('/sitemaps/matches.xml', 'GET', hostname, env), async url => {
      assert.equal(url, `${base}/api/sitemaps/matches.xml`);
      return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
    });
    assert.equal(response.status, 200);
  }
});

test('unknown names return 404 without fetching, unrelated and write requests pass through', async () => {
  const never = () => { throw new Error('Should not fetch'); };
  assert.equal((await serveSitemap(context('/sitemaps/unknown.xml'), never)).status, 404);
  assert.equal(await (await serveSitemap(context('/news'), never)).text(), 'SPA');
  assert.equal(await (await serveSitemap(context('/sitemap.xml', 'POST'), never)).text(), 'SPA');
});

test('upstream failures and non-XML responses fail explicitly and are not cached', async t => {
  const logger = t.mock.method(console, 'error', () => {});
  for (const upstream of [
    async () => new Response('unavailable', { status: 503 }),
    async () => new Response('<html>SPA</html>', { headers: { 'Content-Type': 'text/html' } }),
    async () => { throw new Error('timeout'); }
  ]) {
    const response = await serveSitemap(context('/sitemap.xml'), upstream);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(logger.mock.calls.length, 3);
});

test('real Pages middleware serves sitemaps and production allows crawling without noindex', async t => {
  const { readFile } = await import('node:fs/promises');
  const { onRequest } = await import('../functions/_middleware.js');
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(xml, { headers: { 'Content-Type': 'application/xml' } }));
  const response = await onRequest(context('/sitemap.xml'));
  assert.equal(await response.text(), xml);
  assert.equal(response.headers.get('x-robots-tag'), null);
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.equal((robots.match(/^Sitemap:/gm) || []).length, 1);
  assert.match(robots, /Sitemap: https:\/\/thereplay.app\/sitemap.xml/);
  assert.match(robots, /Allow: \//);
  assert.doesNotMatch(robots, /Disallow:|Noindex:/i);
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /noindex|nofollow/);
});

test('Pages middleware protects preview HTML and robots without blocking production', async () => {
  const { onRequest } = await import('../functions/_middleware.js');
  for (const hostname of ['thereplay.app', 'www.thereplay.app', 'staging.thereplay.app', 'preview.pages.dev']) {
    const production = ['thereplay.app', 'www.thereplay.app'].includes(hostname);
    const page = await onRequest(context('/', 'GET', hostname));
    assert.equal(page.headers.get('x-robots-tag'), production ? null : 'noindex, nofollow');
    assert.equal(await page.text(), 'SPA');
    for (const method of ['GET', 'HEAD']) {
      const requestContext = context('/robots.txt', method, hostname);
      requestContext.next = () => new Response(method === 'HEAD' ? null : 'User-agent: *\nAllow: /\n');
      const response = await onRequest(requestContext);
      assert.equal(response.headers.get('x-robots-tag'), production ? null : 'noindex, nofollow');
      const body = await response.text();
      if (method === 'HEAD') assert.equal(body, '');
      else assert.match(body, production ? /Allow: \// : /Disallow: \//);
    }
  }
});

test('testing-mode runtime tags never block the production domains', async t => {
  const { addNoIndexMetaTags } = await import('../src/utils/testingMode.js');
  const previous = process.env.REACT_APP_TESTING_MODE;
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  process.env.REACT_APP_TESTING_MODE = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.REACT_APP_TESTING_MODE;
    else process.env.REACT_APP_TESTING_MODE = previous;
    for (const [key, descriptor] of [['document', previousDocument], ['window', previousWindow]]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const tags = [];
  globalThis.document = {
    createElement: () => ({}), head: { appendChild: tag => tags.push(tag) }
  };
  globalThis.window = { location: { hostname: 'thereplay.app' } };
  for (const hostname of ['thereplay.app', 'www.thereplay.app']) {
    window.location.hostname = hostname;
    addNoIndexMetaTags();
    assert.equal(tags.length, 0);
  }
  window.location.hostname = 'staging.thereplay.app';
  addNoIndexMetaTags();
  assert.deepEqual(tags.map(tag => tag.name), ['robots', 'googlebot']);
  assert.ok(tags.every(tag => tag.content.includes('noindex')));
});
