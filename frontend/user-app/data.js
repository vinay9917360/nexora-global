window.NEXORA_SEED = {
  brand: 'NexOra Global',
  apkUrl: 'https://github.com/vinay9917360/nexora-global/raw/downloads/NexOra-Global-v2.1.0.apk',
  announcement: 'Welcome to NexOra Global v2.1 — Official cinema, multi-cam live sports, vertical Shorts, Creators & live shows. Use code NEXORA50 for 50% off VIP!',
  categories: [
    { slug: 'all', name: 'All' },
    { slug: 'movies', name: 'Movies' },
    { slug: 'series', name: 'Web Series' },
    { slug: 'live-sports', name: 'Live Sports' },
    { slug: 'kids', name: 'Cartoons & Kids' },
    { slug: 'creators', name: 'Creator Videos' },
    { slug: 'shorts', name: 'Shorts & Reels' },
    { slug: 'live-shows', name: 'Live Shows' },
    { slug: 'documentaries', name: 'Documentaries' },
  ],
  content: [
    {
      id: 'cnt_aether',
      title: 'Aether Citadel',
      description: 'When Earth’s last orbital city drifts toward an uncharted twilight ocean, chief pilot Rhea navigates a storm of memory and starlight to save four million residents. A flagship NexOra Original sci-fi epic.',
      type: 'movie', categorySlug: 'movies', subcategory: 'Sci-Fi',
      tags: ['original', 'sci-fi', '4k'],
      thumbnailUrl: 'assets/images/hero-cinema.jpg',
      mediaUrl: 'assets/videos/hero-cinema.mp4',
      durationLabel: '02:14:00', language: 'English / Hindi', ageRating: 'U/A 13+',
      isKidsSafe: false, isOriginal: true, isFeatured: true, isTrending: true, isLive: false,
      qualityBadge: '4K Dolby', creatorId: 'usr_studio', creatorName: 'NexOra Studios', contentOrigin: 'official',
      nexguardLicense: 'NexGuard™ Original License', viewsCount: 1842900, likesCount: 142300, ratingAvg: 4.9,
    },
    {
      id: 'cnt_observatory',
      title: 'Midnight Observatory',
      description: 'An astro-architect inside a rain-soaked glass dome intercepts radio echoes arriving twenty-four hours from the future. Six gripping chapters of neo-noir suspense.',
      type: 'series', categorySlug: 'series', subcategory: 'Thriller',
      tags: ['original', 'mystery', 'series'],
      thumbnailUrl: 'assets/images/series-thriller.jpg',
      mediaUrl: 'assets/videos/series-thriller.mp4',
      durationLabel: 'S1 • 6 Eps', language: 'Hindi / English', ageRating: 'U/A 16+',
      isKidsSafe: false, isOriginal: true, isFeatured: true, isTrending: true, isLive: false,
      qualityBadge: '4K HDR', creatorId: 'usr_studio', creatorName: 'NexOra Studios', contentOrigin: 'official',
      nexguardLicense: 'NexGuard™ Original License', viewsCount: 964500, likesCount: 88200, ratingAvg: 4.8,
    },
    {
      id: 'cnt_nova_league',
      title: 'Nova League Finals — Multi-Cam Live',
      description: 'Championship night under blazing floodlights with instant switching between Main Broadcast, SpiderCam Aerial, and Live Tactical Analytics HUD.',
      type: 'sports', categorySlug: 'live-sports', subcategory: 'Football',
      tags: ['live', 'sports', 'multi-cam'],
      thumbnailUrl: 'assets/images/live-sports.jpg',
      mediaUrl: 'assets/videos/live-sports.mp4',
      durationLabel: 'LIVE', language: 'Multi-Audio', ageRating: 'U',
      isKidsSafe: true, isOriginal: true, isFeatured: true, isTrending: true, isLive: true,
      qualityBadge: '1080p60', creatorId: 'usr_sports', creatorName: 'Nova Sports Desk', contentOrigin: 'official',
      nexguardLicense: 'NexGuard™ Broadcast Rights', viewsCount: 428100, likesCount: 51900, ratingAvg: 4.9,
    },
    {
      id: 'cnt_lumo',
      title: 'Lumo & The Sky Bridge',
      description: 'Follow Lumo, a curious little lantern-cloud explorer, across shimmering waterfalls and rainbow bridges as they help floating sky islands stay bright and kind.',
      type: 'cartoon', categorySlug: 'kids', subcategory: '3D Animation',
      tags: ['kids', 'family', 'animation'],
      thumbnailUrl: 'assets/images/kids-toon.jpg',
      mediaUrl: 'assets/videos/kids-toon.mp4',
      durationLabel: '00:22:00', language: 'Hindi / English / Tamil', ageRating: 'U',
      isKidsSafe: true, isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'HD Family', creatorId: 'usr_kids', creatorName: 'Lumo Kids Studio', contentOrigin: 'official',
      nexguardLicense: 'NexGuard™ Original License', viewsCount: 721400, likesCount: 94100, ratingAvg: 4.9,
    },
    {
      id: 'cnt_pulse_fest',
      title: 'Pulse Horizon Festival — Mainstage',
      description: 'An open-air night of original electronic, indie, and fusion sets lit by sweeping magenta laser arrays and interactive fan wristbands across the globe.',
      type: 'live', categorySlug: 'live-shows', subcategory: 'Concert',
      tags: ['music', 'concert', 'live'],
      thumbnailUrl: 'assets/images/live-concert.jpg',
      mediaUrl: 'assets/videos/live-concert.mp4',
      durationLabel: '01:48:00', language: 'Live Stereo', ageRating: 'U/A 13+',
      isKidsSafe: false, isOriginal: true, isFeatured: true, isTrending: true, isLive: true,
      qualityBadge: '4K Atmos', creatorId: 'usr_arjun', creatorName: 'Arjun Mehta', contentOrigin: 'official',
      nexguardLicense: 'NexGuard™ Event License', viewsCount: 312800, likesCount: 41600, ratingAvg: 4.8,
    },
    {
      id: 'cnt_emerald_peaks',
      title: 'Peaks of Emerald: Dawn Above the Clouds',
      description: 'Shot across twelve Himalayan ridges at first light, this creator-produced aerial film captures turquoise rivers waking beneath shifting golden mist.',
      type: 'video', categorySlug: 'documentaries', subcategory: 'Nature',
      tags: ['documentary', 'creator', 'travel'],
      thumbnailUrl: 'assets/images/creator-doc.jpg',
      mediaUrl: 'assets/videos/creator-doc.mp4',
      durationLabel: '00:18:40', language: 'English / Hindi', ageRating: 'U',
      isKidsSafe: true, isOriginal: true, isFeatured: false, isTrending: false, isLive: false,
      qualityBadge: '4K HDR', creatorId: 'usr_maya', creatorName: 'Maya Rao', contentOrigin: 'community',
      nexguardLicense: 'NexGuard™ Creator Original', viewsCount: 289300, likesCount: 37400, ratingAvg: 4.8,
    },
    {
      id: 'cnt_late_mic',
      title: 'Late Mic Sessions: First Set Special',
      description: 'Intimate brick-wall stand-up comedy taped live with crowd energy, sharp everyday stories, and zero filter.',
      type: 'video', categorySlug: 'live-shows', subcategory: 'Comedy',
      tags: ['comedy', 'standup', 'original'],
      thumbnailUrl: 'assets/images/comedy-stage.jpg',
      mediaUrl: 'assets/videos/comedy-stage.mp4',
      durationLabel: '00:54:15', language: 'Hinglish', ageRating: 'U/A 16+',
      isKidsSafe: false, isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'Full HD', creatorId: 'usr_arjun', creatorName: 'Arjun Mehta', contentOrigin: 'community',
      nexguardLicense: 'NexGuard™ Original License', viewsCount: 540200, likesCount: 62100, ratingAvg: 4.7,
    },
    {
      id: 'cnt_reel_neon',
      title: 'Monsoon Neon Nights — 60s Street Reel',
      description: 'When rain turns every avenue into liquid magenta and amber glass. Shot handheld on NexOra Studio Mode. #NexOraReels #MonsoonCinema',
      type: 'short', categorySlug: 'shorts', subcategory: 'Urban',
      tags: ['reel', 'shorts', 'neon'],
      thumbnailUrl: 'assets/images/reel-neon.jpg',
      mediaUrl: 'assets/videos/reel-neon.mp4',
      durationLabel: '00:06', language: 'Instrumental', ageRating: 'U',
      isKidsSafe: true, isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'Vertical HD', creatorId: 'usr_maya', creatorName: 'Maya Rao', contentOrigin: 'community',
      nexguardLicense: 'NexGuard™ Creator Original', viewsCount: 682000, likesCount: 91200, ratingAvg: 4.9,
    },
    {
      id: 'cnt_reel_sky',
      title: 'Canyon Drifters at Sunrise',
      description: 'Hot air balloons drifting silently above glowing red cliffs and calm canyon waters. Pure golden hour magic. #TravelShorts #NexOraOriginal',
      type: 'short', categorySlug: 'shorts', subcategory: 'Travel',
      tags: ['reel', 'travel', 'drone'],
      thumbnailUrl: 'assets/images/reel-sky.jpg',
      mediaUrl: 'assets/videos/reel-sky.mp4',
      durationLabel: '00:06', language: 'Instrumental', ageRating: 'U',
      isKidsSafe: true, isOriginal: true, isFeatured: false, isTrending: true, isLive: false,
      qualityBadge: 'Vertical 4K', creatorId: 'usr_maya', creatorName: 'Maya Rao', contentOrigin: 'community',
      nexguardLicense: 'NexGuard™ Creator Original', viewsCount: 491500, likesCount: 73800, ratingAvg: 4.8,
    },
  ],
  creators: [
    { id: 'usr_studio', name: 'NexOra Studios', handle: 'nexora_originals', bio: 'Official NexOra Original cinema, series & documentaries.', avatar: 'assets/icons/icon-192.png', verified: true },
    { id: 'usr_sports', name: 'Nova Sports Desk', handle: 'nova_sports', bio: 'Live multi-cam sports coverage & tactical analytics.', avatar: 'assets/images/live-sports.jpg', verified: true },
    { id: 'usr_kids', name: 'Lumo Kids Studio', handle: 'lumo_kids', bio: 'Family-safe original animated worlds.', avatar: 'assets/images/kids-toon.jpg', verified: true },
    { id: 'usr_maya', name: 'Maya Rao', handle: 'maya_creates', bio: 'Travel filmmaker & vertical cinema creator.', avatar: 'assets/images/reel-sky.jpg', verified: true },
    { id: 'usr_arjun', name: 'Arjun Mehta', handle: 'arjun_live', bio: 'Music festival director & acoustic live host.', avatar: 'assets/images/live-concert.jpg', verified: true },
  ],
  stories: [
    { id: 'str_1', author: 'NexOra', caption: 'Aether Citadel Premiere Tonight', mediaUrl: 'assets/images/hero-cinema.jpg' },
    { id: 'str_2', author: 'Nova Sports', caption: 'Championship Night Multi-Cam Live', mediaUrl: 'assets/images/live-sports.jpg' },
    { id: 'str_3', author: 'Maya Rao', caption: 'Monsoon Neon Reel BTS', mediaUrl: 'assets/images/reel-neon.jpg' },
    { id: 'str_4', author: 'Arjun Live', caption: 'Pulse Horizon Soundcheck', mediaUrl: 'assets/images/live-concert.jpg' },
    { id: 'str_5', author: 'Lumo Kids', caption: 'Episode 1 Now Streaming', mediaUrl: 'assets/images/kids-toon.jpg' },
  ],
  posts: [
    { id: 'pst_1', author_name: 'NexOra Studios', author_handle: 'nexora_originals', caption: 'First look at our floating orbital citadel rendered in 4K Dolby. 100% original worldbuilding inside NexOra.', media_url: 'assets/images/hero-cinema.jpg', hashtags: ['NexOraOriginal', 'AetherCitadel', 'SciFi'], likes_count: 14820, nexguardVerified: true },
    { id: 'pst_2', author_name: 'Nova Sports Desk', author_handle: 'nova_sports', caption: 'Switch seamlessly between SpiderCam and Live Tactical HUD during tonight’s championship final. Who takes the trophy?', media_url: 'assets/images/live-sports.jpg', hashtags: ['NovaLeague', 'MultiCam', 'LiveSports'], likes_count: 8290, nexguardVerified: true },
    { id: 'pst_3', author_name: 'Maya Rao', author_handle: 'maya_creates', caption: 'Caught monsoon reflections glowing pure magenta & amber downtown tonight. Full vertical Reel is live now!', media_url: 'assets/images/reel-neon.jpg', hashtags: ['NexOraReels', 'Monsoon', 'Creators'], likes_count: 11240, nexguardVerified: true },
    { id: 'pst_4', author_name: 'Lumo Kids Studio', author_handle: 'lumo_kids', caption: 'Say hello to Lumo! Our brand-new family-safe animated adventure celebrates curiosity, kindness, and teamwork.', media_url: 'assets/images/kids-toon.jpg', hashtags: ['KidsSafe', 'Lumo', 'Animation'], likes_count: 6510, nexguardVerified: true },
  ],
  shows: [
    { id: 'shw_pulse_27', title: 'Pulse Horizon Arena Tour — Mumbai', description: 'Massive open-air electronic & indie fusion showcase with synchronized LED wristbands and global livestream access.', category: 'Concert', host_name: 'Arjun Mehta', venue: 'NexOra Dome, Mumbai + Global Stream', banner_url: 'assets/images/live-concert.jpg', scheduled_at: new Date(Date.now() + 5 * 86400000).toISOString(), price_inr: 499, price_usd: 6, capacity: 1200, sold_count: 412 },
    { id: 'shw_comedy_fri', title: 'Late Mic Live — Stand-Up Unplugged', description: 'Intimate evening of brand-new original stand-up sets streamed live in HD with real-time audience polls.', category: 'Comedy', host_name: 'Arjun Mehta', venue: 'Studio B Stage, Bengaluru + Live', banner_url: 'assets/images/comedy-stage.jpg', scheduled_at: new Date(Date.now() + 2 * 86400000).toISOString(), price_inr: 199, price_usd: 2.5, capacity: 400, sold_count: 189 },
    { id: 'shw_watchparty', title: 'Aether Citadel — Creator Watch Party', description: 'Watch NexOra’s flagship sci-fi premiere together with live director commentary and real-time fan chat.', category: 'Watch Party', host_name: 'NexOra Studios', venue: 'Global Virtual Theater', banner_url: 'assets/images/hero-cinema.jpg', scheduled_at: new Date(Date.now() + 86400000).toISOString(), price_inr: 0, price_usd: 0, capacity: 5000, sold_count: 1620 },
    { id: 'shw_creator_summit', title: 'NexOra Founding Creators Summit', description: 'Learn vertical filmmaking, NexGuard originality safety, live monetization, and audience growth.', category: 'Workshop', host_name: 'Maya Rao', venue: 'Online Global Broadcast', banner_url: 'assets/images/creator-doc.jpg', scheduled_at: new Date(Date.now() + 9 * 86400000).toISOString(), price_inr: 99, price_usd: 1.5, capacity: 800, sold_count: 276 },
  ],
  plans: [
    { id: 'plan_free', name: 'NexOra Free', price_inr: 0, price_usd: 0, quality: '720p HD', screens: 1, perks: ['Zero-download browser streaming', 'Original Shorts & Reels', 'Live Sports previews', 'Community posts & DMs'] },
    { id: 'plan_plus', name: 'NexOra Plus', price_inr: 149, price_usd: 2.99, quality: '1080p Full HD', screens: 2, perks: ['Ad-free Originals & Series', 'Multi-cam Live Sports', 'Offline PWA Downloads', '10% off Live Show tickets'] },
    { id: 'plan_vip', name: 'NexOra Global VIP', price_inr: 299, price_usd: 5.99, quality: '4K HDR Atmos', screens: 4, perks: ['Everything in Plus', '4K Dolby Vision & Atmos', '4 simultaneous screens', 'Free Watch Party hosting', '25% off Live Shows'] },
  ],
  faqs: [
    { q: 'Can I watch NexOra without downloading an app?', a: 'Yes! NexOra works directly inside any mobile or desktop browser. You can also tap Install App to add it to your home screen, or download the native Android APK.' },
    { q: 'What is NexGuard™ DRM & Originality License?', a: 'Every video, Reel, and post uploaded on NexOra requires an originality declaration and receives a SHA-256 fingerprint to prevent piracy and duplicate uploads.' },
    { q: 'How do creators upload videos or go live?', a: 'Open NexStudio (+ Create) to upload real MP4/WebM videos, Reels, or photos—or start your device camera to record and publish directly.' },
    { q: 'How does Kids Safe Mode work?', a: 'Tap the Shield/Kids button in the top bar to immediately filter all feeds to U-rated family cartoons, nature documentaries, and safe stories.' },
    { q: 'Do promo codes work on subscriptions?', a: 'Yes! Try NEXORA50 (50% off) or GLOBAL25 (25% off) on any subscription plan to generate an instant receipt.' },
  ],
  legal: {
    terms: 'NexOra Global Terms of Service: By accessing NexOra you agree to publish only 100% original or properly licensed media. Pirated broadcasts, copyrighted re-uploads, harassment, and unlawful content are strictly prohibited under NexGuard™ enforcement.',
    privacy: 'Privacy Policy: NexOra minimizes data collection and encrypts sensitive credentials. You may view, export, or deactivate your account and clear local media storage at any time from your Profile settings.',
    cookies: 'Cookie & Local Storage Policy: NexOra uses local browser storage and IndexedDB strictly to preserve your session preferences, watchlist, uploaded clips, and offline downloads.',
    dmca: 'Anti-Piracy & DMCA Takedown: Rightsholders may submit a takedown report via the Report button on any media item or through the Support tab. Verified infringing uploads are removed immediately.',
    guidelines: 'Community Guidelines: Keep discussions respectful, credit collaborators, protect family-safe spaces, and verify ownership before publishing any video or livestream.',
  },
  coupons: { NEXORA50: 50, GLOBAL25: 25 },
  comments: {
    cnt_aether: [
      { id: 'c1', author_name: 'Maya Rao', body: 'The orbital skyline lighting is cinema perfection. Instant watchlist add!', created_at: '2h ago' },
      { id: 'c2', author_name: 'Arjun Mehta', body: 'Agreed — especially the ambient score in the opening scene!', created_at: '1h ago' },
    ],
    cnt_nova_league: [
      { id: 'c3', author_name: 'Arjun Mehta', body: 'SpiderCam angle + live tactical board is so smooth on mobile!', created_at: '18m ago' },
    ],
  },
  notifications: [
    { id: 'n1', title: 'Welcome to NexOra Global!', message: '100% original cinema, multi-cam sports, vertical Reels & live shows. Use NEXORA50 for 50% off VIP.' },
    { id: 'n2', title: 'Live Now: Nova League Finals', message: 'Switch to SpiderCam or Tactical HUD in the Live Sports hub.' },
  ],
};

window.generateNexOraQrSvg = function (passCode) {
  let h = 2166136261;
  for (let i = 0; i < passCode.length; i++) {
    h ^= passCode.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const size = 15, cell = 9, pad = 12, total = size * cell + pad * 2;
  let rects = '';
  const isFinder = (r, c) => (r < 4 && c < 4) || (r < 4 && c >= size - 4) || (r >= size - 4 && c < 4);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let on = false;
      if (isFinder(r, c)) {
        const lr = r >= size - 4 ? r - (size - 4) : r;
        const lc = c >= size - 4 ? c - (size - 4) : c;
        on = lr === 0 || lr === 3 || lc === 0 || lc === 3 || (lr === 1 && lc === 1) || (lr === 2 && lc === 2);
      } else {
        const mix = Math.abs((h ^ ((r * 73856093) ^ (c * 19349663))) % 11);
        on = mix % 2 === 0;
      }
      if (on) rects += `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell - 1}" height="${cell - 1}" rx="1.5" fill="#0d0b14"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="160" height="160"><rect width="${total}" height="${total}" rx="10" fill="#fff"/>${rects}</svg>`;
};
