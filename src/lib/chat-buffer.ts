import crypto from 'crypto';
import { ensureChatSchema, getNeonPool } from '@/lib/neon/postgres';
import { getRedisClient } from '@/lib/redis';

export const CHAT_FLUSH_DELAY_MS = 8_000; // 8 seconds in Redis before batch-flushing to Postgres
const PENDING_TTL_SEC = 60 * 60;
const VERSION_TTL_SEC = 60 * 60 * 24;
const CHAT_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_COOLDOWN_MS = 60_000;

export interface PeerChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
  createdAt: string;
}

export interface PeerRoomMeta {
  id: string;
  userA: string;
  userB: string;
  lastMessageAt: string;
  createdAt: string;
}

const globalForPeerChat = globalThis as unknown as {
  peerChatFlushing?: Set<string>;
  lastPeerCleanupAt?: number;
};

async function cleanupExpiredPeerChats(): Promise<void> {
  const now = Date.now();
  if (
    globalForPeerChat.lastPeerCleanupAt &&
    now - globalForPeerChat.lastPeerCleanupAt < CLEANUP_COOLDOWN_MS
  ) {
    return;
  }
  globalForPeerChat.lastPeerCleanupAt = now;
  try {
    await ensureChatSchema();
    const pool = getNeonPool();
    await pool.query(
      `DELETE FROM peer_chat_messages WHERE created_at < NOW() - INTERVAL '24 hours'`
    );
    await pool.query(
      `DELETE FROM peer_chat_rooms WHERE last_message_at < NOW() - INTERVAL '24 hours'`
    );
  } catch (err) {
    console.error('[peer-chat] 24h cleanup error:', err);
  }
}

function getFlushingSet(): Set<string> {
  if (!globalForPeerChat.peerChatFlushing) {
    globalForPeerChat.peerChatFlushing = new Set();
  }
  return globalForPeerChat.peerChatFlushing;
}

const keys = {
  meta: (roomId: string) => `peer:room:${roomId}:meta`,
  pending: (roomId: string) => `peer:room:${roomId}:pending`,
  flushAt: (roomId: string) => `peer:room:${roomId}:flush_at`,
  version: (roomId: string) => `peer:room:${roomId}:ver`,
  pendingIndex: 'peer:pending:index',
};

export function getPeerRoomId(userId1: string, userId2: string): {
  roomId: string;
  userA: string;
  userB: string;
} {
  const [userA, userB] = [userId1, userId2].sort();
  return { roomId: `${userA}__${userB}`, userA, userB };
}

function mergeMessages(
  base: PeerChatMessage[],
  extra: PeerChatMessage[]
): PeerChatMessage[] {
  const byId = new Map<string, PeerChatMessage>();
  for (const msg of base) byId.set(msg.id, msg);
  for (const msg of extra) byId.set(msg.id, msg);
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

async function readPendingMessages(roomId: string): Promise<PeerChatMessage[]> {
  const redis = getRedisClient();
  if (!redis) return [];
  try {
    const raw = await redis.lrange(keys.pending(roomId), 0, -1);
    return raw.map((item) => JSON.parse(item) as PeerChatMessage);
  } catch (err) {
    console.error('[peer-chat] readPendingMessages failed:', err);
    return [];
  }
}

async function readRoomMeta(roomId: string): Promise<PeerRoomMeta | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(keys.meta(roomId));
    if (raw) return JSON.parse(raw) as PeerRoomMeta;
  } catch (err) {
    console.error('[peer-chat] readRoomMeta failed:', err);
  }
  return null;
}

export async function getPeerRoomVersion(roomId: string): Promise<number | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(keys.version(roomId));
    return raw ? Number(raw) : 0;
  } catch {
    return null;
  }
}

/**
 * Direct Postgres fallback insert used when Redis is unavailable.
 */
async function directInsertPeerMessage(
  meta: PeerRoomMeta,
  message: PeerChatMessage
): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO peer_chat_rooms (id, user_a, user_b, last_message_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, NOW())
       ON CONFLICT (id) DO UPDATE SET
         last_message_at = GREATEST(peer_chat_rooms.last_message_at, EXCLUDED.last_message_at),
         updated_at = NOW()`,
      [meta.id, meta.userA, meta.userB, message.createdAt, meta.createdAt]
    );
    await client.query(
      `INSERT INTO peer_chat_messages (id, room_id, sender_id, sender_name, content, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [
        message.id,
        message.roomId,
        message.senderId,
        message.senderName,
        message.content,
        message.createdAt,
      ]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Drains pending messages for `roomId` from Redis and batch-inserts them into
 * Neon Postgres in a single transaction. Deletes ONLY committed messages from
 * Redis AFTER COMMIT so crashes never lose messages.
 */
export async function flushPeerRoomToPostgres(roomId: string): Promise<number> {
  const flushing = getFlushingSet();
  if (flushing.has(roomId)) return 0;
  flushing.add(roomId);

  try {
    const redis = getRedisClient();
    if (!redis) return 0;

    // 1. Read pending batch WITHOUT deleting from Redis yet
    const rawList = await redis.lrange(keys.pending(roomId), 0, -1);
    if (rawList.length === 0) {
      await redis.multi()
        .del(keys.flushAt(roomId))
        .srem(keys.pendingIndex, roomId)
        .exec()
        .catch(() => {});
      return 0;
    }

    const batch = rawList.map((item) => JSON.parse(item) as PeerChatMessage);
    let meta = await readRoomMeta(roomId);
    if (!meta) {
      const [userA, userB] = roomId.split('__');
      meta = {
        id: roomId,
        userA: userA || batch[0].senderId,
        userB: userB || batch[0].senderId,
        lastMessageAt: batch[batch.length - 1].createdAt,
        createdAt: batch[0].createdAt,
      };
    }

    // 2. Batch-insert into Postgres in one transaction
    await ensureChatSchema();
    const pool = getNeonPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const latestAt = batch[batch.length - 1].createdAt;
      await client.query(
        `INSERT INTO peer_chat_rooms (id, user_a, user_b, last_message_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, NOW())
         ON CONFLICT (id) DO UPDATE SET
           last_message_at = GREATEST(peer_chat_rooms.last_message_at, EXCLUDED.last_message_at),
           updated_at = NOW()`,
        [meta.id, meta.userA, meta.userB, latestAt, meta.createdAt]
      );

      await client.query(
        `INSERT INTO peer_chat_messages (id, room_id, sender_id, sender_name, content, created_at)
         SELECT * FROM UNNEST(
           $1::text[],
           $2::text[],
           $3::text[],
           $4::text[],
           $5::text[],
           $6::timestamptz[]
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          batch.map((m) => m.id),
          batch.map((m) => m.roomId),
          batch.map((m) => m.senderId),
          batch.map((m) => m.senderName),
          batch.map((m) => m.content),
          batch.map((m) => m.createdAt),
        ]
      );

      await client.query('COMMIT');
    } catch (dbErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw dbErr;
    } finally {
      client.release();
    }

    // 3. ONLY AFTER COMMIT: trim the exact committed head slice from Redis
    // Any concurrent messages RPUSHed during the transaction remain untouched.
    await redis.ltrim(keys.pending(roomId), batch.length, -1);
    const remaining = await redis.llen(keys.pending(roomId));
    if (remaining === 0) {
      await redis.multi()
        .del(keys.flushAt(roomId))
        .srem(keys.pendingIndex, roomId)
        .exec();
    } else {
      await redis.set(
        keys.flushAt(roomId),
        String(Date.now() + CHAT_FLUSH_DELAY_MS),
        'EX',
        PENDING_TTL_SEC
      );
    }

    return batch.length;
  } finally {
    flushing.delete(roomId);
  }
}

export interface PeerRoomSummary {
  roomId: string;
  peerId: string;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
}

export async function flushDuePeerRooms(targetRoomId?: string): Promise<{
  flushedRooms: number;
  flushedMessages: number;
}> {
  void cleanupExpiredPeerChats();
  const redis = getRedisClient();
  if (!redis) return { flushedRooms: 0, flushedMessages: 0 };

  const now = Date.now();
  const dueIds: string[] = [];

  try {
    if (targetRoomId) {
      const rawFlushAt = await redis.get(keys.flushAt(targetRoomId));
      if (rawFlushAt && Number(rawFlushAt) <= now) {
        dueIds.push(targetRoomId);
      }
    } else {
      const indexedIds = await redis.smembers(keys.pendingIndex);
      if (indexedIds.length > 0) {
        const flushTimes = await redis.mget(indexedIds.map((id) => keys.flushAt(id)));
        indexedIds.forEach((id, idx) => {
          const flushAt = Number(flushTimes[idx] || 0);
          if (!flushAt || flushAt <= now) dueIds.push(id);
        });
      }
    }
  } catch (err) {
    console.error('[peer-chat] flushDuePeerRooms index check failed:', err);
    return { flushedRooms: 0, flushedMessages: 0 };
  }

  if (dueIds.length === 0) {
    return { flushedRooms: 0, flushedMessages: 0 };
  }

  const results = await Promise.allSettled(
    dueIds.map((id) => flushPeerRoomToPostgres(id))
  );
  let flushedMessages = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      flushedMessages += r.value;
    } else {
      console.error('[peer-chat] flushPeerRoomToPostgres failed:', r.reason);
    }
  }
  return { flushedRooms: dueIds.length, flushedMessages };
}

/**
 * Marks a room as read up to NOW() for `userId`.
 */
export async function markPeerRoomRead(roomId: string, userId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `INSERT INTO peer_chat_reads (room_id, user_id, last_read_at)
     SELECT id, $2, NOW() FROM peer_chat_rooms WHERE id = $1
     ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = NOW()`,
    [roomId, userId]
  );
}

/**
 * Returns room summaries (last message, timestamp, unread count) for `userId`,
 * merging Neon Postgres with any pending Redis messages.
 */
export async function getPeerRoomSummariesForUser(
  userId: string
): Promise<Map<string, PeerRoomSummary>> {
  await ensureChatSchema();
  const pool = getNeonPool();

  const res = await pool.query<{
    room_id: string;
    peer_id: string;
    last_message: string | null;
    last_message_at: Date;
    unread_count: number;
  }>(
    `SELECT
       r.id AS room_id,
       CASE WHEN r.user_a = $1 THEN r.user_b ELSE r.user_a END AS peer_id,
       lm.content AS last_message,
       r.last_message_at,
       (
         SELECT COUNT(*)::int
         FROM peer_chat_messages m
         LEFT JOIN peer_chat_reads rd
           ON rd.room_id = r.id AND rd.user_id = $1
         WHERE m.room_id = r.id
           AND m.sender_id <> $1
           AND (rd.last_read_at IS NULL OR m.created_at > rd.last_read_at)
       ) AS unread_count
     FROM peer_chat_rooms r
     LEFT JOIN LATERAL (
       SELECT content
       FROM peer_chat_messages
       WHERE room_id = r.id
       ORDER BY created_at DESC
       LIMIT 1
     ) lm ON TRUE
     WHERE r.user_a = $1 OR r.user_b = $1`,
    [userId]
  );

  const byPeerId = new Map<string, PeerRoomSummary>();
  for (const row of res.rows) {
    byPeerId.set(row.peer_id, {
      roomId: row.room_id,
      peerId: row.peer_id,
      lastMessage: row.last_message || '',
      lastMessageAt: new Date(row.last_message_at).toISOString(),
      unreadCount: row.unread_count || 0,
    });
  }

  // Merge any pending Redis messages not yet flushed to Postgres
  const redis = getRedisClient();
  if (redis) {
    try {
      const pendingRoomIds = await redis.smembers(keys.pendingIndex);
      for (const roomId of pendingRoomIds) {
        const [a, b] = roomId.split('__');
        if (a !== userId && b !== userId) continue;
        const peerId = a === userId ? b : a;
        if (!peerId) continue;

        const pending = await readPendingMessages(roomId);
        if (pending.length === 0) continue;

        const latest = pending[pending.length - 1];
        const incomingPending = pending.filter((m) => m.senderId !== userId).length;
        const existing = byPeerId.get(peerId);

        byPeerId.set(peerId, {
          roomId,
          peerId,
          lastMessage: latest.content,
          lastMessageAt: latest.createdAt,
          unreadCount: (existing?.unreadCount || 0) + incomingPending,
        });
      }
    } catch (err) {
      console.error('[peer-chat] merge pending summaries failed:', err);
    }
  }

  return byPeerId;
}

/**
 * Reads chat messages for a peer room, using Redis version check to skip Postgres
 * when unchanged, and `?since=<ISO timestamp>` to fetch only newer messages.
 */
export async function getPeerRoomMessages(
  roomId: string,
  options: { since?: string | null; clientVersion?: number | null } = {}
): Promise<{
  unchanged: boolean;
  version: number;
  messages: PeerChatMessage[];
  pendingCount: number;
}> {
  const redisVersion = await getPeerRoomVersion(roomId);

  // Cheap check path: if Redis version is known and matches clientVersion, skip Postgres
  if (
    redisVersion !== null &&
    redisVersion > 0 &&
    options.clientVersion !== null &&
    options.clientVersion !== undefined &&
    options.clientVersion === redisVersion
  ) {
    return {
      unchanged: true,
      version: redisVersion,
      messages: [],
      pendingCount: 0,
    };
  }

  const pendingAll = (await readPendingMessages(roomId)).filter(
    (m) => Date.now() - Date.parse(m.createdAt) < CHAT_RETENTION_MS
  );
  const sinceIso = options.since && !Number.isNaN(Date.parse(options.since))
    ? new Date(options.since).toISOString()
    : null;

  const pendingFiltered = sinceIso
    ? pendingAll.filter((m) => m.createdAt > sinceIso)
    : pendingAll;

  await ensureChatSchema();
  const pool = getNeonPool();

  const dbRes = sinceIso
    ? await pool.query<{
        id: string;
        room_id: string;
        sender_id: string;
        sender_name: string;
        content: string;
        created_at: Date;
      }>(
        `SELECT id, room_id, sender_id, sender_name, content, created_at
         FROM peer_chat_messages
         WHERE room_id = $1
           AND created_at > $2::timestamptz
           AND created_at >= NOW() - INTERVAL '24 hours'
         ORDER BY created_at ASC
         LIMIT 200`,
        [roomId, sinceIso]
      )
    : await pool.query<{
        id: string;
        room_id: string;
        sender_id: string;
        sender_name: string;
        content: string;
        created_at: Date;
      }>(
        `SELECT id, room_id, sender_id, sender_name, content, created_at
         FROM peer_chat_messages
         WHERE room_id = $1
           AND created_at >= NOW() - INTERVAL '24 hours'
         ORDER BY created_at ASC
         LIMIT 200`,
        [roomId]
      );

  const dbMessages: PeerChatMessage[] = dbRes.rows.map((row) => ({
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    content: row.content,
    createdAt: new Date(row.created_at).toISOString(),
  }));

  const merged = mergeMessages(dbMessages, pendingFiltered);

  return {
    unchanged: false,
    version: redisVersion ?? 0,
    messages: merged,
    pendingCount: pendingAll.length,
  };
}

/**
 * Buffers a new user-to-user message in Redis first (~8s batch flush to Postgres),
 * incrementing the per-room version counter. Falls back to direct Postgres insert
 * if Redis is unavailable so no message is ever lost.
 */
export async function sendPeerMessage(params: {
  id?: string;
  userA: string;
  userB: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
}): Promise<{ message: PeerChatMessage; version: number }> {
  // HOOK: Content moderation / profanity filter can run here before buffering.
  const nowIso = new Date().toISOString();
  const message: PeerChatMessage = {
    id: params.id || crypto.randomUUID(),
    roomId: params.roomId,
    senderId: params.senderId,
    senderName: params.senderName,
    content: params.content,
    createdAt: nowIso,
  };

  const meta: PeerRoomMeta = {
    id: params.roomId,
    userA: params.userA,
    userB: params.userB,
    lastMessageAt: nowIso,
    createdAt: nowIso,
  };

  const redis = getRedisClient();
  if (redis) {
    try {
      const tx = redis.multi();
      tx.rpush(keys.pending(params.roomId), JSON.stringify(message));
      tx.expire(keys.pending(params.roomId), PENDING_TTL_SEC);
      tx.set(keys.meta(params.roomId), JSON.stringify(meta), 'EX', PENDING_TTL_SEC);
      tx.set(
        keys.flushAt(params.roomId),
        String(Date.now() + CHAT_FLUSH_DELAY_MS),
        'EX',
        PENDING_TTL_SEC,
        'NX'
      );
      tx.sadd(keys.pendingIndex, params.roomId);
      tx.incr(keys.version(params.roomId));
      tx.expire(keys.version(params.roomId), VERSION_TTL_SEC);
      const results = await tx.exec();
      const version = Number(results?.[5]?.[1] || 1);
      return { message, version };
    } catch (redisErr) {
      console.error('[peer-chat] Redis send failed, falling back to Postgres:', redisErr);
    }
  }

  await directInsertPeerMessage(meta, message);
  return { message, version: 0 };
}
