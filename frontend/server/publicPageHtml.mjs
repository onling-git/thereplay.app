import { pagesApiBase } from './pagesApiBase.mjs';
import { getMatchUrl } from '../src/utils/matchUrl.mjs';
import { samePublicTeamSlug, toPublicTeamSlug } from '../src/utils/teamSlug.mjs';

const escape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const list = value => Array.isArray(value) ? value : [];
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const link = (href, label) => `<a href="${escape(href)}">${escape(label)}</a>`;

function teamLink(team) {
  const name = text(team?.team_name) || 'Team';
  const slug = team?.team_slug && toPublicTeamSlug(team.team_slug, name);
  return slug && team.supported === true ? link(`/${slug}`, name) : escape(name);
}

function matchLink(match) {
  const teams = [match.teams?.home, match.teams?.away];
  const team = teams.find(item => item?.supported === true && item.team_slug);
  return team && match.match_id
    ? link(getMatchUrl(match.match_id, toPublicTeamSlug(team.team_slug, team.team_name)), 'Match centre')
    : '';
}

function fixture(match) {
  const date = text(match.match_info?.starting_at || match.date);
  const status = text(match.match_status?.short_name || match.match_status?.state);
  const score = status && !['NS', 'TBD'].includes(status.toUpperCase())
    && match.score?.home != null && match.score?.away != null
    ? `${escape(match.score.home)} - ${escape(match.score.away)}` : '';
  return `<li>${teamLink(match.teams?.home)} vs ${teamLink(match.teams?.away)} ${score} ${escape(status)} ${escape(date)} ${matchLink(match)}</li>`;
}

function fixtureList(data) {
  if (!Array.isArray(data?.fixtures)) throw new Error('Invalid fixtures response');
  const countries = data.fixtures.map(country => {
    if (!Array.isArray(country.leagues)) throw new Error('Invalid fixtures country');
    const leagues = country.leagues.map(league => {
      if (!Array.isArray(league.fixtures)) throw new Error('Invalid fixtures league');
      return `<section><h3>${escape(league.name)}</h3><ul>${league.fixtures.map(fixture).join('')}</ul></section>`;
    }).join('');
    return `<section><h2>${escape(country.name)}</h2>${leagues}</section>`;
  }).join('');
  return `<h1>Football Fixtures</h1><p>${link('/teams', 'Team directory')}</p>${countries || '<p>No fixtures found for today.</p>'}`;
}

function discussionComments(comments) {
  return list(comments).map(comment => {
    if (comment.isHidden) return '';
    const body = comment.isDeleted ? 'This comment has been deleted.' : comment.body;
    return `<li><p>${escape(body)}</p><p>${escape(comment.authorSnapshot?.displayName || 'User')}</p>${list(comment.replies).length ? `<ul>${discussionComments(comment.replies)}</ul>` : ''}</li>`;
  }).join('');
}

function community(data, slug, id, teamName) {
  if (id) {
    const discussion = data?.data?.discussion;
    if (!discussion || discussion.isHidden || !Array.isArray(data?.data?.comments)) {
      throw new Error('Invalid discussion response');
    }
    const title = discussion.isDeleted ? '[Deleted discussion]' : discussion.title;
    const body = discussion.isDeleted ? 'This discussion has been deleted.' : discussion.body;
    return `<h1>${escape(title)}</h1><p>${escape(body)}</p><p>${escape(discussion.authorSnapshot?.displayName || 'User')}</p><h2>Comments</h2><ul>${discussionComments(data.data.comments)}</ul><p>${link(`/${slug}/community`, 'Community')} ${link(`/${slug}`, 'Team hub')}</p>`;
  }
  if (!Array.isArray(data?.data?.discussions)) throw new Error('Invalid discussions response');
  const items = data.data.discussions.filter(item => !item.isHidden && !item.isDeleted && item._id)
    .map(item => `<li>${link(`/${slug}/community/${encodeURIComponent(item._id)}`, item.title)}<p>${escape(item.body)}</p><p>${escape(item.authorSnapshot?.displayName || 'User')}</p></li>`).join('');
  return `<h1>${escape(teamName)} Community</h1><p>${link(`/${slug}`, 'Team hub')}</p>${items ? `<ul>${items}</ul>` : '<p>No discussions yet.</p>'}`;
}

function reportContent(data, slug, id) {
  if (String(data?.match_id) !== id || !data.report) throw new Error('Invalid report response');
  const report = data.report;
  const generated = typeof report === 'object' ? report.generated : null;
  const paragraphs = typeof report === 'string' ? report.split('\n') :
    Array.isArray(generated?.summary_paragraphs) ? generated.summary_paragraphs :
      typeof report.content === 'string' ? report.content.split('\n\n') : [];
  const moments = list(generated?.key_moments).map(moment => `<li>${escape(moment)}</li>`).join('');
  const player = generated?.player_of_the_match;
  const socialSources = list(generated?.social_sources || report.social_sources).filter(source => source && typeof source === 'object').map(source => {
    const credit = [source.author_name, source.handle ? `@${String(source.handle).replace(/^@/, '')}` : '', source.publication].filter(Boolean).join(' / ') || 'Original post';
    let url;
    try { url = new URL(source.url); } catch { url = null; }
    const sourceLink = url && ['http:', 'https:'].includes(url.protocol) ? link(url.href, credit) : escape(credit);
    return `<li>${sourceLink}${source.context ? ` - ${escape(source.context)}` : ''}</li>`;
  }).join('');
  const sources = list(generated?.sources).map(escape).join(', ');
  const score = data.home_score != null && data.away_score != null ? ` ${escape(data.home_score)}:${escape(data.away_score)}` : '';
  const home = { team_name: data.home_team, team_slug: data.home_team_slug, supported: data.home_team_supported };
  const away = { team_name: data.away_team, team_slug: data.away_team_slug, supported: data.away_team_supported };
  return `<h1>${escape(generated?.headline || `${data.home_team || 'Home'} vs ${data.away_team || 'Away'} Match Report`)}</h1><p>${teamLink(home)} vs ${teamLink(away)}${score}</p>${moments ? `<h2>Key Moments</h2><ul>${moments}</ul>` : ''}${paragraphs.map(p => `<p>${escape(p)}</p>`).join('')}${player?.player ? `<h2>Player of the Match</h2><p>${escape(player.player)} ${escape(player.reason)}</p>` : ''}${socialSources ? `<h2>Match Sources</h2><ul>${socialSources}</ul>` : ''}${sources ? `<p>Sources: ${sources}</p>` : ''}<p>${link(getMatchUrl(id, slug), 'Back to match')} ${link(`/${slug}`, 'Team hub')}</p>`;
}

function liveContent(match, creator, standings, slug, id, unavailable) {
  if (String(match?.match_id) !== id || !match.teams?.home || !match.teams?.away) throw new Error('Invalid match response');
  const comments = [...list(match.comments).map(c => ({ minute: c.minute, body: c.comment || c.comment_text })),
    ...list(creator?.comments).map(c => ({ minute: c.minute, body: c.text }))];
  const events = list(match.events).map(e => `<li>${escape(e.minute)} ${escape(e.type)} ${escape(e.player_name || e.player)} ${escape(e.related_player_name)}</li>`).join('');
  const lineups = ['home', 'away'].map(side => {
    const players = list(match.lineup?.[side]).map(p => `<li>${escape(p.player_name)}</li>`).join('');
    return players ? `<h3>${escape(match.teams[side].team_name)}</h3><ul>${players}</ul>` : '';
  }).join('');
  const stats = ['home', 'away'].map(side => {
    const rows = list(match.statistics?.[side]).map(s => `<li>${escape(s.type)}: ${escape(s.value)}</li>`).join('');
    return rows ? `<h3>${escape(match.teams[side].team_name)}</h3><ul>${rows}</ul>` : '';
  }).join('');
  const table = list(standings?.data?.table).map(entry => `<tr><td>${escape(entry.position)}</td><td>${teamLink(entry)}</td><td>${escape(entry.played)}</td><td>${escape(entry.goal_difference)}</td><td>${escape(entry.points)}</td></tr>`).join('');
  const status = text(match.match_status?.short_name || match.match_status?.state);
  const score = status && !['NS', 'TBD'].includes(status.toUpperCase()) && match.score?.home != null && match.score?.away != null
    ? `<p>${escape(match.score.home)} - ${escape(match.score.away)}</p>` : '';
  return `<h1>${escape(match.teams.home.team_name)} vs ${escape(match.teams.away.team_name)}</h1><p>${teamLink(match.teams.home)} vs ${teamLink(match.teams.away)}</p>${score}<p>${escape(status)} ${escape(match.match_info?.starting_at)} ${escape(match.match_info?.league?.name)} ${escape(match.match_info?.venue?.name)}</p><h2>Commentary</h2>${comments.length ? `<ul>${comments.map(c => `<li>${escape(c.minute)} ${escape(c.body)}</li>`).join('')}</ul>` : '<p>No commentary available yet.</p>'}${unavailable.creator ? '<p>Creator commentary is temporarily unavailable.</p>' : ''}${events ? `<h2>Match events</h2><ul>${events}</ul>` : ''}${lineups ? `<h2>Lineups</h2>${lineups}` : ''}${stats ? `<h2>Statistics</h2>${stats}` : ''}${table ? `<h2>League table</h2><table><thead><tr><th>Position</th><th>Team</th><th>Played</th><th>Goal difference</th><th>Points</th></tr></thead><tbody>${table}</tbody></table>` : ''}${unavailable.standings ? '<p>League table is temporarily unavailable.</p>' : ''}<p>${link(`/${slug}`, 'Team hub')}</p>`;
}

export async function renderPublicPageHtml({ request, env, next, publicPageData }, fetchApi = fetch) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/([a-z0-9-]+)\/match\/(\d+)\/(live|report)\/?$/i);
  const forum = url.pathname.match(/^\/([a-z0-9-]+)\/community(?:\/([a-z0-9]+))?\/?$/i);
  const fixtures = /^\/fixtures\/?$/i.test(url.pathname);
  const league = url.pathname.match(/^\/league\/(\d+)\/fixtures\/?$/i);
  if (request.method !== 'GET' || (!match && !forum && !fixtures && !league)) return next();
  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
  const production = ['thereplay.app', 'www.thereplay.app'].includes(url.hostname);
  const base = pagesApiBase(env, production).replace(/\/$/, '');
  const read = async (path, optional404 = false) => {
    const result = await fetchApi(`${base}${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (optional404 && result.status === 404) return null;
    if (!result.ok) {
      const error = new Error(`Public page API ${path}: ${result.status}`);
      error.status = result.status;
      throw error;
    }
    return result.json();
  };
  const readOptional = async path => {
    try {
      return { data: await read(path, true), unavailable: false };
    } catch (error) {
      console.error(`Optional public page data unavailable: ${path}`, error);
      return { data: null, unavailable: true };
    }
  };
  try {
    let content;
    if (match) {
      const [, slug, id, type] = match;
      if (type.toLowerCase() === 'report') content = reportContent(
        publicPageData?.report || await read(`/api/${encodeURIComponent(slug)}/match/${id}/report`), slug, id
      );
      else {
        const [data, creatorResult] = await Promise.all([
          read(`/api/${encodeURIComponent(slug)}/match/${id}`),
          readOptional(`/api/creator/matches/${id}/comments`),
        ]);
        const creator = creatorResult.data;
        if (creator && !Array.isArray(creator.comments)) throw new Error('Invalid creator comments response');
        const leagueId = data?.match_info?.league?.id;
        const standingsResult = leagueId ? await readOptional(`/api/standings/league/${encodeURIComponent(leagueId)}`) : { data: null, unavailable: false };
        const standings = standingsResult.data;
        if (standings && (!standings.ok || !Array.isArray(standings.data?.table))) throw new Error('Invalid standings response');
        content = liveContent(data, creator, standings, slug, id, {
          creator: creatorResult.unavailable, standings: standingsResult.unavailable,
        });
      }
    } else if (forum) {
      const [, slug, id] = forum;
      const suffix = id ? `/${encodeURIComponent(id)}?page=1&limit=20` : '?page=1&limit=5&sort=active';
      const [discussions, coverage] = await Promise.all([
        read(`/api/teams/${encodeURIComponent(slug)}/hub/discussions${suffix}`),
        id ? Promise.resolve(null) : read('/api/teams/coverage'),
      ]);
      let teamName;
      if (!id) {
        if (!Array.isArray(coverage?.teams)) throw new Error('Invalid public team coverage response');
        const team = coverage.teams.find(item => samePublicTeamSlug(item.slug, slug, item.name));
        if (!team?.name) {
          const error = new Error('Team not found in public coverage');
          error.status = 404;
          throw error;
        }
        teamName = team.name;
        if (publicPageData) publicPageData.teamCoverage = coverage;
      }
      content = community(discussions, slug, id, teamName);
    } else if (fixtures) {
      const date = new Date().toISOString().slice(0, 10);
      content = fixtureList(await read(`/api/fixtures?date=${date}&limit=100&offset=0`));
    } else {
      const date = new Date().toISOString().slice(0, 10);
      const [matches, leagues] = await Promise.all([read(`/api/leagues/${league[1]}/fixtures?date=${date}`), read('/api/leagues')]);
      if (!Array.isArray(matches) || !Array.isArray(leagues)) throw new Error('Invalid league fixtures response');
      const title = leagues.find(item => String(item.id) === league[1])?.name;
      if (!title) throw new Error('Unknown league');
      content = `<h1>${escape(title)} Fixtures</h1><p>${link('/fixtures', 'All fixtures')} ${link('/teams', 'Team directory')}</p>${matches.length ? `<ul>${matches.map(fixture).join('')}</ul>` : '<p>No fixtures found for today.</p>'}`;
    }
    const html = await response.text();
    const root = '<div id="root"></div>';
    if (!html.includes(root) || !html.includes('</head>')) throw new Error('Public page template missing head or root');
    const guard = '<style>html.public-page-js #public-page-static{display:none}</style><script>document.documentElement.classList.add("public-page-js")</script>';
    const headers = new Headers(response.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
    headers.set('Cache-Control', 'no-store');
    return new Response(html.replace('</head>', `${guard}</head>`)
      .replace('<noscript>You need to enable JavaScript to run this app.</noscript>', '<noscript>Enable JavaScript for the full interactive experience.</noscript>')
      .replace(root, `<main id="public-page-static" class="page-content">${content}</main>${root}`), { status: response.status, headers });
  } catch (error) {
    console.error('Public page rendering failed:', error);
    return new Response('Page temporarily unavailable', {
      status: [400, 404].includes(error.status) ? 404 : 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}
