import { Files } from 'files-sdk';
import { neon } from 'files-sdk/neon';

/**
 * Returns a Files SDK client bound to the branch-scoped `uploads` Neon Object Storage bucket.
 * Reads AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, and AWS_REGION automatically.
 */
export function getNeonStorage(bucket = 'uploads') {
  if (
    !process.env.AWS_ACCESS_KEY_ID ||
    !process.env.AWS_SECRET_ACCESS_KEY ||
    !process.env.AWS_ENDPOINT_URL_S3
  ) {
    throw new Error('Neon Object Storage AWS_* environment variables are not configured.');
  }

  return new Files({
    adapter: neon({ bucket }),
  });
}
