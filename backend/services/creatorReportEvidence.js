const CreatorComment = require('../models/CreatorComment');

const MAX_COMMENTS = 100;

function invalidCreatorQuote(message) {
  return Object.assign(new Error(message), { code: 'INVALID_CREATOR_QUOTE' });
}

async function loadCreatorEvidence(matchId, teamId, cutoff) {
  if (process.env.CREATOR_COMMENTARY_ENABLED !== 'true') return [];
  if (!Number.isSafeInteger(Number(teamId)) || Number(teamId) <= 0) {
    throw new Error('Cannot load creator evidence without a valid focused team');
  }
  if (!(cutoff instanceof Date) || !Number.isFinite(cutoff.getTime())) {
    throw new Error('Cannot load creator evidence without a valid generation start time');
  }
  const comments = await CreatorComment.find({
    match_id: Number(matchId), team_id: Number(teamId), status: 'published', createdAt: { $lte: cutoff }
  }).sort({ createdAt: -1, _id: -1 }).limit(MAX_COMMENTS + 1).lean();
  if (comments.length > MAX_COMMENTS) {
    throw new Error(`Creator evidence exceeds the ${MAX_COMMENTS}-comment limit; report generation stopped instead of omitting comments`);
  }
  return comments.reverse().map(comment => ({
    id: String(comment._id), author: comment.author_name, text: comment.text,
    minute: comment.minute, extra_minute: comment.extra_minute
  }));
}

function applyCreatorQuote(report, evidence) {
  if (evidence.length) {
    const prose = [
      report.headline, ...(report.summary_paragraphs || []), ...(report.key_moments || []),
      ...(report.commentary || []), report.player_of_the_match?.reason
    ].filter(value => typeof value === 'string');
    if (prose.some(value => /"[^"\n]+"|“[^”\n]+”|‘[^’\n]+’|(?:^|[\s([{])'[^'\n]+'(?=$|[\s.,!?;:)\]}])/.test(value))) {
      throw new Error('Unverified quotation in report prose; creator quotations must use creator_quote');
    }
  }
  const selection = report.creator_quote;
  delete report.creator_quote;
  if (selection == null) return;
  if (typeof selection !== 'object' || Array.isArray(selection) ||
      typeof selection.source_id !== 'string' || typeof selection.quote !== 'string' ||
      !Number.isInteger(selection.after_paragraph)) {
    throw invalidCreatorQuote('Invalid creator quotation selection');
  }
  const source = evidence.find(item => item.id === selection.source_id);
  const quote = selection.quote.trim();
  if (!source || !quote || quote.length > 400 || !source.text.includes(quote)) {
    throw invalidCreatorQuote('Creator quotation is not an exact excerpt of the selected comment');
  }
  if (!Array.isArray(report.summary_paragraphs)) throw new Error('Report paragraphs are required for creator quotation');
  const author = typeof source.author === 'string' ? source.author.trim() : '';
  if (!author || /^(?:super[\s_-]*admin|admin|administrator|creator|commentator|user)$/i.test(author)) {
    throw invalidCreatorQuote('Creator quotation requires a named author, not an administrative or generic label');
  }
  if (selection.after_paragraph < 0 || selection.after_paragraph >= report.summary_paragraphs.length - 1) {
    throw invalidCreatorQuote('Creator quotation must be placed before the final report paragraph');
  }
  report.summary_paragraphs.splice(selection.after_paragraph + 1, 0, `${author} said: “${quote}”`);
}

module.exports = { loadCreatorEvidence, applyCreatorQuote, MAX_COMMENTS };
