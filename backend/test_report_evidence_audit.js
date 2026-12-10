const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildEvidenceAudit } = require('./services/reportEvidenceAudit');

const staged = {
  generated_at: '2026-01-01T00:00:00Z',
  report: { meta: { generation_id: 'g1', generated_by: 'writer-model' }, summary_paragraphs: ['One.', 'Ann said: “Great.”', 'Last.'] },
  interpretation: {
    statistical_evidence: [
      { name: 'Shots', value: '5-3', use_in_report: true },
      { name: 'Saves', value: '2-1', use_in_report: false }
    ],
    story_opportunities: [{ opportunity: 'A', strength: 'high', use_in_report: true }, { opportunity: 'B', strength: 'low', use_in_report: false }],
    narrative_warnings: []
  },
  dossier: {
    creator_comments: [{ id: 'c1', author: 'Ann', text: 'x' }, { id: 'c2', author: 'Ann', text: 'y' }],
    creator_observations: [{ source_id: 'c1', observation: 'obs' }],
    supported_observations: { statistics: [{ name: 'Shots' }] },
    permitted_interpretations: [{ opportunity: 'A' }],
    prohibited_or_unsupported_claims: ['no xG'],
    authoritative_facts: { scoring_events: [{}, {}], league_context: { available: false } },
    verified_match_context: { non_scoring_events: { substitutions: [{}], yellow_cards: [], dismissals: [] }, comment_evidence: [] }
  }
};

test('separates interpreted creator comments from raw-only ones', () => {
  const audit = buildEvidenceAudit({ staged, trace: null });
  assert.equal(audit.creator.supplied, 2);
  assert.equal(audit.creator.interpreted, 1);
  assert.deepEqual(audit.creator.items.map(item => item.status), ['interpreted', 'supplied_only']);
  assert.equal(audit.creator.quote_used, 'Ann said: “Great.”');
});

test('marks statistics and story angles that were left out', () => {
  const { statistics, story_opportunities: stories, events_passed_to_writer: events } = buildEvidenceAudit({ staged, trace: null }).match_data;
  assert.deepEqual(statistics.map(stat => stat.passed_to_writer), [true, false]);
  assert.deepEqual(stories.map(story => story.passed_to_writer), [true, false]);
  assert.equal(events.goals, 2);
});

test('reports token usage from the trace and rejects drafts without saved evidence', () => {
  const trace = { run1: { requests: [{ kind: 'initial', model: 'm', usage: { prompt_tokens: 10, completion_tokens: 4 } }] }, run2: { requests: [] } };
  assert.equal(buildEvidenceAudit({ staged, trace }).usage.interpretation[0].input_tokens, 10);
  assert.throws(() => buildEvidenceAudit({ staged: { report: {} }, trace: null }), /no saved evidence/);
});
