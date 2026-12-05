// services/matchInterpretation.js
// STEP 1: Fast interpretation of raw match data into structured narrative

const { client } = require('../utils/openai');
const { recordReportRequest } = require('./reportUsage');
const { getMatchDecision, focusedOutcome } = require('./matchOutcome');
const { loadContext, renderContext } = require('./reportContext');
const interpretationTask = loadContext('interpretation-task.md');
const interpretationOutput = loadContext('interpretation-output.md');

const RUN1_PROMPT_VERSION = 'run1-creator-context-2026-12-04.1';

// Translate the backend-computed odds consensus (models/Match.js `odds`) into evidence
// relative to the focused team. Never passes raw per-bookmaker rows to the model.
function buildMarketContext(odds, teamSide) {
  if (!odds || !odds.available) return { available: false };

  const opponentSide = teamSide === 'home' ? 'away' : 'home';
  const probs = odds.probabilities || {};

  let focused_team_expectation = 'evenly_matched';
  if (odds.favourite === teamSide) focused_team_expectation = 'favourite';
  else if (odds.favourite === opponentSide) focused_team_expectation = 'underdog';

  return {
    available: true,
    market_name: odds.market_name,
    bookmakers_used: odds.bookmakers_used,
    confidence: odds.confidence,
    probabilities: { home: probs.home ?? null, draw: probs.draw ?? null, away: probs.away ?? null },
    favourite: odds.favourite,
    favourite_strength: odds.favourite_strength,
    focused_team_expectation,
    focused_team_win_probability: probs[teamSide] ?? null,
    opponent_win_probability: probs[opponentSide] ?? null
  };
}

// Translate the backend-computed Pressure Index summary (models/Match.js `pressure_summary`)
// into evidence relative to the focused team. Never passes the raw minute-by-minute array.
function buildPressureContext(pressureSummary, teamSide) {
  if (!pressureSummary || !pressureSummary.available) return { available: false };

  return {
    available: true,
    overall_balance: pressureSummary.overall_balance || null,
    focused_team_pressure_share: pressureSummary.overall_balance?.[`${teamSide}_pct`] ?? null,
    sustained_pressure_periods: pressureSummary.sustained_pressure_periods || [],
    pressure_around_goals: pressureSummary.pressure_around_goals || [],
    pressure_after_leading: pressureSummary.pressure_after_leading || null
  };
}

/**
 * Analyze raw match data and generate a structured narrative interpretation.
 * Uses a cheaper/faster model to extract key narrative elements.
 * 
 * @param {Object} params - Input parameters
 * @param {Object} params.match - Match data from database
 * @param {Array} params.creatorComments - Published creator observations
 * @param {String} params.teamFocus - Name of the focused team
 * @param {Boolean} params.isCup - Whether this is a cup competition
 * @param {String} params.competitionName - Name of competition
 * @param {String} params.competitionStage - Stage/round name
 * @returns {Promise<Object>} Structured narrative interpretation
 */
async function interpretMatch({
  match,
  creatorComments = [],
  teamFocus,
  teamSide,
  isCup = false,
  competitionName = 'Unknown',
  competitionStage = 'Unknown',
  trace = null
}) {
  const events = match.events || [];
  const ratings = match.player_ratings || [];
  const stats = match.statistics || match.stats || {};
  const coaches = match.coaches || [];
  
  // Extract coach/manager names for both teams
  const homeCoach = coaches.find(c => c.meta?.participant_id === match.teams?.home?.team_id);
  const awayCoach = coaches.find(c => c.meta?.participant_id === match.teams?.away?.team_id);
  const focusedCoach = teamSide === 'home' ? homeCoach : awayCoach;
  
  // Determine match result from focused team's perspective
  const homeScore = match.score?.home || 0;
  const awayScore = match.score?.away || 0;
  
  const { decided_by: decidedBy, penalty_shootout: penaltyShootout } = getMatchDecision(match);
  const result = focusedOutcome({ score: { home: homeScore, away: awayScore }, side: teamSide, penaltyShootout });
  
  // Build concise evidence for interpretation
  const evidence = {
    historical_context: match.report_context || null,
    statistical_context: match.statistical_context || null,
    league_context: match.league_context || { available: false },
    match: {
      home: match.home_team,
      away: match.away_team,
      home_team_name: match.teams?.home?.team_name,
      away_team_name: match.teams?.away?.team_name,
      score: match.score,
      focused_team: teamFocus,
      focused_side: teamSide,
      result: result, // won/lost/drew, or won/lost on penalties
      decided_by: decidedBy,
      penalty_shootout: penaltyShootout ? { home: penaltyShootout.home, away: penaltyShootout.away, winner_side: penaltyShootout.winner_side } : null,
      competition: competitionName,
      stage: competitionStage,
      is_cup: isCup,
      manager: focusedCoach ? (focusedCoach.common_name || focusedCoach.name || focusedCoach.display_name) : null,
      venue: match.match_info?.venue?.name || null,
      referee: match.match_info?.referee?.common_name || match.match_info?.referee?.name || null
    },
    timeline: events
      .filter(e => {
        const eventType = (e.type || '').toLowerCase().replace(/[\s-]/g, '_');
        return ['goal', 'owngoal', 'own_goal', 'penalty', 'penalty_goal', 'yellowcard', 'redcard', 'substitution'].includes(eventType);
      })
      .slice(0, 50)
      .map(e => ({
        event_id: e.id || null,
        minute: e.minute,
        extra_minute: e.extra_minute,
        type: e.type,
        player: e.player || e.player_name,
        related_player: e.related_player || e.related_player_name,
        team: e.team,
        result: e.result,
        info: e.info
      })),
    stats: Array.isArray(stats.home) || Array.isArray(stats.away) ? {
      home: stats.home || [],
      away: stats.away || []
    } : {
      possession: stats.possession,
      shots: stats.shots,
      shots_on_target: stats.shotsOnTarget,
      corners: stats.corners,
      fouls: stats.fouls
    },
    top_performers: ratings
      .filter(r => r.rating && r.rating >= 7.0)
      .slice(0, 10)
      .map(r => ({
        player: r.player || r.player_name,
        rating: r.rating,
        team_id: r.team_id
      })),
    creator_comments: creatorComments,
    // Additional analytical layer (backend pre-processed - see buildMarketContext/buildPressureContext).
    // Either block may be { available: false } when Sportmonks odds/Pressure Index coverage is missing.
    market_context: buildMarketContext(match.odds, teamSide),
    pressure_context: buildPressureContext(match.pressure_summary, teamSide)
  };

  const prompt = buildInterpretationPrompt(evidence, teamFocus);
  const model = process.env.INTERPRETATION_MODEL || 'gpt-6-luna';
  const completionLimit = Math.min(16000, 3000 + Math.max(0, creatorComments.length - 10) * 225);
  const systemPrompt = 'You are a match analyst extracting narrative structure from match data. Return only JSON.';
  const runStartedAt = new Date();

  if (trace) {
    trace.prompt_version = RUN1_PROMPT_VERSION;
    trace.prompt_hash = require('crypto').createHash('sha256').update(prompt).digest('hex');
    trace.model = model;
    trace.provider = 'openai';
    trace.system_prompt = systemPrompt;
    trace.started_at = runStartedAt;
    trace.input_snapshot = evidence;
    trace.prompt = prompt;
  }

  let completion;
  try {
    completion = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      ...(model.startsWith('gpt-6-')
        ? { reasoning_effort: 'none', max_completion_tokens: completionLimit }
        : { temperature: 0.3, max_tokens: completionLimit }),
      response_format: { type: 'json_object' }
    });
    recordReportRequest(trace, { provider: 'openai', model, startedAt: runStartedAt, response: completion });
  } catch (error) {
    recordReportRequest(trace, { provider: 'openai', model, startedAt: runStartedAt, error });
    throw error;
  }

  if (completion.choices?.[0]?.finish_reason === 'length') {
    throw new Error('Interpretation output exceeded the completion token limit');
  }
  const text = completion.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('No interpretation output from model');
  let interpretation;
  try {
    interpretation = JSON.parse(text);
  } catch (e) {
    // Fallback: try to extract JSON from text
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      interpretation = JSON.parse(match[0]);
    } else {
      throw new Error('Invalid interpretation JSON output');
    }
  }

  interpretation.social_context = [];
  const creatorIds = new Set(creatorComments.map(comment => String(comment.id)));
  interpretation.creator_observations = (Array.isArray(interpretation.creator_observations)
    ? interpretation.creator_observations : [])
    .filter(observation => observation && creatorIds.has(String(observation.source_id)) &&
      typeof observation.observation === 'string' && observation.observation.trim());

  // Add metadata
  interpretation.generated_at = new Date().toISOString();
  interpretation.model = model;

  if (trace) {
    trace.completed_at = new Date();
    trace.output = interpretation;
  }

  return interpretation;
}

/**
 * Build the interpretation prompt
 */
function buildInterpretationPrompt(evidence, teamFocus) {
  const { result, focused_side, score, penalty_shootout: shootout, decided_by: decidedBy } = evidence.match;
  const resultText = result === 'won' ? 'WON' : result === 'lost' ? 'LOST' : 'DREW';
  const decisionText = shootout
    ? ` after extra time, then ${result === 'won on penalties' ? 'WON' : 'LOST'} ${shootout.home}-${shootout.away} (home-away) on penalties. Shootout kicks are not goals or match-minute events.`
    : decidedBy === 'extra_time' ? ' after extra time' : '';
  const scoreText = `${score.home}-${score.away}${decisionText}`;
  
  return renderContext(interpretationTask, {
    teamFocus, focusedSide: focused_side, result: resultText, score: scoreText,
    competition: evidence.match.competition, stage: evidence.match.stage,
    evidence: JSON.stringify(evidence, null, 2)
  }) + '\n\n' + interpretationOutput;
}

module.exports = {
  interpretMatch
};
