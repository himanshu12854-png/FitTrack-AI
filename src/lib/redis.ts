import Redis from 'ioredis';

const globalForRedis = globalThis as unknown as {
  redisClient?: Redis | null;
  redisWarned?: boolean;
};

/**
 * Returns a shared `ioredis` client when `REDIS_URL` is configured, or `null`
 * if Redis is not yet configured (allowing graceful in-memory fallback).
 */
export function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    if (!globalForRedis.redisWarned) {
      globalForRedis.redisWarned = true;
      console.warn('[redis] REDIS_URL is not set; using in-memory chat buffer fallback.');
    }
    return null;
  }

  if (!globalForRedis.redisClient) {
    try {
      const parsed = new URL(url);
      if (!parsed.protocol.startsWith('redis')) {
        throw new Error('Invalid Redis protocol');
      }
      const client = new Redis(url, {
        maxRetriesPerRequest: 2,
        connectTimeout: 5000,
        lazyConnect: true,
      });

      client.on('error', (err) => {
        console.error('[redis] connection error:', err.message);
      });

      globalForRedis.redisClient = client;
    } catch (err) {
      if (!globalForRedis.redisWarned) {
        globalForRedis.redisWarned = true;
        console.warn('[redis] Invalid REDIS_URL; skipping Redis:', (err as Error).message);
      }
      globalForRedis.redisClient = null;
      return null;
    }
  }

  return globalForRedis.redisClient;
}
