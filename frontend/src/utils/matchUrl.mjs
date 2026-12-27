export const SITE_URL = 'https://thereplay.app';

export function getMatchUrl(matchId, teamSlug, view = 'live') {
  if (!matchId || !teamSlug || !['live', 'report'].includes(view)) {
    throw new Error('A match ID, team slug and valid match view are required');
  }
  return `/${encodeURIComponent(teamSlug)}/match/${encodeURIComponent(matchId)}/${view}`;
}

export function getAbsoluteMatchUrl(matchId, teamSlug, view = 'live') {
  return `${SITE_URL}${getMatchUrl(matchId, teamSlug, view)}`;
}
