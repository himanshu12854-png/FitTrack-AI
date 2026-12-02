import { Pool } from 'pg';

const globalForPg = globalThis as unknown as {
  neonPgPool?: Pool;
  chatSchemaPromise?: Promise<void>;
  chatSchemaVersion?: number;
};
const CHAT_SCHEMA_VERSION = 2;

/**
 * Pooled Lakebase Postgres client for Next.js server routes (`DATABASE_URL`).
 */
export function getNeonPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }

  if (!globalForPg.neonPgPool) {
    globalForPg.neonPgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });
  }

  return globalForPg.neonPgPool;
}

/**
 * Ensures the `neon_activity_events` table exists using the direct (unpooled)
 * connection string, with a primary key and no RLS for Neon Realtime compatibility.
 */
export async function ensureNeonSchema(): Promise<void> {
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED / DATABASE_URL is not configured.');
  }

  const clientPool = new Pool({ connectionString, max: 1 });
  try {
    await clientPool.query(`
      CREATE TABLE IF NOT EXISTS neon_activity_events (
        id SERIAL PRIMARY KEY,
        source TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } finally {
    await clientPool.end();
  }
}

export interface NeonActivityEvent {
  id: number;
  source: string;
  detail: string;
  created_at: string;
}

/**
 * Ensures the Postgres user-to-user chat tables (`peer_chat_rooms` and
 * `peer_chat_messages`) exist. Cached on `globalThis` so DDL runs at most once.
 */
export async function ensureChatSchema(): Promise<void> {
  if (!globalForPg.chatSchemaPromise || globalForPg.chatSchemaVersion !== CHAT_SCHEMA_VERSION) {
    const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL_UNPOOLED / DATABASE_URL is not configured.');
    }

    globalForPg.chatSchemaVersion = CHAT_SCHEMA_VERSION;
    globalForPg.chatSchemaPromise = (async () => {
      const clientPool = new Pool({ connectionString, max: 1 });
      try {
        await clientPool.query(`
          CREATE TABLE IF NOT EXISTS peer_chat_rooms (
            id TEXT PRIMARY KEY,
            user_a TEXT NOT NULL,
            user_b TEXT NOT NULL,
            last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_peer_chat_rooms_user_a
            ON peer_chat_rooms (user_a, last_message_at DESC);

          CREATE INDEX IF NOT EXISTS idx_peer_chat_rooms_user_b
            ON peer_chat_rooms (user_b, last_message_at DESC);

          CREATE TABLE IF NOT EXISTS peer_chat_messages (
            id TEXT PRIMARY KEY,
            room_id TEXT NOT NULL REFERENCES peer_chat_rooms(id) ON DELETE CASCADE,
            sender_id TEXT NOT NULL,
            sender_name TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_peer_chat_messages_room_created
            ON peer_chat_messages (room_id, created_at ASC);

          CREATE TABLE IF NOT EXISTS peer_chat_reads (
            room_id TEXT NOT NULL REFERENCES peer_chat_rooms(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL,
            last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (room_id, user_id)
          );

          CREATE TABLE IF NOT EXISTS blocked_users (
            blocker_id TEXT NOT NULL,
            blocked_id TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (blocker_id, blocked_id)
          );

          CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked
            ON blocked_users (blocked_id);

          CREATE TABLE IF NOT EXISTS chat_communities (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL,
            last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_chat_communities_last_message
            ON chat_communities (last_message_at DESC);

          CREATE TABLE IF NOT EXISTS chat_community_members (
            community_id TEXT NOT NULL REFERENCES chat_communities(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'member',
            joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (community_id, user_id)
          );

          CREATE INDEX IF NOT EXISTS idx_chat_community_members_user
            ON chat_community_members (user_id);

          CREATE TABLE IF NOT EXISTS chat_community_messages (
            id TEXT PRIMARY KEY,
            community_id TEXT NOT NULL REFERENCES chat_communities(id) ON DELETE CASCADE,
            sender_id TEXT NOT NULL,
            sender_name TEXT NOT NULL,
            sender_username TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_chat_community_messages_comm_created
            ON chat_community_messages (community_id, created_at ASC);
        `);
      } catch (err) {
        globalForPg.chatSchemaPromise = undefined;
        throw err;
      } finally {
        await clientPool.end();
      }
    })();
  }

  return globalForPg.chatSchemaPromise;
}
