export const HOME_METADATA = {
  title: 'The Replay | Your Football Team, Covered',
  description: 'Your ultimate football companion with live scores, match reports, news, fan reactions and premium football statistics, plus the season at a glance.',
};

const text = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

export function teamMetadata(name, section = 'hub') {
  const team = text(name);
  if (!team) return null;
  if (section === 'news') return { title: `${team} News | The Replay`, description: `The latest ${team} news and match reports on The Replay.` };
  if (section === 'community') return { title: `${team} Community | The Replay`, description: `Explore discussions in the ${team} community on The Replay.` };
  return { title: `${team} Hub | The Replay`, description: `Follow ${team} fixtures, match reports, news and season statistics on The Replay.` };
}

export function discussionMetadata(teamName, headline) {
  const team = text(teamName);
  const title = text(headline);
  if (!team || !title) return null;
  return { title: `${title} | ${team} Community | The Replay`, description: `Read "${title}" in the ${team} community on The Replay.` };
}

export function leagueMetadata(name) {
  const league = text(name);
  if (!league) return null;
  return { title: `${league} Fixtures | The Replay`, description: `Browse ${league} fixtures and match coverage on The Replay.` };
}

export function liveMetadata(home, away, canonicalTeam) {
  home = text(home);
  away = text(away);
  canonicalTeam = text(canonicalTeam);
  if (!home || !away || !canonicalTeam) return null;
  return {
    title: `${canonicalTeam}: ${home} vs ${away} coverage | The Replay`,
    description: `Follow ${home} vs ${away} in the match centre, with scores, match updates and statistics on The Replay.`,
  };
}

export function reportMetadata(data) {
  const home = text(data?.home_team);
  const away = text(data?.away_team);
  if (!home || !away) return null;
  const report = data.report;
  const headline = typeof report === 'object' && report
    ? text(report.generated?.headline || report.headline) : '';
  const paragraphs = typeof report === 'string' ? report.split('\n')
    : report?.generated?.summary_paragraphs || report?.summary_paragraphs || [];
  const first = Array.isArray(paragraphs) ? paragraphs.map(text).find(Boolean) : '';
  const sentence = first?.match(/^.*?[.!?](?=\s|$)/)?.[0] || '';
  const hasScore = Number.isInteger(data.home_score) && Number.isInteger(data.away_score)
    && data.home_score >= 0 && data.away_score >= 0;
  const fixture = hasScore ? `${home} ${data.home_score}–${data.away_score} ${away}` : `${home} vs ${away}`;
  const prefix = `${fixture}: `;
  const description = sentence && (prefix.length + sentence.length <= 180)
    ? `${prefix}${sentence}` : `Read the ${home} vs ${away} match report on The Replay${hasScore ? `, following a ${data.home_score}–${data.away_score} result` : ''}.`;
  return { title: `${headline || `${home} vs ${away} Match Report`} | The Replay`, description };
}

const staticPages = {
  '/': HOME_METADATA,
  '/teams': { title: 'Football Teams | The Replay', description: 'Explore football team hubs on The Replay.' },
  '/fixtures': { title: 'Football Fixtures | The Replay', description: 'Browse football fixtures and match coverage on The Replay.' },
  '/news': { title: 'Football News | The Replay', description: 'Discover the latest football news and match reports on The Replay.' },
  '/privacy-policy': { title: 'Privacy Policy | The Replay', description: 'Read The Replay privacy policy.' },
  '/terms-of-service': { title: 'Terms of Service | The Replay', description: 'Read The Replay terms of service.' },
  '/cookie-policy': { title: 'Cookie Policy | The Replay', description: 'Read The Replay cookie policy.' },
  '/attribution-copyright-policy': { title: 'Attribution and Copyright Policy | The Replay', description: 'Read The Replay attribution and copyright policy.' },
  '/admin': { title: 'Administration | The Replay', description: 'The Replay administration.' },
  '/account': { title: 'Account | The Replay', description: 'Manage your account on The Replay.' },
  '/account/team-preferences': { title: 'Team Preferences | The Replay', description: 'Manage your team preferences on The Replay.' },
  '/account/subscription': { title: 'Subscription | The Replay', description: 'Manage your subscription on The Replay.' },
  '/followed-fixtures': { title: 'Followed Fixtures | The Replay', description: 'See fixtures for your followed teams on The Replay.' },
  '/subscription/plans': { title: 'Subscription Plans | The Replay', description: 'Explore subscription plans on The Replay.' },
  '/subscription/success': { title: 'Subscription Confirmation | The Replay', description: 'Your subscription on The Replay.' },
  '/subscription/cancel': { title: 'Subscription Cancelled | The Replay', description: 'Your subscription on The Replay.' },
};

export function staticMetadata(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const league = path.match(/^\/league\/([0-9]+)\/fixtures$/);
  return staticPages[path] || (league ? leagueMetadata(`League ${league[1]}`) : null);
}
