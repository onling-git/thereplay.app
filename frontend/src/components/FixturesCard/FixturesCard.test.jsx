import { render, screen } from '@testing-library/react';
import FixturesCard from './FixturesCard';

jest.mock('react-router-dom', () => ({ Link: ({ to, children }) => <a href={to}>{children}</a> }));
const Link = ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>;
const matchInfo = {
  match_id: 123, date: '2026-10-20T15:00:00Z', status: 'FT',
  home_game: true, opponent_name: 'Portsmouth', opponent_slug: 'portsmouth'
};

test('shows a report link only for an available team report', () => {
  const props = { teamName: 'Southampton', teamSlug: 'southampton', type: 'last', loadScout: false, linkComponent: Link };
  const { rerender } = render(<FixturesCard {...props} matchInfo={matchInfo} />);
  expect(screen.queryByRole('link', { name: 'Match report' })).not.toBeInTheDocument();
  rerender(<FixturesCard {...props} matchInfo={{ ...matchInfo, report_available: true }} />);
  expect(screen.getByRole('link', { name: 'Match report' })).toHaveAttribute('href', '/southampton/match/123/report');
  rerender(<FixturesCard {...props} type="next" matchInfo={{ ...matchInfo, report_available: true }} />);
  expect(screen.queryByRole('link', { name: 'Match report' })).not.toBeInTheDocument();
});
