import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import MatchLive from '../pages/MatchLive';
import MatchReport from '../pages/MatchReport';
import RouteMetadataCleanup from './RouteMetadataCleanup';

jest.mock('react-router-dom', () => {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
  return require('react-router');
});
jest.mock('../hooks/useSSE', () => () => ({ data: null, status: 'open' }));
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('../api/creator', () => ({
  getCreatorComments: async () => ({ comments: [] }),
}));
jest.mock('../api', () => ({
  sseMatchUrl: () => '/stream',
  getMatch: async () => ({
    match_id: 123,
    teams: {
      home: { team_slug: 'southampton', team_name: 'Southampton' },
      away: { team_slug: 'portsmouth', team_name: 'Portsmouth' },
    },
    score: { home: 1, away: 0 }, match_info: { league: { name: 'FA Cup' } }, match_status: { short_name: 'FT' }, events: [], comments: [],
  }),
  getTeamSnapshot: async () => ({}),
  getMatchSchema: async () => ({
    matchUrl: 'https://thereplay.app/southampton/match/123/live',
    graph: { '@context': 'https://schema.org', '@graph': [{
      '@type': 'WebPage', url: 'https://thereplay.app/southampton/match/123/live',
    }] },
  }),
  getLeagueStandings: async () => ({}),
}));
jest.mock('../api/base', () => ({ API_BASE: '' }));
jest.mock('../components/AdSense', () => ({ AdSenseAd: () => null, PremiumBanner: () => null }));
jest.mock('../components/Breadcrumbs/Breadcrumbs', () => () => null);
jest.mock('../components/ReportContent', () => () => <p>Report body</p>);

const canonical = () => document.querySelector('link[rel="canonical"]')?.href;
const openGraph = () => document.querySelector('meta[property="og:url"]')?.content;

test('switches between live and report metadata without duplicates', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, text: async () => JSON.stringify({
      match_id: 123, home_team: 'Southampton', away_team: 'Portsmouth',
      home_team_slug: 'southampton',
      competition_name: 'FA Cup',
      report: { team_slug: 'portsmouth', match_id: 123, generated: { headline: 'Away report' } },
    }),
  });
  try {
    render(
      <MemoryRouter initialEntries={['/portsmouth/match/123/live']}>
        <RouteMetadataCleanup />
        <nav>
          <Link to="/portsmouth/match/123/report">Report</Link>
          <Link to="/southampton/match/123/live">Live</Link>
        </nav>
        <Routes>
          <Route path="/:teamSlug/match/:matchId/live" element={<MatchLive />} />
          <Route path="/:teamSlug/match/:matchId/report" element={<MatchReport />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(canonical()).toBe('https://thereplay.app/southampton/match/123/live'));
    await waitFor(() => expect(document.querySelector('meta[name="keywords"]')?.content)
      .toBe('Southampton vs Portsmouth, Southampton vs Portsmouth live score, FA Cup'));
    fireEvent.click(screen.getByRole('link', { name: 'Live', exact: true }));
    await waitFor(() => expect(screen.getByRole('link', { name: /Back to team HUB/ }))
      .toHaveAttribute('href', '/southampton'));
    expect(canonical()).toBe('https://thereplay.app/southampton/match/123/live');
    fireEvent.click(screen.getByRole('link', { name: 'Report' }));
    await waitFor(() => expect(canonical()).toBe('https://thereplay.app/portsmouth/match/123/report'));
    await waitFor(() => expect(document.querySelector('meta[name="keywords"]')?.content)
      .toBe('Southampton vs Portsmouth match report, FA Cup match report'));
    expect(document.querySelectorAll('meta[name="keywords"]')).toHaveLength(1);
    expect(openGraph()).toBe(canonical());
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Live', exact: true }));
    await waitFor(() => expect(canonical()).toBe('https://thereplay.app/southampton/match/123/live'));
    await waitFor(() => expect(document.querySelector('meta[name="keywords"]')?.content)
      .toBe('Southampton vs Portsmouth, Southampton vs Portsmouth live score, FA Cup'));
    expect(openGraph()).toBe(canonical());
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  } finally {
    global.fetch = originalFetch;
  }
});
