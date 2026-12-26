/* NexOra Global — Interactive Public PWA Controller */
(function () {
  const Store = window.NexOraStore;
  const Seed = window.NEXORA_SEED;

  const esc = (str) =>
    String(str ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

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
  let searchQuery = '';
  let heroIndex = 0;
  let activeCam = 'Main Broadcast';
  let activeDmPeer = 'usr_studio';
  let deferredInstallPrompt = null;
  let cachedContent = [];
  let cachedPosts = [];
  let cachedShows = [];
  let camStream = null;
  let mediaRecorder = null;
  let recordedBlob = null;

  const $app = document.getElementById('app');
  const $modalBackdrop = document.getElementById('modalBackdrop');
  const $modalCard = document.getElementById('modalCard');
  const $modalTitle = document.getElementById('modalTitle');
  const $modalBody = document.getElementById('modalBody');

  function toast(msg) {
    const box = document.getElementById('toastBox');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3400);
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

  function stopCamera() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try { mediaRecorder.stop(); } catch { /* ignore */ }
    }
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
  }

  async function refreshData() {
    [cachedContent, cachedPosts, cachedShows] = await Promise.all([
      Store.getAllContent(),
      Store.getPosts(),
      Store.getShows(),
    ]);
  }

  function getFiltered(list) {
    const s = Store.getState();
    return list.filter((item) => {
      if (s.kidsSafe && !item.isKidsSafe) return false;
      if (s.originalOnly && !item.isUserUpload && item.creatorId !== (s.user?.id || 'local_creator')) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const hit =
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.creatorName.toLowerCase().includes(q) ||
          (item.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }

  function setActiveNav(tab) {
    document.querySelectorAll('[data-tab]').forEach((el) => {
      if (el.classList.contains('nav-pill') || el.classList.contains('bnav-btn')) {
        el.classList.toggle('active', el.dataset.tab === tab);
      }
    });
  }

  function mediaCardHtml(item) {
    const saved = Store.getState().watchlist.includes(item.id);
    const offline = Store.getState().offlineIds.includes(item.id);
    return `
      <article class="media-card" data-play="${esc(item.id)}">
        <div class="thumb-wrap">
          <img src="${esc(item.thumbnailUrl)}" alt="${esc(item.title)}" loading="lazy" />
          <div class="thumb-top">
            ${item.isLive ? '<span class="badge badge-live">● LIVE</span>' : `<span class="badge badge-orig">${esc(item.qualityBadge)}</span>`}
            ${item.isKidsSafe ? '<span class="badge badge-safe">Kids Safe</span>' : ''}
          </div>
          <span class="thumb-dur">${esc(item.durationLabel)}</span>
          <div class="play-fab"><span>▶</span></div>
        </div>
        <div class="card-info">
          <div class="card-title">${esc(item.title)}</div>
          <div class="card-meta">
            <span>${esc(item.creatorName)}</span>
            <span>•</span>
            <span>${fmtNum(item.viewsCount)} views</span>
            <span>•</span>
            <span>★ ${Number(item.ratingAvg || 4.8).toFixed(1)}</span>
          </div>
          <div class="card-foot">
            <span class="badge" style="font-size:0.65rem">🛡️ NexGuard</span>
            <div style="display:flex;gap:5px">
              <button class="btn btn-ghost btn-sm" data-save="${esc(item.id)}" title="Watchlist">${saved ? '✓ Saved' : '+ List'}</button>
              <button class="btn btn-ghost btn-sm" data-offline="${esc(item.id)}" title="Save offline">${offline ? 'Offline ✓' : '⬇'}</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  // =========================================================================
  // TAB VIEWS
  // =========================================================================
  function renderHome() {
    const s = Store.getState();
    const list = getFiltered(cachedContent);
    const featured = list.filter((i) => i.isFeatured);
    const heroItems = featured.length ? featured : list.slice(0, 3);
    const hero = heroItems[heroIndex % heroItems.length] || cachedContent[0];
    const trending = list.filter((i) => i.isTrending);
    const shorts = list.filter((i) => i.type === 'short');
    const historyItems = s.history.map((id) => cachedContent.find((c) => c.id === id)).filter(Boolean);

    $app.innerHTML = `
      ${hero ? `
      <section class="hero">
        <img class="hero-bg" src="${esc(hero.thumbnailUrl)}" alt="${esc(hero.title)}" />
        <div class="hero-overlay"></div>
        <div class="hero-body">
          <div class="hero-badges">
            ${hero.isLive ? '<span class="badge badge-live">● LIVE NOW</span>' : '<span class="badge badge-orig">NexOra Original</span>'}
            <span class="badge">${esc(hero.qualityBadge)}</span>
            <span class="badge">${esc(hero.ageRating)}</span>
            ${hero.isKidsSafe ? '<span class="badge badge-safe">Family Safe</span>' : ''}
          </div>
          <h1>${esc(hero.title)}</h1>
          <p>${esc(hero.description)}</p>
          <div class="hero-meta">
            <span>By ${esc(hero.creatorName)}</span>
            <span>•</span><span>${esc(hero.language)}</span>
            <span>•</span><span>${fmtNum(hero.viewsCount)} views</span>
            <span>•</span><span>🛡️ ${esc(hero.nexguardLicense)}</span>
          </div>
          <div class="hero-cta">
            <button class="btn btn-primary" data-play="${esc(hero.id)}">▶ Watch Now</button>
            <button class="btn btn-ghost" data-save="${esc(hero.id)}">${s.watchlist.includes(hero.id) ? '✓ In Watchlist' : '+ Watchlist'}</button>
            <button class="btn btn-ghost" data-watchparty="${esc(hero.id)}">🎉 Watch Party</button>
          </div>
        </div>
        <div class="hero-dots">
          ${heroItems.map((_, idx) => `<button class="hero-dot ${idx === (heroIndex % heroItems.length) ? 'active' : ''}" data-hero="${idx}" aria-label="Slide ${idx + 1}"></button>`).join('')}
        </div>
      </section>` : ''}

      <section class="promo-strip">
        <div>
          <h3>Stream Anywhere — Zero Download or Native App</h3>
          <p>Enjoy NexOra right in your mobile or desktop browser, install it with 1 tap as an app, or grab the native Android APK release.</p>
        </div>
        <div class="promo-btns">
          <button class="btn btn-primary btn-sm" id="heroInstallBtn">📲 Install App (PWA)</button>
          <a class="btn btn-ghost btn-sm" href="${esc(Seed.apkUrl)}" target="_blank" rel="noopener">🤖 Android APK</a>
          <button class="btn btn-green btn-sm" id="origModeBtn">${s.originalOnly ? '✓ My Uploads Only' : '🛡️ Original Filter'}</button>
        </div>
      </section>

      <div class="chips">
        ${Seed.categories.map((c) => `<button class="chip ${currentCategory === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">${esc(c.name)}</button>`).join('')}
      </div>

      ${searchQuery ? `<p class="muted" style="margin-bottom:10px">Showing results for "<strong>${esc(searchQuery)}</strong>" (${list.length} found) <button class="btn btn-ghost btn-sm" id="clearSearchBtn">Clear</button></p>` : ''}

      <div class="section-head">
        <h2>🔥 Trending Originals</h2>
        <button class="btn btn-ghost btn-sm" data-tab="ott">Explore All →</button>
      </div>
      <div class="card-grid">
        ${(currentCategory === 'all' ? trending : list.filter((i) => i.categorySlug === currentCategory)).map(mediaCardHtml).join('') || '<div class="empty">No matching original titles yet — upload yours in NexStudio!</div>'}
      </div>

      ${historyItems.length ? `
      <div class="section-head"><h2>▶ Continue Watching</h2></div>
      <div class="card-grid">${historyItems.slice(0, 4).map(mediaCardHtml).join('')}</div>` : ''}

      <div class="section-head">
        <h2>⚡ Quick Vertical Shorts &amp; Reels</h2>
        <button class="btn btn-ghost btn-sm" data-tab="shorts">Open Full Feed →</button>
      </div>
      <div class="card-grid">${shorts.map(mediaCardHtml).join('')}</div>

      <div class="section-head">
        <h2>🎟️ Upcoming Live Shows &amp; Watch Parties</h2>
        <button class="btn btn-ghost btn-sm" data-tab="shows">View All Events →</button>
      </div>
      <div class="shows-grid">
        ${cachedShows.slice(0, 3).map((sh) => showCardHtml(sh)).join('')}
      </div>
    `;
  }

  function renderOtt() {
    const s = Store.getState();
    const list = getFiltered(cachedContent).filter((i) => currentCategory === 'all' || i.categorySlug === currentCategory);
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🎞️ OTT Cinema, Series, Cartoons &amp; Documentaries</h2>
          <div class="sub">100% original or properly licensed streaming catalog · Zero piracy</div>
        </div>
        <button class="btn ${s.kidsSafe ? 'btn-green' : 'btn-ghost'} btn-sm" id="ottKidsBtn">${s.kidsSafe ? '✓ Kids Safe Active' : '🧸 Enable Kids Safe'}</button>
      </div>
      <div class="chips">
        ${Seed.categories.map((c) => `<button class="chip ${currentCategory === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">${esc(c.name)}</button>`).join('')}
      </div>
      <div class="card-grid">
        ${list.map(mediaCardHtml).join('') || '<div class="empty">No items match this filter. Try switching category or Kids Safe Mode.</div>'}
      </div>
    `;
  }

  function renderSports() {
    const s = Store.getState();
    const sportsItem = cachedContent.find((i) => i.id === 'cnt_nova_league') || cachedContent[0];
    const cams = ['Main Broadcast', 'SpiderCam Aerial', 'Tactical HUD'];
    const camNote = {
      'Main Broadcast': 'Wide 1080p60 stadium feed with stereo crowd mix',
      'SpiderCam Aerial': 'Overhead wire-cam tracking live box-to-box runs',
      'Tactical HUD': 'Possession 58%–42% • Shots on Target 7–4 • xG 1.94–1.12',
    };
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🏆 Live Sports &amp; Multi-Camera Arena</h2>
          <div class="sub">Instant camera switching, tactical stats overlay, and real-time fan chat</div>
        </div>
        <span class="badge badge-live">● 18.4K Watching</span>
      </div>

      <section class="sports-stage">
        <div class="broadcast-box">
          <div class="broadcast-video">
            <video src="${esc(sportsItem.mediaUrl)}" poster="${esc(sportsItem.thumbnailUrl)}" controls autoplay muted loop playsinline></video>
            <div class="hud-overlay">
              <div class="scoreboard">
                <span>NOVA XI</span><b>2 - 1</b><span>SOLARIS FC</span>
                <span class="muted">78'</span>
              </div>
              <span class="badge badge-orig">${esc(activeCam)}</span>
            </div>
          </div>
          <div class="cam-bar">
            <strong style="font-size:0.8rem">Camera Angle:</strong>
            ${cams.map((c) => `<button class="chip ${activeCam === c ? 'active' : ''}" data-cam="${esc(c)}">${esc(c)}</button>`).join('')}
            <span class="muted" style="font-size:0.78rem;margin-left:auto">${esc(camNote[activeCam] || '')}</span>
          </div>
        </div>

        <div class="chat-panel">
          <div class="chat-head">
            <span>💬 Live Fan Chat</span>
            <button class="btn btn-ghost btn-sm" id="cheerBtn">🔥 Cheer</button>
          </div>
          <div id="sportsChatList" class="chat-list">
            ${s.sportsChat.map((m) => `<div class="chat-msg"><strong>${esc(m.author)}:</strong>${esc(m.text)}</div>`).join('')}
          </div>
          <form id="sportsChatForm" class="chat-form">
            <input id="sportsChatInput" type="text" placeholder="Drop your match reaction…" maxlength="200" />
            <button class="btn btn-primary btn-sm" type="submit">Send</button>
          </form>
        </div>
      </section>

      <div class="section-head"><h2>More Live &amp; Highlights</h2></div>
      <div class="card-grid">
        ${getFiltered(cachedContent).filter((i) => i.isLive || i.type === 'sports').map(mediaCardHtml).join('')}
      </div>
    `;
  }

  function renderShorts() {
    const s = Store.getState();
    const shorts = getFiltered(cachedContent).filter((i) => i.type === 'short');
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>⚡ NexOra Shorts &amp; Reels</h2>
          <div class="sub">Original vertical cinema — tap videos to pause/play or toggle sound</div>
        </div>
        <button class="btn btn-primary btn-sm" data-tab="studio">+ Upload Reel</button>
      </div>
      <div class="shorts-grid">
        ${shorts.map((item) => {
          const liked = s.likedContent.includes(item.id);
          const saved = s.watchlist.includes(item.id);
          return `
            <article class="short-card">
              <video src="${esc(item.mediaUrl)}" poster="${esc(item.thumbnailUrl)}" loop muted playsinline autoplay data-reel-toggle></video>
              <div class="short-shade"></div>
              <div class="short-info">
                <span class="badge badge-orig" style="margin-bottom:6px">🛡️ NexGuard Original</span>
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.description)}</p>
                <div style="margin-top:8px;font-size:0.78rem;display:flex;gap:8px;align-items:center">
                  <strong>@${esc(item.creatorName.replace(/\s+/g, '').toLowerCase())}</strong>
                  <button class="btn btn-ghost btn-sm" data-follow="${esc(item.creatorId)}">${s.following.includes(item.creatorId) ? 'Following' : 'Follow'}</button>
                </div>
              </div>
              <div class="short-actions">
                <button class="short-act" data-like="${esc(item.id)}"><span>${liked ? '❤️' : '🤍'}</span><small>${fmtNum(item.likesCount + (liked ? 1 : 0))}</small></button>
                <button class="short-act" data-play="${esc(item.id)}"><span>💬</span><small>Chat</small></button>
                <button class="short-act" data-save="${esc(item.id)}"><span>${saved ? '🔖' : '📑'}</span><small>Save</small></button>
                <button class="short-act" data-share="${esc(item.id)}"><span>↗️</span><small>Share</small></button>
                <button class="short-act" data-mute-reel><span>🔇</span><small>Audio</small></button>
              </div>
            </article>
          `;
        }).join('') || '<div class="empty">No Shorts yet — upload one inside NexStudio!</div>'}
      </div>
    `;
  }

  function renderSocial() {
    const s = Store.getState();
    const peers = Seed.creators;
    const msgs = s.dms[activeDmPeer] || [];
    const peerObj = peers.find((p) => p.id === activeDmPeer) || peers[0];

    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>💬 Social Community, 24h Stories &amp; Direct Messages</h2>
          <div class="sub">Interact directly with creators, share behind-the-scenes posts, and chat 1-on-1</div>
        </div>
      </div>

      <div class="stories-row">
        ${Seed.stories.map((st) => `
          <div class="story-ring" data-story="${esc(st.id)}">
            <div class="story-avatar"><img src="${esc(st.mediaUrl)}" alt="${esc(st.author)}" /></div>
            <span>${esc(st.author)}</span>
          </div>
        `).join('')}
      </div>

      <div class="social-layout">
        <div>
          <form id="postForm" class="panel">
            <h3>Share an Original Post</h3>
            <div class="field"><textarea id="postCaption" rows="2" placeholder="Share a shoot update, show teaser, or #NexOraOriginal note…" required></textarea></div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
              <input id="postFile" type="file" accept="image/*" style="font-size:0.8rem" />
              <button class="btn btn-primary btn-sm" type="submit" style="margin-left:auto">Publish Post</button>
            </div>
          </form>

          ${cachedPosts.map((p) => {
            const liked = s.likedPosts.includes(p.id);
            return `
              <article class="post-card">
                <div class="post-head">
                  <div class="post-author">
                    <div class="avatar-sm">${esc((p.author_name || 'N')[0])}</div>
                    <div>
                      <strong style="font-size:0.9rem">${esc(p.author_name)}</strong>
                      <div class="muted" style="font-size:0.75rem">@${esc(p.author_handle)} · 🛡️ NexGuard</div>
                    </div>
                  </div>
                  <button class="btn btn-ghost btn-sm" data-report="${esc(p.id)}" data-rtype="post">Report</button>
                </div>
                ${p.media_url ? `<img class="post-img" src="${esc(p.media_url)}" alt="${esc(p.author_name)} post" loading="lazy" />` : ''}
                <div class="post-body">
                  <p>${esc(p.caption)}</p>
                  <div class="tags">${(p.hashtags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>
                </div>
                <div class="post-actions">
                  <button class="btn btn-ghost btn-sm" data-like-post="${esc(p.id)}">${liked ? '❤️' : '🤍'} ${fmtNum((p.likes_count || 0) + (liked ? 1 : 0))}</button>
                  <button class="btn btn-ghost btn-sm" data-share-text="${esc(p.caption)}">↗️ Share</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>

        <aside>
          <div class="panel">
            <h3>Direct Messages (DMs)</h3>
            <div class="chips">
              ${peers.map((c) => `<button class="chip ${activeDmPeer === c.id ? 'active' : ''}" data-peer="${esc(c.id)}">${esc(c.name.split(' ')[0])}</button>`).join('')}
            </div>
            <div class="chat-panel" style="max-height:360px">
              <div class="chat-head"><span>${esc(peerObj.name)} ${peerObj.verified ? '✓' : ''}</span><small class="muted">Online</small></div>
              <div class="chat-list">
                ${msgs.map((m) => `<div class="chat-msg"><strong>${esc(m.author)}:</strong>${esc(m.text)}</div>`).join('') || '<div class="muted" style="font-size:0.82rem;text-align:center;padding:24px">Say hello to start chatting!</div>'}
              </div>
              <form id="dmForm" class="chat-form">
                <input id="dmInput" type="text" placeholder="Message ${esc(peerObj.name)}…" required />
                <button class="btn btn-primary btn-sm" type="submit">Send</button>
              </form>
            </div>
          </div>

          <div class="panel">
            <h3>Featured Creators</h3>
            ${Seed.creators.map((c) => `
              <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border)">
                <div class="avatar-sm"><img src="${esc(c.avatar)}" alt="${esc(c.name)}" /></div>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:700;font-size:0.86rem">${esc(c.name)} ${c.verified ? '✓' : ''}</div>
                  <div class="muted" style="font-size:0.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.bio)}</div>
                </div>
                <button class="btn btn-ghost btn-sm" data-follow="${esc(c.id)}">${s.following.includes(c.id) ? 'Following' : 'Follow'}</button>
              </div>
            `).join('')}
          </div>
        </aside>
      </div>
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
            <span class="badge badge-orig">${esc(sh.category)}</span>
            <span class="price-tag">${fmtMoney(sh.price_inr, sh.price_usd, s.currency)}</span>
          </div>
          <h3>${esc(sh.title)}</h3>
          <p class="muted" style="font-size:0.82rem">${esc(sh.description)}</p>
          <div class="muted" style="font-size:0.78rem">📅 ${esc(dt)} · 📍 ${esc(sh.venue)}</div>
          <div style="margin-top:auto;padding-top:10px;display:flex;justify-content:space-between;align-items:center">
            <small class="muted">${Number(sh.sold_count || 0)}/${Number(sh.capacity || 500)} booked</small>
            <button class="btn btn-primary btn-sm" data-book="${esc(sh.id)}">🎟️ Book Pass</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderShows() {
    const s = Store.getState();
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🎟️ Live Shows, Concerts &amp; Event Organizer</h2>
          <div class="sub">Book instant QR event passes or host your own global concert, comedy night, or watch party</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="currencyToggleBtn">Currency: ${esc(s.currency)}</button>
      </div>

      <div class="shows-grid">${cachedShows.map(showCardHtml).join('')}</div>

      ${s.tickets.length ? `
      <div class="section-head"><h2>🎫 My Booked QR Passes (${s.tickets.length})</h2></div>
      <div class="shows-grid">
        ${s.tickets.map((t) => `
          <div class="panel" style="text-align:center">
            <span class="badge badge-safe">Confirmed Pass</span>
            <h3 style="margin-top:8px">${esc(t.showTitle)}</h3>
            <div class="qr-wrap">${t.qrSvg}</div>
            <div style="font-weight:800;letter-spacing:0.06em">${esc(t.passCode)}</div>
            <div class="muted" style="font-size:0.8rem">×${t.quantity} · ${esc(t.venue)}</div>
          </div>
        `).join('')}
      </div>` : ''}

      <form id="createShowForm" class="panel" style="margin-top:24px">
        <h3>🎤 Organize a New Live Show or Watch Party</h3>
        <div class="form-grid">
          <div class="field"><label>Event Title</label><input name="title" placeholder="e.g. Friday Indie Acoustic Night" required /></div>
          <div class="field"><label>Category</label><select name="category"><option>Concert</option><option>Comedy</option><option>Watch Party</option><option>Sports</option><option>Workshop</option></select></div>
          <div class="field"><label>Venue / Stream Room</label><input name="venue" placeholder="Global Virtual Arena" required /></div>
          <div class="field"><label>Ticket Price (INR, 0 for Free)</label><input name="priceInr" type="number" min="0" value="0" /></div>
          <div class="field"><label>Capacity</label><input name="capacity" type="number" min="10" value="300" /></div>
        </div>
        <div class="field"><label>Description</label><textarea name="description" rows="2" placeholder="Tell fans what makes this live show unforgettable…"></textarea></div>
        <button class="btn btn-primary" type="submit">Publish Live Show</button>
      </form>
    `;
  }

  function renderStudio() {
    $app.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🎬 NexStudio — Real Creator Upload &amp; Live Camera</h2>
          <div class="sub">Upload real MP4/WebM videos, Shorts, or photos — or record straight from your camera with NexGuard™ Originality protection</div>
        </div>
      </div>

      <div class="social-layout">
        <form id="uploadForm" class="panel">
          <h3>Upload Original Media</h3>
          <div class="field"><label>Title</label><input name="title" placeholder="e.g. Sunset Drone Tour over Jaipur" required /></div>
          <div class="form-grid">
            <div class="field"><label>Format</label>
              <select name="type">
                <option value="video">Creator Long-Form Video</option>
                <option value="short">Vertical Short / Reel (9:16)</option>
                <option value="movie">OTT Short Film / Movie</option>
                <option value="cartoon">Kids Animation / Cartoon</option>
              </select>
            </div>
            <div class="field"><label>Category</label>
              <select name="categorySlug">
                <option value="creators">Creator Videos</option>
                <option value="shorts">Shorts &amp; Reels</option>
                <option value="movies">Movies</option>
                <option value="kids">Cartoons &amp; Kids</option>
                <option value="documentaries">Documentaries</option>
              </select>
            </div>
          </div>
          <div class="field"><label>Description &amp; Hashtags</label><textarea name="description" rows="3" placeholder="Describe your original work…"></textarea></div>
          <div class="field"><label>Select Video or Image File (MP4, WebM, MOV, JPG, PNG)</label><input id="studioFile" type="file" accept="video/*,image/*" /></div>
          <div class="check-row">
            <input id="kidsCheck" name="isKidsSafe" type="checkbox" />
            <label for="kidsCheck"><strong>Mark as Family / Kids Safe (U-rated)</strong></label>
          </div>
          <div class="check-row">
            <input id="nexguardCheck" name="nexguardDeclared" type="checkbox" required />
            <label for="nexguardCheck"><strong>NexGuard™ Originality Declaration:</strong> I certify this media is 100% original or properly licensed by me. Zero pirated or copyrighted re-uploads.</label>
          </div>
          <button class="btn btn-primary" type="submit">🚀 Publish to NexOra</button>
        </form>

        <div class="panel">
          <h3>📷 Live Camera Preview &amp; Recorder</h3>
          <div class="camera-box">
            <video id="camPreview" autoplay muted playsinline></video>
            <span id="recBadge" class="rec-dot hidden">● REC</span>
            <div id="camPlaceholder" class="muted" style="position:absolute;text-align:center;padding:16px">Tap <strong>Start Camera</strong> to preview a real broadcast or record a 5-second clip for upload.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" id="startCamBtn">📷 Start Camera</button>
            <button class="btn btn-ghost btn-sm" id="recClipBtn" disabled>⏺ Record 5s Clip</button>
            <button class="btn btn-ghost btn-sm" id="stopCamBtn" disabled>⏹ Stop</button>
          </div>
          <div id="recStatus" class="muted" style="font-size:0.8rem;margin-top:10px"></div>
        </div>
      </div>
    `;
  }

  function renderProfile() {
    const s = Store.getState();
    const wl = s.watchlist.map((id) => cachedContent.find((c) => c.id === id)).filter(Boolean);
    $app.innerHTML = `
      <div class="kpi-row">
        <div class="kpi"><b>${wl.length}</b><span>Saved Watchlist</span></div>
        <div class="kpi"><b>${s.tickets.length}</b><span>Event QR Passes</span></div>
        <div class="kpi"><b>${s.following.length}</b><span>Following Creators</span></div>
        <div class="kpi"><b>${s.subscription ? esc(s.subscription.planName) : 'Free Tier'}</b><span>Membership Plan</span></div>
      </div>

      <div class="social-layout">
        <div>
          <div class="panel">
            <h3>${s.user ? `Welcome, ${esc(s.user.name)}` : 'Sign In or Create Your NexOra Account'}</h3>
            ${s.user ? `
              <p class="muted" style="font-size:0.86rem;margin-bottom:12px">${esc(s.user.email)} · @${esc(s.user.handle)} · ${s.user.isVerified ? '✅ Verified' : '⏳ Pending OTP'}</p>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" id="logoutBtn">Sign Out</button>
                <button class="btn btn-ghost btn-sm" id="exportDataBtn">Export My Data</button>
                <button class="btn btn-ghost btn-sm" id="clearLocalBtn">Reset Local Demo</button>
              </div>
            ` : `
              <form id="authForm">
                <div class="form-grid">
                  <div class="field"><label>Full Name (for sign-up)</label><input name="name" placeholder="Your name" /></div>
                  <div class="field"><label>Email Address</label><input name="email" type="email" placeholder="you@example.com" required /></div>
                  <div class="field"><label>Password (min 8 chars)</label><input name="password" type="password" minlength="8" placeholder="••••••••" required /></div>
                  <div class="field"><label>Phone (optional for OTP)</label><input name="phone" placeholder="+91…" /></div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
                  <button class="btn btn-primary btn-sm" type="submit" data-authmode="register">Create Account + OTP</button>
                  <button class="btn btn-ghost btn-sm" type="submit" data-authmode="login">Sign In</button>
                </div>
              </form>
            `}
          </div>

          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
              <h3>💎 Membership Plans</h3>
              <div style="display:flex;gap:8px;align-items:center">
                <input id="couponInput" placeholder="Coupon (NEXORA50)" style="padding:6px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.8rem;width:150px" />
                <button class="btn btn-ghost btn-sm" id="currencyToggleBtn">${esc(s.currency)}</button>
              </div>
            </div>
            <div class="plans-grid">
              ${Seed.plans.map((p, idx) => `
                <div class="plan-card ${idx === 2 ? 'popular' : ''}">
                  ${idx === 2 ? '<span class="badge badge-orig" style="align-self:flex-start">Most Popular</span>' : ''}
                  <h4>${esc(p.name)}</h4>
                  <div class="plan-price">${fmtMoney(p.price_inr, p.price_usd, s.currency)} <small>/ mo</small></div>
                  <div class="muted" style="font-size:0.78rem">${esc(p.quality)} · ${p.screens} screen${p.screens > 1 ? 's' : ''}</div>
                  <ul class="plan-perks">${p.perks.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
                  <button class="btn ${idx === 2 ? 'btn-primary' : 'btn-ghost'} btn-sm" data-subscribe="${esc(p.id)}">Choose ${esc(p.name)}</button>
                </div>
              `).join('')}
            </div>
          </div>

          ${s.transactions.length ? `
          <div class="panel">
            <h3>🧾 Transaction History &amp; Invoices</h3>
            ${s.transactions.map((tx) => `
              <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.84rem">
                <div><strong>${esc(tx.label)}</strong><div class="muted" style="font-size:0.74rem">${esc(tx.invoice)} · ${esc(tx.kind)} · ${esc(tx.date)}</div></div>
                <strong>${tx.currency === 'USD' ? '$' : '₹'}${Number(tx.amount).toFixed(2)}</strong>
              </div>
            `).join('')}
          </div>` : ''}
        </div>

        <aside>
          <div class="panel">
            <h3>📲 Apps &amp; Offline Access</h3>
            <p class="muted" style="font-size:0.82rem;margin-bottom:12px">Use NexOra directly in browser, install as a home-screen app, or download the native Android APK.</p>
            <div style="display:flex;flex-direction:column;gap:8px">
              <button class="btn btn-primary btn-sm" id="profileInstallBtn">📲 Install Web App (PWA)</button>
              <a class="btn btn-ghost btn-sm" href="${esc(Seed.apkUrl)}" target="_blank" rel="noopener">🤖 Download Android APK (.apk)</a>
            </div>
          </div>

          <form id="ticketForm" class="panel">
            <h3>🎧 Help &amp; Support Ticket</h3>
            <div class="field"><label>Subject</label><input name="subject" placeholder="Playback, billing, or creator help" required /></div>
            <div class="field"><label>Priority</label><select name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
            <div class="field"><label>Details</label><textarea name="message" rows="2" required></textarea></div>
            <button class="btn btn-primary btn-sm" type="submit">Submit Ticket</button>
          </form>

          <div class="panel">
            <h3>❓ FAQs</h3>
            ${Seed.faqs.map((f) => `<details style="padding:7px 0;border-bottom:1px solid var(--border);font-size:0.83rem"><summary style="cursor:pointer;font-weight:600">${esc(f.q)}</summary><p class="muted" style="margin-top:6px">${esc(f.a)}</p></details>`).join('')}
          </div>

          <div class="panel">
            <h3>🔌 Cloud Server Connection</h3>
            <p class="muted" style="font-size:0.78rem;margin-bottom:8px">Status: <strong>${Store.getMode() === 'api' ? 'Live Cloud API Connected' : 'Standalone Instant Mode'}</strong></p>
            <div style="display:flex;gap:6px">
              <input id="apiBaseInput" value="${esc(s.apiBase || '')}" placeholder="https://api.yourdomain.com" style="flex:1;padding:7px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.78rem" />
              <button class="btn btn-ghost btn-sm" id="saveApiBtn">Link</button>
            </div>
          </div>
        </aside>
      </div>
    `;
  }

  function render() {
    setActiveNav(currentTab);
    if (currentTab !== 'studio') stopCamera();
    const s = Store.getState();
    document.getElementById('kidsToggle').classList.toggle('kids-on', s.kidsSafe);
    document.getElementById('profileBtn').textContent = s.user ? s.user.name.split(' ')[0] : 'Account';
    document.getElementById('modeIndicator').textContent =
      Store.getMode() === 'api'
        ? 'Connected to NexOra Cloud API · NexGuard™ Originality Protected'
        : 'Zero-download browser streaming · Offline-ready PWA · NexGuard™ Protected';

    switch (currentTab) {
      case 'ott': return renderOtt();
      case 'sports': return renderSports();
      case 'shorts': return renderShorts();
      case 'social': return renderSocial();
      case 'shows': return renderShows();
      case 'studio': return renderStudio();
      case 'profile': return renderProfile();
      default: return renderHome();
    }
  }

  // =========================================================================
  // MODALS: Player, Story, Watch Party, Report, Install Help, Onboarding
  // =========================================================================
  function openPlayer(id) {
    const item = cachedContent.find((c) => c.id === id);
    if (!item) return;
    Store.addHistory(item.id);
    const s = Store.getState();
    const liked = s.likedContent.includes(item.id);
    const saved = s.watchlist.includes(item.id);
    const cmts = s.comments[item.id] || [];
    openModal(item.title, `
      <div class="player-frame">
        ${item.isImage
          ? `<img src="${esc(item.mediaUrl)}" alt="${esc(item.title)}" style="width:100%;height:100%;object-fit:contain" />`
          : `<video src="${esc(item.mediaUrl)}" poster="${esc(item.thumbnailUrl)}" controls autoplay playsinline></video>`
        }
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <span class="badge badge-orig">${esc(item.qualityBadge)}</span>
        <span class="badge">${esc(item.ageRating)}</span>
        <span class="badge badge-safe">🛡️ ${esc(item.nexguardLicense)}</span>
        <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" data-like="${esc(item.id)}">${liked ? '❤️ Liked' : '🤍 Like'} (${fmtNum(item.likesCount + (liked ? 1 : 0))})</button>
          <button class="btn btn-ghost btn-sm" data-save="${esc(item.id)}">${saved ? '✓ Saved' : '+ Watchlist'}</button>
          <button class="btn btn-ghost btn-sm" data-share="${esc(item.id)}">↗ Share</button>
          <button class="btn btn-ghost btn-sm" data-report="${esc(item.id)}" data-rtype="content">🚩 Report</button>
        </div>
      </div>
      <p style="font-size:0.9rem;color:#d6d3e3;margin-bottom:14px">${esc(item.description)}</p>
      <div class="panel" style="padding:14px">
        <h3 style="font-size:0.95rem">Comments (${cmts.length})</h3>
        <form id="commentForm" data-cid="${esc(item.id)}" style="display:flex;gap:8px;margin-bottom:10px">
          <input id="commentInput" placeholder="Write a comment…" required style="flex:1;padding:8px 12px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid var(--border);font-size:0.84rem" />
          <button class="btn btn-primary btn-sm" type="submit">Post</button>
        </form>
        <div id="modalComments" style="display:flex;flex-direction:column;gap:8px">
          ${cmts.map((c) => `<div class="chat-msg"><strong>${esc(c.author_name)}:</strong>${esc(c.body)} <span class="muted" style="font-size:0.72rem;float:right">${esc(c.created_at || '')}</span></div>`).join('') || '<div class="muted" style="font-size:0.82rem">Be the first to comment!</div>'}
        </div>
      </div>
    `);
  }

  function triggerInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(() => { deferredInstallPrompt = null; });
      return;
    }
    openModal('Install NexOra App', `
      <p style="font-size:0.9rem;margin-bottom:12px">Add NexOra to your home screen for 1-tap full-screen access — no app store required:</p>
      <ul style="margin-left:18px;font-size:0.86rem;color:#d6d3e3;display:flex;flex-direction:column;gap:6px;margin-bottom:16px">
        <li><strong>Android Chrome:</strong> Tap the <strong>⋮ Menu → Add to Home screen / Install app</strong>.</li>
        <li><strong>iPhone Safari:</strong> Tap <strong>Share → Add to Home Screen</strong>.</li>
        <li><strong>Desktop Chrome/Edge:</strong> Click the install icon in the address bar.</li>
      </ul>
      <a class="btn btn-primary" href="${esc(Seed.apkUrl)}" target="_blank" rel="noopener">🤖 Or Download Android APK (.apk)</a>
    `, true);
  }

  function showOnboardingIfNeeded() {
    const s = Store.getState();
    if (s.onboarded) return;
    const topics = ['Movies', 'Web Series', 'Live Sports', 'Cartoons & Kids', 'Shorts & Reels', 'Live Shows', 'Documentaries'];
    openModal('Welcome to NexOra Global ✨', `
      <p class="muted" style="font-size:0.88rem;margin-bottom:12px">Choose what you love to personalize your original entertainment hub. Zero piracy. Zero clutter.</p>
      <div class="chips" style="flex-wrap:wrap;margin-bottom:16px" id="onboardChips">
        ${topics.map((t) => `<button type="button" class="chip" data-topic="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" id="skipOnboardBtn">Explore Now</button>
        <button class="btn btn-primary btn-sm" id="saveOnboardBtn">Start Watching →</button>
      </div>
    `, true);
  }

  // =========================================================================
  // GLOBAL EVENT DELEGATION
  // =========================================================================
  document.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      currentTab = tabBtn.dataset.tab;
      window.location.hash = currentTab;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const catBtn = e.target.closest('[data-cat]');
    if (catBtn) { currentCategory = catBtn.dataset.cat; render(); return; }

    const heroDot = e.target.closest('[data-hero]');
    if (heroDot) { heroIndex = Number(heroDot.dataset.hero); render(); return; }

    const camBtn = e.target.closest('[data-cam]');
    if (camBtn) { activeCam = camBtn.dataset.cam; toast(`Switched camera to ${activeCam}`); render(); return; }

    const peerBtn = e.target.closest('[data-peer]');
    if (peerBtn) { activeDmPeer = peerBtn.dataset.peer; render(); return; }

    const saveBtn = e.target.closest('[data-save]');
    if (saveBtn) {
      e.stopPropagation();
      const added = Store.toggleWatchlist(saveBtn.dataset.save);
      toast(added ? 'Added to Watchlist' : 'Removed from Watchlist');
      render();
      return;
    }

    const offlineBtn = e.target.closest('[data-offline]');
    if (offlineBtn) {
      e.stopPropagation();
      const id = offlineBtn.dataset.offline;
      const s = Store.getState();
      if (!s.offlineIds.includes(id)) {
        s.offlineIds.push(id);
        Store.persist();
        const item = cachedContent.find((c) => c.id === id);
        if ('caches' in window && item?.mediaUrl && !item.mediaUrl.startsWith('blob:')) {
          caches.open('nexora-offline-v1').then((c) => c.add(item.mediaUrl)).catch(() => {});
        }
        toast('Saved for offline playback!');
      } else {
        s.offlineIds = s.offlineIds.filter((x) => x !== id);
        Store.persist();
        toast('Removed from offline storage.');
      }
      render();
      return;
    }

    const likeBtn = e.target.closest('[data-like]');
    if (likeBtn) {
      e.stopPropagation();
      const liked = Store.toggleLikeContent(likeBtn.dataset.like);
      toast(liked ? 'Liked!' : 'Like removed');
      render();
      return;
    }

    const likePostBtn = e.target.closest('[data-like-post]');
    if (likePostBtn) {
      const s = Store.getState();
      const id = likePostBtn.dataset.likePost;
      if (s.likedPosts.includes(id)) s.likedPosts = s.likedPosts.filter((x) => x !== id);
      else s.likedPosts.push(id);
      Store.persist();
      render();
      return;
    }

    const followBtn = e.target.closest('[data-follow]');
    if (followBtn) {
      e.stopPropagation();
      const f = Store.toggleFollow(followBtn.dataset.follow);
      toast(f ? 'Following creator!' : 'Unfollowed');
      render();
      return;
    }

    const playEl = e.target.closest('[data-play]');
    if (playEl) { openPlayer(playEl.dataset.play); return; }

    const shareBtn = e.target.closest('[data-share]');
    if (shareBtn) {
      e.stopPropagation();
      const url = `${window.location.origin}${window.location.pathname}#${currentTab}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      toast('Share link copied to clipboard!');
      return;
    }

    const shareText = e.target.closest('[data-share-text]');
    if (shareText) {
      navigator.clipboard?.writeText(shareText.dataset.shareText).catch(() => {});
      toast('Post text copied!');
      return;
    }

    const storyBtn = e.target.closest('[data-story]');
    if (storyBtn) {
      const st = Seed.stories.find((x) => x.id === storyBtn.dataset.story);
      if (st) openModal(`${st.author} — 24h Story`, `<img src="${esc(st.mediaUrl)}" style="width:100%;max-height:66vh;object-fit:cover;border-radius:14px;margin-bottom:10px" /><p>${esc(st.caption)}</p>`, true);
      return;
    }

    const wpBtn = e.target.closest('[data-watchparty]');
    if (wpBtn) {
      const code = `WP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      openModal('Watch Party Room Created 🎉', `<p style="margin-bottom:10px">Invite friends to watch together in sync with live reactions!</p><div class="panel" style="text-align:center"><strong style="font-size:1.3rem;letter-spacing:0.1em;color:#ff8fb9">${code}</strong></div><button class="btn btn-primary btn-sm" onclick="navigator.clipboard?.writeText('${code}')">Copy Room Code</button>`, true);
      return;
    }

    const bookBtn = e.target.closest('[data-book]');
    if (bookBtn) {
      const show = cachedShows.find((x) => x.id === bookBtn.dataset.book);
      if (!show) return;
      const res = await Store.bookShow(show, 1);
      openModal('Event Pass Confirmed! 🎟️', `
        <div style="text-align:center">
          <div class="qr-wrap">${res.ticket.qrSvg}</div>
          <h3>${esc(res.ticket.showTitle)}</h3>
          <p style="font-weight:800;letter-spacing:0.08em;color:#ff9bc5;margin:6px 0">${esc(res.ticket.passCode)}</p>
          <p class="muted" style="font-size:0.82rem">${esc(res.ticket.venue)} · Invoice ${esc(res.invoiceNumber)}</p>
        </div>
      `, true);
      toast('QR Event Pass saved under Live Shows!');
      render();
      return;
    }

    const subBtn = e.target.closest('[data-subscribe]');
    if (subBtn) {
      const plan = Seed.plans.find((p) => p.id === subBtn.dataset.subscribe);
      const coupon = document.getElementById('couponInput')?.value || '';
      const res = await Store.subscribe(plan, coupon);
      toast(`Subscribed to ${plan.name}! Invoice: ${res.invoiceNumber}${res.couponApplied ? ` (${res.couponApplied} applied)` : ''}`);
      render();
      return;
    }

    const legalBtn = e.target.closest('[data-legal]');
    if (legalBtn) {
      const k = legalBtn.dataset.legal;
      openModal(k.toUpperCase(), `<p style="font-size:0.9rem;line-height:1.65">${esc(Seed.legal[k] || '')}</p>`, true);
      return;
    }

    const reportBtn = e.target.closest('[data-report]');
    if (reportBtn) {
      e.stopPropagation();
      const tid = reportBtn.dataset.report;
      const rtype = reportBtn.dataset.rtype || 'content';
      openModal('Report Copyright / Abuse (NexGuard™)', `
        <form id="reportForm" data-tid="${esc(tid)}" data-rtype="${esc(rtype)}">
          <div class="field"><label>Reason</label><select name="reason"><option value="copyright">Copyright / Piracy Violation</option><option value="abuse">Harassment / Abuse</option><option value="spam">Spam / Scam</option><option value="safety">Safety Concern</option></select></div>
          <div class="field"><label>Details</label><textarea name="details" rows="3" required placeholder="Explain the issue clearly…"></textarea></div>
          <button class="btn btn-primary btn-sm" type="submit">Submit Takedown Report</button>
        </form>
      `, true);
      return;
    }

    const reelToggle = e.target.closest('[data-reel-toggle]');
    if (reelToggle) {
      if (reelToggle.paused) reelToggle.play().catch(() => {}); else reelToggle.pause();
      return;
    }

    const muteBtn = e.target.closest('[data-mute-reel]');
    if (muteBtn) {
      const vid = muteBtn.closest('.short-card')?.querySelector('video');
      if (vid) {
        vid.muted = !vid.muted;
        muteBtn.querySelector('span').textContent = vid.muted ? '🔇' : '🔊';
      }
      return;
    }

    const topicBtn = e.target.closest('[data-topic]');
    if (topicBtn) { topicBtn.classList.toggle('active'); return; }

    // Direct IDs
    if (e.target.id === 'kidsToggle' || e.target.id === 'ottKidsBtn') {
      const s = Store.getState(); s.kidsSafe = !s.kidsSafe; Store.persist();
      toast(s.kidsSafe ? 'Kids Safe Mode ON — family-friendly only' : 'Kids Safe Mode OFF');
      render();
    } else if (e.target.id === 'origModeBtn') {
      const s = Store.getState(); s.originalOnly = !s.originalOnly; Store.persist();
      toast(s.originalOnly ? 'Showing only your uploads' : 'Showing full NexOra Originals');
      render();
    } else if (e.target.id === 'installBtn' || e.target.id === 'heroInstallBtn' || e.target.id === 'profileInstallBtn') {
      triggerInstall();
    } else if (e.target.id === 'notifBtn') {
      const notifs = Store.getState().notifications;
      openModal('Notifications', notifs.map((n) => `<div class="panel" style="padding:12px;margin-bottom:8px"><strong style="font-size:0.9rem">${esc(n.title)}</strong><p class="muted" style="font-size:0.82rem;margin-top:3px">${esc(n.message)}</p></div>`).join(''), true);
    } else if (e.target.id === 'currencyToggleBtn') {
      const s = Store.getState(); s.currency = s.currency === 'INR' ? 'USD' : 'INR'; Store.persist(); render();
    } else if (e.target.id === 'clearSearchBtn') {
      searchQuery = ''; document.getElementById('globalSearch').value = ''; render();
    } else if (e.target.id === 'cheerBtn') {
      const s = Store.getState(); s.sportsChat.push({ author: s.user?.name || 'You', text: '🔥 WHAT A PLAY! GO TEAM!' }); Store.persist(); render();
    } else if (e.target.id === 'skipOnboardBtn' || e.target.id === 'saveOnboardBtn') {
      const s = Store.getState();
      s.onboarded = true;
      s.interests = [...document.querySelectorAll('#onboardChips .chip.active')].map((b) => b.dataset.topic);
      Store.persist();
      closeModal();
      if (e.target.id === 'saveOnboardBtn') toast('Feed personalized for you!');
    } else if (e.target.id === 'logoutBtn') {
      await Store.logout(); toast('Signed out.'); render();
    } else if (e.target.id === 'exportDataBtn') {
      const blob = new Blob([JSON.stringify(Store.getState(), null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'nexora-my-data.json'; a.click();
    } else if (e.target.id === 'clearLocalBtn') {
      localStorage.removeItem('nexora_state_v1'); window.location.reload();
    } else if (e.target.id === 'saveApiBtn') {
      const val = document.getElementById('apiBaseInput').value.trim();
      Store.getState().apiBase = val; Store.persist();
      const res = await Store.detectBackend();
      toast(res.mode === 'api' ? 'Connected to NexOra Cloud API!' : 'Server unreachable — staying in standalone mode.');
      await refreshData(); render();
    } else if (e.target.id === 'startCamBtn') {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        document.getElementById('camPreview').srcObject = camStream;
        document.getElementById('camPlaceholder').classList.add('hidden');
        document.getElementById('recClipBtn').disabled = false;
        document.getElementById('stopCamBtn').disabled = false;
        toast('Camera live preview active!');
      } catch {
        toast('Camera permission denied or unavailable on this device.');
      }
    } else if (e.target.id === 'recClipBtn' && camStream) {
      const chunks = [];
      mediaRecorder = new MediaRecorder(camStream);
      mediaRecorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      mediaRecorder.onstop = () => {
        recordedBlob = new File(chunks, `nexora-live-${Date.now()}.webm`, { type: 'video/webm' });
        document.getElementById('recBadge')?.classList.add('hidden');
        const st = document.getElementById('recStatus');
        if (st) st.textContent = `Recorded clip ready (${Math.round(recordedBlob.size / 1024)} KB) — click Publish to NexOra!`;
        toast('5s clip recorded & attached!');
      };
      mediaRecorder.start();
      document.getElementById('recBadge').classList.remove('hidden');
      setTimeout(() => { if (mediaRecorder?.state === 'recording') mediaRecorder.stop(); }, 5000);
    } else if (e.target.id === 'stopCamBtn') {
      stopCamera();
      document.getElementById('camPlaceholder')?.classList.remove('hidden');
      document.getElementById('recClipBtn').disabled = true;
      document.getElementById('stopCamBtn').disabled = true;
    } else if (e.target.id === 'modalClose' || e.target === $modalBackdrop) {
      closeModal();
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'sportsChatForm') {
      e.preventDefault();
      const input = document.getElementById('sportsChatInput');
      const val = input.value.trim();
      if (!val) return;
      Store.getState().sportsChat.push({ author: Store.getState().user?.name || 'You', text: val });
      Store.persist();
      input.value = '';
      render();
    } else if (e.target.id === 'dmForm') {
      e.preventDefault();
      const input = document.getElementById('dmInput');
      if (!input.value.trim()) return;
      Store.addDm(activeDmPeer, input.value.trim());
      input.value = '';
      render();
    } else if (e.target.id === 'commentForm') {
      e.preventDefault();
      const cid = e.target.dataset.cid;
      const body = document.getElementById('commentInput').value.trim();
      if (!body) return;
      Store.addComment(cid, body);
      openPlayer(cid);
    } else if (e.target.id === 'postForm') {
      e.preventDefault();
      const caption = document.getElementById('postCaption').value.trim();
      const file = document.getElementById('postFile').files[0] || null;
      await Store.addPost({ caption, file });
      await refreshData();
      toast('Post shared with NexGuard™ badge!');
      render();
    } else if (e.target.id === 'uploadForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fileInput = document.getElementById('studioFile');
      const file = fileInput.files[0] || recordedBlob || null;
      try {
        const res = await Store.uploadMedia({
          title: fd.get('title'),
          description: fd.get('description'),
          type: fd.get('type'),
          categorySlug: fd.get('categorySlug'),
          isKidsSafe: fd.get('isKidsSafe') === 'on',
          nexguardDeclared: fd.get('nexguardDeclared') === 'on',
          file,
        });
        recordedBlob = null;
        await refreshData();
        toast(res.message || 'Published!');
        currentTab = res.item?.type === 'short' ? 'shorts' : 'home';
        render();
      } catch (err) {
        toast(err.message);
      }
    } else if (e.target.id === 'createShowForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      await Store.createShow({
        title: fd.get('title'), category: fd.get('category'),
        venue: fd.get('venue'), priceInr: Number(fd.get('priceInr') || 0),
        capacity: Number(fd.get('capacity') || 300), description: fd.get('description'),
      });
      await refreshData();
      toast('Live Show published!');
      render();
    } else if (e.target.id === 'authForm') {
      e.preventDefault();
      const mode = e.submitter?.dataset.authmode || 'register';
      const fd = new FormData(e.target);
      try {
        if (mode === 'register') {
          const name = String(fd.get('name') || '').trim() || 'NexOra Creator';
          const res = await Store.register({ name, email: fd.get('email'), phone: fd.get('phone'), password: fd.get('password') });
          toast(res.otpHint ? `OTP sent! Verification code: ${res.otpHint}` : 'Account created!');
        } else {
          await Store.login({ email: fd.get('email'), password: fd.get('password') });
          toast('Signed in!');
        }
        render();
      } catch (err) {
        toast(err.message);
      }
    } else if (e.target.id === 'ticketForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      await Store.submitTicket({ subject: fd.get('subject'), priority: fd.get('priority'), message: fd.get('message') });
      e.target.reset();
      toast('Support ticket submitted!');
    } else if (e.target.id === 'reportForm') {
      e.preventDefault();
      const fd = new FormData(e.target);
      await Store.submitReport({ targetType: e.target.dataset.rtype, targetId: e.target.dataset.tid, reason: fd.get('reason'), details: fd.get('details') });
      closeModal();
      toast('Report submitted to Trust & Safety.');
    }
  });

  document.getElementById('globalSearch').addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    if (currentTab !== 'home' && currentTab !== 'ott') currentTab = 'home';
    render();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  // Hero auto-advance
  setInterval(() => {
    if (currentTab === 'home') {
      heroIndex += 1;
      const dots = document.querySelectorAll('.hero-dot');
      if (dots.length > 1) render();
    }
  }, 9000);

  // Boot
  (async function init() {
    const hash = window.location.hash.replace('#', '');
    if (['home', 'ott', 'sports', 'shorts', 'social', 'shows', 'studio', 'profile'].includes(hash)) {
      currentTab = hash;
    }
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    await Store.detectBackend();
    await refreshData();
    render();
    setTimeout(() => {
      document.getElementById('splash').classList.add('hide');
      showOnboardingIfNeeded();
    }, 650);
  })();
})();
