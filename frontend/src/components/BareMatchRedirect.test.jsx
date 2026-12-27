import { render } from '@testing-library/react';
import { Navigate, useParams } from 'react-router-dom';
import BareMatchRedirect from './BareMatchRedirect';

jest.mock('react-router-dom', () => ({
  useParams: jest.fn(),
  Navigate: jest.fn(() => null),
}));

test('replaces a bare match URL with the live route without rendering content', () => {
  useParams.mockReturnValue({ teamSlug: 'southampton', matchId: '123' });
  const { container } = render(<BareMatchRedirect />);
  expect(Navigate.mock.calls[0][0]).toEqual({ to: '/southampton/match/123/live', replace: true });
  expect(container).toBeEmptyDOMElement();
});
