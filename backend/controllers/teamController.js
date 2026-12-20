// controllers/teamController.js
const Team = require('../models/Team');
const coverage = require('../utils/publicCoverage');
const Match = require('../models/Match');
const { publicReportAvailability, hasPublicReport } = require('../utils/publicReports');
const { getDynamicTeamMatchInfo, getTeamMatchesFromDb, getTeamWithMatchReferences, createLastMatchSnapshot, createNextMatchSnapshot } = require('../utils/teamMatchUtils');
const sportmonks = require('../utils/sportmonks');
const { getStatisticTypeName } = require('../utils/statisticTypes');
const { getTeamStandings } = require('../services/standingsService');
const { getTeamHomeVenue } = require('../services/teamVenue');
const { registerVenue } = require('../utils/venue');
const { slugifyTeamName } = require('../utils/teamSlug');

const toSlug = slugifyTeamName;

// Helper functions for cache metadata
function computeCacheStale(cachedAt) {
  if (!cachedAt) return true;
  const CACHE_TTL_MS = Number(process.env.TEAM_CACHE_TTL_MS || 6 * 60 * 60 * 1000); // 6 hours default
  const now = new Date();
  const cacheAge = now.getTime() - new Date(cachedAt).getTime();
  return cacheAge > CACHE_TTL_MS;
}

function computeCacheAge(cachedAt) {
  if (!cachedAt) return null;
  const now = new Date();
  const ageMs = now.getTime() - new Date(cachedAt).getTime();
  return Math.round(ageMs / (60 * 1000));
}

// Internal: try to find last finished and next upcoming match using multiple fallback strategies
async function findMatchesForTeam(slug, teamName) {
  // Use the new utility function for consistency
  return await getTeamMatchesFromDb(slug, teamName);
}

function safeNum(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Strip draft Team Story content from public responses - only published stories are visible
function getPublicTeamStory(story) {
  if (!story || story.status !== 'published' || !story.content) return null;
  return {
    content: story.content,
    published_at: story.published_at || null
  };
}

/**
 * Recompute and persist snapshot for a single team slug
 */
async function recomputeTeamSnapshotInternal(teamSlug) {
  const slug = toSlug(teamSlug);
  const team = await Team.findOne({ slug }).lean();
  if (!team) throw Object.assign(new Error(`Team not found: ${teamSlug}`), { statusCode: 404 });

  const teamName = team.name || '';

  const { lastFinished, nextUpcoming } = await findMatchesForTeam(slug, teamName);

  // Use the shared snapshot builders — they handle the nested teams.* schema and
  // correct date priority. (The previous inline logic read flat home_team/away_team
  // fields that no longer exist, producing empty opponents and wrong dates.)
  const lastSnap = createLastMatchSnapshot(lastFinished, slug);
  const nextSnap = createNextMatchSnapshot(nextUpcoming, slug);

  const update = {
    last_match_info: lastSnap,
    next_match_info: nextSnap,
    last_played_at: lastSnap?.date ? new Date(lastSnap.date) : null,
    next_game_at: nextSnap?.date ? new Date(nextSnap.date) : null,
    // Keep the numeric match references in sync too — the primary read path
    // (getTeamWithMatchReferences) resolves via these, not the embedded snapshots
    last_match: lastFinished ? safeNum(lastFinished.match_id) : null,
    next_match: nextUpcoming ? safeNum(nextUpcoming.match_id) : null
  };

  // Add cache metadata
  const computationEnd = Date.now();
  const cacheMetadata = {
    cached_at: new Date(),
    cache_version: 1, // Will be incremented in the update operation
    last_computed_by: 'internal',
    computation_duration_ms: computationEnd - Date.now() // Will be updated properly in actual implementation
  };

  // Persist using findOneAndUpdate to avoid race conditions
  const updated = await Team.findOneAndUpdate(
    { slug },
    {
      $set: {
        last_match_info: update.last_match_info,
        next_match_info: update.next_match_info,
        last_played_at: update.last_played_at,
        next_game_at: update.next_game_at,
        last_match: update.last_match,
        next_match: update.next_match,
        'cache_metadata.cached_at': cacheMetadata.cached_at,
        'cache_metadata.last_computed_by': cacheMetadata.last_computed_by,
        'cache_metadata.computation_duration_ms': cacheMetadata.computation_duration_ms
      },
      $inc: {
        'cache_metadata.cache_version': 1
      }
    },
    { new: true }
  ).lean();

  return {
    ok: true,
    team: { slug: updated.slug, name: updated.name, id: updated.id },
    snapshot: update,
    cache_metadata: updated.cache_metadata
  };
}

// Exposed for local batch scripts (e.g. recompute snapshots after data backfills)
exports.recomputeTeamSnapshotInternal = recomputeTeamSnapshotInternal;

// Express handlers

exports.recomputeTeamSnapshot = async (req, res) => {
  try {
    const teamSlug = req.params.teamSlug;
    const result = await recomputeTeamSnapshotInternal(teamSlug);
    res.json(result);
  } catch (err) {
    console.error('recomputeTeamSnapshot error:', err?.message || err);
    const status = err?.statusCode || 500;
    res.status(status).json({ error: 'Failed to recompute team snapshot', detail: err?.message || String(err) });
  }
};

/**
 * Return team document by slug with populated match references (public)
 */
exports.getTeamSnapshot = async (req, res) => {
  try {
    const teamSlug = String(req.params.teamSlug || '').trim().toLowerCase();
    if (!teamSlug) return res.status(400).json({ error: 'Missing team slug' });

    const team = await Team.findOne({ slug: teamSlug }).lean();
      
    if (!team) return res.status(404).json({ error: 'Team not found', slug: teamSlug });

    let venue = team.venue || null;
    let venueError = null;
    try {
      venue = await getTeamHomeVenue(team);
    } catch (error) {
      console.warn('getTeamSnapshot venue lookup failed:', error.message);
      venueError = 'Home venue could not be loaded';
    }

    let dynamicMatchInfo = null;
    try {
      dynamicMatchInfo = await getDynamicTeamMatchInfo(teamSlug, team.name || '', await coverage.matchFilter());
    } catch (err) {
      console.warn('getTeamSnapshot dynamic lookup failed:', err?.message || err);
    }

    // Resolve match references manually
    let lastMatch = null;
    let nextMatch = null;
    
    if (team.last_match) {
      lastMatch = await Match.findOne(await coverage.matchFilter({ match_id: team.last_match })).lean();
    }
    
    if (team.next_match) {
      nextMatch = await Match.findOne(await coverage.matchFilter({ match_id: team.next_match })).lean();
    }

    // Format resolved matches for compatibility
    const { formatMatchForCompatibility } = require('../utils/teamMatchUtils');
    const hasDynamicInfo = dynamicMatchInfo && Object.prototype.hasOwnProperty.call(dynamicMatchInfo, 'last_match_info');
    const formattedTeam = {
      ...team,
      venue,
      ...(venueError ? { venue_error: venueError } : {}),
      last_match_info: hasDynamicInfo
        ? dynamicMatchInfo.last_match_info
        : formatMatchForCompatibility(lastMatch, teamSlug, false),
      next_match_info: hasDynamicInfo
        ? dynamicMatchInfo.next_match_info
        : formatMatchForCompatibility(nextMatch, teamSlug, true),
      last_played_at: hasDynamicInfo ? dynamicMatchInfo.last_played_at : team.last_played_at,
      next_game_at: hasDynamicInfo ? dynamicMatchInfo.next_game_at : team.next_game_at
    };
    if (formattedTeam.next_match_info?.venue?.id) {
      formattedTeam.next_match_info.venue = await registerVenue(formattedTeam.next_match_info.venue);
    }

    // Keep the raw match_id references in sync with the dynamic snapshot above -
    // otherwise the frontend re-fetches /api/matches/:id using the stale cached
    // team.last_match/next_match ids and overwrites the correct dynamic data.
    if (hasDynamicInfo) {
      formattedTeam.last_match = dynamicMatchInfo.last_match_info?.match_id ?? null;
      formattedTeam.next_match = dynamicMatchInfo.next_match_info?.match_id ?? null;
    }

    // Add cache freshness indicators (since lean() doesn't include virtuals)
    const teamWithCacheInfo = {
      ...formattedTeam,
      cache_is_stale: computeCacheStale(team.cache_metadata?.cached_at),
      cache_age_minutes: computeCacheAge(team.cache_metadata?.cached_at),
      _cache_info: {
        using_cached_data: true,
        using_match_references: true,
        cache_ttl_hours: Number(process.env.TEAM_CACHE_TTL_MS || 6 * 60 * 60 * 1000) / (60 * 60 * 1000),
        last_computed_by: team.cache_metadata?.last_computed_by || 'unknown'
      },
      // Only expose the story publicly once it has been published (never leak drafts)
      story: getPublicTeamStory(team.story)
    };

    res.json(coverage.markTeamSnapshot(teamWithCacheInfo, req.coverage));
  } catch (err) {
    console.error('getTeamSnapshot error:', err?.message || err);
    res.status(500).json({ error: 'Failed to get team', detail: err?.message || String(err) });
  }
};

/**
 * Return team with current match info using the new reference-based approach
 * This uses populate to get match details from the referenced documents
 */
exports.getTeamWithCurrentMatches = async (req, res) => {
  try {
    const teamSlug = String(req.params.teamSlug || '').trim().toLowerCase();
    if (!teamSlug) return res.status(400).json({ error: 'Missing team slug' });

    // Try the new reference-based approach first
    let team = await getTeamWithMatchReferences(teamSlug, await coverage.matchFilter());
    
    if (!team) {
      return res.status(404).json({ error: 'Team not found', slug: teamSlug });
    }

    // Fallback to dynamic computation if references are missing
    if (!team.last_match_info && !team.next_match_info) {
      const dynamicMatchInfo = await getDynamicTeamMatchInfo(teamSlug, team.name, await coverage.matchFilter());
      team = {
        ...team,
        ...dynamicMatchInfo
      };
    }

    // Add cache metadata for compatibility
    const teamWithMetadata = {
      ...team,
      cache_is_stale: computeCacheStale(team.cache_metadata?.cached_at),
      cache_age_minutes: computeCacheAge(team.cache_metadata?.cached_at),
      _cache_info: {
        using_cached_data: false,
        computed_via_references: true,
        computed_at: new Date().toISOString(),
        cache_last_updated: team.cache_metadata?.cached_at || null,
        cache_version: team.cache_metadata?.cache_version || null
      },
      // Only expose the story publicly once it has been published (never leak drafts)
      story: getPublicTeamStory(team.story)
    };

    res.json(coverage.markTeamSnapshot(teamWithMetadata, req.coverage));
  } catch (err) {
    console.error('getTeamWithCurrentMatches error:', err?.message || err);
    res.status(500).json({ error: 'Failed to get team with current matches', detail: err?.message || String(err) });
  }
};

exports.getTeamFixtures = async (req, res) => {
  try {
    const teamSlug = String(req.params.teamSlug || '').trim().toLowerCase();
    if (!teamSlug) return res.status(400).json({ error: 'Missing team slug' });

    const team = await Team.findOne({ slug: teamSlug }).lean();
    if (!team) return res.status(404).json({ error: 'Team not found', slug: teamSlug });

    const teamQueries = [
      { 'teams.home.team_slug': teamSlug },
      { 'teams.away.team_slug': teamSlug },
      { home_team_slug: teamSlug },
      { away_team_slug: teamSlug },
    ];

    if (team.id != null) {
      teamQueries.push(
        { 'teams.home.team_id': team.id },
        { 'teams.away.team_id': team.id }
      );
    }

    if (team.name) {
      teamQueries.push(
        { 'teams.home.team_name': team.name },
        { 'teams.away.team_name': team.name },
        { home_team: team.name },
        { away_team: team.name }
      );
    }

    const teamMatchQuery = await coverage.matchFilter({ $or: teamQueries });
    const finishedState = /^(finished|ft|ended|full[-_ ]?time|aet|ft_pen|after[_ ]extra[_ ]time|after[_ ]penalties)$/i;
    const now = new Date();
    const dateField = { $ifNull: ['$match_info.starting_at', '$date'] };

    const upcoming = await Match.find({
      $and: [teamMatchQuery, { $expr: { $gt: [dateField, now] } }]
    })
      .sort({ 'match_info.starting_at': 1, date: 1 })
      .limit(4)
      .lean();

    const recentQuery = [
      teamMatchQuery,
      { 'match_status.state': finishedState },
      { $expr: { $lte: [dateField, now] } }
    ];

    const recent = await Match.find({ $and: recentQuery })
      .sort({ 'match_info.starting_at': -1, date: -1 })
      .limit(3)
      .lean();

    const publicReports = await publicReportAvailability(recent);
    const fixtures = [...recent, ...upcoming];
    const teamIds = fixtures.flatMap((fixture) => [
      fixture.teams?.home?.team_id,
      fixture.teams?.away?.team_id
    ]).filter((teamId) => teamId != null);
    const teamsWithBadges = await Team.find(
      { id: { $in: teamIds } },
      { id: 1, image_path: 1 }
    ).lean();
    const badgeByTeamId = new Map(
      teamsWithBadges.map((teamRecord) => [String(teamRecord.id), teamRecord.image_path || null])
    );
    const withBadges = (fixture) => coverage.markMatch({
      ...fixture,
      report_available: ['home', 'away'].some(side =>
        ((team.id != null && String(fixture.teams?.[side]?.team_id) === String(team.id))
          || fixture.teams?.[side]?.team_slug === teamSlug)
        && hasPublicReport(publicReports, fixture, side, teamSlug)
      ),
      teams: {
        ...fixture.teams,
        home: {
          ...fixture.teams?.home,
          logo: fixture.teams?.home?.logo || badgeByTeamId.get(String(fixture.teams?.home?.team_id)) || null
        },
        away: {
          ...fixture.teams?.away,
          logo: fixture.teams?.away?.logo || badgeByTeamId.get(String(fixture.teams?.away?.team_id)) || null
        }
      }
    }, req.coverage);

    res.json({
      recent: recent.map(withBadges),
      upcoming: upcoming.map(withBadges)
    });
  } catch (err) {
    console.error('getTeamFixtures error:', err?.message || err);
    res.status(500).json({ error: 'Failed to get team fixtures', detail: err?.message || String(err) });
  }
};

exports.listTeams = async (req, res) => {
  try {
    const { 
      search, 
      country_id, 
      league_id, 
      limit = 100,
      offset = 0,
      sort = 'name'
    } = req.query;

    // Build filter object
    let filter = {};
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { short_code: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (country_id) {
      filter.country_id = parseInt(country_id);
    }
    
    if (league_id) {
      await require('../services/coveragePolicy').assertPublicCompetition(league_id);
      if (req.coverage.leagueIds.includes(Number(league_id))) {
        const league = await require('../models/League').findOne({ id: Number(league_id) }).lean();
        const members = league?.current_season_id == null ? [] : await require('../models/TeamMembership').find({
          league_id: Number(league_id), season_id: league?.current_season_id, active: true
        }).select('team_id').lean();
        filter.id = { $in: members.map(member => Number(member.team_id)) };
      } else {
        const members = await Match.aggregate([
          { $match: await coverage.matchFilter({ 'match_info.league.id': { $in: coverage.idVariants([league_id]) } }) },
          { $project: { ids: ['$teams.home.team_id', '$teams.away.team_id'] } },
          { $unwind: '$ids' },
          { $group: { _id: null, ids: { $addToSet: '$ids' } } }
        ]);
        filter.id = { $in: (members[0]?.ids || []).map(Number) };
      }
    }
    filter = await coverage.teamFilter(filter);
    
    const sortOptions = {};
    sortOptions[sort] = 1;
    
    const teams = await Team.find(filter)
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip(parseInt(offset))
      .lean();
      
    const total = await Team.countDocuments(filter);
    
    res.json({
      teams: teams.map(t => ({ ...t, supported: true, story: getPublicTeamStory(t.story) })),
      pagination: {
        total,
        limit: parseInt(limit),
        offset: parseInt(offset),
        hasMore: (parseInt(offset) + parseInt(limit)) < total
      }
    });
  } catch (err) {
    console.error('listTeams error:', err);
    res.status(500).json({ error: 'Failed to list teams' });
  }
};

// Get countries that have teams in our database
exports.getCountries = async (req, res) => {
  try {
    // First get country IDs and team counts from Teams collection
    const teamCountsByCountry = await Team.aggregate([
      { $match: await coverage.teamFilter({ country_id: { $exists: true, $ne: null } }) },
      { $group: { 
        _id: '$country_id',
        count: { $sum: 1 }
      }},
      { $sort: { _id: 1 } }
    ]);
    
    const countryIds = teamCountsByCountry.map(c => c._id);
    
    // Fetch country names from Country collection
    const Country = require('../models/Country');
    const countryDocuments = await Country.find(
      { id: { $in: countryIds } },
      'id name'
    ).lean();
    
    // Create a mapping of country_id to name
    const countryNameMap = {};
    countryDocuments.forEach(country => {
      countryNameMap[country.id] = country.name;
    });
    
    // Combine team counts with country names
    const countries = teamCountsByCountry.map(item => ({
      id: item._id,
      name: countryNameMap[item._id] || `Country ${item._id}`,
      team_count: item.count
    }));
    
    // Sort by country name
    countries.sort((a, b) => a.name.localeCompare(b.name));
    
    res.json(countries);
  } catch (err) {
    console.error('getCountries error:', err);
    res.status(500).json({ error: 'Failed to get countries' });
  }
};

exports.recomputeAllTeams = async (req, res) => {
  try {
    const perBatch = Number(req.body?.perBatch) || 20;
    const delayMs = Number(req.body?.delayMs) || 300;
    const teams = await Team.find({}, { slug: 1, name: 1 }).lean();

    const results = { total: teams.length, processed: 0, errors: 0, details: [] };

    for (let i = 0; i < teams.length; i += perBatch) {
      const batch = teams.slice(i, i + perBatch);
      await Promise.all(batch.map(async (t) => {
        try {
          await recomputeTeamSnapshotInternal(t.slug);
          results.details.push({ slug: t.slug, ok: true });
          results.processed++;
        } catch (e) {
          console.error(`[recomputeAll] ${t.slug} failed`, e?.message || e);
          results.details.push({ slug: t.slug, ok: false, error: e?.message || String(e) });
          results.errors++;
        }
      }));
      await new Promise(r => setTimeout(r, delayMs));
    }

    res.json(results);
  } catch (err) {
    console.error('recomputeAllTeams error:', err?.message || err);
    res.status(500).json({ error: 'Failed to recompute all teams', detail: err?.message || String(err) });
  }
};

/**
 * Get all cup competitions a team is participating in (excluding league)
 * @route GET /api/teams/:teamSlug/competitions
 */
exports.getTeamCompetitions = async (req, res) => {
  try {
    const teamSlug = String(req.params.teamSlug || '').trim().toLowerCase();
    if (!teamSlug) return res.status(400).json({ error: 'Missing team slug' });

    // Find the team
    const team = await Team.findOne({ slug: teamSlug }).lean();
    if (!team) return res.status(404).json({ error: 'Team not found', slug: teamSlug });

    const CupCompetition = require('../models/CupCompetition');
    
    // Find all cup competitions where the team appears in any stage
    const cupCompetitions = await CupCompetition.find({
      league_id: { $in: req.coverage.competitionIds },
      $or: [
        { 'stages.fixtures.home_team_id': team.id },
        { 'stages.fixtures.away_team_id': team.id },
        { 'stages.teams_remaining.team_id': team.id }
      ]
    }).lean();

    const competitions = [];

    for (const cup of cupCompetitions) {
      // Find all stages where the team participated
      const teamStages = cup.stages.filter(stage => {
        const hasFixture = stage.fixtures?.some(
          f => f.home_team_id === team.id || f.away_team_id === team.id
        );
        const isInRemaining = stage.teams_remaining?.some(t => t.team_id === team.id);
        return hasFixture || isInRemaining;
      }).map(stage => {
        const teamFixture = stage.fixtures?.find(
          f => f.home_team_id === team.id || f.away_team_id === team.id
        );
        return {
          ...stage,
          teamFixture,
          isInRemaining: stage.teams_remaining?.some(t => t.team_id === team.id)
        };
      });

      if (teamStages.length === 0) continue;

      // Find the latest relevant stage based on fixture dates
      // Priority: upcoming fixtures (future dates) > most recent finished fixture
      const now = new Date();
      const upcomingStages = teamStages.filter(s => {
        const fixtureDate = s.teamFixture?.date ? new Date(s.teamFixture.date) : null;
        return fixtureDate && fixtureDate > now;
      });
      
      let latestStage = null;
      let isStillIn = false;

      if (upcomingStages.length > 0) {
        // Find the earliest upcoming fixture (next match)
        latestStage = upcomingStages.sort((a, b) => {
          const dateA = new Date(a.teamFixture.date);
          const dateB = new Date(b.teamFixture.date);
          return dateA - dateB;
        })[0];
        isStillIn = true;
      } else {
        // All fixtures finished, find the most recent one
        latestStage = teamStages.sort((a, b) => {
          const dateA = a.teamFixture?.date ? new Date(a.teamFixture.date) : new Date(0);
          const dateB = b.teamFixture?.date ? new Date(b.teamFixture.date) : new Date(0);
          return dateB - dateA;
        })[0];
        
        // Check if team won their last fixture
        if (latestStage.teamFixture?.winner_team_id === team.id) {
          isStillIn = true;
        } else if (latestStage.isInRemaining) {
          isStillIn = true;
        } else {
          isStillIn = false;
        }
      }

      if (latestStage) {
        competitions.push({
          competition_id: cup.league_id,
          competition_name: cup.league_name,
          competition_slug: cup.league_slug,
          competition_image: cup.league_image,
          season_id: cup.season_id,
          season_name: cup.season_name,
          current_stage: latestStage.stage_name,
          stage_id: latestStage.stage_id,
          is_still_participating: isStillIn,
          last_updated: cup.last_synced
        });
      }
    }

    // Sort by whether still participating, then by competition name
    competitions.sort((a, b) => {
      if (a.is_still_participating !== b.is_still_participating) {
        return b.is_still_participating ? 1 : -1;
      }
      return (a.competition_name || '').localeCompare(b.competition_name || '');
    });

    res.json({
      ok: true,
      team: {
        id: team.id,
        name: team.name,
        slug: team.slug
      },
      competitions
    });

  } catch (err) {
    console.error('getTeamCompetitions error:', err?.message || err);
    res.status(500).json({ 
      ok: false, 
      error: 'Failed to get team competitions', 
      detail: err?.message || String(err) 
    });
  }
};

exports.getTeamSeasonStatistics = async (req, res) => {
  try {
    const teamSlug = String(req.params.teamSlug || '').trim().toLowerCase();
    if (!teamSlug) return res.status(400).json({ error: 'Missing team slug' });

    const team = await Team.findOne({ slug: teamSlug }).lean();
    if (!team) return res.status(404).json({ error: 'Team not found', slug: teamSlug });

    const teamStandings = await getTeamStandings(team.id, { leagueIds: req.coverage.leagueIds });
    const currentStanding = (teamStandings || [])
      .filter((standing) => !standing.is_cup && standing.season_id != null && req.coverage.leagueIds.includes(Number(standing.league_id)))
      .sort((left, right) => Number(right.season_id) - Number(left.season_id))[0];
    const currentSeasonId = currentStanding?.season_id;
    const currentLeagueId = currentStanding?.league_id;

    const response = await sportmonks.get(`statistics/seasons/teams/${team.id}`, {
      include: 'details.type;season',
      order: 'desc',
      per_page: 50,
    });

    const allStatistics = (response.data?.data || []).filter(seasonStatistic =>
      req.coverage.competitionIds.includes(Number(seasonStatistic.season?.league_id))
    ).map((seasonStatistic) => ({
      ...seasonStatistic,
      details: (seasonStatistic.details || []).map((detail) => ({
        ...detail,
        name: detail.type?.name || getStatisticTypeName(detail.type_id),
      })),
    }));
    const statistics = currentSeasonId == null || currentLeagueId == null
      ? allStatistics
      : allStatistics.filter((seasonStatistic) => (
        Number(seasonStatistic.season_id) === Number(currentSeasonId)
        && Number(seasonStatistic.season?.league_id) === Number(currentLeagueId)
      ));

    return res.json({
      ok: true,
      team: { id: team.id, name: team.name, slug: team.slug },
      statistics,
      season_id: currentSeasonId || null,
      league_id: currentLeagueId || null,
      pagination: response.data?.pagination || null,
    });
  } catch (err) {
    console.error('getTeamSeasonStatistics error:', err?.response?.data || err?.message || err);
    return res.status(err?.response?.status === 404 ? 404 : 502).json({
      ok: false,
      error: 'Failed to get team season statistics',
    });
  }
};
