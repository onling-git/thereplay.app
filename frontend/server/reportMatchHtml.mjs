import { getAbsoluteMatchUrl } from '../src/utils/matchUrl.mjs';
import { reportMetadata } from '../src/utils/pageMetadata.mjs';
import { injectPageMetadata } from './metadataHtml.mjs';

export async function renderReportMatchHtml({ request, env, next }, fetchReport = fetch) {
  const url = new URL(request.url);
  const route = url.pathname.match(/^\/([a-z0-9-]+)\/match\/([0-9]+)\/report\/?$/i);
  if (request.method !== 'GET' || !route) return next();

  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;

  const production = ['thereplay.app', 'www.thereplay.app'].includes(url.hostname);
  const apiBase = (!production && env.STAGING_API_BASE) || env.API_BASE || env.REACT_APP_API_BASE || (production
    ? 'https://virtuous-exploration-production.up.railway.app'
    : 'https://virtuous-exploration-staging.up.railway.app');
  try {
    const upstream = await fetchReport(
      `${apiBase.replace(/\/$/, '')}/api/${encodeURIComponent(route[1])}/match/${route[2]}/report`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }
    );
    if (!upstream.ok) {
      console.error('Match report HTML request failed:', upstream.status);
      return new Response(response.body, {
        status: upstream.status === 404 ? 404 : 503,
        headers: { ...Object.fromEntries(response.headers), 'Cache-Control': 'no-store' },
      });
    }
    const report = await upstream.json();
    if (String(report?.match_id) !== route[2] || !report.report) {
      throw new Error('Invalid match report response');
    }
    const canonicalUrl = getAbsoluteMatchUrl(route[2], route[1].toLowerCase(), 'report');
    const html = injectPageMetadata(await response.text(), reportMetadata(report))
      .replace(/<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/gi, '')
      .replace(/<meta\b(?=[^>]*\bproperty\s*=\s*["']og:url["'])[^>]*>/gi, '');
    if (!html.includes('</head>')) throw new Error('Match report HTML has no head closing tag');
    const markup = `<link rel="canonical" data-report-match-canonical href="${canonicalUrl}"><meta property="og:url" data-report-match-og content="${canonicalUrl}">`;
    const headers = new Headers(response.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
    headers.set('Cache-Control', 'no-store');
    return new Response(html.replace('</head>', `${markup}</head>`), { status: response.status, headers });
  } catch (error) {
    console.error('Match report server HTML rendering failed:', error);
    return new Response('Match report temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
