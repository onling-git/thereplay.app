// components/Admin/ReportTesting.jsx
// Admin tool to load a match by ID and regenerate its report on demand,
// so report-generation changes can be tested locally without waiting for a real match.
// Supports a "staging" draft that can be regenerated freely without touching the
// live report a visitor would see, until it's explicitly promoted.
import React, { useState, useCallback, useEffect } from 'react';
import { Copy } from 'lucide-react';
import * as adminApi from '../../api/adminApi';
import ReportContent from '../ReportContent/ReportContent';
import ReportEvidencePanel from './ReportEvidencePanel';
import './ReportTesting.css';

const DEFAULT_MATCH_ID = '19729157';
const REPORT_VERSIONS = ['v4', 'v3', 'v2'];

function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export default function ReportTesting() {
  const [matchIdInput, setMatchIdInput] = useState(DEFAULT_MATCH_ID);
  const [match, setMatch] = useState(null);
  const [side, setSide] = useState('home'); // 'home' | 'away'
  const [reportVersion, setReportVersion] = useState(REPORT_VERSIONS[0]);
  const [writerProvider, setWriterProvider] = useState('claude');
  const [comparisonReport, setComparisonReport] = useState(null);
  const [viewMode, setViewMode] = useState('live'); // 'live' | 'staging'
  const [liveReport, setLiveReport] = useState(null);
  const [stagingReport, setStagingReport] = useState(null);
  const [loadingMatch, setLoadingMatch] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [error, setError] = useState('');
  const [lastGeneratedMs, setLastGeneratedMs] = useState(null);

  const homeSlug = match ? (match.home_team_slug || match.teams?.home?.team_slug || slugify(match.home_team || match.teams?.home?.team_name)) : null;
  const awaySlug = match ? (match.away_team_slug || match.teams?.away?.team_slug || slugify(match.away_team || match.teams?.away?.team_name)) : null;
  const teamSlug = side === 'home' ? homeSlug : awaySlug;
  const homeName = match?.home_team || match?.teams?.home?.team_name || 'Home';
  const awayName = match?.away_team || match?.teams?.away?.team_name || 'Away';

  const loadReportsForSide = useCallback(async (slug, matchId) => {
    if (!slug) return;
    setLoadingReport(true);
    setError('');
    try {
      const [liveResult, stagingResult] = await Promise.allSettled([
        adminApi.getTeamMatchReport(slug, matchId),
        adminApi.getStagingReport(matchId, slug, { version: reportVersion })
      ]);
      setLiveReport(liveResult.status === 'fulfilled' ? (liveResult.value?.report || null) : null);
      setStagingReport(stagingResult.status === 'fulfilled' ? (stagingResult.value?.report || null) : null);
      setViewMode('live');
    } finally {
      setLoadingReport(false);
    }
  }, [reportVersion]);

  const handleLoadMatch = useCallback(async () => {
    const matchId = matchIdInput.trim();
    if (!matchId) return;
    setLoadingMatch(true);
    setError('');
    setMatch(null);
    setLiveReport(null);
    setStagingReport(null);
    setComparisonReport(null);
    try {
      const doc = await adminApi.getMatchById(matchId);
      setMatch(doc);
      setSide('home');
    } catch (e) {
      setError(e.message || 'Failed to load match');
    } finally {
      setLoadingMatch(false);
    }
  }, [matchIdInput]);

  const handleSideChange = useCallback(async (newSide) => {
    setComparisonReport(null);
    setSide(newSide);
    const slug = newSide === 'home' ? homeSlug : awaySlug;
    await loadReportsForSide(slug, matchIdInput.trim());
  }, [homeSlug, awaySlug, matchIdInput, loadReportsForSide]);

  const handleRegenerateLive = useCallback(async () => {
    if (!teamSlug || !match) return;
    setRegenerating(true);
    setError('');
    const started = Date.now();
    try {
      const result = await adminApi.regenerateMatchReport(match.match_id, teamSlug, {
        debug: true,
        version: reportVersion
      });
      setLiveReport(result.report);
      setViewMode('live');
      setLastGeneratedMs(Date.now() - started);
    } catch (e) {
      setError(e.message || 'Failed to regenerate report');
    } finally {
      setRegenerating(false);
    }
  }, [teamSlug, match, reportVersion]);

  const handleGenerateStaging = useCallback(async () => {
    if (!teamSlug || !match) return;
    setDrafting(true);
    setError('');
    const started = Date.now();
    try {
      const result = await adminApi.generateStagingReport(match.match_id, teamSlug, {
        debug: true,
        version: reportVersion,
        writerProvider
      });
      setStagingReport(result.report);
      setViewMode('staging');
      setLastGeneratedMs(Date.now() - started);
    } catch (e) {
      setError(e.body?.detail || e.message || 'Failed to generate staging draft');
    } finally {
      setDrafting(false);
    }
  }, [teamSlug, match, reportVersion, writerProvider]);

  const handlePromoteStaging = useCallback(async () => {
    if (!teamSlug || !match) return;
    setPromoting(true);
    setError('');
    try {
      const result = await adminApi.promoteStagingReport(match.match_id, teamSlug, { version: reportVersion });
      setLiveReport(result.report);
      setViewMode('live');
    } catch (e) {
      setError(e.message || 'Failed to promote staging draft');
    } finally {
      setPromoting(false);
    }
  }, [teamSlug, match, reportVersion]);

  const handleVersionChange = useCallback((version) => {
    setReportVersion(version);
    setStagingReport(null);
  }, []);

  useEffect(() => {
    if (teamSlug && match) {
      loadReportsForSide(teamSlug, match.match_id);
    }
  }, [reportVersion, teamSlug, match, loadReportsForSide]);

  const displayedReport = viewMode === 'comparison' ? comparisonReport : viewMode === 'staging' ? stagingReport : liveReport;
  const busy = loadingMatch || loadingReport || drafting || regenerating || promoting;

  return (
    <div className="report-testing">
      <div className="report-testing-section-header">
        <h2>Report Testing</h2>
      </div>
      <p className="report-testing-hint">
        Load any finished match by ID and generate a staging draft to test report-generation
        changes without affecting the live report visitors see. Generation uses paid AI APIs.
        Promote the draft only when you're happy to replace the visible report.
      </p>

      <div className="report-testing-controls">
        <label htmlFor="match-id-input">Match ID</label>
        <input
          id="match-id-input"
          type="text"
          value={matchIdInput}
          disabled={busy}
          onChange={(e) => setMatchIdInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleLoadMatch()}
          placeholder="e.g. 19729157"
        />
        <button onClick={handleLoadMatch} disabled={busy}>
          {loadingMatch ? 'Loading…' : 'Load Match'}
        </button>
      </div>

      {error && <p className="report-testing-error">{error}</p>}

      {match && (
        <>
          <div className="report-testing-match-summary">
            <div className="report-testing-match-title">
              {homeName} vs {awayName}
              {match.score && (match.score.home != null) && (
                <span> ({match.score.home}-{match.score.away})</span>
              )}
            </div>
            <div className="report-testing-match-meta">
              Match ID: {match.match_id} • Status: {match.match_status?.short_name || match.status || 'unknown'}
            </div>
          </div>

          <div className="report-testing-side-toggle">
            <button
              className={side === 'home' ? 'active' : ''}
              onClick={() => handleSideChange('home')}
              disabled={busy}
            >
              {homeName} report
            </button>
            <button
              className={side === 'away' ? 'active' : ''}
              onClick={() => handleSideChange('away')}
              disabled={busy}
            >
              {awayName} report
            </button>
          </div>

          <div className="report-testing-controls">
            <label htmlFor="report-version-select">Pipeline</label>
            <select
              id="report-version-select"
              value={reportVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              disabled={busy}
            >
              {REPORT_VERSIONS.map(version => (
                <option key={version} value={version}>{version.toUpperCase()}</option>
              ))}
            </select>
            <label htmlFor="report-writer-select">Draft writer</label>
            <select
              id="report-writer-select"
              value={writerProvider}
              onChange={(event) => setWriterProvider(event.target.value)}
              disabled={busy}
            >
              <option value="openai">OpenAI</option>
              <option value="claude">Claude (Anthropic)</option>
            </select>
          </div>

          <div className="report-testing-view-toggle">
            <button
              className={viewMode === 'live' ? 'active' : ''}
              onClick={() => setViewMode('live')}
            >
              Live report
            </button>
            <button
              className={viewMode === 'staging' ? 'active' : ''}
              onClick={() => setViewMode('staging')}
            >
              Staging draft{stagingReport ? '' : ' (none yet)'}
            </button>
            {comparisonReport && (
              <button
                className={viewMode === 'comparison' ? 'active' : ''}
                onClick={() => setViewMode('comparison')}
              >
                Comparison snapshot
              </button>
            )}
          </div>

          <div className="report-testing-actions">
            <button
              className="staging-button"
              onClick={handleGenerateStaging}
              disabled={busy || !teamSlug}
            >
              {drafting ? 'Generating draft…' : `Generate ${reportVersion.toUpperCase()} Staging Draft`}
            </button>
            <button
              className="promote-button"
              onClick={handlePromoteStaging}
              disabled={busy || !stagingReport || viewMode !== 'staging'}
              title={!stagingReport ? 'Generate a staging draft first' : 'Copy the selected pipeline staging draft into the live report'}
            >
              {promoting ? 'Promoting…' : 'Promote Draft to Live'}
            </button>
            <button
              className="regenerate-button"
              onClick={handleRegenerateLive}
              disabled={busy || !teamSlug}
              title={`Regenerates the live report directly with ${reportVersion.toUpperCase()} - skips the staging step`}
            >
              {regenerating ? 'Regenerating…' : 'Regenerate Live Report'}
            </button>
            <button
              className="promote-button report-testing-comparison-button"
              onClick={() => setComparisonReport(displayedReport)}
              disabled={busy || !displayedReport || viewMode === 'comparison'}
              title="Keep this report for comparison until you change match or team, or leave this page"
            >
              <Copy size={16} aria-hidden="true" />
              Keep for comparison
            </button>
            {teamSlug && <span className="report-testing-slug">team slug: {teamSlug}</span>}
            {lastGeneratedMs != null && (
              <span className="report-testing-timing">generated in {lastGeneratedMs}ms</span>
            )}
          </div>

          <div className="report-testing-preview">
            {loadingReport ? (
              <p>Loading report…</p>
            ) : displayedReport ? (
              <>
                {viewMode === 'staging' && <div className="report-testing-staging-badge">Staging draft - not visible to visitors</div>}
                {displayedReport.meta?.generated_by && (
                  <p className="report-testing-writer-meta">
                    Writer: {displayedReport.meta.writer_provider === 'claude' ? 'Claude' : 'OpenAI'} / {displayedReport.meta.generated_by}
                    {displayedReport.meta.pipeline_version && ` / V${displayedReport.meta.pipeline_version}`}
                  </p>
                )}
                <ReportContent report={displayedReport} />
                {viewMode === 'staging' && reportVersion === 'v4' && match && (
                  <ReportEvidencePanel
                    key={`${match.match_id}-${teamSlug}-${displayedReport.meta?.generation_id}`}
                    matchId={match.match_id}
                    teamSlug={teamSlug}
                  />
                )}
              </>
            ) : (
              <p className="report-testing-empty">
                {viewMode === 'staging'
                  ? 'No staging draft yet. Click "Generate Staging Draft" to create one.'
                  : 'No live report generated yet for this side.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
