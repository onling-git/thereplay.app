import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LiveScoreCards from './LiveScoreCards';

jest.mock('../Favorites/FavoriteButton', () => () => null);

test('links supported clubs to their hubs while retaining a match centre link', () => {
  render(<MemoryRouter><LiveScoreCards matches={[{
    id: 123, status: 'finished', score: { home: 2, away: 1 },
    teams: {
      home: { team_name: 'Southampton', team_slug: 'southampton', supported: true },
      away: { team_name: 'Other', team_slug: 'other', supported: false },
    },
  }]} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Southampton' })).toHaveAttribute('href', '/southampton');
  expect(screen.queryByRole('link', { name: 'Other' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Match centre' })).toHaveAttribute('href', '/southampton/match/123/live');
});
