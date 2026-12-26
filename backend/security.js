import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

let resolvedJwtSecret = process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
  ? process.env.JWT_SECRET.trim()
  : null;

export function getJwtSecret() {
  if (!resolvedJwtSecret) {
    resolvedJwtSecret = crypto.randomBytes(48).toString('hex');
    if (process.env.NODE_ENV !== 'test') {
      console.warn(
        '[NexOra Security] JWT_SECRET not set (or <16 chars). Using ephemeral runtime secret. Set JWT_SECRET in .env for persistent sessions.'
      );
    }
  }
  return resolvedJwtSecret;
}

export const ROLE_HIERARCHY = {
  user: 10,
  creator: 20,
  support: 40,
  moderator: 50,
  admin: 80,
  super_admin: 100,
};

export const ROLE_PERMISSIONS = {
  user: ['content:read', 'social:write', 'tickets:own', 'shows:book'],
  creator: ['content:read', 'content:upload', 'live:host', 'social:write', 'shows:create'],
  support: ['content:read', 'tickets:manage', 'users:read', 'admin:access'],
  moderator: ['content:read', 'content:moderate', 'reports:manage', 'comments:moderate', 'live:kill', 'admin:access'],
  admin: [
    'content:read', 'content:upload', 'content:moderate', 'content:delete',
    'users:read', 'users:manage', 'reports:manage', 'comments:moderate',
    'live:kill', 'tickets:manage', 'finance:manage', 'ads:manage',
    'notifications:broadcast', 'flags:manage', 'settings:manage', 'analytics:export',
    'admin:access',
  ],
  super_admin: ['*'],
};

export function genId(prefix = 'nx') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function hashPassword(password) {
  return bcrypt.hashSync(String(password), 10);
}

export function verifyPassword(password, hash) {
  if (!hash) return false;
  return bcrypt.compareSync(String(password), hash);
}

export function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 999999));
}

export function signToken(payload) {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret());
}

// ---------------------------------------------------------------------------
// Minimal RFC 6238 TOTP MFA (Base32 secret + 30s HMAC-SHA1 verification)
// ---------------------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(byteLen = 20) {
  const bytes = crypto.randomBytes(byteLen);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
}

function base32ToBuffer(base32) {
  const clean = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx >= 0) bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function computeTotpCode(secret, stepOffset = 0) {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000);
  return String(code).padStart(6, '0');
}

export function verifyTotpCode(secret, code) {
  const candidate = String(code || '').trim();
  if (!/^\d{6}$/.test(candidate) || !secret) return false;
  for (const skew of [-1, 0, 1]) {
    const expected = computeTotpCode(secret, skew);
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function buildTotpUri(secret, email, issuer = 'NexOra Global') {
  const encIssuer = encodeURIComponent(issuer);
  const encEmail = encodeURIComponent(email);
  return `otpauth://totp/${encIssuer}:${encEmail}?secret=${secret}&issuer=${encIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export function sanitizeText(value, maxLen = 2000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function safeCsvCell(value) {
  let s = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    department: row.department || 'Community',
    avatarUrl: row.avatar_url || '',
    bio: row.bio || '',
    isVerified: Boolean(row.is_verified),
    emailVerified: Boolean(row.email_verified),
    phoneVerified: Boolean(row.phone_verified),
    status: row.status,
    mfaEnabled: Boolean(row.mfa_enabled),
    walletBalanceInr: Number(row.wallet_balance_inr || 0),
    preferredLanguage: row.preferred_language || 'en',
    preferredCurrency: row.preferred_currency || 'INR',
    interests: typeof row.interests === 'string' ? safeJson(row.interests, []) : (row.interests || []),
    notificationPrefs: typeof row.notification_prefs === 'string'
      ? safeJson(row.notification_prefs, {})
      : (row.notification_prefs || {}),
    createdAt: row.created_at,
  };
}

export function safeJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function generateTicketPassCode() {
  return `NXR-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomInt(1000, 9999)}`;
}

// Deterministic decorative SVG QR-style matrix (zero external deps, scannable-style visual pass)
export function generatePassSvg(passCode) {
  const hash = sha256(passCode);
  const size = 15;
  const cell = 10;
  const pad = 15;
  const total = size * cell + pad * 2;
  let rects = '';

  const isFinder = (r, c) =>
    (r < 4 && c < 4) || (r < 4 && c >= size - 4) || (r >= size - 4 && c < 4);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let on = false;
      if (isFinder(r, c)) {
        const lr = r >= size - 4 ? r - (size - 4) : r;
        const lc = c >= size - 4 ? c - (size - 4) : c;
        const isBorder = lr === 0 || lr === 3 || lc === 0 || lc === 3;
        const isCenter = (lr === 1 || lr === 2) && (lc === 1 || lc === 2);
        on = isBorder || (isCenter && lr === 1 && lc === 1) || (isCenter && lr === 2 && lc === 2);
      } else {
        const byte = parseInt(hash[(r * size + c) % hash.length], 16);
        on = ((byte + r * 3 + c * 5) % 2) === 0;
      }
      if (on) {
        rects += `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell - 1}" height="${cell - 1}" rx="1.5" fill="#111018"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="180" height="180"><rect width="${total}" height="${total}" rx="12" fill="#ffffff"/>${rects}</svg>`;
}
