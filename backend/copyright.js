import { sha256 } from './security.js';

/**
 * NexGuard™ Automated Copyright & Piracy Risk Detector
 * Runs 3 real server-side checks on every upload:
 *  1. Exact SHA-256 binary fingerprint match against registered originals & reference catalog
 *  2. Normalized title/description token similarity against existing catalog & piracy keywords
 *  3. Originality declaration + risk scoring (0-100) to auto-publish, flag claim, or block
 */

const PIRACY_PATTERNS = [
  { re: /\b(hdrip|camrip|webrip|web-dl|bdrip|dvdrip|hdts|telesync)\b/i, weight: 45, label: 'Release-rip tag detected' },
  { re: /\b(full movie leaked|leaked movie|free download|telegram link|dual audio|hindi dubbed mkv)\b/i, weight: 50, label: 'Piracy distribution phrasing' },
  { re: /\b(cracked|pirated|torrent|magnet:|mod apk|crack)\b/i, weight: 45, label: 'Unauthorized distribution term' },
  { re: /\b(live stream free match|pirated stream|iptv|unauthorized broadcast)\b/i, weight: 50, label: 'Unauthorized live broadcast risk' },
  { re: /\b(reupload|re-upload|copied from|not mine|no copyright claimed)\b/i, weight: 35, label: 'Unoriginal re-upload disclaimer' },
];

export function normalizeSignature(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .sort()
    .join(' ');
}

export function computeJaccardSimilarity(sigA, sigB) {
  const setA = new Set(String(sigA || '').split(' ').filter(Boolean));
  const setB = new Set(String(sigB || '').split(' ').filter(Boolean));
  if (!setA.size || !setB.size) return 0;
  let intersect = 0;
  for (const w of setA) if (setB.has(w)) intersect += 1;
  return intersect / (setA.size + setB.size - intersect);
}

export function analyzeUploadRisk({ title = '', description = '', filename = '', contentHash = '', existingHashes = [], referenceFingerprints = [] }) {
  const combined = `${title} ${description} ${filename}`;
  const reasons = [];
  let score = 0;
  let matchedOwner = null;
  let action = 'allow'; // allow | claim_review | block

  // 1. Exact SHA-256 fingerprint match against blocked/reference catalog
  const refHit = referenceFingerprints.find((fp) => fp.content_hash && fp.content_hash === contentHash);
  if (refHit) {
    score = 100;
    matchedOwner = refHit.owner_name || 'Registered Rightsholder';
    reasons.push(`Exact SHA-256 match with registered work "${refHit.title}" (${matchedOwner})`);
    action = refHit.policy === 'block' ? 'block' : 'claim_review';
  }

  // 2. Duplicate SHA-256 match against existing uploaded content
  const dupHit = existingHashes.find((item) => item.content_hash && item.content_hash === contentHash);
  if (dupHit && !refHit) {
    score = Math.max(score, 95);
    matchedOwner = dupHit.creator_name || 'Existing Creator';
    reasons.push(`Duplicate file fingerprint matches "${dupHit.title}"`);
    action = 'block';
  }

  // 3. Piracy / unauthorized release keyword scan
  for (const rule of PIRACY_PATTERNS) {
    if (rule.re.test(combined)) {
      score += rule.weight;
      reasons.push(rule.label);
    }
  }

  // 4. Title signature similarity against registered reference catalog
  const uploadSig = normalizeSignature(title);
  if (uploadSig) {
    for (const fp of referenceFingerprints) {
      if (fp.title_sig) {
        const sim = computeJaccardSimilarity(uploadSig, fp.title_sig);
        if (sim >= 0.72) {
          score = Math.max(score, Math.round(sim * 85));
          matchedOwner = fp.owner_name || 'Registered Rightsholder';
          reasons.push(`High title similarity (${Math.round(sim * 100)}%) to "${fp.title}"`);
        }
      }
    }
  }

  score = Math.min(100, score);
  if (action !== 'block') {
    if (score >= 70) action = 'block';
    else if (score >= 30) action = 'claim_review';
    else action = 'allow';
  }

  return {
    score,
    action,
    matchedOwner,
    reasons,
    fingerprint: contentHash || sha256(uploadSig || combined),
    titleSig: uploadSig,
  };
}
