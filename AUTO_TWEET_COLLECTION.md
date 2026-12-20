# Fan tweets and X report publishing

The fan hashtag feed continues to use TwitterAPI.io. The official X API is used
only for report publishing.

## Reporter collection

Automatic live and pre-report reporter collection is retired, and report
generation no longer supplies stored reporter or fan posts to AI providers.
Legacy collection modules and reporter settings remain as inactive backup code;
they are not used by the live cron or report preparation. Existing posts and
embedded copies remain until the 30-day retention process removes them.

## Publishing

`X_REPORT_PUBLISH_MODE` defaults to `off`. With `dry-run` or `live`, newly
created reports are queued in the report document; updating an existing report
does not create another post. The post contains the headline, the team's
primary hashtag and its public team-specific report URL. A missing hashtag,
invalid link, or unlinked/non-public match is recorded as a failure.

The worker claims reports atomically. A report save triggers it immediately;
the cron worker also checks pending reports every minute when `ENABLE_CRON`
is enabled. Rate-limit responses are retried up to three attempts with a
15-minute interval. An ambiguous timeout, server error, or interrupted
in-flight request is marked `uncertain` and is not automatically retried:
check the account before taking manual action. `sending`, `failed`, and
`uncertain` states require operational attention. Reports remain available
even if publishing fails.

`dry-run` records the generated text without calling X; it does not switch
to a real post when the mode changes. Live publishing on staging requires
`X_REPORT_ALLOW_STAGING_LIVE=true` and an explicitly configured non-production
site URL. Use a separate staging database and preferably a separate test account
and app. Staging may connect the production X account with explicit operator
approval, but its tokens can post to the real account and must be treated as
production-sensitive credentials. Keep publication off until a live test is
explicitly approved. Never point staging at the production database. The optional
`X_REPORT_SITE_URL` must be an HTTPS origin and defaults to
`https://thereplay.app`.

### OAuth 2.0 connection

Create a confidential X app with read and write permission. Register the exact
backend callback URL ending in `/api/x-oauth/callback`; staging and production
must use their respective backend origins. Set `X_OAUTH_CLIENT_ID`,
`X_OAUTH_CLIENT_SECRET`, `X_OAUTH_REDIRECT_URI`, `X_OAUTH_EXPECTED_USERNAME`
(without `@`), and `X_OAUTH_ENCRYPTION_KEY` in the relevant Railway service.
The encryption key must be 32 random bytes, base64 encoded; generate it
privately with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
Use separate encryption keys for staging and production; separate X app
credentials and a test account are preferred. If one app is used for both
environments, register each callback separately and protect its shared client
secret in both environments. Keep each encryption key secret and stable:
changing or losing it requires reconnecting that environment's X account.

With publishing still off, a super admin can open **X Connection** in the admin
panel and authorize the app. The callback validates an expiring one-use PKCE
state, exchanges the code, and checks `/2/users/me` against the configured
username before saving encrypted tokens. The user lookup can incur an X API
charge. The connection requests `tweet.read`, `tweet.write`, `users.read` and
`offline.access`; no DM scope is requested. The application stores access and
refresh tokens encrypted in MongoDB, and keeps the encryption key in Railway.
Do not enable `simple-oauth2` client or request-options debug logging: those
logs can expose credentials. Callback query strings must also be excluded from
proxy and access logs.

Access tokens are refreshed when needed. A database claim prevents concurrent
refreshes. If refresh fails or its outcome is ambiguous, the claim remains and
the account must be reconnected; this avoids reusing a possibly rotated refresh
token. The admin connection status flags this condition. Reconnecting does not
requeue failed reports. Review X and the report publication state before any
manual retry, especially for `uncertain` posts.

For a supervised one-off staging test, set `X_STAGING_TEST_POST_ENABLED=true`
and `X_STAGING_TEST_SITE_URL` to the exact HTTPS Cloudflare preview origin
ending in `.thereplay-app.pages.dev`. This independent switch requires staging,
and report publication mode must remain `off` or `dry-run`. A super admin can
GET `/api/x-oauth/staging-test/:matchId` for a labelled preview, then POST to
that endpoint with `{"confirmation":"POST TEST"}` only after explicitly
approving the public post. Only linked, covered Southampton reports are accepted.
Each match has a durable one-attempt claim; a timeout or interrupted request
must be reconciled on X before any further action. Disable the switch after
the test. This action publishes a real post and may incur X charges.

## Cost and testing

Set a spending limit in the X developer console before enabling paid use.
X publishing requests and the separate TwitterAPI.io fan feed have their own
costs and limits. Keep live publishing off until credentials, access, policy
compliance and a small-budget live test have been verified.

Offline tests use mocked responses and do not contact X:

```text
node --test test_x_staging_fixture.js test_x_report_publisher.js test_report_pipeline_v4.js test_report_controller_v4.js
```

For a deployed staging check, temporarily set
`X_FIXTURE_DIAGNOSTIC_ENABLED=true`, then send an authenticated POST to
`/api/admin/diagnostics/x-fixture` with the existing admin API key in the
`x-api-key` header. The endpoint is unavailable outside staging or without
the explicit flag. It runs only the fixed fixture test file in an isolated
child process without production credentials, database access, or X calls.
Disable the flag again after testing. The diagnostic does not test a real
database, live API, or live posting.
