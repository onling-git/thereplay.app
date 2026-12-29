const Report = require('../models/Report');
const Team = require('../models/Team');
const coverage = require('../utils/publicCoverage');
const { publicReportStages } = require('../utils/publicReports');
const { entriesFor } = require('../utils/sitemap');
const { isFinalMatch } = require('../utils/liveMatchSchema');

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const HOST = 'thereplay.app';
const KEY_LOCATION = `https://${HOST}/indexnow-key.txt`;
const KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

function queueEnabled(env = process.env) {
  return env.INDEXNOW_ENABLED === 'true'
    && env.RAILWAY_ENVIRONMENT_NAME === 'production' && env.NODE_ENV === 'production';
}

function enabled(env = process.env) {
  if (env.INDEXNOW_ENABLED !== 'true') return false;
  if (env.RAILWAY_ENVIRONMENT_NAME !== 'production' || env.NODE_ENV !== 'production') {
    throw new Error('IndexNow may only be enabled in the production Railway environment');
  }
  if (!KEY_PATTERN.test(env.INDEXNOW_KEY || '')) throw new Error('INDEXNOW_KEY must contain 8-128 letters, digits or hyphens');
  return true;
}

function pending() {
  return { state: 'pending', queued_at: new Date(), attempts: 0 };
}

async function submitReport(report, fetchFn = fetch) {
  const [publicReports, teams] = await Promise.all([
    Report.aggregate([{ $match: { _id: report._id } }, ...await publicReportStages()]),
    Team.find(await coverage.teamFilter(), { slug: 1, name: 1 }).lean(),
  ]);
  const entries = entriesFor('reports', { reports: publicReports, teams });
  if (entries.length !== 1) throw Object.assign(new Error('Report is not publicly available in the sitemap'), { permanent: true });
  if (!isFinalMatch(publicReports[0].match)) throw new Error('Report match is not finished');
  const response = await fetchFn(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key: process.env.INDEXNOW_KEY, keyLocation: KEY_LOCATION, urlList: [entries[0].loc] }),
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 200 && response.status !== 202) {
    throw Object.assign(new Error(`IndexNow returned HTTP ${response.status}`), {
      permanent: response.status >= 400 && response.status < 500 && response.status !== 429,
    });
  }
}

async function processPendingReports() {
  if (!enabled()) return;
  const now = new Date();
  await Report.updateMany({
    'indexnow.state': 'sending', 'indexnow.started_at': { $lte: new Date(now.getTime() - 2 * 60 * 1000) },
  }, { $set: { 'indexnow.state': 'pending', 'indexnow.retry_at': now } });
  const pendingReports = await Report.find({
    'indexnow.state': 'pending',
    'indexnow.queued_at': { $lte: new Date(now.getTime() - 30000) },
    $or: [{ 'indexnow.retry_at': { $exists: false } }, { 'indexnow.retry_at': { $lte: now } }],
  }).sort({ 'indexnow.queued_at': 1 }).limit(20).select('_id').lean();
  for (const candidate of pendingReports) {
    const started = new Date();
    const report = await Report.findOneAndUpdate(
      { _id: candidate._id, 'indexnow.state': 'pending' },
      { $set: { 'indexnow.state': 'sending', 'indexnow.started_at': started }, $inc: { 'indexnow.attempts': 1 } },
      { new: true }
    ).lean();
    if (!report) continue;
    const claim = { _id: report._id, 'indexnow.state': 'sending', 'indexnow.started_at': started };
    try {
      await submitReport(report);
      await Report.updateOne(claim, { $set: { 'indexnow.state': 'submitted', 'indexnow.completed_at': new Date() }, $unset: { 'indexnow.error': 1 } });
      console.log(`[indexnow] Submitted report ${report._id}`);
    } catch (error) {
      const attempts = report.indexnow?.attempts || 1;
      const failed = error.permanent || attempts >= 8;
      const update = {
        'indexnow.state': failed ? 'failed' : 'pending',
        'indexnow.error': error.message,
        ...(failed ? { 'indexnow.completed_at': new Date() } : {
          'indexnow.retry_at': new Date(Date.now() + Math.min(60, 2 ** attempts) * 60000),
        }),
      };
      await Report.updateOne(claim, { $set: update });
      console.error(`[indexnow] Report ${report._id} ${failed ? 'failed' : 'will retry'}:`, error.message);
    }
  }
}

module.exports = { enabled, queueEnabled, pending, submitReport, processPendingReports, KEY_PATTERN, KEY_LOCATION };
