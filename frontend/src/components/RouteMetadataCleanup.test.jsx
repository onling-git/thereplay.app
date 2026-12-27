import { render } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import RouteMetadataCleanup from './RouteMetadataCleanup';

jest.mock('react-router-dom', () => ({ useLocation: jest.fn() }));

test('removes initial server metadata on navigation even when page content is gated', () => {
  useLocation.mockReturnValue({ pathname: '/southampton/match/123/live' });
  document.head.insertAdjacentHTML('beforeend', '<link rel="canonical" data-live-match-canonical href="https://thereplay.app/southampton/match/123/live"><meta property="og:url" data-live-match-og content="https://thereplay.app/southampton/match/123/live"><script data-server-live-match></script>');
  const { rerender } = render(<RouteMetadataCleanup />);
  expect(document.querySelector('link[rel="canonical"]')).not.toBeNull();
  useLocation.mockReturnValue({ pathname: '/news' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelector('link[rel="canonical"]')).toBeNull();
  expect(document.querySelector('meta[property="og:url"]').content).toBe('https://thereplay.app/news');
  expect(document.title).toBe('Football News | The Replay');
  expect(document.querySelector('script[data-server-live-match]')).toBeNull();
});

test('does not remove metadata owned by an active React page on route changes', () => {
  useLocation.mockReturnValue({ pathname: '/southampton/match/123/live' });
  const { rerender } = render(<RouteMetadataCleanup />);
  document.head.insertAdjacentHTML('beforeend', '<link rel="canonical" data-match-canonical href="https://thereplay.app/southampton/match/123/live">');
  useLocation.mockReturnValue({ pathname: '/portsmouth/match/123/live' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelector('link[data-match-canonical]')).not.toBeNull();
  document.querySelector('link[data-match-canonical]').remove();
});
