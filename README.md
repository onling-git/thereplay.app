# The Replay - Football App with Stripe Subscriptions

A full-stack football application with premium subscription features powered by Stripe.

### Public coverage boundaries

Public team, fixture, match, news, report/RSS, standings, cup and sitemap reads use
the configured coverage catalogue. Uninitialized coverage returns HTTP 503;
disabled clubs and competitions return HTTP 404 on direct public routes.
Fixtures require an enabled competition and at least one supported club, with
filters applied before pagination, counts and grouping. Foreign opponents remain
visible inside supported fixtures/standings but have `supported: false` and no
independent public club/report access. `/api/teams/coverage` exposes supported
club metadata. Public reads use `Cache-Control: no-store`; SSE checks coverage
again on each update. Admin jobs and internal model reads remain independent.

Focused offline validation: `cd backend; node --test test_public_coverage.js`.

## Features

### Free Features
- ✅ Live Scores
- ✅ Basic Match Information
- ✅ Team Following (Single Team)

### Premium Features (Monthly/Yearly Subscription)
- 🔒 Premium Statistics & Analytics
- 🔒 Follow Multiple Teams
- 🔒 Ad-Free Experience
- 🔒 Push Notifications
- 🔒 Exclusive Content
- 🔒 API Access (Yearly subscribers only)

## News URLs

General football news remains at `/news`, including its league filter.
Team news uses `/:teamSlug/news`, for example `/southampton/news`, with the
existing team-news API. Each team's public match reports are merged with RSS
stories by publication date.

Team slugs now normalize ampersands as `and` (for example
`/brighton-and-hove-albion`) and collapse duplicate separators. Backend route
resolution accepts legacy stored variants (for example
`/brighton--hove-albion`) for compatibility.

Old `/news?team=southampton` links redirect permanently (301) through Cloudflare
Pages Functions. Client-side navigation and local development also replace the
old URL with `/southampton/news`. Other query parameters are retained; general
news URLs without a team do not redirect. Deploy the frontend with its Pages
Functions to enable the server redirect.

## Application logging

Frontend and backend application code keeps warnings and errors for actionable
diagnostics, without routine console debug/progress messages or payload dumps.
Maintenance scripts and diagnostic/test tools retain their useful console output.
Backend HTTP access logging remains enabled.

## Match report generation and usage

Automatic generation and direct report regeneration are disabled on staging
(detected by `NODE_ENV` or `RAILWAY_ENVIRONMENT_NAME`). Authenticated admins
can manually generate private V2, V3 or V4 drafts from Report Testing, then
explicitly promote a draft to the report visible in that environment. Drafts
require configured AI credentials and incur provider charges. Setting
`REPORT_GENERATION_ENABLED=false` disables even manual drafts in any environment.
Report eligibility requires the public coverage policy below and the team-level
**Match reports** switch in Admin > Team Management. This switch defaults off
for every team, including newly discovered teams. Enable Southampton explicitly
after deployment. Competition report switches and global restrictions still
apply. The team switch also applies to manual drafts and regeneration.
Enabling a team schedules automatic reports only for fixtures kicking off after
the switch was enabled; re-enabling resets that cutoff. An administrator may
explicitly regenerate an older fixture while the team is enabled. Disabling a
team does not remove existing reports, links or sitemap entries. A request
already in progress may still complete and incur charges.
Report eligibility is based on coverage, not a club's country field; Welsh
clubs playing in supported English leagues can be eligible.
Stored reports outside public coverage remain available to administrators but
are not publicly listed or served.

### Public coverage and enrichment

The League & Country Management admin area is authoritative. Domestic leagues
define public clubs from their current-season membership. Country switches gate
domestic leagues without resetting league preferences. Cups and international
competitions cover fixtures involving those clubs, but never make every
opponent a public club. AI reports require a public club and an enabled
competition with reports selected.

Initial launch coverage comprises Premier League (8), Championship (9), League
One (12), League Two (14), and National League (17), with FA Cup (24) and
Carabao Cup (27) coverage for those clubs. Opponents remain available as match
context but cannot be discovered, followed, or opened as standalone public
clubs unless their domestic league is also enabled.

Run **Initialize five-league launch coverage** once in admin before exposing
this release publicly. Until initialization succeeds, coverage fails closed
with an explicit unavailable response. **Refresh from Sportmonks** discovers
subscription changes and refreshes membership; newly discovered competitions
remain disabled until approved. An intentionally empty selection means no
coverage, never a worldwide fallback. Scheduled catalogue refreshes run every
six hours when cron is enabled. Provider refresh errors are surfaced without
interpreting a failed request as loss of all access.

Metadata enrichment runs every 15 minutes for a bounded batch of supported
upcoming fixtures. It refreshes stale or incomplete metadata even if kickoff
has not changed and preserves existing values omitted by lightweight provider
responses. Foreign opponent data may be fetched for these matches without
enabling foreign hubs, routine social collection, or opponent reports.
Enabling reports does not automatically backfill historical fixtures; explicit
single-report regeneration remains subject to club and competition eligibility.

Automatic generation skips matches without a confirmed, consistent full-time
result before starting a generation trace or AI request. Failed paid V4 attempts
have a six-hour automatic retry cooldown; explicit single-report regeneration
can bypass this cooldown, but not the staging, team or competition restrictions.

Run 1 uses OpenAI `gpt-6-luna` unless `INTERPRETATION_MODEL` overrides it.
The V4 final reporter defaults to Claude (`CLAUDE_REPORT_MODEL`, default
`claude-opus-5-5`). Provider-side prompt caching may affect request costs.
An existing `INTERPRETATION_MODEL` environment setting takes precedence over
the default and must be updated separately when deploying the model change.

V4 publication and staging entry points share a MongoDB-backed match/team claim.
Concurrent generation returns HTTP 409 before duplicate AI work starts. Claims
renew every 30 seconds, expire after 10 minutes without renewal after a crash,
and are checked before paid runs and publication. Ordinary automatic triggers
reuse existing V4 reports from the selected provider, even after prompt edits.
The single-report generate endpoint remains an intentional regeneration action;
draft generation remains explicit. No migration or historical regeneration
is performed by this change.

Reporter posts are no longer collected for matches or supplied to report
generation. The separate X hashtag feed and X report publishing
remain independent. Previously collected posts and embedded copies remain
subject to the existing retention policy; old article text is not rewritten.
X report publishing defaults to Southampton (Sportmonks team ID 65) only.
`X_REPORT_ALLOWED_TEAM_IDS` can explicitly list additional numeric IDs, separated
by commas. Only allowed teams are queued or sent; already-pending reports for
other teams remain pending and could post if those teams are later allowed.
Invalid allowlists prevent X posting but do not prevent reports from being saved.
The global `X_REPORT_PUBLISH_MODE` still defaults to `off`; this does not enable
live posting or affect the fan feed.
If an old article is regenerated, stored embedded copies remain historical
records until expiry; they are not sources for the regenerated article.
Home and away reports run concurrently.
The two-minute final-whistle-to-publication goal is not a guaranteed deadline:
match-status polling currently runs every two minutes, followed by provider
match data preparation and AI latency.

Tweet retention is 30 days from the original post's `created_at`, not its fetch
date. A startup cleanup and one-minute sweep delete expired tweet records and
remove expired embedded copies from live reports, draft reports and generation
traces, including raw interpretation prompts that contain expired tweets.
Undated legacy snapshot copies are removed because their retention age cannot
be verified. Published article text, source credits/links and usage metadata are
preserved. Cleanup runs even when `ENABLE_CRON` is disabled, retries logged
failures on the next sweep, and clears existing expired data after deployment.
Deletion is asynchronous (normally within a minute while the service is running);
this policy applies to the live database, not historical database backups.
For the hashtag feed, set `BLIPBIRD_API_KEY` on the backend and restart to opt
into paid X reads. Search is billed per result returned, before local filtering.
Unset it to restore the legacy `TWITTERAPI_KEY` configuration. TwitterAPI.io
has shut down, so that configuration can no longer refresh the feed.

### On-demand staging team refresh

`backend/scripts/refresh_staging_team_data.js` copies Southampton (65) and
Notts County (98) fixtures and linked team-perspective reports for their latest
domestic season from `fulltime` into `fulltime-staging`. It uses the season
name of each team's latest domestic match through today and includes matching
cup fixtures. It does not generate reports, modify production, change staging
coverage settings, or copy creator accounts/comments. Copied reports omit X
publication state and creator-comment IDs; other staging report links remain
in place. Existing staging match data is refreshed from production.

Set `PRODUCTION_READ_URI` and `STAGING_WRITE_URI` privately in the shell; use
a read-only production database account and a staging-only write account. Do
not commit or print credentials. From `backend`, run:

```
node scripts/refresh_staging_team_data.js
node scripts/refresh_staging_team_data.js --apply
```

The first command is a read-only preview. The second requires an interactive
terminal if staging reports conflict: it shows both headlines and asks whether
to keep or replace each report, or quit before any writes. A later refresh will
also ask about reports copied previously. Database names, linked reports and
duplicate records are checked before writing. A concurrent report change
aborts a replacement; the refresh is not transactional, so an error during
application may leave earlier writes completed. Review the error and rerun.
Staging must already have the teams and appropriate public coverage enabled;
league tables, other teams' reports and production creator comments are not
copied. Staging report generation is manual-draft-only.

For ongoing Southampton live-match testing, set
`STAGING_SOUTHAMPTON_LIVE_SYNC=true` and `STAGING_PRODUCTION_READ_URI` to a
**read-only** MongoDB connection to the `fulltime` production database. The
backend must be running in staging against `fulltime-staging`. This job runs
independently of `ENABLE_CRON`, immediately at startup and every two minutes:
it copies Southampton fixtures within one hour before to six hours after
kickoff, including provider match commentary, scores, events and statistics.
It preserves staging report links, drafts and creator comments, and never
copies reports or writes to production. Other teams, including Notts County,
are not synchronized unless they are Southampton's opponent in that fixture.
Updates are as fresh as the production match data plus up to two minutes and
network delays; source outages are logged and retried on the next tick.
Use a staging-only target account and a production read-only account, and
disable the flag when testing ends. This job does not enable automatic report
generation, the X posting worker, or the other cron jobs.

Matches finishing after extra time (`AET`) or penalties (`FT_PEN`/`FTP`) count as
finished for the instant trigger, missing-report monitors, the backup sweep and
the webhook. Shootout kicks are excluded from the goal ledger; the shootout
score and winner are passed as authoritative facts, so a level score settled on
penalties is reported as a win or loss on penalties rather than a draw. Scored
penalties during the match count toward score reconciliation; missed and
rescinded penalties do not.

Generation traces record `trigger`, `forced`, and `published_at` (after saving).
Each run's `requests` records initial/repair calls, provider, model, response ID,
stop reason, timestamps and the provider's raw `usage`. Claude usage includes
input/output and cache-write/cache-read tokens; OpenAI includes prompt/completion
and cached/reasoning details when supplied. Missing usage is null, not zero;
exact currency costs are not inferred from absent usage or hardcoded pricing.
Internal HTTP callers identify their trigger with `x-report-trigger`.

The instructions in `backend/report-context` separate interpretation, output
shape, editorial rules, style and creator evidence. Match and team data are
assembled dynamically in code, not stored as static facts in these files.
Changes to context files apply on process restart and must be tested with
representative matches. Prompt hashes and versions are retained in traces.

Only the V4 final writer's stable editorial instructions use Claude's explicit
five-minute prefix cache. Club identity and the complete indented dossier follow
the breakpoint. Read/write usage must be measured after deployment; concurrent
cold requests can miss the cache. Dossier fields, JSON formatting and the repeated
report-guidance block are deliberately unchanged pending a separate quality
review. Batch processing is not enabled. Score validation allows winner-first
and club-perspective scores and does not demand a literal score where prose
already describes the result; explicit contradictory final scores still repair.

Confirmed dismissals are passed to both V4 interpretation and the writer, which
is instructed to include them in the main narrative without inventing their
effect. A best-effort name-and-wording check requests at most one correction if
it cannot find a dismissal there. If that check still fails, the validated report
can be published; a warning is logged and recorded in the generation trace (and
shown in the staging draft evidence panel). The check is heuristic, so warnings
need editorial review and are not proof that the report omitted an event.
Correction calls may add latency and provider usage. Existing hard validation
errors still stop generation if they cannot be corrected.

## Creator commentary pilot

Creator commentary is an experimental, super-admin-only pilot and is disabled
unless the backend has `CREATOR_COMMENTARY_ENABLED=true`. When enabled, a
signed-in super admin can publish a comment from a covered team's match
commentary page, and can hide a published comment. Comments are stored
separately from provider commentary and displayed in the timeline with the
author's display name, match minute when available, and posting time. The page
refreshes creator comments every ten seconds. Setting the flag to anything
other than `true` disables the endpoints without deleting existing comments.

The author can edit their own published comment until that team's published
report or staging draft exists. Editing is unavailable while a V4 report is
being generated for that team. Previous text and the editor are retained in a
private edit history. The comment editor requests the browser's built-in
spellcheck; availability depends on the browser and its language settings.

When the flag is enabled, V4 report generation supplies all (up to 100)
published comments for the focused match and team to both the interpreter
and report writer. Source-linked creator observations from the interpreter are
also included in the writer dossier.
Only comments published by the report generation start time are eligible.
If more than 100 comments are eligible, generation stops with an error rather
than silently dropping earlier comments. More comments increase model input cost.
Comments are individual observations, not authoritative match facts. The
writer incorporates relevant observations in the report's own voice, without
referring to the commentary or provider. A direct quote is optional and should
add distinctive, self-contained value. The writer may select one exact excerpt
and its position; the server verifies the excerpt, requires a named author, and
inserts attribution before the final paragraph. An invalid selection is discarded
and logged without blocking the report. An unverified quotation written
directly into the report prose instead fails generation. All supplied comment
IDs are stored on the report as possible sources, including comments not
quoted, so a hidden comment can be traced conservatively.

The super-admin commentary page can list live reports and staged drafts that
received hidden comments. Hiding a comment does not edit or remove reports.
This list is calculated from stored source IDs, not a notification or a
completed-review workflow. A report being generated when a comment is hidden
may appear later; check again after generation. On staging, use a V4 manual
draft to test creator evidence; automatic report generation remains disabled.

This pilot does not yet support creator invitations, creator agreements, blogs,
personal X posting, or earnings. It has not been tested against a deployed
database or live AI providers. Do not invite creators until the associated
agreement, access and moderation workflows are implemented and reviewed.

## Guest homepage preview

The guest homepage uses the team overview layout with static preview content.
The selected team remains "Your Club" with a generic badge; opponents and nearby
table entries use Premier League club names and badges. Match scouting and live
feeds are disabled. Preview actions, including statistics, full table, news and
community links, open the login modal instead of navigating.
The preview dashboard owns its markup in `frontend/src/pages/GuestHome.jsx`
and all its styles in `frontend/src/pages/css/guesthome.css`. Its `gh-` classes
are scoped under `.guest-home`; do not reuse shared dashboard classes or import
team overview/card styles here. Edit this stylesheet to change the guest
dashboard without changing the live hub. Only team search and the login modal
remain shared UI components.

## Team directory and team hub SSR

The team directory runs as server-rendered HTML on production and preview hosts.
Set `ENABLE_TEAM_DIRECTORY_SSR=false` in preview environment variables to
disable it without a code rollback.
Build preview assets with `REACT_APP_API_BASE` set to the staging API;
the checked-in production build configuration otherwise points the browser
at production on local preview hosts.
The server reads public coverage from the matching production or staging API
(override with `PRODUCTION_API_BASE` or `STAGING_API_BASE`)
and embeds a React-rendered directory and hydration data. The team directory
is public without optional consent; team hubs remain behind the existing
consent/subscription UX gate. The preview homepage also serves its public
footer links in initial HTML. No personalised data is included and responses
use `no-store`. Preview noindex/robots blocking remains in force. Most of the
homepage remains client-rendered.
Deploy the backend sitemap update alongside the frontend so `/teams` is listed
in the production pages sitemap.

The team hub renderer renders the existing hub components from public
team, fixture, news, statistics, standings, community and social data. It does
not add a separate summary to the customer-facing page. Set
`ENABLE_TEAM_HUB_SSR=false` to disable it on any host.
The normal JavaScript application retains the consent/subscription gate; the
public HTML is visible without JavaScript and can be inspected without consent,
so the gate is not server-side access control. The server renderer is bundled
by `npm run build` into an ignored Functions build artifact; run
`node scripts/build-team-hub.cjs` before running Functions server tests directly.

Pages Functions also render public match-centre, published report, community,
fixtures and league-fixture content into initial HTML. They use the public APIs
without forwarding a visitor's credentials; personalized followed fixtures are
never rendered into shared HTML. Fixtures use the current UTC date for the
initial server response; the interactive page uses the visitor's local date.
As with the hub, the HTML is publicly readable without consent, while the
JavaScript experience retains its existing consent/subscription gate. Public
API failures for core page data produce an explicit error response instead of
an empty indexable page. If optional live commentary or standings fail, the
match remains available and the unavailable section is identified. Preview-host
noindex rules remain in force.

## Dynamic sitemaps

`/sitemap.xml` lists exactly four children: `/sitemaps/teams.xml`,
`/sitemaps/matches.xml`, `/sitemaps/reports.xml` and `/sitemaps/pages.xml`.
Cloudflare Pages Functions proxy these to matching `/api` backend routes.
Deploy both backend and frontend Functions; static-only hosting is insufficient.
The sitemap proxy and metadata/news renderers use `PRODUCTION_API_BASE` or
`STAGING_API_BASE` for the corresponding environment when set, then `API_BASE`
or `REACT_APP_API_BASE`, then the environment's default backend. The sitemap
index and entries always contain production URLs, even when the XML is requested
from a preview host.
Responses have a 60-second cache TTL. Database/proxy failures return errors,
not empty successful sitemaps. Unknown child names return 404.

- Teams: existing team hubs and folder news routes. Generic team `updatedAt`
  is deliberately not used because cache jobs bump it. Published story
  timestamps are used when available; otherwise hub `lastmod` is omitted.
- Matches: stored fixtures only, once per canonical home-team `/live` URL.
  When the home club is outside public coverage, use the supported away-team
  `/live` URL instead, because the home route is unavailable. Before kickoff,
  use fixture creation time; at
  kickoff use actual period start (scheduled kickoff if unavailable and past).
  After full-time use period end/final schema freeze time. Live sync `updatedAt`
  never changes sitemap freshness.
- Reports: separate team-perspective `/report` URLs, with headlines and public match
  references, using real report creation/edit timestamps. Staging previews
  and unlinked reports are excluded.
- Pages: `/` (guest homepage), `/news`, `/fixtures`, `/teams`, and the public policy pages.
  Static pages have no invented `lastmod`. Account/admin/subscription and
  personalized pages are excluded.

The bare `/:teamSlug/match/:matchId` route is not a page. A Cloudflare
redirect rule should issue a 301 to its `/live` equivalent; the React router
also replaces it with `/live` for local development and bypassed requests.
Live match canonicals use the same supported-team URL as the matches sitemap;
reports use their own team-perspective URL. Both use `https://thereplay.app`.
Pages Functions emit the canonical and `og:url` in initial match HTML; an
unavailable report returns 404, while upstream failures return 503. React
updates the tags during client-side navigation. The frontend and backend use
separate URL helpers because their deployments have separate roots.

Team hubs, community pages, fixtures and league fixtures also use self-canonical
production URLs. Followed fixtures has a self-canonical and is marked `noindex`;
its personalized data is not rendered into shared server HTML. These tags update
on client-side navigation, and preview-host noindex rules remain in force.

Page titles and descriptions are generated in Pages Functions and updated by
React on navigation. The homepage uses “The Replay | Your Football Team,
Covered”; team hubs use “[Club] fixtures, results, table & news | The Replay”; team news uses “[Club] News
| The Replay”. Live titles name both participants and use the canonical
team's name, including the supported-away exception. Reports use their
headline and a description naming both teams, the score when available, and
a complete summary sentence when it fits. League fixture pages use the league
name; community and discussion pages use the team and, where available, the
discussion title. Social previews use the shared Replay logo. Team metadata
uses the public coverage endpoint; an unsupported team returns 404 and an
unavailable endpoint returns 503 rather than indexing generic metadata.
Google's displayed titles and snippets can still differ.

Keyword tags are page-specific in initial HTML and client navigation. Team hub
and news keywords use the team's current domestic-league membership from public
coverage; ambiguous or unavailable memberships omit the league. Match keywords
use the fixture's own competition, including for historic and cup matches.
Private and policy routes omit the tag. Google does not use keyword meta tags
for search indexing or ranking.

The default 20-item general/team news responses persist only their newest
genuinely dated visible item's timestamp in `NewsCollectionSnapshot`.
Undated, future-dated or empty collections omit `lastmod`; RSS parser fallback
"now" dates are not trusted. News timestamps are available after the first
default news request, not guessed from reports alone or generated on crawl.
Filtered/alternate-limit requests do not overwrite the default snapshot.

XML is escaped, deterministic and deduplicated. Files exceeding 50,000 URLs
or 50 MB fail explicitly rather than silently truncating. Before a type reaches
40,000 URLs, introduce season-specific children directly in the index (no
nested indexes). No `priority` or `changefreq` is emitted.

`robots.txt` references `https://thereplay.app/sitemap.xml` once. Production
(`thereplay.app` and `www.thereplay.app`) permits crawling and no longer includes
blanket HTML noindex tags, including when a testing-mode build is used.
Cloudflare Pages middleware retains blocking robots.txt and `X-Robots-Tag`
headers for staging/preview hosts. Sitemap submission is not part of this change;
the production index can be submitted to search engines later.

## IndexNow for reports

Report publication and regeneration can notify IndexNow using the same public,
team-perspective report URLs as the reports sitemap. The worker verifies public
coverage and the match's report reference before submitting; staging drafts and
live match updates are not submitted. IndexNow notifies participating search
engines of a change; it does not guarantee crawling or indexing.

To enable in production, generate an IndexNow key of 8-128 letters, digits or
hyphens. Configure the same `INDEXNOW_KEY` in Cloudflare Pages production and
the production Railway backend. Deploy both services and confirm
`https://thereplay.app/indexnow-key.txt` returns the exact key as plain text.
Then set `INDEXNOW_ENABLED=true` and `ENABLE_CRON=true` on the production
backend. The worker also requires `NODE_ENV=production` and
`RAILWAY_ENVIRONMENT_NAME=production`. Never enable it in staging. The key is
an ownership verification value that search engines can retrieve publicly;
do not commit it to the repository.

After enabling, new or regenerated reports are queued in the report document.
The worker checks the queue every minute, retries transient failures and rate
limits with backoff, and records the submission state and errors in `indexnow`.
Permanent errors or eight failed attempts are logged and marked failed; fix the
configuration and regenerate the report to queue it again. Existing reports are
not bulk submitted on activation. Monitor production logs for `[indexnow]`.

## Tech Stack

### Public policies

Public routes `/privacy-policy`, `/cookie-policy`, `/terms-of-service` and
`/attribution-copyright-policy` are linked globally and included in the static
page sitemap. The operator/contact is The Replay, `contact@thereplay.app`.
Policy revision dates are fixed rather than generated on each visit. The terms
explicitly disclose automated reports and possible errors. Football routes now
require consent to all optional categories or an active subscription; content is
not mounted while access is blocked or being checked. Policies and account/
subscription pages remain accessible, including sign-in through the header.
Subscribers can reject all optional cookies. Non-paying users can withdraw
consent in Cookie Settings, which pauses football access. Crawler detection retains
the existing public crawler access; this is a browser UX gate, not server-side
API authorization. Cookie wording does not promise a cookie-free subscription.
Policies are operational drafts, not a legal compliance
certification: confirm the legal entity/address, provider transfer arrangements,
account/log/backup retention and applicable consumer/privacy requirements with
qualified advice before relying on them.

GTM container `GTM-ML427NG8` loads once after analytics consent through
`initializeTracking`, including on return visits with saved consent. Default-denied
Google consent signals and the current choices are queued before the async loader.
The loader emits the standard `gtm.js` bootstrap event and does not run for crawlers.
Configure all container tags to require the appropriate consent, including custom
HTML tags; loading GTM is not a blanket grant of marketing consent. Consent changes
update Google signals, but already-loaded custom tags must implement withdrawal.
The existing optional `REACT_APP_GA_TRACKING_ID` integration is unchanged: avoid
configuring the same Analytics measurement twice through GTM and direct gtag.

### Backend
- **Node.js** with Express
- **MongoDB** with Mongoose
- **Stripe** for subscription management
- **JWT** for authentication
- **Sportmonks API** for football data

### Frontend
- **React 19** with React Router
- **Stripe Elements** for payment processing
- **Context API** for state management

## Quick Start

### Prerequisites
- Node.js 20+
- MongoDB database
- Stripe account (test mode for development)
- Sportmonks API key

### Installation

1. **Clone the repository**
   ```bash
   git clone <your-repo-url>
   cd thereplay.app
   ```

2. **Install backend dependencies**
   ```bash
   cd backend
   npm install
   ```

3. **Install frontend dependencies**
   ```bash
   cd ../frontend
   npm install
   ```

4. **Environment Setup**
   
   **Backend (.env)**
   ```bash
   cp .env.example .env
   # Edit .env with your actual values
   ```
   
   **Frontend (.env)**
   ```bash
   cp .env.example .env
   # Edit .env with your actual values
   ```

5. **Set up Stripe Products**
   ```bash
   cd backend
   npm run setup:stripe-products
   ```

6. **Start the application**
   
   **Backend:**
   ```bash
   cd backend
   npm run dev
   ```
   
   **Frontend:**
   ```bash
   cd frontend
   npm start
   ```

## Stripe Configuration

### 1. Create Stripe Account
1. Sign up at [stripe.com](https://stripe.com)
2. Get your test API keys from the dashboard
3. Add them to your `.env` files

### 2. Set up Products & Prices
Run the setup script to create subscription products:
```bash
cd backend
npm run setup:stripe-products
```

This creates:
- **Monthly Plan**: £9.99/month
- **Yearly Plan**: £99.99/year (17% savings)

### 3. Configure Webhooks
1. In Stripe Dashboard, go to Developers > Webhooks
2. Add endpoint: `https://your-domain.com/api/subscription/webhook`
3. Select these events:
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
4. Copy the webhook secret to your `.env` file

## API Endpoints

### Subscription Management
- `GET /api/subscription/plans` - Get available subscription plans
- `POST /api/subscription/checkout` - Create checkout session
- `GET /api/subscription/status` - Get current subscription status
- `POST /api/subscription/cancel` - Cancel subscription
- `POST /api/subscription/reactivate` - Reactivate subscription
- `POST /api/subscription/billing-portal` - Create billing portal session
- `POST /api/subscription/webhook` - Stripe webhook handler

### User Management
- `POST /api/users/register` - User registration
- `POST /api/users/login` - User login
- `GET /api/users/me` - Get current user
- `PATCH /api/users/me` - Update user profile

## Subscription Flow

### 1. User Registration/Login
Users can register and use free features immediately.

### 2. Subscription Purchase
1. User visits `/subscription/plans`
2. Selects Monthly or Yearly plan
3. Redirected to Stripe Checkout
4. After payment, redirected to success page
5. Subscription status updated via webhooks

### 3. Subscription Management
Users can manage their subscription at `/account/subscription`:
- View current plan and billing info
- Cancel or reactivate subscription
- Access Stripe billing portal

### 4. Feature Access Control
Premium features are protected by middleware that checks:
- User authentication
- Active subscription status
- Feature-specific permissions

## Deployment

### Railway Deployment
This app is configured for Railway deployment:

1. **Connect Repository**
   - Connect your GitHub repo to Railway
   - Railway will auto-deploy on git pushes

2. **Environment Variables**
   Set all required environment variables in Railway dashboard

3. **Database**
   - Add MongoDB database service in Railway
   - Or use external MongoDB Atlas

### Environment Variables Required

**Backend:**
- `DBURI` - MongoDB connection string
- `STRIPE_SECRET_KEY` - Stripe secret key
- `STRIPE_WEBHOOK_SECRET` - Stripe webhook secret
- `FRONTEND_URL` - Website origin for Stripe checkout success/cancel and billing-portal returns (production: `https://thereplay.app`; local: `http://localhost:3000`; staging: your staging frontend origin). Use an HTTP(S) origin without a path or query.
- `SELF_BASE` - Backend API URL for internal API requests; do not change this to the frontend URL.
- `JWT_SECRET` - JWT signing secret
- `ADMIN_API_KEY` - Admin API key
- All other vars from `.env.example`

**Frontend:**
- `REACT_APP_API_BASE` - Backend API URL
- `REACT_APP_STRIPE_PUBLIC_KEY` - Stripe public key

After changing `FRONTEND_URL`, redeploy/restart the backend and create a new checkout session to test the return page. Existing Stripe checkout sessions retain their original return URLs. A return-page 404 does not undo a subscription already created in Stripe; check the existing subscription before starting another checkout.

## Development Scripts

### Backend
- `npm start` - Start production server
- `npm run dev` - Start development server with nodemon
- `npm run setup:stripe-products` - Create Stripe products and prices

### Frontend
- `npm start` - Start development server
- `npm run build` - Build for production

## Project Structure

```
thereplay.app/
├── backend/
│   ├── controllers/
│   │   ├── subscriptionController.js
│   │   └── userController.js
│   ├── models/
│   │   └── User.js
│   ├── routes/
│   │   ├── subscriptionRoutes.js
│   │   └── userRoutes.js
│   ├── utils/
│   │   ├── stripe.js
│   │   └── catchAsync.js
│   ├── scripts/
│   │   └── setup-stripe-products.js
│   └── server.js
└── frontend/
    ├── src/
    │   ├── components/
    │   │   └── Subscription/
    │   ├── contexts/
    │   │   ├── AuthContext.js
    │   │   └── SubscriptionContext.js
    │   ├── pages/
    │   │   ├── SubscriptionPlansPage.jsx
    │   │   └── SubscriptionManagementPage.jsx
    │   └── api/
    │       └── subscriptionApi.js
    └── public/
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is licensed under the MIT License.

## Support

For support or questions:
- Create an issue in the GitHub repository
- Check the documentation above
- Review Stripe's documentation for payment-related questions