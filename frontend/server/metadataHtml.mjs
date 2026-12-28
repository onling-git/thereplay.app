import { discussionMetadata, leagueMetadata, staticMetadata, teamMetadata } from '../src/utils/pageMetadata.mjs';
import { samePublicTeamSlug } from '../src/utils/teamSlug.mjs';
import { pagesApiBase } from './pagesApiBase.mjs';
import { routeCanonical } from '../src/utils/routeCanonical.mjs';

const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function injectPageMetadata(html, metadata) {
  if (!metadata) return html;
  const tags = `<title>${escape(metadata.title)}</title>`
    + `<meta name="description" content="${escape(metadata.description)}">`
    + `<meta property="og:title" content="${escape(metadata.title)}">`
    + `<meta property="og:description" content="${escape(metadata.description)}">`
    + `<meta name="twitter:title" content="${escape(metadata.title)}">`
    + `<meta name="twitter:description" content="${escape(metadata.description)}">`
    + (metadata.keywords?.length ? `<meta name="keywords" content="${escape(metadata.keywords.join(', '))}">` : '');
  return html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b(?=[^>]*\b(?:name|property)\s*=\s*["'](?:description|keywords|og:title|og:description|twitter:title|twitter:description)["'])[^>]*>/gi, '')
    .replace('</head>', `${tags}</head>`);
}

export async function renderPageMetadata({ request, env, next, publicPageData }, fetchTeam = fetch) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return next();
  const teamRoute = url.pathname.match(/^\/([a-z0-9-]+)(?:\/(news|community)(?:\/([^/]+))?)?\/?$/i);
  const leagueRoute = url.pathname.match(/^\/league\/([0-9]+)\/fixtures\/?$/);
  if (teamRoute?.[2] === 'news' && teamRoute[3]) return next();
  let metadata = staticMetadata(url.pathname);
  if (!metadata && !teamRoute) return next();
  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
  const production = ['thereplay.app', 'www.thereplay.app'].includes(url.hostname);
  const apiBase = pagesApiBase(env, production);
  if (leagueRoute) {
    try {
      const upstream = await fetchTeam(`${apiBase.replace(/\/$/, '')}/api/leagues`, {
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) throw new Error(`Leagues API returned ${upstream.status}`);
      const leagues = await upstream.json();
      if (!Array.isArray(leagues)) throw new Error('Invalid leagues response');
      const league = leagues.find(item => String(item.id) === leagueRoute[1]);
      if (league?.name) metadata = leagueMetadata(league.name);
    } catch (error) {
      console.error('League metadata request failed:', error);
    }
  }
  if (!metadata && teamRoute) {
    try {
      let coverage = publicPageData?.teamCoverage;
      if (!coverage) {
        const upstream = await fetchTeam(`${apiBase.replace(/\/$/, '')}/api/teams/coverage`, {
          headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000),
        });
        if (!upstream.ok) {
          console.error('Team metadata request failed:', upstream.status);
          return new Response('Team page unavailable', {
            status: upstream.status === 404 ? 404 : 503,
            headers: { 'Cache-Control': 'no-store' },
          });
        }
        coverage = await upstream.json();
      }
      if (!Array.isArray(coverage.teams)) throw new Error('Invalid public team coverage response');
      const team = coverage.teams.find(item => samePublicTeamSlug(item.slug, teamRoute[1], item.name));
      if (!team) return new Response('Team not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      metadata = teamMetadata(team.name, teamRoute[2] || 'hub', team.current_league);
      if (!metadata) throw new Error('Team response has no name');
      if (teamRoute[2] === 'community' && teamRoute[3]) {
        const discussion = await fetchTeam(`${apiBase.replace(/\/$/, '')}/api/teams/${encodeURIComponent(teamRoute[1])}/hub/discussions/${encodeURIComponent(teamRoute[3])}?page=1&limit=1`, {
          headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000),
        });
        if (!discussion.ok) {
          console.error('Discussion metadata request failed:', discussion.status);
          return new Response('Discussion unavailable', {
            status: [400, 404].includes(discussion.status) ? 404 : 503,
            headers: { 'Cache-Control': 'no-store' },
          });
        }
        const data = await discussion.json();
        metadata = discussionMetadata(team.name, data?.data?.discussion?.title);
        if (!metadata) throw new Error('Discussion response has no title');
      }
    } catch (error) {
      console.error('Team metadata request failed:', error);
      return new Response('Team page temporarily unavailable', {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      });
    }
  }
  const html = await response.text();
  if (!html.includes('</head>')) throw new Error('Page HTML has no head closing tag');
  const headers = new Headers(response.headers);
  for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
  if ((teamRoute && !staticMetadata(url.pathname)) || leagueRoute) headers.set('Cache-Control', 'no-store');
  const pageUrl = `https://thereplay.app${url.pathname.replace(/\/+$/, '') || '/'}`;
  let output = injectPageMetadata(html, metadata)
    .replace(/<meta\b(?=[^>]*\bproperty\s*=\s*["']og:url["'])[^>]*>/gi, '')
    .replace('</head>', `<meta property="og:url" content="${escape(pageUrl)}"></head>`);
  const canonical = routeCanonical(url.pathname);
  if (canonical) {
    output = output.replace(/<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/gi, '')
      .replace('</head>', `<link rel="canonical" data-route-canonical href="${escape(canonical)}"></head>`);
  }
  if (url.pathname.replace(/\/+$/, '') === '/followed-fixtures') {
    const robots = headers.get('X-Robots-Tag');
    if (!robots || !/(?:^|[,\s])noindex(?:$|[,\s])/i.test(robots)) {
      headers.set('X-Robots-Tag', robots ? `${robots}, noindex` : 'noindex');
    }
    output = output.replace('</head>', '<meta name="robots" data-followed-fixtures-robots content="noindex"></head>');
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(output, { status: response.status, headers });
}
