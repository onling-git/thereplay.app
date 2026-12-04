const crypto = require('crypto');
const ReportGenerationTrace = require('../models/ReportGenerationTrace');
const { interpretMatch } = require('./matchInterpretation');
const { buildEditorialDossierV4 } = require('./reportEvidenceDossierV4');
const { writeMatchReportV4 } = require('./matchReportWriterV4');
const { loadCreatorEvidence, applyCreatorQuote } = require('./creatorReportEvidence');
const { validateAuthoritativeMatchData, prepareMatchData, determinePOTM, enrichReport, saveInterpretation, persistTrace } = require('./reportPipeline');

async function generateReportPipelineV4({ matchId, teamSlug, options = {} }) {
  require('./reportGenerationPolicy').assertGenerationEnabled();
  const trace = new ReportGenerationTrace({
    generation_id: crypto.randomUUID(), match_id: Number(matchId), team_slug: String(teamSlug),
    started_at: new Date(), trigger: options.trigger || 'internal', forced: options.force === true
  });
  await persistTrace(trace);
  let activeRun;
  try {
    const { match, team, teamFocus, teamSide, tweets, competitionContext } = await prepareMatchData(matchId, teamSlug, {
      autoCollectTweets: options.autoCollectTweets !== false
    });
    const focusedTeamId = team?.id || match.teams?.[teamSide]?.team_id ||
      (teamSide === 'home' ? match.home_team_id : match.away_team_id);
    const creatorEvidence = await loadCreatorEvidence(matchId, focusedTeamId, trace.started_at);

    const run1Started = Date.now();
    if (options.assertOwnership) await options.assertOwnership();
    activeRun = trace.run1;
    const interpretation = await interpretMatch({ match, creatorComments: creatorEvidence, teamFocus, teamSide, isCup: competitionContext.is_cup, competitionName: competitionContext.name, competitionStage: competitionContext.stage, trace: trace.run1 });
    const run1Time = Date.now() - run1Started;
    activeRun = null;
    await persistTrace(trace);
    if (options.saveInterpretation) await saveInterpretation(matchId, teamSlug, interpretation);

    const authoritativeMatchFacts = validateAuthoritativeMatchData(match);
    trace.validation.warnings.push(...authoritativeMatchFacts.validation_warnings);
    const potm = determinePOTM(match, teamSide);
    const dossier = buildEditorialDossierV4({ interpretation, authoritativeMatchFacts, teamFocus, teamSide, competitionContext, potm, match });
    if (creatorEvidence.length) {
      dossier.creator_comments = creatorEvidence;
      dossier.creator_observations = interpretation.creator_observations || [];
    }
    const socialEvidence = {
      available_tweets: tweets.length,
      usable_tweets: dossier.supported_observations.reporter_facts.length,
      generated_without_usable_tweets: dossier.supported_observations.reporter_facts.length === 0
    };
    trace.social_evidence = socialEvidence;

    const run2Started = Date.now();
    if (options.assertOwnership) await options.assertOwnership();
    activeRun = trace.run2;
    const report = await writeMatchReportV4({ dossier, trace: trace.run2, writerProvider: options.writerProvider || 'claude' });
    try {
      applyCreatorQuote(report, creatorEvidence);
    } catch (error) {
      if (error.code !== 'INVALID_CREATOR_QUOTE') throw error;
      console.warn('[creator-report] Discarded invalid creator quotation:', error.message);
      trace.validation.warnings.push(`Creator quotation discarded: ${error.message}`);
    }
    // All supplied comments are retained as possible sources, even when no quote was selected.
    report.creator_comment_ids = creatorEvidence.map(comment => comment.id);
    activeRun = null;
    const run2Time = Date.now() - run2Started;
    const enrichedReport = enrichReport({ report, interpretation, match, team, teamFocus, tweets, competitionContext });
    socialEvidence.embedded_tweets = enrichedReport.embedded_tweets.length;
    trace.social_evidence = { ...socialEvidence };
    enrichedReport.meta = {
      ...enrichedReport.meta,
      pipeline: { version: '4.0', interpretation_time_ms: run1Time, editorial_writing_time_ms: run2Time, total_time_ms: run1Time + run2Time },
      generation_id: trace.generation_id,
      trace_id: trace._id,
      run1_prompt_version: trace.run1.prompt_version,
      run2_prompt_version: trace.run2.prompt_version,
      dossier_version: dossier.dossier_version,
      generation_trigger: trace.trigger,
      social_evidence: socialEvidence
    };
    trace.run2.output = { dossier, assembled_report: enrichedReport };
    trace.status = 'completed';
    trace.completed_at = new Date();
    await persistTrace(trace);

    return {
      report: enrichedReport,
      interpretation,
      dossier,
      metadata: { match_id: match.match_id, team_slug: teamSlug, team_name: teamFocus, competition: competitionContext.name, stage: competitionContext.stage, is_cup: competitionContext.is_cup, generation_id: trace.generation_id, trace_id: trace._id, pipeline_version: '4.0' }
    };
  } catch (error) {
    if (activeRun) activeRun.error = error.message;
    trace.status = 'failed';
    trace.error = error.message;
    trace.completed_at = new Date();
    await persistTrace(trace);
    throw error;
  }
}

module.exports = { generateReportPipelineV4 };
