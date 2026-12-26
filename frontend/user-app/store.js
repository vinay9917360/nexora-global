/* NexOra Global — Dual-Mode Persistence Store
 * Automatically connects to the live Express/PostgreSQL/SQLite REST API when reachable.
 * Gracefully persists everything locally (localStorage + IndexedDB for real video/photo blobs)
 * when running statically on GitHub Pages, Netlify, or offline inside the Android APK.
 */
(function () {
  const LS_KEY = 'nexora_state_v1';
  const IDB_NAME = 'nexora_media_v1';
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
    } catch {
      return null;
    }
  }

  function defaultLocalState() {
    return {
      user: null,
      token: null,
      apiBase: window.NEXORA_API_BASE || '',
      onboarded: false,
      interests: [],
      kidsSafe: false,
      originalOnly: false,
      currency: 'INR',
      watchlist: ['cnt_aether'],
      history: ['cnt_aether', 'cnt_nova_league'],
      likedContent: [],
      likedPosts: [],
      following: ['usr_studio'],
      blocked: [],
      customContent: [],
      customPosts: [],
      customShows: [],
      comments: JSON.parse(JSON.stringify(window.NEXORA_SEED.comments)),
      reviews: {},
      dms: {
        usr_studio: [
          { from: 'them', author: 'NexOra Studios', text: 'Welcome to NexOra Global! Need help featuring your original video or Reel?', ts: Date.now() - 3600000 },
        ],
      },
      tickets: [],
      transactions: [],
      subscription: null,
      supportTickets: [],
      reports: [],
      notifications: JSON.parse(JSON.stringify(window.NEXORA_SEED.notifications)),
      offlineIds: [],
      sportsChat: [
        { author: 'Aarav', text: 'That SpiderCam angle is unreal!!' },
        { author: 'Priya', text: 'Who else is watching on the phone browser with zero download?' },
      ],
    };
  }

  let state = defaultLocalState();
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch { /* ignore */ }

  let mode = 'local'; // 'api' | 'local'
  let resolvedApi = '';

  function persist() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch { /* quota fallback */ }
  }

  async function detectBackend() {
    const candidates = [];
    if (state.apiBase) candidates.push(state.apiBase.replace(/\/$/, ''));
    if (window.location.protocol.startsWith('http') && !window.location.hostname.endsWith('github.io') && !window.location.hostname.endsWith('netlify.app')) {
      candidates.push('');
    }
    for (const base of candidates) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1600);
        const res = await fetch(`${base}/api/health`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (data?.status === 'ok') {
            mode = 'api';
            resolvedApi = base;
            return { mode, apiBase: resolvedApi, health: data };
          }
        }
      } catch { /* fallback to local */ }
    }
    mode = 'local';
    resolvedApi = '';
    return { mode: 'local', apiBase: '' };
  }

  async function apiFetch(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (!(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${resolvedApi}${path}`, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function getAllContent() {
    if (mode === 'api') {
      try {
        const data = await apiFetch('/api/content');
        return data.items || [];
      } catch { /* fall through */ }
    }
    const hydratedCustom = [];
    for (const item of state.customContent) {
      const copy = { ...item };
      if (item.blobKey) {
        const url = await loadBlobUrl(item.blobKey);
        if (url) {
          copy.mediaUrl = url;
          if (item.isImage) copy.thumbnailUrl = url;
        }
      }
      hydratedCustom.push(copy);
    }
    return [...hydratedCustom, ...window.NEXORA_SEED.content];
  }

  async function getPosts() {
    if (mode === 'api') {
      try {
        const data = await apiFetch('/api/social/posts');
        return data.posts || [];
      } catch { /* fall through */ }
    }
    const custom = [];
    for (const p of state.customPosts) {
      const copy = { ...p };
      if (p.blobKey) {
        const url = await loadBlobUrl(p.blobKey);
        if (url) copy.media_url = url;
      }
      custom.push(copy);
    }
    return [...custom, ...window.NEXORA_SEED.posts];
  }

  async function getShows() {
    if (mode === 'api') {
      try {
        const data = await apiFetch('/api/shows');
        return data.shows || [];
      } catch { /* fall through */ }
    }
    return [...state.customShows, ...window.NEXORA_SEED.shows];
  }

  async function uploadMedia({ title, description, type, categorySlug, file, isKidsSafe, nexguardDeclared }) {
    if (!nexguardDeclared) throw new Error('Please confirm the NexGuard™ Originality Declaration.');
    if (mode === 'api') {
      if (!state.token) throw new Error('Please sign in first to publish to the cloud server.');
      const fd = new FormData();
      fd.append('title', title);
      fd.append('description', description);
      fd.append('type', type);
      fd.append('categorySlug', categorySlug);
      fd.append('isKidsSafe', String(Boolean(isKidsSafe)));
      fd.append('nexguardDeclared', 'true');
      if (file) fd.append('media', file);
      return await apiFetch('/api/content/upload', { method: 'POST', body: fd });
    }
    const id = `cnt_usr_${Date.now().toString(36)}`;
    let blobKey = null;
    let isImage = false;
    let mediaUrl = type === 'short' ? 'assets/videos/reel-neon.mp4' : 'assets/videos/creator-doc.mp4';
    let thumbnailUrl = type === 'short' ? 'assets/images/reel-neon.jpg' : 'assets/images/creator-doc.jpg';
    if (file) {
      blobKey = `blob_${id}`;
      await saveBlob(blobKey, file);
      isImage = file.type.startsWith('image/');
      const url = URL.createObjectURL(file);
      mediaUrl = url;
      if (isImage) thumbnailUrl = url;
    }
    const item = {
      id, title, description: description || 'Original creator upload published on NexOra.',
      type, categorySlug: categorySlug || (type === 'short' ? 'shorts' : 'creators'),
      subcategory: 'Original', tags: ['original', 'creator'],
      thumbnailUrl, mediaUrl, blobKey, isImage,
      durationLabel: isImage ? 'PHOTO' : 'USER HD',
      language: 'Original', ageRating: isKidsSafe ? 'U' : 'U/A 13+',
      isKidsSafe: Boolean(isKidsSafe), isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'Original HD', creatorId: state.user?.id || 'local_creator',
      creatorName: state.user?.name || 'You (Creator)',
      nexguardLicense: 'NexGuard™ Original License',
      viewsCount: 1, likesCount: 0, ratingAvg: 5.0, isUserUpload: true,
    };
    state.customContent.unshift({ ...item, mediaUrl: isImage ? '' : item.mediaUrl, thumbnailUrl: isImage ? '' : item.thumbnailUrl });
    persist();
    return { item, moderationStatus: 'published', message: 'Published! Saved persistently with NexGuard™ Originality Shield.' };
  }

  async function addPost({ caption, file }) {
    if (mode === 'api' && state.token) {
      return await apiFetch('/api/social/posts', { method: 'POST', body: JSON.stringify({ caption }) });
    }
    const id = `pst_${Date.now().toString(36)}`;
    let blobKey = null;
    let media_url = 'assets/images/hero-cinema.jpg';
    if (file) {
      blobKey = `blob_${id}`;
      await saveBlob(blobKey, file);
      media_url = URL.createObjectURL(file);
    }
    const tags = (caption.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) => t.slice(1));
    const post = {
      id, author_name: state.user?.name || 'You (Creator)',
      author_handle: state.user?.handle || 'nexora_member',
      caption, media_url: blobKey ? '' : media_url, blobKey,
      hashtags: tags, likes_count: 0, nexguardVerified: true,
    };
    state.customPosts.unshift(post);
    persist();
    return { post: { ...post, media_url } };
  }

  async function createShow({ title, description, category, venue, scheduledAt, priceInr, capacity }) {
    if (mode === 'api' && state.token) {
      return await apiFetch('/api/shows', {
        method: 'POST',
        body: JSON.stringify({ title, description, category, venue, scheduledAt, priceInr, priceUsd: Number((priceInr / 84).toFixed(2)), capacity }),
      });
    }
    const show = {
      id: `shw_${Date.now().toString(36)}`,
      title, description: description || 'Original live show hosted on NexOra.',
      category: category || 'Watch Party',
      host_name: state.user?.name || 'You (Organizer)',
      venue: venue || 'Global Virtual Arena',
      banner_url: 'assets/images/live-concert.jpg',
      scheduled_at: scheduledAt || new Date(Date.now() + 3 * 86400000).toISOString(),
      price_inr: Number(priceInr || 0),
      price_usd: Number((Number(priceInr || 0) / 84).toFixed(2)),
      capacity: Number(capacity || 300), sold_count: 1,
    };
    state.customShows.unshift(show);
    persist();
    return { show };
  }

  async function bookShow(show, quantity = 1) {
    if (mode === 'api' && state.token) {
      return await apiFetch(`/api/shows/${show.id}/book`, {
        method: 'POST',
        body: JSON.stringify({ quantity, currency: state.currency }),
      });
    }
    const unit = state.currency === 'USD' ? Number(show.price_usd) : Number(show.price_inr);
    const amountPaid = Number((unit * quantity).toFixed(2));
    const passCode = `NXR-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const ticket = {
      id: `tkt_${Date.now().toString(36)}`,
      showId: show.id, showTitle: show.title, venue: show.venue,
      scheduledAt: show.scheduled_at, passCode, quantity, amountPaid,
      currency: state.currency, qrSvg: window.generateNexOraQrSvg(passCode),
    };
    state.tickets.unshift(ticket);
    const invoice = `INV-${Date.now().toString(36).toUpperCase()}`;
    state.transactions.unshift({
      invoice, kind: 'Event Ticket', label: `${show.title} (×${quantity})`,
      amount: amountPaid, currency: state.currency, date: new Date().toLocaleDateString(),
    });
    persist();
    return { ticket, invoiceNumber: invoice };
  }

  async function subscribe(plan, couponCode = '') {
    if (mode === 'api' && state.token) {
      const res = await apiFetch('/api/payments/subscribe', {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id, currency: state.currency, couponCode }),
      });
      state.subscription = res.subscription;
      persist();
      return res;
    }
    let amount = state.currency === 'USD' ? Number(plan.price_usd) : Number(plan.price_inr);
    const cleanCode = String(couponCode || '').trim().toUpperCase();
    let applied = null;
    if (cleanCode && window.NEXORA_SEED.coupons[cleanCode]) {
      amount = Number((amount * (1 - window.NEXORA_SEED.coupons[cleanCode] / 100)).toFixed(2));
      applied = cleanCode;
    }
    const sub = { planId: plan.id, planName: plan.name, quality: plan.quality, expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() };
    state.subscription = sub;
    const invoice = `INV-${Date.now().toString(36).toUpperCase()}`;
    state.transactions.unshift({
      invoice, kind: 'Subscription', label: `${plan.name}${applied ? ` (${applied})` : ''}`,
      amount, currency: state.currency, date: new Date().toLocaleDateString(),
    });
    persist();
    return { subscription: sub, amountCharged: amount, currency: state.currency, couponApplied: applied, invoiceNumber: invoice };
  }

  async function register({ name, email, phone, password }) {
    if (mode === 'api') {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, password }),
      });
      state.user = data.user;
      state.token = data.token;
      persist();
      return data;
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    state.user = {
      id: `usr_${Date.now().toString(36)}`,
      name, email, phone: phone || '',
      handle: email.split('@')[0].replace(/[^a-z0-9_]/gi, '').toLowerCase(),
      isVerified: false, mfaEnabled: false, role: 'creator',
    };
    persist();
    return { user: state.user, otpRequired: true, otpHint: otp, message: 'Account created! Verify using the 6-digit OTP code.' };
  }

  async function login({ email, password }) {
    if (mode === 'api') {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (data.token) {
        state.user = data.user;
        state.token = data.token;
        persist();
      }
      return data;
    }
    state.user = state.user || {
      id: `usr_${Date.now().toString(36)}`,
      name: email.split('@')[0], email, handle: email.split('@')[0],
      isVerified: true, role: 'creator',
    };
    persist();
    return { user: state.user };
  }

  async function logout() {
    if (mode === 'api' && state.token) {
      try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    }
    state.user = null;
    state.token = null;
    persist();
  }

  async function submitTicket({ subject, message, priority }) {
    if (mode === 'api') {
      return await apiFetch('/api/support/tickets', { method: 'POST', body: JSON.stringify({ subject, message, priority }) });
    }
    const t = { id: `sup_${Date.now().toString(36)}`, subject, message, priority, status: 'open', createdAt: new Date().toLocaleString() };
    state.supportTickets.unshift(t);
    persist();
    return t;
  }

  async function submitReport({ targetType, targetId, reason, details }) {
    if (mode === 'api') {
      return await apiFetch('/api/reports', { method: 'POST', body: JSON.stringify({ targetType, targetId, reason, details }) });
    }
    const r = { id: `rpt_${Date.now().toString(36)}`, targetType, targetId, reason, details, status: 'open', createdAt: new Date().toLocaleString() };
    state.reports.unshift(r);
    persist();
    return r;
  }

  window.NexOraStore = {
    getState: () => state,
    getMode: () => mode,
    getApiBase: () => resolvedApi,
    persist,
    detectBackend,
    apiFetch,
    getAllContent,
    getPosts,
    getShows,
    uploadMedia,
    addPost,
    createShow,
    bookShow,
    subscribe,
    register,
    login,
    logout,
    submitTicket,
    submitReport,
    toggleWatchlist(id) {
      const idx = state.watchlist.indexOf(id);
      if (idx >= 0) state.watchlist.splice(idx, 1); else state.watchlist.unshift(id);
      persist();
      if (mode === 'api' && state.token) apiFetch(`/api/watchlist/${id}`, { method: 'POST' }).catch(() => {});
      return idx < 0;
    },
    toggleLikeContent(id) {
      const idx = state.likedContent.indexOf(id);
      if (idx >= 0) state.likedContent.splice(idx, 1); else state.likedContent.push(id);
      persist();
      if (mode === 'api' && state.token) apiFetch(`/api/content/${id}/react`, { method: 'POST', body: JSON.stringify({ reaction: 'like' }) }).catch(() => {});
      return idx < 0;
    },
    toggleFollow(id) {
      const idx = state.following.indexOf(id);
      if (idx >= 0) state.following.splice(idx, 1); else state.following.push(id);
      persist();
      if (mode === 'api' && state.token) apiFetch(`/api/creators/${id}/follow`, { method: 'POST' }).catch(() => {});
      return idx < 0;
    },
    addHistory(id) {
      state.history = [id, ...state.history.filter((x) => x !== id)].slice(0, 20);
      persist();
      if (mode === 'api') apiFetch(`/api/content/${id}/view`, { method: 'POST', body: '{}' }).catch(() => {});
    },
    addComment(contentId, body) {
      const c = { id: `c_${Date.now()}`, author_name: state.user?.name || 'Guest Viewer', body, created_at: 'Just now' };
      state.comments[contentId] = [c, ...(state.comments[contentId] || [])];
      persist();
      if (mode === 'api' && state.token) apiFetch(`/api/content/${contentId}/comments`, { method: 'POST', body: JSON.stringify({ body }) }).catch(() => {});
      return c;
    },
    addDm(peerId, text) {
      state.dms[peerId] = state.dms[peerId] || [];
      state.dms[peerId].push({ from: 'me', author: state.user?.name || 'You', text, ts: Date.now() });
      persist();
      if (mode === 'api' && state.token) apiFetch(`/api/messages/${peerId}`, { method: 'POST', body: JSON.stringify({ body: text }) }).catch(() => {});
    },
  };
})();
