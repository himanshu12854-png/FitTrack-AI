import { createNeonAuth } from '@neon/auth/next/server';

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let cachedAuth: NeonAuthInstance | null = null;

/**
 * Returns the lazily initialized Neon Auth server instance.
 */
export function getNeonAuth(): NeonAuthInstance {
  if (!cachedAuth) {
    cachedAuth = createNeonAuth({
      baseUrl: process.env.NEON_AUTH_BASE_URL!,
      cookies: {
        secret: process.env.NEON_AUTH_COOKIE_SECRET!,
      },
    });
  }
  return cachedAuth;
}
