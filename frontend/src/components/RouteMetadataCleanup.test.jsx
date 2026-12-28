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

test('replaces keywords on navigation and removes stale team keywords while a new page loads', () => {
  useLocation.mockReturnValue({ pathname: '/southampton/news' });
  document.head.insertAdjacentHTML('beforeend', '<meta name="keywords" content="Southampton news, Championship news">');
  const { rerender } = render(<RouteMetadataCleanup />);
  useLocation.mockReturnValue({ pathname: '/portsmouth/match/123/live' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelector('meta[name="keywords"]')).toBeNull();
  useLocation.mockReturnValue({ pathname: '/fixtures' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelectorAll('meta[name="keywords"]')).toHaveLength(1);
  expect(document.querySelector('meta[name="keywords"]').content).toBe('football fixtures, upcoming football matches, match schedule');
  useLocation.mockReturnValue({ pathname: '/account' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelector('meta[name="keywords"]')).toBeNull();
});

test('updates route canonicals and removes followed fixtures noindex on navigation', () => {
  document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="nofollow">');
  useLocation.mockReturnValue({ pathname: '/southampton' });
  const { rerender, unmount } = render(<RouteMetadataCleanup />);
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  expect(document.querySelector('link[rel="canonical"]').href).toBe('https://thereplay.app/southampton');
  useLocation.mockReturnValue({ pathname: '/followed-fixtures' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  expect(document.querySelector('link[rel="canonical"]').href).toBe('https://thereplay.app/followed-fixtures');
  expect(document.querySelector('meta[data-followed-fixtures-robots]').content).toBe('noindex');
  useLocation.mockReturnValue({ pathname: '/southampton/community/123' });
  rerender(<RouteMetadataCleanup />);
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  expect(document.querySelector('link[rel="canonical"]').href).toBe('https://thereplay.app/southampton/community/123');
  expect(document.querySelector('meta[data-followed-fixtures-robots]')).toBeNull();
  expect(document.querySelector('meta[name="robots"][content="nofollow"]')).not.toBeNull();
  unmount();
  document.querySelector('meta[name="robots"][content="nofollow"]').remove();
  document.querySelector('link[data-route-canonical]').remove();
});
