import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { injectPageMetadata, renderPageMetadata } from './metadataHtml.mjs';
import { HOME_METADATA, liveMetadata, reportMetadata, teamMetadata } from '../src/utils/pageMetadata.mjs';
import { renderLiveMatchHtml } from './liveMatchHtml.mjs';
import { renderReportMatchHtml } from './reportMatchHtml.mjs';

const template = '<html><head><title>Old</title><meta name="description" content="old"><meta property="og:title" content="old"><meta name="twitter:title" content="old"></head><body></body></html>';
const context = path => ({
  request: new Request(`https://thereplay.app${path}`),
  env: { API_BASE: 'https://api.example.com' },
  next: async () => new Response(template, { headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } }),
});

test('builders produce consistent match titles, truthful scores and full sentences', () => {
  assert.equal(liveMetadata('Southampton', 'Portsmouth', 'Southampton').title,
    'Southampton: Southampton vs Portsmouth coverage | The Replay');
  const data = { home_team: 'Southampton', away_team: 'Portsmouth', home_score: 2, away_score: 1,
    report: { generated: { headline: 'A late winner', summary_paragraphs: ['The hosts scored late. Another sentence.'] } } };
  assert.deepEqual(reportMetadata(data), {
    title: 'A late winner | The Replay', description: 'Southampton 2–1 Portsmouth: The hosts scored late.',
    keywords: ['Southampton vs Portsmouth match report'],
  });
  assert.match(reportMetadata({ ...data, home_score: null }).description, /^Southampton vs Portsmouth:/);
  assert.match(reportMetadata({ ...data, report: 'An incomplete sentence' }).description, /Read the Southampton vs Portsmouth match report/);
  assert.equal(teamMetadata('Newcastle United').title, 'Newcastle United fixtures, results, table & news | The Replay');
});

test('keywords follow page type and omit unknown leagues', () => {
  assert.deepEqual(teamMetadata('Southampton', 'hub', 'Championship').keywords, ['Southampton hub', 'Championship']);
  assert.deepEqual(teamMetadata('Southampton', 'news', 'Championship').keywords, ['Southampton news', 'Championship news']);
  assert.deepEqual(teamMetadata('Southampton', 'hub').keywords, ['Southampton hub']);
  assert.deepEqual(liveMetadata('Southampton', 'Portsmouth', 'Southampton', 'FA Cup').keywords,
    ['Southampton vs Portsmouth', 'Southampton vs Portsmouth live score', 'FA Cup']);
  assert.deepEqual(reportMetadata({ home_team: 'Southampton', away_team: 'Portsmouth', competition_name: 'FA Cup' }).keywords,
    ['Southampton vs Portsmouth match report', 'FA Cup match report']);
});

test('initial metadata replaces stale keywords and removes them where not needed', () => {
  const html = '<head><meta name="keywords" content="old"><meta name="keywords" content="duplicate"></head>';
  const updated = injectPageMetadata(html, { title: 'Title', description: 'Description', keywords: ['A & B', 'News'] });
  assert.equal((updated.match(/name="keywords"/g) || []).length, 1);
  assert.match(updated, /content="A &amp; B, News"/);
  assert.doesNotMatch(injectPageMetadata(html, { title: 'Title', description: 'Description' }), /name="keywords"/);
});

test('initial team, live and report keywords use the matching authoritative competition', async () => {
  const fetchTeam = async () => Response.json({ teams: [{ slug: 'southampton', name: 'Southampton', current_league: 'Championship' }] });
  for (const [path, expected] of [['/southampton', 'Southampton hub, Championship'], ['/southampton/news', 'Southampton news, Championship news']]) {
    const response = await renderPageMetadata(context(path), fetchTeam);
    assert.ok((await response.text()).includes(`name="keywords" content="${expected}"`));
  }
  const matchUrl = 'https://thereplay.app/southampton/match/123/live';
  const graph = { '@graph': [{ '@type': 'SportsEvent',
    homeTeam: { name: 'Southampton', '@id': 'https://thereplay.app/southampton/' }, awayTeam: { name: 'Portsmouth' } }] };
  const live = await renderLiveMatchHtml(context('/southampton/match/123/live'),
    async () => Response.json({ graph, matchUrl, competition_name: 'FA Cup' }));
  assert.match(await live.text(), /name="keywords" content="Southampton vs Portsmouth, Southampton vs Portsmouth live score, FA Cup"/);
  const report = await renderReportMatchHtml(context('/southampton/match/123/report'),
    async () => Response.json({ match_id: 123, home_team: 'Southampton', away_team: 'Portsmouth', competition_name: 'FA Cup', report: 'Report' }));
  assert.match(await report.text(), /name="keywords" content="Southampton vs Portsmouth match report, FA Cup match report"/);
});

test('replacement escapes markup and leaves one copy of each title and description', () => {
  const html = injectPageMetadata(template, { title: '<Club> & Co', description: '"News"' });
  assert.match(html, /<title>&lt;Club&gt; &amp; Co<\/title>/);
  for (const tag of ['<title', 'name="description"', 'property="og:title"', 'name="twitter:title"']) {
    assert.equal(html.split(tag).length - 1, 1);
  }
  assert.match(html, /&quot;News&quot;/);
});

test('home, hub and team news initial HTML use correct metadata and safe URLs', async () => {
  const fetchTeam = mock.fn(async () => Response.json({ teams: [{ slug: 'newcastle-united', name: 'Newcastle United' }] }));
  for (const [path, title] of [
    ['/', HOME_METADATA.title], ['/newcastle-united', 'Newcastle United fixtures, results, table &amp; news | The Replay'],
    ['/newcastle-united/news?x=1', 'Newcastle United News | The Replay'],
  ]) {
    const response = await renderPageMetadata(context(path), fetchTeam);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes(`<title>${title}</title>`));
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.ok(!html.includes('?x=1'));
  }
  assert.equal(fetchTeam.mock.calls.length, 2);
  assert.equal(fetchTeam.mock.calls[0].arguments[0], 'https://api.example.com/api/teams/coverage');
});

test('team metadata errors are not indexed as successful generic pages', async t => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await renderPageMetadata(context('/missing'), async () => new Response('', { status: 404 }))).status, 404);
  assert.equal((await renderPageMetadata(context('/missing'), async () => Response.json({ teams: [] }))).status, 404);
  assert.equal((await renderPageMetadata(context('/team'), async () => { throw new Error('offline'); })).status, 503);
});

test('league and community pages use authoritative names and escape discussion titles', async () => {
  const fetchData = mock.fn(async url => {
    if (url.endsWith('/api/leagues')) return Response.json([{ id: 8, name: 'Premier League' }]);
    if (url.endsWith('/api/teams/coverage')) return Response.json({ teams: [{ slug: 'arsenal', name: 'Arsenal' }] });
    return Response.json({ data: { discussion: { title: 'A <great> win' } } });
  });

  const league = await renderPageMetadata(context('/league/8/fixtures'), fetchData);
  assert.match(await league.text(), /<title>Premier League Fixtures \| The Replay<\/title>/);
  const community = await renderPageMetadata(context('/arsenal/community'), fetchData);
  assert.match(await community.text(), /<title>Arsenal Community \| The Replay<\/title>/);
  const discussion = await renderPageMetadata(context('/arsenal/community/123'), fetchData);
  assert.match(await discussion.text(), /<title>A &lt;great&gt; win \| Arsenal Community \| The Replay<\/title>/);
});

test('requested routes have a single self-canonical and followed fixtures is noindex', async () => {
  const fetchData = async url => {
    if (url.endsWith('/api/teams/coverage')) return Response.json({ teams: [{ slug: 'arsenal', name: 'Arsenal' }] });
    if (url.endsWith('/api/leagues')) return Response.json([{ id: 8, name: 'Premier League' }]);
    return Response.json({ data: { discussion: { title: 'Discussion' } } });
  };
  for (const path of ['/arsenal', '/arsenal/community', '/arsenal/community/123',
    '/fixtures', '/league/8/fixtures', '/followed-fixtures']) {
    const response = await renderPageMetadata(context(`${path}?source=test`), fetchData);
    const html = await response.text();
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1, path);
    assert.ok(html.includes(`href="https://thereplay.app${path}"`), path);
    if (path === '/followed-fixtures') {
      assert.match(response.headers.get('x-robots-tag'), /noindex/);
      assert.match(html, /data-followed-fixtures-robots content="noindex"/);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
  }
});

test('followed fixtures preserves existing robots directives and protects HEAD responses', async () => {
  const ctx = context('/followed-fixtures');
  ctx.next = async () => new Response(template, { headers: { 'content-type': 'text/html', 'x-robots-tag': 'nofollow' } });
  const response = await renderPageMetadata(ctx);
  assert.equal(response.headers.get('x-robots-tag'), 'nofollow, noindex');
  const { onRequest } = await import('../functions/_middleware.js');
  ctx.request = new Request('https://thereplay.app/followed-fixtures', { method: 'HEAD' });
  const head = await onRequest(ctx);
  assert.equal(head.headers.get('x-robots-tag'), 'nofollow, noindex');
  assert.equal(head.headers.get('cache-control'), 'private, no-store');
});

test('initial live HTML matches for either perspective, and report metadata uses its headline', async () => {
  const matchUrl = 'https://thereplay.app/southampton/match/123/live';
  const graph = { '@graph': [{ '@type': 'SportsEvent',
    homeTeam: { name: 'Southampton', '@id': 'https://thereplay.app/southampton/' },
    awayTeam: { name: 'Portsmouth', '@id': 'https://thereplay.app/portsmouth/' } }] };
  for (const slug of ['southampton', 'portsmouth']) {
    const response = await renderLiveMatchHtml(context(`/${slug}/match/123/live`), async () => Response.json({ graph, matchUrl }));
    const html = await response.text();
    assert.match(html, /<title>Southampton: Southampton vs Portsmouth coverage \| The Replay<\/title>/);
    assert.equal((html.match(/property="og:url"/g) || []).length, 1);
  }
  const awayUrl = 'https://thereplay.app/portsmouth/match/123/live';
  delete graph['@graph'][0].homeTeam['@id'];
  const awayResponse = await renderLiveMatchHtml(context('/portsmouth/match/123/live'),
    async () => Response.json({ graph, matchUrl: awayUrl }));
  assert.match(await awayResponse.text(), /<title>Portsmouth: Southampton vs Portsmouth coverage \| The Replay<\/title>/);
  const response = await renderReportMatchHtml(context('/portsmouth/match/123/report'), async () => Response.json({
    match_id: 123, home_team: 'Southampton', away_team: 'Portsmouth',
    report: { generated: { headline: 'Away & proud', summary_paragraphs: ['A close match.'] } },
  }));
  const html = await response.text();
  assert.match(html, /<title>Away &amp; proud \| The Replay<\/title>/);
  assert.match(html, /Southampton vs Portsmouth: A close match\./);
});
