import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';

import { initDb, getDbMode, query, getOne, run } from './db.js';
import { seedDatabase } from './seed.js';
import { storeUploadedFile, getStorageConfig } from './storage.js';
import { analyzeUploadRisk, normalizeSignature } from './copyright.js';
import {
  genId,
  hashPassword,
  verifyPassword,
  sha256,
  generateOtpCode,
  signToken,
  verifyToken,
  generateTotpSecret,
  verifyTotpCode,
  buildTotpUri,
  sanitizeText,
  safeCsvCell,
  hasPermission,
  publicUser,
  safeJson,
  generateTicketPassCode,
  generatePassSvg,
  ROLE_PERMISSIONS,
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const USER_APP_DIR = path.join(ROOT, 'frontend', 'user-app');
const ADMIN_PANEL_DIR = path.join(ROOT, 'frontend', 'admin-panel');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Multer Upload Configuration (type allowlist + safe generated filenames)
// ---------------------------------------------------------------------------
const ALLOWED_MIME = new Set([
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
]);
const EXT_MAP = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const maxUploadMb = Math.min(Number(process.env.MAX_UPLOAD_MB || 250), 500);
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = EXT_MAP[file.mimetype] || '.bin';
      cb(null, `${genId('media')}${ext}`);
    },
  }),
  limits: { fileSize: maxUploadMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported file type. Upload MP4/WebM/MOV videos or JPG/PNG/WebP/GIF images.'));
  },
});

function formatContent(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type,
    categorySlug: row.category_slug,
    subcategory: row.subcategory || '',
    tags: typeof row.tags === 'string' ? safeJson(row.tags, []) : (row.tags || []),
    thumbnailUrl: row.thumbnail_url || '',
    mediaUrl: row.media_url || '',
    durationLabel: row.duration_label || '00:06',
    language: row.language || 'English',
    ageRating: row.age_rating || 'U/A 13+',
    isKidsSafe: Boolean(row.is_kids_safe),
    isOriginal: Boolean(row.is_original),
    isFeatured: Boolean(row.is_featured),
    isTrending: Boolean(row.is_trending),
    isLive: Boolean(row.is_live),
    visibility: row.visibility,
    status: row.status,
    qualityBadge: row.quality_badge || '4K HDR',
    creatorId: row.creator_id || '',
    creatorName: row.creator_name || 'NexOra Studios',
    contentOrigin: row.content_origin || 'community',
    riskScore: Number(row.risk_score || 0),
    nexguardLicense: row.nexguard_license || 'NexGuard™ Original License',
    viewsCount: Number(row.views_count || 0),
    likesCount: Number(row.likes_count || 0),
    dislikesCount: Number(row.dislikes_count || 0),
    ratingAvg: Number(row.rating_avg || 4.8),
    ratingCount: Number(row.rating_count || 0),
    versionNum: Number(row.version_num || 1),
    scheduledAt: row.scheduled_at || null,
    createdAt: row.created_at,
  };
}

async function logAudit(actor, action, targetType = '', targetId = '', details = {}, ip = '') {
  try {
    await run(
      `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, details, ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        genId('aud'),
        actor?.id || 'system',
        actor?.name || 'System',
        actor?.role || 'system',
        action,
        targetType,
        String(targetId || ''),
        JSON.stringify(details),
        String(ip || ''),
      ]
    );
  } catch (err) {
    console.error('[Audit Log Error]', err.message);
  }
}

export async function createApp() {
  await initDb();
  await seedDatabase();

  const app = express();
  const server = http.createServer(app);

  const allowedOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const corsOptions = {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin) || origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
        return cb(null, true);
      }
      return cb(new Error('Origin not permitted by CORS policy'));
    },
    credentials: true,
  };

  const io = new SocketIOServer(server, { cors: corsOptions });

  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: false, // Allows PWA inline handlers, data URLs, blob media preview, and WebSockets
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 2000 : 240,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 500 : 40,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });
  app.use('/api/', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);

  // Serve uploaded files safely without sniffing
  app.use('/uploads', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  }, express.static(UPLOAD_DIR));

  // Auth Helpers
  async function resolveUser(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    try {
      const payload = verifyToken(token);
      if (payload.sid) {
        const sess = await getOne('SELECT revoked FROM user_sessions WHERE id = $1', [payload.sid]);
        if (sess && sess.revoked) return null;
      }
      const user = await getOne('SELECT * FROM users WHERE id = $1', [payload.sub]);
      if (!user || user.status === 'suspended' || user.status === 'deactivated') return null;
      return { user, sessionId: payload.sid || null };
    } catch {
      return null;
    }
  }

  async function requireAuth(req, res, next) {
    const resolved = await resolveUser(req);
    if (!resolved) return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    req.user = resolved.user;
    req.sessionId = resolved.sessionId;
    next();
  }

  async function optionalAuth(req, _res, next) {
    const resolved = await resolveUser(req);
    req.user = resolved?.user || null;
    req.sessionId = resolved?.sessionId || null;
    next();
  }

  function requirePermission(permission) {
    return (req, res, next) => {
      if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
      if (!hasPermission(req.user.role, permission)) {
        return res.status(403).json({ error: 'Access denied: insufficient role permissions.' });
      }
      next();
    };
  }

  function requireSuperAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Super Admin authority required.' });
    }
    next();
  }

  // =========================================================================
  // 1. HEALTH & PUBLIC CONFIG
  // =========================================================================
  app.get('/api/health', async (_req, res) => {
    try {
      const contentCount = await getOne('SELECT COUNT(*) AS c FROM content_items WHERE status = $1', ['published']);
      const userCount = await getOne('SELECT COUNT(*) AS c FROM users');
      res.json({
        status: 'ok',
        service: 'NexOra Global API',
        version: '1.0.0',
        dbMode: getDbMode(),
        uptimeSec: Math.floor(process.uptime()),
        publishedContent: Number(contentCount?.c || 0),
        totalUsers: Number(userCount?.c || 0),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ status: 'error', error: err.message });
    }
  });

  app.get('/api/config/public', async (_req, res) => {
    const rows = await query('SELECT key, value FROM site_settings');
    const settings = {};
    for (const r of rows) settings[r.key] = r.value;
    const flags = await query('SELECT key, label, description, enabled, rollout_percent FROM feature_flags');
    const categories = await query('SELECT id, slug, name, icon, description FROM categories ORDER BY sort_order ASC');
    const ads = await query('SELECT id, title, advertiser, placement, creative_url FROM ad_campaigns WHERE status = $1', ['active']);
    res.json({
      settings,
      flags: flags.map((f) => ({
        key: f.key,
        label: f.label,
        description: f.description,
        enabled: Boolean(f.enabled),
        rolloutPercent: Number(f.rollout_percent || 100),
      })),
      categories,
      ads,
      capabilities: {
        googleOAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
        facebookOAuth: Boolean(process.env.FACEBOOK_APP_ID),
        liveRazorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        liveStripe: Boolean(process.env.STRIPE_SECRET_KEY),
        storageDriver: getStorageConfig().driver,
        otpEmailReady: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
        otpSmsReady: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
      },
    });
  });

  app.get('/api/faqs', async (_req, res) => {
    const rows = await query('SELECT id, question, answer, category FROM faqs ORDER BY sort_order ASC');
    res.json({ faqs: rows });
  });

  // =========================================================================
  // 2. AUTHENTICATION, SESSIONS, MANDATORY OTP, OAUTH & TOTP MFA
  // =========================================================================
  async function issueSession(req, user) {
    const sid = genId('ses');
    await run(
      `INSERT INTO user_sessions (id, user_id, device_label, ip_address, user_agent) VALUES ($1,$2,$3,$4,$5)`,
      [sid, user.id, sanitizeText(req.headers['x-device-label'] || 'Web Browser', 100), req.ip || '', sanitizeText(req.headers['user-agent'] || '', 250)]
    );
    const token = signToken({ sub: user.id, role: user.role, sid });
    return { token, user: publicUser(user) };
  }

  app.post('/api/auth/register', async (req, res) => {
    try {
      const name = sanitizeText(req.body.name, 100);
      const email = sanitizeText(req.body.email, 180).toLowerCase();
      const password = String(req.body.password || '');
      const phone = sanitizeText(req.body.phone || '', 30);

      if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Valid name and email are required.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }
      const existing = await getOne('SELECT id FROM users WHERE email = $1', [email]);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const id = genId('usr');
      const baseHandle = email.split('@')[0].replace(/[^a-z0-9_]/gi, '').toLowerCase().slice(0, 20) || 'member';
      const handle = `${baseHandle}_${id.slice(-4)}`;
      const pwHash = hashPassword(password);

      await run(
        `INSERT INTO users (id, name, handle, email, phone, password_hash, role, email_verified, phone_verified, status)
         VALUES ($1,$2,$3,$4,$5,$6,'creator',0,0,'active')`,
        [id, name, handle, email, phone, pwHash]
      );

      // Mandatory OTP before login session is granted!
      const otpCode = generateOtpCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await run(
        `INSERT INTO otp_verifications (id, target, purpose, code_hash, expires_at) VALUES ($1,$2,'verify_account',$3,$4)`,
        [genId('otp'), email, sha256(otpCode), expiresAt]
      );
      if (process.env.NODE_ENV !== 'test') {
        console.log(`[NexOra OTP] Mandatory verification code for ${email}: ${otpCode}`);
      }

      res.status(201).json({
        token: null,
        otpRequired: true,
        email,
        otpHint: process.env.NODE_ENV === 'production' ? undefined : otpCode,
        message: 'Account created! Enter your 6-digit OTP verification code to activate and sign in.',
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = sanitizeText(req.body.email, 180).toLowerCase();
      const password = String(req.body.password || '');
      const mfaCode = sanitizeText(req.body.mfaCode || '', 12);

      const user = await getOne('SELECT * FROM users WHERE email = $1', [email]);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      if (user.status === 'suspended') {
        return res.status(403).json({ error: 'Account suspended by moderation. Contact support.' });
      }
      if (user.status === 'deactivated') {
        return res.status(403).json({ error: 'This account has been deactivated.' });
      }

      // Enforce mandatory OTP verification before allowing sign-in (admins bootstrapped via env are pre-verified)
      if (!user.email_verified && !user.phone_verified && user.role !== 'super_admin') {
        await run(`UPDATE otp_verifications SET consumed = 1 WHERE target = $1 AND purpose = 'verify_account' AND consumed = 0`, [email]);
        const otpCode = generateOtpCode();
        await run(
          `INSERT INTO otp_verifications (id, target, purpose, code_hash, expires_at) VALUES ($1,$2,'verify_account',$3,$4)`,
          [genId('otp'), email, sha256(otpCode), new Date(Date.now() + 10 * 60 * 1000).toISOString()]
        );
        return res.status(403).json({
          error: 'Account verification required. Enter the 6-digit OTP code before signing in.',
          otpRequired: true,
          email,
          otpHint: process.env.NODE_ENV === 'production' ? undefined : otpCode,
        });
      }

      if (user.mfa_enabled) {
        if (!mfaCode) {
          return res.status(200).json({ mfaRequired: true, message: 'Enter your 6-digit authenticator code.' });
        }
        if (!verifyTotpCode(user.mfa_secret, mfaCode)) {
          return res.status(401).json({ error: 'Invalid authenticator MFA code.' });
        }
      }

      res.json(await issueSession(req, user));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/verify-otp', async (req, res) => {
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const code = sanitizeText(req.body.code, 10);
    const otp = await getOne(
      `SELECT * FROM otp_verifications WHERE target = $1 AND purpose = 'verify_account' AND consumed = 0 ORDER BY created_at DESC LIMIT 1`,
      [email]
    );
    if (!otp) return res.status(404).json({ error: 'No pending OTP found.' });
    if (new Date(otp.expires_at).getTime() < Date.now()) return res.status(400).json({ error: 'OTP expired. Request a new code.' });
    if (Number(otp.attempts) >= 5) return res.status(429).json({ error: 'Too many invalid OTP attempts.' });
    if (sha256(code) !== otp.code_hash) {
      await run('UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      return res.status(400).json({ error: 'Incorrect OTP code.' });
    }
    await run('UPDATE otp_verifications SET consumed = 1 WHERE id = $1', [otp.id]);
    await run('UPDATE users SET email_verified = 1, is_verified = 1 WHERE email = $1', [email]);
    const user = await getOne('SELECT * FROM users WHERE email = $1', [email]);
    if (!user) return res.status(404).json({ error: 'Account not found.' });
    const session = await issueSession(req, user);
    res.json({ verified: true, ...session });
  });

  app.post('/api/auth/oauth/google', async (req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(501).json({
        error: 'Google Sign-In requires GOOGLE_CLIENT_ID configured on the server. Use Email/Phone + OTP verification in the meantime.',
      });
    }
    try {
      const idToken = sanitizeText(req.body.idToken || '', 4000);
      if (!idToken) return res.status(400).json({ error: 'Google ID token is required.' });
      const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (!verifyRes.ok) return res.status(401).json({ error: 'Invalid Google sign-in token.' });
      const info = await verifyRes.json();
      if (info.aud !== process.env.GOOGLE_CLIENT_ID || !info.email) {
        return res.status(401).json({ error: 'Google token audience mismatch.' });
      }
      const email = info.email.toLowerCase();
      let user = await getOne('SELECT * FROM users WHERE email = $1', [email]);
      if (!user) {
        const id = genId('usr');
        await run(
          `INSERT INTO users (id, name, handle, email, password_hash, role, avatar_url, email_verified, is_verified, status)
           VALUES ($1,$2,$3,$4,$5,'creator',$6,1,1,'active')`,
          [id, info.name || email.split('@')[0], `${email.split('@')[0].slice(0, 18)}_${id.slice(-4)}`, email, hashPassword(genId('oauth')), info.picture || '']
        );
        user = await getOne('SELECT * FROM users WHERE id = $1', [id]);
      }
      res.json(await issueSession(req, user));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/oauth/facebook', async (req, res) => {
    if (!process.env.FACEBOOK_APP_ID) {
      return res.status(501).json({
        error: 'Facebook Login requires FACEBOOK_APP_ID configured on the server. Use Email/Phone + OTP verification in the meantime.',
      });
    }
    try {
      const accessToken = sanitizeText(req.body.accessToken || '', 2000);
      if (!accessToken) return res.status(400).json({ error: 'Facebook access token required.' });
      const verifyRes = await fetch(`https://graph.facebook.com/me?fields=id,name,email,picture&access_token=${encodeURIComponent(accessToken)}`);
      if (!verifyRes.ok) return res.status(401).json({ error: 'Invalid Facebook login token.' });
      const info = await verifyRes.json();
      if (!info.email) return res.status(400).json({ error: 'Facebook account did not share an email address.' });
      const email = info.email.toLowerCase();
      let user = await getOne('SELECT * FROM users WHERE email = $1', [email]);
      if (!user) {
        const id = genId('usr');
        await run(
          `INSERT INTO users (id, name, handle, email, password_hash, role, avatar_url, email_verified, is_verified, status)
           VALUES ($1,$2,$3,$4,$5,'creator',$6,1,1,'active')`,
          [id, info.name || email.split('@')[0], `${email.split('@')[0].slice(0, 18)}_${id.slice(-4)}`, email, hashPassword(genId('oauth')), info.picture?.data?.url || '']
        );
        user = await getOne('SELECT * FROM users WHERE id = $1', [id]);
      }
      res.json(await issueSession(req, user));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/resend-otp', async (req, res) => {
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const user = await getOne('SELECT id FROM users WHERE email = $1', [email]);
    if (!user) return res.json({ sent: true }); // avoid user enumeration
    const code = generateOtpCode();
    await run(
      `INSERT INTO otp_verifications (id, target, purpose, code_hash, expires_at) VALUES ($1,$2,'verify_account',$3,$4)`,
      [genId('otp'), email, sha256(code), new Date(Date.now() + 10 * 60 * 1000).toISOString()]
    );
    res.json({
      sent: true,
      otpHint: process.env.NODE_ENV === 'production' ? undefined : code,
    });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const user = await getOne('SELECT id FROM users WHERE email = $1', [email]);
    if (!user) return res.json({ sent: true, message: 'If an account matches, a reset OTP has been generated.' });
    const code = generateOtpCode();
    await run(
      `INSERT INTO otp_verifications (id, target, purpose, code_hash, expires_at) VALUES ($1,$2,'reset_password',$3,$4)`,
      [genId('otp'), email, sha256(code), new Date(Date.now() + 10 * 60 * 1000).toISOString()]
    );
    res.json({
      sent: true,
      otpHint: process.env.NODE_ENV === 'production' ? undefined : code,
      message: 'Password reset code generated.',
    });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const code = sanitizeText(req.body.code, 10);
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    const otp = await getOne(
      `SELECT * FROM otp_verifications WHERE target = $1 AND purpose = 'reset_password' AND consumed = 0 ORDER BY created_at DESC LIMIT 1`,
      [email]
    );
    if (!otp || sha256(code) !== otp.code_hash || new Date(otp.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Invalid or expired reset OTP.' });
    }
    await run('UPDATE otp_verifications SET consumed = 1 WHERE id = $1', [otp.id]);
    await run('UPDATE users SET password_hash = $1 WHERE email = $2', [hashPassword(newPassword), email]);
    await run('UPDATE user_sessions SET revoked = 1 WHERE user_id IN (SELECT id FROM users WHERE email = $1)', [email]);
    res.json({ reset: true, message: 'Password updated. All previous sessions were signed out.' });
  });

  app.post('/api/auth/logout', requireAuth, async (req, res) => {
    if (req.sessionId) {
      await run('UPDATE user_sessions SET revoked = 1 WHERE id = $1 AND user_id = $2', [req.sessionId, req.user.id]);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, async (req, res) => {
    const sub = await getOne(
      `SELECT s.*, p.name AS plan_name, p.quality FROM user_subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = $1 AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1`,
      [req.user.id]
    );
    res.json({ user: publicUser(req.user), subscription: sub || null });
  });

  app.patch('/api/auth/profile', requireAuth, async (req, res) => {
    const name = sanitizeText(req.body.name || req.user.name, 100);
    const bio = sanitizeText(req.body.bio ?? req.user.bio, 400);
    const phone = sanitizeText(req.body.phone ?? req.user.phone, 30);
    const lang = sanitizeText(req.body.preferredLanguage || req.user.preferred_language, 16);
    const currency = ['INR', 'USD'].includes(req.body.preferredCurrency) ? req.body.preferredCurrency : req.user.preferred_currency;
    const interests = Array.isArray(req.body.interests) ? req.body.interests.slice(0, 12) : safeJson(req.user.interests, []);
    await run(
      `UPDATE users SET name=$1, bio=$2, phone=$3, preferred_language=$4, preferred_currency=$5, interests=$6, updated_at=CURRENT_TIMESTAMP WHERE id=$7`,
      [name, bio, phone, lang, currency, JSON.stringify(interests), req.user.id]
    );
    const updated = await getOne('SELECT * FROM users WHERE id = $1', [req.user.id]);
    res.json({ user: publicUser(updated) });
  });

  app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!verifyPassword(currentPassword, req.user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    await run('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), req.user.id]);
    res.json({ updated: true });
  });

  app.get('/api/auth/sessions', requireAuth, async (req, res) => {
    const sessions = await query(
      `SELECT id, device_label, ip_address, user_agent, revoked, last_active_at, created_at
       FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [req.user.id]
    );
    res.json({ sessions: sessions.map((s) => ({ ...s, isCurrent: s.id === req.sessionId, revoked: Boolean(s.revoked) })) });
  });

  app.delete('/api/auth/sessions/:id', requireAuth, async (req, res) => {
    await run('UPDATE user_sessions SET revoked = 1 WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ revoked: true });
  });

  app.post('/api/auth/mfa/setup', requireAuth, async (req, res) => {
    const secret = generateTotpSecret();
    await run('UPDATE users SET mfa_secret = $1 WHERE id = $2', [secret, req.user.id]);
    res.json({ secret, otpauthUri: buildTotpUri(secret, req.user.email) });
  });

  app.post('/api/auth/mfa/verify', requireAuth, async (req, res) => {
    const user = await getOne('SELECT mfa_secret FROM users WHERE id = $1', [req.user.id]);
    if (!user?.mfa_secret) return res.status(400).json({ error: 'MFA setup not started.' });
    if (!verifyTotpCode(user.mfa_secret, req.body.code)) {
      return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    }
    await run('UPDATE users SET mfa_enabled = 1 WHERE id = $1', [req.user.id]);
    res.json({ mfaEnabled: true });
  });

  app.delete('/api/auth/account', requireAuth, async (req, res) => {
    await run('UPDATE users SET status = $1 WHERE id = $2', ['deactivated', req.user.id]);
    await run('UPDATE user_sessions SET revoked = 1 WHERE user_id = $1', [req.user.id]);
    res.json({ deactivated: true });
  });

  // =========================================================================
  // 3. CONTENT CATALOG, NEXGUARD UPLOAD, REACTIONS, WATCHLIST & REVIEWS
  // =========================================================================
  app.get('/api/content', optionalAuth, async (req, res) => {
    const { category, type, search, sort, kidsSafe, originalOnly, trending, featured, origin } = req.query;
    let sql = `SELECT * FROM content_items WHERE status = 'published' AND visibility = 'public'`;
    const params = [];
    if (origin === 'official' || origin === 'community') {
      params.push(String(origin));
      sql += ` AND content_origin = $${params.length}`;
    }
    if (category && category !== 'all') {
      params.push(String(category));
      sql += ` AND category_slug = $${params.length}`;
    }
    if (type && type !== 'all') {
      params.push(String(type));
      sql += ` AND type = $${params.length}`;
    }
    if (kidsSafe === 'true') {
      sql += ` AND is_kids_safe = 1`;
    }
    if (originalOnly === 'true') {
      sql += ` AND is_original = 1`;
    }
    if (trending === 'true') {
      sql += ` AND is_trending = 1`;
    }
    if (featured === 'true') {
      sql += ` AND is_featured = 1`;
    }
    if (search) {
      params.push(`%${String(search).toLowerCase()}%`);
      sql += ` AND (LOWER(title) LIKE $${params.length} OR LOWER(description) LIKE $${params.length} OR LOWER(creator_name) LIKE $${params.length})`;
    }
    if (sort === 'views') sql += ' ORDER BY views_count DESC';
    else if (sort === 'likes') sql += ' ORDER BY likes_count DESC';
    else if (sort === 'rating') sql += ' ORDER BY rating_avg DESC';
    else sql += ' ORDER BY is_featured DESC, created_at DESC';

    const rows = await query(sql, params);
    res.json({ items: rows.map(formatContent) });
  });

  app.get('/api/content/:id', optionalAuth, async (req, res) => {
    const item = await getOne('SELECT * FROM content_items WHERE id = $1', [req.params.id]);
    if (!item || (item.status !== 'published' && (!req.user || !hasPermission(req.user.role, 'content:moderate')))) {
      return res.status(404).json({ error: 'Content not found.' });
    }
    const comments = await query('SELECT * FROM comments WHERE content_id = $1 ORDER BY created_at DESC', [item.id]);
    const reviews = await query('SELECT * FROM reviews WHERE content_id = $1 ORDER BY created_at DESC', [item.id]);
    res.json({ item: formatContent(item), comments, reviews });
  });

  app.post('/api/content/upload', requireAuth, upload.single('media'), async (req, res) => {
    try {
      const title = sanitizeText(req.body.title, 180);
      const description = sanitizeText(req.body.description, 1500);
      const type = ['movie', 'series', 'sports', 'cartoon', 'video', 'short', 'live'].includes(req.body.type)
        ? req.body.type
        : 'video';
      const categorySlug = sanitizeText(req.body.categorySlug || (type === 'short' ? 'shorts' : 'creators'), 60);
      const declaredOriginal = req.body.nexguardDeclared === 'true' || req.body.nexguardDeclared === true || req.body.nexguardDeclared === 'on';

      if (!title) return res.status(400).json({ error: 'Title is required.' });
      if (!req.user.email_verified && !req.user.phone_verified && req.user.role !== 'super_admin') {
        return res.status(403).json({ error: 'Please verify your account via OTP before uploading content.' });
      }
      if (!declaredOriginal) {
        return res.status(400).json({ error: 'NexGuard™ Originality Declaration is required to prevent piracy.' });
      }

      let mediaUrl = sanitizeText(req.body.mediaUrl || '', 500);
      let thumbUrl = sanitizeText(req.body.thumbnailUrl || '', 500);
      let contentHash = sha256(`${title.toLowerCase()}:${description.toLowerCase()}`);

      if (req.file) {
        const fileBuf = fs.readFileSync(req.file.path);
        contentHash = sha256(fileBuf);
      }

      // Run NexGuard™ Automated Copyright Detector BEFORE saving/publishing
      const [existingHashes, refFingerprints] = await Promise.all([
        query('SELECT id, title, creator_name, content_hash FROM content_items WHERE content_hash != $1', ['']),
        query('SELECT * FROM copyright_fingerprints'),
      ]);
      const detection = analyzeUploadRisk({
        title,
        description,
        filename: req.file?.originalname || '',
        contentHash,
        existingHashes,
        referenceFingerprints: refFingerprints,
      });

      if (detection.action === 'block') {
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(409).json({
          error: `NexGuard™ Copyright Detector blocked this upload (risk ${detection.score}/100): ${detection.reasons.join('; ')}.`,
          detection,
        });
      }

      if (req.file) {
        const stored = await storeUploadedFile(req.file);
        mediaUrl = stored.url;
        if (req.file.mimetype.startsWith('image/') && !thumbUrl) thumbUrl = mediaUrl;
      }

      if (!mediaUrl) mediaUrl = type === 'short' ? 'assets/videos/reel-neon.mp4' : 'assets/videos/creator-doc.mp4';
      if (!thumbUrl) thumbUrl = type === 'short' ? 'assets/images/reel-neon.jpg' : 'assets/images/creator-doc.jpg';

      const id = genId('cnt');
      const isOfficialStaff = ['admin', 'super_admin'].includes(req.user.role);
      const requestedOfficial = req.body.contentOrigin === 'official';
      const contentOrigin = (isOfficialStaff && requestedOfficial) ? 'official' : 'community';

      // Auto-hold in pending queue whenever detector raises a claim_review warning!
      const autoApprove = detection.action === 'allow' && (req.user.is_verified || isOfficialStaff);
      const status = autoApprove ? 'published' : 'pending';

      await run(
        `INSERT INTO content_items (
          id, title, description, type, category_slug, subcategory, tags,
          thumbnail_url, media_url, duration_label, language, is_kids_safe,
          is_original, status, visibility, creator_id, creator_name,
          content_origin, risk_score, nexguard_license, content_hash
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1,$13,'public',$14,$15,$16,$17,$18,$19)`,
        [
          id, title, description || 'Original creator upload on NexOra Global.',
          type, categorySlug, sanitizeText(req.body.subcategory || 'Original', 60),
          JSON.stringify(String(req.body.tags || 'original,creator').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8)),
          thumbUrl, mediaUrl, sanitizeText(req.body.durationLabel || '00:30', 24),
          sanitizeText(req.body.language || 'English', 32),
          req.body.isKidsSafe === 'true' || req.body.isKidsSafe === true ? 1 : 0,
          status, req.user.id, req.user.name,
          contentOrigin, detection.score,
          contentOrigin === 'official' ? 'NexOra™ Official Studio Release' : 'NexGuard™ Creator Original License',
          contentHash,
        ]
      );

      let claimCreated = null;
      if (detection.action === 'claim_review') {
        const claimId = genId('clm');
        await run(
          `INSERT INTO copyright_claims (id, content_id, creator_id, claimant_name, claim_type, reason, risk_score, revenue_policy, status)
           VALUES ($1,$2,$3,$4,'auto_detector',$5,$6,'hold','active')`,
          [claimId, id, req.user.id, detection.matchedOwner || 'NexGuard™ Auto Detector', detection.reasons.join('; '), detection.score]
        );
        claimCreated = { id: claimId, riskScore: detection.score, reasons: detection.reasons };
      }

      const created = await getOne('SELECT * FROM content_items WHERE id = $1', [id]);
      res.status(201).json({
        item: formatContent(created),
        moderationStatus: status,
        detection,
        claimCreated,
        message: claimCreated
          ? `Held for NexGuard™ Claim Review (risk ${detection.score}/100). Revenue paused until cleared.`
          : (status === 'published'
            ? `Published live to ${contentOrigin === 'official' ? 'Official Originals' : 'Community'} with NexGuard™ Shield!`
            : 'Submitted! Waiting in Admin CMS moderation queue for approval.'),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/content/:id/view', optionalAuth, async (req, res) => {
    await run('UPDATE content_items SET views_count = views_count + 1 WHERE id = $1', [req.params.id]);
    if (req.user) {
      const existing = await getOne(
        'SELECT id FROM watchlist_and_history WHERE user_id = $1 AND content_id = $2 AND kind = $3',
        [req.user.id, req.params.id, 'history']
      );
      if (existing) {
        await run('UPDATE watchlist_and_history SET updated_at = CURRENT_TIMESTAMP, progress_sec = $1 WHERE id = $2', [
          Number(req.body.progressSec || 0), existing.id,
        ]);
      } else {
        await run(
          'INSERT INTO watchlist_and_history (id, user_id, content_id, kind, progress_sec) VALUES ($1,$2,$3,$4,$5)',
          [genId('wh'), req.user.id, req.params.id, 'history', Number(req.body.progressSec || 0)]
        );
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/content/:id/react', requireAuth, async (req, res) => {
    const reaction = req.body.reaction === 'dislike' ? 'dislike' : 'like';
    const prev = await getOne(
      'SELECT reaction FROM content_reactions WHERE user_id = $1 AND content_id = $2',
      [req.user.id, req.params.id]
    );
    if (prev && prev.reaction === reaction) {
      await run('DELETE FROM content_reactions WHERE user_id = $1 AND content_id = $2', [req.user.id, req.params.id]);
      const col = reaction === 'like' ? 'likes_count' : 'dislikes_count';
      await run(`UPDATE content_items SET ${col} = CASE WHEN ${col} > 0 THEN ${col} - 1 ELSE 0 END WHERE id = $1`, [req.params.id]);
    } else {
      if (prev) {
        const oldCol = prev.reaction === 'like' ? 'likes_count' : 'dislikes_count';
        await run(`UPDATE content_items SET ${oldCol} = CASE WHEN ${oldCol} > 0 THEN ${oldCol} - 1 ELSE 0 END WHERE id = $1`, [req.params.id]);
        await run('UPDATE content_reactions SET reaction = $1 WHERE user_id = $2 AND content_id = $3', [reaction, req.user.id, req.params.id]);
      } else {
        await run('INSERT INTO content_reactions (user_id, content_id, reaction) VALUES ($1,$2,$3)', [req.user.id, req.params.id, reaction]);
      }
      const newCol = reaction === 'like' ? 'likes_count' : 'dislikes_count';
      await run(`UPDATE content_items SET ${newCol} = ${newCol} + 1 WHERE id = $1`, [req.params.id]);
    }
    const item = await getOne('SELECT likes_count, dislikes_count FROM content_items WHERE id = $1', [req.params.id]);
    res.json({ likesCount: Number(item?.likes_count || 0), dislikesCount: Number(item?.dislikes_count || 0) });
  });

  app.get('/api/content/:id/comments', async (req, res) => {
    const rows = await query('SELECT * FROM comments WHERE content_id = $1 ORDER BY created_at DESC', [req.params.id]);
    res.json({ comments: rows });
  });

  app.post('/api/content/:id/comments', requireAuth, async (req, res) => {
    const body = sanitizeText(req.body.body, 800);
    if (!body) return res.status(400).json({ error: 'Comment cannot be empty.' });
    const id = genId('cmt');
    const isSpam = /(free\s*hack|crack\s*apk|pirated\s*download)/i.test(body);
    await run(
      `INSERT INTO comments (id, content_id, user_id, author_name, parent_id, body, is_flagged)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, req.params.id, req.user.id, req.user.name, req.body.parentId || null, body, isSpam ? 1 : 0]
    );
    const created = await getOne('SELECT * FROM comments WHERE id = $1', [id]);
    res.status(201).json({ comment: created, flaggedForReview: isSpam });
  });

  app.post('/api/content/:id/review', requireAuth, async (req, res) => {
    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body.rating || 5))));
    const reviewText = sanitizeText(req.body.reviewText || '', 600);
    await run(
      `INSERT INTO reviews (id, content_id, user_id, author_name, rating, review_text) VALUES ($1,$2,$3,$4,$5,$6)`,
      [genId('rev'), req.params.id, req.user.id, req.user.name, rating, reviewText]
    );
    const stats = await getOne('SELECT AVG(rating) AS avg_r, COUNT(*) AS cnt FROM reviews WHERE content_id = $1', [req.params.id]);
    await run('UPDATE content_items SET rating_avg = $1, rating_count = $2 WHERE id = $3', [
      Number(Number(stats?.avg_r || rating).toFixed(2)),
      Number(stats?.cnt || 1),
      req.params.id,
    ]);
    res.status(201).json({ ratingAvg: Number(Number(stats?.avg_r || rating).toFixed(2)), ratingCount: Number(stats?.cnt || 1) });
  });

  app.get('/api/watchlist', requireAuth, async (req, res) => {
    const rows = await query(
      `SELECT c.*, w.kind, w.progress_sec, w.updated_at AS saved_at FROM watchlist_and_history w
       JOIN content_items c ON c.id = w.content_id
       WHERE w.user_id = $1 AND w.kind = 'watchlist' ORDER BY w.updated_at DESC`,
      [req.user.id]
    );
    res.json({ items: rows.map(formatContent) });
  });

  app.post('/api/watchlist/:contentId', requireAuth, async (req, res) => {
    const existing = await getOne(
      'SELECT id FROM watchlist_and_history WHERE user_id = $1 AND content_id = $2 AND kind = $3',
      [req.user.id, req.params.contentId, 'watchlist']
    );
    if (existing) {
      await run('DELETE FROM watchlist_and_history WHERE id = $1', [existing.id]);
      return res.json({ saved: false });
    }
    await run(
      'INSERT INTO watchlist_and_history (id, user_id, content_id, kind) VALUES ($1,$2,$3,$4)',
      [genId('wh'), req.user.id, req.params.contentId, 'watchlist']
    );
    res.json({ saved: true });
  });

  app.get('/api/history', requireAuth, async (req, res) => {
    const rows = await query(
      `SELECT c.*, w.progress_sec, w.updated_at AS watched_at FROM watchlist_and_history w
       JOIN content_items c ON c.id = w.content_id
       WHERE w.user_id = $1 AND w.kind = 'history' ORDER BY w.updated_at DESC LIMIT 30`,
      [req.user.id]
    );
    res.json({ items: rows.map(formatContent) });
  });

  app.get('/api/creators', async (_req, res) => {
    const rows = await query(
      `SELECT id, name, handle, bio, avatar_url, is_verified, department FROM users WHERE role IN ('creator','admin','super_admin') AND status = 'active' ORDER BY is_verified DESC`
    );
    res.json({ creators: rows });
  });

  app.post('/api/creators/:id/follow', requireAuth, async (req, res) => {
    const existing = await getOne(
      'SELECT follower_id FROM user_follows WHERE follower_id = $1 AND creator_id = $2',
      [req.user.id, req.params.id]
    );
    if (existing) {
      await run('DELETE FROM user_follows WHERE follower_id = $1 AND creator_id = $2', [req.user.id, req.params.id]);
      return res.json({ following: false });
    }
    await run('INSERT INTO user_follows (follower_id, creator_id) VALUES ($1,$2)', [req.user.id, req.params.id]);
    res.json({ following: true });
  });

  // =========================================================================
  // 4. SOCIAL FEED, 24H STORIES & DIRECT MESSAGES
  // =========================================================================
  app.get('/api/social/posts', async (_req, res) => {
    const rows = await query('SELECT * FROM social_posts ORDER BY created_at DESC LIMIT 50');
    res.json({
      posts: rows.map((r) => ({
        ...r,
        hashtags: typeof r.hashtags === 'string' ? safeJson(r.hashtags, []) : (r.hashtags || []),
        nexguardVerified: Boolean(r.nexguard_verified),
      })),
    });
  });

  app.post('/api/social/posts', requireAuth, async (req, res) => {
    const caption = sanitizeText(req.body.caption, 800);
    if (!caption) return res.status(400).json({ error: 'Caption is required.' });
    const id = genId('pst');
    const tags = (caption.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) => t.slice(1)).slice(0, 6);
    await run(
      `INSERT INTO social_posts (id, user_id, author_name, author_handle, caption, media_url, media_type, hashtags, nexguard_verified)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1)`,
      [id, req.user.id, req.user.name, req.user.handle, caption, sanitizeText(req.body.mediaUrl || '', 500), req.body.mediaType || 'image', JSON.stringify(tags)]
    );
    const post = await getOne('SELECT * FROM social_posts WHERE id = $1', [id]);
    res.status(201).json({ post: { ...post, hashtags: tags, nexguardVerified: true } });
  });

  app.post('/api/social/posts/:id/like', requireAuth, async (req, res) => {
    await run('UPDATE social_posts SET likes_count = likes_count + 1 WHERE id = $1', [req.params.id]);
    const row = await getOne('SELECT likes_count FROM social_posts WHERE id = $1', [req.params.id]);
    res.json({ likesCount: Number(row?.likes_count || 0) });
  });

  app.get('/api/social/stories', async (_req, res) => {
    const rows = await query('SELECT * FROM social_stories ORDER BY created_at DESC LIMIT 20');
    res.json({ stories: rows });
  });

  app.get('/api/messages/:peerId', requireAuth, async (req, res) => {
    const roomKey = [req.user.id, req.params.peerId].sort().join('::');
    const rows = await query('SELECT * FROM direct_messages WHERE room_key = $1 ORDER BY created_at ASC LIMIT 100', [roomKey]);
    res.json({ messages: rows, roomKey });
  });

  app.post('/api/messages/:peerId', requireAuth, async (req, res) => {
    const body = sanitizeText(req.body.body, 1000);
    if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
    const roomKey = [req.user.id, req.params.peerId].sort().join('::');
    const id = genId('dm');
    await run(
      'INSERT INTO direct_messages (id, sender_id, receiver_id, room_key, body) VALUES ($1,$2,$3,$4,$5)',
      [id, req.user.id, req.params.peerId, roomKey, body]
    );
    const msg = await getOne('SELECT * FROM direct_messages WHERE id = $1', [id]);
    io.to(`dm:${roomKey}`).emit('dm:message', msg);
    res.status(201).json({ message: msg });
  });

  // =========================================================================
  // 5. LIVE STREAMS & ORGANIZED SHOWS / TICKET PASSES
  // =========================================================================
  app.get('/api/live', async (_req, res) => {
    const rows = await query(`SELECT * FROM live_streams WHERE status = 'live' ORDER BY viewers_count DESC`);
    res.json({
      streams: rows.map((r) => ({
        ...r,
        cameraAngles: typeof r.camera_angles === 'string' ? safeJson(r.camera_angles, []) : (r.camera_angles || []),
      })),
    });
  });

  app.post('/api/live/start', requireAuth, async (req, res) => {
    const title = sanitizeText(req.body.title, 160);
    if (!title) return res.status(400).json({ error: 'Stream title is required.' });
    const id = genId('live');
    await run(
      `INSERT INTO live_streams (id, title, host_id, host_name, category_slug, thumbnail_url, playback_url, camera_angles, status, viewers_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'live',1)`,
      [
        id, title, req.user.id, req.user.name,
        sanitizeText(req.body.categorySlug || 'live-shows', 60),
        'assets/images/live-concert.jpg', 'assets/videos/live-concert.mp4',
        JSON.stringify(['Host Camera', 'Interactive Stage']),
      ]
    );
    const stream = await getOne('SELECT * FROM live_streams WHERE id = $1', [id]);
    io.emit('live:started', stream);
    res.status(201).json({ stream });
  });

  app.post('/api/live/:id/end', requireAuth, async (req, res) => {
    await run(`UPDATE live_streams SET status = 'ended', ended_at = CURRENT_TIMESTAMP WHERE id = $1 AND host_id = $2`, [
      req.params.id, req.user.id,
    ]);
    io.to(`live:${req.params.id}`).emit('live:ended', { id: req.params.id });
    res.json({ ended: true });
  });

  app.get('/api/shows', async (_req, res) => {
    const rows = await query('SELECT * FROM organized_shows ORDER BY scheduled_at ASC');
    res.json({ shows: rows });
  });

  app.post('/api/shows', requireAuth, async (req, res) => {
    const title = sanitizeText(req.body.title, 160);
    const venue = sanitizeText(req.body.venue || 'Global Virtual Arena', 160);
    if (!title) return res.status(400).json({ error: 'Show title is required.' });
    const id = genId('shw');
    const scheduledAt = req.body.scheduledAt ? new Date(req.body.scheduledAt).toISOString() : new Date(Date.now() + 86400000 * 3).toISOString();
    await run(
      `INSERT INTO organized_shows (id, title, description, category, host_id, host_name, venue, banner_url, scheduled_at, price_inr, price_usd, capacity, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'upcoming')`,
      [
        id, title, sanitizeText(req.body.description || 'Original live show hosted on NexOra Global.', 600),
        sanitizeText(req.body.category || 'Watch Party', 40), req.user.id, req.user.name, venue,
        sanitizeText(req.body.bannerUrl || 'assets/images/live-concert.jpg', 300),
        scheduledAt, Math.max(0, Number(req.body.priceInr || 0)), Math.max(0, Number(req.body.priceUsd || 0)),
        Math.max(10, Number(req.body.capacity || 200)),
      ]
    );
    const show = await getOne('SELECT * FROM organized_shows WHERE id = $1', [id]);
    res.status(201).json({ show });
  });

  app.post('/api/shows/:id/book', requireAuth, async (req, res) => {
    const show = await getOne('SELECT * FROM organized_shows WHERE id = $1', [req.params.id]);
    if (!show) return res.status(404).json({ error: 'Show not found.' });
    const qty = Math.max(1, Math.min(10, Number(req.body.quantity || 1)));
    if (Number(show.sold_count) + qty > Number(show.capacity)) {
      return res.status(400).json({ error: 'Not enough tickets remaining.' });
    }
    const currency = req.body.currency === 'USD' ? 'USD' : 'INR';
    const unit = currency === 'USD' ? Number(show.price_usd) : Number(show.price_inr);
    const amountPaid = Number((unit * qty).toFixed(2));
    const passCode = generateTicketPassCode();
    const ticketId = genId('tkt');
    await run(
      `INSERT INTO show_tickets (id, show_id, user_id, pass_code, quantity, amount_paid, currency, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'confirmed')`,
      [ticketId, show.id, req.user.id, passCode, qty, amountPaid, currency]
    );
    await run('UPDATE organized_shows SET sold_count = sold_count + $1 WHERE id = $2', [qty, show.id]);
    const invoice = `INV-${Date.now().toString(36).toUpperCase()}`;
    await run(
      `INSERT INTO transactions (id, user_id, kind, reference_id, amount, currency, gateway, status, invoice_number)
       VALUES ($1,$2,'ticket',$3,$4,$5,'test_checkout','paid',$6)`,
      [genId('txn'), req.user.id, ticketId, amountPaid, currency, invoice]
    );
    res.status(201).json({
      ticket: { id: ticketId, showTitle: show.title, venue: show.venue, scheduledAt: show.scheduled_at, passCode, quantity: qty, amountPaid, currency, qrSvg: generatePassSvg(passCode) },
      invoiceNumber: invoice,
    });
  });

  app.get('/api/shows/my-tickets', requireAuth, async (req, res) => {
    const rows = await query(
      `SELECT t.*, s.title AS show_title, s.venue, s.scheduled_at FROM show_tickets t
       JOIN organized_shows s ON s.id = t.show_id WHERE t.user_id = $1 ORDER BY t.created_at DESC`,
      [req.user.id]
    );
    res.json({ tickets: rows.map((r) => ({ ...r, qrSvg: generatePassSvg(r.pass_code) })) });
  });

  // =========================================================================
  // 6. PAYMENTS, PLANS, COUPONS, NOTIFICATIONS, REPORTS & SUPPORT
  // =========================================================================
  app.get('/api/plans', async (_req, res) => {
    const rows = await query('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price_inr ASC');
    res.json({
      plans: rows.map((p) => ({
        ...p,
        perks: typeof p.perks === 'string' ? safeJson(p.perks, []) : (p.perks || []),
      })),
    });
  });

  app.post('/api/payments/coupon/validate', async (req, res) => {
    const code = sanitizeText(req.body.code, 40).toUpperCase();
    const coupon = await getOne('SELECT * FROM coupons WHERE code = $1 AND is_active = 1', [code]);
    if (!coupon || Number(coupon.used_count) >= Number(coupon.max_uses)) {
      return res.status(404).json({ valid: false, error: 'Coupon invalid or expired.' });
    }
    res.json({ valid: true, code: coupon.code, discountPercent: Number(coupon.discount_percent) });
  });

  function isValidLuhn(numStr) {
    const digits = String(numStr || '').replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) return false;
    let sum = 0;
    let alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = parseInt(digits[i], 10);
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function validatePaymentInput(method, details = {}, total = 0) {
    if (total <= 0) return { ok: true, ref: 'FREE-PLAN' };
    if (method === 'upi') {
      const upiId = sanitizeText(details.upiId || '', 80);
      if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
        return { ok: false, error: 'Enter a valid UPI ID (e.g. name@okaxis, name@ybl, name@paytm).' };
      }
      return { ok: true, ref: `UPI:${upiId}` };
    }
    if (method === 'card') {
      const digits = String(details.cardNumber || '').replace(/\D/g, '');
      const expiry = String(details.expiry || '').trim();
      const cvv = String(details.cvv || '').trim();
      const holder = sanitizeText(details.holderName || '', 80);
      if (!holder) return { ok: false, error: 'Enter cardholder name.' };
      if (!isValidLuhn(digits)) return { ok: false, error: 'Enter a valid card number.' };
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) return { ok: false, error: 'Enter valid expiry (MM/YY).' };
      if (!/^\d{3,4}$/.test(cvv)) return { ok: false, error: 'Enter valid 3 or 4 digit CVV.' };
      // NEVER store raw card number or CVV — only masked last4!
      return { ok: true, ref: `CARD:****${digits.slice(-4)}` };
    }
    if (method === 'netbanking') {
      const bank = sanitizeText(details.bank || '', 40);
      if (!bank) return { ok: false, error: 'Select a bank for NetBanking.' };
      return { ok: true, ref: `NB:${bank}` };
    }
    if (method === 'wallet') {
      const wallet = sanitizeText(details.wallet || '', 40);
      if (!wallet) return { ok: false, error: 'Select a wallet provider.' };
      return { ok: true, ref: `WALLET:${wallet}` };
    }
    if (method === 'international') {
      return { ok: true, ref: 'INTL:SANDBOX_PAY' };
    }
    return { ok: false, error: 'Select a valid payment method (UPI, Card, NetBanking, Wallet, or International).' };
  }

  app.post('/api/payments/checkout/initiate', requireAuth, async (req, res) => {
    const plan = await getOne('SELECT * FROM subscription_plans WHERE id = $1 AND is_active = 1', [req.body.planId]);
    if (!plan) return res.status(404).json({ error: 'Plan not found.' });
    const currency = req.body.currency === 'USD' ? 'USD' : 'INR';
    const subtotal = currency === 'USD' ? Number(plan.price_usd) : Number(plan.price_inr);
    let discount = 0;
    let appliedCode = '';
    if (req.body.couponCode) {
      const code = sanitizeText(req.body.couponCode, 40).toUpperCase();
      const coupon = await getOne('SELECT * FROM coupons WHERE code = $1 AND is_active = 1', [code]);
      if (!coupon || Number(coupon.used_count) >= Number(coupon.max_uses)) {
        return res.status(400).json({ error: 'Invalid or expired promo coupon.' });
      }
      discount = Number((subtotal * (Number(coupon.discount_percent) / 100)).toFixed(2));
      appliedCode = coupon.code;
    }
    const taxable = Math.max(0, Number((subtotal - discount).toFixed(2)));
    const tax = currency === 'INR' && taxable > 0 ? Number((taxable * 0.18).toFixed(2)) : 0; // 18% GST in India
    const total = Number((taxable + tax).toFixed(2));
    const intentId = genId('pay');
    await run(
      `INSERT INTO payment_intents (id, user_id, kind, reference_id, subtotal, discount, tax, total, currency, coupon_code, status)
       VALUES ($1,$2,'subscription',$3,$4,$5,$6,$7,$8,$9,'pending')`,
      [intentId, req.user.id, plan.id, subtotal, discount, tax, total, currency, appliedCode]
    );
    const liveGateway = Boolean(
      (currency === 'INR' && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) ||
      (currency === 'USD' && process.env.STRIPE_SECRET_KEY)
    );
    res.status(201).json({
      intentId,
      planName: plan.name,
      currency,
      subtotal,
      discount,
      tax,
      total,
      couponApplied: appliedCode || null,
      sandboxMode: !liveGateway,
      methods: ['upi', 'card', 'netbanking', 'wallet', 'international'],
    });
  });

  app.post('/api/payments/checkout/confirm', requireAuth, async (req, res) => {
    const intent = await getOne('SELECT * FROM payment_intents WHERE id = $1 AND user_id = $2', [req.body.intentId, req.user.id]);
    if (!intent) return res.status(404).json({ error: 'Checkout session not found.' });
    if (intent.status === 'confirmed') return res.status(409).json({ error: 'Payment already completed.' });
    const method = sanitizeText(req.body.paymentMethod || '', 32).toLowerCase();
    const check = validatePaymentInput(method, req.body.paymentDetails || {}, Number(intent.total));
    if (!check.ok) return res.status(400).json({ error: check.error });

    const plan = await getOne('SELECT * FROM subscription_plans WHERE id = $1', [intent.reference_id]);
    if (!plan) return res.status(404).json({ error: 'Plan missing.' });

    if (intent.coupon_code) {
      await run('UPDATE coupons SET used_count = used_count + 1 WHERE code = $1', [intent.coupon_code]);
    }
    await run(
      `UPDATE payment_intents SET payment_method=$1, payment_ref=$2, status='confirmed', updated_at=CURRENT_TIMESTAMP WHERE id=$3`,
      [method || 'free', check.ref, intent.id]
    );

    const subId = genId('sub');
    const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
    await run(`UPDATE user_subscriptions SET status = 'cancelled' WHERE user_id = $1 AND status = 'active'`, [req.user.id]);
    await run(
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status, auto_renew, expires_at) VALUES ($1,$2,$3,'active',1,$4)`,
      [subId, req.user.id, plan.id, expiresAt]
    );
    const invoice = `INV-${Date.now().toString(36).toUpperCase()}`;
    const gateway = process.env.RAZORPAY_KEY_ID && intent.currency === 'INR'
      ? 'razorpay'
      : (process.env.STRIPE_SECRET_KEY && intent.currency === 'USD' ? 'stripe' : `sandbox_${method || 'free'}`);
    await run(
      `INSERT INTO transactions (id, user_id, kind, reference_id, amount, currency, coupon_code, gateway, status, invoice_number)
       VALUES ($1,$2,'subscription',$3,$4,$5,$6,$7,'paid',$8)`,
      [genId('txn'), req.user.id, subId, intent.total, intent.currency, intent.coupon_code, gateway, invoice]
    );
    res.status(201).json({
      subscription: { id: subId, planId: plan.id, planName: plan.name, quality: plan.quality, expiresAt },
      amountCharged: Number(intent.total),
      tax: Number(intent.tax),
      discount: Number(intent.discount),
      currency: intent.currency,
      paymentMethod: method || 'free',
      paymentRef: check.ref,
      couponApplied: intent.coupon_code || null,
      invoiceNumber: invoice,
      sandboxMode: gateway.startsWith('sandbox_'),
    });
  });

  // Backwards-compatible guard: never allow silent unpaid subscribe without explicit paymentMethod!
  app.post('/api/payments/subscribe', requireAuth, async (req, res) => {
    if (!req.body.paymentMethod) {
      return res.status(400).json({ error: 'Use checkout flow and select a payment method (UPI, Card, NetBanking, or Wallet).' });
    }
    const plan = await getOne('SELECT * FROM subscription_plans WHERE id = $1 AND is_active = 1', [req.body.planId]);
    if (!plan) return res.status(404).json({ error: 'Plan not found.' });
    const currency = req.body.currency === 'USD' ? 'USD' : 'INR';
    let amount = currency === 'USD' ? Number(plan.price_usd) : Number(plan.price_inr);
    let appliedCode = '';
    if (req.body.couponCode) {
      const code = sanitizeText(req.body.couponCode, 40).toUpperCase();
      const coupon = await getOne('SELECT * FROM coupons WHERE code = $1 AND is_active = 1', [code]);
      if (coupon && Number(coupon.used_count) < Number(coupon.max_uses)) {
        amount = Number((amount * (1 - Number(coupon.discount_percent) / 100)).toFixed(2));
        appliedCode = coupon.code;
        await run('UPDATE coupons SET used_count = used_count + 1 WHERE id = $1', [coupon.id]);
      }
    }
    const check = validatePaymentInput(req.body.paymentMethod, req.body.paymentDetails || {}, amount);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const subId = genId('sub');
    const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
    await run(`UPDATE user_subscriptions SET status = 'cancelled' WHERE user_id = $1 AND status = 'active'`, [req.user.id]);
    await run(
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status, auto_renew, expires_at) VALUES ($1,$2,$3,'active',1,$4)`,
      [subId, req.user.id, plan.id, expiresAt]
    );
    const invoice = `INV-${Date.now().toString(36).toUpperCase()}`;
    await run(
      `INSERT INTO transactions (id, user_id, kind, reference_id, amount, currency, coupon_code, gateway, status, invoice_number)
       VALUES ($1,$2,'subscription',$3,$4,$5,$6,$7,'paid',$8)`,
      [genId('txn'), req.user.id, subId, amount, currency, appliedCode, `sandbox_${req.body.paymentMethod}`, invoice]
    );
    res.status(201).json({
      subscription: { id: subId, planId: plan.id, planName: plan.name, quality: plan.quality, expiresAt },
      amountCharged: amount,
      currency,
      paymentMethod: req.body.paymentMethod,
      couponApplied: appliedCode || null,
      invoiceNumber: invoice,
    });
  });

  // =========================================================================
  // 6B. CREATOR MONETIZATION, PARTNER POLICY, PAYOUTS & PLAYLISTS
  // =========================================================================
  const MONETIZATION_POLICY = {
    programName: 'NexOra Partner Program (NPP)',
    version: '1.0',
    tiers: [
      {
        id: 'tier1',
        name: 'Tier 1 — Fan Funding & Live Events',
        requirements: { followers: 500, originalUploads: 3, maxActiveStrikes: 0 },
        benefits: ['Live Stream Super Chat & Gifts (70% creator share)', 'Ticketed Live Shows & Watch Parties (70% creator share)', 'Channel Memberships & Tip Jar'],
      },
      {
        id: 'tier2',
        name: 'Tier 2 — Full Ad Revenue Share',
        requirements: { followers: 1000, watchHours: 4000, altShortsViews: 100000, maxActiveStrikes: 0, kycRequired: true },
        benefits: ['55% Creator / 45% Platform on Long-Form Video Ads (est. ₹45–₹120 RPM)', '45% Creator Pool on Vertical Shorts Ads (est. ₹4–₹12 RPM)', 'All Tier 1 benefits + Verified Partner Badge + Priority Admin Review'],
      },
    ],
    payoutRules: {
      minimumThresholdInr: 1000,
      minimumThresholdUsd: 15,
      cycle: 'Monthly (Net-15: settled between the 15th and 21st of the following month)',
      methods: ['UPI (India instant bank settlement)', 'Bank Transfer (NEFT / IMPS / RTGS)', 'PayPal / Stripe Connect (International)'],
      taxNote: 'Creators must complete KYC (name & tax ID/PAN) before withdrawal. Applicable TDS/withholding taxes are deducted per local law.',
    },
    strictRules: [
      '100% original or properly licensed content only — pirated clips, movie re-uploads, and uncredited TV/sports broadcasts are strictly ineligible.',
      'Reused/spam/AI-slop mass uploads without original creative value do not qualify for ad revenue.',
      '3-Strike Copyright Policy: 1st strike = warning & 30-day review; 2nd strike = monetization paused; 3rd strike = permanent Partner Program removal & channel suspension.',
      'Artificial views, click-farms, or self-watching bots trigger immediate clawback and ban.',
    ],
  };

  app.get('/api/monetization/policy', (_req, res) => {
    res.json({ policy: MONETIZATION_POLICY });
  });

  app.get('/api/monetization/dashboard', requireAuth, async (req, res) => {
    const [uploads, followers, appRow, strikes, payouts] = await Promise.all([
      query('SELECT id, type, views_count, likes_count, status FROM content_items WHERE creator_id = $1', [req.user.id]),
      getOne('SELECT COUNT(*) AS c FROM user_follows WHERE creator_id = $1', [req.user.id]),
      getOne('SELECT * FROM monetization_applications WHERE user_id = $1', [req.user.id]),
      query(`SELECT * FROM copyright_strikes WHERE user_id = $1 AND status = 'active'`, [req.user.id]),
      query('SELECT * FROM payout_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [req.user.id]),
    ]);
    const longViews = uploads.filter((u) => u.type !== 'short').reduce((s, u) => s + Number(u.views_count || 0), 0);
    const shortViews = uploads.filter((u) => u.type === 'short').reduce((s, u) => s + Number(u.views_count || 0), 0);
    const estWatchHours = Number(((longViews * 3.2) / 60).toFixed(1));
    const estLongRev = Number(((longViews / 1000) * 62).toFixed(2));
    const estShortRev = Number(((shortViews / 1000) * 6).toFixed(2));
    const totalPendingPayout = payouts.filter((p) => p.status !== 'rejected').reduce((s, p) => s + Number(p.amount || 0), 0);
    const availableBalanceInr = Math.max(0, Number((Number(req.user.wallet_balance_inr || 0) + estLongRev + estShortRev - totalPendingPayout).toFixed(2)));
    res.json({
      stats: {
        followers: Number(followers?.c || 0),
        originalUploads: uploads.length,
        longViews,
        shortViews,
        estWatchHours,
        activeStrikes: strikes.length,
        estLongRevInr: estLongRev,
        estShortRevInr: estShortRev,
        availableBalanceInr,
      },
      application: appRow || null,
      strikes,
      payouts,
      policy: MONETIZATION_POLICY,
    });
  });

  app.post('/api/monetization/apply', requireAuth, async (req, res) => {
    const kycName = sanitizeText(req.body.kycName, 120);
    const panRaw = sanitizeText(req.body.kycPan || '', 20).toUpperCase();
    const payoutMethod = ['upi', 'bank', 'paypal'].includes(req.body.payoutMethod) ? req.body.payoutMethod : 'upi';
    const payoutDest = sanitizeText(req.body.payoutDestination, 160);
    const tier = req.body.tier === 'tier2' ? 'tier2' : 'tier1';
    if (!kycName || !payoutDest) {
      return res.status(400).json({ error: 'Legal KYC name and payout destination (UPI/Bank/PayPal) are required.' });
    }
    const id = genId('mpp');
    await run(
      `INSERT INTO monetization_applications (id, user_id, tier, status, kyc_name, kyc_pan_last4, payout_method, payout_destination)
       VALUES ($1,$2,$3,'pending',$4,$5,$6,$7)
       ON CONFLICT (user_id) DO UPDATE SET tier=excluded.tier, status='pending', kyc_name=excluded.kyc_name,
       kyc_pan_last4=excluded.kyc_pan_last4, payout_method=excluded.payout_method, payout_destination=excluded.payout_destination, updated_at=CURRENT_TIMESTAMP`,
      [id, req.user.id, tier, kycName, panRaw.slice(-4), payoutMethod, payoutDest]
    );
    const appRow = await getOne('SELECT * FROM monetization_applications WHERE user_id = $1', [req.user.id]);
    res.status(201).json({ application: appRow, message: 'Partner Program & KYC application submitted for Admin review.' });
  });

  app.post('/api/monetization/payout', requireAuth, async (req, res) => {
    const amount = Number(req.body.amount || 0);
    const payoutMethod = ['upi', 'bank', 'paypal'].includes(req.body.payoutMethod) ? req.body.payoutMethod : 'upi';
    const payoutDest = sanitizeText(req.body.payoutDestination, 160);
    const strikes = await getOne(`SELECT COUNT(*) AS c FROM copyright_strikes WHERE user_id = $1 AND status = 'active'`, [req.user.id]);
    if (Number(strikes?.c || 0) > 0) {
      return res.status(403).json({ error: 'Withdrawals are paused while active copyright strikes exist.' });
    }
    if (amount < 1000) {
      return res.status(400).json({ error: 'Minimum payout threshold is ₹1,000 ($15 USD).' });
    }
    if (!payoutDest) return res.status(400).json({ error: 'Enter your UPI ID, bank account, or PayPal email.' });
    const appRow = await getOne('SELECT status FROM monetization_applications WHERE user_id = $1', [req.user.id]);
    if (!appRow || appRow.status !== 'approved') {
      return res.status(403).json({ error: 'Approve your NexOra Partner Program & KYC application before requesting withdrawals.' });
    }
    const id = genId('pyo');
    await run(
      `INSERT INTO payout_requests (id, user_id, amount, currency, payout_method, payout_destination, status)
       VALUES ($1,$2,$3,'INR',$4,$5,'pending')`,
      [id, req.user.id, amount, payoutMethod, payoutDest]
    );
    res.status(201).json({ id, status: 'pending', message: 'Payout request queued for Admin Finance settlement (Net-15 cycle).' });
  });

  app.get('/api/playlists', requireAuth, async (req, res) => {
    const rows = await query('SELECT * FROM channel_playlists WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    res.json({ playlists: rows.map((r) => ({ ...r, itemIds: typeof r.item_ids === 'string' ? safeJson(r.item_ids, []) : (r.item_ids || []) })) });
  });

  app.post('/api/playlists', requireAuth, async (req, res) => {
    const title = sanitizeText(req.body.title, 120);
    if (!title) return res.status(400).json({ error: 'Playlist title required.' });
    const id = genId('ply');
    await run('INSERT INTO channel_playlists (id, user_id, title, item_ids, is_public) VALUES ($1,$2,$3,$4,1)', [id, req.user.id, title, '[]']);
    res.status(201).json({ id, title, itemIds: [] });
  });

  app.get('/api/payments/transactions', requireAuth, async (req, res) => {
    const rows = await query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    res.json({ transactions: rows });
  });

  app.get('/api/notifications', optionalAuth, async (req, res) => {
    const rows = req.user
      ? await query('SELECT * FROM notifications WHERE user_id IS NULL OR user_id = $1 ORDER BY created_at DESC LIMIT 30', [req.user.id])
      : await query('SELECT * FROM notifications WHERE user_id IS NULL ORDER BY created_at DESC LIMIT 20');
    res.json({ notifications: rows });
  });

  app.post('/api/reports', optionalAuth, async (req, res) => {
    const id = genId('rpt');
    await run(
      `INSERT INTO moderation_reports (id, reporter_id, reporter_name, target_type, target_id, reason, details, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'open')`,
      [
        id, req.user?.id || null, req.user?.name || sanitizeText(req.body.reporterName || 'Visitor', 80),
        sanitizeText(req.body.targetType || 'content', 32), sanitizeText(req.body.targetId || 'unknown', 80),
        sanitizeText(req.body.reason || 'copyright', 60), sanitizeText(req.body.details || '', 1000),
      ]
    );
    res.status(201).json({ id, status: 'open', message: 'Report logged with Trust & Safety team.' });
  });

  app.get('/api/support/tickets', requireAuth, async (req, res) => {
    const rows = await query('SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    res.json({ tickets: rows });
  });

  app.post('/api/support/tickets', optionalAuth, async (req, res) => {
    const subject = sanitizeText(req.body.subject, 160);
    const message = sanitizeText(req.body.message, 1500);
    if (!subject || !message) return res.status(400).json({ error: 'Subject and message are required.' });
    const id = genId('sup');
    await run(
      `INSERT INTO support_tickets (id, user_id, user_name, subject, message, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,'open')`,
      [id, req.user?.id || null, req.user?.name || sanitizeText(req.body.name || 'Guest', 80), subject, message, sanitizeText(req.body.priority || 'normal', 20)]
    );
    res.status(201).json({ id, status: 'open', message: 'Support ticket created.' });
  });

  // =========================================================================
  // 7. PRIVATE ADMIN & CMS API (/api/admin/* — Strict Server-Side RBAC)
  // =========================================================================
  app.get('/api/admin/overview', requireAuth, requirePermission('admin:access'), async (_req, res) => {
    const [u, c, p, r, t, rev, live, tx] = await Promise.all([
      getOne('SELECT COUNT(*) AS count FROM users'),
      getOne(`SELECT COUNT(*) AS count FROM content_items WHERE status = 'published'`),
      getOne(`SELECT COUNT(*) AS count FROM content_items WHERE status = 'pending'`),
      getOne(`SELECT COUNT(*) AS count FROM moderation_reports WHERE status = 'open'`),
      getOne(`SELECT COUNT(*) AS count FROM support_tickets WHERE status = 'open'`),
      getOne(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE status = 'paid'`),
      getOne(`SELECT COUNT(*) AS count FROM live_streams WHERE status = 'live'`),
      getOne(`SELECT COUNT(*) AS count FROM transactions`),
    ]);
    res.json({
      kpis: {
        totalUsers: Number(u?.count || 0),
        publishedContent: Number(c?.count || 0),
        pendingApprovals: Number(p?.count || 0),
        openReports: Number(r?.count || 0),
        openTickets: Number(t?.count || 0),
        totalRevenue: Number(rev?.total || 0),
        activeLiveStreams: Number(live?.count || 0),
        totalTransactions: Number(tx?.count || 0),
      },
      systemHealth: { status: 'healthy', dbMode: getDbMode(), uptimeSec: Math.floor(process.uptime()) },
    });
  });

  app.get('/api/admin/users', requireAuth, requirePermission('users:read'), async (_req, res) => {
    const rows = await query('SELECT * FROM users ORDER BY created_at DESC LIMIT 200');
    res.json({ users: rows.map(publicUser) });
  });

  app.patch('/api/admin/users/:id', requireAuth, requirePermission('users:manage'), async (req, res) => {
    const target = await getOne('SELECT * FROM users WHERE id = $1', [req.params.id]);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.role === 'super_admin' && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only Super Admin can modify another Super Admin.' });
    }
    const status = ['active', 'suspended', 'deactivated'].includes(req.body.status) ? req.body.status : target.status;
    const isVerified = req.body.isVerified !== undefined ? (req.body.isVerified ? 1 : 0) : target.is_verified;
    const role = (req.user.role === 'super_admin' && ROLE_PERMISSIONS[req.body.role]) ? req.body.role : target.role;
    await run('UPDATE users SET status=$1, is_verified=$2, role=$3, updated_at=CURRENT_TIMESTAMP WHERE id=$4', [status, isVerified, role, target.id]);
    await logAudit(req.user, 'user.update', 'user', target.id, { status, isVerified: Boolean(isVerified), role }, req.ip);
    const updated = await getOne('SELECT * FROM users WHERE id = $1', [target.id]);
    res.json({ user: publicUser(updated) });
  });

  app.get('/api/admin/content', requireAuth, requirePermission('content:moderate'), async (_req, res) => {
    const rows = await query('SELECT * FROM content_items ORDER BY created_at DESC LIMIT 200');
    res.json({ items: rows.map(formatContent) });
  });

  app.patch('/api/admin/content/:id', requireAuth, requirePermission('content:moderate'), async (req, res) => {
    const item = await getOne('SELECT * FROM content_items WHERE id = $1', [req.params.id]);
    if (!item) return res.status(404).json({ error: 'Content not found.' });
    const status = ['draft', 'pending', 'published', 'rejected', 'archived'].includes(req.body.status) ? req.body.status : item.status;
    const isFeatured = req.body.isFeatured !== undefined ? (req.body.isFeatured ? 1 : 0) : item.is_featured;
    const isTrending = req.body.isTrending !== undefined ? (req.body.isTrending ? 1 : 0) : item.is_trending;
    await run(
      'UPDATE content_items SET status=$1, is_featured=$2, is_trending=$3, version_num=version_num+1, updated_at=CURRENT_TIMESTAMP WHERE id=$4',
      [status, isFeatured, isTrending, item.id]
    );
    await logAudit(req.user, 'content.moderate', 'content', item.id, { status, isFeatured: Boolean(isFeatured), isTrending: Boolean(isTrending) }, req.ip);
    const updated = await getOne('SELECT * FROM content_items WHERE id = $1', [item.id]);
    res.json({ item: formatContent(updated) });
  });

  app.delete('/api/admin/content/:id', requireAuth, requirePermission('content:delete'), async (req, res) => {
    await run('DELETE FROM content_items WHERE id = $1', [req.params.id]);
    await logAudit(req.user, 'content.delete', 'content', req.params.id, {}, req.ip);
    res.json({ deleted: true });
  });

  app.post('/api/admin/live/:id/kill', requireAuth, requirePermission('live:kill'), async (req, res) => {
    await run(`UPDATE live_streams SET status = 'killed', ended_at = CURRENT_TIMESTAMP WHERE id = $1`, [req.params.id]);
    io.to(`live:${req.params.id}`).emit('live:killed', { id: req.params.id, reason: sanitizeText(req.body.reason || 'Policy violation / Admin kill-switch', 180) });
    await logAudit(req.user, 'live.kill_switch', 'live_stream', req.params.id, { reason: req.body.reason || '' }, req.ip);
    res.json({ killed: true });
  });

  app.get('/api/admin/reports', requireAuth, requirePermission('reports:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM moderation_reports ORDER BY created_at DESC LIMIT 100');
    res.json({ reports: rows });
  });

  app.patch('/api/admin/reports/:id', requireAuth, requirePermission('reports:manage'), async (req, res) => {
    const status = ['open', 'resolved', 'dismissed'].includes(req.body.status) ? req.body.status : 'resolved';
    await run(
      'UPDATE moderation_reports SET status=$1, resolution_note=$2, resolved_by=$3, updated_at=CURRENT_TIMESTAMP WHERE id=$4',
      [status, sanitizeText(req.body.resolutionNote || '', 400), req.user.name, req.params.id]
    );
    await logAudit(req.user, 'report.resolve', 'report', req.params.id, { status }, req.ip);
    res.json({ updated: true });
  });

  app.get('/api/admin/tickets', requireAuth, requirePermission('tickets:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 100');
    res.json({ tickets: rows });
  });

  app.patch('/api/admin/tickets/:id', requireAuth, requirePermission('tickets:manage'), async (req, res) => {
    const status = ['open', 'in_progress', 'resolved'].includes(req.body.status) ? req.body.status : 'resolved';
    await run(
      'UPDATE support_tickets SET status=$1, agent_reply=$2, assigned_to=$3, updated_at=CURRENT_TIMESTAMP WHERE id=$4',
      [status, sanitizeText(req.body.agentReply || '', 1000), req.user.name, req.params.id]
    );
    await logAudit(req.user, 'ticket.update', 'ticket', req.params.id, { status }, req.ip);
    res.json({ updated: true });
  });

  app.get('/api/admin/coupons', requireAuth, requirePermission('finance:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM coupons ORDER BY created_at DESC');
    res.json({ coupons: rows });
  });

  app.post('/api/admin/coupons', requireAuth, requirePermission('finance:manage'), async (req, res) => {
    const code = sanitizeText(req.body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const pct = Math.max(1, Math.min(100, Math.round(Number(req.body.discountPercent || 10))));
    if (!code) return res.status(400).json({ error: 'Valid coupon code required.' });
    const id = genId('cpn');
    await run('INSERT INTO coupons (id, code, discount_percent, max_uses, is_active) VALUES ($1,$2,$3,$4,1)', [
      id, code, pct, Math.max(1, Number(req.body.maxUses || 1000)),
    ]);
    await logAudit(req.user, 'coupon.create', 'coupon', id, { code, discountPercent: pct }, req.ip);
    res.status(201).json({ id, code, discountPercent: pct });
  });

  app.get('/api/admin/transactions', requireAuth, requirePermission('finance:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 100');
    res.json({ transactions: rows });
  });

  app.get('/api/admin/monetization', requireAuth, requirePermission('finance:manage'), async (_req, res) => {
    const rows = await query(
      `SELECT m.*, u.name AS user_name, u.email AS user_email FROM monetization_applications m
       LEFT JOIN users u ON u.id = m.user_id ORDER BY m.created_at DESC LIMIT 100`
    );
    res.json({ applications: rows });
  });

  app.patch('/api/admin/monetization/:id', requireAuth, requirePermission('finance:manage'), async (req, res) => {
    const status = ['approved', 'rejected', 'pending'].includes(req.body.status) ? req.body.status : 'approved';
    await run(
      'UPDATE monetization_applications SET status=$1, review_note=$2, updated_at=CURRENT_TIMESTAMP WHERE id=$3',
      [status, sanitizeText(req.body.reviewNote || '', 300), req.params.id]
    );
    await logAudit(req.user, 'monetization.review', 'monetization_app', req.params.id, { status }, req.ip);
    res.json({ updated: true, status });
  });

  app.get('/api/admin/payouts', requireAuth, requirePermission('finance:manage'), async (_req, res) => {
    const rows = await query(
      `SELECT p.*, u.name AS user_name, u.email AS user_email FROM payout_requests p
       LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 100`
    );
    res.json({ payouts: rows });
  });

  app.patch('/api/admin/payouts/:id', requireAuth, requirePermission('finance:manage'), async (req, res) => {
    const status = ['approved', 'paid', 'rejected', 'pending'].includes(req.body.status) ? req.body.status : 'approved';
    await run(
      'UPDATE payout_requests SET status=$1, admin_note=$2, updated_at=CURRENT_TIMESTAMP WHERE id=$3',
      [status, sanitizeText(req.body.adminNote || '', 300), req.params.id]
    );
    await logAudit(req.user, 'payout.update', 'payout_request', req.params.id, { status }, req.ip);
    res.json({ updated: true, status });
  });

  // Creator-facing Copyright & Claims status + Dispute submission
  app.get('/api/copyright/my-status', requireAuth, async (req, res) => {
    const [strikes, claims] = await Promise.all([
      query('SELECT * FROM copyright_strikes WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]),
      query(
        `SELECT cl.*, ci.title AS content_title FROM copyright_claims cl
         LEFT JOIN content_items ci ON ci.id = cl.content_id
         WHERE cl.creator_id = $1 ORDER BY cl.created_at DESC`,
        [req.user.id]
      ),
    ]);
    const activeStrikes = strikes.filter((s) => s.status === 'active' && s.severity === 'strike').length;
    res.json({
      activeStrikes,
      maxStrikes: 3,
      monetizationPaused: activeStrikes >= 2,
      strikes,
      claims,
    });
  });

  app.post('/api/copyright/scan', requireAuth, async (req, res) => {
    const title = sanitizeText(req.body.title || '', 180);
    const description = sanitizeText(req.body.description || '', 1200);
    const [existingHashes, refFingerprints] = await Promise.all([
      query('SELECT id, title, creator_name, content_hash FROM content_items WHERE content_hash != $1', ['']),
      query('SELECT * FROM copyright_fingerprints'),
    ]);
    const detection = analyzeUploadRisk({ title, description, existingHashes, referenceFingerprints: refFingerprints });
    res.json({ detection });
  });

  app.post('/api/copyright/claims/:id/dispute', requireAuth, async (req, res) => {
    const note = sanitizeText(req.body.disputeNote, 600);
    if (!note) return res.status(400).json({ error: 'Provide proof or license details for your dispute.' });
    const claim = await getOne('SELECT * FROM copyright_claims WHERE id = $1 AND creator_id = $2', [req.params.id, req.user.id]);
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });
    await run(`UPDATE copyright_claims SET status = 'disputed', dispute_note = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [note, claim.id]);
    res.json({ disputed: true, message: 'Dispute submitted for manual NexGuard™ review.' });
  });

  // Admin Copyright Center (claims, strikes, reference fingerprints, auto-takedown, 3-strike suspend)
  app.get('/api/admin/copyright', requireAuth, requirePermission('reports:manage'), async (_req, res) => {
    const [claims, strikes, fingerprints] = await Promise.all([
      query(`SELECT cl.*, ci.title AS content_title FROM copyright_claims cl LEFT JOIN content_items ci ON ci.id = cl.content_id ORDER BY cl.created_at DESC LIMIT 100`),
      query(`SELECT st.*, u.name AS user_name, u.email AS user_email FROM copyright_strikes st LEFT JOIN users u ON u.id = st.user_id ORDER BY st.created_at DESC LIMIT 100`),
      query('SELECT * FROM copyright_fingerprints ORDER BY created_at DESC LIMIT 100'),
    ]);
    res.json({ claims, strikes, fingerprints });
  });

  app.post('/api/admin/copyright/claims', requireAuth, requirePermission('content:moderate'), async (req, res) => {
    const contentId = sanitizeText(req.body.contentId, 80);
    const claimant = sanitizeText(req.body.claimantName || 'NexGuard™ Rights Partner', 120);
    const reason = sanitizeText(req.body.reason, 400);
    const revenuePolicy = ['hold', 'redirect_claimant', 'share'].includes(req.body.revenuePolicy) ? req.body.revenuePolicy : 'hold';
    const item = await getOne('SELECT * FROM content_items WHERE id = $1', [contentId]);
    if (!item) return res.status(404).json({ error: 'Content item not found.' });
    const id = genId('clm');
    await run(
      `INSERT INTO copyright_claims (id, content_id, creator_id, claimant_name, claim_type, reason, risk_score, revenue_policy, status)
       VALUES ($1,$2,$3,$4,'manual_claim',$5,60,$6,'active')`,
      [id, contentId, item.creator_id || '', claimant, reason || 'Rights claim filed', revenuePolicy]
    );
    await logAudit(req.user, 'copyright.claim', 'content', contentId, { claimant, revenuePolicy }, req.ip);
    res.status(201).json({ id, created: true });
  });

  app.patch('/api/admin/copyright/claims/:id', requireAuth, requirePermission('content:moderate'), async (req, res) => {
    const status = ['active', 'released', 'escalated_strike'].includes(req.body.status) ? req.body.status : 'released';
    const claim = await getOne('SELECT * FROM copyright_claims WHERE id = $1', [req.params.id]);
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });
    await run('UPDATE copyright_claims SET status=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2', [status, claim.id]);
    if (status === 'released') {
      await run(`UPDATE content_items SET status = 'published' WHERE id = $1 AND status = 'pending'`, [claim.content_id]);
    }
    await logAudit(req.user, 'copyright.claim_update', 'claim', claim.id, { status }, req.ip);
    res.json({ updated: true, status });
  });

  app.post('/api/admin/copyright/fingerprints', requireAuth, requirePermission('content:moderate'), async (req, res) => {
    const title = sanitizeText(req.body.title, 180);
    const ownerName = sanitizeText(req.body.ownerName, 120);
    if (!title || !ownerName) return res.status(400).json({ error: 'Title and owner name required.' });
    const id = genId('fp');
    const policy = req.body.policy === 'block' ? 'block' : 'claim';
    await run(
      `INSERT INTO copyright_fingerprints (id, title, title_sig, owner_name, content_hash, policy) VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, title, normalizeSignature(title), ownerName, sanitizeText(req.body.contentHash || '', 128), policy]
    );
    await logAudit(req.user, 'copyright.fingerprint_add', 'fingerprint', id, { title, policy }, req.ip);
    res.status(201).json({ id, created: true });
  });

  app.post('/api/admin/strikes', requireAuth, requirePermission('content:moderate'), async (req, res) => {
    const userId = sanitizeText(req.body.userId, 80);
    const contentId = sanitizeText(req.body.contentId || '', 80);
    const reason = sanitizeText(req.body.reason, 400);
    if (!userId || !reason) return res.status(400).json({ error: 'userId and reason required.' });
    const id = genId('stk');
    const severity = req.body.severity === 'strike' ? 'strike' : 'warning';
    await run(
      `INSERT INTO copyright_strikes (id, user_id, content_id, reason, severity, status, issued_by)
       VALUES ($1,$2,$3,$4,$5,'active',$6)`,
      [id, userId, contentId, reason, severity, req.user.name]
    );
    // Formal strike immediately takes down the infringing content
    if (severity === 'strike' && contentId) {
      await run(`UPDATE content_items SET status = 'rejected', visibility = 'private' WHERE id = $1`, [contentId]);
    }
    // 3-Strike auto-suspension!
    const countRow = await getOne(`SELECT COUNT(*) AS c FROM copyright_strikes WHERE user_id = $1 AND severity = 'strike' AND status = 'active'`, [userId]);
    const activeStrikes = Number(countRow?.c || 0);
    let autoSuspended = false;
    if (activeStrikes >= 3) {
      await run(`UPDATE users SET status = 'suspended' WHERE id = $1`, [userId]);
      await run(`UPDATE user_sessions SET revoked = 1 WHERE user_id = $1`, [userId]);
      autoSuspended = true;
    }
    await logAudit(req.user, 'copyright.strike', 'user', userId, { severity, contentId, activeStrikes, autoSuspended }, req.ip);
    res.status(201).json({ id, activeStrikes, autoSuspended, created: true });
  });

  app.post('/api/admin/notifications/broadcast', requireAuth, requirePermission('notifications:broadcast'), async (req, res) => {
    const title = sanitizeText(req.body.title, 140);
    const message = sanitizeText(req.body.message, 500);
    if (!title || !message) return res.status(400).json({ error: 'Title and message required.' });
    const id = genId('ntf');
    await run(
      'INSERT INTO notifications (id, user_id, title, message, channel, segment) VALUES ($1,NULL,$2,$3,$4,$5)',
      [id, title, message, sanitizeText(req.body.channel || 'push', 20), sanitizeText(req.body.segment || 'all', 40)]
    );
    io.emit('notification:broadcast', { id, title, message });
    await logAudit(req.user, 'notification.broadcast', 'notification', id, { title }, req.ip);
    res.status(201).json({ id, broadcast: true });
  });

  app.get('/api/admin/feature-flags', requireAuth, requirePermission('flags:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM feature_flags ORDER BY key ASC');
    res.json({ flags: rows.map((f) => ({ ...f, enabled: Boolean(f.enabled) })) });
  });

  app.patch('/api/admin/feature-flags/:key', requireAuth, requirePermission('flags:manage'), async (req, res) => {
    const enabled = req.body.enabled ? 1 : 0;
    const rollout = Math.max(0, Math.min(100, Number(req.body.rolloutPercent ?? 100)));
    await run('UPDATE feature_flags SET enabled=$1, rollout_percent=$2, updated_at=CURRENT_TIMESTAMP WHERE key=$3', [enabled, rollout, req.params.key]);
    await logAudit(req.user, 'flag.update', 'feature_flag', req.params.key, { enabled: Boolean(enabled), rollout }, req.ip);
    res.json({ key: req.params.key, enabled: Boolean(enabled), rolloutPercent: rollout });
  });

  app.get('/api/admin/settings', requireAuth, requirePermission('settings:manage'), async (_req, res) => {
    const rows = await query('SELECT key, value FROM site_settings');
    const settings = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  });

  app.patch('/api/admin/settings', requireAuth, requirePermission('settings:manage'), async (req, res) => {
    const entries = Object.entries(req.body || {}).slice(0, 20);
    for (const [key, val] of entries) {
      await run(
        `INSERT INTO site_settings (key, value, updated_at) VALUES ($1,$2,CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
        [sanitizeText(key, 60), sanitizeText(String(val), 500)]
      );
    }
    await logAudit(req.user, 'settings.update', 'site_settings', 'global', Object.fromEntries(entries), req.ip);
    res.json({ updated: true });
  });

  app.get('/api/admin/ads', requireAuth, requirePermission('ads:manage'), async (_req, res) => {
    const rows = await query('SELECT * FROM ad_campaigns ORDER BY created_at DESC');
    res.json({ ads: rows });
  });

  app.post('/api/admin/ads', requireAuth, requirePermission('ads:manage'), async (req, res) => {
    const title = sanitizeText(req.body.title, 140);
    const advertiser = sanitizeText(req.body.advertiser, 100);
    if (!title || !advertiser) return res.status(400).json({ error: 'Title and advertiser required.' });
    const id = genId('ad');
    await run(
      `INSERT INTO ad_campaigns (id, title, advertiser, placement, target_audience, budget_inr, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active')`,
      [id, title, advertiser, sanitizeText(req.body.placement || 'home_banner', 40), sanitizeText(req.body.targetAudience || 'All Global', 80), Number(req.body.budgetInr || 0)]
    );
    await logAudit(req.user, 'ad.create', 'ad_campaign', id, { title }, req.ip);
    res.status(201).json({ id, created: true });
  });

  app.get('/api/admin/analytics/export', requireAuth, requirePermission('analytics:export'), async (_req, res) => {
    const rows = await query('SELECT id, title, type, category_slug, status, views_count, likes_count, rating_avg, creator_name FROM content_items ORDER BY views_count DESC');
    const header = 'id,title,type,category,status,views,likes,rating,creator\n';
    const lines = rows.map((r) =>
      [r.id, r.title, r.type, r.category_slug, r.status, r.views_count, r.likes_count, r.rating_avg, r.creator_name]
        .map(safeCsvCell)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexora-analytics.csv"');
    res.send(header + lines.join('\n'));
  });

  // =========================================================================
  // 8. SUPER ADMIN & TEAM RBAC API (/api/super-admin/*)
  // =========================================================================
  app.get('/api/super-admin/staff', requireAuth, requireSuperAdmin, async (_req, res) => {
    const rows = await query(`SELECT * FROM users WHERE role IN ('support','moderator','admin','super_admin') ORDER BY created_at DESC`);
    res.json({ staff: rows.map(publicUser), roles: ROLE_PERMISSIONS });
  });

  app.post('/api/super-admin/staff', requireAuth, requireSuperAdmin, async (req, res) => {
    const name = sanitizeText(req.body.name, 100);
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const role = ['support', 'moderator', 'admin'].includes(req.body.role) ? req.body.role : 'moderator';
    const password = String(req.body.password || '');
    if (!name || !email || password.length < 10) {
      return res.status(400).json({ error: 'Name, email, and a password of at least 10 characters are required.' });
    }
    const id = genId('stf');
    const handle = `${email.split('@')[0].replace(/[^a-z0-9_]/gi, '').slice(0, 18)}_${id.slice(-3)}`;
    await run(
      `INSERT INTO users (id, name, handle, email, password_hash, role, department, is_verified, email_verified, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,1,'active')`,
      [id, name, handle, email, hashPassword(password), role, sanitizeText(req.body.department || 'Operations', 60)]
    );
    await logAudit(req.user, 'staff.create', 'user', id, { email, role }, req.ip);
    const created = await getOne('SELECT * FROM users WHERE id = $1', [id]);
    res.status(201).json({ staff: publicUser(created) });
  });

  app.get('/api/super-admin/audit-logs', requireAuth, requireSuperAdmin, async (_req, res) => {
    const rows = await query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200');
    res.json({ logs: rows });
  });

  app.get('/api/super-admin/tasks', requireAuth, requireSuperAdmin, async (_req, res) => {
    const rows = await query('SELECT * FROM team_tasks ORDER BY created_at DESC LIMIT 100');
    res.json({ tasks: rows });
  });

  app.post('/api/super-admin/tasks', requireAuth, requireSuperAdmin, async (req, res) => {
    const title = sanitizeText(req.body.title, 180);
    if (!title) return res.status(400).json({ error: 'Task title required.' });
    const id = genId('tsk');
    await run(
      `INSERT INTO team_tasks (id, title, department, assignee_name, priority, status, created_by)
       VALUES ($1,$2,$3,$4,$5,'todo',$6)`,
      [id, title, sanitizeText(req.body.department || 'Operations', 60), sanitizeText(req.body.assigneeName || 'Team', 100), sanitizeText(req.body.priority || 'normal', 20), req.user.name]
    );
    await logAudit(req.user, 'task.create', 'team_task', id, { title }, req.ip);
    res.status(201).json({ id, created: true });
  });

  // =========================================================================
  // 9. REAL-TIME SOCKET.IO (Live Chat, Reactions, Watch Parties & DMs)
  // =========================================================================
  const liveViewerCounts = new Map();

  io.on('connection', (socket) => {
    socket.on('live:join', (roomId) => {
      const key = `live:${roomId}`;
      socket.join(key);
      const count = (liveViewerCounts.get(key) || 124) + 1;
      liveViewerCounts.set(key, count);
      io.to(key).emit('live:viewers', { roomId, count });
    });

    socket.on('live:chat', ({ roomId, author, text }) => {
      if (!roomId || !text) return;
      io.to(`live:${roomId}`).emit('live:chat', {
        id: genId('lc'),
        author: sanitizeText(author || 'Viewer', 40),
        text: sanitizeText(text, 280),
        ts: Date.now(),
      });
    });

    socket.on('live:reaction', ({ roomId, emoji }) => {
      if (!roomId) return;
      io.to(`live:${roomId}`).emit('live:reaction', { emoji: sanitizeText(emoji || '🔥', 8) });
    });

    socket.on('watchparty:sync', ({ roomId, action, time }) => {
      socket.to(`live:${roomId}`).emit('watchparty:sync', { action, time: Number(time || 0) });
    });

    socket.on('dm:join', (roomKey) => {
      socket.join(`dm:${roomKey}`);
    });
  });

  // =========================================================================
  // 10. ISOLATED STATIC FRONTENDS (/ for Public User App, /admin for Private Admin)
  // =========================================================================
  app.use('/admin', express.static(ADMIN_PANEL_DIR));
  app.get('/admin/*', (_req, res) => res.sendFile(path.join(ADMIN_PANEL_DIR, 'index.html')));

  app.use('/', express.static(USER_APP_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
    res.sendFile(path.join(USER_APP_DIR, 'index.html'));
  });

  // Error handler (including Multer upload size/type rejections)
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    res.status(err.status || 400).json({ error: err.message || 'Request failed.' });
  });

  return { app, server, io };
}

// Start HTTP server when executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const PORT = Number(process.env.PORT || 8080);
  const HOST = process.env.K_SERVICE ? '0.0.0.0' : '0.0.0.0';
  createApp().then(({ server }) => {
    server.listen(PORT, HOST, () => {
      console.log(`🚀 NexOra Global running on http://localhost:${PORT} (Admin Panel: http://localhost:${PORT}/admin)`);
    });
  }).catch((err) => {
    console.error('[NexOra Fatal]', err);
    process.exit(1);
  });
}
