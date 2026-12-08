import { getRedisClient } from './redis';

const memoryRateLimit = new Map<string, { count: number; resetAt: number }>();

/**
 * Extracts a trusted client IP address from the request.
 * Does NOT trust `x-forwarded-for` (which can be spoofed by clients).
 * Prefers Netlify's `x-nf-client-connection-ip`, then `x-real-ip`, then `'unknown'`.
 */
export function getClientIp(req: Request): string {
  const nfIp = req.headers.get('x-nf-client-connection-ip')?.trim();
  if (nfIp) return nfIp;

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

function pruneExpiredMemoryEntries(now: number): void {
  for (const [k, entry] of memoryRateLimit) {
    if (entry.resetAt <= now) {
      memoryRateLimit.delete(k);
    }
  }
}

function checkMemoryRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneExpiredMemoryEntries(now);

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

/**
 * Fixed-window rate limiter backed by Redis (`INCR` + `EXPIRE`), with an
 * automatically pruned in-memory fallback when Redis is unavailable.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const redis = getRedisClient();
  if (redis) {
    const redisKey = `rl:${key}`;
    const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
    try {
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, windowSec);
      }

      if (count > maxRequests) {
        let ttl = await redis.ttl(redisKey);
        if (ttl < 0) {
          await redis.expire(redisKey, windowSec);
          ttl = windowSec;
        }
        return { allowed: false, retryAfterSec: Math.max(1, ttl) };
      }

      return { allowed: true, retryAfterSec: 0 };
    } catch {
      // Fall back to in-memory limiter if Redis errors out
    }
  }

  return checkMemoryRateLimit(key, maxRequests, windowMs);
}
