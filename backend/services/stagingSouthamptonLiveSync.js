const mongoose = require('mongoose');
const { MongoClient, ObjectId } = require('mongodb');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const TEAM_ID = 65;
const FIELDS = [
  'match_id', 'date', 'match_info', 'teams', 'home_team', 'away_team',
  'home_team_id', 'away_team_id', 'home_team_slug', 'away_team_slug',
  'score', 'match_status', 'minute', 'added_time', 'events', 'comments',
  'periods', 'detailed_periods', 'lineups', 'lineup', 'player_ratings',
  'statistics', 'pressure', 'pressure_summary', 'ball_coordinates', 'trends',
  'odds', 'coaches'
];
let sourceClient;

function assertStaging(env, target) {
  const railway = String(env.RAILWAY_ENVIRONMENT_NAME || '').trim();
  const node = String(env.NODE_ENV || '').trim();
  if (!(railway ? /^stag(e|ing)$/i.test(railway) : /^stag(e|ing)$/i.test(node))) {
    throw new Error('Southampton live sync is restricted to staging');
  }
  if (!target || target.databaseName !== 'fulltime-staging') {
    throw new Error('Southampton live sync requires the fulltime-staging destination database');
  }
}

async function syncMatches(source, target, now = new Date()) {
  if (source.databaseName !== 'fulltime' || target.databaseName !== 'fulltime-staging') {
    throw new Error('Southampton live sync requires fulltime source and fulltime-staging destination');
  }
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid live sync time');
  const ids = [TEAM_ID, String(TEAM_ID)];
  const matches = await source.collection('matches').find({
    'match_info.starting_at': { $gte: new Date(now.getTime() - 6 * 60 * 60 * 1000), $lte: new Date(now.getTime() + 60 * 60 * 1000) },
    $or: ['teams.home.team_id', 'teams.away.team_id', 'home_team_id', 'away_team_id']
      .map(field => ({ [field]: { $in: ids } }))
  }).limit(9).toArray();
  if (matches.length > 8) throw new Error('Unexpected number of Southampton fixtures in live sync window');
  const destination = target.collection('matches');
  for (const match of matches) {
    if (!Number.isSafeInteger(match.match_id) || match.match_id <= 0) throw new Error('Invalid Southampton match ID');
    const existing = await destination.find({ match_id: match.match_id }).limit(2).toArray();
    if (existing.length > 1) throw new Error(`Duplicate staging match ${match.match_id}`);
    const sourceTeamIds = [];
    for (const side of ['home', 'away']) {
      const sourceId = Number(match.teams?.[side]?.team_id ?? match[`${side}_team_id`]);
      const targetId = Number(existing[0]?.teams?.[side]?.team_id ?? existing[0]?.[`${side}_team_id`]);
      if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || (existing[0] && sourceId !== targetId)) {
        throw new Error(`Team mismatch in staging match ${match.match_id}`);
      }
      sourceTeamIds.push(sourceId);
    }
    if (!sourceTeamIds.includes(TEAM_ID)) throw new Error(`Team mismatch in staging match ${match.match_id}`);
    const fields = Object.fromEntries(FIELDS.filter(field => Object.hasOwn(match, field)).map(field => [field, match[field]]));
    if (existing[0]) {
      const missing = FIELDS.filter(field => field !== 'match_id' && !Object.hasOwn(match, field) && Object.hasOwn(existing[0], field));
      if (missing.length || Object.entries(fields).some(([field, value]) => !isDeepStrictEqual(existing[0][field], value))) {
        const update = { $set: { ...fields, updatedAt: new Date() } };
        if (missing.length) update.$unset = Object.fromEntries(missing.map(field => [field, '']));
        await destination.updateOne({ _id: existing[0]._id, match_id: match.match_id }, update);
      }
    } else {
      const timestamp = new Date();
      const id = createHash('sha256').update(`staging-southampton-match:${match.match_id}`).digest('hex').slice(0, 24);
      await destination.insertOne({ _id: new ObjectId(id), ...fields, createdAt: timestamp, updatedAt: timestamp });
    }
  }
  return { matches: matches.length };
}

async function runLiveSync() {
  const target = mongoose.connection.db;
  assertStaging(process.env, target);
  if (!process.env.STAGING_PRODUCTION_READ_URI) throw new Error('STAGING_PRODUCTION_READ_URI is required for Southampton live sync');
  if (!sourceClient) {
    const client = new MongoClient(process.env.STAGING_PRODUCTION_READ_URI, { serverSelectionTimeoutMS: 10000, socketTimeoutMS: 30000 });
    try {
      await client.connect();
      if (client.db().databaseName !== 'fulltime') throw new Error('Southampton live sync requires the fulltime source database');
      sourceClient = client;
    } catch (error) {
      await client.close();
      throw error;
    }
  }
  return syncMatches(sourceClient.db(), target);
}

async function closeLiveSync() {
  if (!sourceClient) return;
  const client = sourceClient;
  sourceClient = undefined;
  await client.close();
}

module.exports = { assertStaging, syncMatches, runLiveSync, closeLiveSync };
