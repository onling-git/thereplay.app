const mongoose = require('mongoose');

const XOAuthStateSchema = new mongoose.Schema({
  _id: String,
  verifier: { type: String, required: true },
  expires_at: { type: Date, required: true, index: { expires: 0 } }
}, { versionKey: false });

module.exports = mongoose.model('XOAuthState', XOAuthStateSchema);
