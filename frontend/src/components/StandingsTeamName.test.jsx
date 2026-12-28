import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StandingsTeamName from './StandingsTeamName';

test('only links teams with an authoritative supported slug', () => {
  const { rerender } = render(<MemoryRouter><StandingsTeamName entry={{
    participant_id: 65, team_name: 'Southampton', team_slug: 'southampton', supported: true,
  }} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Southampton' })).toHaveAttribute('href', '/southampton');
  rerender(<MemoryRouter><StandingsTeamName entry={{
    participant_id: 66, team_name: 'Other', team_slug: 'other', supported: false,
  }} /></MemoryRouter>);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.getByText('Other')).toBeInTheDocument();
  rerender(<MemoryRouter><StandingsTeamName entry={{
    participant_id: 67, team_name: 'Unknown', supported: true,
  }} /></MemoryRouter>);
  expect(screen.queryByRole('link')).toBeNull();
});
