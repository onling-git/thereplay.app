import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { API_BASE } from '../api/base';
import ReportContent from '../components/ReportContent';
import Breadcrumbs from '../components/Breadcrumbs/Breadcrumbs';
import MatchReportStructuredData from '../components/MatchReportStructuredData';
import MatchPageMetadata from '../components/MatchPageMetadata';
import PageMetadata from '../components/PageMetadata';
import { reportMetadata } from '../utils/pageMetadata.mjs';
import { getAbsoluteMatchUrl, getMatchUrl } from '../utils/matchUrl.mjs';
import { toPublicTeamSlug } from '../utils/teamSlug';
import './css/MatchReport.css';

async function fetchJSON(path) {
  const res = await fetch(`${API_BASE}${path}`);
  const text = await res.text(); // read raw first
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // not JSON (HTML error, etc.)
    const err = new Error(`Non-JSON response from ${path}: ${text.slice(0, 120)}…`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) {
    const err = new Error((json && (json.error || json.message)) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export default function MatchReport() {
  const { teamSlug, matchId } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadedRoute, setLoadedRoute] = useState(null);

  useEffect(() => {
    const canonical = document.querySelector('link[data-report-match-canonical]');
    const openGraph = document.querySelector('meta[data-report-match-og]');
    if (canonical && canonical.href !== getAbsoluteMatchUrl(matchId, teamSlug.toLowerCase(), 'report')) {
      canonical.remove();
      openGraph?.remove();
    }
    return () => {
      canonical?.remove();
      openGraph?.remove();
    };
  }, [teamSlug, matchId]);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      setErr('');
      setData(null);
      try {
        const doc = await fetchJSON(`/api/${encodeURIComponent(teamSlug)}/match/${encodeURIComponent(matchId)}/report`);
        if (!alive) return;
        setData(doc);
        setLoadedRoute({ teamSlug, matchId });
      } catch (e) {
        if (!alive) return;
        setErr(e.message || 'Failed to load report');
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    return () => { alive = false; };
  }, [teamSlug, matchId]);

  if (loading) return <p>Loading…</p>;

  if (err) {
    return (
      <div>
        <Breadcrumbs />
        <h1>Match Report</h1>
        <p>Report not available yet or failed to load.</p>
        <p style={{ color: '#a00' }}><small>{err}</small></p>
        <p>
          <Link to={getMatchUrl(matchId, teamSlug)}>Back to match</Link>{' • '}
          <Link to={`/${teamSlug}`}>Back to team overview</Link>
        </p>
      </div>
    );
  }


  // Extract match details from the API response
  const home = data?.home_team || 'Home';
  const away = data?.away_team || 'Away';
  const homeScore = data?.home_score ?? '';
  const awayScore = data?.away_score ?? '';
  const dateStr = data?.date
    ? new Date(data.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  // Format the score display
  const scoreDisplay = (homeScore !== '' && awayScore !== '')
    ? ` ${homeScore}:${awayScore}`
    : '';

  return (
    <div className="match-report-page">
      {loadedRoute?.teamSlug === teamSlug && loadedRoute?.matchId === matchId && (
        <>
          <PageMetadata key={`${teamSlug}:${matchId}`} metadata={reportMetadata(data)} />
          <MatchPageMetadata url={getAbsoluteMatchUrl(matchId, teamSlug.toLowerCase(), 'report')} />
          <MatchReportStructuredData data={data} teamSlug={teamSlug} matchId={matchId} />
        </>
      )}
      <Breadcrumbs />
      <div className="match-report-content">
        <div className="card match-report-card">
          <header className="match-report-header">
            <h6 className="accent-heading">{home} vs {away} Match Report</h6>
            <Link className="card-link" to={`/${teamSlug}`}>Back to team HUB →</Link>
          </header>
          <div className="match-report-scores">
            <div className="match-report-scores-left">
              <div className="team-badge-container-home">
                {data?.home_badge && <img src={data.home_badge} alt={`${home} badge`} />}
              </div>
              {data?.home_team_supported && data?.home_team_slug
                ? <Link className="match-report-team-name" to={`/${toPublicTeamSlug(data.home_team_slug, home)}`}>{home}</Link>
                : <span className="match-report-team-name">{home}</span>}
            </div>
            <div className="match-report-scores-center">
              <span className="match-report-score">{scoreDisplay}</span>
              <span className="match-report-date">
                {dateStr && <p>{dateStr}</p>}

              </span>

            </div>
            <div className="match-report-scores-right">
              <div className="team-badge-container-away">
                {data?.away_badge && <img src={data.away_badge} alt={`${away} badge`} />}
              </div>
              {data?.away_team_supported && data?.away_team_slug
                ? <Link className="match-report-team-name" to={`/${toPublicTeamSlug(data.away_team_slug, away)}`}>{away}</Link>
                : <span className="match-report-team-name">{away}</span>}
            </div>
          </div>
        </div>

        {/* <div className="match-details">
          <p>{home} vs {away} {scoreDisplay}</p>
          {dateStr && <p>{dateStr}</p>}
          {status && <p>Status: {status}</p>}
        </div> */}
        <ReportContent report={data?.report} />

        <nav className="report-navigation">
          <Link to={getMatchUrl(matchId, teamSlug)}>Back to match</Link>
          {' • '}
          <Link to={`/${teamSlug}`}>Back to team overview</Link>
        </nav>

      </div>


    </div>
  );
}
