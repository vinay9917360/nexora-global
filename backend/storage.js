import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * NexOra Cloud Media Storage Adapter
 * Supports local persistent disk storage by default and S3-compatible object storage
 * (Cloudflare R2, AWS S3, Backblaze B2, MinIO) via AWS Signature V4 when env vars are set.
 */
export function getStorageConfig() {
  const driver = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
  const hasS3 = Boolean(
    process.env.S3_BUCKET &&
    process.env.S3_ENDPOINT &&
    process.env.S3_ACCESS_KEY &&
    process.env.S3_SECRET_KEY
  );
  return {
    driver: driver === 's3' && hasS3 ? 's3' : 'local',
    bucket: process.env.S3_BUCKET || '',
    endpoint: (process.env.S3_ENDPOINT || '').replace(/\/$/, ''),
    cdnBase: (process.env.CDN_BASE_URL || '').replace(/\/$/, ''),
  };
}

function hmac(key, data, encoding) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest(encoding);
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function uploadToS3Compatible(localFilePath, objectKey, contentType) {
  const bucket = process.env.S3_BUCKET;
  const endpoint = process.env.S3_ENDPOINT.replace(/\/$/, '');
  const accessKey = process.env.S3_ACCESS_KEY;
  const secretKey = process.env.S3_SECRET_KEY;
  const region = process.env.S3_REGION || 'auto';
  const body = fs.readFileSync(localFilePath);
  const payloadHash = sha256Hex(body);

  const url = new URL(`${endpoint}/${bucket}/${objectKey}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const canonicalHeaders = `content-type:${contentType}\nhost:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['PUT', url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(url.toString(), {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authorization,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Cloud storage upload failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const cdn = (process.env.CDN_BASE_URL || '').replace(/\/$/, '');
  return cdn ? `${cdn}/${objectKey}` : `${endpoint}/${bucket}/${objectKey}`;
}

export async function storeUploadedFile(file) {
  const cfg = getStorageConfig();
  if (cfg.driver === 's3') {
    const objectKey = `nexora-uploads/${new Date().getUTCFullYear()}/${path.basename(file.filename)}`;
    const publicUrl = await uploadToS3Compatible(file.path, objectKey, file.mimetype);
    // Remove local temp copy after successful cloud upload
    try { fs.unlinkSync(file.path); } catch { /* ignore */ }
    return { url: publicUrl, storage: 'cloud_s3', objectKey };
  }
  return {
    url: `/uploads/${path.basename(file.filename)}`,
    storage: 'server_disk',
    objectKey: path.basename(file.filename),
  };
}
