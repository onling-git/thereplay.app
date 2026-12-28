// src/pages/TeamOverview.jsx
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getLastMatchForTeam, getTeamStandings, getTeamCompetitions, getTeamFixtures, getTeamSeasonStatistics, getTeamCoverage } from "../api";
import { API_BASE } from "../api/base";
import MatchInfoCard from "../components/MatchInfoCard/MatchInfoCard";
import FixturesCard from "../components/FixturesCard/FixturesCard.jsx";
import StandingsPositionCard from "../components/StandingsPositionCard/StandingsPositionCard";
import CompetitionsCard from "../components/CompetitionsCard/CompetitionsCard";
import StandingsModal from "../components/StandingsModal/StandingsModal";
import { AdSenseAd, PremiumBanner } from "../components/AdSense";
import NewsCard from "../components/NewsCard/NewsCard";
import TeamTweetsCard from "../components/TeamTweetsCard/TeamTweetsCard";
import Breadcrumbs from "../components/Breadcrumbs/Breadcrumbs";
import { TeamHubCommunitySection } from "../components/TeamHubCommunity";
import TeamSeasonStatistics from "../components/TeamSeasonStatistics/TeamSeasonStatistics";
import TeamPreferenceButtons from "../components/TeamSelection/TeamPreferenceButtons";
import SportsTeamStructuredData from "../components/SportsTeamStructuredData";
import PageMetadata from "../components/PageMetadata";
import { teamMetadata } from "../utils/pageMetadata.mjs";
import { samePublicTeamSlug } from "../utils/teamSlug";


import news from "../assets/images/newspaper-regular-full.svg";


import "./css/teamoverview.css";

// Transform function to convert full match data to expected format
const transformMatchToMatchInfo = (match, teamSlug) => {
  if (!match) return null;

  if (!match.teams && match.opponent_name) {
    const isHome = !!match.home_game;
    const opponentName = match.opponent_name || "Unknown Opponent";
    const goalsFor = isHome ? (match.goals_for ?? 0) : (match.goals_against ?? 0);
    const goalsAgainst = isHome ? (match.goals_against ?? 0) : (match.goals_for ?? 0);

    return {
      team_slug: teamSlug,
      match_id: match.match_id,
      date: match.date || match.match_info?.starting_at,
      opponent_name: opponentName,
      opponent_slug: match.opponent_slug || null,
      team_logo: match.team_logo || null,
      opponent_logo: match.opponent_logo || null,
      home_game: isHome,
      goals_for: goalsFor,
      goals_against: goalsAgainst,
      win: match.win ?? null,
      status: match.status || "upcoming",
      league: match.league || null,
      venue: match.venue || null,
      score: match.score || { home: goalsFor, away: goalsAgainst },
      is_live: !!match.is_live,
      _fullMatch: match._fullMatch || match,
    };
  }

  // More comprehensive team detection
  const homeTeam = match.teams?.home || {
    team_name: match.home_team || "Home Team",
    team_slug: match.home_team_slug || null,
  };
  const awayTeam = match.teams?.away || {
    team_name: match.away_team || "Away Team",
    team_slug: match.away_team_slug || null,
  };

  // Check multiple ways to identify if this is the home team
  const isHome =
    homeTeam.team_slug === teamSlug ||
    match.home_team_slug === teamSlug ||
    (homeTeam.team_name &&
      homeTeam.team_name.toLowerCase().replace(/\s+/g, "-") === teamSlug) ||
    (match.home_team &&
      match.home_team.toLowerCase().replace(/\s+/g, "-") === teamSlug);

  const opponentTeam = isHome ? awayTeam : homeTeam;
  const homeScore = match.score?.home ?? 0;
  const awayScore = match.score?.away ?? 0;

  const goalsFor = isHome ? homeScore : awayScore;
  const goalsAgainst = isHome ? awayScore : homeScore;

  // Determine win/loss/draw for finished matches
  let win = null;
  const matchStatus = String(
    match.match_status?.state ||
    match.match_status?.developer_name ||
    match.status ||
    ""
  ).toLowerCase();
  const isFinished = [
    "ft",
    "finished",
    "ended",
    "full-time",
    "full time",
  ].includes(matchStatus);

  if (isFinished) {
    if (goalsFor > goalsAgainst) win = true;
    else if (goalsFor < goalsAgainst) win = false;
    else win = null; // draw
  }

  return {
    team_slug: teamSlug,
    match_id: match.match_id,
    date: match.match_info?.starting_at || match.date,
    opponent_name:
      opponentTeam.team_name || opponentTeam.name || "Unknown Opponent",
    opponent_slug: opponentTeam.team_slug || null,
    team_logo: isHome ? homeTeam.logo || null : awayTeam.logo || null,
    opponent_logo: opponentTeam.logo || null,
    home_game: isHome,
    goals_for: goalsFor,
    goals_against: goalsAgainst,
    win: win,
    status:
      match.match_status?.state ||
      match.match_status?.developer_name ||
      (typeof match.match_status === "string" ? match.match_status : null) ||
      match.status ||
      "unknown",
    league: match.match_info?.league || match.league || null,
    venue: match.match_info?.venue || match.venue || null,
    score: match.score,
    report_available: match.report_available === true,
    is_live: ["live", "1H", "2H", "HT"].includes(match.match_status?.state),
    // Include full match data for advanced use cases
    _fullMatch: match,
  };
};

const transformSnapshotToMatchInfo = (snapshot, teamSlug) => {
  if (!snapshot) return null;

  return transformMatchToMatchInfo(
    {
      match_id: snapshot.match_id,
      date: snapshot.date,
      teams: {
        home: snapshot.home_game
          ? { team_name: "", team_slug: teamSlug }
          : { team_name: snapshot.opponent_name || "", team_slug: snapshot.opponent_slug || null },
        away: snapshot.home_game
          ? { team_name: snapshot.opponent_name || "", team_slug: snapshot.opponent_slug || null }
          : { team_name: "", team_slug: teamSlug },
      },
      score: {
        home: snapshot.home_game ? (snapshot.goals_for ?? 0) : (snapshot.goals_against ?? 0),
        away: snapshot.home_game ? (snapshot.goals_against ?? 0) : (snapshot.goals_for ?? 0),
      },
      match_status: snapshot.is_live ? snapshot.status : { state: snapshot.status || "upcoming" },
      league: snapshot.league || null,
      venue: snapshot.venue || snapshot.match_info?.venue || null,
      home_team: snapshot.home_game ? teamSlug : snapshot.opponent_name,
      away_team: snapshot.home_game ? snapshot.opponent_name : teamSlug,
      home_team_slug: snapshot.home_game ? teamSlug : snapshot.opponent_slug,
      away_team_slug: snapshot.home_game ? snapshot.opponent_slug : teamSlug,
      status: snapshot.status,
      is_live: snapshot.is_live,
      _fullMatch: snapshot._fullMatch || snapshot,
    },
    teamSlug
  );
};

// eslint-disable-next-line no-unused-vars
const StatusBadge = ({ status }) => {
  // status may be an object (match.match_status) or a string
  const code = status?.developer_name ?? status?.state ?? status ?? "unknown";
  const cls = `status-badge status-${code}`;
  const label =
    code === "live"
      ? "LIVE"
      : code === "finished" || code === "FT"
        ? "FT"
        : "UPCOMING";
  return <span className={cls}>{label}</span>;
};

const formatMatchCountdown = (kickoffTime, currentTime) => {
  if (!kickoffTime) return null;

  const kickoffDate = new Date(kickoffTime);
  if (Number.isNaN(kickoffDate.getTime())) return null;

  const totalSeconds = Math.max(
    0,
    Math.floor((kickoffDate.getTime() - currentTime) / 1000)
  );
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}D ${hours}H`;
  if (hours > 0) return `${hours}H ${minutes}M`;
  if (minutes > 0) return `${minutes}M ${seconds}S`;
  return `${seconds}S`;
};

// Links fans to the live X search for the team's hashtag, falling back to x.com
const buildFanReactionsUrl = (twitter) => {
  const hashtag = [
    twitter?.feed_hashtag,
    twitter?.hashtag,
    ...(twitter?.alternative_hashtags || []),
  ]
    .map((tag) => String(tag || "").trim().replace(/^#+/, ""))
    .find(Boolean);

  if (!hashtag) return "https://x.com";

  return `https://x.com/search?q=${encodeURIComponent(`#${hashtag}`)}&src=typed_query&f=live`;
};

const TeamOverview = ({ initialHub = null }) => {
  const { teamSlug } = useParams(); // route should be /:teamSlug
  const [teamData, setTeamData] = useState(initialHub ? { team: initialHub.team } : null);
  const [loadingTeam, setLoadingTeam] = useState(!initialHub);
  const [error, setError] = useState(null);
  // Legacy match state — consumed by the (currently commented) legacy debug section below
  // eslint-disable-next-line no-unused-vars
  const [match, setMatch] = useState(null);
  // eslint-disable-next-line no-unused-vars
  const [loadingMatch, setLoadingMatch] = useState(true);
  const [standings, setStandings] = useState(initialHub?.standings || []);
  const [loadingStandings, setLoadingStandings] = useState(false);
  const [competitions, setCompetitions] = useState(initialHub?.competitions || []);
  const [loadingCompetitions, setLoadingCompetitions] = useState(false);
  const [seasonStatistics, setSeasonStatistics] = useState(initialHub?.statistics || []);
  const [loadingSeasonStatistics, setLoadingSeasonStatistics] = useState(false);
  const [seasonStatisticsError, setSeasonStatisticsError] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [hasTweets, setHasTweets] = useState(Boolean(initialHub?.tweets?.length));
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [metadataLeague, setMetadataLeague] = useState(null);

  useEffect(() => {
    let active = true;
    setMetadataLeague(null);
    Promise.resolve().then(() => getTeamCoverage()).then(coverage => {
      if (!Array.isArray(coverage?.teams)) throw new Error('Invalid public team coverage response');
      const found = coverage.teams.find(item => samePublicTeamSlug(item.slug, teamSlug, item.name));
      if (!found?.name) throw new Error(`Team not found in public coverage: ${teamSlug}`);
      if (active) setMetadataLeague({ slug: teamSlug, name: found.current_league });
    }).catch(error => console.error('Error loading team league metadata:', error));
    return () => { active = false; };
  }, [teamSlug]);

  // Scroll to top when navigating to this page
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [teamSlug]);

  useEffect(() => {
    const timerId = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => clearInterval(timerId);
  }, []);

  // Fetch team data using the team endpoint
  useEffect(() => {
    if (!teamSlug) return;

    let active = true;
    const fetchTeamData = async () => {
      setLoadingTeam(true);
      setTeamData(null);
      setError(null);

      try {
        const response = await fetch(`${API_BASE}/api/teams/${encodeURIComponent(teamSlug)}`);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        if (active) setTeamData({ team: data });
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoadingTeam(false);
      }
    };

    fetchTeamData();
    return () => {
      active = false;
    };
  }, [teamSlug]);

  useEffect(() => {
    if (!teamSlug) return;
    setLoadingMatch(true);
    getLastMatchForTeam(teamSlug)
      .then(setMatch)
      .catch((err) => {
        // 404 is expected when no matches exist
        if (err.status === 404) setMatch(null);
        else
          console.warn(
            "Failed to fetch legacy match data:",
            err.body || err.message
          );
      })
      .finally(() => setLoadingMatch(false));
  }, [teamSlug]);

  // Extract team data and create match info from references
  const team = teamData?.team;
  // eslint-disable-next-line no-unused-vars -- kept for the commented legacy/last-match UI below
  const [lastMatch, setLastMatch] = useState(null);
  const [nextMatchData, setNextMatch] = useState(() => initialHub?.nextMatch
    ? transformMatchToMatchInfo(initialHub.nextMatch, teamSlug)
    : initialHub?.team?.next_match_info
      ? transformSnapshotToMatchInfo(initialHub.team.next_match_info, teamSlug)
      : null);
  const nextMatch = samePublicTeamSlug(nextMatchData?.team_slug, team?.slug, "", team?.name) ? nextMatchData : null;
  const [recentMatches, setRecentMatches] = useState(() =>
    (initialHub?.fixtures?.recent || []).map(match => transformMatchToMatchInfo(match, teamSlug)));
  const [upcomingMatches, setUpcomingMatches] = useState(() =>
    (initialHub?.fixtures?.upcoming || []).map(match => transformMatchToMatchInfo(match, teamSlug)));

  // Fetch match details based on last_match and next_match IDs
  useEffect(() => {
    if (!team || !samePublicTeamSlug(team.slug, teamSlug, team.name)) return;

    let active = true;
    setLastMatch(team.last_match_info ? transformSnapshotToMatchInfo(team.last_match_info, teamSlug) : null);
    setNextMatch(team.next_match_info ? transformSnapshotToMatchInfo(team.next_match_info, teamSlug) : null);

    const fetchMatches = async () => {
      const promises = [];

      // Fetch last match if ID exists
      if (team.last_match) {
        promises.push(
          fetch(`${API_BASE}/api/matches/${team.last_match}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((match) => ({ type: "last", match }))
            .catch((err) => {
              console.warn("Last match fetch error:", err);
              return { type: "last", match: null };
            })
        );
      }

      // Fetch next match if ID exists
      if (team.next_match) {
        promises.push(
          fetch(`${API_BASE}/api/matches/${team.next_match}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((match) => ({ type: "next", match }))
            .catch((err) => {
              console.warn("Next match fetch error:", err);
              return { type: "next", match: null };
            })
        );
      }

      if (promises.length > 0) {
        const results = await Promise.all(promises);
        if (!active) return;

        results.forEach(({ type, match }) => {
          if (match) {
            // Transform match to expected format
            const transformedMatch = transformMatchToMatchInfo(match, teamSlug);
            if (type === "last") {
              setLastMatch(transformedMatch);
            } else {
              setNextMatch(transformedMatch);
            }
          }
        });
      }
    };

    fetchMatches();
    return () => {
      active = false;
    };
  }, [team, teamSlug]);

  // Fetch standings when team data is available
  useEffect(() => {
    let active = true;
    setStandings([]);
    setIsModalOpen(false);
    if (!team?.id) {
      setLoadingStandings(false);
      return;
    }


    const fetchStandings = async () => {
      setLoadingStandings(true);
      try {
        const response = await getTeamStandings(team.id);
        // The API resolves each competition's configured current season.
        if (active) setStandings(response?.data || []);
      } catch (err) {
        console.warn("Failed to fetch standings:", err);
        if (active) setStandings([]);
      } finally {
        if (active) setLoadingStandings(false);
      }
    };

    fetchStandings();
    return () => {
      active = false;
    };
  }, [team?.id]);

  // Fetch competitions when team slug is available
  useEffect(() => {
    if (!teamSlug) {
      return;
    }

    const fetchCompetitions = async () => {
      setLoadingCompetitions(true);
      try {
        const response = await getTeamCompetitions(teamSlug);
        // Backend returns { ok: true, competitions: [...] }
        setCompetitions(response?.competitions || []);
      } catch (err) {
        console.warn("Failed to fetch competitions:", err);
        setCompetitions([]);
      } finally {
        setLoadingCompetitions(false);
      }
    };

    fetchCompetitions();
  }, [teamSlug]);

  useEffect(() => {
    if (!teamSlug) return;

    const fetchSeasonStatistics = async () => {
      setLoadingSeasonStatistics(true);
      setSeasonStatisticsError(false);
      try {
        const response = await getTeamSeasonStatistics(teamSlug);
        setSeasonStatistics(response?.statistics || []);
      } catch (err) {
        console.warn("Failed to fetch team season statistics:", err);
        setSeasonStatistics([]);
        setSeasonStatisticsError(true);
      } finally {
        setLoadingSeasonStatistics(false);
      }
    };

    fetchSeasonStatistics();
  }, [teamSlug]);

  // Check if tweets are available
  useEffect(() => {
    if (!teamSlug) return;

    const checkTweets = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/tweets/team/${encodeURIComponent(teamSlug)}?feedType=team_feed&limit=1`);

        if (!response.ok) {
          setHasTweets(false);
          return;
        }

        const data = await response.json();
        setHasTweets(data.tweets && data.tweets.length > 0);
      } catch (err) {
        console.warn("Failed to check tweets:", err);
        setHasTweets(false);
      }
    };

    checkTweets();
  }, [teamSlug]);

  useEffect(() => {
    if (!teamSlug) return;

    getTeamFixtures(teamSlug)
      .then((data) => {
        setRecentMatches((data?.recent || []).map((fixture) => transformMatchToMatchInfo(fixture, teamSlug)));
        setUpcomingMatches((data?.upcoming || []).map((fixture) => transformMatchToMatchInfo(fixture, teamSlug)));
      })
      .catch((err) => {
        console.warn("Failed to fetch team fixtures:", err);
        setRecentMatches([]);
        setUpcomingMatches([]);
      });
  }, [teamSlug]);

  if (!teamSlug) return <div>No team slug in URL</div>;
  if (error) return <div>Error: {String(error)}</div>;


  const primaryStanding =
    standings.find((standing) => !standing.is_cup) || standings[0];

  const teamStanding = primaryStanding?.table?.find(
    (entry) => Number(entry.participant_id) === Number(team?.id)
  );

  const leagueName = primaryStanding?.league_name;
  const position = teamStanding?.position;

  const getOrdinalPosition = (position) => {
    const number = Number(position);

    if (!Number.isFinite(number)) return null;

    const lastTwoDigits = number % 100;

    if (lastTwoDigits >= 11 && lastTwoDigits <= 13) {
      return `${number}th`;
    }

    switch (number % 10) {
      case 1:
        return `${number}st`;
      case 2:
        return `${number}nd`;
      case 3:
        return `${number}rd`;
      default:
        return `${number}th`;
    }
  };

  const nextMatchIsLive =
    nextMatch?.is_live ||
    ["live", "1H", "2H", "HT"].includes(nextMatch?.status) ||
    ["live", "1H", "2H", "HT"].includes(nextMatch?._fullMatch?.match_status?.state);

  const nextMatchIsFT =
    ["ft", "finished", "ended", "full-time", "full time"].includes(
      String(nextMatch?.status || "").toLowerCase()
    ) ||
    ["ft", "finished", "ended", "full-time", "full time"].includes(
      String(nextMatch?._fullMatch?.match_status?.state || "").toLowerCase()
    );

  const fanReactionsUrl = buildFanReactionsUrl(team?.twitter);

  return (
    <div className="team-overview">
      {!loadingTeam && team?.slug === teamSlug.toLowerCase() && (
        <>
          <PageMetadata key={`metadata:${teamSlug}`} metadata={teamMetadata(team?.name, 'hub', metadataLeague?.slug === teamSlug ? metadataLeague.name : null)} />
          <SportsTeamStructuredData team={team} nextMatch={nextMatch} />
        </>
      )}
      {/* Header Ad */}
      <AdSenseAd
        slot="5183171853"
        format="auto"
        className="adsense-header adsense-banner"
      />
      <PremiumBanner />

      <Breadcrumbs />

      {loadingTeam ? (
        <p>Loading team...</p>
      ) : (
        <div className="team-overview-header">
          <div className="team-overview-header-left">
            <div className="team-badge-box">
              {team?.image_path && (
                <img src={team.image_path} alt={`${team.name} badge`} />
              )}
            </div>
            <div className="team-overview-header-title">
              <h1>{team?.name || teamSlug}</h1>
              <div>
                <ul>
                  <li>{leagueName}</li>
                  <li>·</li>
                  <li>{team?.venue?.name || (typeof team?.venue === "string" ? team.venue : null) || "N/A"}</li>
                  <li>·</li>
                  <li className="league-position">{getOrdinalPosition(position) || "N/A"}</li>
                </ul>
              </div>
            </div>
          </div>



          <div className="team-overview-header-right">
            <TeamPreferenceButtons team={team} />
          </div>
        </div>
      )}
      {team?.venue_error && <p role="status">{team.venue_error}</p>}

      <div className="team-overview-tabs">
        <ul>
          <li><Link to="/followed-fixtures">My Matches</Link></li>
          <li><Link to="/fixtures">Fixtures</Link></li>
          <li><Link to={`/${encodeURIComponent(teamSlug)}/news`}>News</Link></li>
          <li><Link to={`/${teamSlug}/community`}>Community</Link></li>
          {/* <li><Link to="/team-matches">Matches</Link></li>
          <li><Link to="/team-standings">Standings</Link></li>
          <li><Link to="/team-players">Players</Link></li> */}
        </ul>
      </div>


      <section className="team-overview-body">
        <div className="team-overview-grid">
          <div className="team-overview-body-left">
            <div className="card next-match">
              <div className="next-match-header">
                <div>
                  <h6 className="accent-heading">Next Match</h6>
                </div>
                <div>
                  <div className="accent-heading next-match-countdown">
                    {nextMatchIsLive
                      ? "• LIVE"
                      : nextMatchIsFT
                        ? "• FT"
                        : `• Kicks Off in ${formatMatchCountdown(nextMatch?.date, currentTime) || "TBD"}`}
                  </div>
                </div>
              </div>

              {loadingTeam ? (
                <div className="match-info-card empty">
                  <p>Loading team data...</p>
                </div>
              ) : (
                <MatchInfoCard
                  matchInfo={nextMatch}
                  teamName={team?.name}
                  teamSlug={teamSlug}
                  type="next"
                  showLinks={true}
                />
              )}
            </div>
            <div className="dashboard-grid">
              <div className="card dashboard-card">
                <div className="dashboard-card-header">
                  <h6 className="accent-heading">Recent Matches</h6>
                  <Link to="/fixtures" className="card-link">See All →</Link>
                </div>

                {loadingTeam ? (
                  <div className="match-info-card empty">
                    <p>Loading team data...</p>
                  </div>
                ) : (
                  recentMatches.length > 0 ? (
                    recentMatches.map((matchInfo) => (
                      <FixturesCard
                        key={matchInfo.match_id}
                        matchInfo={matchInfo}
                        teamName={team?.name}
                        teamSlug={teamSlug}
                        type="last"
                        showLinks={true}

                      />
                    ))
                  ) : (
                    <div className="match-info-card empty">
                      <p>No recent matches</p>
                    </div>
                  )
                )}
              </div>
              <div className="card dashboard-card">

                <div className="dashboard-card-header">
                  <h6 className="accent-heading">Upcoming Matches</h6>
                  <Link to="/fixtures" className="card-link">See All →</Link>
                </div>
                {loadingTeam ? (
                  <div className="match-info-card empty">
                    <p>Loading team data...</p>
                  </div>
                ) : upcomingMatches.slice(1, 4).length > 0 ? (
                  upcomingMatches.slice(1, 4).map((matchInfo) => (
                    <FixturesCard
                      key={matchInfo.match_id}
                      matchInfo={matchInfo}
                      teamName={team?.name}
                      teamSlug={teamSlug}
                      type="next"
                      showLinks={true}
                    />
                  ))
                ) : (
                  <div className="match-info-card empty">
                    <p>No upcoming matches</p>
                  </div>
                )}
              </div>
              {/* Team Tweets Section - tall scrollable card - only show if tweets available */}
              {hasTweets && (
                <div className="card dashboard-card dashboard-card-tall">
                  <div className="team-tweets-header">
                    <div>
                      <h6 className="accent-heading">
                        <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: '18px', height: '18px', display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }}>
                          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path>
                        </svg>
                        Fan Reactions
                      </h6>
                    </div>
                    <div>
                      <a
                        className="card-link"
                        href={fanReactionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        See All →
                      </a>
                    </div>
                  </div>

                  <div className="tweets-scroll-container">
                    <TeamTweetsCard teamSlug={teamSlug} maxTweets={20} initialTweets={initialHub?.tweets} />
                  </div>
                </div>
              )}
            </div>
            <div className="card news-card-section">
              <div className="news-section-header">
                <img className='news-icon' src={news} alt="News Icon" />
                <h6 className="accent-heading">Latest News</h6>
                <div>
                  <Link className="card-link" to={`/${encodeURIComponent(teamSlug)}/news`}>View all →</Link>
                  
                </div>
              </div>
              <NewsCard teamSlug={teamSlug} initialArticles={initialHub?.articles} />
            </div>
          </div>
          <div className="team-overview-body-right">
            <TeamSeasonStatistics
              key={teamSlug}
              seasonStatistics={seasonStatistics}
              loading={loadingSeasonStatistics}
              error={seasonStatisticsError}
              teamStanding={teamStanding}
            />
            {!loadingStandings && standings && standings.length > 0 && (
              <div className="card dashboard-card">
                <div className="standings-card-header">
                  <div>
                    <h6 className="accent-heading">{primaryStanding.league_name}</h6>
                  </div>
                  <div className="card-link link" onClick={() => setIsModalOpen(true)}>
                    Full Table →
                  </div>
                </div>


                <StandingsPositionCard
                  standings={standings}
                  teamId={team?.id}
                  teamName={team?.name}
                  teamImage={team?.image_path}
                  onViewTable={() => setIsModalOpen(true)}
                />
              </div>
            )}

            {!loadingCompetitions && competitions && competitions.filter(c => c.is_still_participating).length > 0 && (
              <div className="card dashboard-card">
                <h2>Other Competitions</h2>
                <CompetitionsCard
                  competitions={competitions}
                  teamName={team?.name}
                />
              </div>
            )}
            <TeamHubCommunitySection teamSlug={teamSlug} initialDiscussions={initialHub?.discussions} />
          </div>

          {/* Sidebar Ad */}
          <AdSenseAd
            slot="3276027966"
            format="rectangle"
            className="adsense-sidebar adsense-medium-rectangle"
          />

          {team?.story?.content && (
            <section className="team-story-section">
              {team.story.content.split(/\n\s*\n/).map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </section>
          )}


        </div>
        {/* Dashboard Grid */}













        {/* Inline Ad after matches */}
        <AdSenseAd
          slot="8038180302"
          format="auto"
          className="adsense-inline adsense-leaderboard"
        />



        {/* Legacy match data section - keep for comparison during testing */}
        {/* {process.env.NODE_ENV === "development" && (
          <details style={{ marginTop: "30px", opacity: 0.6 }}>
            <summary style={{ cursor: "pointer", fontWeight: "bold" }}>
              🔧 Debug: Legacy Match Data
            </summary>
            <div
              style={{
                marginTop: "10px",
                padding: "10px",
                background: "#f8f9fa",
                borderRadius: "4px",
              }}
            >
              {loadingMatch && <p>Loading legacy match...</p>}
              {!loadingMatch && !match && (
                <p>No legacy match data available.</p>
              )}
              {match && (
                <div>
                  <p>
                    <strong>Legacy API result:</strong>
                    <br />
                    {new Date(match.date).toLocaleString()} — {match.home_team}{" "}
                    {match.score?.home ?? "-"} : {match.score?.away ?? "-"}{" "}
                    {match.away_team}
                  </p>
                </div>
              )}
            </div>
          </details>
        )} */}
        {/* <div>
          <div className="live-score-card-container">
            <div className="live-score-card">
              <div className="live-score-card-header">
                {match ? (
                  <StatusBadge status={match.match_status || match.status} />
                ) : null}
                <p>
                  {team?.last_match_info
                    ? team.last_match_info.home_game
                      ? team.name
                      : team.last_match_info.opponent_name
                    : "-"}
                  {" vs "}
                  {team?.last_match_info
                    ? team.last_match_info.home_game
                      ? team.last_match_info.opponent_name
                      : team.name
                    : "-"}


                </p>
              </div>

              
            </div>
          </div>
        </div> */}


      </section>

      {/* Standings Modal */}
      <StandingsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        standings={standings}
        currentTeamId={team?.id}
      />
    </div>
  );
};

export default TeamOverview;
