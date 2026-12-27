/* NexOra Global v2.0 — Full YouTube + Instagram + OTT Super-App Controller */
(function () {
  const Store = window.NexOraStore;
  const Seed = window.NEXORA_SEED;

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmtNum = (n) => {
    n = Number(n || 0);
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return String(n);
  };

  const fmtMoney = (inr, usd, currency) =>
    currency === 'USD'
      ? (Number(usd) <= 0 ? 'FREE' : `$${Number(usd).toFixed(2)}`)
      : (Number(inr) <= 0 ? 'FREE' : `₹${Number(inr).toFixed(0)}`);

  let currentTab = 'home';
  let currentCategory = 'all';
  let currentLang = 'All';
  let searchQuery = '';
  let heroIndex = 0;
  let activeCam = 'Main Broadcast';
  let activeDmPeer = 'usr_studio';
  let deferredInstallPrompt = null;
  let cachedContent = [];
  let cachedPosts = [];
  let cachedStories = [];
  let cachedShows = [];
  let camStream = null;
  let mediaRecorder = null;
  let recordedBlob = null;
  let activeCheckout = null;
  let activePayMethod = 'upi';
  let lastTapTime = 0;
  let pendingOtpEmail = '';
  let pendingOtpHint = '';
  let authReturnNote = '';

  const $app = document.getElementById('app');
  const $modalBackdrop = document.getElementById('modalBackdrop');
  const $modalCard = document.getElementById('modalCard');
  const $modalTitle = document.getElementById('modalTitle');
  const $modalBody = document.getElementById('modalBody');
  const $searchDrawer = document.getElementById('searchDrawer');

  function toast(msg) {
    const box = document.getElementById('toastBox');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function openModal(title, html, small = false) {
    $modalTitle.textContent = title;
    $modalBody.innerHTML = html;
    $modalCard.classList.toggle('modal-sm', small);
    $modalBackdrop.classList.remove('hidden');
  }

  function closeModal() {
    $modalBackdrop.classList.add('hidden');
    $modalBody.querySelectorAll('video').forEach((v) => v.pause());
    $modalBody.innerHTML = '';
  }

  function requireSignedIn(actionLabel = 'continue') {
    if (Store.getState().user) return true;
    authReturnNote = `Sign in or create a verified NexOra account to ${actionLabel}.`;
    openAuthModal('login');
    return false;
  }

  function stopCamera() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try { mediaRecorder.stop(); } catch { /* ignore */ }
    }
    if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
  }

  async function refreshData() {
    [cachedContent, cachedPosts, cachedStories, cachedShows] = await Promise.all([
      Store.getAllContent(),
      Store.getPosts(),
      Store.getStories(),
      Store.getShows(),
    ]);
  }

  function getFiltered(list) {
    const s = Store.getState();
    return list.filter((item) => {
      if (s.kidsSafe && !item.isKidsSafe) return false;
      if (s.originalOnly && !item.isUserUpload && item.creatorId !== s.user?.id) return false;
      if (currentLang !== 'All' && !(item.language || '').toLowerCase().includes(currentLang.toLowerCase())) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const hit =
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.creatorName.toLowerCase().includes(q) ||
          item.categorySlug.toLowerCase().includes(q) ||
          (item.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }

  function updateHeader() {
    const s = Store.getState();
    document.querySelectorAll('[data-tab]').forEach((el) => {
      if (el.classList.contains('side-link') || el.classList.contains('bnav-btn')) {
        el.classList.toggle('active', el.dataset.tab === currentTab);
      }
    });
    document.getElementById('kidsToggle')?.classList.toggle('kids-on', s.kidsSafe);
    const pInner = document.getElementById('profileBtnInner');
    const pBtn = document.getElementById('profileBtn');
    if (s.user) {
      pInner.textContent = (s.user.name || 'U')[0].toUpperCase();
      pBtn.classList.add('signed-in');
      pBtn.title = `${s.user.name} (Verified)`;
    } else {
      pInner.textContent = '👤';
      pBtn.classList.remove('signed-in');
      pBtn.title = 'Sign In / Create Account';
    }
    const modeInd = document.getElementById('modeIndicator');
    if (modeInd) {
      modeInd.textContent = Store.isCloudSignedIn()
        ? '🟢 Cloud Synced (Google Cloud · Protected by NexGuard™)'
        : (Store.getMode() === 'api'
          ? 'Live Cloud Connected · Protected by NexGuard™'
          : '☁️ Sign in with Google to sync permanently · NexGuard™');
    }
  }

  // =========================================================================
  // AUTH MODAL: Sign In | Create Account | MANDATORY OTP | Forgot Password
  // =========================================================================
  const EMAIL_DOMAIN_FIXES = {
    'gmqil.com': 'gmail.com',
    'gmial.com': 'gmail.com',
    'gamil.com': 'gmail.com',
    'gmaill.com': 'gmail.com',
    'gnail.com': 'gmail.com',
    'gmil.com': 'gmail.com',
    'yaho.com': 'yahoo.com',
    'yahooo.com': 'yahoo.com',
    'hotmal.com': 'hotmail.com',
    'outlok.com': 'outlook.com',
  };

  function suggestEmailFix(val) {
    const clean = String(val || '').trim().toLowerCase();
    const parts = clean.split('@');
    if (parts.length !== 2) return null;
    const fixed = EMAIL_DOMAIN_FIXES[parts[1]];
    return fixed ? `${parts[0]}@${fixed}` : null;
  }

  function showAuthAlert(msg, isInfo = false) {
    const box = document.getElementById('authAlert');
    if (box) {
      box.textContent = msg;
      box.className = `inline-alert${isInfo ? ' info' : ''}`;
      box.classList.remove('hidden');
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      toast(msg);
    }
  }

  function openAuthModal(view = 'login') {
    const note = authReturnNote ? `<div class="check-row" style="margin-top:0"><span>🔒 ${esc(authReturnNote)}</span></div>` : '';
    if (view === 'otp') {
      openModal('Verify Your Account (OTP Required)', `
        <div id="authAlert" class="inline-alert hidden" role="alert"></div>
        <p class="muted" style="font-size:0.84rem;margin-bottom:10px">Enter the 6-digit verification OTP for <strong>${esc(pendingOtpEmail)}</strong>. Login stays locked until verified.</p>
        ${pendingOtpHint ? `<div class="summary-box" style="border-color:var(--mag)"><strong>Offline Test Mode OTP:</strong> <span style="font-size:1.25rem;letter-spacing:0.18em;color:#ff9bc5;font-weight:900">${esc(pendingOtpHint)}</span><div class="muted" style="font-size:0.72rem;margin-top:4px">Real Email/SMS OTP delivery turns on once your cloud server and email/SMS provider are connected.</div></div>` : ''}
        <form id="otpForm">
          <div class="field"><label>6-Digit OTP Code</label><input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" placeholder="Enter 6-digit code" enterkeyhint="done" required style="font-size:1.2rem;text-align:center;letter-spacing:0.25em" /></div>
          <button class="btn btn-primary btn-block" type="submit">✓ Verify &amp; Sign In</button>
        </form>
        <div style="display:flex;justify-content:space-between;margin-top:12px">
          <button type="button" class="btn btn-ghost btn-sm" id="resendOtpBtn">Resend OTP</button>
          <button type="button" class="btn btn-ghost btn-sm" data-authview="login">Back to Sign In</button>
        </div>
      `, true);
      return;
    }

    const isReg = view === 'register';
    openModal(isReg ? 'Create NexOra Account' : 'Sign In to NexOra', `
      ${note}
      <div id="authAlert" class="inline-alert hidden" role="alert"></div>
      <div style="display:flex;gap:6px;margin-bottom:12px">
        <button type="button" class="chip ${!isReg ? 'active' : ''}" data-authview="login" style="flex:1;text-align:center">Sign In</button>
        <button type="button" class="chip ${isReg ? 'active' : ''}" data-authview="register" style="flex:1;text-align:center">Create Account</button>
      </div>
      <button type="button" class="oauth-btn google" id="oauthGoogleBtn">
        <span>G</span> Continue with Google
      </button>
      <button type="button" class="oauth-btn facebook" id="oauthFacebookBtn">
        <span>f</span> Continue with Facebook
      </button>
      <div class="divider">or continue with email + otp</div>
      <form id="modalAuthForm" data-mode="${isReg ? 'register' : 'login'}" novalidate>
        ${isReg ? `<div class="field"><label>Full Name</label><input name="name" type="text" autocomplete="name" autocapitalize="words" autocorrect="on" spellcheck="true" enterkeyhint="next" placeholder="Your full name" required /></div>` : ''}
        <div class="field">
          <label>Email Address</label>
          <input id="authEmailInput" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="name@gmail.com" required />
          <div id="emailTypoHint" class="email-hint hidden"></div>
        </div>
        ${isReg ? `<div class="field"><label>Mobile Number (for SMS OTP)</label><input name="phone" type="tel" inputmode="tel" autocomplete="tel" enterkeyhint="next" placeholder="+91 98765 43210" /></div>` : ''}
        <div class="field">
          <label>Password (min 8 characters)</label>
          <div class="pw-wrap">
            <input id="authPwInput" name="password" type="password" autocomplete="${isReg ? 'new-password' : 'current-password'}" minlength="8" enterkeyhint="done" placeholder="Minimum 8 characters" required />
            <button type="button" class="pw-toggle" id="togglePwBtn" aria-label="Show password">👁</button>
          </div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">${isReg ? 'Create Account &amp; Send OTP →' : 'Sign In Securely'}</button>
        ${Store.getMode() !== 'api' ? `<p class="muted" style="font-size:0.72rem;text-align:center;margin-top:9px">Offline Device Mode: accounts stay on this phone until your Cloud Server is connected.</p>` : ''}
      </form>
    `, true);
  }

  let pendingGatewayCheckout = null;

  function openGatewayRequiredModal({ title, quotedTotal, currency, paymentRef, kind, show, quantity }) {
    const sym = currency === 'USD' ? '$' : '₹';
    pendingGatewayCheckout = { kind, show, quantity, paymentRef };
    openModal('No Money Charged — Gateway Setup Needed', `
      <div class="inline-alert info" style="margin-bottom:12px">
        <strong>Payment did NOT go through (₹0 charged).</strong><br/>
        Real UPI (GPay / PhonePe / Paytm), Card, and NetBanking payments need your live <strong>Razorpay</strong> or <strong>Stripe</strong> merchant account connected to the cloud server so money reaches your bank account securely.
      </div>
      <div class="summary-box">
        <div class="summary-row"><span>Item</span><strong>${esc(title)}</strong></div>
        <div class="summary-row"><span>Method Entered</span><span>${esc(paymentRef || 'Checkout')}</span></div>
        <div class="summary-row"><span>Quoted Price</span><span>${sym}${Number(quotedTotal).toFixed(2)}</span></div>
        <div class="summary-row summary-total"><span>Actually Charged</span><span style="color:var(--green)">${sym}0.00</span></div>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="modalCloseBtnAlt">OK, Got It</button>
      <button type="button" class="btn btn-ghost btn-block" id="confirmTestPreviewBtn" style="margin-top:8px">Try UI Test Preview (${sym}0 Charged)</button>
      <p class="muted" style="font-size:0.72rem;text-align:center;margin-top:8px">Test Preview only unlocks preview UI on this device—it is never a real payment.</p>
    `, true);
  }

  // =========================================================================
  // 2-STEP MULTI-METHOD CHECKOUT MODAL (UPI, Card, NetBanking, Wallet, Intl)
  // =========================================================================
  async function openCheckoutModal(planId, couponCode = '') {
    if (!requireSignedIn('purchase a membership plan')) return;
    const plan = Seed.plans.find((p) => p.id === planId);
    if (!plan) return;
    try {
      activeCheckout = await Store.initiateCheckout(plan, couponCode);
      renderCheckoutBody();
    } catch (err) {
      toast(err.message);
    }
  }

  function renderCheckoutBody() {
    const it = activeCheckout;
    if (!it) return;
    const sym = it.currency === 'USD' ? '$' : '₹';
    const isFree = Number(it.total) <= 0;
    const liveGateway = Store.hasLiveGateway();
    const methods = [
      { id: 'upi', label: '📱 UPI' },
      { id: 'card', label: '💳 Card' },
      { id: 'netbanking', label: '🏦 Bank' },
      { id: 'wallet', label: '👛 Wallet' },
      { id: 'international', label: '🌍 Global' },
    ];
    let fieldsHtml = '';
    if (!isFree) {
      if (activePayMethod === 'upi') {
        fieldsHtml = `
          <div class="chips" style="margin-bottom:8px">
            <button type="button" class="chip" data-upipreset="GPay">GPay</button>
            <button type="button" class="chip" data-upipreset="PhonePe">PhonePe</button>
            <button type="button" class="chip" data-upipreset="Paytm">Paytm</button>
            <button type="button" class="chip" data-upipreset="BHIM">BHIM</button>
          </div>
          <div class="field"><label>UPI ID (e.g. yourname@okaxis, 98765@ybl)</label><input name="upiId" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="yourname@okaxis" required /></div>
        `;
      } else if (activePayMethod === 'card') {
        fieldsHtml = `
          <div class="field"><label>Cardholder Name</label><input name="holderName" type="text" autocomplete="cc-name" autocapitalize="words" autocorrect="off" placeholder="Name on card" required /></div>
          <div class="field"><label>Card Number (Visa / Mastercard / RuPay)</label><input name="cardNumber" type="text" inputmode="numeric" autocomplete="cc-number" maxlength="19" placeholder="4532 •••• •••• ••••" required /></div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr">
            <div class="field"><label>Expiry (MM/YY)</label><input name="expiry" type="text" inputmode="numeric" autocomplete="cc-exp" maxlength="5" placeholder="08/29" required /></div>
            <div class="field"><label>CVV</label><input name="cvv" type="password" inputmode="numeric" autocomplete="cc-csc" maxlength="4" placeholder="123" required /></div>
          </div>
          <p class="muted" style="font-size:0.72rem">Raw card numbers and CVV are never stored on NexOra servers.</p>
        `;
      } else if (activePayMethod === 'netbanking') {
        fieldsHtml = `
          <div class="field"><label>Select Bank</label>
            <select name="bank" required>
              <option value="SBI">State Bank of India (SBI)</option>
              <option value="HDFC">HDFC Bank</option>
              <option value="ICICI">ICICI Bank</option>
              <option value="AXIS">Axis Bank</option>
              <option value="KOTAK">Kotak Mahindra Bank</option>
              <option value="PNB">Punjab National Bank</option>
            </select>
          </div>
        `;
      } else if (activePayMethod === 'wallet') {
        fieldsHtml = `
          <div class="field"><label>Select Wallet</label>
            <select name="wallet" required>
              <option value="Paytm">Paytm Wallet</option>
              <option value="PhonePe">PhonePe Wallet</option>
              <option value="AmazonPay">Amazon Pay</option>
              <option value="Mobikwik">MobiKwik</option>
            </select>
          </div>
        `;
      } else {
        fieldsHtml = `<p class="muted" style="font-size:0.82rem;margin-bottom:8px">Global checkout supports international Visa/Mastercard, Apple Pay, Google Pay &amp; PayPal via Stripe Connect.</p>`;
      }
    }

    openModal(`Checkout — ${it.planName}`, `
      ${!isFree && !liveGateway ? `<div class="check-row" style="margin-top:0;background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.45)"><span style="color:#fcd34d">⚠️ <strong>Gateway Not Live Yet:</strong> No real UPI/Card money will be charged until Razorpay or Stripe is connected on your cloud server.</span></div>` : ''}
      <div class="summary-box">
        <div class="summary-row"><span>${esc(it.planName)} (Monthly)</span><span>${sym}${Number(it.subtotal).toFixed(2)}</span></div>
        ${it.discount > 0 ? `<div class="summary-row" style="color:var(--green)"><span>Coupon (${esc(it.couponApplied)})</span><span>-${sym}${Number(it.discount).toFixed(2)}</span></div>` : ''}
        ${it.tax > 0 ? `<div class="summary-row muted"><span>GST (18%)</span><span>${sym}${Number(it.tax).toFixed(2)}</span></div>` : ''}
        <div class="summary-row summary-total"><span>Total Payable</span><span>${sym}${Number(it.total).toFixed(2)}</span></div>
      </div>

      <div style="display:flex;gap:6px;margin-bottom:12px">
        <input id="checkoutCoupon" value="${esc(it.couponApplied || '')}" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Promo code (NEXORA50)" style="flex:1;padding:8px 11px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.82rem" />
        <button type="button" class="btn btn-ghost btn-sm" id="applyCouponBtn">Apply</button>
      </div>

      <form id="checkoutConfirmForm">
        ${isFree ? '<p class="muted" style="margin-bottom:12px">This is a ₹0 free tier plan — no payment details required.</p>' : `
          <strong style="font-size:0.82rem">Choose Payment Method</strong>
          <div class="pay-tabs">
            ${methods.map((m) => `<button type="button" class="pay-tab ${activePayMethod === m.id ? 'active' : ''}" data-paymethod="${m.id}">${m.label}</button>`).join('')}
          </div>
          ${fieldsHtml}
        `}
        <button class="btn btn-primary btn-block" type="submit" style="margin-top:12px">
          ${isFree ? 'Activate Free Plan' : (liveGateway ? `🔒 Pay ${sym}${Number(it.total).toFixed(2)} Securely` : `Continue (Live Gateway Not Connected)`)}
        </button>
      </form>
    `, true);
  }

  // =========================================================================
  // CARDS & SEARCH
  // =========================================================================
  function mediaCardHtml(item, _rank = null, progressPct = null) {
    const isOfficial = (item.contentOrigin || 'community') === 'official';
    return `
      <article class="ott-card" data-play="${esc(item.id)}">
        <div class="ott-thumb">
          <img src="${esc(item.thumbnailUrl)}" alt="${esc(item.title)}" loading="lazy" />
          <div class="ott-overlay-tl">
            ${item.isLive ? '<span class="badge badge-live">LIVE</span>' : (isOfficial ? '<span class="badge badge-official">★ OFFICIAL</span>' : '<span class="badge badge-creator">CREATOR</span>')}
          </div>
          <span class="ott-dur">${esc(item.durationLabel)}</span>
          ${progressPct ? `<div class="prog-bar"><div style="width:${progressPct}%"></div></div>` : ''}
        </div>
        <div class="ott-title">${esc(item.title)}</div>
        <div class="ott-sub">${esc(item.creatorName)} · ${fmtNum(item.viewsCount)} views</div>
      </article>
    `;
  }

  function ytCardHtml(item) {
    const isOfficial = (item.contentOrigin || 'community') === 'official';
    return `
      <article class="yt-card" data-play="${esc(item.id)}">
        <div class="ott-thumb">
          <img src="${esc(item.thumbnailUrl)}" alt="${esc(item.title)}" loading="lazy" />
          <div class="ott-overlay-tl">
            ${item.isLive ? '<span class="badge badge-live">LIVE</span>' : (isOfficial ? '<span class="badge badge-official">OFFICIAL</span>' : '<span class="badge badge-creator">CREATOR</span>')}
          </div>
          <span class="ott-dur">${esc(item.durationLabel)}</span>
        </div>
        <div class="yt-meta">
          <div class="yt-av">${esc((item.creatorName || 'N')[0].toUpperCase())}</div>
          <div style="min-width:0;flex:1">
            <div class="yt-title">${esc(item.title)}</div>
            <div class="yt-chan">${esc(item.creatorName)} ${isOfficial ? '✓' : ''} · ${fmtNum(item.viewsCount)} views</div>
          </div>
        </div>
      </article>
    `;
  }

  function shortPosterHtml(item) {
    return `
      <article class="short-poster" data-tab="shorts">
        <div class="short-poster-img">
          <img src="${esc(item.thumbnailUrl)}" alt="${esc(item.title)}" loading="lazy" />
        </div>
        <div class="ott-title" style="white-space:normal;-webkit-line-clamp:2;display:-webkit-box;-webkit-box-orient:vertical">${esc(item.title)}</div>
        <div class="ott-sub">${fmtNum(item.viewsCount)} views</div>
      </article>
    `;
  }

  function showCardHtml(sh) {
    const s = Store.getState();
    const dt = new Date(sh.scheduled_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return `
      <article class="show-card">
        <img src="${esc(sh.banner_url)}" alt="${esc(sh.title)}" loading="lazy" />
        <div class="show-body">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="badge badge-official">${esc(sh.category)}</span>
            <span class="price-tag">${fmtMoney(sh.price_inr, sh.price_usd, s.currency)}</span>
          </div>
          <h3 style="font-size:0.95rem">${esc(sh.title)}</h3>
          <div class="muted" style="font-size:0.76rem">📅 ${esc(dt)} · 📍 ${esc(sh.venue)}</div>
          <div style="margin-top:auto;padding-top:8px;display:flex;justify-content:space-between;align-items:center">
            <small class="muted">${Number(sh.sold_count || 0)}/${Number(sh.capacity || 500)} booked</small>
            <button class="btn btn-accent btn-sm" data-book="${esc(sh.id)}">Book Pass</button>
          </div>
        </div>
      </article>
    `;
  }

  function updateSearchSuggestions(q) {
    const box = document.getElementById('searchSuggestions');
    if (!box) return;
    if (!q) {
      box.innerHTML = ['Aether Citadel', 'Nova League', 'Lumo', 'Monsoon', 'Comedy']
        .map((t) => `<button class="chip" data-quickq="${esc(t)}">${esc(t)}</button>`).join('');
      return;
    }
    const low = q.toLowerCase();
    const hits = cachedContent.filter((c) => c.title.toLowerCase().includes(low) || c.creatorName.toLowerCase().includes(low)).slice(0, 5);
    box.innerHTML = hits.map((h) => `
      <button class="search-sug-item" data-play="${esc(h.id)}">
        <img src="${esc(h.thumbnailUrl)}" alt="" />
        <div><strong>${esc(h.title)}</strong><div class="muted" style="font-size:0.73rem">${esc(h.creatorName)} · ${(h.contentOrigin || 'community').toUpperCase()}</div></div>
      </button>
    `).join('') || `<p class="muted" style="font-size:0.8rem">No titles match "${esc(q)}".</p>`;
  }

  // =========================================================================
  // OFFICIAL HOME (Hotstar Billboard + Official Originals + YouTube Creators)
  // =========================================================================
  function renderHome() {
    const s = Store.getState();
    const list = getFiltered(cachedContent);
    const official = list.filter((i) => (i.contentOrigin || 'community') === 'official');
    const community = list.filter((i) => (i.contentOrigin || 'community') === 'community' && i.type !== 'short');
    const shorts = list.filter((i) => i.type === 'short');
    const heroItems = official.length ? official : list.slice(0, 3);
    const hero = heroItems[heroIndex % heroItems.length] || cachedContent[0];
    const historyItems = s.history.map((id) => cachedContent.find((c) => c.id === id)).filter(Boolean);

    $app.innerHTML = `
      <div class="feed-search">
        <span>🔍</span>
        <input id="inlineSearchInput" type="search" value="${esc(searchQuery)}" placeholder="Search originals, sports, creators, Shorts…" aria-label="Search NexOra" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" enterkeyhint="search" />
        ${searchQuery ? `<button class="btn btn-ghost btn-sm" id="clearSearchBtn">Clear</button>` : ''}
      </div>

      ${hero && !searchQuery ? `
      <section class="hero">
        <img class="hero-bg" src="${esc(hero.thumbnailUrl)}" alt="${esc(hero.title)}" />
        <div class="hero-overlay"></div>
        <div class="hero-body">
          <div class="hero-tag">${hero.isLive ? '● LIVE BROADCAST' : '★ NEXORA OFFICIAL ORIGINAL'}</div>
          <h1>${esc(hero.title)}</h1>
          <div class="hero-meta">
            <span>${esc(hero.qualityBadge)}</span><span>•</span><span>${esc(hero.ageRating)}</span><span>•</span><span>${esc(hero.language)}</span><span>•</span><span>${fmtNum(hero.viewsCount)} views</span>
          </div>
          <p>${esc(hero.description)}</p>
          <div class="hero-cta">
            <button class="btn btn-primary" data-play="${esc(hero.id)}">▶ Watch Now</button>
            <button class="btn btn-ghost" data-save="${esc(hero.id)}">${s.watchlist.includes(hero.id) ? '✓ Watchlist' : '＋ Watchlist'}</button>
          </div>
        </div>
        <div class="hero-dots">
          ${heroItems.slice(0, 4).map((_, idx) => `<button class="hero-dot ${idx === (heroIndex % heroItems.length) ? 'active' : ''}" data-hero="${idx}" aria-label="Slide ${idx + 1}"></button>`).join('')}
        </div>
      </section>` : ''}

      <div class="chips">
        ${Seed.categories.map((c) => `<button class="chip ${currentCategory === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">${esc(c.name)}</button>`).join('')}
      </div>

      ${searchQuery ? `
        <div class="section-head"><h2>Results for "${esc(searchQuery)}" (${list.length})</h2></div>
        <div class="yt-grid">${list.map(ytCardHtml).join('') || '<div class="empty">No matching titles found.</div>'}</div>
      ` : `
        <div class="section-head">
          <h2>★ NexOra Originals <span class="badge badge-official">Official Studio</span></h2>
          <button class="link-more" data-tab="originals">View all →</button>
        </div>
        <div class="ott-row">${(currentCategory === 'all' ? official : official.filter((i) => i.categorySlug === currentCategory)).map((it, i) => mediaCardHtml(it, null, null)).join('') || '<div class="empty">No official titles in this category.</div>'}</div>

        <div class="section-head">
          <h2>▶ Community &amp; Creators <span class="badge badge-creator">Public Uploads</span></h2>
          <button class="link-more" data-tab="creators">Explore →</button>
        </div>
        <div class="yt-grid">${(currentCategory === 'all' ? community : community.filter((i) => i.categorySlug === currentCategory)).map(ytCardHtml).join('') || '<div class="empty">No creator uploads in this category yet.</div>'}</div>

        <div class="section-head">
          <h2>⚡ Shorts</h2>
          <button class="link-more" data-tab="shorts">Open Shorts →</button>
        </div>
        <div class="shorts-row">${shorts.map(shortPosterHtml).join('')}</div>

        ${historyItems.length ? `
        <div class="section-head"><h2>Continue Watching</h2></div>
        <div class="ott-row">${historyItems.map((it, i) => mediaCardHtml(it, null, 30 + ((i * 25) % 60))).join('')}</div>` : ''}
      `}
    `;
  }

  function renderOriginals() {
    const s = Store.getState();
    const official = getFiltered(cachedContent).filter((i) => (i.contentOrigin || 'community') === 'official');
    const list = official.filter((i) => currentCategory === 'all' || i.categorySlug === currentCategory);
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>★ NexOra Originals <span class="badge badge-official">Official Only</span></h2>
          <div class="sub">Movies, web series, live sports &amp; kids titles published exclusively by NexOra official studios.</div>
        </div>
        <button class="btn ${s.kidsSafe ? 'btn-green' : 'btn-ghost'} btn-sm" id="ottKidsBtn">${s.kidsSafe ? '✓ Kids Safe' : 'Kids Mode'}</button>
      </div>
      <div class="chips">${Seed.categories.filter((c) => c.slug !== 'creators' && c.slug !== 'shorts').map((c) => `<button class="chip ${currentCategory === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">${esc(c.name)}</button>`).join('')}</div>
      <div class="yt-grid">${list.map(ytCardHtml).join('') || '<div class="empty">No official releases match this filter.</div>'}</div>
    `;
  }

  function renderCreators() {
    const community = getFiltered(cachedContent).filter((i) => (i.contentOrigin || 'community') === 'community');
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>▶ Community &amp; Creators <span class="badge badge-creator">Public Uploads</span></h2>
          <div class="sub">Independent creators, vlogs, documentaries, comedy &amp; Shorts verified with NexGuard™.</div>
        </div>
        <button class="btn btn-accent btn-sm" data-tab="studio">＋ Upload Video</button>
      </div>
      <div class="yt-grid">${community.map(ytCardHtml).join('') || '<div class="empty">No creator uploads yet — upload yours from Studio!</div>'}</div>
    `;
  }

  function renderOtt() { return renderOriginals(); }

  function renderSports() {
    const s = Store.getState();
    const sp = cachedContent.find((i) => i.id === 'cnt_nova_league') || cachedContent[0];
    const cams = ['Main Broadcast', 'SpiderCam Aerial', 'Tactical HUD'];
    const notes = { 'Main Broadcast': '1080p60 wide arena broadcast', 'SpiderCam Aerial': 'Live overhead tactical cam', 'Tactical HUD': 'Possession 58%-42% · Shots 7-4 · xG 1.94-1.12' };
    $app.innerHTML = `
      <div class="section-head">
        <div><h2>🏆 Multi-Cam Live Sports</h2><div class="sub">Switch camera angles instantly with live fan chat</div></div>
        <span class="badge badge-live">● 18.4K Live</span>
      </div>
      <section class="sports-stage">
        <div class="broadcast-box">
          <div class="broadcast-video">
            <video src="${esc(sp.mediaUrl)}" poster="${esc(sp.thumbnailUrl)}" controls autoplay muted loop playsinline></video>
            <div class="hud-overlay">
              <div class="scoreboard"><span>NOVA XI</span><b>2-1</b><span>SOLARIS</span><span class="muted">78'</span></div>
              <span class="badge badge-orig">${esc(activeCam)}</span>
            </div>
          </div>
          <div class="cam-bar">
            ${cams.map((c) => `<button class="chip ${activeCam === c ? 'active' : ''}" data-cam="${esc(c)}">${esc(c)}</button>`).join('')}
            <span class="muted" style="font-size:0.75rem;margin-left:auto">${esc(notes[activeCam] || '')}</span>
          </div>
        </div>
        <div class="chat-panel">
          <div class="chat-head"><span>💬 Live Fan Chat</span><button class="btn btn-ghost btn-sm" id="cheerBtn">🔥 Cheer</button></div>
          <div class="chat-list">${s.sportsChat.map((m) => `<div class="chat-msg"><strong>${esc(m.author)}:</strong>${esc(m.text)}</div>`).join('')}</div>
          <form id="sportsChatForm" class="chat-form">
            <input id="sportsChatInput" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" enterkeyhint="send" placeholder="Send live reaction…" required />
            <button class="btn btn-primary btn-sm" type="submit">Send</button>
          </form>
        </div>
      </section>
      <div class="card-grid">${getFiltered(cachedContent).filter((i) => i.isLive || i.type === 'sports').map((it) => mediaCardHtml(it)).join('')}</div>
    `;
  }

  function renderShorts() {
    const s = Store.getState();
    const shorts = getFiltered(cachedContent).filter((i) => i.type === 'short');
    $app.innerHTML = `
      <div class="section-head">
        <div><h2>⚡ Shorts &amp; Vertical Reels</h2><div class="sub">Double-tap any Reel to ❤️ like · Tap to pause/play</div></div>
        <button class="btn btn-primary btn-sm" data-tab="studio">+ Upload Reel</button>
      </div>
      <div class="shorts-grid">
        ${shorts.map((item) => {
          const liked = s.likedContent.includes(item.id);
          const saved = s.watchlist.includes(item.id);
          return `
            <article class="short-card" data-dbl-like="${esc(item.id)}">
              <video src="${esc(item.mediaUrl)}" poster="${esc(item.thumbnailUrl)}" loop muted playsinline autoplay data-reel-toggle></video>
              <div class="short-shade"></div>
              <div class="short-info">
                <span class="badge badge-orig" style="margin-bottom:5px">🛡️ NexGuard</span>
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.description)}</p>
                <div style="margin-top:6px;display:flex;gap:8px;align-items:center;font-size:0.78rem">
                  <button data-creator="${esc(item.creatorId)}" style="font-weight:700">@${esc(item.creatorName.replace(/\s+/g, '').toLowerCase())}</button>
                  <button class="btn btn-ghost btn-sm" data-follow="${esc(item.creatorId)}">${s.following.includes(item.creatorId) ? 'Following' : 'Follow'}</button>
                </div>
              </div>
              <div class="short-actions">
                <button class="short-act" data-like="${esc(item.id)}"><span>${liked ? '❤️' : '🤍'}</span><small>${fmtNum(item.likesCount + (liked ? 1 : 0))}</small></button>
                <button class="short-act" data-play="${esc(item.id)}"><span>💬</span><small>Talk</small></button>
                <button class="short-act" data-save="${esc(item.id)}"><span>${saved ? '🔖' : '📑'}</span><small>Save</small></button>
                <button class="short-act" data-share="${esc(item.id)}"><span>↗️</span><small>Share</small></button>
                <button class="short-act" data-mute-reel><span>🔇</span><small>Sound</small></button>
              </div>
            </article>
          `;
        }).join('') || '<div class="empty">No Shorts match this filter.</div>'}
      </div>
    `;
  }

  function renderSocial() {
    const s = Store.getState();
    const peerObj = Seed.creators.find((p) => p.id === activeDmPeer) || Seed.creators[0];
    const msgs = s.dms[activeDmPeer] || [];
    $app.innerHTML = `
      <div class="section-head"><div><h2>💬 Social Feed, 24h Stories &amp; DMs</h2><div class="sub">Double-tap photos to like · Tap stories to view</div></div></div>
      <div class="stories-row">
        <div class="story-ring" id="addStoryBtn"><div class="story-avatar story-add">＋</div><span>Your Story</span></div>
        ${cachedStories.map((st) => `<div class="story-ring" data-story="${esc(st.id)}"><div class="story-avatar"><img src="${esc(st.mediaUrl)}" alt="${esc(st.author)}" /></div><span>${esc(st.author)}</span></div>`).join('')}
      </div>
      <div class="social-layout">
        <div>
          <form id="postForm" class="panel">
            <h3>Share a Post ${s.user ? '' : '<span class="badge badge-gold">Sign In Required</span>'}</h3>
            <div class="field"><textarea id="postCaption" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences" placeholder="Share behind-the-scenes, announcements, #NexOraOriginal…" required></textarea></div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <input id="postFile" type="file" accept="image/*" style="font-size:0.78rem;max-width:200px" />
              <button class="btn btn-primary btn-sm" type="submit" style="margin-left:auto">Publish Post</button>
            </div>
          </form>
          ${cachedPosts.map((p) => {
            const liked = s.likedPosts.includes(p.id);
            const saved = s.savedPosts.includes(p.id);
            return `
              <article class="post-card" data-dbl-post="${esc(p.id)}">
                <div class="post-head">
                  <div class="post-author"><div class="avatar-sm">${esc((p.author_name || 'N')[0])}</div><div><strong>${esc(p.author_name)}</strong><div class="muted" style="font-size:0.72rem">@${esc(p.author_handle)} · NexGuard ✓</div></div></div>
                  <button class="btn btn-ghost btn-sm" data-report="${esc(p.id)}" data-rtype="post">Report</button>
                </div>
                ${p.media_url ? `<img class="post-img" src="${esc(p.media_url)}" alt="" loading="lazy" />` : ''}
                <div class="post-body"><p>${esc(p.caption)}</p><div class="tags">${(p.hashtags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div></div>
                <div class="post-actions">
                  <button class="btn btn-ghost btn-sm" data-like-post="${esc(p.id)}">${liked ? '❤️' : '🤍'} ${fmtNum((p.likes_count || 0) + (liked ? 1 : 0))}</button>
                  <button class="btn btn-ghost btn-sm" data-save-post="${esc(p.id)}">${saved ? '🔖 Saved' : '📑 Save'}</button>
                  <button class="btn btn-ghost btn-sm" data-share-text="${esc(p.caption)}">↗ Share</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
        <aside>
          <div class="panel">
            <h3>Direct Messages</h3>
            <div class="chips">${Seed.creators.map((c) => `<button class="chip ${activeDmPeer === c.id ? 'active' : ''}" data-peer="${esc(c.id)}">${esc(c.name.split(' ')[0])}</button>`).join('')}</div>
            <div class="chat-panel" style="max-height:340px">
              <div class="chat-head"><span>${esc(peerObj.name)} ✓</span><small class="muted">Online</small></div>
              <div class="chat-list">${msgs.map((m) => `<div class="chat-msg"><strong>${esc(m.author)}:</strong>${esc(m.text)}</div>`).join('')}</div>
              <form id="dmForm" class="chat-form"><input id="dmInput" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" enterkeyhint="send" placeholder="Message ${esc(peerObj.name)}…" required /><button class="btn btn-primary btn-sm" type="submit">Send</button></form>
            </div>
          </div>
        </aside>
      </div>
    `;
  }

  function renderShows() {
    const s = Store.getState();
    $app.innerHTML = `
      <div class="section-head">
        <div><h2>🎟️ Live Shows &amp; Event Organizer</h2><div class="sub">Book QR passes · Hosts earn 70% creator share</div></div>
        <button class="btn btn-ghost btn-sm" id="currencyToggleBtn">${esc(s.currency)}</button>
      </div>
      <div class="shows-grid">${cachedShows.map(showCardHtml).join('')}</div>
      ${s.tickets.length ? `<div class="section-head"><h2>🎫 My Passes (${s.tickets.length})</h2></div><div class="shows-grid">${s.tickets.map((t) => `<div class="panel" style="text-align:center"><span class="badge ${t.isTestPreview ? 'badge-warn' : 'badge-safe'}">${t.isTestPreview ? 'TEST PREVIEW (₹0)' : 'Confirmed'}</span><h3>${esc(t.showTitle)}</h3><div class="qr-wrap">${t.qrSvg}</div><div style="font-weight:800">${esc(t.passCode)}</div></div>`).join('')}</div>` : ''}
      <form id="createShowForm" class="panel" style="margin-top:20px">
        <h3>🎤 Organize a Live Show ${s.user ? '' : '<span class="badge badge-gold">Sign In Required</span>'}</h3>
        <div class="form-grid">
          <div class="field"><label>Title</label><input name="title" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="words" required placeholder="Acoustic Night Live" /></div>
          <div class="field"><label>Category</label><select name="category"><option>Concert</option><option>Comedy</option><option>Watch Party</option><option>Sports</option><option>Workshop</option></select></div>
          <div class="field"><label>Venue</label><input name="venue" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="words" required placeholder="Virtual Arena" /></div>
          <div class="field"><label>Ticket Price (INR)</label><input name="priceInr" type="number" inputmode="numeric" min="0" value="0" /></div>
        </div>
        <div class="field"><label>Description</label><textarea name="description" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences"></textarea></div>
        <button class="btn btn-primary btn-sm" type="submit">Publish Show</button>
      </form>
    `;
  }

  function renderStudio() {
    const s = Store.getState();
    $app.innerHTML = `
      <div class="section-head">
        <div><h2>🎬 NexStudio — Upload &amp; Go Live</h2><div class="sub">Upload videos, Shorts &amp; photos — verified accounts only</div></div>
        <button class="btn btn-ghost btn-sm" data-tab="earn">💰 Monetization →</button>
      </div>
      ${Store.isCloudSignedIn() ? `
        <div class="offline-banner" style="background:rgba(34,197,94,0.12);border-color:rgba(34,197,94,0.45);color:#bbf7d0">
          <span>🟢</span>
          <div><strong>Cloud Sync Active (Google Cloud · nexora-db):</strong> Your uploads, cover photos, and channel metadata save permanently to Cloud Firestore and survive app reinstalls. <em>(Large raw video blobs need Cloud Storage / R2 for permanent streaming.)</em></div>
        </div>
      ` : (Store.getMode() !== 'api' ? `
        <div class="offline-banner">
          <span>☁️</span>
          <div><strong>Sign in with Google for Cloud Sync:</strong> Guests / local-mode uploads stay only on this phone and clear on reinstall. Tap <strong>Create Account → Continue with Google</strong> to save permanently to Google Cloud.</div>
        </div>
      ` : '')}
      ${!s.user ? `
        <div class="panel" style="text-align:center;padding:34px 18px;border-color:var(--mag)">
          <h3>🔒 Verified Account Required to Upload or Go Live</h3>
          <p class="muted" style="font-size:0.86rem;margin:8px auto 16px;max-width:440px">To prevent spam and piracy, every creator on NexOra must sign in and verify their account with a 6-digit OTP before uploading media or starting a livestream.</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-primary" data-openauth="register">Create Account + Verify OTP</button>
            <button class="btn btn-ghost" data-openauth="login">Sign In</button>
          </div>
        </div>
      ` : `
        <div class="social-layout">
          <form id="uploadForm" class="panel">
            <h3>Upload Original Media as <strong>${esc(s.user.name)}</strong></h3>
            <div class="field"><label>Title</label><input name="title" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" required placeholder="e.g. Golden Hour Drone Flight" /></div>
            <div class="form-grid">
              <div class="field"><label>Format</label><select name="type"><option value="video">Long-Form Video</option><option value="short">Vertical Short / Reel</option><option value="movie">OTT Short Film</option><option value="cartoon">Kids Animation</option></select></div>
              <div class="field"><label>Category</label><select name="categorySlug"><option value="creators">Creator Videos</option><option value="shorts">Shorts &amp; Reels</option><option value="movies">Movies</option><option value="kids">Kids</option><option value="documentaries">Documentaries</option></select></div>
            </div>
            <div class="field"><label>Description &amp; Hashtags</label><textarea name="description" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences"></textarea></div>
            <div class="field"><label>Select Video / Image File</label><input id="studioFile" type="file" accept="video/*,image/*" /></div>
            <div class="check-row"><input id="kidsCheck" name="isKidsSafe" type="checkbox" /><label for="kidsCheck"><strong>Kids Safe (U-rated family content)</strong></label></div>
            <div class="check-row"><input id="nexguardCheck" name="nexguardDeclared" type="checkbox" required /><label for="nexguardCheck"><strong>NexGuard™ Declaration:</strong> 100% original or licensed work. Zero piracy.</label></div>
            <button class="btn btn-primary" type="submit">🚀 Publish to Channel</button>
          </form>
          <div class="panel">
            <h3>📷 Live Camera Broadcast &amp; Recorder</h3>
            <div class="camera-box">
              <video id="camPreview" autoplay muted playsinline></video>
              <span id="recBadge" class="rec-dot hidden">● REC</span>
              <div id="camPlaceholder" class="muted" style="text-align:center;padding:14px">Tap Start Camera to preview or record a 5s clip.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" id="startCamBtn">Start Camera</button>
              <button class="btn btn-ghost btn-sm" id="recClipBtn" disabled>⏺ Record 5s</button>
              <button class="btn btn-ghost btn-sm" id="stopCamBtn" disabled>Stop</button>
            </div>
            <p id="recStatus" class="muted" style="font-size:0.78rem;margin-top:8px"></p>
          </div>
        </div>
      `}
    `;
  }

  function renderEarn() {
    const s = Store.getState();
    const myUploads = cachedContent.filter((c) => c.creatorId === s.user?.id || c.isUserUpload);
    const totalViews = myUploads.reduce((sum, x) => sum + Number(x.viewsCount || 0), 0);
    const followers = s.user ? s.following.length : 0;
    const estHours = ((totalViews * 3.2) / 60).toFixed(1);
    $app.innerHTML = `
      <div class="section-head">
        <div><h2>💰 NexOra Partner Program &amp; Monetization</h2><div class="sub">How creators earn money on NexOra — transparent policy &amp; revenue splits</div></div>
        <span class="badge badge-gold">Up to 70% Creator Share</span>
      </div>

      <div class="kpi-row">
        <div class="kpi"><b>55% / 45%</b><span>Long-Form Video Ad Share</span></div>
        <div class="kpi"><b>45% Pool</b><span>Vertical Shorts Ad Share</span></div>
        <div class="kpi"><b>70% / 30%</b><span>Live Shows, Gifts &amp; Tips</span></div>
        <div class="kpi"><b>₹1,000</b><span>Minimum Payout ($15 USD)</span></div>
      </div>

      <div class="social-layout">
        <div>
          <div class="panel">
            <h3>📊 Eligibility Progress</h3>
            <div style="display:flex;justify-content:space-between;font-size:0.82rem"><span>Followers (Tier 1: 500 · Tier 2: 1,000)</span><strong>${followers} / 1,000</strong></div>
            <div class="elig-bar"><div class="elig-fill" style="width:${Math.min(100, (followers / 1000) * 100)}%"></div></div>
            <div style="display:flex;justify-content:space-between;font-size:0.82rem"><span>Original Uploads (Tier 1: 3)</span><strong>${myUploads.length} / 3</strong></div>
            <div class="elig-bar"><div class="elig-fill" style="width:${Math.min(100, (myUploads.length / 3) * 100)}%"></div></div>
            <div style="display:flex;justify-content:space-between;font-size:0.82rem"><span>Watch Hours (Tier 2: 4,000 hrs)</span><strong>${estHours} / 4,000</strong></div>
            <div class="elig-bar"><div class="elig-fill" style="width:${Math.min(100, (Number(estHours) / 4000) * 100)}%"></div></div>
            <p class="muted" style="font-size:0.78rem">Active Copyright Strikes: <strong style="color:var(--green)">0 / 3 (Clean Record)</strong></p>
          </div>

          <div class="panel">
            <h3>🧮 Monthly Earnings Estimator</h3>
            <div class="field"><label>Long-Form Monthly Views: <strong id="lvLabel">50,000</strong></label><input id="lvRange" type="range" min="0" max="500000" step="5000" value="50000" /></div>
            <div class="field"><label>Shorts Monthly Views: <strong id="svLabel">200,000</strong></label><input id="svRange" type="range" min="0" max="2000000" step="20000" value="200000" /></div>
            <div class="summary-box">
              <div class="summary-row"><span>Long-Form Ads (~₹62 RPM est.)</span><strong id="lvEarn">₹3,100</strong></div>
              <div class="summary-row"><span>Shorts Pool (~₹6 RPM est.)</span><strong id="svEarn">₹1,200</strong></div>
              <div class="summary-row summary-total"><span>Estimated Monthly Payout</span><span id="totEarn">₹4,300</span></div>
            </div>
            <small class="muted">Estimates vary by audience country, watch time, and advertiser demand.</small>
          </div>

          <div class="panel">
            <h3>📜 Official Monetization &amp; Payout Policy</h3>
            <ul class="plan-perks" style="margin-bottom:10px">
              <li><strong>Payout Methods:</strong> UPI (India), Bank Transfer (NEFT/IMPS/RTGS), and PayPal / Stripe Connect (International).</li>
              <li><strong>Payout Cycle:</strong> Net-15 monthly settlement between the 15th and 21st of each month once balance ≥ ₹1,000 ($15 USD).</li>
              <li><strong>Tax &amp; KYC:</strong> Legal name + tax ID (PAN in India) verified before payout. Standard TDS applies per law.</li>
              <li><strong>Strict Anti-Piracy Rule:</strong> Only 100% original or properly licensed content earns revenue. Re-uploaded movies, TV, or sports clips receive immediate demonetization and NexGuard strikes (3 strikes = permanent ban).</li>
              <li><strong>No Fake Traffic:</strong> Bots, click-farms, or view manipulation trigger permanent clawback.</li>
            </ul>
          </div>
        </div>

        <aside>
          <form id="monetizeApplyForm" class="panel">
            <h3>Apply for Partner Program &amp; KYC</h3>
            ${s.monetizationApp ? `<div class="summary-box"><span class="badge badge-gold">Status: ${esc(s.monetizationApp.status)}</span><div style="margin-top:6px;font-size:0.82rem">${esc(s.monetizationApp.kyc_name)} · ${esc(s.monetizationApp.payout_method.toUpperCase())}: ${esc(s.monetizationApp.payout_destination)}</div></div>` : ''}
            <div class="field"><label>Program Tier</label><select name="tier"><option value="tier1">Tier 1 — Fan Funding &amp; Live Events</option><option value="tier2">Tier 2 — Full Ad Revenue Share</option></select></div>
            <div class="field"><label>Legal Name (as on Bank / PAN)</label><input name="kycName" required placeholder="Full legal name" /></div>
            <div class="field"><label>PAN / Tax ID (only last 4 stored)</label><input name="kycPan" required placeholder="ABCDE1234F" /></div>
            <div class="field"><label>Payout Method</label><select name="payoutMethod"><option value="upi">UPI (India)</option><option value="bank">Bank Account (NEFT/IMPS)</option><option value="paypal">PayPal / Global</option></select></div>
            <div class="field"><label>UPI ID / Account Ref / PayPal Email</label><input name="payoutDestination" required placeholder="name@okaxis" /></div>
            <button class="btn btn-primary btn-block" type="submit">Submit Application</button>
          </form>
        </aside>
      </div>
    `;
    bindEstimator();
  }

  function bindEstimator() {
    const lv = document.getElementById('lvRange');
    const sv = document.getElementById('svRange');
    if (!lv || !sv) return;
    const upd = () => {
      const l = Number(lv.value), sh = Number(sv.value);
      const le = Math.round((l / 1000) * 62), se = Math.round((sh / 1000) * 6);
      document.getElementById('lvLabel').textContent = l.toLocaleString();
      document.getElementById('svLabel').textContent = sh.toLocaleString();
      document.getElementById('lvEarn').textContent = `₹${le.toLocaleString()}`;
      document.getElementById('svEarn').textContent = `₹${se.toLocaleString()}`;
      document.getElementById('totEarn').textContent = `₹${(le + se).toLocaleString()}`;
    };
    lv.addEventListener('input', upd);
    sv.addEventListener('input', upd);
  }

  function renderProfile() {
    const s = Store.getState();
    const wl = s.watchlist.map((id) => cachedContent.find((c) => c.id === id)).filter(Boolean);
    $app.innerHTML = `
      <div class="kpi-row">
        <div class="kpi"><b>${wl.length}</b><span>Watchlist</span></div>
        <div class="kpi"><b>${s.tickets.length}</b><span>QR Passes</span></div>
        <div class="kpi"><b>${s.following.length}</b><span>Following</span></div>
        <div class="kpi"><b>${s.subscription ? esc(s.subscription.planName) : 'Free'}</b><span>Plan</span></div>
      </div>

      <div class="social-layout">
        <div>
          <div class="panel">
            ${s.user ? `
              <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
                <div class="avatar-sm" style="width:50px;height:50px;font-size:1.3rem">${esc(s.user.name[0].toUpperCase())}</div>
                <div><h3>${esc(s.user.name)} ✅</h3><p class="muted" style="font-size:0.82rem">${esc(s.user.email)} · @${esc(s.user.handle)}</p></div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-primary btn-sm" data-tab="studio">+ Upload Video</button>
                <button class="btn btn-ghost btn-sm" data-tab="earn">💰 Monetize</button>
                <button class="btn btn-ghost btn-sm" id="logoutBtn">Sign Out</button>
                <button class="btn btn-ghost btn-sm" id="exportDataBtn">Export Data</button>
              </div>
            ` : `
              <h3>Sign In or Create Your Account</h3>
              <p class="muted" style="font-size:0.84rem;margin-bottom:12px">Create a verified account with Google, Facebook, or Email + mandatory 6-digit OTP to upload videos, chat, book tickets, and earn revenue.</p>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-primary" data-openauth="register">Create Account + OTP</button>
                <button class="btn btn-ghost" data-openauth="login">Sign In</button>
              </div>
            `}
          </div>

          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
              <h3>💎 Membership Plans</h3>
              <button class="btn btn-ghost btn-sm" id="currencyToggleBtn">Currency: ${esc(s.currency)}</button>
            </div>
            <div class="plans-grid">
              ${Seed.plans.map((p, idx) => `
                <div class="plan-card ${idx === 2 ? 'popular' : ''}">
                  ${idx === 2 ? '<span class="badge badge-orig" style="align-self:flex-start">Best Value</span>' : ''}
                  <h4>${esc(p.name)}</h4>
                  <div class="plan-price">${fmtMoney(p.price_inr, p.price_usd, s.currency)} <small>/ mo</small></div>
                  <div class="muted" style="font-size:0.76rem">${esc(p.quality)} · ${p.screens} screen${p.screens > 1 ? 's' : ''}</div>
                  <ul class="plan-perks">${p.perks.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
                  <button class="btn ${idx === 2 ? 'btn-primary' : 'btn-ghost'} btn-sm" data-checkout="${esc(p.id)}">
                    ${idx === 0 ? 'Select Free Plan' : 'Proceed to Checkout →'}
                  </button>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="panel">
            <h3>📂 Playlists (${s.playlists.length})</h3>
            <form id="playlistForm" style="display:flex;gap:8px;margin-bottom:10px">
              <input name="title" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" enterkeyhint="done" placeholder="New playlist name…" required style="flex:1;padding:8px 11px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.84rem" />
              <button class="btn btn-ghost btn-sm" type="submit">Create</button>
            </form>
            ${s.playlists.map((pl) => `<div style="padding:7px 0;border-bottom:1px solid var(--border);font-size:0.84rem"><strong>${esc(pl.title)}</strong> <span class="muted">(${pl.itemIds.length} items)</span></div>`).join('')}
          </div>

          ${s.transactions.length ? `
          <div class="panel">
            <h3>🧾 Billing Invoices</h3>
            ${s.transactions.map((tx) => `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border);font-size:0.82rem"><div><strong>${esc(tx.label)}</strong><div class="muted" style="font-size:0.72rem">${esc(tx.invoice)} · ${esc(tx.date)}</div></div><strong>${tx.currency === 'USD' ? '$' : '₹'}${Number(tx.amount).toFixed(2)}</strong></div>`).join('')}
          </div>` : ''}
        </div>

        <aside>
          <div class="panel web-only">
            <h3>📲 Download &amp; Install</h3>
            <div style="display:flex;flex-direction:column;gap:8px">
              <button class="btn btn-primary btn-sm" id="profileInstallBtn">Install Web App (PWA)</button>
              <a class="btn btn-ghost btn-sm" href="${esc(Seed.apkUrl)}" target="_blank" rel="noopener">Download Android APK</a>
            </div>
          </div>

          <form id="ticketForm" class="panel">
            <h3>🎧 Support Ticket</h3>
            <div class="field"><label>Subject</label><input name="subject" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" required /></div>
            <div class="field"><label>Priority</label><select name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
            <div class="field"><label>Message</label><textarea name="message" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences" required></textarea></div>
            <button class="btn btn-primary btn-sm" type="submit">Send Ticket</button>
          </form>

          <div class="panel">
            <h3>❓ FAQs</h3>
            ${Seed.faqs.map((f) => `<details style="padding:7px 0;border-bottom:1px solid var(--border);font-size:0.82rem"><summary style="cursor:pointer;font-weight:600">${esc(f.q)}</summary><p class="muted" style="margin-top:5px">${esc(f.a)}</p></details>`).join('')}
          </div>

          <div class="panel">
            <h3>🔌 Cloud Sync &amp; Backend</h3>
            <p class="muted" style="font-size:0.76rem;margin-bottom:7px">Status: <strong>${Store.isCloudSignedIn() ? '🟢 Google Cloud Synced (nexora-db)' : (Store.getMode() === 'api' ? '🟢 Live Cloud API Connected' : '☁️ Firebase Ready — Sign in with Google to sync')}</strong></p>
            <div style="display:flex;gap:6px">
              <input id="apiBaseInput" type="url" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(s.apiBase || '')}" placeholder="https://api.yourdomain.com" style="flex:1;padding:7px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.78rem" />
              <button class="btn btn-ghost btn-sm" id="saveApiBtn">Link</button>
            </div>
            <p class="muted" style="font-size:0.71rem;margin-top:6px">Your Google account syncs profiles, watchlists, playlists, posts &amp; uploads across reinstalls via Cloud Firestore (<code>nexora-db</code>).</p>
          </div>
        </aside>
      </div>
    `;
  }

  function render() {
    updateHeader();
    if (currentTab !== 'studio') stopCamera();
    switch (currentTab) {
      case 'originals': renderOriginals(); break;
      case 'creators': renderCreators(); break;
      case 'ott': renderOtt(); break;
      case 'sports': renderSports(); break;
      case 'shorts': renderShorts(); break;
      case 'social': renderSocial(); break;
      case 'shows': renderShows(); break;
      case 'studio': renderStudio(); break;
      case 'earn': renderEarn(); break;
      case 'profile': renderProfile(); break;
      default: renderHome();
    }
    const inlineInput = document.getElementById('inlineSearchInput');
    if (inlineInput) {
      let composing = false;
      const runInline = (inp) => {
        searchQuery = inp.value;
        const pos = inp.selectionStart;
        render();
        const next = document.getElementById('inlineSearchInput');
        if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch { /* ignore */ } }
      };
      inlineInput.addEventListener('compositionstart', () => { composing = true; });
      inlineInput.addEventListener('compositionend', (e) => { composing = false; runInline(e.target); });
      inlineInput.addEventListener('input', (e) => {
        if (composing || e.isComposing) return;
        runInline(e.target);
      });
    }
  }

  function openPlayer(id) {
    const item = cachedContent.find((c) => c.id === id);
    if (!item) return;
    $searchDrawer.classList.add('hidden');
    Store.addHistory(item.id);
    const s = Store.getState();
    const liked = s.likedContent.includes(item.id);
    const saved = s.watchlist.includes(item.id);
    const cmts = s.comments[item.id] || [];
    openModal(item.title, `
      <div class="player-frame">
        ${item.isImage
          ? `<img src="${esc(item.mediaUrl)}" style="width:100%;height:100%;object-fit:contain" />`
          : `<video id="activePlayerVid" src="${esc(item.mediaUrl)}" poster="${esc(item.thumbnailUrl)}" controls autoplay playsinline></video>`
        }
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <span class="badge badge-orig">${esc(item.qualityBadge)}</span>
        <select id="speedSelect" style="padding:4px 8px;border-radius:8px;background:rgba(255,255,255,0.08);border:1px solid var(--border);font-size:0.75rem">
          <option value="0.75">0.75x</option><option value="1" selected>1x Speed</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2x</option>
        </select>
        <button class="btn btn-ghost btn-sm" id="pipBtn">PiP</button>
        <div style="margin-left:auto;display:flex;gap:5px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" data-like="${esc(item.id)}">${liked ? '❤️' : '🤍'} ${fmtNum(item.likesCount + (liked ? 1 : 0))}</button>
          <button class="btn btn-ghost btn-sm" data-save="${esc(item.id)}">${saved ? '✓ Saved' : '+ List'}</button>
          <button class="btn btn-ghost btn-sm" data-report="${esc(item.id)}" data-rtype="content">🚩</button>
        </div>
      </div>
      <p style="font-size:0.86rem;color:#d6d3e3;margin-bottom:12px">${esc(item.description)}</p>
      <div class="panel" style="padding:12px;margin:0">
        <h3 style="font-size:0.9rem">Comments (${cmts.length})</h3>
        <form id="commentForm" data-cid="${esc(item.id)}" style="display:flex;gap:7px;margin-bottom:8px">
          <input id="commentInput" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" enterkeyhint="send" placeholder="Add a comment…" required style="flex:1;padding:7px 11px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.82rem" />
          <button class="btn btn-primary btn-sm" type="submit">Post</button>
        </form>
        <div style="display:flex;flex-direction:column;gap:6px">${cmts.map((c) => `<div class="chat-msg"><strong>${esc(c.author_name)}:</strong>${esc(c.body)}</div>`).join('') || '<p class="muted" style="font-size:0.8rem">No comments yet.</p>'}</div>
      </div>
    `);
  }

  function openCreatorChannel(creatorId) {
    const c = Seed.creators.find((x) => x.id === creatorId);
    if (!c) return;
    const vids = cachedContent.filter((i) => i.creatorId === creatorId);
    const s = Store.getState();
    openModal(`${c.name} — Channel`, `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
        <div class="avatar-sm" style="width:54px;height:54px"><img src="${esc(c.avatar)}" alt="" /></div>
        <div style="flex:1"><h3>${esc(c.name)} ${c.verified ? '✓' : ''}</h3><p class="muted" style="font-size:0.82rem">@${esc(c.handle)} · ${vids.length} originals</p></div>
        <button class="btn btn-primary btn-sm" data-follow="${esc(c.id)}">${s.following.includes(c.id) ? 'Following' : 'Follow'}</button>
      </div>
      <p style="font-size:0.86rem;margin-bottom:14px">${esc(c.bio)}</p>
      <div class="card-grid">${vids.map((v) => mediaCardHtml(v)).join('')}</div>
    `);
  }

  function burstHeart(container) {
    const h = document.createElement('div');
    h.className = 'heart-pop';
    h.textContent = '❤️';
    container.appendChild(h);
    setTimeout(() => h.remove(), 700);
  }

  // =========================================================================
  // GLOBAL EVENTS
  // =========================================================================
  document.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      currentTab = tabBtn.dataset.tab;
      window.location.hash = currentTab;
      $searchDrawer.classList.add('hidden');
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const openAuthBtn = e.target.closest('[data-openauth]');
    if (openAuthBtn) { authReturnNote = ''; openAuthModal(openAuthBtn.dataset.openauth); return; }

    const authView = e.target.closest('[data-authview]');
    if (authView) { openAuthModal(authView.dataset.authview); return; }

    const checkoutBtn = e.target.closest('[data-checkout]');
    if (checkoutBtn) { await openCheckoutModal(checkoutBtn.dataset.checkout); return; }

    const payTab = e.target.closest('[data-paymethod]');
    if (payTab) { activePayMethod = payTab.dataset.paymethod; renderCheckoutBody(); return; }

    const upiPre = e.target.closest('[data-upipreset]');
    if (upiPre) {
      const inp = document.querySelector('#checkoutConfirmForm input[name="upiId"]');
      if (inp) { inp.value = upiPre.dataset.upipreset === 'PhonePe' ? 'name@ybl' : upiPre.dataset.upipreset === 'Paytm' ? 'name@paytm' : upiPre.dataset.upipreset === 'BHIM' ? 'name@upi' : 'name@okaxis'; inp.focus(); }
      return;
    }

    const creatorBtn = e.target.closest('[data-creator]');
    if (creatorBtn) { e.stopPropagation(); openCreatorChannel(creatorBtn.dataset.creator); return; }

    const catBtn = e.target.closest('[data-cat]');
    if (catBtn) { currentCategory = catBtn.dataset.cat; render(); return; }

    const langBtn = e.target.closest('[data-lang]');
    if (langBtn) { currentLang = langBtn.dataset.lang; render(); return; }

    const quickQ = e.target.closest('[data-quickq]');
    if (quickQ) {
      searchQuery = quickQ.dataset.quickq;
      document.getElementById('mobileSearchInput').value = searchQuery;
      document.getElementById('globalSearch').value = searchQuery;
      $searchDrawer.classList.add('hidden');
      currentTab = 'home'; render(); return;
    }

    const heroDot = e.target.closest('[data-hero]');
    if (heroDot) { heroIndex = Number(heroDot.dataset.hero); render(); return; }

    const camBtn = e.target.closest('[data-cam]');
    if (camBtn) { activeCam = camBtn.dataset.cam; render(); return; }

    const peerBtn = e.target.closest('[data-peer]');
    if (peerBtn) { activeDmPeer = peerBtn.dataset.peer; render(); return; }

    const saveBtn = e.target.closest('[data-save]');
    if (saveBtn) { e.stopPropagation(); toast(Store.toggleWatchlist(saveBtn.dataset.save) ? 'Saved to Watchlist' : 'Removed'); render(); return; }

    const likeBtn = e.target.closest('[data-like]');
    if (likeBtn) { e.stopPropagation(); toast(Store.toggleLikeContent(likeBtn.dataset.like) ? 'Liked!' : 'Removed like'); render(); return; }

    const likePostBtn = e.target.closest('[data-like-post]');
    if (likePostBtn) {
      const s = Store.getState(); const id = likePostBtn.dataset.likePost;
      s.likedPosts = s.likedPosts.includes(id) ? s.likedPosts.filter((x) => x !== id) : [...s.likedPosts, id];
      Store.persist(); render(); return;
    }

    const savePostBtn = e.target.closest('[data-save-post]');
    if (savePostBtn) {
      const s = Store.getState(); const id = savePostBtn.dataset.savePost;
      s.savedPosts = s.savedPosts.includes(id) ? s.savedPosts.filter((x) => x !== id) : [...s.savedPosts, id];
      Store.persist(); toast(s.savedPosts.includes(id) ? 'Post bookmarked' : 'Bookmark removed'); render(); return;
    }

    const followBtn = e.target.closest('[data-follow]');
    if (followBtn) { e.stopPropagation(); toast(Store.toggleFollow(followBtn.dataset.follow) ? 'Following!' : 'Unfollowed'); render(); return; }

    const playEl = e.target.closest('[data-play]');
    if (playEl) { openPlayer(playEl.dataset.play); return; }

    const bookBtn = e.target.closest('[data-book]');
    if (bookBtn) {
      if (!requireSignedIn('book an event ticket pass')) return;
      const show = cachedShows.find((x) => x.id === bookBtn.dataset.book);
      if (!show) return;
      try {
        const res = await Store.bookShow(show, 1);
        openModal(res.isTestPreview ? 'Test Preview Pass (₹0 Charged)' : 'QR Event Pass Confirmed! 🎟️', `<div style="text-align:center"><div class="qr-wrap">${res.ticket.qrSvg}</div><h3>${esc(res.ticket.showTitle)}</h3><p style="font-weight:900;color:#ff9bc5;letter-spacing:0.08em">${esc(res.ticket.passCode)}</p><p class="muted" style="font-size:0.8rem">Ref: ${esc(res.invoiceNumber)}</p></div>`, true);
        render();
      } catch (err) {
        if (err.code === 'GATEWAY_NOT_CONNECTED') {
          const cur = Store.getState().currency;
          openGatewayRequiredModal({
            title: `${show.title} (Ticket ×1)`,
            quotedTotal: cur === 'USD' ? show.price_usd : show.price_inr,
            currency: cur,
            paymentRef: 'Event Ticket Checkout',
            kind: 'show',
            show,
            quantity: 1,
          });
          return;
        }
        toast(err.message);
      }
      return;
    }

    const storyBtn = e.target.closest('[data-story]');
    if (storyBtn) {
      const st = cachedStories.find((x) => x.id === storyBtn.dataset.story);
      if (st) openModal(`${st.author} — 24h Story`, `<div class="story-progress"><div></div></div><img src="${esc(st.mediaUrl)}" style="width:100%;max-height:66vh;object-fit:cover;border-radius:12px;margin-bottom:8px" /><p>${esc(st.caption)}</p>`, true);
      return;
    }

    const wpBtn = e.target.closest('[data-watchparty]');
    if (wpBtn) {
      if (!requireSignedIn('host a Watch Party')) return;
      const code = `WP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      openModal('Watch Party Created 🎉', `<div class="summary-box" style="text-align:center"><strong style="font-size:1.3rem;letter-spacing:0.12em;color:#ff9bc5">${code}</strong></div><button class="btn btn-primary btn-block" onclick="navigator.clipboard?.writeText('${code}')">Copy Invite Code</button>`, true);
      return;
    }

    const reportBtn = e.target.closest('[data-report]');
    if (reportBtn) {
      e.stopPropagation();
      openModal('Report Copyright / Abuse', `<form id="reportForm" data-tid="${esc(reportBtn.dataset.report)}" data-rtype="${esc(reportBtn.dataset.rtype || 'content')}"><div class="field"><label>Reason</label><select name="reason"><option value="copyright">Copyright / Piracy</option><option value="abuse">Harassment / Abuse</option><option value="spam">Spam</option></select></div><div class="field"><label>Details</label><textarea name="details" rows="3" required></textarea></div><button class="btn btn-primary btn-block" type="submit">Submit Report</button></form>`, true);
      return;
    }

    const legalBtn = e.target.closest('[data-legal]');
    if (legalBtn) { openModal(legalBtn.dataset.legal.toUpperCase(), `<p style="font-size:0.88rem;line-height:1.65">${esc(Seed.legal[legalBtn.dataset.legal] || '')}</p>`, true); return; }

    const shareBtn = e.target.closest('[data-share]');
    if (shareBtn) { e.stopPropagation(); navigator.clipboard?.writeText(window.location.href).catch(() => {}); toast('Link copied!'); return; }

    const shareText = e.target.closest('[data-share-text]');
    if (shareText) { navigator.clipboard?.writeText(shareText.dataset.shareText).catch(() => {}); toast('Caption copied!'); return; }

    const dblReel = e.target.closest('[data-dbl-like]');
    if (dblReel && e.target.tagName === 'VIDEO') {
      const now = Date.now();
      if (now - lastTapTime < 280) {
        if (!Store.getState().likedContent.includes(dblReel.dataset.dblLike)) Store.toggleLikeContent(dblReel.dataset.dblLike);
        burstHeart(dblReel);
      } else {
        if (e.target.paused) e.target.play().catch(() => {}); else e.target.pause();
      }
      lastTapTime = now; return;
    }

    const muteBtn = e.target.closest('[data-mute-reel]');
    if (muteBtn) { const v = muteBtn.closest('.short-card')?.querySelector('video'); if (v) { v.muted = !v.muted; muteBtn.querySelector('span').textContent = v.muted ? '🔇' : '🔊'; } return; }

    // Direct IDs
    const id = e.target.id;
    if (id === 'splashSkip') { document.getElementById('splash').classList.add('hide'); }
    else if (id === 'dismissAnnounce') { document.getElementById('announceBar').classList.add('hidden'); }
    else if (id === 'mobileSearchBtn') {
      $searchDrawer.classList.toggle('hidden');
      if (!$searchDrawer.classList.contains('hidden')) {
        const inp = document.getElementById('mobileSearchInput');
        inp.focus(); updateSearchSuggestions(inp.value.trim());
      }
    } else if (id === 'closeSearchBtn') { $searchDrawer.classList.add('hidden'); }
    else if (id === 'kidsToggle' || id === 'ottKidsBtn') {
      const s = Store.getState(); s.kidsSafe = !s.kidsSafe; Store.persist();
      toast(s.kidsSafe ? 'Kids Safe Mode ON' : 'Kids Safe Mode OFF'); render();
    } else if (id === 'notifBtn') {
      openModal('Notifications', Store.getState().notifications.map((n) => `<div class="panel" style="padding:11px;margin-bottom:8px"><strong>${esc(n.title)}</strong><p class="muted" style="font-size:0.8rem">${esc(n.message)}</p></div>`).join(''), true);
    } else if (id === 'installBtn' || id === 'heroInstallBtn' || id === 'profileInstallBtn') {
      if (deferredInstallPrompt) { deferredInstallPrompt.prompt(); deferredInstallPrompt = null; }
      else openModal('Install NexOra App', `<p style="font-size:0.88rem;margin-bottom:10px"><strong>Android Chrome:</strong> Menu (⋮) → Add to Home screen.<br><strong>iPhone Safari:</strong> Share → Add to Home Screen.</p><a class="btn btn-primary btn-block" href="${esc(Seed.apkUrl)}" target="_blank" rel="noopener">Download Android APK</a>`, true);
    } else if (id === 'currencyToggleBtn') {
      const s = Store.getState(); s.currency = s.currency === 'INR' ? 'USD' : 'INR'; Store.persist(); render();
    } else if (id === 'clearSearchBtn') {
      searchQuery = ''; document.getElementById('globalSearch').value = ''; render();
    } else if (id === 'cheerBtn') {
      Store.getState().sportsChat.push({ author: Store.getState().user?.name || 'Fan', text: '🔥 WHAT A MOMENT!' }); Store.persist(); render();
    } else if (id === 'applyCouponBtn') {
      const code = document.getElementById('checkoutCoupon').value.trim();
      if (activeCheckout) openCheckoutModal(activeCheckout.planId || activeCheckout.reference_id, code);
    } else if (id === 'togglePwBtn') {
      const inp = document.getElementById('authPwInput');
      if (inp) {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        e.target.textContent = show ? '🙈' : '👁';
        e.target.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      }
    } else if (e.target.dataset?.useEmail) {
      const inp = document.getElementById('authEmailInput');
      if (inp) {
        inp.value = e.target.dataset.useEmail;
        const hint = document.getElementById('emailTypoHint');
        if (hint) { hint.innerHTML = ''; hint.classList.add('hidden'); }
        inp.focus();
      }
    } else if (id === 'oauthGoogleBtn') {
      if (window.NexOraEnv?.isNative) {
        showAuthAlert('Inside the Android app, Google Sign-In popups may be restricted by WebView. Tap "Open in Browser" below to sign in with Google, or use Email + OTP below.', true);
        const box = document.getElementById('authAlert');
        if (box) {
          const link = document.createElement('a');
          link.href = 'https://nexora-global-389973467693.asia-southeast1.run.app/';
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = ' → Open in Browser to Sign In';
          link.style.color = '#fff';
          link.style.fontWeight = '700';
          link.style.textDecoration = 'underline';
          box.appendChild(link);
        }
        return;
      }
      try {
        showAuthAlert('Opening Google Sign-In…', true);
        const res = await Store.signInWithGoogle();
        if (res && res.user) {
          await refreshData();
          closeModal();
          toast(`✅ Signed in as ${res.user.name} (Cloud Sync Active!)`);
          render();
        }
      } catch (err) {
        showAuthAlert(err.message || 'Google Sign-In failed. Please try again.');
        if (err.showBrowserLink) {
          const box = document.getElementById('authAlert');
          if (box) {
            const link = document.createElement('a');
            link.href = window.location.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = ' Open in Browser to Sign In';
            link.style.color = '#fff';
            link.style.fontWeight = '700';
            link.style.textDecoration = 'underline';
            link.style.display = 'inline-block';
            link.style.marginLeft = '6px';
            box.appendChild(link);
          }
        }
      }
    } else if (id === 'oauthFacebookBtn') {
      showAuthAlert(Store.getCapabilities().facebookOAuth
        ? 'Launching Facebook Login…'
        : 'Facebook Login needs your live cloud server & Facebook App ID connected first. For now, tap "Create Account" with Email + OTP below.', true);
    } else if (id === 'resendOtpBtn') {
      try { const r = await Store.resendOtp(pendingOtpEmail); pendingOtpHint = r.otpHint || ''; openAuthModal('otp'); toast('New OTP generated!'); } catch (err) { showAuthAlert(err.message); }
    } else if (id === 'modalCloseBtnAlt') {
      pendingGatewayCheckout = null; closeModal();
    } else if (id === 'confirmTestPreviewBtn' && pendingGatewayCheckout) {
      try {
        if (pendingGatewayCheckout.kind === 'show') {
          const res = await Store.bookShow(pendingGatewayCheckout.show, pendingGatewayCheckout.quantity || 1, { allowTestPreview: true });
          pendingGatewayCheckout = null;
          openModal('Test Preview Pass (₹0 Charged)', `<div style="text-align:center"><div class="qr-wrap">${res.ticket.qrSvg}</div><h3>${esc(res.ticket.showTitle)}</h3><p style="font-weight:900;color:#fde68a;letter-spacing:0.08em">${esc(res.ticket.passCode)}</p><p class="muted" style="font-size:0.78rem">Test Preview only — no real money was charged.</p></div>`, true);
          render();
        } else if (activeCheckout) {
          const res = await Store.confirmCheckout(activeCheckout, activePayMethod, pendingGatewayCheckout.paymentDetails || { upiId: 'preview@okaxis' }, { allowTestPreview: true });
          pendingGatewayCheckout = null;
          activeCheckout = null;
          openModal('Test Preview Activated (₹0 Charged)', `
            <div class="summary-box">
              <div class="summary-row"><span>Plan</span><strong>${esc(res.subscription.planName)}</strong></div>
              <div class="summary-row"><span>Mode</span><strong style="color:#fde68a">TEST PREVIEW</strong></div>
              <div class="summary-row"><span>Ref</span><span>${esc(res.invoiceNumber)}</span></div>
              <div class="summary-row summary-total"><span>Charged</span><span style="color:var(--green)">₹0.00</span></div>
            </div>
            <p class="muted" style="font-size:0.76rem">Preview only on this device. Connect live Razorpay / Stripe on your cloud server to accept real payments.</p>
          `, true);
          render();
        }
      } catch (err) { toast(err.message); }
    } else if (id === 'addStoryBtn') {
      if (!requireSignedIn('post a 24-hour Story')) return;
      openModal('Add 24h Story', `<form id="storyForm"><div class="field"><label>Caption</label><input name="caption" type="text" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences" placeholder="Quick update…" required /></div><div class="field"><label>Photo</label><input id="storyFile" type="file" accept="image/*" /></div><button class="btn btn-primary btn-block" type="submit">Share Story</button></form>`, true);
    } else if (id === 'logoutBtn') {
      await Store.logout(); toast('Signed out.'); render();
    } else if (id === 'exportDataBtn') {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(Store.getState(), null, 2)], { type: 'application/json' })); a.download = 'nexora-data.json'; a.click();
    } else if (id === 'saveApiBtn') {
      Store.getState().apiBase = document.getElementById('apiBaseInput').value.trim(); Store.persist();
      const res = await Store.detectBackend();
      toast(res.mode === 'api' ? 'Connected to live Cloud API!' : 'Server unreachable — staying offline-ready.');
      await refreshData(); render();
    } else if (id === 'pipBtn') {
      const v = document.getElementById('activePlayerVid');
      if (v && document.pictureInPictureEnabled) v.requestPictureInPicture().catch(() => toast('PiP unavailable on this browser.'));
    } else if (id === 'startCamBtn') {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        document.getElementById('camPreview').srcObject = camStream;
        document.getElementById('camPlaceholder').classList.add('hidden');
        document.getElementById('recClipBtn').disabled = false;
        document.getElementById('stopCamBtn').disabled = false;
      } catch { toast('Camera permission denied.'); }
    } else if (id === 'recClipBtn' && camStream) {
      const chunks = []; mediaRecorder = new MediaRecorder(camStream);
      mediaRecorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      mediaRecorder.onstop = () => {
        recordedBlob = new File(chunks, `nexora-${Date.now()}.webm`, { type: 'video/webm' });
        document.getElementById('recBadge')?.classList.add('hidden');
        const st = document.getElementById('recStatus'); if (st) st.textContent = `Recorded (${Math.round(recordedBlob.size / 1024)} KB) — ready to publish!`;
      };
      mediaRecorder.start(); document.getElementById('recBadge').classList.remove('hidden');
      setTimeout(() => { if (mediaRecorder?.state === 'recording') mediaRecorder.stop(); }, 5000);
    } else if (id === 'stopCamBtn') {
      stopCamera(); document.getElementById('camPlaceholder')?.classList.remove('hidden');
      document.getElementById('recClipBtn').disabled = true; document.getElementById('stopCamBtn').disabled = true;
    } else if (id === 'modalClose' || e.target === $modalBackdrop) {
      closeModal();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'speedSelect') {
      const v = document.getElementById('activePlayerVid'); if (v) v.playbackRate = Number(e.target.value);
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'authEmailInput') {
      const hint = document.getElementById('emailTypoHint');
      if (!hint) return;
      const fix = suggestEmailFix(e.target.value);
      if (fix) {
        hint.innerHTML = `Did you mean <button type="button" data-use-email="${esc(fix)}">${esc(fix)}</button>?`;
        hint.classList.remove('hidden');
      } else {
        hint.innerHTML = '';
        hint.classList.add('hidden');
      }
    }
  });

  // Smoothly scroll focused input above soft keyboard on mobile & Android WebView
  document.addEventListener('focusin', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
      setTimeout(() => {
        try { e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* ignore */ }
      }, 260);
    }
  });

  document.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      if (e.target.id === 'modalAuthForm') {
        const mode = e.target.dataset.mode;
        const emailVal = String(fd.get('email') || '').trim();
        const pwVal = String(fd.get('password') || '');
        const fix = suggestEmailFix(emailVal);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
          showAuthAlert('Please enter a full email address (example: name@gmail.com).');
          return;
        }
        if (fix && mode === 'register') {
          showAuthAlert(`Check your email spelling — did you mean ${fix}? Tap the yellow suggestion under Email.`);
          return;
        }
        if (pwVal.length < 8) {
          showAuthAlert('Password must be at least 8 characters long.');
          return;
        }
        if (mode === 'register') {
          const nameVal = String(fd.get('name') || '').trim();
          if (!nameVal) { showAuthAlert('Please enter your full name.'); return; }
          const r = await Store.register({ name: nameVal, email: emailVal, phone: fd.get('phone'), password: pwVal });
          pendingOtpEmail = r.email; pendingOtpHint = r.otpHint || '';
          openAuthModal('otp');
          toast('OTP verification required before sign-in!');
        } else {
          await Store.login({ email: emailVal, password: pwVal });
          closeModal(); toast('Welcome back!'); render();
        }
      } else if (e.target.id === 'otpForm') {
        await Store.verifyOtp({ email: pendingOtpEmail, code: fd.get('code') });
        pendingOtpHint = ''; authReturnNote = '';
        closeModal(); toast('✅ Account verified & signed in!'); render();
      } else if (e.target.id === 'checkoutConfirmForm') {
        const details = Object.fromEntries(fd);
        try {
          const res = await Store.confirmCheckout(activeCheckout, activePayMethod, details);
          const sym = res.currency === 'USD' ? '$' : '₹';
          openModal('Payment Confirmed 🎉', `
            <div class="summary-box">
              <div class="summary-row"><span>Plan</span><strong>${esc(res.subscription.planName)}</strong></div>
              <div class="summary-row"><span>Invoice</span><span>${esc(res.invoiceNumber)}</span></div>
              <div class="summary-row"><span>Payment Ref</span><span>${esc(res.paymentRef)}</span></div>
              <div class="summary-row summary-total"><span>Paid</span><span>${sym}${Number(res.amountCharged).toFixed(2)}</span></div>
            </div>
          `, true);
          activeCheckout = null; render();
        } catch (err) {
          if (err.code === 'GATEWAY_NOT_CONNECTED') {
            openGatewayRequiredModal({
              title: activeCheckout.planName,
              quotedTotal: activeCheckout.total,
              currency: activeCheckout.currency,
              paymentRef: err.paymentRef,
              kind: 'plan',
            });
            pendingGatewayCheckout.paymentDetails = details;
            return;
          }
          throw err;
        }
      } else if (e.target.id === 'uploadForm') {
        const file = document.getElementById('studioFile').files[0] || recordedBlob || null;
        const r = await Store.uploadMedia({ title: fd.get('title'), description: fd.get('description'), type: fd.get('type'), categorySlug: fd.get('categorySlug'), isKidsSafe: fd.get('isKidsSafe') === 'on', nexguardDeclared: fd.get('nexguardDeclared') === 'on', file });
        recordedBlob = null; await refreshData(); toast(r.message); currentTab = r.item?.type === 'short' ? 'shorts' : 'home'; render();
      } else if (e.target.id === 'postForm') {
        if (!requireSignedIn('publish a social post')) return;
        await Store.addPost({ caption: document.getElementById('postCaption').value.trim(), file: document.getElementById('postFile').files[0] || null });
        await refreshData(); toast('Post published!'); render();
      } else if (e.target.id === 'storyForm') {
        await Store.addStory({ caption: fd.get('caption'), file: document.getElementById('storyFile').files[0] || null });
        await refreshData(); closeModal(); toast('24h Story added!'); render();
      } else if (e.target.id === 'createShowForm') {
        if (!requireSignedIn('organize a live show')) return;
        await Store.createShow({ title: fd.get('title'), category: fd.get('category'), venue: fd.get('venue'), priceInr: Number(fd.get('priceInr') || 0), description: fd.get('description') });
        await refreshData(); toast('Live Show published!'); render();
      } else if (e.target.id === 'monetizeApplyForm') {
        if (!requireSignedIn('apply for Creator Monetization')) return;
        const r = await Store.applyMonetization(Object.fromEntries(fd));
        toast(r.message); render();
      } else if (e.target.id === 'playlistForm') {
        Store.createPlaylist(fd.get('title')); toast('Playlist created!'); render();
      } else if (e.target.id === 'sportsChatForm') {
        const inp = document.getElementById('sportsChatInput');
        if (inp.value.trim()) { Store.getState().sportsChat.push({ author: Store.getState().user?.name || 'Fan', text: inp.value.trim() }); Store.persist(); inp.value = ''; render(); }
      } else if (e.target.id === 'dmForm') {
        if (!requireSignedIn('send direct messages')) return;
        Store.addDm(activeDmPeer, document.getElementById('dmInput').value.trim()); render();
      } else if (e.target.id === 'commentForm') {
        if (!requireSignedIn('post a comment')) return;
        Store.addComment(e.target.dataset.cid, document.getElementById('commentInput').value.trim()); openPlayer(e.target.dataset.cid);
      } else if (e.target.id === 'ticketForm') {
        await Store.submitTicket({ subject: fd.get('subject'), priority: fd.get('priority'), message: fd.get('message') }); e.target.reset(); toast('Support ticket submitted!');
      } else if (e.target.id === 'reportForm') {
        await Store.submitReport({ targetType: e.target.dataset.rtype, targetId: e.target.dataset.tid, reason: fd.get('reason'), details: fd.get('details') }); closeModal(); toast('Report logged with Trust & Safety.');
      }
    } catch (err) {
      if (err.message === 'AUTH_REQUIRED') { requireSignedIn('perform this action'); return; }
      if (err.payload?.otpRequired) {
        pendingOtpEmail = err.payload.email; pendingOtpHint = err.payload.otpHint || '';
        openAuthModal('otp'); showAuthAlert(err.message); return;
      }
      if (e.target.id === 'modalAuthForm' || e.target.id === 'otpForm') { showAuthAlert(err.message); return; }
      toast(err.message);
    }
  });

  document.getElementById('globalSearch').addEventListener('input', (e) => {
    if (e.isComposing) return;
    searchQuery = e.target.value.trim();
    if (currentTab !== 'home' && currentTab !== 'ott') currentTab = 'home';
    render();
  });

  document.getElementById('mobileSearchInput').addEventListener('input', (e) => {
    if (e.isComposing) return;
    searchQuery = e.target.value.trim();
    updateSearchSuggestions(searchQuery);
    if (currentTab !== 'home' && currentTab !== 'ott') currentTab = 'home';
    render();
  });

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstallPrompt = e; });

  setInterval(() => {
    if (currentTab === 'home' && !searchQuery) {
      heroIndex += 1;
      if (document.querySelectorAll('.hero-dot').length > 1) render();
    }
  }, 9000);

  (async function init() {
    if (window.location.hostname === '127.0.0.1') {
      const u = new URL(window.location.href);
      u.hostname = 'localhost';
      window.location.replace(u.toString());
      return;
    }
    const hash = window.location.hash.replace('#', '');
    if (['home', 'originals', 'creators', 'ott', 'sports', 'shorts', 'social', 'shows', 'studio', 'earn', 'profile'].includes(hash)) currentTab = hash;
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http') && !window.NexOraEnv?.isNative) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    await Store.detectBackend();
    if (window.NexOraCloud && typeof window.NexOraCloud.onAuthChange === 'function') {
      window.NexOraCloud.onAuthChange(async (fbUser) => {
        if (fbUser) {
          try {
            const hydrated = await window.NexOraCloud.ensureUserDocs(fbUser);
            if (hydrated) {
              const s = Store.getState();
              if (hydrated.privateData) {
                if (Array.isArray(hydrated.privateData.watchlist)) s.watchlist = hydrated.privateData.watchlist;
                if (Array.isArray(hydrated.privateData.history)) s.history = hydrated.privateData.history;
                if (Array.isArray(hydrated.privateData.likedContent)) s.likedContent = hydrated.privateData.likedContent;
                if (Array.isArray(hydrated.privateData.following)) s.following = hydrated.privateData.following;
                if (Array.isArray(hydrated.privateData.playlists)) s.playlists = hydrated.privateData.playlists;
              }
              s.user = {
                id: hydrated.uid, uid: hydrated.uid, name: hydrated.name, email: hydrated.email,
                handle: hydrated.handle, photoURL: hydrated.photoURL, isVerified: true, provider: 'google', role: 'creator',
              };
              s.token = `fb_${hydrated.uid}`;
              Store.persist();
              await refreshData();
              render();
            }
          } catch (e) { console.warn('Cloud session restore failed:', e.message); }
        }
      });
    }
    await refreshData();
    render();
    setTimeout(() => {
      document.getElementById('splash')?.classList.add('hide');
    }, 1750);
  })();
})();
