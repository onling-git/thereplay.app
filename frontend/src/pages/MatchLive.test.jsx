import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useParams } from 'react-router-dom';
import useSSE from '../hooks/useSSE';
import { getMatch, getTeamSnapshot, getMatchSchema, getLeagueStandings } from '../api';
import { getCreatorComments, publishCreatorComment, hideCreatorComment, getCreatorReview, getEditableCreatorComments, editCreatorComment } from '../api/creator';
import { useAuth } from '../contexts/AuthContext';
import MatchLive from './MatchLive';

jest.mock('../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../api/creator', () => ({
  getCreatorComments: jest.fn(), publishCreatorComment: jest.fn(), hideCreatorComment: jest.fn(), getCreatorReview: jest.fn(),
  getEditableCreatorComments: jest.fn(), editCreatorComment: jest.fn(),
}));
jest.mock('react-router-dom', () => ({
  useParams: jest.fn(),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
jest.mock('../hooks/useSSE', () => jest.fn());
jest.mock('../api', () => ({
  sseMatchUrl: jest.fn(() => 'https://api.example.com/stream'),
  getMatch: jest.fn(),
  getTeamSnapshot: jest.fn(),
  getMatchSchema: jest.fn(),
  getLeagueStandings: jest.fn(),
}));
jest.mock('../components/AdSense', () => ({ AdSenseAd: () => null, PremiumBanner: () => null }));
jest.mock('../components/Breadcrumbs/Breadcrumbs', () => () => null);

const match = {
  match_id: 19729063,
  teams: {
    home: { team_slug: 'southampton', team_name: 'Southampton' },
    away: { team_slug: 'portsmouth', team_name: 'Portsmouth' },
  },
  score: { home: 0, away: 0 },
  match_info: { starting_at: '2026-10-17T19:00:00Z' },
  events: [], comments: [], match_status: { short_name: 'NS' },
};
const schema = (id = '19729063', headline = 'Southampton vs Portsmouth') => ({
  matchUrl: `https://thereplay.app/southampton/match/${id}/live`,
  graph: { '@context': 'https://schema.org', '@graph': [
    { '@type': 'SportsEvent', '@id': `https://thereplay.app/southampton/match/${id}/live#event`, url: `https://thereplay.app/southampton/match/${id}/live`, name: headline },
  ] },
});
const script = () => document.getElementById('live-match-structured-data');

beforeEach(() => {
  useAuth.mockReturnValue({ user: null });
  getCreatorComments.mockRejectedValue({ status: 404 });
  getEditableCreatorComments.mockResolvedValue({ comment_ids: [] });
  useParams.mockReturnValue({ teamSlug: 'southampton', matchId: '19729063' });
  useSSE.mockReturnValue({ data: null, status: 'open' });
  getMatch.mockResolvedValue(match);
  getTeamSnapshot.mockResolvedValue({});
  getMatchSchema.mockResolvedValue(schema());
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('interleaves attributed creator commentary and allows a super admin to publish and hide it', async () => {
  useAuth.mockReturnValue({ user: { role: 'super_admin' } });
  getMatch.mockResolvedValue({
    ...match,
    comments: [{ minute: 70, order: 10, comment: 'A provider update.' }],
  });
  getCreatorComments.mockResolvedValue({ comments: [{
    id: 'one', author_name: 'Creator', minute: 75, text: 'My match observation.', created_at: '2026-10-17T20:00:00Z',
  }] });
  publishCreatorComment.mockResolvedValue({});
  hideCreatorComment.mockResolvedValue({});
  getCreatorReview.mockResolvedValue({ comments: [], reports: [{ match_id: 19729063, team_slug: 'southampton', headline: 'Report to check' }], drafts: [] });
  render(<MatchLive />);
  const creatorCard = await screen.findByText('My match observation.');
  const items = creatorCard.closest('ul').querySelectorAll('li');
  expect(items[0]).toHaveTextContent('Creator');
  expect(items[1]).toHaveTextContent('A provider update.');
  fireEvent.change(screen.getByLabelText('Add your match commentary'), { target: { value: 'New comment' } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish commentary' }));
  await waitFor(() => expect(publishCreatorComment).toHaveBeenCalledWith('19729063', 'southampton', 'New comment'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Hide comment' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Hide comment' }));
  await waitFor(() => expect(hideCreatorComment).toHaveBeenCalledWith('one'));
  expect(await screen.findByRole('link', { name: 'Report to check' })).toHaveAttribute('href', '/southampton/match/19729063/report');
});

test('allows an eligible comment to be edited with browser spellcheck', async () => {
  useAuth.mockReturnValue({ user: { role: 'super_admin' } });
  getCreatorComments.mockResolvedValue({ comments: [{
    id: 'one', author_name: 'Creator', minute: 75, text: 'Original text', created_at: '2026-10-17T20:00:00Z',
  }] });
  getEditableCreatorComments.mockResolvedValue({ comment_ids: ['one'] });
  editCreatorComment.mockResolvedValue({});
  render(<MatchLive />);
  const add = await screen.findByLabelText('Add your match commentary');
  expect(add).toHaveAttribute('spellcheck', 'true');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit comment' }));
  const input = screen.getByLabelText('Edit your commentary');
  expect(input).toHaveValue('Original text');
  expect(input).toHaveAttribute('spellcheck', 'true');
  fireEvent.change(input, { target: { value: 'Corrected text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(editCreatorComment).toHaveBeenCalledWith('one', 'Corrected text', 'Original text'));
});

test('does not offer editing when a report or draft already exists', async () => {
  useAuth.mockReturnValue({ user: { role: 'super_admin' } });
  getCreatorComments.mockResolvedValue({ comments: [{
    id: 'one', author_name: 'Creator', text: 'Locked comment', created_at: '2026-10-17T20:00:00Z',
  }] });
  render(<MatchLive />);
  await screen.findByText('Locked comment');
  await waitFor(() => expect(getEditableCreatorComments).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
});

test('displays the match cards in mobile reading order and defaults to the away team for its page', async () => {
  useParams.mockReturnValue({ teamSlug: 'portsmouth', matchId: '19729063' });
  const { rerender } = render(<MatchLive />);
  const lineup = await screen.findByRole('region', { name: 'Lineups' });
  const cards = [...lineup.parentElement.children].map(element => element.querySelector('h2')?.textContent);
  expect(cards).toEqual(['Commentary', 'Key Events', 'Lineups', 'Stats', 'Live Table']);
  expect(screen.getByRole('region', { name: 'Match commentary updates' })).toHaveAttribute('tabindex', '0');
  for (const name of ['Key Events', 'Lineups', 'Stats', 'Live Table']) {
    const button = screen.getByRole('button', { name: `Collapse ${name}`, hidden: true });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: `Expand ${name}`, hidden: true })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: `Expand ${name}`, hidden: true }));
  }
  await waitFor(() => expect(within(lineup).getByRole('button', { name: 'Portsmouth' })).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(within(lineup).getByRole('button', { name: 'Southampton' }));
  expect(within(lineup).getByRole('button', { name: 'Southampton' })).toHaveAttribute('aria-pressed', 'true');
  useSSE.mockReturnValue({ data: { match_id: match.match_id, score: { home: 1, away: 0 } }, status: 'open' });
  rerender(<MatchLive />);
  await waitFor(() => expect(screen.getByText('1:0')).toBeInTheDocument());
  expect(within(lineup).getByRole('button', { name: 'Southampton' })).toHaveAttribute('aria-pressed', 'true');
});

test('shows four match stats and the full comparison in a live-updating modal', async () => {
  const liveMatch = {
    ...match,
    match_status: { short_name: '1H' },
    statistics: {
      home: [
        { type: 'Possession %', value: 55 }, { type: 'Shots Total', value: 8 },
        { type: 'Dangerous Attacks', value: 12 }, { type: 'Big Chances Created', value: 2 },
        { type: 'Interceptions', value: 4 },
      ],
      away: [{ type: 'Possession %', value: 45 }, { type: 'Shots Total', value: 6 }],
    },
  };
  getMatch.mockResolvedValue(liveMatch);
  const { rerender } = render(<MatchLive />);
  const stats = await screen.findByRole('region', { name: 'Stats' });
  expect(within(stats).getByText('Possession')).toBeInTheDocument();
  expect(within(stats).getByText('Total shots')).toBeInTheDocument();
  expect(within(stats).getByText('Dangerous attacks')).toBeInTheDocument();
  expect(within(stats).getByText('Big chances created')).toBeInTheDocument();
  expect(within(stats).queryByText('Interceptions')).not.toBeInTheDocument();
  expect(within(stats).getAllByText('—')).toHaveLength(2);
  const open = within(stats).getByRole('button', { name: 'View all statistics' });
  open.focus();
  fireEvent.click(open);
  const dialog = screen.getByRole('dialog', { name: 'All Match Statistics' });
  expect(within(dialog).getByText('Interceptions')).toBeInTheDocument();
  useSSE.mockReturnValue({ data: { match_id: match.match_id, statistics: { ...liveMatch.statistics, home: [{ type: 'Shots Total', value: 9 }] } }, status: 'open' });
  rerender(<MatchLive />);
  await waitFor(() => expect(within(dialog).getByText('9')).toBeInTheDocument());
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(open).toHaveFocus();
});

test('shows the page team table snippet and opens the full table', async () => {
  getMatch.mockResolvedValue({
    ...match,
    match_info: { ...match.match_info, league: { id: 8 } },
    teams: {
      home: { ...match.teams.home, team_id: 1 },
      away: { ...match.teams.away, team_id: 2 },
    },
  });
  const table = ['First', 'Southampton', 'Third', 'Fourth'].map((team_name, index) => ({
    participant_id: index + 10, team_name, position: index + 1, played: 8, goal_difference: 0, points: 10,
  }));
  table[1].participant_id = 1;
  getLeagueStandings.mockResolvedValue({ ok: true, data: { _id: 'league', league_name: 'League', table } });
  render(<MatchLive />);
  const panel = await screen.findByRole('region', { name: 'Live Table' });
  await within(panel).findByText('First');
  expect(within(panel).getByText('Third')).toBeInTheDocument();
  expect(within(panel).queryByText('Fourth')).not.toBeInTheDocument();
  const open = within(panel).getByRole('button', { name: 'View full table' });
  open.focus();
  fireEvent.click(open);
  const dialog = screen.getByRole('dialog', { name: 'Full League Standings' });
  expect(within(dialog).getByText('Fourth')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(open).toHaveFocus();
});

test('defaults to the home lineup when the page team is not in the match', async () => {
  useParams.mockReturnValue({ teamSlug: 'unknown', matchId: '19729063' });
  render(<MatchLive />);
  const lineup = await screen.findByRole('region', { name: 'Lineups' });
  expect(within(lineup).getByRole('button', { name: 'Southampton' })).toHaveAttribute('aria-pressed', 'true');
});

test('renders the backend canonical graph and refreshes it when SSE changes the match', async () => {
  const { rerender, unmount } = render(<MatchLive />);
  await waitFor(() => expect(script()).not.toBeNull());
  expect(JSON.parse(script().textContent)).toEqual(schema().graph);
  expect(document.querySelector('link[rel="canonical"]').href).toBe(schema().matchUrl);
  expect(document.querySelector('meta[property="og:url"]').content).toBe(schema().matchUrl);
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  const updatedSchema = schema('19729063', 'Updated match');
  getMatchSchema.mockResolvedValue(updatedSchema);
  useSSE.mockReturnValue({ data: { match_id: 19729063, match_status: { short_name: 'FT' } }, status: 'complete' });
  rerender(<MatchLive />);
  await waitFor(() => expect(JSON.parse(script().textContent)).toEqual(updatedSchema.graph));
  unmount();
  expect(script()).toBeNull();
});

test('ignores a late schema response when navigating to a different match', async () => {
  let resolveOld;
  getMatchSchema.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
  const { rerender } = render(<MatchLive />);
  await waitFor(() => expect(getMatchSchema).toHaveBeenCalled());
  useParams.mockReturnValue({ teamSlug: 'southampton', matchId: '19729064' });
  getMatch.mockResolvedValue({ ...match, match_id: 19729064 });
  getMatchSchema.mockResolvedValue(schema('19729064'));
  rerender(<MatchLive />);
  await waitFor(() => expect(script()).not.toBeNull());
  await act(async () => { resolveOld(schema()); });
  expect(JSON.parse(script().textContent)['@graph'][0]['@id']).toBe(
    'https://thereplay.app/southampton/match/19729064/live#event'
  );
  expect(document.querySelector('link[rel="canonical"]').href).toBe(schema('19729064').matchUrl);
});

test('a schema service failure removes obsolete structured data and is logged', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { rerender } = render(<MatchLive />);
  await waitFor(() => expect(script()).not.toBeNull());
  getMatchSchema.mockRejectedValue(new Error('Schema unavailable'));
  useSSE.mockReturnValue({ data: { match_id: 19729063, match_status: { short_name: 'POSTP' } }, status: 'open' });
  rerender(<MatchLive />);
  await waitFor(() => expect(script()).toBeNull());
  expect(document.querySelector('link[rel="canonical"]').href).toBe(schema().matchUrl);
  expect(error).toHaveBeenCalledWith('Failed to fetch match schema:', expect.any(Error));
});

test('away live pages canonicalise to the supported home match centre', async () => {
  useParams.mockReturnValue({ teamSlug: 'portsmouth', matchId: '19729063' });
  render(<MatchLive />);
  await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.href).toBe(schema().matchUrl));
  await waitFor(() => expect(document.title).toBe('Southampton: Southampton vs Portsmouth coverage | The Replay'));
  expect(document.querySelector('meta[property="og:url"]').content).toBe(schema().matchUrl);
});

test('uses the away live URL when the home club is unsupported', async () => {
  useParams.mockReturnValue({ teamSlug: 'portsmouth', matchId: '19729063' });
  getMatch.mockResolvedValue({
    ...match, teams: { home: { ...match.teams.home, supported: false }, away: match.teams.away },
  });
  getMatchSchema.mockResolvedValue({
    matchUrl: 'https://thereplay.app/portsmouth/match/19729063/live',
    graph: { '@context': 'https://schema.org', '@graph': [] },
  });
  render(<MatchLive />);
  await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.href)
    .toBe('https://thereplay.app/portsmouth/match/19729063/live'));
  await waitFor(() => expect(document.title).toBe('Portsmouth: Southampton vs Portsmouth coverage | The Replay'));
});

test('uses the report score card while retaining live scores, status and team events', async () => {
  getMatch.mockResolvedValue({
    ...match,
    score: { home: 1, away: 0 },
    events: [{ id: 1, type: 'GOAL', player_name: 'James Bree', minute: 20, team: 'home' }],
    match_status: { short_name: 'LIVE', minute: 25 },
  });
  const { rerender } = render(<MatchLive />);
  const card = await screen.findByRole('region', { name: 'Match score' });
  expect(card).toHaveClass('card', 'match-report-card');
  expect(within(card).getByText('Southampton')).toHaveClass('match-live-team-name');
  expect(within(card).getByText('Portsmouth')).toHaveClass('match-live-team-name');
  expect(within(card).getByText('1:0')).toHaveClass('match-report-score');
  expect(within(card).getByText("LIVE 25'")).toBeInTheDocument();
  expect(within(card).getByText('Sat, 17 Oct 2026')).toBeInTheDocument();
  expect(within(card).getByText('James Bree')).toBeInTheDocument();
  expect(within(card).getByRole('link', { name: /Back to team HUB/ })).toHaveAttribute('href', '/southampton');

  useSSE.mockReturnValue({
    data: { match_id: match.match_id, score: { home: 2, away: 0 }, match_status: { short_name: 'FT' } },
    status: 'complete',
  });
  rerender(<MatchLive />);
  expect(await within(card).findByText('2:0')).toBeInTheDocument();
  expect(within(card).getByText('FT')).toBeInTheDocument();
  expect(within(card).queryByText('1:0')).not.toBeInTheDocument();
});

test('merges goal commentary and shows key events in a separate card', async () => {
  getMatch.mockResolvedValue({
    ...match,
    events: [
      { id: 1, minute: 20, type: 'GOAL', player: 'James Bree', player_name: 'James Bree', team: 'home' },
      { id: 3, minute: 32, type: 'YELLOWCARD', player: 'Cameron Bragg', player_name: 'Cameron Bragg', team: 'home' },
      { id: 2, minute: 44, type: 'YELLOWREDCARD', player: 'Cameron Bragg', player_name: 'Cameron Bragg', team: 'home' },
    ],
    comments: [
      { minute: 20, order: 8, comment: 'James Bree takes a left-footed shot and scores.', is_important: true },
      { minute: 20, order: 7, comment: 'Goal! James Bree scores to make it 1-0, assisted by Finn Azaz.', is_goal: true, is_important: true },
      { minute: 44, order: 14, comment: 'Cameron Bragg receives a second yellow card.', is_important: false },
    ],
  });
  render(<MatchLive />);
  await screen.findByText(/left-footed shot and scores/);
  const goalComments = screen.getAllByRole('listitem').filter((item) =>
    within(item).queryByText(/left-footed shot and scores/));
  expect(goalComments).toHaveLength(1);
  const goalComment = goalComments[0];
  expect(goalComment).toHaveClass('goal-comment');
  expect(goalComment).toHaveTextContent('left-footed shot and scores');
  expect(goalComment).toHaveTextContent('assisted by Finn Azaz');
  expect(goalComment).toHaveTextContent('GOAL!!!');
  const dismissalComment = screen.getAllByRole('listitem').find((item) =>
    within(item).queryByText(/Cameron Bragg receives a second yellow card/));
  expect(dismissalComment).toHaveClass('important-comment');
  expect(within(dismissalComment).getByText('RED CARD')).toBeInTheDocument();
  expect(dismissalComment).toHaveTextContent('Cameron Bragg receives a second yellow card.');
  expect(dismissalComment).not.toHaveTextContent('YELLOWREDCARD');
  const eventsCard = screen.getByRole('region', { name: 'Key Events' });
  expect(within(eventsCard).getByRole('region', { name: 'Key event updates' })).toHaveAttribute('tabindex', '0');
  expect(within(eventsCard).getAllByText('Cameron Bragg')).toHaveLength(2);
  expect(within(eventsCard).getByText('🟥')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Commentary' })).toContainElement(goalComment);
});

test('previews two players in each lineup list and expands both without changing the formation', async () => {
  getMatch.mockResolvedValue({
    ...match,
    lineup: {
      home: [
        { player_id: 1, player_name: 'Starter One', formation_field: '2:1' },
        { player_id: 2, player_name: 'Starter Two', formation_field: '3:1' },
        { player_id: 3, player_name: 'Starter Three', formation_field: '4:1' },
        { player_id: 4, player_name: 'Reserve One' },
        { player_id: 5, player_name: 'Reserve Two' },
        { player_id: 6, player_name: 'Reserve Three' },
      ],
      away: [{ player_id: 7, player_name: 'Away Starter', formation_field: '2:1' }],
    },
  });
  const { rerender } = render(<MatchLive />);
  const squad = await screen.findByRole('region', { name: 'Starting XI' });
  await waitFor(() => expect(script()).not.toBeNull());
  const bench = screen.getByRole('region', { name: 'Bench' });
  expect(within(squad).getAllByRole('listitem')).toHaveLength(2);
  expect(within(bench).getAllByRole('listitem')).toHaveLength(2);
  expect(within(squad).queryByText('Starter Three')).not.toBeInTheDocument();
  expect(within(bench).queryByText('Reserve Three')).not.toBeInTheDocument();
  expect(document.querySelectorAll('.football-pitch .formation-player')).toHaveLength(3);

  const show = screen.getByRole('button', { name: 'Show all players' });
  expect(show).toHaveAttribute('aria-expanded', 'false');
  show.focus();
  fireEvent.click(show);
  expect(within(squad).getAllByRole('listitem')).toHaveLength(3);
  expect(within(bench).getAllByRole('listitem')).toHaveLength(3);
  expect(within(bench).getByText('Reserve Three')).toBeInTheDocument();
  expect(show).toHaveAttribute('aria-expanded', 'true');
  useSSE.mockReturnValue({ data: { match_id: match.match_id, score: { home: 1, away: 0 } }, status: 'open' });
  await act(async () => { rerender(<MatchLive />); });
  expect(screen.getByRole('button', { name: 'Show fewer players' })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(show);
  expect(within(squad).getAllByRole('listitem')).toHaveLength(2);
  expect(within(bench).getAllByRole('listitem')).toHaveLength(2);
  expect(show).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Portsmouth' }));
  expect(screen.queryByRole('button', { name: 'Show all players' })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Bench' })).toHaveTextContent('No bench players available');
});

test('shows counted pitch badges, replaces yellow with red on live updates, and leaves the bench unchanged', async () => {
  const events = [
    { id: 1, type: 'GOAL', player_id: 1, related_player_id: 2, team: 'home', minute: 20 },
    { id: 2, type: 'GOAL', player_id: 1, related_player_id: 2, team: 'home' },
    { id: 3, type: 'YELLOWCARD', player_id: 1, team: 'home' },
    { id: 4, type: 'SUBSTITUTION', player_id: 3, player_name: 'Bench Player', related_player_id: 1, related_player_name: 'James Bree', team: 'home', minute: 90, extra_minute: 2 },
    { id: 5, type: 'GOAL', player_id: 3, team: 'home' },
    { id: 6, type: 'YELLOWCARD', player_id: 4, team: 'away' },
    { id: 8, type: 'OWNGOAL', player_id: 1, team: 'away' },
  ];
  getMatch.mockResolvedValue({
    ...match, events,
    player_ratings: [
      { player_id: 1, rating: 7.8 },
      { player_id: 3, rating: 6.5 },
    ],
    lineup: {
      home: [
        { player_id: 1, player_name: 'James Bree', formation_field: '2:1' },
        { player_id: 2, player_name: 'Finn Azaz', formation_field: '4:1' },
        { player_id: 3, player_name: 'Bench Player' },
      ],
      away: [{ player_id: 4, player_name: 'Away Player', formation_field: '2:1' }],
    },
  });
  const { rerender } = render(<MatchLive />);
  await screen.findByText('Commentary');
  expect(screen.getByRole('region', { name: 'Lineups' })).toBeInTheDocument();
  expect(screen.getAllByRole('img', { name: '2 goals' })).toHaveLength(1);
  expect(screen.getByRole('img', { name: '2 goals' })).toHaveTextContent('2');
  expect(screen.getAllByRole('img', { name: '2 assists' })).toHaveLength(1);
  expect(screen.getByRole('img', { name: '2 assists' })).toHaveTextContent('2');
  expect(screen.getByRole('img', { name: 'Yellow card' })).toBeInTheDocument();
  expect(within(screen.getByRole('img', { name: '2 goals' })).getByAltText('')).toHaveAttribute('src', 'goal.svg');
  expect(within(screen.getByRole('img', { name: '2 assists' })).getByAltText('')).toHaveAttribute('src', 'assist.svg');
  expect(within(screen.getByRole('img', { name: 'Yellow card' })).getByAltText('')).toHaveAttribute('src', 'yellow-card.svg');
  expect(screen.getByRole('img', { name: '1 own goal' })).toHaveClass('lineup-own-goal-badge');
  expect(within(screen.getByRole('img', { name: '1 own goal' })).getByAltText('')).toHaveAttribute('src', 'own-goal.svg');
  expect(screen.queryByRole('img', { name: '1 goal' })).not.toBeInTheDocument();
  expect(screen.getAllByText('↓')).toHaveLength(2);
  const squad = screen.getByRole('region', { name: 'Starting XI' });
  const bench = screen.getByRole('region', { name: 'Bench' });
  expect(within(squad).getAllByRole('listitem')).toHaveLength(2);
  expect(within(squad).getByText('James Bree')).toHaveClass('squad-player-full-name');
  expect(within(squad).getByLabelText('Player rating: 7.8')).toHaveClass('squad-player-match-rating');
  expect(within(bench).getByLabelText('Player rating: 6.5')).toHaveClass('bench-player-match-rating');
  expect(screen.getAllByLabelText(/Player rating:/)).toHaveLength(2);
  expect(screen.getAllByText('7.8')).toHaveLength(1);
  expect(screen.getAllByText('6.5')).toHaveLength(1);
  expect(within(bench).getAllByRole('listitem')).toHaveLength(1);
  expect(within(bench).getByText('Bench Player')).toHaveClass('bench-player-full-name');
  expect(within(bench).getByRole('listitem')).toHaveClass('bench-player');
  expect(within(bench).getByRole('listitem')).not.toHaveClass('formation-player');
  expect(within(bench).getByLabelText('Substituted on')).toHaveClass('bench-player-substitution');
  expect(within(bench).getByLabelText('Substituted on')).toHaveTextContent("90+2'for James Bree");
  expect(within(squad).getByLabelText('Substituted off')).toHaveTextContent("90+2'replaced by Bench Player");
  expect(within(squad).getAllByLabelText('Goal')[0]).toHaveTextContent("20'");
  expect(within(squad).getAllByLabelText('Assist')[0]).toHaveTextContent("20'");

  useSSE.mockReturnValue({
    data: { match_id: match.match_id, events: [...events, { id: 7, type: 'YELLOWREDCARD', player_id: 1, team: 'home' }] },
    status: 'open',
  });
  rerender(<MatchLive />);
  expect(await screen.findByRole('img', { name: 'Red card' })).toBeInTheDocument();
  expect(within(screen.getByRole('img', { name: 'Red card' })).getByAltText('')).toHaveAttribute('src', 'red-card.svg');
  expect(screen.queryByRole('img', { name: 'Yellow card' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Portsmouth' }));
  expect(within(screen.getByRole('region', { name: 'Starting XI' })).getByText('Away Player')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Bench' })).toHaveTextContent('No bench players available');
  expect(screen.getByRole('img', { name: 'Yellow card' })).toBeInTheDocument();
  expect(screen.queryByRole('img', { name: 'Red card' })).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: '2 goals' })).not.toBeInTheDocument();
});
