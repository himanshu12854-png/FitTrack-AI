import crypto from 'crypto';
import { ensureChatSchema, getNeonPool } from '@/lib/neon/postgres';
import { getRedisClient } from '@/lib/redis';

export const CHAT_FLUSH_DELAY_MS = 8_000; // 8 seconds in Redis before batch-flushing to Postgres
const MAX_PENDING_BATCH = 50;
const LIVE_CACHE_TTL_SEC = 60 * 60 * 24;
const PENDING_TTL_SEC = 60 * 60;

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

interface MemoryPeerState {
  meta: Map<string, PeerRoomMeta>;
  live: Map<string, PeerChatMessage[]>;
  pending: Map<string, PeerChatMessage[]>;
  flushAt: Map<string, number>;
  timers: Map<string, ReturnType<typeof setTimeout>>;
  flushing: Set<string>;
}

const globalForPeerChat = globalThis as unknown as {
  peerChatState?: MemoryPeerState;
};

function getState(): MemoryPeerState {
  if (!globalForPeerChat.peerChatState) {
    globalForPeerChat.peerChatState = {
      meta: new Map(),
      live: new Map(),
      pending: new Map(),
      flushAt: new Map(),
      timers: new Map(),
      flushing: new Set(),
    };
  }
  return globalForPeerChat.peerChatState;
}

const keys = {
  meta: (roomId: string) => `peer:room:${roomId}:meta`,
  live: (roomId: string) => `peer:room:${roomId}:live`,
  pending: (roomId: string) => `peer:room:${roomId}:pending`,
  flushAt: (roomId: string) => `peer:room:${roomId}:flush_at`,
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
  if (redis) {
    try {
      const raw = await redis.lrange(keys.pending(roomId), 0, -1);
      return raw.map((item) => JSON.parse(item) as PeerChatMessage);
    } catch {
      // Fall back to memory
    }
  }
  return [...(getState().pending.get(roomId) || [])];
}

async function readRoomMeta(roomId: string): Promise<PeerRoomMeta | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get(keys.meta(roomId));
      if (raw) return JSON.parse(raw) as PeerRoomMeta;
    } catch {
      // Fall back
    }
  }
  return getState().meta.get(roomId) || null;
}

function scheduleRoomFlush(roomId: string, delayMs = CHAT_FLUSH_DELAY_MS): void {
  const state = getState();
  if (state.timers.has(roomId)) return;

  const timer = setTimeout(() => {
    state.timers.delete(roomId);
    void flushPeerRoomToPostgres(roomId).catch((err) => {
      console.error('[peer-chat] scheduled flush failed:', err);
    });
  }, delayMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  state.timers.set(roomId, timer);
}

async function requeueMessages(roomId: string, messages: PeerChatMessage[]): Promise<void> {
  if (messages.length === 0) return;
  const redis = getRedisClient();
  if (redis) {
    try {
      const tx = redis.multi();
      for (const msg of messages) {
        tx.rpush(keys.pending(roomId), JSON.stringify(msg));
      }
      tx.expire(keys.pending(roomId), PENDING_TTL_SEC);
      tx.set(keys.flushAt(roomId), String(Date.now() + CHAT_FLUSH_DELAY_MS), 'EX', PENDING_TTL_SEC);
      tx.sadd(keys.pendingIndex, roomId);
      await tx.exec();
      scheduleRoomFlush(roomId);
      return;
    } catch {
      // Fall back to memory
    }
  }

  const state = getState();
  const existing = state.pending.get(roomId) || [];
  state.pending.set(roomId, [...messages, ...existing]);
  state.flushAt.set(roomId, Date.now() + CHAT_FLUSH_DELAY_MS);
  scheduleRoomFlush(roomId);
}

/**
 * Drains pending messages for `roomId` from Redis and batch-inserts them into
 * Neon Postgres in a single transaction.
 */
export async function flushPeerRoomToPostgres(roomId: string): Promise<number> {
  const state = getState();
  if (state.flushing.has(roomId)) return 0;
  state.flushing.add(roomId);

  let drained: PeerChatMessage[] = [];
  let meta: PeerRoomMeta | null = null;

  try {
    const redis = getRedisClient();

    if (redis) {
      try {
        const tx = redis.multi();
        tx.lrange(keys.pending(roomId), 0, -1);
        tx.del(keys.pending(roomId));
        tx.del(keys.flushAt(roomId));
        tx.srem(keys.pendingIndex, roomId);
        const results = await tx.exec();
        const rawList = (results?.[0]?.[1] as string[] | undefined) || [];
        drained = rawList.map((item) => JSON.parse(item) as PeerChatMessage);
        meta = await readRoomMeta(roomId);
      } catch {
        // Fallback to memory
      }
    }

    if (drained.length === 0) {
      const memPending = state.pending.get(roomId);
      if (memPending && memPending.length > 0) {
        drained = memPending.splice(0, memPending.length);
        state.pending.delete(roomId);
        state.flushAt.delete(roomId);
        meta = meta || state.meta.get(roomId) || null;
      }
    }

    if (drained.length === 0) return 0;

    if (!meta) {
      const [userA, userB] = roomId.split('__');
      meta = {
        id: roomId,
        userA: userA || drained[0].senderId,
        userB: userB || drained[0].senderId,
        lastMessageAt: drained[drained.length - 1].createdAt,
        createdAt: drained[0].createdAt,
      };
    }

    await ensureChatSchema();
    const pool = getNeonPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const latestAt = drained[drained.length - 1].createdAt;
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
          drained.map((m) => m.id),
          drained.map((m) => m.roomId),
          drained.map((m) => m.senderId),
          drained.map((m) => m.senderName),
          drained.map((m) => m.content),
          drained.map((m) => m.createdAt),
        ]
      );

      await client.query('COMMIT');
      return drained.length;
    } catch (dbErr) {
      await client.query('ROLLBACK').catch(() => {});
      await requeueMessages(roomId, drained);
      throw dbErr;
    } finally {
      client.release();
    }
  } finally {
    state.flushing.delete(roomId);
  }
}

export interface PeerRoomSummary {
  roomId: string;
  peerId: string;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
}

export async function flushDuePeerRooms(): Promise<{
  flushedRooms: number;
  flushedMessages: number;
}> {
  const now = Date.now();
  const dueIds = new Set<string>();
  const redis = getRedisClient();

  if (redis) {
    try {
      const indexedIds = await redis.smembers(keys.pendingIndex);
      if (indexedIds.length > 0) {
        const flushTimes = await redis.mget(indexedIds.map((id) => keys.flushAt(id)));
        indexedIds.forEach((id, idx) => {
          const flushAt = Number(flushTimes[idx] || 0);
          if (!flushAt || flushAt <= now) dueIds.add(id);
        });
      }
    } catch {
      // Ignore
    }
  }

  for (const [id, flushAt] of getState().flushAt.entries()) {
    if (flushAt <= now) dueIds.add(id);
  }

  if (dueIds.size === 0) {
    return { flushedRooms: 0, flushedMessages: 0 };
  }

  const results = await Promise.allSettled(
    Array.from(dueIds).map((id) => flushPeerRoomToPostgres(id))
  );
  let flushedMessages = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') flushedMessages += r.value;
  }
  return { flushedRooms: dueIds.size, flushedMessages };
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
 * merging Neon Postgres with any live/pending Redis messages.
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
  const pendingRoomIds = new Set<string>();
  if (redis) {
    try {
      const ids = await redis.smembers(keys.pendingIndex);
      ids.forEach((id) => pendingRoomIds.add(id));
    } catch {
      // Ignore
    }
  }
  for (const id of getState().pending.keys()) {
    pendingRoomIds.add(id);
  }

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

  return byPeerId;
}

/**
 * Reads chat messages for a peer room from Neon Postgres (merging any pending queue).
 */
export async function getPeerRoomMessages(roomId: string): Promise<{
  messages: PeerChatMessage[];
  pendingCount: number;
}> {
  const pending = await readPendingMessages(roomId);

  await ensureChatSchema();
  const pool = getNeonPool();
  const dbRes = await pool.query<{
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

  const merged = mergeMessages(dbMessages, pending);

  return { messages: merged, pendingCount: pending.length };
}

/**
 * Persists a new user-to-user message directly to Neon Postgres and updates the
 * live cache if available.
 */
export async function sendPeerMessage(params: {
  userA: string;
  userB: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
}): Promise<PeerChatMessage> {
  await ensureChatSchema();
  const pool = getNeonPool();

  const nowIso = new Date().toISOString();
  const message: PeerChatMessage = {
    id: crypto.randomUUID(),
    roomId: params.roomId,
    senderId: params.senderId,
    senderName: params.senderName,
    content: params.content,
    createdAt: nowIso,
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO peer_chat_rooms (id, user_a, user_b, last_message_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4::timestamptz, $4::timestamptz, NOW())
       ON CONFLICT (id) DO UPDATE SET
         last_message_at = GREATEST(peer_chat_rooms.last_message_at, EXCLUDED.last_message_at),
         updated_at = NOW()`,
      [params.roomId, params.userA, params.userB, nowIso]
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

  // Update live cache if Redis or memory cache exists
  const redis = getRedisClient();
  if (redis) {
    try {
      const rawLive = await redis.get(keys.live(params.roomId));
      const existing = rawLive ? (JSON.parse(rawLive) as PeerChatMessage[]) : [];
      const updated = mergeMessages(existing, [message]).slice(-200);
      await redis.set(keys.live(params.roomId), JSON.stringify(updated), 'EX', LIVE_CACHE_TTL_SEC);
    } catch {
      // Ignore cache error; Postgres is the source of truth
    }
  } else {
    const state = getState();
    const existing = state.live.get(params.roomId) || [];
    state.live.set(params.roomId, mergeMessages(existing, [message]).slice(-200));
  }

  return message;
}

function bufferInMemory(
  roomId: string,
  meta: PeerRoomMeta,
  updatedLive: PeerChatMessage[],
  message: PeerChatMessage
): number {
  const state = getState();
  state.meta.set(roomId, meta);
  state.live.set(roomId, updatedLive);
  const pending = state.pending.get(roomId) || [];
  pending.push(message);
  state.pending.set(roomId, pending);
  if (!state.flushAt.has(roomId)) {
    state.flushAt.set(roomId, Date.now() + CHAT_FLUSH_DELAY_MS);
  }
  return pending.length;
}
