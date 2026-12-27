const axios = require('axios');
const Report = require('../models/Report');
const Match = require('../models/Match');
const Team = require('../models/Team');
const TestPost = require('../models/XStagingTestPost');
const coverage = require('./coveragePolicy');
const oauth = require('./xOAuth');
const { composePost, allowedTeamIds } = require('./xReportPublisher');

function assertEnabled() {
  const env = process.env;
  if (env.NODE_ENV !== 'staging' ||
      (env.RAILWAY_ENVIRONMENT_NAME && !/^staging$/i.test(env.RAILWAY_ENVIRONMENT_NAME)) ||
      env.X_STAGING_TEST_POST_ENABLED !== 'true' ||
      !['off', 'dry-run'].includes(env.X_REPORT_PUBLISH_MODE || 'off')) {
    throw Object.assign(new Error('Staging test posting is not enabled'), { status: 404 });
  }
  const url = new URL(env.X_STAGING_TEST_SITE_URL);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.thereplay-app.pages.dev') ||
      url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid staging test site URL');
  }
  return url.origin;
}

async function preview(matchId) {
  const origin = assertEnabled();
  const id = Number(matchId);
  if (!Number.isSafeInteger(id) || id <= 0 || !allowedTeamIds().includes(65)) {
    throw Object.assign(new Error('Invalid staging test match'), { status: 400 });
  }
  const report = await Report.findOne({ match_id: id, team_id: 65, team_slug: 'southampton' }).lean();
  if (!report) throw Object.assign(new Error('Staging report not found'), { status: 404 });
  const match = await Match.findOne({ match_id: id, ...(await coverage.publicMatchFilter()) }).lean();
  if (![match?.reports?.home, match?.reports?.away].some(value => String(value) === String(report._id))) {
    throw new Error('Staging report is not linked to a publicly covered match');
  }
  const team = await Team.findOne({ id: 65 }).lean();
  const text = composePost({ ...report, headline: `TEST POST - ${report.headline || report.generated?.headline || ''}` }, team, origin);
  const prior = await TestPost.findById(`southampton:${id}`).lean();
  return { text, prior: prior ? { state: prior.state, post_id: prior.post_id || null } : null };
}

async function post(matchId, confirmation) {
  if (confirmation !== 'POST TEST') throw Object.assign(new Error('Explicit confirmation required'), { status: 400 });
  const { text, prior } = await preview(matchId);
  if (prior) throw Object.assign(new Error('Test already attempted; reconcile before another attempt'), { status: 409 });
  const key = `southampton:${Number(matchId)}`;
  try {
    await TestPost.create({ _id: key, state: 'sending', text });
  } catch (error) {
    if (error.code === 11000) throw Object.assign(new Error('Test already attempted'), { status: 409 });
    throw error;
  }
  let requestStarted = false;
  try {
    const token = await oauth.getAccessToken();
    requestStarted = true;
    const response = await axios.post('https://api.x.com/2/tweets', { text }, {
      headers: { Authorization: `Bearer ${token}` }, timeout: 10000
    });
    const postId = response.data?.data?.id;
    if (!/^\d+$/.test(String(postId || ''))) throw new Error('X returned no post ID');
    const updated = await TestPost.updateOne({ _id: key, state: 'sending' }, {
      $set: { state: 'published', post_id: String(postId) }
    });
    if (updated.matchedCount !== 1) throw new Error('Test post state changed during publication');
    return { state: 'published', post_id: String(postId), text };
  } catch (error) {
    const state = requestStarted ? 'uncertain' : 'failed';
    await TestPost.updateOne({ _id: key, state: 'sending' }, {
      $set: { state, error: requestStarted ? 'Check X before any retry' : 'Authorization failed before posting' }
    });
    console.error(`[x-staging-test] ${state}; ${requestStarted ? 'check X before retry' : 'authorization failed'}`);
    throw Object.assign(new Error(`Test post ${state}; check X and logs before retrying`), { status: 502 });
  }
}

module.exports = { preview, post };
