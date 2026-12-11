# Club voice and Match Live: planning notes

Status: The agreed existing-content Match Live layout may be implemented on
`feature/club-voice-match-live` while the current feature branch is tested.
Do not change report prompts or include unfinished new work in that release.

## Before starting the next changes

- Finish the current staging tests and review the existing feature branch before
  any release. Do not merge or deploy to production simply to test these ideas.
- Test the Southampton production-to-staging live sync during the next match.
  The sync is enabled and no failures were reported, but an actual match update
  has not yet verified it.
- The promoted Southampton v Burnley report's X dry run succeeded after adding
  the missing staging primary hashtag. The publisher was run locally against
  staging; a fresh end-to-end Railway worker run and live X posting remain
  untested. No post was sent.
- Review launch readiness without going live: deployment targets and feature
  flags, reports for other teams, Southampton-only X eligibility, and the
  existing fan feed. Live X posting remains untested.
- Before creating an implementation branch, verify branch and deployment
  mappings. An independent change can branch separately; a change that depends
  on the current feature work should explicitly track that dependency.

## Product direction

The team page is the club's home: fans should be able to find team information
and content in one place, without jumping between pages. Scrolling is acceptable
when the content exceeds the screen, but should not be required for its own
sake.

A match is a separate event with enough information to justify a focused match
page. During a match, unrelated club content can be noise. The match report is
also a separate destination.

## Club voice

**Club voice** is a working term, not a final name. The initial idea is one
designated contributor per club: potentially a knowledgeable supporter, a local
reporter, or someone between the two.

- They can build their own identity and brand on The Replay while being
  recognisably part of its club coverage.
- Preserve their personality and independence while setting shared editorial
  standards for accuracy, respectful coverage and quality.
- They may continue to use their own social channels or blog. Offering blogs on
  The Replay is a future option.
- They should be able to publish directly under agreed standards, with a way to
  review, correct or remove content afterwards. Match coverage needs to be
  timely.
- Their identity and team content should be visible in the team experience; a
  separate profile page is not currently a requirement.

### Automatic match reports

Keep the current report setup and prompts unchanged as part of this planning.
For now the automatic report writer is a separate Replay voice covering all
clubs. Do not introduce club-voice authorship or attribution changes. This does
not reverse the existing creator-commentary evidence pipeline.

## Match Live layout

Explore a card-based layout consistent with the team hub's overview, using the
existing Match Live content and views where appropriate. Cards can be added or
omitted according to availability and club-voice preferences.

Desktop direction:

1. **Top left:** video watch-along card, when available. It must not load or
   play automatically on page load; the fan chooses to enable or join it.
2. **Below video:** commentary and key events.
3. **Top right / right side:** lineups, with formation and list views. Default
   the selected team to the team the visitor follows, including when that team
   is away.
4. **Lower on the page:** statistics and the live table, which are less
   important than the content above.

The page should scroll naturally only when the content exceeds the viewport.
Plan an accessible mobile arrangement and an appropriate layout when video or
other optional cards are unavailable. The existing tabs and their behaviour
need to be reviewed before deciding precisely how cards and views interact.

### Agreed first scope: existing match content

- Replace the single set of content tabs with cards, reusing the existing
  commentary, key events, lineup, statistics and standings features.
- On desktop, commentary and key events are separate visible cards, with lineups
  in the right column; statistics and the live table come lower on the page.
- On mobile, after the score, order cards as video (when available), commentary,
  key events, lineups, then the lower-priority statistics and live table.
- Default the lineup to the club whose match page is being viewed, whether
  home or away. If the club cannot be identified, default to the home team.
  Keep both formation and list views available.
- This first scope uses existing content. The video card is conditional on a
  future watch-along feature; do not add a non-functional placeholder.
  Match community, blogs and changes to report generation remain separate.
- Preserve existing match updates, commentary controls, event and lineup
  details, accessibility and unavailable-data states.

## Community conversation

The preferred starting point is **one match-specific conversation**, available
even without a watch-along. When video is available, show the same conversation
alongside it rather than splitting the audience into separate chats. Revisit
separate channels only if actual use shows that the pace is difficult to manage.

Consider community sentiment about the team's or players' performance as a
possible future report input. This is not approved for implementation yet:
first decide how to address consent, moderation, representativeness and how
sentiment would be described. The current report pipeline stays unchanged.

## Questions to resolve before implementation

- Final name, onboarding, permissions and editorial standards for a club
  voice; how correction, removal and moderation should work.
- Watch-along provider and format, how a club voice makes a stream available,
  and how explicit join/enable consent, privacy and playback should work.
- Exact sizing and card behaviour at different screen widths.
- How match conversation relates to the existing team community, and what
  moderation and reporting are needed before launch.
- Whether and how on-platform blogs and community sentiment should be added;
  neither is a decision to implement now.
- Scope, sequencing, accessibility, test plan and release/feature-flag strategy.
