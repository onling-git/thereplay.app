// const mongoose = require('mongoose');

// const teamSchema = new mongoose.Schema({
//   name: {
//     type: String,
//     required: true,
//   },
//   slug: {
//     type: String,
//     unique: true,
//     index: true,
//   },
//   id: {
//     type: Number,
//     required: true,
//     unique: true,
//   },
//   country_id: Number,
//   gender: String,
//   image_path: String,
//   short_code: String,
//   founded: Number,
//   type: String,
//   last_played_at: String,
//   next_game_at: String,
//   last_match_info: {
//     opponent_name: String,
//     goals_for: Number,
//     goals_against: Number,
//     win: Boolean,
//     date: Date,
//     match_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Match' },
//     home_game: Boolean,
//   },
//   next_match_info: {
//     opponent_name: String,
//     date: Date,
//     match_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Match' },
//     home_game: Boolean,
//   },

// }, { timestamps: true });

// const slugify = str =>
//   str.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

// teamSchema.pre('save', function (next) {
//   if (!this.slug && this.name) {
//     this.slug = slugify(this.name);
//     console.log(`Updating team: ${this.name}`);
//     console.log('Last match info:', this.last_match_info);
//     console.log('Next match info:', this.next_match_info);
//   }
//   next();
// });

// module.exports = mongoose.model('Team', teamSchema);


// models/Team.js



// models/Team.js

const mongoose = require('mongoose');
const { isURL } = require('validator');
const { VenueDetailsSchema } = require('./Venue');

const SnapshotSchema = new mongoose.Schema(
  {
    opponent_slug: String,
    opponent_id: Number,
    venue: { type: VenueDetailsSchema, default: undefined },
    status: mongoose.Schema.Types.Mixed,
    score: mongoose.Schema.Types.Mixed,
    match_info: mongoose.Schema.Types.Mixed,
    is_live: Boolean,
    opponent_name: String,
    goals_for: Number,
    goals_against: Number,
    win: Boolean,     // undefined for future games
    date: Date,       // kickoff datetime (UTC)
    match_id: Number, // Sportmonks numeric fixture id ✅
    match_oid: {      // Mongo ObjectId of Match doc (optional extra)
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Match'
    },
    home_game: Boolean,
  },
  { _id: false }
);

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    profile_synced_at: Date,
    slug: { type: String, unique: true, index: true },
    id:   { type: Number, unique: true, index: true }, // Sportmonks team id

    sport: { type: String, trim: true, default: 'Football' },
    sameAs: {
      type: [{ type: String, trim: true }],
      default: [],
      validate: {
        validator: (urls) => urls.every((url) => isURL(url, {
          protocols: ['http', 'https'],
          require_protocol: true
        })),
        message: 'sameAs must contain absolute HTTP or HTTPS URLs'
      }
    },

    country_id: Number,
    venue_id: Number,
    venue: { type: VenueDetailsSchema, default: null },
    gender: { type: String, default: 'male' },
    image_path: String,
    short_code: String,
    founded: Number,
    type: { type: String, default: 'domestic' },

    last_played_at: Date,
    next_game_at: Date,

    report_generation_enabled: { type: Boolean, default: false },
    report_generation_started_at: { type: Date, default: null },

    // New reference-based approach - references by match_id field
    last_match: { type: Number, index: true },
    next_match: { type: Number, index: true },

    // Legacy embedded data (will be removed after migration)
    last_match_info: SnapshotSchema,
    next_match_info: SnapshotSchema,

    // Cache metadata for tracking freshness of match info
    cache_metadata: {
      cached_at: { type: Date, default: null },           // When was cache last updated
      cache_version: { type: Number, default: 1 },        // For cache invalidation strategies
      last_computed_by: { type: String, default: null },  // 'cron', 'manual', 'api', etc.
      computation_duration_ms: { type: Number, default: null }, // How long computation took
    },

    // Twitter/Social Media integration
    twitter: {
      reporters: [{
        name: String,
        handle: String, // Twitter handle (e.g., @username)
        verified: { type: Boolean, default: false },
        follower_count: Number,
        last_checked: Date
      }],
      hashtag: String, // Primary hashtag for the team (e.g., #MUFC)
      alternative_hashtags: [String], // Additional hashtags
      last_tweet_fetch: Date, // When we last fetched tweets for this team
      tweet_fetch_enabled: { type: Boolean, default: true },
      // Hashtag feed settings (separate from match tweet collection)
      hashtag_feed_enabled: { type: Boolean, default: false }, // Enable hashtag feed on team page
      feed_hashtag: String, // Specific hashtag for fan feed (can differ from match reporting hashtag)
      last_feed_fetch: Date // When we last fetched hashtag feed tweets
    },

    // RSS Feeds assigned to this team
    rssFeeds: [{
      feedId: { type: mongoose.Schema.Types.ObjectId, ref: 'RssFeed' },
      priority: { type: Number, default: 0 },
      addedAt: { type: Date, default: Date.now }
    }],

    // Evergreen editorial "Team Story" content for the Team Hub (manually authored or AI-generated draft)
    story: {
      content: { type: String, default: '' },
      status: { type: String, enum: ['draft', 'published'], default: 'draft' },
      // Admin-supplied factual ingredients (nicknames, rivalries, history, academy identity, etc.)
      // used as the AI's factual source material - free text, not structured
      known_facts: { type: String, default: '' },
      generated_by: { type: String, enum: ['ai', 'manual', null], default: null },
      model: { type: String, default: null },
      // Optional keywords/topics to guide the research stage - free text, not structured
      editorial_hints: { type: String, default: '' },
      // Output of the research stage (feeds the editorial selection stage) - free text
      research: { type: String, default: '' },
      research_sources: { type: [String], default: [] },
      research_updated_at: { type: Date, default: null },
      research_model: { type: String, default: null },
      // Output of the editorial selection stage (feeds the writing stage) - several
      // candidate angles generated from the research, plus the one an admin has chosen
      // (manually, not by AI) as the angle to write from - not finished prose
      selection: {
        candidates: {
          type: [{
            selected_theme: String,
            angle: String,
            supporting_claims: { type: [{ claim: String, source_url: String, _id: false }], default: [] },
            _id: false
          }],
          default: []
        },
        candidates_generated_at: { type: Date, default: null },
        selection_model: { type: String, default: null },
        // The admin's manual choice from the candidates above
        chosen_index: { type: Number, default: null },
        selected_theme: { type: String, default: '' },
        angle: { type: String, default: '' },
        supporting_claims: {
          type: [{ claim: String, source_url: String, _id: false }],
          default: []
        },
        selected_at: { type: Date, default: null }
      },
      updated_at: { type: Date, default: null },
      published_at: { type: Date, default: null }
    }
  },
  { timestamps: true }
);

const { slugifyTeamName } = require('../utils/teamSlug');

teamSchema.pre('save', function (next) {
  if (!this.slug && this.name) {
    this.slug = slugifyTeamName(this.name);
  }
  next();
});

// Virtual field to compute if cache is stale
teamSchema.virtual('cache_is_stale').get(function() {
  if (!this.cache_metadata?.cached_at) return true; // No cache timestamp = stale
  
  const CACHE_TTL_MS = Number(process.env.TEAM_CACHE_TTL_MS || 6 * 60 * 60 * 1000); // 6 hours default
  const now = new Date();
  const cacheAge = now.getTime() - this.cache_metadata.cached_at.getTime();
  
  return cacheAge > CACHE_TTL_MS;
});

// Virtual field to get cache age in minutes
teamSchema.virtual('cache_age_minutes').get(function() {
  if (!this.cache_metadata?.cached_at) return null;
  
  const now = new Date();
  const ageMs = now.getTime() - this.cache_metadata.cached_at.getTime();
  return Math.round(ageMs / (60 * 1000));
});

// Include virtuals when converting to JSON
teamSchema.set('toJSON', { virtuals: true });
teamSchema.set('toObject', { virtuals: true });

// keep only these helpers (avoid duplicate index warnings)
teamSchema.index({ last_played_at: -1 });
teamSchema.index({ next_game_at: 1 });
teamSchema.index({ 'cache_metadata.cached_at': -1 }); // For finding stale teams

module.exports = mongoose.model('Team', teamSchema);