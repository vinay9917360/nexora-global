# NexOra Global

**100% Original Worldwide Entertainment, Creator Video, Vertical Shorts, Multi-Cam Live Sports, Social Community & Live Events Platform**

- **App Package ID:** `app.nexora.global`
- **Public Web App & Installable PWA:** Zero-download browser streaming + 1-tap Install App (`manifest.json` + Service Worker)
- **Native Android App:** Capacitor 7 wrapper with custom NexOra adaptive icons, splash screens, camera/audio permissions (`.apk` & Play Store `.aab`)
- **Backend API & Real-Time Engine:** Node.js 22 + Express + Socket.io (`backend/server.js`)
- **Database:** 31-table normalized PostgreSQL 16 schema (`database/schema.sql`) with zero-config embedded SQLite fallback (`node:sqlite`) for instant local testing
- **Isolated Admin & Super Admin Panel:** Private `/admin` console (`frontend/admin-panel/`) separated completely from the public web app & Android APK

---

## Core Pillars
1. **OTT Streaming Hub:** Original movies, web series, documentaries, and Kids Safe Mode cartoons.
2. **Multi-Camera Live Sports:** Switch live between Main Broadcast, SpiderCam Aerial, and Tactical HUD with real-time fan chat & scoreboard.
3. **Vertical Shorts & Reels:** Fast 9:16 vertical feed with tap-to-pause, audio toggle, likes, saves, and creator follows.
4. **Social Community & DMs:** 24-hour Stories, photo/caption feed with NexGuard™ badges, creator directory, and 1-on-1 Direct Messages.
5. **Live Shows & Event Organizer:** Organize concerts, comedy nights, workshops, and Watch Parties — book tickets with instant QR Event Passes.
6. **NexStudio (+ Create / Go Live):** Upload real `.mp4`/`.webm`/photo files or record live clips directly from your device camera with **NexGuard™ Originality Declaration** & SHA-256 duplicate fingerprinting.

---

## Security & Originality
- Zero pirated/copyrighted media and zero third-party competitor branding.
- **No hardcoded passwords or secrets anywhere in the codebase.** Always configure `JWT_SECRET`, `DATABASE_URL`, `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` strictly in `.env` or cloud provider environment variables.
- Passwords hashed with `bcryptjs`; OTP codes cryptographically generated & SHA-256 hashed with expiry/attempt limits.
- Built-in RFC 6238 **TOTP MFA** support for users and Admin/Super Admin accounts.
- Server-side **RBAC middleware** protecting all `/api/admin/*` and `/api/super-admin/*` routes, plus immutable `audit_logs`.

---

## Quick Start (Local Full-Stack)
```bash
cp .env.example .env
# Edit .env to set a strong JWT_SECRET, SUPER_ADMIN_EMAIL, and SUPER_ADMIN_PASSWORD
npm install
npm test      # Runs 7 integration tests (auth, OTP, MFA, RBAC, NexGuard, tickets, coupons, CMS, kill-switch, CSV, audit)
npm start     # Public App: http://localhost:8080 | Private Admin: http://localhost:8080/admin
```

Or run with PostgreSQL 16 + Redis 7 via Docker Compose:
```bash
docker compose up --build
```

## Build Android APK & Google Play AAB
```bash
cd mobile-android
npm install
npx cap sync android
cd android
./gradlew assembleDebug    # outputs app-debug.apk
./gradlew bundleRelease    # outputs app-release.aab (sign with your private .jks keystore before Play Store upload)
```

See [LAUNCH_GUIDE.md](LAUNCH_GUIDE.md) for full cloud deployment, Netlify cleanup, and Play Store signing instructions.
