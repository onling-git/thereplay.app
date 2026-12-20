const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: String,
  state: { type: String, required: true },
  text: { type: String, required: true },
  post_id: String,
  error: String
}, { versionKey: false, timestamps: true });

module.exports = mongoose.model('XStagingTestPost', schema);
