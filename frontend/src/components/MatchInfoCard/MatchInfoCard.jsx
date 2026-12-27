import { getMatchUrl } from '../../utils/matchUrl.mjs';
// src/components/MatchInfoCard/MatchInfoCard.jsx
import { Link as RouterLink } from "react-router-dom";
import { useState, useEffect } from "react";
import { getOpponentScout } from "../../api";
import { toPublicTeamSlug } from "../../utils/teamSlug";
import "./MatchInfoCard.css";
import "../LiveScoreCards/livescorecards.css";

const MatchInfoCard = ({
  matchInfo,
  teamName,
  teamSlug,
  type = "last", // 'last' or 'next'
  showLinks = true,
  showLiveScore = true, // show score/minute/FT in place of time & date when live or finished
  className = "",
  linkComponent: LinkComponent = RouterLink,
  loadScout = true,
}) => {
  const [opponentScout, setOpponentScout] = useState(null);
  const [loadingScout, setLoadingScout] = useState(false);

  // Fetch opponent scout data
  useEffect(() => {
    if (!loadScout || !matchInfo?.match_id || !teamSlug) return;

    const fetchOpponentScout = async () => {
      setLoadingScout(true);
      try {
        const scoutData = await getOpponentScout(teamSlug, matchInfo.match_id);
        setOpponentScout(scoutData);
      } catch (error) {
        console.error("Failed to fetch opponent scout:", error);
        setOpponentScout(null);
      } finally {
        setLoadingScout(false);
      }
    };

    fetchOpponentScout();
  }, [matchInfo?.match_id, teamSlug, loadScout]);

  if (!matchInfo) {
    return (
      <div className={`match-info-card empty ${className}`}>
        <p>
          No {type === "last" ? "recent" : "upcoming"} match data available.
        </p>
      </div>
    );
  }

  const isLastMatch = type === "last";
  const isLive =
    matchInfo.is_live ||
    ["live", "1H", "2H", "HT"].includes(matchInfo.status) ||
    ["live", "1H", "2H", "HT"].includes(
      matchInfo._fullMatch?.match_status?.state
    );
  const isFT =
    ["ft", "finished", "ended", "full-time", "full time"].includes(
      String(matchInfo.status || "").toLowerCase()
    ) ||
    ["ft", "finished", "ended", "full-time", "full time"].includes(
      String(matchInfo._fullMatch?.match_status?.state || "").toLowerCase()
    );
  const liveMinute =
    matchInfo._fullMatch?.match_status?.minute ?? matchInfo.match_info?.minute;
  const matchDate = new Date(matchInfo.date);
  const now = new Date();
  const isToday = matchDate.toDateString() === now.toDateString();
  const isTomorrow =
    matchDate.toDateString() ===
    new Date(now.getTime() + 24 * 60 * 60 * 1000).toDateString();

  // Calculate days difference for within 3 days check
  const daysDiff = Math.floor((matchDate - now) / (1000 * 60 * 60 * 24));
  const isWithin3Days = Math.abs(daysDiff) <= 3;

  // Get team slugs for links
  const opponentSlug = toPublicTeamSlug(matchInfo.opponent_slug, matchInfo.opponent_name);
  const Link = ({ to, children, ...props }) => (
    matchInfo.opponent_supported === false && to.startsWith(`/${opponentSlug}/`)
      ? <span {...props}>{children}</span>
      : <LinkComponent to={to} {...props}>{children}</LinkComponent>
  );
  const matchId = matchInfo.match_id;

  // Format date and time separately
  let dateDisplay, timeDisplay;

  if (isLive) {
    dateDisplay = "LIVE";
    timeDisplay = matchInfo.match_info?.minute
      ? `${matchInfo.match_info.minute}'`
      : "";
  } else {
    // Format time as HH:MM in local time
    timeDisplay = matchDate.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    // Format date
    if (isToday) {
      dateDisplay = "Today";
    } else if (isTomorrow && !isLastMatch) {
      dateDisplay = "Tomorrow";
    } else if (isWithin3Days) {
      // Show day of week for dates within 3 days
      dateDisplay = matchDate.toLocaleDateString("en-US", { weekday: "long" });
    } else {
      // Show full date for dates beyond 3 days
      dateDisplay = matchDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
    }
  }

  return (

    <div>
      <div className="match-team-info-header">

        <div>
          <div className="match-team-info-badge left">
            <img
              src={matchInfo.home_game ? matchInfo.team_logo : matchInfo.opponent_logo}
              alt={matchInfo.home_game ? matchInfo.team_name : matchInfo.opponent_name}
            />
          </div>
          <div className="match-info-team-name">
            {matchInfo.home_game ? (
              <Link to={getMatchUrl(matchId, teamSlug)} className="team-name-link">
                <p>{teamName}</p>
              </Link>
            ) : (
              <Link to={getMatchUrl(matchId, opponentSlug)} className="team-name-link">
                <p>{matchInfo.opponent_name}</p>
              </Link>
            )}
          </div>
        </div>


        <div>
          <span className="match-time">
            {showLiveScore && (isLive || isFT)
              ? `${matchInfo.score?.home ?? 0} - ${matchInfo.score?.away ?? 0}`
              : matchInfo.status === "FT"
                ? "FT"
                : matchInfo.status === "Live"
                  ? matchInfo._fullMatch.match_status.minute
                  : matchInfo.status === "HT"
                    ? "HT"
                    : timeDisplay}
          </span>
          <span className="match-date">
            {showLiveScore && isLive
              ? liveMinute
                ? `${liveMinute}'`
                : "LIVE"
              : showLiveScore && isFT
                ? "FT"
                : dateDisplay}
          </span>

        </div>

        <div>
          <div className="match-team-info-badge right">
            <img
              src={matchInfo.home_game ? matchInfo.opponent_logo : matchInfo.team_logo}
              alt={matchInfo.home_game ? matchInfo.opponent_name : matchInfo.team_name}
            />
          </div>
          <div className="match-info-team-name">
            {matchInfo.home_game ? (
              <Link to={getMatchUrl(matchId, opponentSlug)} className="team-name-link">
                <p>{matchInfo.opponent_name}</p>
              </Link>
            ) : (
              <Link to={getMatchUrl(matchId, teamSlug)} className="team-name-link">
                <p>{teamName}</p>
              </Link>
            )}
          </div>
        </div>

      </div>
      {/* <div className={`scorecard ${type} ${isLive ? "live" : ""} ${className}`}>
        <div className="scorecard-status">
          <span>{dateDisplay}</span>
          <span>
            {matchInfo.status === "FT"
              ? "FT"
              : matchInfo.status === "Live"
                ? matchInfo._fullMatch.match_status.minute
                : matchInfo.status === "HT"
                  ? "HT"
                  : timeDisplay}
          </span>

          {isLive && (
            <span className="live-indicator">
              {matchInfo._fullMatch?.match_status?.short_name ||
                matchInfo.status ||
                "LIVE"}
            </span>
          )}

        </div>
        <div className="to-scorecard-inner">
          <div className="scorecard-inner">
            <div className="scorecard-teams">
              <div>
                {matchInfo.home_game && matchInfo.team_logo && (
                  <img className="scorecard-team-logo" src={matchInfo.team_logo} alt="" />
                )}
                {!matchInfo.home_game && matchInfo.opponent_logo && (
                  <img className="scorecard-team-logo" src={matchInfo.opponent_logo} alt="" />
                )}
                {matchInfo.home_game ? (
                  <Link to={getMatchUrl(matchId, teamSlug)} className="team-name-link">
                    <p>{teamName}</p>
                  </Link>
                ) : (
                  <Link to={getMatchUrl(matchId, opponentSlug)} className="team-name-link">
                    <p>{matchInfo.opponent_name}</p>
                  </Link>
                )}
              </div>
              <div>
                {matchInfo.home_game && matchInfo.opponent_logo && (
                  <img className="scorecard-team-logo" src={matchInfo.opponent_logo} alt="" />
                )}
                {!matchInfo.home_game && matchInfo.team_logo && (
                  <img className="scorecard-team-logo" src={matchInfo.team_logo} alt="" />
                )}
                {matchInfo.home_game ? (
                  <Link to={getMatchUrl(matchId, opponentSlug)} className="team-name-link">
                    <p>{matchInfo.opponent_name}</p>
                  </Link>
                ) : (
                  <Link to={getMatchUrl(matchId, teamSlug)} className="team-name-link">
                    <p>{teamName}</p>
                  </Link>
                )}
              </div>
            </div>
            <div className="scorecard-icon">
              <div>
                <p className="scorecard-score">{matchInfo.score.home}</p>
                <p className="scorecard-score">{matchInfo.score.away}</p>
              </div>
            </div>
          </div>
        </div> */}

      {/* <div className="match-overview"> */}
      {/* <div className="match-scores">
          <div className="match-team-name">
            <p>{matchInfo.home_game ? teamName : matchInfo.opponent_name}</p>
            <p>{matchInfo.home_game ? matchInfo.opponent_name : teamName}</p>
          </div>
          {isLastMatch || isLive ? (
            <div className="to-score">
              {isLive
                ? // Live match - show current score
                  matchInfo.home_game
                  ? `${matchInfo.score?.home || 0} - ${
                      matchInfo.score?.away || 0
                    }`
                  : `${matchInfo.score?.away || 0} - ${
                      matchInfo.score?.home || 0
                    }`
                : // Last match - show final score
                matchInfo.home_game
                ? `${matchInfo.goals_for} - ${matchInfo.goals_against}`
                : `${matchInfo.goals_against} - ${matchInfo.goals_for}`}
            </div>
          ) : (
            <span className="vs"> vs </span>
          )}
        </div> */}
      {/* </div> */}
      <div className="match-detail-container">

        <div className="match-details">
          <div className="result-details">
            {isLastMatch && [true, false, null].includes(matchInfo.win) && (
              <span className="result">
                {matchInfo.win === true && <span className="win">🏆 Win</span>}
                {matchInfo.win === false && <span className="loss">😞 Loss</span>}
                {matchInfo.win === null && <span className="draw">🤝 Draw</span>}
                <span className="separator"> • </span>
              </span>

            )}
            <span className={`venue ${matchInfo.home_game ? "home" : "away"}`}>
              {matchInfo.home_game ? "🏠 Home" : "✈️ Away"}
            </span>
            {[
              matchInfo.venue?.city_name || matchInfo.match_info?.venue?.city_name || matchInfo._fullMatch?.match_info?.venue?.city_name,
              matchInfo.league?.name || matchInfo.match_info?.league?.name || matchInfo._fullMatch?.match_info?.league?.name,
              matchInfo.round?.name ?? matchInfo.match_info?.round?.name ?? matchInfo._fullMatch?.match_info?.round?.name,
            ].map((value, index) =>
              value !== null && value !== undefined && String(value).trim() !== "" ? (
                <span key={index}>
                  <span className="separator"> • </span>
                  {index === 2 ? (/^\d+$/.test(String(value)) ? `Matchweek ${value}` : value) : value}
                </span>
              ) : null
            )}
          </div>




        </div>

          {showLinks && matchInfo.match_id && (
            <div className="match-links">

              <Link to={getMatchUrl(matchInfo.match_id, teamSlug)}>
                Live updates
              </Link>
              {isLastMatch && matchInfo.report_available === true && (
                <>
                  <span className="separator"> • </span>
                  <Link to={getMatchUrl(matchInfo.match_id, teamSlug, 'report')}>
                    Match report
                  </Link>
                </>
              )}
            </div>
          )}
      
      </div>

      {/* Opponent Scout Section */}
      {opponentScout && opponentScout.standings && (
        <div className="opponent-scout">
          <div className="scout-header">Opponent Scout</div>
          <div className="scout-row">
            <div className="scout-info">
              <span>#{opponentScout.standings.position}</span>
              <span>{opponentScout.standings.points}pts</span>
              <span>{opponentScout.standings.won}W-{opponentScout.standings.drawn}D-{opponentScout.standings.lost}L</span>
            </div>
            {opponentScout.standings.form && opponentScout.standings.form.length > 0 && (
              <div className="form-display">
                {opponentScout.standings.form.slice(0, 5).map((result, index) => (
                  <span
                    key={index}
                    className={`form-badge form-${result.toLowerCase()}`}
                    title={result === 'W' ? 'Win' : result === 'D' ? 'Draw' : 'Loss'}
                  >
                    {result}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {loadingScout && (
        <div className="opponent-scout loading">
          <p>Loading opponent information...</p>
        </div>
      )}
    </div>
  );
};

export default MatchInfoCard;
