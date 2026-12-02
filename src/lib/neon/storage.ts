import { Files } from 'files-sdk';
import { neon } from 'files-sdk/neon';

/**
 * Returns a Files SDK client bound to the branch-scoped `uploads` Neon Object Storage bucket.
 * Reads NEON_STORAGE_* environment variables (with AWS_* fallback for local `neon dev`).
 */
export function getNeonStorage(bucket = 'uploads') {
  const accessKeyId =
    process.env.NEON_STORAGE_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.NEON_STORAGE_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  const endpoint =
    process.env.NEON_STORAGE_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3;
  const region =
    process.env.NEON_STORAGE_REGION || process.env.AWS_REGION || 'us-east-1';

  if (!accessKeyId || !secretAccessKey || !endpoint) {
    throw new Error(
      'Neon Object Storage environment variables (NEON_STORAGE_ACCESS_KEY_ID, NEON_STORAGE_SECRET_ACCESS_KEY, NEON_STORAGE_ENDPOINT) are not configured.'
    );
  }

  return new Files({
    adapter: neon({
      bucket,
      accessKeyId,
      secretAccessKey,
      endpoint,
      region,
    }),
  });
}
