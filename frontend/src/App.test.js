import { render, screen, waitFor } from '@testing-library/react';
import App from './App';

jest.mock('./contexts/AuthContext.js', () => ({ AuthProvider: ({ children }) => children }));
jest.mock('./contexts/SubscriptionContext', () => ({ SubscriptionProvider: ({ children }) => children }));
jest.mock('./contexts/AdSenseContext', () => ({ AdSenseProvider: ({ children }) => children }));
jest.mock('./hooks/useTeamOnboarding', () => ({
  useTeamOnboarding: () => ({ showOnboarding: false }),
}));
jest.mock('./components/MainLayout/MainLayout', () => {
  const { Outlet } = require('react-router-dom');
  return () => <Outlet />;
});
jest.mock('./pages/MatchLive', () => () => <h1>Live match centre</h1>);
jest.mock('./pages/MatchReport', () => () => <h1>Match report</h1>);
jest.mock('./components/CookieConsent', () => ({
  CookieConsentBanner: () => null,
  CookieSettingsButton: () => null,
}));
jest.mock('./components/LegalLinks/LegalLinks', () => () => null);
jest.mock('./components/TeamOnboarding/TeamOnboarding', () => () => null);
jest.mock('./utils/adSenseFooterProtection', () => () => {});

beforeEach(() => {
  window.history.replaceState({}, '', '/');
});

test('a bare match URL replace-navigates to the live match centre', async () => {
  window.history.replaceState({}, '', '/southampton/match/123');
  const historyLength = window.history.length;
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Live match centre' })).toBeInTheDocument();
  await waitFor(() => expect(window.location.pathname).toBe('/southampton/match/123/live'));
  expect(window.history.length).toBe(historyLength);
});

test('a report URL renders the report rather than redirecting to live', () => {
  window.history.replaceState({}, '', '/southampton/match/123/report');
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Match report' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/southampton/match/123/report');
});
