const mongoose = require('mongoose');

const creatorCommentSchema = new mongoose.Schema({
  match_id: { type: Number, required: true, index: true },
  team_id: { type: Number, required: true },
  author_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  author_name: { type: String, required: true, maxlength: 100 },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  minute: { type: Number, default: null },
  extra_minute: { type: Number, default: null },
  edit_history: {
    type: [{
      text: { type: String, required: true },
      edited_at: { type: Date, required: true },
      edited_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
    }],
    default: [],
    select: false
  },
  status: { type: String, enum: ['published', 'hidden'], default: 'published' },
  hidden_at: { type: Date, default: null },
  hidden_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

creatorCommentSchema.index({ match_id: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CreatorComment', creatorCommentSchema);
