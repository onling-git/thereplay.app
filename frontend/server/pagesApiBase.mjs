export function pagesApiBase(env, production) {
  return (production ? env.PRODUCTION_API_BASE : env.STAGING_API_BASE)
    || env.API_BASE || env.REACT_APP_API_BASE
    || (production
      ? 'https://virtuous-exploration-production.up.railway.app'
      : 'https://virtuous-exploration-staging.up.railway.app');
}
