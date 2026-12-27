const mongoose = require('mongoose');

const XOAuthConnectionSchema = new mongoose.Schema({
  _id: String,
  account_id: { type: String, required: true },
  username: { type: String, required: true },
  token: { type: String, required: true },
  expires_at: { type: Date, required: true },
  refresh_claim: { type: String, default: null }
}, { versionKey: false, timestamps: true });

module.exports = mongoose.model('XOAuthConnection', XOAuthConnectionSchema);
