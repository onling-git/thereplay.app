const RESERVED = new Set([
  'teams', 'news', 'fixtures', 'account', 'admin', 'subscription', 'followed-fixtures',
  'privacy-policy', 'cookie-policy', 'terms-of-service', 'attribution-copyright-policy',
  'league',
]);

export function routeCanonical(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/fixtures' || path === '/followed-fixtures' || /^\/league\/\d+\/fixtures$/i.test(path)) {
    return `https://thereplay.app${path}`;
  }
  const team = path.match(/^\/([a-z0-9-]+)(?:\/community(?:\/[a-z0-9]+)?)?$/i);
  if (team && !RESERVED.has(team[1].toLowerCase())) return `https://thereplay.app${path}`;
  return null;
}
