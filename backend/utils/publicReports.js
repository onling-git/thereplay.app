async function publicReportStages(teamSlug) {
  const policy = require('../services/coveragePolicy');
  const coverage = await policy.getCoverage();
  return [
    { $match: {
      team_slug: { $in: coverage.teams.map(team => team.slug) },
      ...(teamSlug ? { $and: [{ team_slug: teamSlug }] } : {}),
      $or: [{ 'generated.headline': { $regex: '\\S' } }, { headline: { $regex: '\\S' } }]
    } },
    { $lookup: {
      from: 'matches', localField: 'match_id', foreignField: 'match_id', as: 'match'
    } },
    { $unwind: '$match' },
    { $match: await policy.publicMatchFilter('match.') },
    { $match: { 'match.match_info.league.id': { $in: coverage.reportCompetitionIds.flatMap(id => [id, String(id)]) } } },
    { $match: { $expr: { $or: [
      { $eq: ['$_id', '$match.reports.home'] },
      { $eq: ['$_id', '$match.reports.away'] }
    ] } } }
  ];
}

async function publicReportAvailability(matches) {
  if (!matches.length) return new Set();
  const Report = require('../models/Report');
  const reports = await Report.aggregate([
    { $match: { match_id: { $in: matches.map(match => match.match_id) } } },
    ...await publicReportStages(),
    { $project: { _id: 1, match_id: 1, team_slug: 1 } }
  ]);
  return new Set(reports.map(report => `${report.match_id}:${report.team_slug}:${report._id}`));
}

function hasPublicReport(available, match, side, slug) {
  const id = match.reports?.[side];
  return Boolean(id && slug && available.has(`${match.match_id}:${slug}:${id}`));
}

module.exports = { publicReportStages, publicReportAvailability, hasPublicReport };
