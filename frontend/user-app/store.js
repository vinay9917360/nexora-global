/* NexOra Global — Dual-Mode Persistence Store v2.0
 * Enforces mandatory OTP verification, auth-gated uploads/posts/shows/checkout,
 * multi-method checkout (UPI/Card/NetBanking/Wallet/International),
 * creator monetization policy + KYC + payout requests, and real IndexedDB media persistence.
 */
(function () {
  const LS_KEY = 'nexora_state_v2';
  const IDB_NAME = 'nexora_media_v2';
  const IDB_STORE = 'blobs';

  function openMediaDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveBlob(id, blob) {
    const db = await openMediaDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadBlobUrl(id) {
    try {
      const db = await openMediaDb();
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(id);
        req.onsuccess = () => resolve(req.result ? URL.createObjectURL(req.result) : null);
        req.onerror = () => resolve(null);
      });
    } catch { return null; }
  }

  function defaultLocalState() {
    return {
      user: null,
      token: null,
      accounts: {}, // email -> { name, email, phone, passwordHash, verified, otp }
      apiBase: window.NEXORA_API_BASE || 'https://nexora-global-389973467693.asia-southeast1.run.app',
      onboarded: false,
      interests: [],
      kidsSafe: false,
      originalOnly: false,
      languageFilter: 'All',
      currency: 'INR',
      watchlist: ['cnt_aether'],
      history: ['cnt_aether', 'cnt_nova_league'],
      likedContent: [],
      likedPosts: [],
      savedPosts: [],
      following: ['usr_studio'],
      customContent: [],
      customPosts: [],
      customStories: [],
      customShows: [],
      playlists: [{ id: 'ply_favs', title: 'My NexOra Favorites', itemIds: ['cnt_aether', 'cnt_observatory'] }],
      comments: JSON.parse(JSON.stringify(window.NEXORA_SEED.comments)),
      dms: {
        usr_studio: [{ from: 'them', author: 'NexOra Studios', text: 'Welcome! Sign in & verify OTP to publish originals or apply for monetization.', ts: Date.now() - 3600000 }],
      },
      tickets: [],
      transactions: [],
      subscription: null,
      supportTickets: [],
      reports: [],
      monetizationApp: null,
      payouts: [],
      notifications: JSON.parse(JSON.stringify(window.NEXORA_SEED.notifications)),
      offlineIds: [],
      sportsChat: [
        { author: 'Aarav', text: 'SpiderCam angle + live tactical board is 🔥' },
        { author: 'Priya', text: 'Loving the smooth 1080p stream!' },
      ],
    };
  }

  let state = defaultLocalState();
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch { /* ignore */ }

  let mode = 'local';
  let resolvedApi = '';
  let capabilities = { googleOAuth: false, facebookOAuth: false, liveRazorpay: false, liveStripe: false, storageDriver: 'local' };

  function persist() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch { /* quota */ }
  }

  function isValidLuhn(numStr) {
    const digits = String(numStr || '').replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) return false;
    let sum = 0, alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = parseInt(digits[i], 10);
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }

  async function detectBackend() {
    const candidates = [];
    if (state.apiBase) candidates.push(state.apiBase.replace(/\/$/, ''));
    if (window.location.protocol.startsWith('http') && !window.location.hostname.endsWith('github.io') && !window.location.hostname.endsWith('netlify.app') && !window.NexOraEnv?.isNative) {
      candidates.push('');
    }
    for (const base of candidates) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1600);
        const res = await fetch(`${base}/api/config/public`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          mode = 'api';
          resolvedApi = base;
          capabilities = data.capabilities || capabilities;
          return { mode, apiBase: resolvedApi, capabilities };
        }
      } catch { /* fallback */ }
    }
    mode = 'local';
    resolvedApi = '';
    return { mode: 'local', apiBase: '', capabilities };
  }

  async function apiFetch(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (!(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${resolvedApi}${path}`, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.payload = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---- AUTH (Mandatory OTP before login session!) ----
  async function register({ name, email, phone, password }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Enter a valid name and email address.');
    if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters.');

    if (mode === 'api') {
      return await apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify({ name, email: cleanEmail, phone, password }) });
    }
    if (state.accounts[cleanEmail]) throw new Error('Account already exists. Please Sign In.');
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    state.accounts[cleanEmail] = {
      id: `usr_${Date.now().toString(36)}`,
      name: name.trim(),
      email: cleanEmail,
      phone: phone || '',
      handle: cleanEmail.split('@')[0].replace(/[^a-z0-9_]/gi, '').toLowerCase(),
      passwordHash: simpleHash(`nx:${password}`),
      verified: false,
      otp,
      otpExpires: Date.now() + 10 * 60 * 1000,
    };
    persist();
    // NO session issued yet! User MUST verify OTP first!
    return {
      otpRequired: true,
      email: cleanEmail,
      otpHint: otp,
      message: 'Account created! Enter the 6-digit OTP code to verify & sign in.',
    };
  }

  async function verifyOtp({ email, code }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    if (mode === 'api') {
      const data = await apiFetch('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ email: cleanEmail, code: cleanCode }) });
      state.user = data.user;
      state.token = data.token;
      persist();
      return data;
    }
    const acc = state.accounts[cleanEmail];
    if (!acc) throw new Error('No pending account found for this email.');
    if (Date.now() > acc.otpExpires) throw new Error('OTP expired. Tap Resend OTP.');
    if (acc.otp !== cleanCode) throw new Error('Invalid 6-digit OTP code. Please try again.');
    acc.verified = true;
    acc.otp = null;
    state.user = {
      id: acc.id, name: acc.name, email: acc.email, phone: acc.phone,
      handle: acc.handle, isVerified: true, role: 'creator',
    };
    state.token = `local_${acc.id}`;
    persist();
    return { verified: true, user: state.user };
  }

  async function resendOtp(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (mode === 'api') {
      return await apiFetch('/api/auth/resend-otp', { method: 'POST', body: JSON.stringify({ email: cleanEmail }) });
    }
    const acc = state.accounts[cleanEmail];
    if (!acc) throw new Error('Account not found.');
    acc.otp = String(Math.floor(100000 + Math.random() * 900000));
    acc.otpExpires = Date.now() + 10 * 60 * 1000;
    persist();
    return { sent: true, otpHint: acc.otp };
  }

  async function login({ email, password }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (mode === 'api') {
      const data = await apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: cleanEmail, password }) });
      if (data.token) { state.user = data.user; state.token = data.token; persist(); }
      return data;
    }
    const acc = state.accounts[cleanEmail];
    if (!acc || acc.passwordHash !== simpleHash(`nx:${password}`)) {
      throw new Error('Invalid email or password.');
    }
    if (!acc.verified) {
      acc.otp = String(Math.floor(100000 + Math.random() * 900000));
      acc.otpExpires = Date.now() + 10 * 60 * 1000;
      persist();
      const err = new Error('OTP verification required before signing in.');
      err.payload = { otpRequired: true, email: cleanEmail, otpHint: acc.otp };
      throw err;
    }
    state.user = { id: acc.id, name: acc.name, email: acc.email, phone: acc.phone, handle: acc.handle, isVerified: true, role: 'creator' };
    state.token = `local_${acc.id}`;
    persist();
    return { user: state.user };
  }

  function isCloudSignedIn() {
    return Boolean(window.NexOraCloud && window.NexOraCloud.isReady() && window.NexOraCloud.getCurrentUser());
  }

  function scheduleCloudSync() {
    if (!isCloudSignedIn()) return;
    window.NexOraCloud.syncPrivateState(state).catch((e) => console.warn('Cloud sync failed:', e.message));
  }

  async function signInWithGoogle() {
    if (!window.NexOraCloud || !window.NexOraCloud.isReady()) {
      throw new Error('Google Cloud Sign-In is still loading. Check your internet and try again.');
    }
    const fbUser = await window.NexOraCloud.signInWithGoogle();
    if (!fbUser) return null;
    if (fbUser.privateData) {
      if (Array.isArray(fbUser.privateData.watchlist)) state.watchlist = fbUser.privateData.watchlist;
      if (Array.isArray(fbUser.privateData.history)) state.history = fbUser.privateData.history;
      if (Array.isArray(fbUser.privateData.likedContent)) state.likedContent = fbUser.privateData.likedContent;
      if (Array.isArray(fbUser.privateData.following)) state.following = fbUser.privateData.following;
      if (Array.isArray(fbUser.privateData.playlists)) state.playlists = fbUser.privateData.playlists;
    }
    state.user = {
      id: fbUser.uid,
      uid: fbUser.uid,
      name: fbUser.name,
      email: fbUser.email,
      handle: fbUser.handle,
      photoURL: fbUser.photoURL,
      isVerified: true,
      provider: 'google',
      role: 'creator',
    };
    state.token = `fb_${fbUser.uid}`;
    persist();
    return { user: state.user };
  }

  async function logout() {
    if (window.NexOraCloud && window.NexOraCloud.getCurrentUser()) {
      try { await window.NexOraCloud.signOutFirebase(); } catch { /* ignore */ }
    }
    if (mode === 'api' && state.token && !String(state.token).startsWith('fb_')) {
      try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    }
    state.user = null;
    state.token = null;
    persist();
  }

  // ---- CONTENT, STORIES, POSTS, SHOWS ----
  async function getAllContent() {
    const merged = [];
    const seen = new Set();
    if (isCloudSignedIn()) {
      try {
        const cloudItems = await window.NexOraCloud.fetchPublicContents();
        for (const it of cloudItems) { if (!seen.has(it.id)) { seen.add(it.id); merged.push(it); } }
      } catch (e) { console.warn('Cloud content load failed:', e.message); }
    }
    if (mode === 'api') {
      try {
        const apiItems = (await apiFetch('/api/content')).items || [];
        for (const it of apiItems) { if (!seen.has(it.id)) { seen.add(it.id); merged.push(it); } }
        if (merged.length) return merged;
      } catch { /* fall through */ }
    }
    for (const item of state.customContent) {
      if (seen.has(item.id)) continue;
      const copy = { ...item };
      if (item.blobKey) {
        const url = await loadBlobUrl(item.blobKey);
        if (url) { copy.mediaUrl = url; if (item.isImage) copy.thumbnailUrl = url; }
      }
      seen.add(copy.id);
      merged.push(copy);
    }
    for (const s of window.NEXORA_SEED.content) {
      if (!seen.has(s.id)) merged.push(s);
    }
    return merged;
  }

  async function getPosts() {
    const merged = [];
    const seen = new Set();
    if (isCloudSignedIn()) {
      try {
        const cloudPosts = await window.NexOraCloud.fetchPublicPosts();
        for (const p of cloudPosts) { if (!seen.has(p.id)) { seen.add(p.id); merged.push(p); } }
      } catch (e) { console.warn('Cloud posts load failed:', e.message); }
    }
    if (mode === 'api') {
      try {
        const apiPosts = (await apiFetch('/api/social/posts')).posts || [];
        for (const p of apiPosts) { if (!seen.has(p.id)) { seen.add(p.id); merged.push(p); } }
        if (merged.length) return merged;
      } catch { /* fall through */ }
    }
    for (const p of state.customPosts) {
      if (seen.has(p.id)) continue;
      const copy = { ...p };
      if (p.blobKey) { const url = await loadBlobUrl(p.blobKey); if (url) copy.media_url = url; }
      seen.add(copy.id);
      merged.push(copy);
    }
    for (const sp of window.NEXORA_SEED.posts) {
      if (!seen.has(sp.id)) merged.push(sp);
    }
    return merged;
  }

  async function getStories() {
    const custom = [];
    for (const s of state.customStories) {
      const copy = { ...s };
      if (s.blobKey) { const url = await loadBlobUrl(s.blobKey); if (url) copy.mediaUrl = url; }
      custom.push(copy);
    }
    return [...custom, ...window.NEXORA_SEED.stories];
  }

  async function getShows() {
    if (mode === 'api') {
      try { return (await apiFetch('/api/shows')).shows || []; } catch { /* fall through */ }
    }
    return [...state.customShows, ...window.NEXORA_SEED.shows];
  }

  async function uploadMedia({ title, description, type, categorySlug, file, isKidsSafe, nexguardDeclared }) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (!nexguardDeclared) throw new Error('Please accept the NexGuard™ Originality Declaration.');
    if (isCloudSignedIn()) {
      const { item, isVideoFallback } = await window.NexOraCloud.saveContent({ title, description, type, categorySlug, file, isKidsSafe });
      return {
        item,
        message: isVideoFallback
          ? 'Saved to Cloud Firestore! (Note: raw large video files need Cloud Storage/R2; cover & metadata stay synced across reinstalls.)'
          : '☁️ Published to Cloud Firestore — persists across reinstalls & all devices!',
      };
    }
    if (mode === 'api') {
      const fd = new FormData();
      fd.append('title', title); fd.append('description', description); fd.append('type', type);
      fd.append('categorySlug', categorySlug); fd.append('isKidsSafe', String(Boolean(isKidsSafe)));
      fd.append('nexguardDeclared', 'true');
      if (file) fd.append('media', file);
      return await apiFetch('/api/content/upload', { method: 'POST', body: fd });
    }
    const id = `cnt_usr_${Date.now().toString(36)}`;
    let blobKey = null, isImage = false;
    let mediaUrl = type === 'short' ? 'assets/videos/reel-neon.mp4' : 'assets/videos/creator-doc.mp4';
    let thumbnailUrl = type === 'short' ? 'assets/images/reel-neon.jpg' : 'assets/images/creator-doc.jpg';
    if (file) {
      blobKey = `blob_${id}`; await saveBlob(blobKey, file);
      isImage = file.type.startsWith('image/');
      const url = URL.createObjectURL(file);
      mediaUrl = url; if (isImage) thumbnailUrl = url;
    }
    const item = {
      id, title, description: description || 'Original creator upload on NexOra.',
      type, categorySlug: categorySlug || (type === 'short' ? 'shorts' : 'creators'),
      tags: ['original', 'creator'], thumbnailUrl, mediaUrl, blobKey, isImage,
      durationLabel: isImage ? 'PHOTO' : 'HD', language: 'Original', ageRating: isKidsSafe ? 'U' : 'U/A 13+',
      isKidsSafe: Boolean(isKidsSafe), isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'Original HD', creatorId: state.user.id, creatorName: state.user.name,
      nexguardLicense: 'NexGuard™ Verified Upload', viewsCount: 1, likesCount: 0, ratingAvg: 5.0, isUserUpload: true,
    };
    state.customContent.unshift({ ...item, mediaUrl: isImage ? '' : item.mediaUrl, thumbnailUrl: isImage ? '' : item.thumbnailUrl });
    persist();
    return { item, message: 'Published locally! Sign in with Google to save permanently in the cloud.' };
  }

  async function addPost({ caption, file }) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (isCloudSignedIn()) {
      return await window.NexOraCloud.savePost({ caption, file });
    }
    if (mode === 'api') return await apiFetch('/api/social/posts', { method: 'POST', body: JSON.stringify({ caption }) });
    const id = `pst_${Date.now().toString(36)}`;
    let blobKey = null, media_url = 'assets/images/hero-cinema.jpg';
    if (file) { blobKey = `blob_${id}`; await saveBlob(blobKey, file); media_url = URL.createObjectURL(file); }
    const tags = (caption.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) => t.slice(1));
    const post = { id, author_name: state.user.name, author_handle: state.user.handle, caption, media_url: blobKey ? '' : media_url, blobKey, hashtags: tags, likes_count: 0, nexguardVerified: true };
    state.customPosts.unshift(post); persist();
    return { post: { ...post, media_url } };
  }

  async function addStory({ caption, file }) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    const id = `str_${Date.now().toString(36)}`;
    let blobKey = null, mediaUrl = 'assets/images/reel-neon.jpg';
    if (file) { blobKey = `blob_${id}`; await saveBlob(blobKey, file); mediaUrl = URL.createObjectURL(file); }
    state.customStories.unshift({ id, author: state.user.name, caption: caption || 'My Story', mediaUrl: blobKey ? '' : mediaUrl, blobKey });
    persist();
  }

  async function createShow({ title, description, category, venue, priceInr, capacity }) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (mode === 'api') {
      return await apiFetch('/api/shows', { method: 'POST', body: JSON.stringify({ title, description, category, venue, priceInr, priceUsd: Number((priceInr / 84).toFixed(2)), capacity }) });
    }
    const show = {
      id: `shw_${Date.now().toString(36)}`, title, description: description || 'Live show on NexOra.',
      category: category || 'Watch Party', host_name: state.user.name, venue: venue || 'Global Virtual Arena',
      banner_url: 'assets/images/live-concert.jpg', scheduled_at: new Date(Date.now() + 3 * 86400000).toISOString(),
      price_inr: Number(priceInr || 0), price_usd: Number((Number(priceInr || 0) / 84).toFixed(2)),
      capacity: Number(capacity || 300), sold_count: 1,
    };
    state.customShows.unshift(show); persist();
    return { show };
  }

  // ---- 2-STEP MULTI-METHOD CHECKOUT ----
  async function initiateCheckout(plan, couponCode = '') {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (mode === 'api') {
      return await apiFetch('/api/payments/checkout/initiate', {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id, currency: state.currency, couponCode }),
      });
    }
    const subtotal = state.currency === 'USD' ? Number(plan.price_usd) : Number(plan.price_inr);
    const code = String(couponCode || '').trim().toUpperCase();
    let discount = 0, applied = null;
    if (code) {
      const pct = window.NEXORA_SEED.coupons[code];
      if (!pct) throw new Error('Invalid coupon code. Try NEXORA50 or GLOBAL25.');
      discount = Number((subtotal * (pct / 100)).toFixed(2));
      applied = code;
    }
    const taxable = Math.max(0, Number((subtotal - discount).toFixed(2)));
    const tax = state.currency === 'INR' && taxable > 0 ? Number((taxable * 0.18).toFixed(2)) : 0;
    const total = Number((taxable + tax).toFixed(2));
    return {
      intentId: `pay_${Date.now().toString(36)}`,
      planId: plan.id, planName: plan.name, quality: plan.quality,
      currency: state.currency, subtotal, discount, tax, total,
      couponApplied: applied, sandboxMode: true,
    };
  }

  function hasLiveGateway() {
    return mode === 'api' && Boolean(capabilities.liveRazorpay || capabilities.liveStripe);
  }

  async function confirmCheckout(intent, paymentMethod, paymentDetails, options = {}) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (mode === 'api' && hasLiveGateway()) {
      const res = await apiFetch('/api/payments/checkout/confirm', {
        method: 'POST',
        body: JSON.stringify({ intentId: intent.intentId, paymentMethod, paymentDetails }),
      });
      state.subscription = res.subscription;
      state.transactions.unshift({
        invoice: res.invoiceNumber, kind: 'Subscription', label: `${res.subscription.planName} (${paymentMethod.toUpperCase()})`,
        amount: res.amountCharged, currency: res.currency, date: new Date().toLocaleDateString(),
      });
      persist();
      return res;
    }
    // Validate payment details strictly first!
    let ref = 'FREE';
    if (intent.total > 0) {
      if (paymentMethod === 'upi') {
        const upi = String(paymentDetails.upiId || '').trim();
        if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upi)) throw new Error('Enter a valid UPI ID (e.g. yourname@okaxis).');
        ref = `UPI:${upi}`;
      } else if (paymentMethod === 'card') {
        const digits = String(paymentDetails.cardNumber || '').replace(/\D/g, '');
        if (!paymentDetails.holderName) throw new Error('Enter cardholder name.');
        if (!isValidLuhn(digits)) throw new Error('Enter a valid card number.');
        if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(paymentDetails.expiry || '').trim())) throw new Error('Enter expiry as MM/YY.');
        if (!/^\d{3,4}$/.test(String(paymentDetails.cvv || '').trim())) throw new Error('Enter 3 or 4 digit CVV.');
        ref = `CARD:****${digits.slice(-4)}`;
      } else if (paymentMethod === 'netbanking') {
        if (!paymentDetails.bank) throw new Error('Select a bank.');
        ref = `NB:${paymentDetails.bank}`;
      } else if (paymentMethod === 'wallet') {
        if (!paymentDetails.wallet) throw new Error('Select a wallet.');
        ref = `WALLET:${paymentDetails.wallet}`;
      } else {
        ref = 'INTL:PENDING';
      }

      // NEVER auto-purchase a paid plan when no live Razorpay/Stripe gateway is connected!
      if (!hasLiveGateway() && !options.allowTestPreview) {
        const err = new Error('Live payment gateway is not connected yet. No money was charged.');
        err.code = 'GATEWAY_NOT_CONNECTED';
        err.paymentRef = ref;
        err.paymentMethod = paymentMethod;
        err.paymentDetails = paymentDetails;
        throw err;
      }
    }

    const isTestPreview = intent.total > 0 && !hasLiveGateway();
    const sub = {
      planId: intent.planId,
      planName: intent.planName,
      quality: intent.quality,
      isTestPreview,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    };
    state.subscription = sub;
    const invoice = `${isTestPreview ? 'TEST' : 'INV'}-${Date.now().toString(36).toUpperCase()}`;
    state.transactions.unshift({
      invoice,
      kind: isTestPreview ? 'Test Preview' : 'Subscription',
      label: isTestPreview
        ? `${intent.planName} · TEST PREVIEW (₹0 Charged)`
        : `${intent.planName} · ${ref}${intent.couponApplied ? ` (${intent.couponApplied})` : ''}`,
      amount: isTestPreview ? 0 : intent.total,
      currency: intent.currency,
      date: new Date().toLocaleDateString(),
    });
    persist();
    return {
      subscription: sub,
      amountCharged: isTestPreview ? 0 : intent.total,
      quotedTotal: intent.total,
      currency: intent.currency,
      tax: intent.tax,
      paymentRef: isTestPreview ? `TEST:${ref}` : ref,
      invoiceNumber: invoice,
      sandboxMode: isTestPreview,
      isTestPreview,
    };
  }

  async function bookShow(show, quantity = 1, options = {}) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (mode === 'api' && hasLiveGateway()) {
      return await apiFetch(`/api/shows/${show.id}/book`, { method: 'POST', body: JSON.stringify({ quantity, currency: state.currency }) });
    }
    const unit = state.currency === 'USD' ? Number(show.price_usd) : Number(show.price_inr);
    const amountPaid = Number((unit * quantity).toFixed(2));
    if (amountPaid > 0 && !hasLiveGateway() && !options.allowTestPreview) {
      const err = new Error('Live payment gateway is not connected yet. No money was charged for this ticket.');
      err.code = 'GATEWAY_NOT_CONNECTED';
      throw err;
    }
    const isTestPreview = amountPaid > 0 && !hasLiveGateway();
    const passCode = `${isTestPreview ? 'TEST' : 'NXR'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const ticket = { id: `tkt_${Date.now().toString(36)}`, showId: show.id, showTitle: show.title, venue: show.venue, scheduledAt: show.scheduled_at, passCode, quantity, amountPaid: isTestPreview ? 0 : amountPaid, currency: state.currency, isTestPreview, qrSvg: window.generateNexOraQrSvg(passCode) };
    state.tickets.unshift(ticket);
    const invoice = `${isTestPreview ? 'TEST' : 'INV'}-${Date.now().toString(36).toUpperCase()}`;
    state.transactions.unshift({ invoice, kind: isTestPreview ? 'Test Pass' : 'Event Ticket', label: `${show.title} (×${quantity})${isTestPreview ? ' · TEST PREVIEW (₹0)' : ''}`, amount: isTestPreview ? 0 : amountPaid, currency: state.currency, date: new Date().toLocaleDateString() });
    persist();
    return { ticket, invoiceNumber: invoice, isTestPreview };
  }

  async function applyMonetization({ kycName, kycPan, tier, payoutMethod, payoutDestination }) {
    if (!state.user) throw new Error('AUTH_REQUIRED');
    if (isCloudSignedIn()) {
      const res = await window.NexOraCloud.saveMonetizationApplication({ kycName, kycPan, tier, payoutMethod, payoutDestination });
      state.monetizationApp = res.application;
      persist();
      return { application: res.application, message: '☁️ Partner Program & KYC application saved to Cloud Firestore!' };
    }
    if (mode === 'api') {
      return await apiFetch('/api/monetization/apply', { method: 'POST', body: JSON.stringify({ kycName, kycPan, tier, payoutMethod, payoutDestination }) });
    }
    state.monetizationApp = { tier, status: 'pending', kyc_name: kycName, kyc_pan_last4: String(kycPan || '').slice(-4), payout_method: payoutMethod, payout_destination: payoutDestination, created_at: new Date().toLocaleDateString() };
    persist();
    return { application: state.monetizationApp, message: 'Partner Program & KYC application submitted locally.' };
  }

  async function submitTicket({ subject, message, priority }) {
    if (isCloudSignedIn()) {
      const t = await window.NexOraCloud.saveTicket({ subject, message, priority });
      state.supportTickets.unshift(t); persist(); return t;
    }
    if (mode === 'api') return await apiFetch('/api/support/tickets', { method: 'POST', body: JSON.stringify({ subject, message, priority }) });
    const t = { id: `sup_${Date.now().toString(36)}`, subject, message, priority, status: 'open', createdAt: new Date().toLocaleString() };
    state.supportTickets.unshift(t); persist(); return t;
  }

  async function submitReport({ targetType, targetId, reason, details }) {
    if (isCloudSignedIn()) {
      const r = await window.NexOraCloud.saveReport({ targetType, targetId, reason, details });
      state.reports.unshift(r); persist(); return r;
    }
    if (mode === 'api') return await apiFetch('/api/reports', { method: 'POST', body: JSON.stringify({ targetType, targetId, reason, details }) });
    const r = { id: `rpt_${Date.now().toString(36)}`, targetType, targetId, reason, details, status: 'open', createdAt: new Date().toLocaleString() };
    state.reports.unshift(r); persist(); return r;
  }

  window.NexOraStore = {
    getState: () => state,
    getMode: () => mode,
    getApiBase: () => resolvedApi,
    getCapabilities: () => capabilities,
    isCloudSignedIn,
    hasLiveGateway,
    persist,
    detectBackend,
    apiFetch,
    register,
    verifyOtp,
    resendOtp,
    login,
    signInWithGoogle,
    logout,
    getAllContent,
    getPosts,
    getStories,
    getShows,
    uploadMedia,
    addPost,
    addStory,
    createShow,
    initiateCheckout,
    confirmCheckout,
    bookShow,
    applyMonetization,
    submitTicket,
    submitReport,
    toggleWatchlist(id) {
      const idx = state.watchlist.indexOf(id);
      if (idx >= 0) state.watchlist.splice(idx, 1); else state.watchlist.unshift(id);
      persist();
      scheduleCloudSync();
      if (mode === 'api' && state.token && !String(state.token).startsWith('fb_')) apiFetch(`/api/watchlist/${id}`, { method: 'POST' }).catch(() => {});
      return idx < 0;
    },
    toggleLikeContent(id) {
      const idx = state.likedContent.indexOf(id);
      if (idx >= 0) state.likedContent.splice(idx, 1); else state.likedContent.push(id);
      persist();
      scheduleCloudSync();
      if (mode === 'api' && state.token && !String(state.token).startsWith('fb_')) apiFetch(`/api/content/${id}/react`, { method: 'POST', body: JSON.stringify({ reaction: 'like' }) }).catch(() => {});
      return idx < 0;
    },
    toggleFollow(id) {
      const idx = state.following.indexOf(id);
      if (idx >= 0) state.following.splice(idx, 1); else state.following.push(id);
      persist();
      scheduleCloudSync();
      if (mode === 'api' && state.token && !String(state.token).startsWith('fb_')) apiFetch(`/api/creators/${id}/follow`, { method: 'POST' }).catch(() => {});
      return idx < 0;
    },
    addHistory(id) {
      state.history = [id, ...state.history.filter((x) => x !== id)].slice(0, 20);
      persist();
      scheduleCloudSync();
      if (mode === 'api') apiFetch(`/api/content/${id}/view`, { method: 'POST', body: '{}' }).catch(() => {});
    },
    addComment(contentId, body) {
      if (!state.user) throw new Error('AUTH_REQUIRED');
      const c = { id: `c_${Date.now()}`, author_name: state.user.name, body, created_at: 'Just now' };
      state.comments[contentId] = [c, ...(state.comments[contentId] || [])];
      persist();
      if (isCloudSignedIn()) window.NexOraCloud.saveComment(contentId, body).catch(() => {});
      else if (mode === 'api' && state.token) apiFetch(`/api/content/${contentId}/comments`, { method: 'POST', body: JSON.stringify({ body }) }).catch(() => {});
      return c;
    },
    addDm(peerId, text) {
      if (!state.user) throw new Error('AUTH_REQUIRED');
      state.dms[peerId] = state.dms[peerId] || [];
      state.dms[peerId].push({ from: 'me', author: state.user.name, text, ts: Date.now() });
      persist();
      if (mode === 'api' && state.token && !String(state.token).startsWith('fb_')) apiFetch(`/api/messages/${peerId}`, { method: 'POST', body: JSON.stringify({ body: text }) }).catch(() => {});
    },
    createPlaylist(title) {
      if (!title) return;
      state.playlists.unshift({ id: `ply_${Date.now().toString(36)}`, title, itemIds: [] });
      persist();
      scheduleCloudSync();
    },
  };
})();
