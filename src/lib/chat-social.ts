import crypto from 'crypto';
import { ensureChatSchema, getNeonPool } from '@/lib/neon/postgres';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { isUserAdmin } from '@/lib/auth-utils';
import { getRedisClient } from '@/lib/redis';

const COMMUNITY_VERSION_TTL_SEC = 60 * 60 * 24;
const COMMUNITY_MEMBER_TTL_SEC = 60;
const CLEANUP_COOLDOWN_MS = 60_000;
const communityVersionKey = (communityId: string) => `comm:room:${communityId}:ver`;
const communityMemberKey = (communityId: string, userId: string) =>
  `comm:member:${communityId}:${userId}`;

const globalForCommunityCleanup = globalThis as unknown as {
  lastCommunityCleanupAt?: number;
};

async function cleanupExpiredCommunityChats(): Promise<void> {
  const now = Date.now();
  if (
    globalForCommunityCleanup.lastCommunityCleanupAt &&
    now - globalForCommunityCleanup.lastCommunityCleanupAt < CLEANUP_COOLDOWN_MS
  ) {
    return;
  }
  globalForCommunityCleanup.lastCommunityCleanupAt = now;
  try {
    await ensureChatSchema();
    const pool = getNeonPool();
    await pool.query(
      `DELETE FROM chat_community_messages WHERE created_at < NOW() - INTERVAL '24 hours'`
    );
  } catch (err) {
    console.error('[community-chat] 24h cleanup error:', err);
  }
}

export interface BlockStatus {
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
}

export async function getBlockStatus(userId: string, peerId: string): Promise<BlockStatus> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const res = await pool.query<{ blocker_id: string; blocked_id: string }>(
    `SELECT blocker_id, blocked_id
     FROM blocked_users
     WHERE (blocker_id = $1 AND blocked_id = $2)
        OR (blocker_id = $2 AND blocked_id = $1)`,
    [userId, peerId]
  );

  let isBlockedByMe = false;
  let hasBlockedMe = false;
  for (const row of res.rows) {
    if (row.blocker_id === userId && row.blocked_id === peerId) {
      isBlockedByMe = true;
    } else if (row.blocker_id === peerId && row.blocked_id === userId) {
      hasBlockedMe = true;
    }
  }
  return { isBlockedByMe, hasBlockedMe };
}

export async function getBlockedUserIds(userId: string): Promise<Set<string>> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const res = await pool.query<{ blocked_id: string }>(
    `SELECT blocked_id FROM blocked_users WHERE blocker_id = $1`,
    [userId]
  );
  return new Set(res.rows.map((r) => r.blocked_id));
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `INSERT INTO blocked_users (blocker_id, blocked_id)
     VALUES ($1, $2)
     ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
    [blockerId, blockedId]
  );
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2`,
    [blockerId, blockedId]
  );
}

export interface ChatCommunity {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  memberCount: number;
  isMember: boolean;
  lastMessage: string;
  lastMessageAt: string;
  createdAt: string;
}

export interface CommunityMessage {
  id: string;
  communityId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  content: string;
  createdAt: string;
}

export async function ensureAdminInAllCommunities(adminUserId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `INSERT INTO chat_community_members (community_id, user_id, role)
     SELECT id, $1, 'admin' FROM chat_communities
     ON CONFLICT (community_id, user_id) DO NOTHING`,
    [adminUserId]
  );
}

export async function listCommunitiesForUser(userId: string): Promise<{
  joined: ChatCommunity[];
  discover: ChatCommunity[];
}> {
  await ensureChatSchema();
  const admin = await isUserAdmin(userId).catch(() => false);
  if (admin) {
    await ensureAdminInAllCommunities(userId).catch(() => {});
  }
  const pool = getNeonPool();

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    created_by: string;
    last_message_at: Date;
    created_at: Date;
    member_count: number;
    is_member: boolean;
    last_message: string | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.created_by,
       c.last_message_at,
       c.created_at,
       (SELECT COUNT(*)::int FROM chat_community_members m WHERE m.community_id = c.id) AS member_count,
       EXISTS(
         SELECT 1 FROM chat_community_members m
         WHERE m.community_id = c.id AND m.user_id = $1
       ) AS is_member,
       (
         SELECT msg.content
         FROM chat_community_messages msg
         WHERE msg.community_id = c.id
         ORDER BY msg.created_at DESC
         LIMIT 1
       ) AS last_message
     FROM chat_communities c
     ORDER BY c.last_message_at DESC
     LIMIT 100`,
    [userId]
  );

  const joined: ChatCommunity[] = [];
  const discover: ChatCommunity[] = [];

  for (const row of res.rows) {
    const item: ChatCommunity = {
      id: row.id,
      name: row.name,
      description: row.description || '',
      createdBy: row.created_by,
      memberCount: row.member_count || 0,
      isMember: Boolean(row.is_member),
      lastMessage: row.last_message || '',
      lastMessageAt: new Date(row.last_message_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
    };
    if (item.isMember) {
      joined.push(item);
    } else {
      discover.push(item);
    }
  }

  return { joined, discover };
}

export async function createCommunity(params: {
  name: string;
  description: string;
  createdBy: string;
}): Promise<ChatCommunity> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO chat_communities (id, name, description, created_by, last_message_at, created_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)`,
      [id, params.name, params.description, params.createdBy, nowIso]
    );
    await client.query(
      `INSERT INTO chat_community_members (community_id, user_id, role, joined_at)
       VALUES ($1, $2, 'admin', $3::timestamptz)`,
      [id, params.createdBy, nowIso]
    );

    // Automatically add all platform admins to every new community
    await connectDB();
    const admins = await User.find({ role: 'admin' }).select('_id').lean();
    for (const admin of admins) {
      const adminId = admin._id.toString();
      if (adminId !== params.createdBy) {
        await client.query(
          `INSERT INTO chat_community_members (community_id, user_id, role, joined_at)
           VALUES ($1, $2, 'admin', $3::timestamptz)
           ON CONFLICT (community_id, user_id) DO NOTHING`,
          [id, adminId, nowIso]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return {
    id,
    name: params.name,
    description: params.description,
    createdBy: params.createdBy,
    memberCount: 1,
    isMember: true,
    lastMessage: '',
    lastMessageAt: nowIso,
    createdAt: nowIso,
  };
}

export async function joinCommunity(communityId: string, userId: string): Promise<boolean> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const exists = await pool.query(`SELECT 1 FROM chat_communities WHERE id = $1`, [communityId]);
  if (exists.rowCount === 0) return false;

  await pool.query(
    `INSERT INTO chat_community_members (community_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT (community_id, user_id) DO NOTHING`,
    [communityId, userId]
  );
  return true;
}

export async function leaveCommunity(communityId: string, userId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `DELETE FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId]
  );
  const redis = getRedisClient();
  if (redis) {
    await redis.del(communityMemberKey(communityId, userId)).catch(() => {});
  }
}

export async function isCommunityMember(communityId: string, userId: string): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const cached = await redis.get(communityMemberKey(communityId, userId));
      if (cached === '1') return true;
    } catch {
      // Fall through to Postgres
    }
  }

  await ensureChatSchema();
  const pool = getNeonPool();
  const res = await pool.query(
    `SELECT 1 FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId]
  );
  if ((res.rowCount || 0) > 0) {
    if (redis) {
      void redis.set(communityMemberKey(communityId, userId), '1', 'EX', COMMUNITY_MEMBER_TTL_SEC).catch(() => {});
    }
    return true;
  }

  const admin = await isUserAdmin(userId).catch(() => false);
  if (admin) {
    await pool.query(
      `INSERT INTO chat_community_members (community_id, user_id, role)
       SELECT id, $2, 'admin' FROM chat_communities WHERE id = $1
       ON CONFLICT (community_id, user_id) DO NOTHING`,
      [communityId, userId]
    );
    if (redis) {
      void redis.set(communityMemberKey(communityId, userId), '1', 'EX', COMMUNITY_MEMBER_TTL_SEC).catch(() => {});
    }
    return true;
  }
  return false;
}

export async function getCommunityMessages(
  communityId: string,
  options: { since?: string | null; clientVersion?: number | null } = {}
): Promise<{
  unchanged: boolean;
  version: number;
  messages: CommunityMessage[];
}> {
  const redis = getRedisClient();
  let redisVersion: number | null = null;
  if (redis) {
    try {
      const raw = await redis.get(communityVersionKey(communityId));
      redisVersion = raw ? Number(raw) : 0;
    } catch {
      redisVersion = null;
    }
  }

  if (
    redisVersion !== null &&
    redisVersion > 0 &&
    options.clientVersion !== null &&
    options.clientVersion !== undefined &&
    options.clientVersion === redisVersion
  ) {
    return { unchanged: true, version: redisVersion, messages: [] };
  }

  void cleanupExpiredCommunityChats();
  await ensureChatSchema();
  const pool = getNeonPool();
  const sinceIso =
    options.since && !Number.isNaN(Date.parse(options.since))
      ? new Date(options.since).toISOString()
      : null;

  const res = sinceIso
    ? await pool.query<{
        id: string;
        community_id: string;
        sender_id: string;
        sender_name: string;
        sender_username: string;
        content: string;
        created_at: Date;
      }>(
        `SELECT id, community_id, sender_id, sender_name, sender_username, content, created_at
         FROM chat_community_messages
         WHERE community_id = $1
           AND created_at > $2::timestamptz
           AND created_at >= NOW() - INTERVAL '24 hours'
         ORDER BY created_at ASC
         LIMIT 200`,
        [communityId, sinceIso]
      )
    : await pool.query<{
        id: string;
        community_id: string;
        sender_id: string;
        sender_name: string;
        sender_username: string;
        content: string;
        created_at: Date;
      }>(
        `SELECT id, community_id, sender_id, sender_name, sender_username, content, created_at
         FROM chat_community_messages
         WHERE community_id = $1
           AND created_at >= NOW() - INTERVAL '24 hours'
         ORDER BY created_at ASC
         LIMIT 200`,
        [communityId]
      );

  return {
    unchanged: false,
    version: redisVersion ?? 0,
    messages: res.rows.map((row) => ({
      id: row.id,
      communityId: row.community_id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      senderUsername: row.sender_username || '',
      content: row.content,
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
}

export async function sendCommunityMessage(params: {
  id?: string;
  communityId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  content: string;
}): Promise<CommunityMessage & { version?: number }> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const id = params.id || crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO chat_community_messages (id, community_id, sender_id, sender_name, sender_username, content, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [
        id,
        params.communityId,
        params.senderId,
        params.senderName,
        params.senderUsername,
        params.content,
        nowIso,
      ]
    );
    await client.query(
      `UPDATE chat_communities SET last_message_at = $2::timestamptz WHERE id = $1`,
      [params.communityId, nowIso]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  let version = 0;
  const redis = getRedisClient();
  if (redis) {
    try {
      const tx = redis.multi();
      tx.incr(communityVersionKey(params.communityId));
      tx.expire(communityVersionKey(params.communityId), COMMUNITY_VERSION_TTL_SEC);
      const res = await tx.exec();
      version = Number(res?.[0]?.[1] || 1);
    } catch {
      // Non-fatal
    }
  }

  return {
    id,
    communityId: params.communityId,
    senderId: params.senderId,
    senderName: params.senderName,
    senderUsername: params.senderUsername,
    content: params.content,
    createdAt: nowIso,
    version,
  };
}
