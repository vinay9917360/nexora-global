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
let userId;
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
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, json, text };
}

test('health endpoint & public capabilities load cleanly', async () => {
  const h = await api('/api/health');
  assert.equal(h.status, 200);
  assert.ok(h.json.publishedContent >= 9);

  const cfg = await api('/api/config/public');
  assert.equal(cfg.status, 200);
  assert.ok('googleOAuth' in cfg.json.capabilities);
  assert.ok('storageDriver' in cfg.json.capabilities);
});

test('content filters work (kids, shorts, search)', async () => {
  const kids = await api('/api/content?kidsSafe=true');
  assert.ok(kids.json.items.every((i) => i.isKidsSafe));

  const search = await api('/api/content?search=Aether');
  assert.equal(search.json.items[0].id, 'cnt_aether');
});

test('MANDATORY OTP: register gives NO token, login blocked until OTP verified, then MFA works', async () => {
  userEmail = `creator-${Date.now()}@nexora.example`;
  const userPass = crypto.randomBytes(12).toString('base64url');
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test Creator', email: userEmail, password: userPass }),
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.token, null);
  assert.equal(reg.json.otpRequired, true);
  assert.ok(reg.json.otpHint);

  // Attempting to login BEFORE OTP verification MUST fail 403!
  const blockedLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: userEmail, password: userPass }),
  });
  assert.equal(blockedLogin.status, 403);
  assert.equal(blockedLogin.json.otpRequired, true);

  // Verify OTP using the latest hint from blockedLogin
  const verify = await api('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ email: userEmail, code: blockedLogin.json.otpHint }),
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.json.verified, true);
  assert.ok(verify.json.token);
  userToken = verify.json.token;
  userId = verify.json.user.id;

  // Setup & verify RFC 6238 TOTP MFA
  const mfaSetup = await api('/api/auth/mfa/setup', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
  });
  const totp = computeTotpCode(mfaSetup.json.secret);
  const mfaVerify = await api('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ code: totp }),
  });
  assert.equal(mfaVerify.status, 200);
  assert.equal(mfaVerify.json.mfaEnabled, true);
});

test('RBAC blocks regular user from Admin & Super Admin endpoints', async () => {
  assert.equal((await api('/api/admin/overview', { headers: { Authorization: `Bearer ${userToken}` } })).status, 403);
  assert.equal((await api('/api/admin/payouts', { headers: { Authorization: `Bearer ${userToken}` } })).status, 403);
  assert.equal((await api('/api/super-admin/audit-logs', { headers: { Authorization: `Bearer ${userToken}` } })).status, 403);
});

test('NexGuard originality declaration enforced on uploads', async () => {
  const blocked = await api('/api/content/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: 'No Decl', nexguardDeclared: false }),
  });
  assert.equal(blocked.status, 400);

  const ok = await api('/api/content/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: 'Original Travel Reel', type: 'short', nexguardDeclared: true }),
  });
  assert.equal(ok.status, 201);
});

test('2-step checkout blocks silent subscribe, validates UPI/GST/coupon, issues invoice', async () => {
  const headers = { Authorization: `Bearer ${userToken}` };

  // Silent subscribe without paymentMethod must be rejected
  const noMethod = await api('/api/payments/subscribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId: 'plan_vip', currency: 'INR' }),
  });
  assert.equal(noMethod.status, 400);

  // Step 1: Initiate checkout with NEXORA50 coupon (299 -> 50% off -> 149.50 + 18% GST 26.91 = 176.41)
  const init = await api('/api/payments/checkout/initiate', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId: 'plan_vip', currency: 'INR', couponCode: 'NEXORA50' }),
  });
  assert.equal(init.status, 201);
  assert.equal(init.json.subtotal, 299);
  assert.equal(init.json.discount, 149.5);
  assert.equal(init.json.tax, 26.91);
  assert.equal(init.json.total, 176.41);

  // Invalid UPI rejected
  const badUpi = await api('/api/payments/checkout/confirm', {
    method: 'POST',
    headers,
    body: JSON.stringify({ intentId: init.json.intentId, paymentMethod: 'upi', paymentDetails: { upiId: 'not-a-upi' } }),
  });
  assert.equal(badUpi.status, 400);

  // Valid UPI succeeds
  const paid = await api('/api/payments/checkout/confirm', {
    method: 'POST',
    headers,
    body: JSON.stringify({ intentId: init.json.intentId, paymentMethod: 'upi', paymentDetails: { upiId: 'creator@okaxis' } }),
  });
  assert.equal(paid.status, 201);
  assert.equal(paid.json.paymentRef, 'UPI:creator@okaxis');
  assert.ok(paid.json.invoiceNumber.startsWith('INV-'));
});

test('show booking + QR pass & monetization policy/apply/admin review/payout/strike freeze', async () => {
  const headers = { Authorization: `Bearer ${userToken}` };

  const book = await api('/api/shows/shw_comedy_fri/book', {
    method: 'POST', headers, body: JSON.stringify({ quantity: 1, currency: 'INR' }),
  });
  assert.equal(book.status, 201);
  assert.ok(book.json.ticket.qrSvg.includes('<svg'));

  const pol = await api('/api/monetization/policy');
  assert.equal(pol.status, 200);
  assert.equal(pol.json.policy.tiers.length, 2);

  // Apply to Partner Program
  const apply = await api('/api/monetization/apply', {
    method: 'POST', headers,
    body: JSON.stringify({ kycName: 'Test Creator', kycPan: 'ABCDE1234F', tier: 'tier1', payoutMethod: 'upi', payoutDestination: 'creator@okaxis' }),
  });
  assert.equal(apply.status, 201);

  // Payout before approval blocked
  const earlyPayout = await api('/api/monetization/payout', {
    method: 'POST', headers,
    body: JSON.stringify({ amount: 1500, payoutMethod: 'upi', payoutDestination: 'creator@okaxis' }),
  });
  assert.equal(earlyPayout.status, 403);

  // Admin logs in, approves partner application, verifies payout works, then tests strike freeze
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.SUPER_ADMIN_EMAIL, password: testSuperPass }),
  });
  assert.equal(login.status, 200);
  adminToken = login.json.token;
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  const apps = await api('/api/admin/monetization', { headers: adminHeaders });
  const targetApp = apps.json.applications.find((a) => a.user_id === userId);
  assert.ok(targetApp);

  await api(`/api/admin/monetization/${targetApp.id}`, {
    method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ status: 'approved' }),
  });

  // Below threshold blocked
  const tinyPayout = await api('/api/monetization/payout', {
    method: 'POST', headers, body: JSON.stringify({ amount: 250, payoutMethod: 'upi', payoutDestination: 'creator@okaxis' }),
  });
  assert.equal(tinyPayout.status, 400);

  // Valid payout queued
  const payout = await api('/api/monetization/payout', {
    method: 'POST', headers, body: JSON.stringify({ amount: 1500, payoutMethod: 'upi', payoutDestination: 'creator@okaxis' }),
  });
  assert.equal(payout.status, 201);

  // Admin approves payout & issues strike -> future withdrawals frozen!
  await api(`/api/admin/payouts/${payout.json.id}`, {
    method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ status: 'paid' }),
  });
  await api('/api/admin/strikes', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ userId, severity: 'strike', reason: 'Unlicensed audio test drill' }),
  });
  const frozen = await api('/api/monetization/payout', {
    method: 'POST', headers, body: JSON.stringify({ amount: 1200, payoutMethod: 'upi', payoutDestination: 'creator@okaxis' }),
  });
  assert.equal(frozen.status, 403);

  const csv = await api('/api/admin/analytics/export', { headers: adminHeaders });
  assert.equal(csv.status, 200);
  const audit = await api('/api/super-admin/audit-logs', { headers: adminHeaders });
  assert.ok(audit.json.logs.length >= 3);
});

test('NexGuard copyright detector blocks piracy rips, flags claims, and enforces official origin RBAC', async () => {
  const headers = { Authorization: `Bearer ${userToken}` };

  // Community user attempting to mark upload as 'official' is downgraded to 'community'
  const origTest = await api('/api/content/upload', {
    method: 'POST', headers,
    body: JSON.stringify({ title: 'My Vlog Episode 1', contentOrigin: 'official', nexguardDeclared: true }),
  });
  assert.equal(origTest.status, 201);
  assert.equal(origTest.json.item.contentOrigin, 'community');

  // Piracy rip upload blocked automatically (risk >= 70)
  const pirated = await api('/api/content/upload', {
    method: 'POST', headers,
    body: JSON.stringify({ title: 'Movie HDRip Leaked Full Movie Free Download', nexguardDeclared: true }),
  });
  assert.equal(pirated.status, 409);
  assert.equal(pirated.json.detection.action, 'block');

  // Suspicious re-upload triggers automated Copyright Claim & pending review (risk 30-69)
  const claimed = await api('/api/content/upload', {
    method: 'POST', headers,
    body: JSON.stringify({ title: 'Highlight Clip re-upload test', nexguardDeclared: true }),
  });
  assert.equal(claimed.status, 201);
  assert.equal(claimed.json.moderationStatus, 'pending');
  assert.ok(claimed.json.claimCreated);

  // Creator submits dispute
  const dispute = await api(`/api/copyright/claims/${claimed.json.claimCreated.id}/dispute`, {
    method: 'POST', headers,
    body: JSON.stringify({ disputeNote: 'I own the original source footage.' }),
  });
  assert.equal(dispute.status, 200);
  assert.equal(dispute.json.disputed, true);
});
