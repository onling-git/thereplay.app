const list = value => (Array.isArray(value) ? value : []);
const text = value => (value == null ? '' : String(value));

function usage(requests) {
  return list(requests).map(request => ({
    kind: request.kind,
    provider: request.provider,
    model: request.model,
    status: request.status,
    input_tokens: request.usage?.input_tokens ?? request.usage?.prompt_tokens ?? null,
    output_tokens: request.usage?.output_tokens ?? request.usage?.completion_tokens ?? null,
    cache_read_tokens: request.usage?.cache_read_input_tokens ?? request.usage?.prompt_tokens_details?.cached_tokens ?? null,
    duration_ms: request.started_at && request.completed_at ? new Date(request.completed_at) - new Date(request.started_at) : null
  }));
}

function creatorSection(dossier, report) {
  const comments = list(dossier.creator_comments);
  const observations = list(dossier.creator_observations);
  const quote = list(report.summary_paragraphs).find(paragraph => / said: “/.test(text(paragraph))) || null;
  const bySource = new Map();
  for (const observation of observations) {
    if (!bySource.has(observation.source_id)) bySource.set(observation.source_id, []);
    bySource.get(observation.source_id).push(observation);
  }
  const items = comments.map(comment => {
    const matched = bySource.get(comment.id) || [];
    return {
      id: comment.id,
      author: comment.author,
      minute: comment.minute ?? null,
      text: comment.text,
      status: matched.length ? 'interpreted' : 'supplied_only',
      observations: matched.map(observation => observation.observation)
    };
  });
  return {
    supplied: items.length,
    interpreted: items.filter(item => item.status === 'interpreted').length,
    supplied_only: items.filter(item => item.status === 'supplied_only').length,
    quote_used: quote,
    items
  };
}

function matchDataSection(dossier, interpretation) {
  const verified = dossier.verified_match_context || {};
  const nonScoring = verified.non_scoring_events || {};
  const supported = dossier.supported_observations || {};
  const selectedStats = new Set(list(supported.statistics).map(stat => text(stat.name)));
  const statistics = list(interpretation.statistical_evidence).map(stat => ({
    name: stat.name,
    value: stat.value,
    flagged_for_report: stat.use_in_report === true,
    passed_to_writer: selectedStats.has(text(stat.name)),
    explains: stat.what_it_explains
  }));
  const permitted = new Set(list(dossier.permitted_interpretations).map(item => text(item.opportunity)));
  const stories = list(interpretation.story_opportunities).map(story => ({
    opportunity: story.opportunity,
    strength: story.strength,
    flagged_for_report: story.use_in_report === true,
    passed_to_writer: permitted.has(text(story.opportunity)),
    risks: list(story.risks)
  }));
  return {
    events_passed_to_writer: {
      goals: list(dossier.authoritative_facts?.scoring_events).length,
      substitutions: list(nonScoring.substitutions).length,
      yellow_cards: list(nonScoring.yellow_cards).length,
      dismissals: list(nonScoring.dismissals).length
    },
    provider_comments_passed_to_writer: list(verified.comment_evidence).length,
    statistics,
    story_opportunities: stories,
    pressure_available: interpretation.pressure_evidence?.available === true,
    pressure_observations_passed: list(supported.pressure).length,
    market_passed: supported.market?.use_in_report === true,
    withheld_claims: list(dossier.prohibited_or_unsupported_claims),
    narrative_warnings: list(interpretation.narrative_warnings)
  };
}

function contextSection(dossier, report) {
  const facts = dossier.authoritative_facts || {};
  return {
    historical: { available: list(facts.historical_context?.facts).length > 0, facts: list(facts.historical_context?.facts).length },
    league: { available: facts.league_context?.available === true, reason: facts.league_context?.reason || null },
    statistical: { xg_status: facts.statistical_context?.xg_status || null },
    social_posts: report.meta?.social_evidence?.usable_tweets ?? 0
  };
}

function buildEvidenceAudit({ staged, trace }) {
  const report = staged.report || {};
  const dossier = staged.dossier || trace?.run2?.output?.dossier;
  const interpretation = staged.interpretation || trace?.run1?.output;
  if (!dossier || !interpretation) {
    const error = new Error('This draft has no saved evidence. Regenerate it with debug enabled.');
    error.status = 404;
    throw error;
  }
  return {
    generated_at: staged.generated_at,
    generation_id: report.meta?.generation_id || trace?.generation_id || null,
    models: { interpretation: trace?.run1?.requests?.[0]?.model || null, writer: report.meta?.generated_by || null },
    prompt_versions: { interpretation: report.meta?.run1_prompt_version || null, writer: report.meta?.writer_prompt_version || null },
    creator: creatorSection(dossier, report),
    match_data: matchDataSection(dossier, interpretation),
    context: contextSection(dossier, report),
    usage: { interpretation: usage(trace?.run1?.requests), writer: usage(trace?.run2?.requests) },
    validation_warnings: list(trace?.validation?.warnings)
  };
}

module.exports = { buildEvidenceAudit };
