import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.SQLITE_PATH = ':memory:';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.SUPER_ADMIN_EMAIL = 'founder-test@nexora.example';
const testSuperPass = crypto.randomBytes(14).toString('base64url');
process.env.SUPER_ADMIN_PASSWORD = testSuperPass;

const { createApp } = await import('../server.js');
const { computeTotpCode } = await import('../security.js');
const { closeDb } = await import('../db.js');

let server;
let baseUrl;
let userToken;
let userEmail;
let adminToken;

test.before(async () => {
  const created = await createApp();
  server = created.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeDb();
});

async function api(path, opts = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV or HTML */ }
  return { status: res.status, json, text };
}

test('health endpoint returns ok with seeded original content', async () => {
  const { status, json } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(json.status, 'ok');
  assert.ok(json.publishedContent >= 9);
});

test('public content catalog filters work (kids, shorts, search)', async () => {
  const kids = await api('/api/content?kidsSafe=true');
  assert.equal(kids.status, 200);
  assert.ok(kids.json.items.every((i) => i.isKidsSafe));

  const shorts = await api('/api/content?type=short');
  assert.equal(shorts.status, 200);
  assert.ok(shorts.json.items.length >= 2);

  const search = await api('/api/content?search=Aether');
  assert.equal(search.status, 200);
  assert.equal(search.json.items[0].id, 'cnt_aether');
});

test('user registration -> OTP verification -> MFA setup/verify flow', async () => {
  userEmail = `creator-${Date.now()}@nexora.example`;
  const userPass = crypto.randomBytes(12).toString('base64url');
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test Creator', email: userEmail, password: userPass }),
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.json.token);
  assert.ok(reg.json.otpHint);
  userToken = reg.json.token;

  const verify = await api('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ email: userEmail, code: reg.json.otpHint }),
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.json.verified, true);

  // MFA setup & verify real RFC 6238 TOTP code
  const mfaSetup = await api('/api/auth/mfa/setup', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(mfaSetup.status, 200);
  const totp = computeTotpCode(mfaSetup.json.secret);
  const mfaVerify = await api('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ code: totp }),
  });
  assert.equal(mfaVerify.status, 200);
  assert.equal(mfaVerify.json.mfaEnabled, true);
});

test('RBAC blocks regular user from Admin and Super Admin routes', async () => {
  const adm = await api('/api/admin/overview', {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(adm.status, 403);

  const sup = await api('/api/super-admin/audit-logs', {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(sup.status, 403);
});

test('NexGuard originality declaration required on creator upload', async () => {
  const blocked = await api('/api/content/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: 'Unverified Clip', nexguardDeclared: false }),
  });
  assert.equal(blocked.status, 400);

  const ok = await api('/api/content/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      title: 'Sunrise Drone Original',
      type: 'short',
      nexguardDeclared: true,
    }),
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.item.isOriginal, true);
});

test('watchlist, comment, rating, show booking + QR pass & coupon checkout work', async () => {
  const headers = { Authorization: `Bearer ${userToken}` };

  const wl = await api('/api/watchlist/cnt_aether', { method: 'POST', headers });
  assert.equal(wl.status, 200);
  assert.equal(wl.json.saved, true);

  const cmt = await api('/api/content/cnt_aether/comments', {
    method: 'POST',
    headers,
    body: JSON.stringify({ body: 'Incredible 4K sci-fi world!' }),
  });
  assert.equal(cmt.status, 201);

  const rev = await api('/api/content/cnt_aether/review', {
    method: 'POST',
    headers,
    body: JSON.stringify({ rating: 5, reviewText: 'Must watch original.' }),
  });
  assert.equal(rev.status, 201);
  assert.equal(rev.json.ratingAvg, 5);

  const book = await api('/api/shows/shw_comedy_fri/book', {
    method: 'POST',
    headers,
    body: JSON.stringify({ quantity: 2, currency: 'INR' }),
  });
  assert.equal(book.status, 201);
  assert.ok(book.json.ticket.passCode.startsWith('NXR-'));
  assert.ok(book.json.ticket.qrSvg.includes('<svg'));

  const sub = await api('/api/payments/subscribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId: 'plan_vip', currency: 'INR', couponCode: 'NEXORA50' }),
  });
  assert.equal(sub.status, 201);
  assert.equal(sub.json.amountCharged, 149.5);
  assert.equal(sub.json.couponApplied, 'NEXORA50');
});

test('Super Admin login, CMS moderation, feature flags, kill-switch, CSV & audit logs', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.SUPER_ADMIN_EMAIL, password: testSuperPass }),
  });
  assert.equal(login.status, 200);
  adminToken = login.json.token;
  const headers = { Authorization: `Bearer ${adminToken}` };

  const ov = await api('/api/admin/overview', { headers });
  assert.equal(ov.status, 200);
  assert.ok(ov.json.kpis.pendingApprovals >= 1);

  const approve = await api('/api/admin/content/cnt_pending_demo', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'published', isFeatured: true }),
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.json.item.status, 'published');

  const flag = await api('/api/admin/feature-flags/ads_enabled', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ enabled: false, rolloutPercent: 0 }),
  });
  assert.equal(flag.status, 200);
  assert.equal(flag.json.enabled, false);

  const kill = await api('/api/admin/live/live_pulse_stage/kill', {
    method: 'POST',
    headers,
    body: JSON.stringify({ reason: 'Automated safety drill' }),
  });
  assert.equal(kill.status, 200);
  assert.equal(kill.json.killed, true);

  const csv = await api('/api/admin/analytics/export', { headers });
  assert.equal(csv.status, 200);
  assert.ok(csv.text.startsWith('id,title,type,category'));

  const audit = await api('/api/super-admin/audit-logs', { headers });
  assert.equal(audit.status, 200);
  assert.ok(audit.json.logs.length >= 3);
});
