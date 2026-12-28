// controllers/matchController.js
const Match = require('../models/Match');
const coverage = require('../utils/publicCoverage');
const Report = require('../models/Report');
const Team = require('../models/Team');
const { enrichLineupData } = require('../utils/lineup');
const { fetchMatchStats } = require('./matchSyncController');
const { getStatisticTypeName } = require('../utils/statisticTypes');
const { getTeamMatchesFromDb } = require('../utils/teamMatchUtils');
const { matchPageUrl, schemaScript, buildLiveMatchGraph } = require('../utils/liveMatchSchema');
const { registerVenue } = require('../utils/venue');

const slug = s => String(s || '').trim().toLowerCase();

async function resolveTeamNameOrThrow(teamSlug) {
  const team = await Team.findOne({ slug: slug(teamSlug) }).lean();
  if (!team) {
    const err = new Error(`Team not found for slug: ${teamSlug}`);
    err.statusCode = 404;
    throw err;
  }
  return team.name; // e.g. "West Ham United"
}

/**
 * GET /api/:teamName/last-match
 * Returns most recent finished (date <= now), otherwise nearest upcoming.
 */
exports.getLastMatchByTeam = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const { lastFinished, nextUpcoming } = await getTeamMatchesFromDb(teamSlug, fullName, await coverage.matchFilter());

    if (lastFinished) return res.json(coverage.markMatch(lastFinished, req.coverage));

    // If a future match exists but there is no finished match in the current
    // season yet, keep the legacy endpoint empty so the UI does not surface a
    // previous-season result as "last match".
    if (nextUpcoming) {
      return res.status(404).json({ error: 'No finished matches found for this season.' });
    }

    return res.status(404).json({ error: 'No matches found for this team.' });
  } catch (err) {
    console.error('getLastMatchByTeam error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

/**
 * GET /api/:teamName/match/:matchId
 * Returns full match if team participated.
 * Query params:
 *   - enrich_lineup=true: Fetch additional player data from SportMonks (jersey numbers, images, etc.)
 *   - include_statistics=true: Fetch match statistics from SportMonks API
 */
exports.getMatchByTeamAndId = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const matchId = Number(req.params.matchId);
    const enrichLineup = req.query.enrich_lineup === 'true';
    const includeStatistics = req.query.include_statistics === 'true';

    let match = await Match.findOne({
      match_id: matchId,
      $or: [
        { 'teams.home.team_name': fullName },
        { 'teams.away.team_name': fullName }
      ]
    }).lean();

    if (!match) return res.status(404).json({ error: 'Match not found' });

    // Optionally enrich lineup with additional player data
    if (enrichLineup && match.lineup) {
      try {
        const enrichedLineup = await enrichLineupData(match.lineup, {
          batchSize: 3, // Smaller batches for better API rate limiting
          delayMs: 200   // Longer delay between batches
        });
        
        match.lineup = enrichedLineup;
      } catch (enrichError) {
        console.warn(`[matchController] Failed to enrich lineup for match ${matchId}:`, enrichError.message);
        // Continue with original lineup data if enrichment fails
      }
    }

    // Optionally fetch and include statistics
    if (includeStatistics) {
      try {
        // Check if statistics are already populated and recent (not older than 1 hour)
        const hasRecentStats = match.statistics && 
          match.statistics.home && 
          match.statistics.away &&
          (match.statistics.home.length > 0 || match.statistics.away.length > 0) &&
          match.updated_at && 
          (Date.now() - new Date(match.updated_at).getTime()) < 60 * 60 * 1000;

        if (!hasRecentStats) {
          const sportMonksData = await fetchMatchStats(matchId, { includeStatistics: true });
          if (sportMonksData && sportMonksData.statistics) {
            const transformedStats = transformStatistics(sportMonksData.statistics, sportMonksData.participants);
            
            // Update the match object for the response
            match.statistics = transformedStats;
            
            // Update in database for future requests
            await Match.findOneAndUpdate(
              { match_id: matchId },
              { 
                $set: { 
                  statistics: transformedStats,
                  updated_at: new Date()
                }
              }
            );
          }
        }
      } catch (statsError) {
        console.warn(`[matchController] Failed to fetch statistics for match ${matchId}:`, statsError.message);
        // Continue without statistics if fetch fails
      }
    }

    if (match.match_info?.venue?.id) {
      try {
        match.match_info.venue = await registerVenue(match.match_info.venue) || match.match_info.venue;
      } catch (venueError) {
        console.warn(`[matchController] Venue enrichment failed for match ${matchId}:`, venueError.message);
      }
    }
    res.json(coverage.markMatch(match, req.coverage));
  } catch (err) {
    console.error('getMatchByTeamAndId error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

/**
 * GET /api/:teamName/match/:matchId/report
 * Returns only the report field (404 if not present).
 */
exports.getMatchReport = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const matchId = Number(req.params.matchId);

    // fetch match data with team info and basic details
    const match = await Match.findOne(
      {
        match_id: matchId,
        $or: [
          { 'teams.home.team_name': fullName },
          { 'teams.away.team_name': fullName }
        ]
      },
      {
        'reports.home': 1,
        'reports.away': 1,
        'teams.home.team_name': 1,
        'teams.home.team_id': 1,
        'teams.home.team_slug': 1,
        'teams.home.logo': 1,
        'teams.away.team_name': 1,
        'teams.away.team_id': 1,
        'teams.away.team_slug': 1,
        'teams.away.logo': 1,
        'score.home': 1,
        'score.away': 1,
        match_id: 1,
        date: 1,
        status: 1,
        match_status: 1,
        'match_info.league.id': 1,
        'match_info.league.name': 1
      }
    ).lean();

    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (!req.coverage.reportCompetitionIds.some(id => String(id) === String(match.match_info?.league?.id))) {
      return res.status(404).json({ error: 'Report not found' });
    }
    // determine which side the request is for (home or away)
    const isHome = (match.teams && match.teams.home && match.teams.home.team_name === fullName) || false;
    const isAway = (match.teams && match.teams.away && match.teams.away.team_name === fullName) || false;
    let reportId = null;
    if (isHome) reportId = match.reports && match.reports.home;
    else if (isAway) reportId = match.reports && match.reports.away;
    else return res.status(400).json({ error: 'Team not part of this match' });

    if (!reportId) return res.status(404).json({ error: 'Report not available yet' });

    // Prepare match details for response
    const matchDetails = {
      match_id: match.match_id,
      home_team: match.teams?.home?.team_name,
      away_team: match.teams?.away?.team_name,
      competition_name: match.match_info?.league?.name || match.league?.name || match.competition?.name || null,
      home_team_slug: match.teams?.home?.team_slug,
      away_team_slug: match.teams?.away?.team_slug,
      home_team_supported: req.coverage.teamIds.some(id => String(id) === String(match.teams?.home?.team_id)),
      away_team_supported: req.coverage.teamIds.some(id => String(id) === String(match.teams?.away?.team_id)),
      home_badge: match.teams?.home?.logo || null,
      away_badge: match.teams?.away?.logo || null,
      home_score: match.score?.home,
      away_score: match.score?.away,
      date: match.date,
      status: match.match_status?.short_name || match.match_status?.state || match.status
    };

    // If it's stored as legacy string, return it directly
    if (typeof reportId === 'string') {
      if (reportId.trim() === '') return res.status(404).json({ error: 'Report not available yet' });
      return res.json({ 
        ...matchDetails,
        report: reportId
      });
    }

    try {
      const reportDoc = await Report.findById(reportId).lean();
      if (!reportDoc) return res.status(404).json({ error: 'Report not found' });
      return res.json({ 
        ...matchDetails,
        report: reportDoc
      });
    } catch (e) {
      console.warn('getMatchReport: failed to load Report doc', e?.message || e);
      return res.status(500).json({ error: 'Failed to load report' });
    }
  } catch (err) {
    console.error('getMatchReport error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

/**
 * (Optional) GET /api/:teamName/upcoming
 */
exports.getUpcomingMatch = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const now = new Date();

    const upcoming = await Match.findOne({
      $and: [await coverage.matchFilter()],
      $or: [
        { 'teams.home.team_name': fullName },
        { 'teams.away.team_name': fullName }
      ],
      'match_info.starting_at': { $gt: now }
    })
      .sort({ 'match_info.starting_at': 1 })
      .lean();

    if (!upcoming) return res.status(404).json({ error: 'No upcoming match' });
    res.json(coverage.markMatch(upcoming, req.coverage));
  } catch (err) {
    console.error('getUpcomingMatch error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

exports.setMatchReport = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const matchId = Number(req.params.matchId);
    const { report } = req.body;

    if (!report || !String(report).trim()) {
      return res.status(400).json({ error: 'Report text is required' });
    }

    // create a Report doc for manual report text and attach to match
    const reportDoc = await Report.create({
      match_id: matchId,
      team_focus: fullName,
      headline: String(report).slice(0, 200),
      summary_paragraphs: [String(report)],
      key_moments: [],
      player_ratings: [],
      man_of_the_match: { player: null, reason: null },
      evidence_ref: {},
      meta: { generated_by: 'manual' }
    });

    // update match: set appropriate reports.home/away slot and metadata
    const match = await Match.findOne({ match_id: matchId, $or: [ { 'teams.home.team_name': fullName }, { 'teams.away.team_name': fullName } ]}).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const set = { 'reports.generated_at': new Date(), 'reports.model': 'manual' };
    if (match.home_team === fullName || (match.teams && match.teams.home && match.teams.home.team_name === fullName)) set['reports.home'] = reportDoc._id;
    else if (match.away_team === fullName || (match.teams && match.teams.away && match.teams.away.team_name === fullName)) set['reports.away'] = reportDoc._id;

    await Match.findOneAndUpdate({ match_id: matchId }, { $set: set });
    res.json({ ok: true, match_id: matchId, report_id: reportDoc._id });
  } catch (err) {
    console.error('setMatchReport error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

/**
 * GET /api/matches/live
 * Returns live and upcoming matches, prioritizing top leagues
 */
exports.getLiveMatches = async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const now = new Date();
    
    // Define top league priorities
    const topLeagueIds = [39, 140, 78, 135, 61]; // EPL, La Liga, Bundesliga, Serie A, Ligue 1
    
    // Get live matches first (currently in progress)
    // Add fallback: exclude matches that started more than 3 hours ago (likely stuck in live status)
    const threeHoursAgo = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    
    const liveMatches = await Match.find({
      $and: [
        await coverage.matchFilter(),
        {
          $or: [
            { 'match_status.short_name': { $in: ['1H', '2H', 'HT', 'ET', 'BT', 'P', 'SUSP'] } },
            { status: { $in: ['LIVE', 'IN_PLAY', 'HALF_TIME', 'EXTRA_TIME'] } }
          ]
        },
        // Filter out matches that started more than 3 hours ago (fallback for stuck statuses)
        { 'match_info.starting_at': { $gte: threeHoursAgo } }
      ]
    })
    .select({
      match_id: 1,
      teams: 1,
      score: 1,
      match_status: 1,
      match_info: 1,
      minute: 1,
      status: 1
    })
    .lean();

    // Get upcoming matches for today, prioritizing top leagues
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const upcomingMatches = await Match.find({
      $and: [await coverage.matchFilter()],
      'match_info.starting_at': { $gte: now, $lt: tomorrow },
      $or: [
        { 'match_status.short_name': { $in: ['NS', 'TBD'] } },
        { status: { $in: ['SCHEDULED', 'NOT_STARTED'] } }
      ]
    })
    .select({
      match_id: 1,
      teams: 1,
      score: 1,
      match_status: 1,
      match_info: 1,
      minute: 1,
      status: 1
    })
    .sort({ 'match_info.starting_at': 1 })
    .lean();

    // Combine and prioritize
    let allMatches = [...liveMatches, ...upcomingMatches];
    
    // Log if we filtered out any potentially stuck matches
    
    
    // Sort by priority: live matches first, then by league priority, then by time
    allMatches.sort((a, b) => {
      const aIsLive = a.match_status?.short_name && ['1H', '2H', 'HT', 'ET', 'BT', 'P', 'SUSP'].includes(a.match_status.short_name);
      const bIsLive = b.match_status?.short_name && ['1H', '2H', 'HT', 'ET', 'BT', 'P', 'SUSP'].includes(b.match_status.short_name);
      
      if (aIsLive && !bIsLive) return -1;
      if (!aIsLive && bIsLive) return 1;
      
      // Both live or both upcoming - sort by league priority
      const aLeagueId = a.match_info?.league?.id;
      const bLeagueId = b.match_info?.league?.id;
      const aPriority = topLeagueIds.indexOf(aLeagueId);
      const bPriority = topLeagueIds.indexOf(bLeagueId);
      
      if (aPriority !== -1 && bPriority === -1) return -1;
      if (aPriority === -1 && bPriority !== -1) return 1;
      if (aPriority !== -1 && bPriority !== -1) return aPriority - bPriority;
      
      // Same priority - sort by time
      const aTime = new Date(a.match_info?.starting_at || 0);
      const bTime = new Date(b.match_info?.starting_at || 0);
      return aTime - bTime;
    });

    res.json(allMatches.slice(0, limit).map(match => coverage.markMatch(match, req.coverage)));
  } catch (err) {
    console.error('getLiveMatches error:', err);
    res.status(500).json({ error: 'Failed to get live matches' });
  }
};

/**
 * GET /api/matches/today
 * Returns all matches for a specific date (default today)
 */
exports.getTodayMatches = async (req, res) => {
  try {
    const { date } = req.query;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    
    let targetDate;
    if (date) {
      targetDate = new Date(date);
    } else {
      targetDate = new Date();
    }
    
    targetDate.setHours(0, 0, 0, 0);
    const nextDay = new Date(targetDate);
    nextDay.setDate(nextDay.getDate() + 1);
    
    const matches = await Match.find({
      $and: [await coverage.matchFilter()],
      'match_info.starting_at': {
        $gte: targetDate,
        $lt: nextDay
      }
    })
    .select({
      match_id: 1,
      teams: 1,
      score: 1,
      match_status: 1,
      match_info: 1,
      minute: 1,
      status: 1
    })
    .sort({ 'match_info.starting_at': 1 })
    .limit(limit)
    .lean();

    res.json((matches || []).map(match => coverage.markMatch(match, req.coverage)));
  } catch (err) {
    console.error('getTodayMatches error:', err);
    res.status(500).json({ error: 'Failed to get today matches' });
  }
};

/**
 * GET /api/:teamName/match/:matchId/schema
 * Returns JSON-LD schema for live/completed match
 */
exports.getMatchSchema = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const matchId = Number(req.params.matchId);

    const match = await Match.findOne({
      match_id: matchId,
      $or: [
        { 'teams.home.team_name': fullName },
        { 'teams.away.team_name': fullName }
      ]
    }).lean();

    if (!match) return res.status(404).json({ error: 'Match not found' });

    const publicMatch = coverage.markMatch(match, req.coverage);
    const graph = buildLiveMatchGraph(publicMatch);
    const matchUrl = matchPageUrl(publicMatch);
    const schema = schemaScript(graph);
    
    // Return as JSON response with the schema content
    res.set('Cache-Control', 'no-store');
    res.json({
      schema,
      graph,
      matchUrl,
      competition_name: match.match_info?.league?.name || match.league?.name || match.competition?.name || null,
      generated_at: new Date().toISOString()
    });
  } catch (err) {
    console.error('getMatchSchema error:', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Server error' });
  }
};

/**
 * Transform SportMonks statistics data to our database format
 * @param {Array} statistics - SportMonks statistics array
 * @param {Array} participants - SportMonks participants array
 * @returns {Object} - Transformed statistics object with home and away arrays
 */
function transformStatistics(statistics, participants) {
  if (!statistics || !Array.isArray(statistics)) {
    return { home: [], away: [] };
  }

  // Extract home and away participant IDs
  const homeParticipant = participants?.find(p => p.meta?.location === 'home');
  const awayParticipant = participants?.find(p => p.meta?.location === 'away');

  const result = {
    home: [],
    away: []
  };

  statistics.forEach(stat => {
    const transformedStat = {
      type_id: stat.type_id,
      type: getStatisticTypeName(stat.type_id),
      value: stat.data?.value || stat.value || 0,
      participant_id: stat.participant_id
    };

    // Assign to home or away based on participant_id
    if (stat.participant_id === homeParticipant?.id) {
      result.home.push(transformedStat);
    } else if (stat.participant_id === awayParticipant?.id) {
      result.away.push(transformedStat);
    }
  });

  return result;
}

/**
 * GET /api/:teamName/match/:matchId/opponent-scout
 * Returns opponent scout information (standings, form) for a specific match
 */
exports.getOpponentScout = async (req, res) => {
  try {
    const teamSlug = req.params.teamName;
    const fullName = await resolveTeamNameOrThrow(teamSlug);
    const matchId = Number(req.params.matchId);

    // Find the match
    const match = await Match.findOne({
      match_id: matchId,
      $or: [
        { 'teams.home.team_name': fullName },
        { 'teams.away.team_name': fullName }
      ]
    }).lean();

    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // Determine opponent
    const isHomeTeam = match.teams.home.team_name === fullName;
    const opponentTeamId = isHomeTeam 
      ? match.teams.away.team_id 
      : match.teams.home.team_id;
    const opponentTeamName = isHomeTeam 
      ? match.teams.away.team_name 
      : match.teams.home.team_name;

    if (!opponentTeamId) {
      return res.status(404).json({ 
        error: 'Opponent team ID not available',
        opponent_name: opponentTeamName
      });
    }

    // Get league ID from match
    const leagueId = match.match_info?.league?.id;

    if (!leagueId) {
      return res.json({
        opponent_name: opponentTeamName,
        opponent_id: opponentTeamId,
        standings: null,
        message: 'League information not available'
      });
    }

    // Fetch opponent standings from the same league
    const { getTeamPositionInLeague } = require('../services/standingsService');
    const opponentStanding = await getTeamPositionInLeague(leagueId, opponentTeamId);

    if (!opponentStanding) {
      return res.json({
        opponent_name: opponentTeamName,
        opponent_id: opponentTeamId,
        league_id: leagueId,
        league_name: match.match_info.league.name,
        standings: null,
        message: 'Standings not available for this league'
      });
    }

    // Return opponent scout information
    res.json({
      opponent_name: opponentTeamName,
      opponent_id: opponentTeamId,
      league_id: leagueId,
      league_name: match.match_info.league.name,
      standings: {
        position: opponentStanding.position,
        points: opponentStanding.points,
        played: opponentStanding.played,
        won: opponentStanding.won,
        drawn: opponentStanding.drawn,
        lost: opponentStanding.lost,
        goals_for: opponentStanding.goals_for,
        goals_against: opponentStanding.goals_against,
        goal_difference: opponentStanding.goal_difference,
        form: opponentStanding.form || [], // Array of W/D/L
      }
    });
  } catch (err) {
    console.error('getOpponentScout error:', err);
    res.status(err.statusCode || 500).json({ 
      error: err.message || 'Server error' 
    });
  }
};
