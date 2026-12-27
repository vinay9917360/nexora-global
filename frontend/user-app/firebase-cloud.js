/* NexOra Global — Firebase Auth (Google Sign-In) & Cloud Firestore Enterprise Sync (Hardened v2.2)
 * Aligns 1:1 with hardened firestore.rules & firebase-blueprint.json:
 * - Public handles derived strictly from displayName + uid suffix (zero email PII leakage).
 * - Attribution verified against users_public/{uid}.
 * - Private user lists stored in a single strictly bounded syncedStateJson (<= 32 KB).
 * - Max 5 sanitized hashtags per social post; HTTPS-only URLs; parentIsPublic enforced on comments.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  deleteDoc,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js';

const cfg = window.NEXORA_FIREBASE_CONFIG;
let app = null;
let auth = null;
let db = null;
let ready = false;
let currentFbUser = null;
let cachedProfile = null;
let syncTimer = null;
const authListeners = new Set();

function handleFirestoreError(error, operationType, path) {
  const u = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId || null,
      providerInfo: (u?.providerData || []).map((p) => ({
        providerId: p.providerId || null,
        email: p.email || null,
      })),
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function normalizeHandle(displayName, uid) {
  const cleanName = String(displayName || 'creator')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);
  const suffix = String(uid || 'nx').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'user';
  const combined = `${cleanName || 'creator'}_${suffix}`;
  return combined.length >= 3 ? combined.slice(0, 50) : `${combined}_nx`.slice(0, 50);
}

function parseSyncedState(jsonStr) {
  if (!jsonStr || typeof jsonStr !== 'string') return null;
  try {
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function buildSyncedStateJson(state) {
  const compact = {
    watchlist: (state.watchlist || []).slice(0, 120).map((x) => String(x).slice(0, 128)),
    history: (state.history || []).slice(0, 60).map((x) => String(x).slice(0, 128)),
    likedContent: (state.likedContent || []).slice(0, 120).map((x) => String(x).slice(0, 128)),
    following: (state.following || []).slice(0, 120).map((x) => String(x).slice(0, 128)),
    playlists: (state.playlists || []).slice(0, 20).map((p) => ({
      id: String(p.id || '').slice(0, 80),
      title: String(p.title || '').slice(0, 100),
      itemIds: (p.itemIds || []).slice(0, 60).map((x) => String(x).slice(0, 128)),
    })),
  };
  let serialized = JSON.stringify(compact);
  while (serialized.length > 32000 && compact.playlists.length > 1) {
    compact.playlists.pop();
    serialized = JSON.stringify(compact);
  }
  while (serialized.length > 32000 && compact.history.length > 0) {
    compact.history.pop();
    serialized = JSON.stringify(compact);
  }
  while (serialized.length > 32000 && compact.likedContent.length > 0) {
    compact.likedContent.pop();
    serialized = JSON.stringify(compact);
  }
  while (serialized.length > 32000 && compact.following.length > 0) {
    compact.following.pop();
    serialized = JSON.stringify(compact);
  }
  while (serialized.length > 32000 && compact.watchlist.length > 0) {
    compact.watchlist.pop();
    serialized = JSON.stringify(compact);
  }
  return serialized.length <= 32768 ? serialized : '{}';
}

async function compressImageToDataUrl(file, maxDim = 720, quality = 0.68) {
  if (!file || !String(file.type || '').startsWith('image/')) return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 340000) dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        resolve(/^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=_-]+$/.test(dataUrl) && dataUrl.length <= 345000 ? dataUrl : null);
      };
      img.onerror = () => resolve(null);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function init() {
  if (!cfg || !cfg.apiKey || !cfg.projectId || !cfg.firestoreDatabaseId) {
    console.warn('NexOra Firebase config missing — staying offline.');
    return false;
  }
  try {
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    ready = true;
    onAuthStateChanged(auth, (user) => {
      currentFbUser = user || null;
      if (!currentFbUser) cachedProfile = null;
      authListeners.forEach((cb) => {
        try { cb(currentFbUser); } catch (e) { console.error(e); }
      });
    });
    return true;
  } catch (err) {
    console.error('Firebase init failed:', err);
    return false;
  }
}

async function ensureUserDocs(user) {
  if (!ready || !user) return null;
  if (!user.email || !user.emailVerified) {
    throw new Error('A verified Google email address is required to sync with NexOra Cloud.');
  }
  const pubRef = doc(db, 'users_public', user.uid);
  const privRef = doc(db, 'users_private', user.uid);
  const displayName = (String(user.displayName || '').trim() || 'NexOra Creator').slice(0, 100);
  const handle = normalizeHandle(displayName, user.uid);

  let pubData = null;
  try {
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      pubData = {
        uid: user.uid,
        displayName,
        handle,
        role: 'creator',
        createdAt: serverTimestamp(),
      };
      if (user.photoURL && /^https:\/\/[^\s"'<>]+$/.test(user.photoURL)) {
        pubData.photoURL = user.photoURL.slice(0, 2048);
      }
      await setDoc(pubRef, pubData);
      pubData = { uid: user.uid, displayName, handle, photoURL: pubData.photoURL || '', role: 'creator' };
    } else {
      pubData = pubSnap.data();
    }
  } catch (err) {
    handleFirestoreError(err, 'write', `users_public/${user.uid}`);
  }

  let privateData = null;
  let existsPriv = false;
  try {
    const privSnap = await getDoc(privRef);
    existsPriv = privSnap.exists();
    if (existsPriv) {
      privateData = parseSyncedState(privSnap.data().syncedStateJson);
    }
  } catch (err) {
    handleFirestoreError(err, 'get', `users_private/${user.uid}`);
  }

  if (!existsPriv) {
    const initial = {
      watchlist: ['cnt_aether'],
      history: ['cnt_aether'],
      likedContent: [],
      following: ['usr_studio'],
      playlists: [{ id: 'ply_favs', title: 'My NexOra Favorites', itemIds: ['cnt_aether'] }],
    };
    try {
      await setDoc(privRef, {
        uid: user.uid,
        email: String(user.email).slice(0, 320),
        syncedStateJson: buildSyncedStateJson(initial),
        updatedAt: serverTimestamp(),
      });
      privateData = initial;
    } catch (err) {
      handleFirestoreError(err, 'create', `users_private/${user.uid}`);
    }
  }

  cachedProfile = {
    uid: user.uid,
    displayName: pubData?.displayName || displayName,
    handle: pubData?.handle || handle,
    photoURL: pubData?.photoURL || '',
  };

  return {
    id: user.uid,
    uid: user.uid,
    name: cachedProfile.displayName,
    email: user.email,
    handle: cachedProfile.handle,
    photoURL: cachedProfile.photoURL,
    isVerified: true,
    provider: 'google',
    role: 'creator',
    privateData,
  };
}

async function getVerifiedProfile() {
  if (!ready || !auth.currentUser) throw new Error('AUTH_REQUIRED');
  if (cachedProfile && cachedProfile.uid === auth.currentUser.uid) return cachedProfile;
  const hydrated = await ensureUserDocs(auth.currentUser);
  return {
    uid: hydrated.uid,
    displayName: hydrated.name,
    handle: hydrated.handle,
    photoURL: hydrated.photoURL,
  };
}

async function signInWithGoogle() {
  if (!ready) throw new Error('Cloud Auth is still initializing. Please try again.');
  if (window.location.hostname === '127.0.0.1') {
    const u = new URL(window.location.href);
    u.hostname = 'localhost';
    window.location.replace(u.toString());
    return null;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return await ensureUserDocs(cred.user);
  } catch (err) {
    const code = err?.code || '';
    if (['auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/unauthorized-domain'].includes(code)) {
      const wrapped = new Error(
        code === 'auth/unauthorized-domain'
          ? 'This domain is still propagating in Google Sign-In (~60s). Please reload and try again, or open the live Cloud Run URL in your browser.'
          : 'Google Sign-In popup was blocked or closed. Tap "Open in Browser to Sign In" and try again.'
      );
      wrapped.code = code;
      wrapped.showBrowserLink = true;
      throw wrapped;
    }
    throw err;
  }
}

async function signOutFirebase() {
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  cachedProfile = null;
  if (!ready || !auth.currentUser) return;
  await fbSignOut(auth);
}

function syncPrivateState(state) {
  if (!ready || !auth.currentUser) return Promise.resolve();
  if (syncTimer) clearTimeout(syncTimer);
  return new Promise((resolve) => {
    syncTimer = setTimeout(async () => {
      syncTimer = null;
      if (!auth.currentUser) return resolve();
      const uid = auth.currentUser.uid;
      try {
        await setDoc(doc(db, 'users_private', uid), {
          uid,
          email: String(auth.currentUser.email || '').slice(0, 320),
          syncedStateJson: buildSyncedStateJson(state),
          updatedAt: serverTimestamp(),
        }, { merge: true });
      } catch (err) {
        console.warn('Cloud state sync skipped:', err.message);
      }
      resolve();
    }, 800);
  });
}

async function fetchPublicContents() {
  if (!ready || !auth.currentUser) return [];
  try {
    const q = query(collection(db, 'contents'), where('isPublic', '==', true), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id || d.id,
        title: String(data.title || ''),
        description: String(data.description || ''),
        type: data.type || 'video',
        categorySlug: data.categorySlug || 'creators',
        contentOrigin: 'community',
        thumbnailUrl: data.thumbnailDataUrl || (data.type === 'short' ? 'assets/images/reel-neon.jpg' : 'assets/images/creator-doc.jpg'),
        mediaUrl: data.mediaUrl || (data.type === 'short' ? 'assets/videos/reel-neon.mp4' : 'assets/videos/creator-doc.mp4'),
        isImage: Boolean(data.thumbnailDataUrl && !data.mediaUrl),
        durationLabel: data.durationLabel || 'HD',
        language: data.language || 'Original',
        ageRating: data.ageRating || 'U/A 13+',
        isKidsSafe: Boolean(data.isKidsSafe),
        isOriginal: false,
        isFeatured: false,
        isTrending: true,
        isLive: false,
        qualityBadge: 'Cloud Synced',
        creatorId: data.ownerId,
        creatorName: String(data.creatorName || 'Creator'),
        nexguardLicense: 'NexGuard™ Cloud Verified',
        viewsCount: 1,
        likesCount: 0,
        ratingAvg: 5.0,
        isUserUpload: true,
        isCloudSynced: true,
      };
    });
  } catch (err) {
    handleFirestoreError(err, 'list', 'contents');
  }
}

async function saveContent(payload) {
  const prof = await getVerifiedProfile();
  const id = `cnt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const isKidsSafe = Boolean(payload.isKidsSafe);
  const safeSlug = String(payload.categorySlug || 'creators').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'creators';
  const thumbDataUrl = payload.file && String(payload.file.type || '').startsWith('image/')
    ? await compressImageToDataUrl(payload.file, 720, 0.68)
    : null;
  const docData = {
    id,
    ownerId: prof.uid,
    creatorName: prof.displayName,
    title: String(payload.title || '').trim().slice(0, 160),
    description: String(payload.description || '').trim().slice(0, 2000),
    type: ['video', 'short', 'movie', 'cartoon'].includes(payload.type) ? payload.type : 'video',
    categorySlug: safeSlug,
    contentOrigin: 'community',
    durationLabel: thumbDataUrl ? 'PHOTO' : 'HD',
    language: 'Original',
    ageRating: isKidsSafe ? 'U' : 'U/A 13+',
    isKidsSafe,
    nexguardDeclared: true,
    isPublic: true,
    createdAt: serverTimestamp(),
  };
  if (thumbDataUrl) docData.thumbnailDataUrl = thumbDataUrl;
  try {
    await setDoc(doc(db, 'contents', id), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `contents/${id}`);
  }
  return {
    item: {
      ...docData,
      thumbnailUrl: thumbDataUrl || (docData.type === 'short' ? 'assets/images/reel-neon.jpg' : 'assets/images/creator-doc.jpg'),
      mediaUrl: docData.type === 'short' ? 'assets/videos/reel-neon.mp4' : 'assets/videos/creator-doc.mp4',
      isImage: Boolean(thumbDataUrl),
      qualityBadge: 'Cloud Synced',
      creatorId: prof.uid,
      nexguardLicense: 'NexGuard™ Cloud Verified',
      viewsCount: 1,
      likesCount: 0,
      isUserUpload: true,
      isCloudSynced: true,
    },
    isVideoFallback: Boolean(payload.file && String(payload.file.type || '').startsWith('video/')),
  };
}

async function deleteContent(id) {
  if (!ready || !auth.currentUser) throw new Error('AUTH_REQUIRED');
  try { await deleteDoc(doc(db, 'contents', id)); } catch (err) { handleFirestoreError(err, 'delete', `contents/${id}`); }
}

async function fetchPublicPosts() {
  if (!ready || !auth.currentUser) return [];
  try {
    const q = query(collection(db, 'social_posts'), where('isPublic', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id || d.id,
        author_name: String(data.authorName || 'Creator'),
        author_handle: String(data.authorHandle || 'creator'),
        caption: String(data.caption || ''),
        media_url: typeof data.mediaDataUrl === 'string' && /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=_-]+$/.test(data.mediaDataUrl) ? data.mediaDataUrl : '',
        hashtags: Array.isArray(data.hashtags) ? data.hashtags.map((t) => String(t).slice(0, 30)).slice(0, 5) : [],
        likes_count: 0,
        nexguardVerified: true,
        isCloudSynced: true,
      };
    });
  } catch (err) {
    handleFirestoreError(err, 'list', 'social_posts');
  }
}

async function savePost({ caption, file }) {
  const prof = await getVerifiedProfile();
  const id = `pst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const hashtags = (String(caption || '').match(/#([a-zA-Z0-9_]+)/g) || [])
    .map((t) => t.slice(1).slice(0, 30))
    .filter((t) => /^[a-zA-Z0-9_]+$/.test(t))
    .slice(0, 5);
  const mediaDataUrl = file ? await compressImageToDataUrl(file, 720, 0.65) : null;
  const docData = {
    id,
    ownerId: prof.uid,
    authorName: prof.displayName,
    authorHandle: prof.handle,
    caption: String(caption || '').trim().slice(0, 1000),
    hashtags,
    isPublic: true,
    createdAt: serverTimestamp(),
  };
  if (mediaDataUrl) docData.mediaDataUrl = mediaDataUrl;
  try {
    await setDoc(doc(db, 'social_posts', id), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `social_posts/${id}`);
  }
  return {
    post: {
      id,
      author_name: docData.authorName,
      author_handle: docData.authorHandle,
      caption: docData.caption,
      media_url: mediaDataUrl || '',
      hashtags,
      likes_count: 0,
      nexguardVerified: true,
      isCloudSynced: true,
    },
  };
}

async function saveComment(contentId, body) {
  const prof = await getVerifiedProfile();
  const safeContentId = String(contentId || '').slice(0, 128);
  let parentIsPublic = true;
  try {
    const parentSnap = await getDoc(doc(db, 'contents', safeContentId));
    if (parentSnap.exists()) parentIsPublic = Boolean(parentSnap.data().isPublic);
  } catch { /* non-existent seed item stays parentIsPublic=true */ }

  const id = `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const docData = {
    id,
    contentId: safeContentId,
    ownerId: prof.uid,
    authorName: prof.displayName,
    body: String(body || '').trim().slice(0, 1000),
    parentIsPublic,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'comments', id), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `comments/${id}`);
  }
  return { id, author_name: docData.authorName, body: docData.body, created_at: 'Just now' };
}

async function fetchComments(contentId) {
  if (!ready || !auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'comments'),
      where('contentId', '==', String(contentId || '').slice(0, 128)),
      where('parentIsPublic', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return { id: data.id || d.id, author_name: String(data.authorName || ''), body: String(data.body || ''), created_at: 'Cloud' };
    });
  } catch (err) {
    handleFirestoreError(err, 'list', 'comments');
  }
}

async function saveMonetizationApplication({ kycName, kycPan, tier, payoutMethod, payoutDestination }) {
  const prof = await getVerifiedProfile();
  const existing = await fetchMyMonetizationApp();
  if (existing) {
    throw new Error(`You already have a Partner Program application (${existing.status}). Contact Support to update it.`);
  }
  const cleanAlnum = String(kycPan || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleanAlnum.length < 4) throw new Error('Enter at least the last 4 characters of your PAN / Tax ID.');
  const last4 = cleanAlnum.slice(-4);
  const method = ['upi', 'bank', 'paypal'].includes(payoutMethod) ? payoutMethod : 'upi';
  const dest = String(payoutDestination || '').trim().slice(0, 160);
  if (dest.length < 4) throw new Error('Enter a valid payout UPI ID, bank reference, or PayPal email.');

  const docData = {
    uid: prof.uid,
    tier: tier === 'tier2' ? 'tier2' : 'tier1',
    kycName: String(kycName || '').trim().slice(0, 120),
    kycPanLast4: last4,
    payoutMethod: method,
    payoutDestination: dest,
    status: 'pending',
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'monetization_applications', prof.uid), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `monetization_applications/${prof.uid}`);
  }
  return { application: { ...docData, kyc_name: docData.kycName, kyc_pan_last4: last4, payout_method: method, payout_destination: dest, created_at: new Date().toLocaleDateString() } };
}

async function fetchMyMonetizationApp() {
  if (!ready || !auth.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'monetization_applications', auth.currentUser.uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return { tier: d.tier, status: d.status, kyc_name: d.kycName, kyc_pan_last4: d.kycPanLast4, payout_method: d.payoutMethod, payout_destination: d.payoutDestination, created_at: 'Cloud Synced' };
  } catch (err) {
    handleFirestoreError(err, 'get', `monetization_applications/${auth.currentUser.uid}`);
  }
}

async function fetchMyTickets() {
  if (!ready || !auth.currentUser) return [];
  try {
    const q = query(collection(db, 'support_tickets'), where('ownerId', '==', auth.currentUser.uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), createdAt: 'Cloud Synced' }));
  } catch (err) {
    handleFirestoreError(err, 'list', 'support_tickets');
  }
}

async function saveTicket({ subject, priority, message }) {
  if (!ready || !auth.currentUser) throw new Error('AUTH_REQUIRED');
  const id = `sup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const docData = {
    id,
    ownerId: auth.currentUser.uid,
    subject: String(subject || '').trim().slice(0, 160),
    priority: ['normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
    message: String(message || '').trim().slice(0, 2000),
    status: 'open',
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'support_tickets', id), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `support_tickets/${id}`);
  }
  return { ...docData, createdAt: new Date().toLocaleString() };
}

async function fetchMyReports() {
  if (!ready || !auth.currentUser) return [];
  try {
    const q = query(collection(db, 'content_reports'), where('reporterId', '==', auth.currentUser.uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), createdAt: 'Cloud Synced' }));
  } catch (err) {
    handleFirestoreError(err, 'list', 'content_reports');
  }
}

async function saveReport({ targetType, targetId, reason, details }) {
  if (!ready || !auth.currentUser) throw new Error('AUTH_REQUIRED');
  const id = `rpt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const docData = {
    id,
    reporterId: auth.currentUser.uid,
    targetType: ['content', 'post', 'comment', 'user'].includes(targetType) ? targetType : 'content',
    targetId: String(targetId || '').slice(0, 128),
    reason: ['copyright', 'abuse', 'spam'].includes(reason) ? reason : 'copyright',
    details: String(details || '').trim().slice(0, 2000),
    status: 'open',
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'content_reports', id), docData);
  } catch (err) {
    handleFirestoreError(err, 'create', `content_reports/${id}`);
  }
  return { ...docData, createdAt: new Date().toLocaleString() };
}

init();

window.NexOraCloud = {
  isReady: () => ready,
  getCurrentUser: () => currentFbUser,
  onAuthChange: (cb) => {
    authListeners.add(cb);
    if (ready) cb(currentFbUser);
    return () => authListeners.delete(cb);
  },
  ensureUserDocs,
  signInWithGoogle,
  signOutFirebase,
  syncPrivateState,
  fetchPublicContents,
  saveContent,
  deleteContent,
  fetchPublicPosts,
  savePost,
  saveComment,
  fetchComments,
  saveMonetizationApplication,
  fetchMyMonetizationApp,
  fetchMyTickets,
  saveTicket,
  fetchMyReports,
  saveReport,
};
