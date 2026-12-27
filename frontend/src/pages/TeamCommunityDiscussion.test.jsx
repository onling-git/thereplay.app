import { render, screen, waitFor } from '@testing-library/react';
import { useParams } from 'react-router-dom';
import TeamCommunityDiscussion from './TeamCommunityDiscussion';
import { getTeamCoverage } from '../api';

jest.mock('react-router-dom', () => ({
  useParams: jest.fn(),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
jest.mock('../components/TeamHubCommunity', () => ({
  TeamHubCommunitySection: ({ teamSlug }) => <div>Discussions for {teamSlug}</div>,
  TeamHubDiscussionView: ({ teamSlug, discussionId, teamName }) => <div>{teamSlug} discussion {discussionId} {teamName}</div>,
}));
jest.mock('../api', () => ({ getTeamCoverage: jest.fn() }));
beforeEach(() => {
  getTeamCoverage.mockResolvedValue({ teams: [
    { slug: 'manchester-city', name: 'Manchester City' }, { slug: 'arsenal', name: 'Arsenal' },
  ] });
});

test('opens the community list for the team in the URL', async () => {
  useParams.mockReturnValue({ teamSlug: 'manchester-city' });
  render(<TeamCommunityDiscussion />);

  expect(screen.getByRole('heading', { name: 'manchester city Community' })).toBeInTheDocument();
  expect(screen.getByText('Discussions for manchester-city')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to team hub' })).toHaveAttribute('href', '/manchester-city');
  await waitFor(() => expect(document.title).toBe('Manchester City Community | The Replay'));
});

test('preserves individual team discussion pages', async () => {
  useParams.mockReturnValue({ teamSlug: 'arsenal', discussionId: 'discussion-123' });
  render(<TeamCommunityDiscussion />);

  expect(await screen.findByText('arsenal discussion discussion-123 Arsenal')).toBeInTheDocument();
  expect(screen.queryByText('Discussions for arsenal')).not.toBeInTheDocument();
});