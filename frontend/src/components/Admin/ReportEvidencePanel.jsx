import React, { useState } from 'react';
import * as adminApi from '../../api/adminApi';

const STATUS_LABEL = { interpreted: 'Interpreted', supplied_only: 'Raw only' };

function Flag({ on, yes = 'Yes', no = 'No' }) {
  return <span className={`evidence-flag ${on ? 'on' : 'off'}`}>{on ? yes : no}</span>;
}

function Tokens({ rows }) {
  return rows.map((row, index) => (
    <div key={index} className="evidence-row">
      {row.kind} · {row.model} · in {row.input_tokens ?? '?'} / out {row.output_tokens ?? '?'}
      {row.cache_read_tokens ? ` / cached ${row.cache_read_tokens}` : ''}
      {row.duration_ms != null ? ` · ${(row.duration_ms / 1000).toFixed(1)}s` : ''}
    </div>
  ));
}

export default function ReportEvidencePanel({ matchId, teamSlug }) {
  const [evidence, setEvidence] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || evidence) return;
    setLoading(true);
    setError('');
    try {
      const result = await adminApi.getStagingEvidence(matchId, teamSlug);
      setEvidence(result.evidence);
    } catch (e) {
      setEvidence(null);
      setError(e.body?.detail || e.message || 'Failed to load evidence');
    } finally {
      setLoading(false);
    }
  }

  const creator = evidence?.creator;
  const data = evidence?.match_data;
  return (
    <section className="evidence-panel">
      <button type="button" className="evidence-toggle" onClick={toggle}>
        {open ? 'Hide' : 'Show'} evidence used
      </button>
      {open && loading && <p>Loading evidence…</p>}
      {open && error && <p className="report-testing-error">{error}</p>}
      {open && evidence && (
        <div className="evidence-body">
          <p className="evidence-note">
            Shows what was supplied and what the interpreter selected. It cannot show which supplied items the writer chose to use.
          </p>

          <h4>Creator comments ({creator.supplied})</h4>
          <p>
            {creator.interpreted} interpreted into observations · {creator.supplied_only} passed to the writer as raw comments only.
            {creator.quote_used ? ` Quote used: ${creator.quote_used}` : ' No direct quote used.'}
          </p>
          <ul className="evidence-list">
            {creator.items.map(item => (
              <li key={item.id} className={`evidence-item ${item.status}`}>
                <strong>{STATUS_LABEL[item.status]}</strong> · {item.author}: {item.text}
                {item.observations.map((observation, index) => (
                  <div key={index} className="evidence-observation">→ {observation}</div>
                ))}
              </li>
            ))}
          </ul>

          <h4>Match data passed to the writer</h4>
          <p>
            Goals {data.events_passed_to_writer.goals} · substitutions {data.events_passed_to_writer.substitutions} ·
            yellow cards {data.events_passed_to_writer.yellow_cards} · dismissals {data.events_passed_to_writer.dismissals} ·
            provider commentary lines {data.provider_comments_passed_to_writer} · pressure observations {data.pressure_observations_passed} ·
            market context <Flag on={data.market_passed} />
          </p>

          <h5>Statistics</h5>
          <ul className="evidence-list">
            {data.statistics.map((stat, index) => (
              <li key={index} className="evidence-item">
                <Flag on={stat.passed_to_writer} yes="Passed" no="Left out" /> {stat.name}: {stat.value}
              </li>
            ))}
          </ul>

          <h5>Story angles</h5>
          <ul className="evidence-list">
            {data.story_opportunities.map((story, index) => (
              <li key={index} className="evidence-item">
                <Flag on={story.passed_to_writer} yes="Passed" no="Left out" /> ({story.strength}) {story.opportunity}
              </li>
            ))}
          </ul>

          <h5>Claims the writer was told not to make</h5>
          <ul className="evidence-list">
            {data.withheld_claims.map((claim, index) => <li key={index} className="evidence-item">{claim}</li>)}
          </ul>

          <h4>Context</h4>
          <p>
            Historical facts {evidence.context.historical.facts} · league context <Flag on={evidence.context.league.available} yes="Available" no="Unavailable" />
            · xG: {evidence.context.statistical.xg_status || 'n/a'}
          </p>

          <h4>Run</h4>
          <p>Interpreter {evidence.models.interpretation} · Writer {evidence.models.writer} · prompts {evidence.prompt_versions.interpretation} / {evidence.prompt_versions.writer}</p>
          <Tokens rows={evidence.usage.interpretation} />
          <Tokens rows={evidence.usage.writer} />
          {evidence.validation_warnings.length > 0 && (
            <ul className="evidence-list">
              {evidence.validation_warnings.map((warning, index) => <li key={index} className="evidence-item">{warning}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
