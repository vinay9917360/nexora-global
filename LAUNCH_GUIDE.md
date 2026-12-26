# NexOra Global — Launch & Publishing Guide

## 1. Live Public Website (GitHub Pages) & Netlify Cleanup
- **GitHub Pages (Live Public PWA — Zero Admin Controls):** Deploy `frontend/user-app/` automatically via `.github/workflows/ci-cd.yml`.
- **Replace the Old Netlify Demo (`https://legendary-pastelito-c51d33.netlify.app/`):**
  1. Download `nexora-public-website.zip` from the latest GitHub Release and extract it.
  2. Open Netlify → tap **`+ New version`** on your existing site card → upload the extracted folder.
  3. *(Or delete it)*: **••• → Manage → Disable, move, or delete → Delete app**.

## 2. Deploy the Full-Stack Backend & Private `/admin` Panel
You have two free/low-cost options:
- **Render.com (1-Click Blueprint):** Connect your GitHub repo on [render.com](https://render.com) → **New → Blueprint** → select `render.yaml`. Fill in `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` (use a unique strong password stored in your password manager). `JWT_SECRET` is auto-generated securely.
- **Google Cloud Run / Docker:** Deploy using the included `Dockerfile` with managed PostgreSQL (`DATABASE_URL`), `JWT_SECRET`, `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` environment variables.

Once your live HTTPS API URL is ready (e.g. `https://nexora-global.onrender.com`), open the NexOra web app **Account → Cloud Server Connection**, paste the URL, and tap **Link** (or set `window.NEXORA_API_BASE` before publishing).

## 3. Android APK & Google Play Store `.aab` Release
- **Instant Phone Testing (`.apk`):** Download `NexOra-Global-v1.0.0.apk` directly from the GitHub Releases page and install on any Android device (enable *Install unknown apps* when prompted).
- **Signing `.aab` for Google Play Console:**
  Never commit your `.jks` signing keystore to Git! On your computer or via GitHub Secrets:
  ```bash
  keytool -genkey -v -keystore nexora-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias nexora
  jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 \
    -keystore nexora-release.jks app-release-unsigned.aab nexora
  ```
  Upload the signed `.aab` inside **Google Play Console** (`app.nexora.global`), add your `playstore-512.png` icon, Privacy Policy URL, Content Rating, and Data Safety declaration.

## 4. Production Upgrades (Phase 2)
When scaling beyond your first 1,000+ users, add these keys in `.env` / cloud env vars:
- **Media Storage & HLS Transcoding:** Cloudflare R2 / AWS S3 + Cloudflare Stream or Mux
- **Low-Latency Live Broadcasting:** LiveKit / Mux Live / Agora
- **Real OTP & Push Alerts:** Resend/SendGrid + Twilio/MSG91 + Firebase Cloud Messaging (FCM)
- **Live Payments:** Razorpay (India UPI/Cards) + Stripe (Global) with webhook signature verification
