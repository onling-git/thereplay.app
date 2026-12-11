const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const { protect, restrictTo } = require('../middleware/auth');
const coverage = require('../services/coveragePolicy');
const CreatorComment = require('../models/CreatorComment');
const Report = require('../models/Report');
const ReportStaging = require('../models/ReportStaging');
const { withReportGenerationLock } = require('../services/reportGenerationLock');

const router = express.Router();
const writeLimit = rateLimit({ windowMs: 60_000, max: 30, message: { error: 'Too many comments. Please try again shortly.' } });

function publicComment(comment) {
  return {
    id: String(comment._id), match_id: comment.match_id, team_id: comment.team_id,
    author_name: comment.author_name, text: comment.text, minute: comment.minute,
    extra_minute: comment.extra_minute, created_at: comment.createdAt
  };
}

function validMatchId(value) {
  return /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function enabled(req, res, next) {
  if (process.env.CREATOR_COMMENTARY_ENABLED !== 'true') {
    return res.status(404).json({ error: 'Creator commentary is not enabled' });
  }
  next();
}

function handleError(res, error) {
  console.error('[creator-commentary]', error.message);
  return res.status(error.status || 500).json({ error: error.status ? error.message : 'Creator commentary is temporarily unavailable' });
}

router.get('/matches/:matchId/comments', enabled, async (req, res) => {
  if (!validMatchId(req.params.matchId)) return res.status(400).json({ error: 'Invalid match ID' });
  try {
    await coverage.assertPublicMatch(req.params.matchId);
    const comments = await CreatorComment.find({ match_id: Number(req.params.matchId), status: 'published' })
      .sort({ createdAt: -1, _id: -1 }).lean();
    return res.json({ comments: comments.map(publicComment) });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/matches/:matchId/review', enabled, protect, restrictTo('super_admin'), async (req, res) => {
  if (!validMatchId(req.params.matchId)) return res.status(400).json({ error: 'Invalid match ID' });
  try {
    const matchId = Number(req.params.matchId);
    await coverage.assertPublicMatch(matchId);
    const hidden = await CreatorComment.find({ match_id: matchId, status: 'hidden' })
      .select('_id author_name hidden_at').lean();
    const ids = hidden.map(comment => String(comment._id));
    if (!ids.length) return res.json({ comments: [], reports: [], drafts: [] });
    const [reports, drafts] = await Promise.all([
      Report.find({ match_id: matchId, creator_comment_ids: { $in: ids } })
        .select('match_id team_slug headline creator_comment_ids').lean(),
      ReportStaging.find({ match_id: matchId, 'report.creator_comment_ids': { $in: ids } })
        .select('match_id team_slug report.headline report.creator_comment_ids').lean()
    ]);
    return res.json({
      comments: hidden.map(comment => ({ id: String(comment._id), author_name: comment.author_name, hidden_at: comment.hidden_at })),
      reports: reports.map(report => ({
        match_id: report.match_id, team_slug: report.team_slug, headline: report.headline,
        comment_ids: report.creator_comment_ids.filter(id => ids.includes(id))
      })),
      drafts: drafts.map(draft => ({
        match_id: draft.match_id, team_slug: draft.team_slug, headline: draft.report?.headline,
        comment_ids: (draft.report?.creator_comment_ids || []).filter(id => ids.includes(id))
      }))
    });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/matches/:matchId/editable-comments', enabled, protect, restrictTo('super_admin'), async (req, res) => {
  if (!validMatchId(req.params.matchId)) return res.status(400).json({ error: 'Invalid match ID' });
  try {
    const matchId = Number(req.params.matchId);
    const match = await coverage.assertPublicMatch(matchId);
    const [comments, reports, drafts] = await Promise.all([
      CreatorComment.find({ match_id: matchId, author_id: req.user._id, status: 'published' }).select('_id team_id').lean(),
      Report.find({ match_id: matchId }).select('team_id team_slug').lean(),
      ReportStaging.find({ match_id: matchId }).select('team_slug').lean()
    ]);
    const sides = [match.teams?.home, match.teams?.away].filter(Boolean);
    const editable = comments.filter(comment => {
      const side = sides.find(item => Number(item.team_id) === comment.team_id);
      if (!side?.team_slug) return false;
      const slug = side.team_slug.toLowerCase();
      return !reports.some(report => report.team_id === comment.team_id || report.team_slug === slug)
        && !drafts.some(draft => draft.team_slug === slug);
    });
    return res.json({ comment_ids: editable.map(comment => String(comment._id)) });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/matches/:matchId/comments', enabled, protect, restrictTo('super_admin'), writeLimit, async (req, res) => {
  if (!validMatchId(req.params.matchId)) return res.status(400).json({ error: 'Invalid match ID' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const teamSlug = typeof req.body?.team_slug === 'string' ? req.body.team_slug.trim().toLowerCase() : '';
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Comment must be between 1 and 2000 characters' });
  try {
    const match = await coverage.assertPublicMatch(req.params.matchId);
    const team = [match.teams?.home, match.teams?.away].find(side => side?.team_slug === teamSlug);
    if (!team || !Number.isSafeInteger(Number(team.team_id)) || Number(team.team_id) <= 0) {
      return res.status(400).json({ error: 'Select a team in this match' });
    }
    await coverage.assertPublicTeam(Number(team.team_id));
    const authorName = String(req.user.display_name || [req.user.first_name, req.user.surname].filter(Boolean).join(' ')).trim();
    if (!authorName) return res.status(400).json({ error: 'Set a display name before publishing' });
    const minute = match.match_status?.minute ?? match.minute ?? match.match_info?.minute;
    const extraMinute = match.match_status?.extra_minute ?? match.added_time;
    const comment = await CreatorComment.create({
      match_id: Number(req.params.matchId), team_id: Number(team.team_id),
      author_id: req.user._id, author_name: authorName, text,
      minute: Number.isFinite(Number(minute)) && minute != null ? Number(minute) : null,
      extra_minute: Number.isFinite(Number(extraMinute)) && extraMinute != null ? Number(extraMinute) : null
    });
    return res.status(201).json({ comment: publicComment(comment) });
  } catch (error) {
    return handleError(res, error);
  }
});

router.patch('/comments/:id/hide', enabled, protect, restrictTo('super_admin'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid comment ID' });
  try {
    const comment = await CreatorComment.findOneAndUpdate(
      { _id: req.params.id, status: 'published' },
      { $set: { status: 'hidden', hidden_at: new Date(), hidden_by: req.user._id } },
      { new: true }
    );
    if (!comment) return res.status(404).json({ error: 'Comment not found' });
    return res.json({ hidden: true });
  } catch (error) {
    return handleError(res, error);
  }
});

router.patch('/comments/:id', enabled, protect, restrictTo('super_admin'), writeLimit, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid comment ID' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const originalText = typeof req.body?.original_text === 'string' ? req.body.original_text : null;
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Comment must be between 1 and 2000 characters' });
  if (originalText === null) return res.status(400).json({ error: 'The original comment is required' });
  try {
    const comment = await CreatorComment.findOne({ _id: req.params.id, author_id: req.user._id, status: 'published' }).lean();
    if (!comment) return res.status(404).json({ error: 'Your published comment was not found' });
    const match = await coverage.assertPublicMatch(comment.match_id);
    const team = [match.teams?.home, match.teams?.away].find(side => Number(side?.team_id) === comment.team_id);
    if (!team?.team_slug) throw new Error('Comment team was not found in the match');
    await coverage.assertPublicTeam(comment.team_id);
    const slug = team.team_slug.toLowerCase();
    return await withReportGenerationLock(comment.match_id, slug, async assertOwnership => {
      const [report, draft] = await Promise.all([
        Report.exists({ match_id: comment.match_id, $or: [{ team_id: comment.team_id }, { team_slug: slug }] }),
        ReportStaging.exists({ match_id: comment.match_id, team_slug: slug })
      ]);
      if (report || draft) return res.status(409).json({ error: 'This team already has a report or draft, so commentary can no longer be edited.' });
      if (comment.text !== originalText) return res.status(409).json({ error: 'This comment has changed. Refresh it before editing again.' });
      if (comment.text === text) return res.json({ comment: publicComment(comment) });
      await assertOwnership();
      const updated = await CreatorComment.findOneAndUpdate(
        { _id: comment._id, author_id: req.user._id, status: 'published', text: originalText },
        { $set: { text }, $push: { edit_history: { text: originalText, edited_at: new Date(), edited_by: req.user._id } } },
        { new: true, runValidators: true }
      );
      if (!updated) return res.status(409).json({ error: 'This comment has changed or is no longer available. Refresh and try again.' });
      return res.json({ comment: publicComment(updated) });
    });
  } catch (error) {
    if (error.status === 409) return res.status(409).json({ error: 'A report is being generated for this team. Please try again after it finishes.' });
    return handleError(res, error);
  }
});

module.exports = router;
