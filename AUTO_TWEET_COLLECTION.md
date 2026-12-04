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
site URL. Use a separate staging database and test account, and do not point
staging at production data or use production account credentials. For live
mode configure the app's OAuth 1.0a read/write keys
and user access tokens: `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, and
`X_ACCESS_TOKEN_SECRET`. The optional `X_REPORT_SITE_URL` must be an HTTPS
origin and defaults to `https://thereplay.app`.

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
