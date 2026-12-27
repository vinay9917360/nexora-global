import crypto from 'node:crypto';
import { initDb, getOne, run } from './db.js';
import { hashPassword, ROLE_PERMISSIONS, sha256 } from './security.js';

export async function seedDatabase() {
  // 1. Roles
  const roleRows = [
    ['user', 'Public NexOra member'],
    ['creator', 'Verified original content creator & live host'],
    ['support', 'Customer support & ticketing specialist'],
    ['moderator', 'Content safety, anti-piracy & live moderation'],
    ['admin', 'Operations, CMS, finance & growth admin'],
    ['super_admin', 'Owner / Full RBAC & security authority'],
  ];
  for (const [name, desc] of roleRows) {
    await run(
      `INSERT INTO roles (name, description, permissions) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING`,
      [name, desc, JSON.stringify(ROLE_PERMISSIONS[name] || [])]
    );
  }

  // 2. Super Admin strictly from environment variables (NEVER hardcoded)
  const superEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const superPass = process.env.SUPER_ADMIN_PASSWORD || '';
  if (superEmail && superPass) {
    const existingSuper = await getOne('SELECT id FROM users WHERE email = $1', [superEmail]);
    if (!existingSuper) {
      await run(
        `INSERT INTO users (id, name, handle, email, password_hash, role, department, is_verified, email_verified, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          'usr_super_admin',
          process.env.SUPER_ADMIN_NAME || 'NexOra Founder',
          'nexora_founder',
          superEmail,
          hashPassword(superPass),
          'super_admin',
          'Executive',
          true,
          true,
          'active',
        ]
      );
      console.log(`[NexOra Seed] Super Admin account provisioned for ${superEmail} via environment variables.`);
    }
  }

  // 3. Original platform studio / creator profiles (locked random password hashes — cannot be logged into without explicit reset)
  const existingStudio = await getOne('SELECT id FROM users WHERE id = $1', ['usr_studio']);
  if (!existingStudio) {
    const lockedHash = () => hashPassword(crypto.randomBytes(24).toString('hex'));
    const creators = [
      ['usr_studio', 'NexOra Studios', 'nexora_originals', 'originals@nexora.example', 'creator', 'Studios', 'Official NexOra Original cinema, series & documentaries.', 'assets/icons/icon-192.png'],
      ['usr_sports', 'Nova Sports Desk', 'nova_sports', 'sports@nexora.example', 'creator', 'Broadcast', 'Live multi-camera sports coverage, highlights & tactical HUD.', 'assets/images/live-sports.jpg'],
      ['usr_kids', 'Lumo Kids Studio', 'lumo_kids', 'kids@nexora.example', 'creator', 'Animation', 'Safe, joyful 100% original animated worlds for young explorers.', 'assets/images/kids-toon.jpg'],
      ['usr_maya', 'Maya Rao', 'maya_creates', 'maya@nexora.example', 'creator', 'Creators', 'Travel filmmaker & vertical cinema creator.', 'assets/images/reel-sky.jpg'],
      ['usr_arjun', 'Arjun Mehta', 'arjun_live', 'arjun@nexora.example', 'creator', 'Live Events', 'Music festival director & acoustic live host.', 'assets/images/live-concert.jpg'],
    ];
    for (const [id, name, handle, email, role, dept, bio, avatar] of creators) {
      await run(
        `INSERT INTO users (id, name, handle, email, password_hash, role, department, bio, avatar_url, is_verified, email_verified, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,1,'active') ON CONFLICT (id) DO NOTHING`,
        [id, name, handle, email, lockedHash(), role, dept, bio, avatar]
      );
    }
  }

  // 4. Categories
  const categories = [
    ['cat_movies', 'movies', 'Movies', 'Film', 'Original cinema premieres & short films', 1],
    ['cat_series', 'series', 'Web Series', 'Tv', 'Binge-worthy original dramas & thrillers', 2],
    ['cat_sports', 'live-sports', 'Live Sports', 'Trophy', 'Multi-cam matches & tactical HUD', 3],
    ['cat_kids', 'kids', 'Cartoons & Kids', 'Sparkles', 'Family-safe animated adventures', 4],
    ['cat_creator', 'creators', 'Creator Videos', 'Video', 'Long-form independent creator uploads', 5],
    ['cat_shorts', 'shorts', 'Shorts & Reels', 'Smartphone', 'Fast vertical clips & remix culture', 6],
    ['cat_shows', 'live-shows', 'Live Shows', 'Music', 'Concerts, comedy & ticketed events', 7],
    ['cat_docs', 'documentaries', 'Documentaries', 'Compass', 'Nature, science & global stories', 8],
  ];
  for (const [id, slug, name, icon, desc, sort] of categories) {
    await run(
      `INSERT INTO categories (id, slug, name, icon, description, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      [id, slug, name, icon, desc, sort]
    );
  }

  // 5. Original Content Catalog (real generated images + playable H.264/AAC MP4s)
  const contentItems = [
    {
      id: 'cnt_aether',
      title: 'Aether Citadel',
      description: 'When Earth’s last orbital city drifts toward an uncharted twilight ocean, chief pilot Rhea navigates a storm of memory and starlight to save four million residents. A flagship NexOra Original sci-fi epic.',
      type: 'movie',
      category_slug: 'movies',
      subcategory: 'Sci-Fi',
      tags: ['original', 'sci-fi', '4k', 'featured'],
      thumb: 'assets/images/hero-cinema.jpg',
      media: 'assets/videos/hero-cinema.mp4',
      dur: '02:14:00',
      lang: 'English / Hindi',
      age: 'U/A 13+',
      kids: false,
      featured: true,
      trending: true,
      live: false,
      status: 'published',
      quality: '4K Dolby',
      creator_id: 'usr_studio',
      creator_name: 'NexOra Studios',
      views: 1842900,
      likes: 142300,
    },
    {
      id: 'cnt_observatory',
      title: 'Midnight Observatory',
      description: 'An astro-architect inside a rain-soaked glass dome intercepts radio echoes arriving twenty-four hours from the future. Six gripping chapters of neo-noir suspense.',
      type: 'series',
      category_slug: 'series',
      subcategory: 'Thriller',
      tags: ['original', 'mystery', 'series'],
      thumb: 'assets/images/series-thriller.jpg',
      media: 'assets/videos/series-thriller.mp4',
      dur: 'S1 • 6 Eps',
      lang: 'Hindi / English',
      age: 'U/A 16+',
      kids: false,
      featured: true,
      trending: true,
      live: false,
      status: 'published',
      quality: '4K HDR',
      creator_id: 'usr_studio',
      creator_name: 'NexOra Studios',
      views: 964500,
      likes: 88200,
    },
    {
      id: 'cnt_nova_league',
      title: 'Nova League Finals — Multi-Cam Live',
      description: 'Experience championship night under blazing floodlights with instant switching between Main Broadcast, SpiderCam Aerial, and Live Tactical Analytics HUD.',
      type: 'sports',
      category_slug: 'live-sports',
      subcategory: 'Football',
      tags: ['live', 'sports', 'multi-cam'],
      thumb: 'assets/images/live-sports.jpg',
      media: 'assets/videos/live-sports.mp4',
      dur: 'LIVE',
      lang: 'Multi-Audio',
      age: 'U',
      kids: true,
      featured: true,
      trending: true,
      live: true,
      status: 'published',
      quality: '1080p60',
      creator_id: 'usr_sports',
      creator_name: 'Nova Sports Desk',
      views: 428100,
      likes: 51900,
    },
    {
      id: 'cnt_lumo',
      title: 'Lumo & The Sky Bridge',
      description: 'Follow Lumo, a curious little lantern-cloud explorer, across shimmering waterfalls and rainbow bridges as they help floating sky islands stay bright and kind.',
      type: 'cartoon',
      category_slug: 'kids',
      subcategory: '3D Animation',
      tags: ['kids', 'family', 'animation'],
      thumb: 'assets/images/kids-toon.jpg',
      media: 'assets/videos/kids-toon.mp4',
      dur: '00:22:00',
      lang: 'Hindi / English / Tamil',
      age: 'U',
      kids: true,
      featured: false,
      trending: true,
      live: false,
      status: 'published',
      quality: 'HD Family',
      creator_id: 'usr_kids',
      creator_name: 'Lumo Kids Studio',
      views: 721400,
      likes: 94100,
    },
    {
      id: 'cnt_pulse_fest',
      title: 'Pulse Horizon Festival — Mainstage',
      description: 'An open-air night of original electronic, indie, and fusion sets lit by sweeping magenta laser arrays and interactive fan wristbands across the globe.',
      type: 'live',
      category_slug: 'live-shows',
      subcategory: 'Concert',
      tags: ['music', 'concert', 'live'],
      thumb: 'assets/images/live-concert.jpg',
      media: 'assets/videos/live-concert.mp4',
      dur: '01:48:00',
      lang: 'Live Stereo',
      age: 'U/A 13+',
      kids: false,
      featured: true,
      trending: true,
      live: true,
      status: 'published',
      quality: '4K Atmos',
      creator_id: 'usr_arjun',
      creator_name: 'Arjun Mehta',
      views: 312800,
      likes: 41600,
    },
    {
      id: 'cnt_emerald_peaks',
      title: 'Peaks of Emerald: Dawn Above the Clouds',
      description: 'Shot across twelve Himalayan ridges at first light, this creator-produced aerial film captures turquoise rivers waking beneath shifting golden mist.',
      type: 'video',
      category_slug: 'documentaries',
      subcategory: 'Nature',
      tags: ['documentary', 'creator', 'travel', '4k'],
      thumb: 'assets/images/creator-doc.jpg',
      media: 'assets/videos/creator-doc.mp4',
      dur: '00:18:40',
      lang: 'English / Hindi',
      age: 'U',
      kids: true,
      featured: false,
      trending: false,
      live: false,
      status: 'published',
      quality: '4K HDR',
      creator_id: 'usr_maya',
      creator_name: 'Maya Rao',
      views: 289300,
      likes: 37400,
    },
    {
      id: 'cnt_late_mic',
      title: 'Late Mic Sessions: First Set Special',
      description: 'Intimate brick-wall stand-up comedy taped live with crowd energy, sharp everyday stories, and zero filter.',
      type: 'video',
      category_slug: 'live-shows',
      subcategory: 'Comedy',
      tags: ['comedy', 'standup', 'original'],
      thumb: 'assets/images/comedy-stage.jpg',
      media: 'assets/videos/comedy-stage.mp4',
      dur: '00:54:15',
      lang: 'Hinglish',
      age: 'U/A 16+',
      kids: false,
      featured: false,
      trending: true,
      live: false,
      status: 'published',
      quality: 'Full HD',
      creator_id: 'usr_arjun',
      creator_name: 'Arjun Mehta',
      views: 540200,
      likes: 62100,
    },
    {
      id: 'cnt_reel_neon',
      title: 'Monsoon Neon Nights — 60s Street Reel',
      description: 'When rain turns every avenue into liquid magenta and amber glass. Shot handheld on NexOra Studio Mode. #NexOraReels #MonsoonCinema',
      type: 'short',
      category_slug: 'shorts',
      subcategory: 'Urban',
      tags: ['reel', 'shorts', 'neon'],
      thumb: 'assets/images/reel-neon.jpg',
      media: 'assets/videos/reel-neon.mp4',
      dur: '00:06',
      lang: 'Instrumental',
      age: 'U',
      kids: true,
      featured: false,
      trending: true,
      live: false,
      status: 'published',
      quality: 'Vertical HD',
      creator_id: 'usr_maya',
      creator_name: 'Maya Rao',
      views: 682000,
      likes: 91200,
    },
    {
      id: 'cnt_reel_sky',
      title: 'Canyon Drifters at Sunrise',
      description: 'Hot air balloons drifting silently above glowing red cliffs and calm canyon waters. Pure golden hour magic. #TravelShorts #NexOraOriginal',
      type: 'short',
      category_slug: 'shorts',
      subcategory: 'Travel',
      tags: ['reel', 'travel', 'drone'],
      thumb: 'assets/images/reel-sky.jpg',
      media: 'assets/videos/reel-sky.mp4',
      dur: '00:06',
      lang: 'Instrumental',
      age: 'U',
      kids: true,
      featured: false,
      trending: true,
      live: false,
      status: 'published',
      quality: 'Vertical 4K',
      creator_id: 'usr_maya',
      creator_name: 'Maya Rao',
      views: 491500,
      likes: 73800,
    },
    {
      id: 'cnt_pending_demo',
      title: 'Rooftop Acoustic Session (Pending Review)',
      description: 'Original sunset acoustic guitar showcase submitted by an independent creator awaiting NexGuard moderation approval in the Admin CMS.',
      type: 'video',
      category_slug: 'creators',
      subcategory: 'Music',
      tags: ['creator', 'acoustic', 'pending'],
      thumb: 'assets/images/comedy-stage.jpg',
      media: 'assets/videos/comedy-stage.mp4',
      dur: '00:06',
      lang: 'Hindi',
      age: 'U',
      kids: true,
      featured: false,
      trending: false,
      live: false,
      status: 'pending',
      quality: 'HD 1080p',
      creator_id: 'usr_arjun',
      creator_name: 'Arjun Mehta',
      views: 0,
      likes: 0,
    },
  ];

  for (const item of contentItems) {
    const isOfficial = ['usr_studio', 'usr_sports', 'usr_kids'].includes(item.creator_id) || item.id === 'cnt_pulse_fest';
    await run(
      `INSERT INTO content_items (
        id, title, description, type, category_slug, subcategory, tags,
        thumbnail_url, media_url, duration_label, language, age_rating,
        is_kids_safe, is_original, is_featured, is_trending, is_live,
        visibility, status, quality_badge, creator_id, creator_name,
        content_origin, nexguard_license, content_hash, views_count, likes_count
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27
      ) ON CONFLICT (id) DO NOTHING`,
      [
        item.id, item.title, item.description, item.type, item.category_slug,
        item.subcategory, JSON.stringify(item.tags), item.thumb, item.media,
        item.dur, item.lang, item.age, item.kids, true, item.featured,
        item.trending, item.live, 'public', item.status, item.quality,
        item.creator_id, item.creator_name,
        isOfficial ? 'official' : 'community',
        isOfficial ? 'NexOra™ Official Studio Release' : 'NexGuard™ Creator Original License',
        sha256(item.id + ':' + item.title), item.views, item.likes,
      ]
    );
  }

  // 6. Live Streams
  const lives = [
    ['live_nova_final', 'Nova League Finals — Championship Night', 'usr_sports', 'Nova Sports Desk', 'live-sports', 'assets/images/live-sports.jpg', 'assets/videos/live-sports.mp4', '["Main Broadcast","SpiderCam Aerial","Tactical HUD"]', 18420],
    ['live_pulse_stage', 'Pulse Horizon — Backstage Soundcheck', 'usr_arjun', 'Arjun Mehta', 'live-shows', 'assets/images/live-concert.jpg', 'assets/videos/live-concert.mp4', '["Stage Center","Crowd Cam","Audio Mix HUD"]', 6340],
  ];
  for (const [id, title, hostId, hostName, cat, thumb, play, cams, viewers] of lives) {
    await run(
      `INSERT INTO live_streams (id, title, host_id, host_name, category_slug, thumbnail_url, playback_url, camera_angles, status, viewers_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'live',$9) ON CONFLICT (id) DO NOTHING`,
      [id, title, hostId, hostName, cat, thumb, play, cams, viewers]
    );
  }

  // 7. Organized Live Shows & Events
  const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
  const shows = [
    ['shw_pulse_27', 'Pulse Horizon Arena Tour — Mumbai', 'Massive open-air electronic & indie fusion showcase with synchronized LED wristbands and live global stream pass.', 'Concert', 'usr_arjun', 'Arjun Mehta', 'NexOra Dome, Mumbai + Global Stream', 'assets/images/live-concert.jpg', inDays(5), 499, 6, 1200, 412],
    ['shw_comedy_fri', 'Late Mic Live — Stand-Up Unplugged', 'An intimate evening of brand-new original stand-up sets streamed live in HD with interactive audience polls.', 'Comedy', 'usr_arjun', 'Arjun Mehta', 'Studio B Stage, Bengaluru + Live', 'assets/images/comedy-stage.jpg', inDays(2), 199, 2.5, 400, 189],
    ['shw_watchparty', 'Aether Citadel — Creator Watch Party', 'Watch NexOra’s flagship sci-fi premiere together with live director commentary and real-time fan chat.', 'Watch Party', 'usr_studio', 'NexOra Studios', 'Global Virtual Theater', 'assets/images/hero-cinema.jpg', inDays(1), 0, 0, 5000, 1620],
    ['shw_creator_summit', 'NexOra Founding Creators Summit', 'Learn vertical filmmaking, NexGuard copyright safety, live monetization, and audience growth from top original creators.', 'Workshop', 'usr_maya', 'Maya Rao', 'Online Global Broadcast', 'assets/images/creator-doc.jpg', inDays(9), 99, 1.5, 800, 276],
  ];
  for (const s of shows) {
    await run(
      `INSERT INTO organized_shows (id, title, description, category, host_id, host_name, venue, banner_url, scheduled_at, price_inr, price_usd, capacity, sold_count, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'upcoming') ON CONFLICT (id) DO NOTHING`,
      s
    );
  }

  // 8. Social Posts & 24h Stories
  const posts = [
    ['pst_1', 'usr_studio', 'NexOra Studios', 'nexora_originals', 'First look at our floating orbital citadel rendered in 4K Dolby. Zero third-party clones—100% original worldbuilding inside NexOra.', 'assets/images/hero-cinema.jpg', 'image', '["NexOraOriginal","AetherCitadel","SciFi"]', 14820, 412],
    ['pst_2', 'usr_sports', 'Nova Sports Desk', 'nova_sports', 'Switch seamlessly between SpiderCam and Live Tactical HUD during tonight’s championship final. Who takes the trophy?', 'assets/images/live-sports.jpg', 'image', '["NovaLeague","MultiCam","LiveSports"]', 8290, 286],
    ['pst_3', 'usr_maya', 'Maya Rao', 'maya_creates', 'Caught monsoon reflections glowing pure NexOra magenta & amber downtown tonight. Full 60s vertical Reel is live now!', 'assets/images/reel-neon.jpg', 'image', '["NexOraReels","Monsoon","Creators"]', 11240, 319],
    ['pst_4', 'usr_kids', 'Lumo Kids Studio', 'lumo_kids', 'Say hello to Lumo! Our brand-new family-safe animated series teaches curiosity, kindness, and teamwork.', 'assets/images/kids-toon.jpg', 'image', '["KidsSafe","Lumo","Animation"]', 6510, 178],
  ];
  for (const [id, uid, name, handle, caption, media, mtype, tags, likes, cmts] of posts) {
    await run(
      `INSERT INTO social_posts (id, user_id, author_name, author_handle, caption, media_url, media_type, hashtags, nexguard_verified, likes_count, comments_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10) ON CONFLICT (id) DO NOTHING`,
      [id, uid, name, handle, caption, media, mtype, tags, likes, cmts]
    );
  }

  const stories = [
    ['str_1', 'usr_studio', 'NexOra', 'Aether Citadel Premiere Tonight', 'assets/images/hero-cinema.jpg', '#ff2a85'],
    ['str_2', 'usr_sports', 'Nova Sports', 'Matchday Warmup Live', 'assets/images/live-sports.jpg', '#ff5722'],
    ['str_3', 'usr_maya', 'Maya Rao', 'Monsoon Reel BTS', 'assets/images/reel-neon.jpg', '#ec4899'],
    ['str_4', 'usr_arjun', 'Arjun Live', 'Festival Soundcheck', 'assets/images/live-concert.jpg', '#f97316'],
    ['str_5', 'usr_kids', 'Lumo Kids', 'Episode 1 Now Streaming', 'assets/images/kids-toon.jpg', '#22c55e'],
  ];
  const storyExpiry = new Date(Date.now() + 86400000 * 7).toISOString();
  for (const [id, uid, name, cap, media, accent] of stories) {
    await run(
      `INSERT INTO social_stories (id, user_id, author_name, caption, media_url, accent_color, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [id, uid, name, cap, media, accent, storyExpiry]
    );
  }

  // 9. Sample Comments & Reviews
  const comments = [
    ['cmt_1', 'cnt_aether', 'usr_maya', 'Maya Rao', null, 'The orbital skyline lighting is cinema perfection. Instant watchlist add!'],
    ['cmt_2', 'cnt_aether', 'usr_arjun', 'Arjun Mehta', 'cmt_1', 'Agreed — especially the ambient score in the opening scene!'],
    ['cmt_3', 'cnt_nova_league', 'usr_arjun', 'Arjun Mehta', null, 'SpiderCam angle + live tactical board is so smooth on mobile!'],
    ['cmt_4', 'cnt_reel_neon', 'usr_studio', 'NexOra Studios', null, 'NexGuard™ verified original! Featured on this week’s vertical feed.'],
  ];
  for (const c of comments) {
    await run(
      `INSERT INTO comments (id, content_id, user_id, author_name, parent_id, body)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      c
    );
  }

  // 10. Subscription Plans & Coupons
  const plans = [
    ['plan_free', 'NexOra Free', 0, 0, 'monthly', '720p HD', 1, '["Zero-download browser streaming","Original Shorts & Reels","Live Sports previews","Community posts & DMs","Ad-supported"]'],
    ['plan_plus', 'NexOra Plus', 149, 2.99, 'monthly', '1080p Full HD', 2, '["Ad-free Originals & Series","Multi-cam Live Sports","Offline PWA Downloads","10% off Live Show tickets","Verified Member Badge"]'],
    ['plan_vip', 'NexOra Global VIP', 299, 5.99, 'monthly', '4K HDR Atmos', 4, '["Everything in Plus","4K Dolby Vision & Atmos","4 simultaneous screens","Free Watch Party hosting","Priority Creator Studio analytics & 25% off Events"]'],
  ];
  for (const p of plans) {
    await run(
      `INSERT INTO subscription_plans (id, name, price_inr, price_usd, billing_cycle, quality, screens, perks, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1) ON CONFLICT (id) DO NOTHING`,
      p
    );
  }

  await run(
    `INSERT INTO coupons (id, code, discount_percent, max_uses, is_active)
     VALUES ('cpn_launch', 'NEXORA50', 50, 5000, 1) ON CONFLICT (id) DO NOTHING`
  );
  await run(
    `INSERT INTO coupons (id, code, discount_percent, max_uses, is_active)
     VALUES ('cpn_founder', 'GLOBAL25', 25, 2000, 1) ON CONFLICT (id) DO NOTHING`
  );

  // 11. FAQs
  const faqs = [
    ['faq_1', 'Can I watch NexOra without downloading an app?', 'Yes. NexOra runs instantly in any mobile or desktop browser. You can also tap Install App to add it to your home screen as a PWA, or download the native Android APK.', 'Getting Started', 1],
    ['faq_2', 'What is NexGuard™ DRM & Originality License?', 'Every upload on NexOra requires an originality/rights declaration and receives a SHA-256 fingerprint to prevent duplicate or pirated media from spreading.', 'Safety & Rights', 2],
    ['faq_3', 'How do creators upload videos or go live?', 'Open NexStudio (+ Create / Go Live) to upload MP4/WebM videos, Reels, or photos—or broadcast straight from your device camera with real-time chat.', 'Creators', 3],
    ['faq_4', 'Are Kids cartoons separated safely?', 'Yes. Enable Kids Safe Mode in the header or OTT tab to filter the catalog strictly to family-friendly U-rated animation and learning stories.', 'Kids & Family', 4],
    ['faq_5', 'How do promo coupons and event tickets work?', 'Apply codes like NEXORA50 at checkout for subscriptions, or book any Live Show to receive an instant QR Event Pass saved under My Tickets.', 'Billing & Events', 5],
  ];
  for (const f of faqs) {
    await run(
      `INSERT INTO faqs (id, question, answer, category, sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
      f
    );
  }

  // 12. Feature Flags & Settings
  const flags = [
    ['shorts_enabled', 'Vertical Shorts & Reels Feed', 'Enable swipeable vertical video discovery tab', true, 100],
    ['live_streaming', 'Creator Live Broadcasting', 'Allow creators to start live camera streams', true, 100],
    ['watch_parties', 'Interactive Watch Parties', 'Synchronized group viewing and live chat rooms', true, 100],
    ['creator_uploads', 'Public Creator Uploads', 'Allow verified members to submit content via NexStudio', true, 100],
    ['ads_enabled', 'Native Ad Placements', 'Show sponsored banners for Free tier users', true, 100],
    ['kids_mode_enabled', 'Kids Safe Mode', 'Enable family-friendly catalog filtering', true, 100],
  ];
  for (const [k, l, d, e, r] of flags) {
    await run(
      `INSERT INTO feature_flags (key, label, description, enabled, rollout_percent)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (key) DO NOTHING`,
      [k, l, d, e, r]
    );
  }

  const settings = [
    ['brand_name', 'NexOra Global'],
    ['tagline', 'Watch. Create. Stream. Live Together.'],
    ['maintenance_mode', 'false'],
    ['min_app_version', '1.0.0'],
    ['primary_currency', 'INR'],
    ['apk_download_url', 'https://github.com/vinay9917360/nexora-global/raw/downloads/NexOra-Global-v2.1.0.apk'],
    ['announcement', 'Welcome to NexOra Global v1.0 — 100% original cinema, multi-cam sports, vertical Reels & live shows!'],
  ];
  for (const [k, v] of settings) {
    await run(
      `INSERT INTO site_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING`,
      [k, v]
    );
  }

  // 13. Sample Ads, Report, Ticket, Notification & Team Task for Admin CMS
  await run(
    `INSERT INTO ad_campaigns (id, title, advertiser, placement, target_audience, status, impressions, clicks, budget_inr)
     VALUES ('ad_launch_1', 'NexOra Founding Creators Drive', 'NexOra Studios', 'home_banner', 'Creators 18-35', 'active', 48200, 3190, 25000)
     ON CONFLICT (id) DO NOTHING`
  );
  await run(
    `INSERT INTO notifications (id, user_id, title, message, channel, segment)
     VALUES ('ntf_welcome', NULL, 'Welcome to NexOra Global!', 'Explore 100% original cinema, multi-cam live sports, vertical Reels, and live shows — use code NEXORA50 for 50% off VIP.', 'in_app', 'all')
     ON CONFLICT (id) DO NOTHING`
  );
  await run(
    `INSERT INTO moderation_reports (id, reporter_name, target_type, target_id, reason, details, status)
     VALUES ('rpt_demo_1', 'Community Member', 'content', 'cnt_pending_demo', 'copyright', 'Please verify audio ownership license before public release.', 'open')
     ON CONFLICT (id) DO NOTHING`
  );
  await run(
    `INSERT INTO support_tickets (id, user_name, subject, message, priority, status)
     VALUES ('tkt_demo_1', 'Rohan Verma', '4K streaming preference on mobile data', 'How can I switch between 720p and 4K quality when using mobile internet?', 'normal', 'open')
     ON CONFLICT (id) DO NOTHING`
  );
  await run(
    `INSERT INTO team_tasks (id, title, department, assignee_name, priority, status, created_by)
     VALUES ('tsk_demo_1', 'Review Rooftop Acoustic Session NexGuard license', 'Moderation', 'Trust & Safety Team', 'high', 'todo', 'System')
     ON CONFLICT (id) DO NOTHING`
  );
}

// Allow direct CLI run: `node backend/seed.js`
if (import.meta.url === `file://${process.argv[1]}`) {
  import('dotenv/config').then(async () => {
    await initDb();
    await seedDatabase();
    console.log('[NexOra Seed] Database seeded successfully.');
    process.exit(0);
  });
}
