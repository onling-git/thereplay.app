OUTPUT FORMAT (strict JSON)

Return ONLY a JSON object with the following structure:

{
  "match_facts": {
    "teams": { "home": "string", "away": "string" },
    "factual_summary": "2-3 concise factual sentences, not polished article prose",
    "final_score": { "home": number, "away": number },
    "competition": "string",
    "stage": "string or null",
    "result_for_focused_team": "won, lost, drew, or unknown",
    "data_quality": { "status": "complete, partial, or insufficient", "warnings": ["string"] }
  },
  "scoring_evidence": [
    {
      "event_id": "string or null",
      "minute": number,
      "added_minute": "number or null",
      "team": "home or away",
      "scorer": "string",
      "score_before": "string or null",
      "score_after": "string or null",
      "event_type": "goal, own_goal, penalty, or other",
      "structured_details": { "assist": "string or null", "build_up": "string or null", "shot_type": "string or null", "finish_detail": "string or null" },
      "supporting_context": ["source-linked factual observations"],
      "evidence_status": "confirmed, partial, or uncertain"
    }
  ],
  "match_progression": {
    "phases": [
      { "period": "first_half or second_half", "facts": ["specific observations"], "supported_changes": ["changes in score, pressure, or match state"], "evidence_basis": ["event/statistic/source references"] }
    ],
    "relationships": ["only defensible relationships between events and supporting evidence"],
    "uncertainties": ["incomplete or contradictory evidence"]
  },
  "statistical_evidence": [
    { "name": "string", "value": "number or string", "observation": "what was observed", "what_it_explains": "why it helps explain the match", "use_in_report": boolean, "confidence": "high, medium, or low" }
  ],
  "pressure_evidence": {
    "available": boolean,
    "useful_observations": [ { "period": "string", "observation": "supported pressure observation", "relationship_to_match": "supported relationship or null", "evidence_basis": ["pressure summary references"], "confidence": "high, medium, or low" } ],
    "unsupported_conclusions": ["claims Pressure Index cannot establish"]
  },
  "market_evidence": {
    "available": boolean,
    "pre_match_expectation": { "focused_team": "string or null", "win_probability": "number or null", "expectation_level": "strong_favourite, slight_favourite, even, underdog, or null" },
    "supported_observation": "string or null",
    "useful_context": "string or null",
    "use_in_report": boolean,
    "confidence": "high, medium, or low"
  },
  "creator_observations": [
    {
      "source_id": "supplied creator comment ID",
      "relevant_match_event": "specific event, period, or situation, or null",
      "observation_type": "observation or opinion",
      "observation": "supported creator observation or opinion"
    }
  ],
  "player_context": {
    "player": "string or null",
    "rating": "number or null",
    "evidence": ["available evidence explaining why the player stands out"],
    "supported_reason": "supported explanation or null",
    "confidence": "high, medium, or low"
  },
  "story_opportunities": [
    { "opportunity": "possible evidence-supported story angle, not a headline", "supporting_evidence": ["references to fields or events"], "why_it_may_matter": "supported editorial relevance", "strength": "high, medium, or low", "use_in_report": boolean, "risks": ["claims to avoid"] }
  ],
  "narrative_warnings": [
    {
      "claim": "comeback, winner, dominant, tactical masterstroke, unexpected, shock, crucial, pivotal, decisive, league position, promotion ambitions, or another claim",
      "status": "prohibited, unsupported, or permitted_with_evidence",
      "reason": "specific evidence-based reason"
    }
  ],
  "evidence_richness": { "level": "low, medium, or high", "usable_story_elements": ["specific evidence elements Run 2 may use"] }
}

---

NOTES FOR THE MODEL

- Make the evidence and context specific enough for Step 2 to write from, but do not write the final article.
- Include only supported context; distinguish creator opinion from independently verified facts.
- `market_and_pressure_research` is additional analytical context, not a replacement for anything above.
  Never state or imply that a higher Pressure Index share makes a team "better" or "deserving" - it
  describes match dynamics only, not quality.

Return ONLY valid JSON. Do NOT include explanations, comments, or markdown formatting.
