import {
  NEWS_LIST_LIMIT, normalizeNewsCollection, buildNewsCollectionSchema, newsPageUrl, serializeNewsData,
} from '../src/utils/newsCollection.mjs';
import { pagesApiBase } from './pagesApiBase.mjs';
import { samePublicTeamSlug } from '../src/utils/teamSlug.mjs';

const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export async function renderNewsHtml({ request, env, next, publicPageData }, fetchNews = fetch) {
  const url = new URL(request.url);
  const route = url.pathname.match(/^\/(?:([a-z0-9-]+)\/)?news\/?$/i);
  if (request.method !== 'GET' || !route) return next();
  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
  const teamSlug = route[1] || null;
  const pageUrl = newsPageUrl(teamSlug);
  const production = ['thereplay.app', 'www.thereplay.app'].includes(url.hostname);
  const apiBase = pagesApiBase(env, production);
  try {
    const base = apiBase.replace(/\/$/, '');
    const options = () => ({ headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    const [upstream, coverageResponse] = await Promise.all([
      fetchNews(`${base}/api/news${teamSlug ? `/team/${encodeURIComponent(teamSlug)}` : ''}?limit=${NEWS_LIST_LIMIT}`, options()),
      teamSlug ? fetchNews(`${base}/api/teams/coverage`, options()) : Promise.resolve(null),
    ]);
    if (!upstream.ok) throw new Error(`News API returned ${upstream.status}`);
    let teamName;
    if (teamSlug) {
      if (!coverageResponse.ok) throw new Error(`Team coverage API returned ${coverageResponse.status}`);
      const coverage = await coverageResponse.json();
      if (!Array.isArray(coverage?.teams)) throw new Error('Invalid public team coverage response');
      const team = coverage.teams.find(item => samePublicTeamSlug(item.slug, teamSlug, item.name));
      if (!team?.name) return new Response('Team not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      teamName = team.name;
      if (publicPageData) publicPageData.teamCoverage = coverage;
    }
    const collection = normalizeNewsCollection(await upstream.json());
    const schema = buildNewsCollectionSchema({ teamSlug, ...collection });
    const heading = teamName ? `${teamName} News` : 'Football News';
    const links = collection.articles.slice(0, NEWS_LIST_LIMIT).map(article =>
      `<li><a href="${escapeHtml(article.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title || 'Read article')}</a></li>`
    ).join('');
    const content = `<main class="news-page"><h1>${escapeHtml(heading)}</h1><p>Showing ${Math.min(collection.total, NEWS_LIST_LIMIT)} of the latest articles.</p>${links ? `<ol>${links}</ol>` : '<p>No football news articles found.</p>'}</main>`;
    const head = `<link rel="canonical" data-news-canonical href="${pageUrl}"><script id="news-structured-data" data-page-url="${pageUrl}" type="application/ld+json">${serializeNewsData(schema)}</script>`;
    const snapshot = `<script id="news-initial-data" type="application/json">${serializeNewsData({ pageUrl, ...collection })}</script>`;
    const html = await response.text();
    if (!html.includes('</head>') || !html.includes('<div id="root"></div>')) {
      throw new Error('News HTML template is missing head or root');
    }
    const headers = new Headers(response.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
    headers.set('Cache-Control', 'no-store');
    return new Response(html.replace('</head>', `${head}</head>`)
      .replace('<div id="root"></div>', `<div id="root">${content}</div>${snapshot}`), {
      status: response.status, headers,
    });
  } catch (error) {
    console.error('News server rendering failed:', error.message);
    return new Response('News temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
