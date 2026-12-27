-- NexOra Global — Production PostgreSQL 16 Schema (31 Normalized Tables)
-- Covers User App, Social, Live Events, Payments, CMS, Moderation, RBAC & Audit Logs.

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(40) UNIQUE NOT NULL,
  description TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  handle VARCHAR(60) UNIQUE NOT NULL,
  email VARCHAR(180) UNIQUE NOT NULL,
  phone VARCHAR(30),
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'user',
  department VARCHAR(60) DEFAULT 'Community',
  avatar_url TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | suspended | deactivated
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret TEXT DEFAULT '',
  wallet_balance_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  preferred_language VARCHAR(24) NOT NULL DEFAULT 'en',
  preferred_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  interests JSONB NOT NULL DEFAULT '[]'::jsonb,
  notification_prefs JSONB NOT NULL DEFAULT '{"push":true,"email":true,"sms":false,"live":true,"marketing":false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label VARCHAR(160) DEFAULT 'Web Browser',
  ip_address VARCHAR(64) DEFAULT '',
  user_agent TEXT DEFAULT '',
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id TEXT PRIMARY KEY,
  target VARCHAR(180) NOT NULL,
  purpose VARCHAR(40) NOT NULL, -- verify_account | reset_password | mfa_login
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug VARCHAR(60) UNIQUE NOT NULL,
  name VARCHAR(80) NOT NULL,
  icon VARCHAR(24) DEFAULT '',
  description TEXT DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type VARCHAR(32) NOT NULL, -- movie | series | sports | cartoon | video | short | live
  category_slug VARCHAR(60) NOT NULL,
  subcategory VARCHAR(60) DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  duration_label VARCHAR(32) DEFAULT '00:06',
  language VARCHAR(32) DEFAULT 'English',
  age_rating VARCHAR(16) DEFAULT 'U/A 13+',
  is_kids_safe BOOLEAN NOT NULL DEFAULT FALSE,
  is_original BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_trending BOOLEAN NOT NULL DEFAULT FALSE,
  is_live BOOLEAN NOT NULL DEFAULT FALSE,
  visibility VARCHAR(24) NOT NULL DEFAULT 'public', -- public | unlisted | private | draft | scheduled
  status VARCHAR(24) NOT NULL DEFAULT 'published', -- draft | pending | published | rejected | archived
  quality_badge VARCHAR(24) DEFAULT '4K HDR',
  creator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  creator_name VARCHAR(120) NOT NULL DEFAULT 'NexOra Studios',
  content_origin VARCHAR(24) NOT NULL DEFAULT 'community', -- official | community
  risk_score INT NOT NULL DEFAULT 0,
  nexguard_license VARCHAR(120) NOT NULL DEFAULT 'NexGuard Original',
  content_hash VARCHAR(128) DEFAULT '',
  views_count INT NOT NULL DEFAULT 0,
  likes_count INT NOT NULL DEFAULT 0,
  dislikes_count INT NOT NULL DEFAULT 0,
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 4.80,
  rating_count INT NOT NULL DEFAULT 0,
  version_num INT NOT NULL DEFAULT 1,
  scheduled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_reactions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  reaction VARCHAR(16) NOT NULL, -- like | dislike
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, content_id)
);

CREATE TABLE IF NOT EXISTS watchlist_and_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL, -- watchlist | history | offline
  progress_sec INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(120) NOT NULL,
  parent_id TEXT,
  body TEXT NOT NULL,
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name VARCHAR(120) NOT NULL,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(120) NOT NULL,
  author_handle VARCHAR(60) NOT NULL,
  caption TEXT NOT NULL,
  media_url TEXT DEFAULT '',
  media_type VARCHAR(20) DEFAULT 'image', -- image | video | text
  hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  nexguard_verified BOOLEAN NOT NULL DEFAULT TRUE,
  likes_count INT NOT NULL DEFAULT 0,
  comments_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS social_stories (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(120) NOT NULL,
  caption TEXT DEFAULT '',
  media_url TEXT NOT NULL,
  accent_color VARCHAR(20) DEFAULT '#ff2a85',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, creator_id)
);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS direct_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_key VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_streams (
  id TEXT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  host_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  host_name VARCHAR(120) NOT NULL,
  category_slug VARCHAR(60) NOT NULL DEFAULT 'live-sports',
  thumbnail_url TEXT DEFAULT '',
  playback_url TEXT DEFAULT '',
  camera_angles JSONB NOT NULL DEFAULT '["Main Feed","SpiderCam","Analytics HUD"]'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'live', -- live | ended | killed
  viewers_count INT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS organized_shows (
  id TEXT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  description TEXT DEFAULT '',
  category VARCHAR(60) NOT NULL, -- Concert | Comedy | Sports | Watch Party | Workshop
  host_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  host_name VARCHAR(120) NOT NULL,
  venue VARCHAR(160) NOT NULL,
  banner_url TEXT DEFAULT '',
  scheduled_at TIMESTAMPTZ NOT NULL,
  price_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  price_usd NUMERIC(10,2) NOT NULL DEFAULT 0,
  capacity INT NOT NULL DEFAULT 500,
  sold_count INT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'upcoming', -- upcoming | live | completed | cancelled
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS show_tickets (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL REFERENCES organized_shows(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pass_code VARCHAR(40) UNIQUE NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  status VARCHAR(24) NOT NULL DEFAULT 'confirmed', -- confirmed | refunded
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  price_inr NUMERIC(10,2) NOT NULL,
  price_usd NUMERIC(10,2) NOT NULL,
  billing_cycle VARCHAR(24) NOT NULL DEFAULT 'monthly',
  quality VARCHAR(32) NOT NULL DEFAULT '4K HDR',
  screens INT NOT NULL DEFAULT 4,
  perks JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | cancelled | expired
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL,
  discount_percent INT NOT NULL CHECK (discount_percent BETWEEN 1 AND 100),
  max_uses INT NOT NULL DEFAULT 1000,
  used_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind VARCHAR(32) NOT NULL, -- subscription | ticket | wallet_topup | refund | payout
  reference_id TEXT DEFAULT '',
  amount NUMERIC(12,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  coupon_code VARCHAR(40) DEFAULT '',
  gateway VARCHAR(32) NOT NULL DEFAULT 'test_checkout',
  status VARCHAR(24) NOT NULL DEFAULT 'paid', -- paid | pending | refunded | failed
  invoice_number VARCHAR(48) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS moderation_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reporter_name VARCHAR(120) DEFAULT 'Anonymous',
  target_type VARCHAR(32) NOT NULL, -- content | comment | user | live
  target_id TEXT NOT NULL,
  reason VARCHAR(80) NOT NULL, -- copyright | piracy | abuse | spam | safety
  details TEXT DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'open', -- open | resolved | dismissed
  resolution_note TEXT DEFAULT '',
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT, -- NULL means global broadcast
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  channel VARCHAR(24) NOT NULL DEFAULT 'in_app', -- in_app | push | email | sms
  segment VARCHAR(40) NOT NULL DEFAULT 'all',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  advertiser VARCHAR(120) NOT NULL,
  placement VARCHAR(40) NOT NULL, -- home_banner | pre_roll | shorts_feed
  creative_url TEXT DEFAULT '',
  target_audience VARCHAR(80) DEFAULT 'All Global',
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | paused | ended
  impressions INT NOT NULL DEFAULT 0,
  clicks INT NOT NULL DEFAULT 0,
  budget_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_name VARCHAR(120) NOT NULL,
  subject VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  priority VARCHAR(24) NOT NULL DEFAULT 'normal', -- low | normal | high | urgent
  status VARCHAR(24) NOT NULL DEFAULT 'open', -- open | in_progress | resolved
  assigned_to VARCHAR(120) DEFAULT '',
  agent_reply TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faqs (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(60) DEFAULT 'General',
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key VARCHAR(64) PRIMARY KEY,
  label VARCHAR(120) NOT NULL,
  description TEXT DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  rollout_percent INT NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_settings (
  key VARCHAR(64) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_tasks (
  id TEXT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  department VARCHAR(60) NOT NULL,
  assignee_name VARCHAR(120) NOT NULL,
  priority VARCHAR(24) NOT NULL DEFAULT 'normal',
  status VARCHAR(24) NOT NULL DEFAULT 'todo', -- todo | in_progress | done
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_name VARCHAR(120) NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) DEFAULT '',
  target_id TEXT DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_intents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(32) NOT NULL, -- subscription | ticket | wallet_topup
  reference_id TEXT NOT NULL,
  subtotal NUMERIC(12,2) NOT NULL,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  coupon_code VARCHAR(40) DEFAULT '',
  payment_method VARCHAR(32) DEFAULT '',
  payment_ref VARCHAR(120) DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | confirmed | failed
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS monetization_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier VARCHAR(32) NOT NULL DEFAULT 'tier1', -- tier1 | tier2
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  kyc_name VARCHAR(120) DEFAULT '',
  kyc_pan_last4 VARCHAR(8) DEFAULT '',
  payout_method VARCHAR(24) NOT NULL DEFAULT 'upi', -- upi | bank | paypal
  payout_destination VARCHAR(160) NOT NULL DEFAULT '',
  review_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payout_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  payout_method VARCHAR(24) NOT NULL DEFAULT 'upi',
  payout_destination VARCHAR(160) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | approved | paid | rejected
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copyright_strikes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id TEXT DEFAULT '',
  reason TEXT NOT NULL,
  severity VARCHAR(24) NOT NULL DEFAULT 'warning', -- warning | strike
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | expired | appealed
  issued_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channel_playlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(140) NOT NULL,
  item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copyright_claims (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  creator_id TEXT DEFAULT '',
  claimant_name VARCHAR(120) NOT NULL,
  claim_type VARCHAR(32) NOT NULL DEFAULT 'auto_detector', -- auto_detector | manual_claim | dispute
  reason TEXT NOT NULL,
  risk_score INT NOT NULL DEFAULT 0,
  revenue_policy VARCHAR(32) NOT NULL DEFAULT 'hold', -- hold | redirect_claimant | share
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- active | disputed | released | escalated_strike
  dispute_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copyright_fingerprints (
  id TEXT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  title_sig TEXT DEFAULT '',
  owner_name VARCHAR(120) NOT NULL,
  content_hash VARCHAR(128) DEFAULT '',
  policy VARCHAR(24) NOT NULL DEFAULT 'claim', -- claim | block
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_content_category ON content_items(category_slug, status);
CREATE INDEX IF NOT EXISTS idx_content_type ON content_items(type, status);
CREATE INDEX IF NOT EXISTS idx_comments_content ON comments(content_id);
CREATE INDEX IF NOT EXISTS idx_dm_room ON direct_messages(room_key, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
