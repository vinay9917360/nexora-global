import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let dbMode = 'sqlite';
let pgPool = null;
let sqliteDb = null;

// Convert PostgreSQL $1, $2 placeholders to SQLite ? placeholders when running embedded SQLite
function toSqliteSql(sql) {
  return sql.replace(/\$(\d+)/g, '?');
}

function normalizeParam(val) {
  if (val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object' && val !== null) return JSON.stringify(val);
  return val;
}

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  handle TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  department TEXT DEFAULT 'Community',
  avatar_url TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  is_verified INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  mfa_secret TEXT DEFAULT '',
  wallet_balance_inr REAL NOT NULL DEFAULT 0,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  preferred_currency TEXT NOT NULL DEFAULT 'INR',
  interests TEXT NOT NULL DEFAULT '[]',
  notification_prefs TEXT NOT NULL DEFAULT '{"push":true,"email":true,"sms":false,"live":true,"marketing":false}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_label TEXT DEFAULT 'Web Browser',
  ip_address TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  revoked INTEGER NOT NULL DEFAULT 0,
  last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  icon TEXT DEFAULT '',
  description TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  category_slug TEXT NOT NULL,
  subcategory TEXT DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  duration_label TEXT DEFAULT '00:06',
  language TEXT DEFAULT 'English',
  age_rating TEXT DEFAULT 'U/A 13+',
  is_kids_safe INTEGER NOT NULL DEFAULT 0,
  is_original INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_trending INTEGER NOT NULL DEFAULT 0,
  is_live INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public',
  status TEXT NOT NULL DEFAULT 'published',
  quality_badge TEXT DEFAULT '4K HDR',
  creator_id TEXT,
  creator_name TEXT NOT NULL DEFAULT 'NexOra Studios',
  nexguard_license TEXT NOT NULL DEFAULT 'NexGuard Original',
  content_hash TEXT DEFAULT '',
  views_count INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  dislikes_count INTEGER NOT NULL DEFAULT 0,
  rating_avg REAL NOT NULL DEFAULT 4.8,
  rating_count INTEGER NOT NULL DEFAULT 0,
  version_num INTEGER NOT NULL DEFAULT 1,
  scheduled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS content_reactions (
  user_id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  reaction TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, content_id)
);

CREATE TABLE IF NOT EXISTS watchlist_and_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  progress_sec INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  user_id TEXT,
  author_name TEXT NOT NULL,
  parent_id TEXT,
  body TEXT NOT NULL,
  is_flagged INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL,
  review_text TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  author_name TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  caption TEXT NOT NULL,
  media_url TEXT DEFAULT '',
  media_type TEXT DEFAULT 'image',
  hashtags TEXT NOT NULL DEFAULT '[]',
  nexguard_verified INTEGER NOT NULL DEFAULT 1,
  likes_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS social_stories (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  author_name TEXT NOT NULL,
  caption TEXT DEFAULT '',
  media_url TEXT NOT NULL,
  accent_color TEXT DEFAULT '#ff2a85',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, creator_id)
);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS direct_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  receiver_id TEXT NOT NULL,
  room_key TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS live_streams (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  host_id TEXT,
  host_name TEXT NOT NULL,
  category_slug TEXT NOT NULL DEFAULT 'live-sports',
  thumbnail_url TEXT DEFAULT '',
  playback_url TEXT DEFAULT '',
  camera_angles TEXT NOT NULL DEFAULT '["Main Feed","SpiderCam","Analytics HUD"]',
  status TEXT NOT NULL DEFAULT 'live',
  viewers_count INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS organized_shows (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL,
  host_id TEXT,
  host_name TEXT NOT NULL,
  venue TEXT NOT NULL,
  banner_url TEXT DEFAULT '',
  scheduled_at TEXT NOT NULL,
  price_inr REAL NOT NULL DEFAULT 0,
  price_usd REAL NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 500,
  sold_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'upcoming',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS show_tickets (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  pass_code TEXT UNIQUE NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  amount_paid REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_inr REAL NOT NULL,
  price_usd REAL NOT NULL,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  quality TEXT NOT NULL DEFAULT '4K HDR',
  screens INTEGER NOT NULL DEFAULT 4,
  perks TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  auto_renew INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  discount_percent INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 1000,
  used_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  kind TEXT NOT NULL,
  reference_id TEXT DEFAULT '',
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  coupon_code TEXT DEFAULT '',
  gateway TEXT NOT NULL DEFAULT 'test_checkout',
  status TEXT NOT NULL DEFAULT 'paid',
  invoice_number TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS moderation_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT,
  reporter_name TEXT DEFAULT 'Anonymous',
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT DEFAULT '',
  resolved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  segment TEXT NOT NULL DEFAULT 'all',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  advertiser TEXT NOT NULL,
  placement TEXT NOT NULL,
  creative_url TEXT DEFAULT '',
  target_audience TEXT DEFAULT 'All Global',
  status TEXT NOT NULL DEFAULT 'active',
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  budget_inr REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  assigned_to TEXT DEFAULT '',
  agent_reply TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS faqs (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  rollout_percent INTEGER NOT NULL DEFAULT 100,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS team_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  assignee_name TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'todo',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT DEFAULT '',
  target_id TEXT DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_intents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  coupon_code TEXT DEFAULT '',
  payment_method TEXT DEFAULT '',
  payment_ref TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS monetization_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  tier TEXT NOT NULL DEFAULT 'tier1',
  status TEXT NOT NULL DEFAULT 'pending',
  kyc_name TEXT DEFAULT '',
  kyc_pan_last4 TEXT DEFAULT '',
  payout_method TEXT NOT NULL DEFAULT 'upi',
  payout_destination TEXT NOT NULL DEFAULT '',
  review_note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payout_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  payout_method TEXT NOT NULL DEFAULT 'upi',
  payout_destination TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS copyright_strikes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content_id TEXT DEFAULT '',
  reason TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  status TEXT NOT NULL DEFAULT 'active',
  issued_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS channel_playlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  item_ids TEXT NOT NULL DEFAULT '[]',
  is_public INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS copyright_claims (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  creator_id TEXT DEFAULT '',
  claimant_name TEXT NOT NULL,
  claim_type TEXT NOT NULL DEFAULT 'auto_detector',
  reason TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  revenue_policy TEXT NOT NULL DEFAULT 'hold',
  status TEXT NOT NULL DEFAULT 'active',
  dispute_note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS copyright_fingerprints (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  title_sig TEXT DEFAULT '',
  owner_name TEXT NOT NULL,
  content_hash TEXT DEFAULT '',
  policy TEXT NOT NULL DEFAULT 'claim',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export async function initDb() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    dbMode = 'postgres';
    pgPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
      max: 15,
    });
    const schemaSql = fs.readFileSync(path.join(ROOT, 'database', 'schema.sql'), 'utf8');
    await pgPool.query(schemaSql);
    await pgPool.query(`ALTER TABLE content_items ADD COLUMN IF NOT EXISTS content_origin VARCHAR(24) NOT NULL DEFAULT 'community'`).catch(() => {});
    console.log('[NexOra DB] Connected to PostgreSQL and ensured full schema.');
    return;
  }

  dbMode = 'sqlite';
  const { DatabaseSync } = await import('node:sqlite');
  const dbPath = process.env.SQLITE_PATH || path.join(ROOT, 'data', 'nexora.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = OFF;');
  sqliteDb.exec(SQLITE_SCHEMA);
  // Safe column migration for pre-existing local SQLite databases
  try { sqliteDb.exec(`ALTER TABLE content_items ADD COLUMN content_origin TEXT NOT NULL DEFAULT 'community'`); } catch { /* already exists */ }
  try { sqliteDb.exec(`ALTER TABLE content_items ADD COLUMN risk_score INTEGER NOT NULL DEFAULT 0`); } catch { /* already exists */ }
  if (process.env.NODE_ENV !== 'test') {
    console.log(`[NexOra DB] Connected to embedded SQLite (${dbPath}).`);
  }
}

export function getDbMode() {
  return dbMode;
}

export async function query(sql, params = []) {
  if (dbMode === 'postgres') {
    const res = await pgPool.query(sql, params);
    return res.rows;
  }
  const stmt = sqliteDb.prepare(toSqliteSql(sql));
  const norm = params.map(normalizeParam);
  return stmt.all(...norm);
}

export async function getOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export async function run(sql, params = []) {
  if (dbMode === 'postgres') {
    const res = await pgPool.query(sql, params);
    return { changes: res.rowCount || 0 };
  }
  const stmt = sqliteDb.prepare(toSqliteSql(sql));
  const norm = params.map(normalizeParam);
  const res = stmt.run(...norm);
  return { changes: res.changes || 0 };
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}
