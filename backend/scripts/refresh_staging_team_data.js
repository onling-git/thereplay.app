// On-demand production-to-staging refresh. Production is only ever read.
const { MongoClient, ObjectId } = require('mongodb');
const readline = require('node:readline/promises');

const TEAM_IDS = [65, 98];
const DOMESTIC_LEAGUES = [8, 9, 12, 14, 17];

function teamFilter(id) {
  const ids = [id, String(id)];
  return { $or: ['teams.home.team_id', 'teams.away.team_id', 'home_team_id', 'away_team_id']
    .map(field => ({ [field]: { $in: ids } })) };
}

function sideTeamId(match, side) {
  return Number(match.teams?.[side]?.team_id ?? match[`${side}_team_id`]);
}

async function buildPlan(source, target, now = new Date()) {
  if (source.databaseName !== 'fulltime' || target.databaseName !== 'fulltime-staging') {
    throw new Error('Refresh requires source database fulltime and target database fulltime-staging');
  }
  const sourceMatches = source.collection('matches');
  const targetMatches = target.collection('matches');
  const sourceReports = source.collection('reports');
  const targetReports = target.collection('reports');
  const matches = new Map();
  const seasons = [];
  for (const id of TEAM_IDS) {
    if (!await target.collection('teams').findOne({ id })) {
      throw new Error(`Staging is missing team ${id}; initialize its team catalogue first`);
    }
    const latest = await sourceMatches.find({
      ...teamFilter(id), 'match_info.starting_at': { $lte: now },
      'match_info.league.id': { $in: DOMESTIC_LEAGUES },
      'match_info.season.name': { $type: 'string', $ne: '' }
    }).sort({ 'match_info.starting_at': -1 }).limit(1).toArray();
    const season = latest[0]?.match_info?.season?.name;
    if (!season) throw new Error(`Could not determine the latest domestic season for team ${id}`);
    seasons.push({ teamId: id, season });
    const fixtures = await sourceMatches.find({ ...teamFilter(id), 'match_info.season.name': season }).toArray();
    for (const fixture of fixtures) {
      if (!Number.isSafeInteger(fixture.match_id) || fixture.match_id <= 0) {
        throw new Error(`Invalid production match ID for team ${id}`);
      }
      const previous = matches.get(fixture.match_id);
      if (previous && String(previous._id) !== String(fixture._id)) {
        throw new Error(`Duplicate production match ${fixture.match_id}`);
      }
      matches.set(fixture.match_id, fixture);
    }
  }

  const plan = [];
  for (const match of matches.values()) {
    const stagedMatches = await targetMatches.find({ match_id: match.match_id }).limit(2).toArray();
    if (stagedMatches.length > 1) throw new Error(`Duplicate staging match ${match.match_id}`);
    const staged = stagedMatches[0] || null;
    for (const side of ['home', 'away']) {
      if (staged && sideTeamId(staged, side) !== sideTeamId(match, side)) {
        throw new Error(`Staging ${side} team differs from production for match ${match.match_id}`);
      }
    }
    const reports = [];
    for (const side of ['home', 'away']) {
      const teamId = sideTeamId(match, side);
      const reportId = match.reports?.[side];
      if (!TEAM_IDS.includes(teamId) || !reportId) continue;
      const report = await sourceReports.findOne({ _id: reportId, match_id: match.match_id, team_id: teamId });
      if (!report) throw new Error(`Production report link is invalid for match ${match.match_id}, team ${teamId}`);
      const existing = await targetReports.find({ match_id: match.match_id, team_id: teamId }).limit(2).toArray();
      if (existing.length > 1) throw new Error(`Duplicate staging reports for match ${match.match_id}, team ${teamId}`);
      const currentLink = staged?.reports?.[side];
      if (currentLink && (!existing[0] || String(currentLink) !== String(existing[0]._id))) {
        const linked = await targetReports.findOne({ _id: currentLink });
        if (linked) throw new Error(`Staging report link points to a different report for match ${match.match_id}, team ${teamId}`);
      }
      reports.push({ side, teamId, source: report, existing: existing[0] || null });
    }
    plan.push({ source: match, existing: staged, reports });
  }
  return { seasons, matches: plan };
}

async function applyPlan(target, plan, resolveConflict) {
  if (target.databaseName !== 'fulltime-staging') {
    throw new Error('Refresh may only write to fulltime-staging');
  }
  const decisions = new Map();
  for (const match of plan.matches) {
    for (const report of match.reports) {
      if (report.existing) {
        const choice = await resolveConflict({
          matchId: match.source.match_id, teamId: report.teamId,
          home: match.source.teams?.home?.team_name || 'Home',
          away: match.source.teams?.away?.team_name || 'Away',
          date: match.source.match_info?.starting_at,
          stagingHeadline: report.existing.headline || report.existing.generated?.headline || '(no headline)',
          productionHeadline: report.source.headline || report.source.generated?.headline || '(no headline)'
        });
        if (!['keep', 'replace'].includes(choice)) throw new Error('Refresh cancelled before any writes');
        decisions.set(report, choice);
      }
    }
  }
  const targetReports = target.collection('reports');
  const targetMatches = target.collection('matches');
  const counts = { matches: 0, reportsCopied: 0, reportsKept: 0 };
  for (const entry of plan.matches) {
    const links = { ...(entry.existing?.reports || {}) };
    for (const report of entry.reports) {
      if (decisions.get(report) === 'keep') {
        links[report.side] = report.existing._id;
        counts.reportsKept++;
        continue;
      }
      const { _id, x_publication, creator_comment_ids, ...copy } = report.source;
      const destinationId = report.existing?._id || new ObjectId();
      const stagedCopy = { ...copy, _id: destinationId };
      if (report.existing) {
        const filter = { _id: destinationId, updatedAt: report.existing.updatedAt, updated_at: report.existing.updated_at };
        const result = await targetReports.replaceOne(filter, stagedCopy);
        if (result.matchedCount !== 1) throw new Error(`Staging report changed during refresh for match ${entry.source.match_id}; rerun`);
      } else {
        await targetReports.insertOne(stagedCopy);
      }
      links[report.side] = destinationId;
      counts.reportsCopied++;
    }
    const { _id, reports, ...fields } = entry.source;
    await targetMatches.updateOne({ match_id: entry.source.match_id }, {
      $set: { ...fields, reports: links },
      $setOnInsert: { _id: new ObjectId() }
    }, { upsert: true });
    counts.matches++;
  }
  return counts;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('Only --apply is supported');
  const sourceUri = process.env.PRODUCTION_READ_URI;
  const targetUri = process.env.STAGING_WRITE_URI;
  if (!sourceUri || !targetUri) throw new Error('Set PRODUCTION_READ_URI and STAGING_WRITE_URI before running');
  const sourceClient = new MongoClient(sourceUri, { serverSelectionTimeoutMS: 10000 });
  const targetClient = new MongoClient(targetUri, { serverSelectionTimeoutMS: 10000 });
  try {
    await sourceClient.connect();
    await targetClient.connect();
    const source = sourceClient.db();
    const target = targetClient.db();
    const plan = await buildPlan(source, target);
    const reports = plan.matches.flatMap(match => match.reports);
    console.log(`Seasons: ${plan.seasons.map(item => `${item.teamId}: ${item.season}`).join(', ')}`);
    console.log(`Production matches: ${plan.matches.length}; linked team reports: ${reports.length}; staging report conflicts: ${reports.filter(r => r.existing).length}`);
    if (!apply) {
      console.log('Dry run only. Re-run with --apply to choose how to handle each existing staging report and copy data.');
      return;
    }
    if (reports.some(r => r.existing) && (!process.stdin.isTTY || !process.stdout.isTTY)) {
      throw new Error('An interactive terminal is required to resolve existing report conflicts');
    }
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const counts = await applyPlan(target, plan, async ({ matchId, teamId, home, away, date, stagingHeadline, productionHeadline }) => {
        console.log(`\n${home} v ${away} (${date ? new Date(date).toISOString().slice(0, 10) : 'date unknown'}; match ${matchId}, team ${teamId})`);
        console.log(`  Staging: ${stagingHeadline}\n  Production: ${productionHeadline}`);
        while (true) {
          const answer = (await prompt.question('[k]eep staging, [r]eplace with production, [q]uit: ')).trim().toLowerCase();
          if (answer === 'k') return 'keep';
          if (answer === 'r') return 'replace';
          if (answer === 'q') return 'quit';
        }
      });
      console.log(`Refresh complete: ${counts.matches} matches, ${counts.reportsCopied} copied reports, ${counts.reportsKept} kept reports.`);
    } finally {
      prompt.close();
    }
  } finally {
    await Promise.all([sourceClient.close(), targetClient.close()]);
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Staging refresh failed: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[database URI redacted]')}`);
    process.exitCode = 1;
  });
}

module.exports = { teamFilter, sideTeamId, buildPlan, applyPlan };
