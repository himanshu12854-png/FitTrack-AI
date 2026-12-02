import { createRealtime, rawSql } from '@neon/realtime/server';
import type { NeonActivityEvent } from './postgres';

function getDatabaseNameFromUrl(): string {
  const urlStr = process.env.DATABASE_URL;
  if (!urlStr) return 'neondb';
  try {
    const parsed = new URL(urlStr);
    const dbName = parsed.pathname.replace(/^\//, '');
    return dbName || 'neondb';
  } catch {
    return 'neondb';
  }
}

/**
 * Seals a read-only live query over `neon_activity_events` using `NEON_REALTIME_SECRET`.
 */
export async function sealActivityFeedQuery(limit = 10) {
  const secret = process.env.NEON_REALTIME_SECRET;
  if (!secret) {
    throw new Error('NEON_REALTIME_SECRET is not configured.');
  }

  const realtime = createRealtime({
    secret,
    db: getDatabaseNameFromUrl(),
  });

  const query = rawSql<NeonActivityEvent>(
    'SELECT id, source, detail, created_at FROM neon_activity_events ORDER BY id DESC LIMIT $1',
    [limit]
  );

  return realtime.seal({ query });
}
