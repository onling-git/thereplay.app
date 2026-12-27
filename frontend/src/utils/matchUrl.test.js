import { getAbsoluteMatchUrl, getMatchUrl } from './matchUrl.mjs';

test('builds explicit live and report URLs with encoded path segments', () => {
  expect(getMatchUrl(123, 'southampton')).toBe('/southampton/match/123/live');
  expect(getMatchUrl(123, 'southampton', 'report')).toBe('/southampton/match/123/report');
  expect(getAbsoluteMatchUrl('1/2', 'team name')).toBe('https://thereplay.app/team%20name/match/1%2F2/live');
  expect(() => getMatchUrl(123, 'southampton', 'bare')).toThrow();
  expect(() => getMatchUrl(123, '')).toThrow();
});
