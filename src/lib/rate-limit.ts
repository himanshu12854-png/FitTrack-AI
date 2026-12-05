const memoryRateLimit = new Map<string, { count: number; resetAt: number }>();

/**
 * Sliding-window rate limiter (in-memory per instance).
 * Returns `{ allowed: true }` or `{ allowed: false, retryAfterSec }`.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = memoryRateLimit.get(key);

  if (!existing || existing.resetAt <= now) {
    memoryRateLimit.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}
