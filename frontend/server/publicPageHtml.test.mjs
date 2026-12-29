import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { renderPublicPageHtml } from './publicPageHtml.mjs';
import { onRequest } from '../functions/_middleware.js';

const template = '<html><head></head><body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div></body></html>';
const context = path => ({
  request: new Request(`https://preview.pages.dev${path}`), env: { STAGING_API_BASE: 'https://staging.example' },
  next: async () => new Response(template, { headers: { 'content-type': 'text/html', etag: 'old' } }),
});
const home = { team_name: 'Southampton', team_slug: 'southampton', supported: true };
const away = { team_name: 'Other <Club>', team_slug: 'other', supported: false };
const match = { match_id: 123, teams: { home, away }, score: { home: 2, away: 1 },
  match_info: { league: { name: 'Championship' }, starting_at: '2026-12-28T15:00:00Z' },
  match_status: { short_name: 'FT' }, comments: [{ minute: 9, comment: 'A <great> goal' }],
  events: [{ minute: 9, type: 'goal', player_name: 'Player One' }],
  lineup: { home: [{ player_name: 'Player One' }], away: [] },
  statistics: { home: [{ type: 'Shots', value: 5 }], away: [] } };

test('live HTML includes real public match, commentary, lineups, stats and safe links', async () => {
  const fetchApi = mock.fn(async url => url.includes('/creator/')
    ? Response.json({ comments: [{ text: 'Creator update', minute: 10 }] })
    : Response.json(match));
  const response = await renderPublicPageHtml(context('/southampton/match/123/live'), fetchApi);
  const html = await response.text();
  assert.equal(response.status, 200);
  for (const value of ['Southampton', 'Championship', 'A &lt;great&gt; goal', 'Creator update', 'Player One', 'Shots: 5'])
    assert.ok(html.includes(value), value);
  assert.match(html, /href="\/southampton"/);
  assert.doesNotMatch(html, /href="\/other"/);
  assert.match(html, /html\.public-page-js #public-page-static\{display:none\}/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('etag'), null);
});

test('live HTML includes the actual standings and links only covered clubs', async () => {
  const data = { ...match, match_info: { ...match.match_info, league: { id: 9, name: 'Championship' } } };
  const response = await renderPublicPageHtml(context('/southampton/match/123/live'), async url => {
    if (url.includes('/creator/')) return Response.json({ comments: [] });
    if (url.includes('/standings/')) return Response.json({ ok: true, data: { table: [
      { ...home, position: 1, played: 4, goal_difference: 3, points: 10 },
      { ...away, position: 2, played: 4, goal_difference: 1, points: 7 },
    ] } });
    return Response.json(data);
  });
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /<h2>League table<\/h2>/);
  assert.match(html, /href="\/southampton"/);
  assert.doesNotMatch(html, /href="\/other"/);
});

test('public report renders structured and legacy reports without unsafe source links', async () => {
  const report = { match_id: 123, home_team: 'Southampton', away_team: 'Other',
    report: { generated: { headline: 'A win', key_moments: ['Late goal'],
      summary_paragraphs: ['The <hosts> won.'], player_of_the_match: { player: 'Player One', reason: 'Goal' },
      social_sources: [{ url: 'javascript:alert(1)', author_name: 'Fan' }] } } };
  const structured = await renderPublicPageHtml(context('/southampton/match/123/report'), async () => Response.json(report));
  const html = await structured.text();
  for (const value of ['A win', 'Late goal', 'The &lt;hosts&gt; won.', 'Player One', 'Fan', '/southampton/match/123/live'])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /href="javascript:/);
  const legacy = await renderPublicPageHtml(context('/southampton/match/123/report'),
    async () => Response.json({ ...report, report: 'First paragraph\nSecond paragraph' }));
  assert.match(await legacy.text(), /<p>First paragraph<\/p><p>Second paragraph<\/p>/);
});

test('community content is escaped and omits hidden or deleted material while retaining public replies', async () => {
  const data = { data: { discussion: { title: '<Discussion>', body: 'Public body' }, comments: [
    { body: 'secret', isHidden: true },
    { body: 'deleted secret', isDeleted: true, replies: [{ body: 'Public reply' }] },
  ] } };
  const result = await renderPublicPageHtml(context('/southampton/community/abc'), async () => Response.json(data));
  const html = await result.text();
  assert.match(html, /&lt;Discussion&gt;/);
  assert.match(html, /Public reply/);
  assert.doesNotMatch(html, /secret/);
  const listing = await renderPublicPageHtml(context('/southampton/community'), async url => Response.json(
    url.endsWith('/api/teams/coverage')
      ? { teams: [{ slug: 'southampton', name: 'Southampton' }] }
      : { data: { discussions: [{ _id: 'abc', title: 'Topic', body: 'Body' }, { _id: 'bad', title: 'Hidden', isHidden: true }] } }
  ));
  const listHtml = await listing.text();
  assert.match(listHtml, /<h1>Southampton Community<\/h1>/);
  assert.match(listHtml, /href="\/southampton\/community\/abc"/);
  assert.doesNotMatch(listHtml, /Hidden/);
});

test('community initial heading uses the authoritative name and shares coverage', async () => {
  const ctx = context('/afc-bournemouth/community');
  ctx.publicPageData = {};
  const coverage = { teams: [{ slug: 'afc-bournemouth', name: 'AFC Bournemouth' }] };
  const response = await renderPublicPageHtml(ctx, async url => Response.json(
    url.endsWith('/api/teams/coverage') ? coverage : { data: { discussions: [] } }
  ));
  assert.match(await response.text(), /<h1>AFC Bournemouth Community<\/h1>/);
  assert.deepEqual(ctx.publicPageData.teamCoverage, coverage);
});

test('community initial HTML does not succeed with missing or unavailable team coverage', async t => {
  t.mock.method(console, 'error', () => {});
  const missing = await renderPublicPageHtml(context('/missing/community'), async url =>
    Response.json(url.endsWith('/api/teams/coverage') ? { teams: [] } : { data: { discussions: [] } }));
  assert.equal(missing.status, 404);
  const unavailable = await renderPublicPageHtml(context('/southampton/community'), async url =>
    url.endsWith('/api/teams/coverage') ? new Response('', { status: 503 }) : Response.json({ data: { discussions: [] } }));
  assert.equal(unavailable.status, 503);
});

test('fixture pages include real fixture and supported-team links and handle empty dates', async () => {
  const grouped = { fixtures: [{ name: 'England', leagues: [{ name: 'Championship', fixtures: [match] }] }] };
  const result = await renderPublicPageHtml(context('/fixtures'), async () => Response.json(grouped));
  const html = await result.text();
  assert.match(html, /Championship/);
  assert.match(html, /href="\/southampton\/match\/123\/live"/);
  assert.doesNotMatch(html, /href="\/other"/);
  const empty = await renderPublicPageHtml(context('/fixtures'), async () => Response.json({ fixtures: [] }));
  assert.match(await empty.text(), /No fixtures found for today/);
  const league = await renderPublicPageHtml(context('/league/9/fixtures'), async url =>
    Response.json(url.endsWith('/api/leagues') ? [{ id: 9, name: 'Championship' }] : [match]));
  assert.match(await league.text(), /href="\/southampton\/match\/123\/live"/);
});

test('upstream failures and malformed data do not produce successful empty pages', async t => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await renderPublicPageHtml(context('/fixtures'), async () => new Response('', { status: 500 }))).status, 503);
  assert.equal((await renderPublicPageHtml(context('/fixtures'), async () => Response.json({}))).status, 503);
  assert.equal((await renderPublicPageHtml(context('/southampton/community/missing'), async () => new Response('', { status: 404 }))).status, 404);
  const skipped = mock.fn();
  assert.equal((await renderPublicPageHtml(context('/followed-fixtures'), skipped)).status, 200);
  assert.equal(skipped.mock.calls.length, 0);
});

test('optional live commentary and standings failures are reported without blocking match content', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const data = { ...match, match_info: { ...match.match_info, league: { id: 9 } } };
  const result = await renderPublicPageHtml(context('/southampton/match/123/live'), async url =>
    url.includes('/creator/') || url.includes('/standings/')
      ? new Response('', { status: 500 }) : Response.json(data));
  const html = await result.text();
  assert.equal(result.status, 200);
  assert.match(html, /A &lt;great&gt; goal/);
  assert.match(html, /Creator commentary is temporarily unavailable/);
  assert.match(html, /League table is temporarily unavailable/);
  assert.equal(log.mock.calls.length, 2);
});

test('middleware emits report content with preview noindex and fetches report once', async t => {
  const fetchApi = t.mock.method(globalThis, 'fetch', async () => Response.json({
    match_id: 123, home_team: 'Southampton', away_team: 'Other', report: 'Published report text',
  }));
  const result = await onRequest(context('/southampton/match/123/report'));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await result.text(), /Published report text/);
  assert.equal(fetchApi.mock.calls.length, 1);
});
