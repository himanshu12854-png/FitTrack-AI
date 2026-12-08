import crypto from 'crypto';
import { ensureChatSchema, getNeonPool } from '@/lib/neon/postgres';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import { isUserSuperadmin } from '@/lib/auth-utils';
import { getRedisClient } from '@/lib/redis';
import {
  canManageMembers,
  canModerate,
  canViewCommunity,
  canViewMembers,
  filterVisibleMembers,
  type Community,
  type CommunityAuthContext,
  type CommunityMember,
  type CommunityRole,
  type JoinRequest,
  type JoinRequestStatus,
  type LimitedCommunityPreview,
} from '@/lib/community-auth';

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

export interface CommunityMessage {
  id: string;
  communityId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  content: string;
  createdAt: string;
}

const REJECTION_COOLDOWN_HOURS = 24;

async function getSuperadminIdSet(): Promise<Set<string>> {
  await connectDB();
  const superadmins = await User.find({ role: { $in: ['admin', 'superadmin'] } })
    .select('_id')
    .lean();
  return new Set(superadmins.map((u) => u._id.toString()));
}

export async function getCommunityAuthContext(
  communityId: string,
  userId: string
): Promise<CommunityAuthContext> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const [memberRes, superadmin] = await Promise.all([
    pool.query<{ role: string }>(
      `SELECT role FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
      [communityId, userId]
    ),
    isUserSuperadmin(userId).catch(() => false),
  ]);

  const row = memberRes.rows[0];
  return {
    isMember: Boolean(row),
    memberRole: row ? ((row.role === 'admin' ? 'admin' : 'member') as CommunityRole) : null,
    isSuperadmin: superadmin,
  };
}

/**
 * Lists ONLY communities the user is a member of (or all communities for superadmin).
 * Private communities are never browsable to everyone in `discover`.
 */
export async function listCommunitiesForUser(userId: string): Promise<{
  joined: Community[];
  discover: Community[];
}> {
  await ensureChatSchema();
  const [pool, superadmin, superadminIds] = await Promise.all([
    Promise.resolve(getNeonPool()),
    isUserSuperadmin(userId).catch(() => false),
    getSuperadminIdSet(),
  ]);
  const excludeIds = Array.from(superadminIds);

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    created_by: string;
    is_private: boolean;
    tags: string[];
    invite_code: string | null;
    invite_enabled: boolean;
    last_message_at: Date;
    created_at: Date;
    member_count: number;
    member_role: string | null;
    last_message: string | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.created_by,
       c.is_private,
       c.tags,
       c.invite_code,
       c.invite_enabled,
       c.last_message_at,
       c.created_at,
       (
         SELECT COUNT(*)::int FROM chat_community_members m
         WHERE m.community_id = c.id
           AND NOT (m.user_id = ANY($2::text[]))
       ) AS member_count,
       (
         SELECT m.role FROM chat_community_members m
         WHERE m.community_id = c.id AND m.user_id = $1
         LIMIT 1
       ) AS member_role,
       (
         SELECT msg.content
         FROM chat_community_messages msg
         WHERE msg.community_id = c.id
         ORDER BY msg.created_at DESC
         LIMIT 1
       ) AS last_message
     FROM chat_communities c
     WHERE $3::boolean = true
        OR EXISTS (
          SELECT 1 FROM chat_community_members m
          WHERE m.community_id = c.id AND m.user_id = $1
        )
     ORDER BY c.last_message_at DESC
     LIMIT 100`,
    [userId, excludeIds, superadmin]
  );

  const joined: Community[] = res.rows.map((row) => {
    const role = row.member_role
      ? ((row.member_role === 'admin' ? 'admin' : 'member') as CommunityRole)
      : null;
    const isAdminOrSuper = role === 'admin' || superadmin;
    return {
      id: row.id,
      name: row.name,
      description: row.description || '',
      createdBy: row.created_by,
      isPrivate: row.is_private ?? true,
      tags: Array.isArray(row.tags) ? row.tags : [],
      memberCount: row.member_count || 0,
      isMember: Boolean(row.member_role),
      memberRole: role,
      lastMessage: row.last_message || '',
      lastMessageAt: new Date(row.last_message_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
      ...(isAdminOrSuper
        ? {
            inviteCode: row.invite_code,
            inviteEnabled: row.invite_enabled,
          }
        : {}),
    };
  });

  return { joined, discover: [] };
}

export async function createCommunity(params: {
  name: string;
  description: string;
  createdBy: string;
  tags?: string[];
}): Promise<Community> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const id = crypto.randomUUID();
  const inviteCode = crypto.randomBytes(8).toString('hex');
  const nowIso = new Date().toISOString();
  const tags = Array.isArray(params.tags) ? params.tags.slice(0, 8) : [];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO chat_communities (id, name, description, created_by, is_private, tags, invite_code, invite_enabled, last_message_at, created_at)
       VALUES ($1, $2, $3, $4, true, $5::text[], $6, true, $7::timestamptz, $7::timestamptz)`,
      [id, params.name, params.description, params.createdBy, tags, inviteCode, nowIso]
    );
    await client.query(
      `INSERT INTO chat_community_members (community_id, user_id, role, joined_at)
       VALUES ($1, $2, 'admin', $3::timestamptz)`,
      [id, params.createdBy, nowIso]
    );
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
    isPrivate: true,
    tags,
    memberCount: 1,
    isMember: true,
    memberRole: 'admin',
    lastMessage: '',
    lastMessageAt: nowIso,
    createdAt: nowIso,
    inviteCode,
    inviteEnabled: true,
  };
}

export async function searchCommunities(
  query: string,
  userId: string
): Promise<LimitedCommunityPreview[]> {
  await ensureChatSchema();
  const [pool, superadminIds] = await Promise.all([
    Promise.resolve(getNeonPool()),
    getSuperadminIdSet(),
  ]);
  const excludeIds = Array.from(superadminIds);
  const pattern = `%${query.trim()}%`;

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    tags: string[];
    member_count: number;
    is_member: boolean;
    request_status: string | null;
    cooldown_until: Date | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.tags,
       (
         SELECT COUNT(*)::int FROM chat_community_members m
         WHERE m.community_id = c.id AND NOT (m.user_id = ANY($3::text[]))
       ) AS member_count,
       EXISTS(
         SELECT 1 FROM chat_community_members m
         WHERE m.community_id = c.id AND m.user_id = $2
       ) AS is_member,
       (
         SELECT r.status FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) AS request_status,
       (
         SELECT r.cooldown_until FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) AS cooldown_until
     FROM chat_communities c
     WHERE c.name ILIKE $1
     ORDER BY member_count DESC, c.created_at DESC
     LIMIT 20`,
    [pattern, userId, excludeIds]
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description || '',
    tags: Array.isArray(r.tags) ? r.tags : [],
    memberCount: r.member_count || 0,
    isMember: Boolean(r.is_member),
    requestStatus: (r.request_status as JoinRequestStatus | null) || null,
    cooldownUntil: r.cooldown_until ? new Date(r.cooldown_until).toISOString() : null,
  }));
}

export async function getSuggestedCommunities(userId: string): Promise<LimitedCommunityPreview[]> {
  await ensureChatSchema();
  await connectDB();
  const [pool, superadminIds, profile] = await Promise.all([
    Promise.resolve(getNeonPool()),
    getSuperadminIdSet(),
    UserFitnessProfile.findOne({ userId }).select('fitnessGoal').lean(),
  ]);
  const excludeIds = Array.from(superadminIds);
  const goal = profile?.fitnessGoal || 'general_fitness';

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    tags: string[];
    member_count: number;
    request_status: string | null;
    cooldown_until: Date | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.tags,
       (
         SELECT COUNT(*)::int FROM chat_community_members m
         WHERE m.community_id = c.id AND NOT (m.user_id = ANY($2::text[]))
       ) AS member_count,
       (
         SELECT r.status FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $1
         ORDER BY r.created_at DESC LIMIT 1
       ) AS request_status,
       (
         SELECT r.cooldown_until FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $1
         ORDER BY r.created_at DESC LIMIT 1
       ) AS cooldown_until
     FROM chat_communities c
     WHERE NOT EXISTS (
       SELECT 1 FROM chat_community_members m
       WHERE m.community_id = c.id AND m.user_id = $1
     )
     ORDER BY ($3 = ANY(c.tags)) DESC, member_count DESC, c.created_at DESC
     LIMIT 10`,
    [userId, excludeIds, goal]
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description || '',
    tags: Array.isArray(r.tags) ? r.tags : [],
    memberCount: r.member_count || 0,
    isMember: false,
    requestStatus: (r.request_status as JoinRequestStatus | null) || null,
    cooldownUntil: r.cooldown_until ? new Date(r.cooldown_until).toISOString() : null,
  }));
}

export async function getCommunityByInviteCode(
  inviteCode: string,
  userId?: string | null
): Promise<LimitedCommunityPreview | null> {
  await ensureChatSchema();
  const [pool, superadminIds] = await Promise.all([
    Promise.resolve(getNeonPool()),
    getSuperadminIdSet(),
  ]);
  const excludeIds = Array.from(superadminIds);

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    tags: string[];
    member_count: number;
    is_member: boolean;
    request_status: string | null;
    cooldown_until: Date | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.tags,
       (
         SELECT COUNT(*)::int FROM chat_community_members m
         WHERE m.community_id = c.id AND NOT (m.user_id = ANY($3::text[]))
       ) AS member_count,
       CASE WHEN $2::text IS NOT NULL THEN EXISTS(
         SELECT 1 FROM chat_community_members m
         WHERE m.community_id = c.id AND m.user_id = $2
       ) ELSE false END AS is_member,
       CASE WHEN $2::text IS NOT NULL THEN (
         SELECT r.status FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) ELSE NULL END AS request_status,
       CASE WHEN $2::text IS NOT NULL THEN (
         SELECT r.cooldown_until FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) ELSE NULL END AS cooldown_until
     FROM chat_communities c
     WHERE c.invite_code = $1 AND c.invite_enabled = true
     LIMIT 1`,
    [inviteCode, userId || null, excludeIds]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    memberCount: row.member_count || 0,
    isMember: Boolean(row.is_member),
    requestStatus: (row.request_status as JoinRequestStatus | null) || null,
    cooldownUntil: row.cooldown_until ? new Date(row.cooldown_until).toISOString() : null,
  };
}

export async function getCommunityPreview(
  communityId: string,
  userId: string
): Promise<LimitedCommunityPreview | null> {
  await ensureChatSchema();
  const [pool, superadminIds] = await Promise.all([
    Promise.resolve(getNeonPool()),
    getSuperadminIdSet(),
  ]);
  const excludeIds = Array.from(superadminIds);

  const res = await pool.query<{
    id: string;
    name: string;
    description: string;
    tags: string[];
    member_count: number;
    is_member: boolean;
    request_status: string | null;
    cooldown_until: Date | null;
  }>(
    `SELECT
       c.id,
       c.name,
       c.description,
       c.tags,
       (
         SELECT COUNT(*)::int FROM chat_community_members m
         WHERE m.community_id = c.id AND NOT (m.user_id = ANY($3::text[]))
       ) AS member_count,
       EXISTS(
         SELECT 1 FROM chat_community_members m
         WHERE m.community_id = c.id AND m.user_id = $2
       ) AS is_member,
       (
         SELECT r.status FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) AS request_status,
       (
         SELECT r.cooldown_until FROM chat_community_join_requests r
         WHERE r.community_id = c.id AND r.user_id = $2
         ORDER BY r.created_at DESC LIMIT 1
       ) AS cooldown_until
     FROM chat_communities c
     WHERE c.id = $1`,
    [communityId, userId, excludeIds]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    memberCount: row.member_count || 0,
    isMember: Boolean(row.is_member),
    requestStatus: (row.request_status as JoinRequestStatus | null) || null,
    cooldownUntil: row.cooldown_until ? new Date(row.cooldown_until).toISOString() : null,
  };
}

export async function requestToJoinCommunity(
  communityId: string,
  userId: string
): Promise<{ status: JoinRequestStatus; requestId: string }> {
  await ensureChatSchema();
  const pool = getNeonPool();

  const commRes = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM chat_communities WHERE id = $1`,
    [communityId]
  );
  if (commRes.rowCount === 0) {
    throw new Error('Community not found');
  }

  const memberRes = await pool.query(
    `SELECT 1 FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId]
  );
  if ((memberRes.rowCount || 0) > 0) {
    throw new Error('Already a member');
  }

  const latestReq = await pool.query<{
    id: string;
    status: string;
    cooldown_until: Date | null;
  }>(
    `SELECT id, status, cooldown_until
     FROM chat_community_join_requests
     WHERE community_id = $1 AND user_id = $2
     ORDER BY created_at DESC LIMIT 1`,
    [communityId, userId]
  );

  const existing = latestReq.rows[0];
  if (existing?.status === 'pending') {
    throw new Error('A join request is already pending');
  }
  if (
    existing?.status === 'rejected' &&
    existing.cooldown_until &&
    new Date(existing.cooldown_until).getTime() > Date.now()
  ) {
    throw new Error('Please wait before requesting to join this community again');
  }

  const requestId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  await pool.query(
    `INSERT INTO chat_community_join_requests (id, community_id, user_id, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'pending', $4::timestamptz, $4::timestamptz)`,
    [requestId, communityId, userId, nowIso]
  );

  // Notify community admins (never superadmin)
  const adminsRes = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM chat_community_members WHERE community_id = $1 AND role = 'admin'`,
    [communityId]
  );
  for (const admin of adminsRes.rows) {
    await pool.query(
      `INSERT INTO chat_community_notifications (id, user_id, community_id, type, message, created_at)
       VALUES ($1, $2, $3, 'join_request_received', $4, $5::timestamptz)`,
      [
        crypto.randomUUID(),
        admin.user_id,
        communityId,
        `New join request for ${commRes.rows[0].name}`,
        nowIso,
      ]
    );
  }

  return { status: 'pending', requestId };
}

export async function cancelJoinRequest(communityId: string, userId: string): Promise<boolean> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const res = await pool.query(
    `UPDATE chat_community_join_requests
     SET status = 'cancelled', updated_at = NOW()
     WHERE community_id = $1 AND user_id = $2 AND status = 'pending'`,
    [communityId, userId]
  );
  return (res.rowCount || 0) > 0;
}

export async function getJoinRequestsForCommunity(
  communityId: string,
  actorId: string
): Promise<JoinRequest[]> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();
  const res = await pool.query<{
    id: string;
    community_id: string;
    user_id: string;
    status: string;
    reviewed_by: string | null;
    reviewed_at: Date | null;
    cooldown_until: Date | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, community_id, user_id, status, reviewed_by, reviewed_at, cooldown_until, created_at, updated_at
     FROM chat_community_join_requests
     WHERE community_id = $1 AND status = 'pending'
     ORDER BY created_at ASC`,
    [communityId]
  );

  await connectDB();
  const userIds = res.rows.map((r) => r.user_id);
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select('name username').lean()
    : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  // Orphaned requests (user no longer exists in MongoDB) are hidden entirely
  // instead of being rendered as a placeholder member.
  const visibleRows = res.rows.filter((r) => userMap.has(r.user_id));

  return visibleRows.map((r) => {
    const u = userMap.get(r.user_id)!;
    return {
      id: r.id,
      communityId: r.community_id,
      userId: r.user_id,
      userName: u.name || u.username || 'Member',
      userUsername: u.username || '',
      status: r.status as JoinRequestStatus,
      reviewedBy: r.reviewed_by,
      reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
      cooldownUntil: r.cooldown_until ? new Date(r.cooldown_until).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  });
}

export async function reviewJoinRequest(params: {
  communityId: string;
  requestId: string;
  actorId: string;
  decision: 'accepted' | 'rejected';
}): Promise<JoinRequest> {
  const ctx = await getCommunityAuthContext(params.communityId, params.actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();
  const reqRes = await pool.query<{
    id: string;
    community_id: string;
    user_id: string;
    status: string;
    created_at: Date;
  }>(
    `SELECT id, community_id, user_id, status, created_at
     FROM chat_community_join_requests
     WHERE id = $1 AND community_id = $2`,
    [params.requestId, params.communityId]
  );

  const reqRow = reqRes.rows[0];
  if (!reqRow) {
    throw new Error('Join request not found');
  }
  if (reqRow.status !== 'pending') {
    throw new Error('Join request has already been processed');
  }

  const commRes = await pool.query<{ name: string }>(
    `SELECT name FROM chat_communities WHERE id = $1`,
    [params.communityId]
  );
  const communityName = commRes.rows[0]?.name || 'Community';
  const nowIso = new Date().toISOString();
  const cooldownIso =
    params.decision === 'rejected'
      ? new Date(Date.now() + REJECTION_COOLDOWN_HOURS * 3600 * 1000).toISOString()
      : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE chat_community_join_requests
       SET status = $1,
           reviewed_by = $2,
           reviewed_at = $3::timestamptz,
           cooldown_until = $4::timestamptz,
           updated_at = $3::timestamptz
       WHERE id = $5`,
      [params.decision, params.actorId, nowIso, cooldownIso, params.requestId]
    );

    if (params.decision === 'accepted') {
      await client.query(
        `INSERT INTO chat_community_members (community_id, user_id, role, joined_at)
         VALUES ($1, $2, 'member', $3::timestamptz)
         ON CONFLICT (community_id, user_id) DO NOTHING`,
        [params.communityId, reqRow.user_id, nowIso]
      );
    }

    await client.query(
      `INSERT INTO chat_community_notifications (id, user_id, community_id, type, message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz)`,
      [
        crypto.randomUUID(),
        reqRow.user_id,
        params.communityId,
        params.decision === 'accepted' ? 'join_accepted' : 'join_rejected',
        params.decision === 'accepted'
          ? `Your request to join ${communityName} was accepted!`
          : `Your request to join ${communityName} was declined.`,
        nowIso,
      ]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return {
    id: reqRow.id,
    communityId: reqRow.community_id,
    userId: reqRow.user_id,
    status: params.decision,
    reviewedBy: params.actorId,
    reviewedAt: nowIso,
    cooldownUntil: cooldownIso,
    createdAt: new Date(reqRow.created_at).toISOString(),
    updatedAt: nowIso,
  };
}

export async function getCommunityMembers(
  communityId: string,
  viewerId: string
): Promise<{ members: CommunityMember[]; visibleCount: number }> {
  const ctx = await getCommunityAuthContext(communityId, viewerId);
  if (!canViewMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const [pool, superadminIds] = await Promise.all([
    Promise.resolve(getNeonPool()),
    getSuperadminIdSet(),
  ]);

  const [commRes, res] = await Promise.all([
    pool.query<{ created_by: string }>(
      `SELECT created_by FROM chat_communities WHERE id = $1`,
      [communityId]
    ),
    pool.query<{
      community_id: string;
      user_id: string;
      role: string;
      joined_at: Date;
    }>(
      `SELECT community_id, user_id, role, joined_at
       FROM chat_community_members
       WHERE community_id = $1
       ORDER BY role ASC, joined_at ASC`,
      [communityId]
    ),
  ]);
  const createdBy = commRes.rows[0]?.created_by;

  await connectDB();
  const userIds = res.rows.map((r) => r.user_id);
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select('name username image').lean()
    : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const rawMembers: CommunityMember[] = res.rows
    .filter((r) => userMap.has(r.user_id))
    .map((r) => {
      const u = userMap.get(r.user_id)!;
      return {
        communityId: r.community_id,
        userId: r.user_id,
        name: u.name || u.username || 'Member',
        username: u.username || '',
        image: u.image,
        role: (r.role === 'admin' ? 'admin' : 'member') as CommunityRole,
        joinedAt: new Date(r.joined_at).toISOString(),
      };
    });

  return filterVisibleMembers(rawMembers, ctx.isSuperadmin, superadminIds, createdBy);
}

export const getVisibleMembers = getCommunityMembers;

/** Demo chat senders that exist only in `chat_community_messages`, never as real members. */
const DEMO_SENDER_IDS = new Set(['demo-coach-alex', 'demo-priya']);

/** Matches 24-char hex MongoDB ObjectId strings. */
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

/**
 * Promotes a successor admin for `communityId`, ignoring the member ids in
 * `excludeIds` (e.g. an orphaned or departing admin). Preference order:
 * 1. the community creator, if they are still a valid member,
 * 2. the oldest remaining member (earliest `joined_at`).
 * Returns the promoted member, or null when no valid candidate exists.
 */
async function ensureAdminSuccession(
  communityId: string,
  excludeIds: string[]
): Promise<{ communityId: string; userId: string; name: string } | null> {
  const pool = getNeonPool();
  const memberRes = await pool.query<{ user_id: string; joined_at: Date }>(
    `SELECT user_id, joined_at
     FROM chat_community_members
     WHERE community_id = $1 AND NOT (user_id = ANY($2::text[]))
     ORDER BY joined_at ASC`,
    [communityId, excludeIds]
  );
  if (memberRes.rows.length === 0) return null;

  const commRes = await pool.query<{ created_by: string }>(
    `SELECT created_by FROM chat_communities WHERE id = $1`,
    [communityId]
  );
  const createdBy = commRes.rows[0]?.created_by || null;

  await connectDB();
  const candidateIds = memberRes.rows
    .map((r) => r.user_id)
    .filter((id) => OBJECT_ID_RE.test(id));
  const users = candidateIds.length
    ? await User.find({ _id: { $in: candidateIds } }).select('_id name').lean()
    : [];
  const validIds = new Set(users.map((u) => u._id.toString()));
  const validRows = memberRes.rows.filter((r) => validIds.has(r.user_id));
  if (validRows.length === 0) return null;

  const creatorRow = createdBy ? validRows.find((r) => r.user_id === createdBy) : undefined;
  const chosen = creatorRow?.user_id || validRows[0].user_id;

  await pool.query(
    `UPDATE chat_community_members SET role = 'admin' WHERE community_id = $1 AND user_id = $2`,
    [communityId, chosen]
  );

  const chosenUser = users.find((u) => u._id.toString() === chosen);
  return { communityId, userId: chosen, name: chosenUser?.name || 'Member' };
}

export interface OrphanCleanupResult {
  removedMembers: number;
  removedJoinRequests: number;
  removedNotifications: number;
  promotedAdmins: Array<{ communityId: string; userId: string; name: string }>;
}

/**
 * Deletes `chat_community_members` / `chat_community_join_requests` /
 * `chat_community_notifications` rows whose `user_id` has no matching MongoDB
 * user (orphaned memberships, e.g. from deleted accounts). If a community's only
 * admin was an orphan, the oldest remaining valid member (or the community
 * creator, when still a member) is promoted to admin first.
 *
 * Demo sender ids that only exist in `chat_community_messages` are excluded;
 * those messages keep their denormalized sender names.
 */
export async function cleanupOrphanCommunityMembers(): Promise<OrphanCleanupResult> {
  await ensureChatSchema();
  const pool = getNeonPool();

  const refsRes = await pool.query<{ user_id: string }>(
    `SELECT DISTINCT user_id FROM (
       SELECT user_id FROM chat_community_members
       UNION
       SELECT user_id FROM chat_community_join_requests
       UNION
       SELECT user_id FROM chat_community_notifications
     ) refs`
  );
  const candidateIds = refsRes.rows
    .map((r) => r.user_id)
    .filter((id) => !DEMO_SENDER_IDS.has(id));
  // Ids that are not valid ObjectIds can never match a Mongo user and are
  // treated as orphans directly.
  const objectIdLike = candidateIds.filter((id) => OBJECT_ID_RE.test(id));
  const junkIds = candidateIds.filter((id) => !OBJECT_ID_RE.test(id));
  const orphans = new Set(junkIds);
  if (objectIdLike.length) {
    await connectDB();
    const users = await User.find({ _id: { $in: objectIdLike } }).select('_id').lean();
    const validIds = new Set(users.map((u) => u._id.toString()));
    for (const id of objectIdLike) {
      if (!validIds.has(id)) orphans.add(id);
    }
  }
  const orphanIds = Array.from(orphans);
  if (orphanIds.length === 0) {
    return { removedMembers: 0, removedJoinRequests: 0, removedNotifications: 0, promotedAdmins: [] };
  }

  // Promote successors in communities whose only admins are orphans
  const promotedAdmins: OrphanCleanupResult['promotedAdmins'] = [];
  const adminRes = await pool.query<{ community_id: string }>(
    `SELECT DISTINCT community_id
     FROM chat_community_members
     WHERE user_id = ANY($1::text[]) AND role = 'admin'`,
    [orphanIds]
  );
  for (const row of adminRes.rows) {
    const remainingAdmins = await pool.query(
      `SELECT 1
       FROM chat_community_members
       WHERE community_id = $1 AND role = 'admin' AND NOT (user_id = ANY($2::text[]))`,
      [row.community_id, orphanIds]
    );
    if ((remainingAdmins.rowCount || 0) > 0) continue;
    const successor = await ensureAdminSuccession(row.community_id, orphanIds);
    if (successor) promotedAdmins.push(successor);
  }

  const removedMembers = await pool.query(
    `DELETE FROM chat_community_members WHERE user_id = ANY($1::text[])`,
    [orphanIds]
  );
  const removedJoinRequests = await pool.query(
    `DELETE FROM chat_community_join_requests WHERE user_id = ANY($1::text[])`,
    [orphanIds]
  );
  const removedNotifications = await pool.query(
    `DELETE FROM chat_community_notifications WHERE user_id = ANY($1::text[])`,
    [orphanIds]
  );

  return {
    removedMembers: removedMembers.rowCount || 0,
    removedJoinRequests: removedJoinRequests.rowCount || 0,
    removedNotifications: removedNotifications.rowCount || 0,
    promotedAdmins,
  };
}

/**
 * Community bookkeeping to run when a user account is being deleted: for every
 * community where the user is the last admin, promote a successor so the
 * community never ends up admin-less. Membership rows themselves are removed
 * by the account-cleanup Postgres pass.
 */
export async function handleUserDeletedCommunities(userId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  const res = await pool.query<{ community_id: string }>(
    `SELECT community_id
     FROM chat_community_members
     WHERE user_id = $1 AND role = 'admin'`,
    [userId]
  );
  for (const row of res.rows) {
    const otherAdmins = await pool.query(
      `SELECT 1
       FROM chat_community_members
       WHERE community_id = $1 AND role = 'admin' AND user_id <> $2`,
      [row.community_id, userId]
    );
    if ((otherAdmins.rowCount || 0) === 0) {
      await ensureAdminSuccession(row.community_id, [userId]);
    }
  }
}

/**
 * Promotes a member to community admin, optionally transferring admin away
 * from the caller (promote target, demote caller). The caller must be a
 * community admin or a web-app superadmin, and a community always keeps at
 * least one admin.
 */
export async function setCommunityMemberRole(params: {
  communityId: string;
  targetUserId: string;
  actorId: string;
  action: 'promote' | 'transfer';
}): Promise<{ userId: string; role: CommunityRole }> {
  const ctx = await getCommunityAuthContext(params.communityId, params.actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }
  if (params.action === 'transfer' && !(ctx.isMember && ctx.memberRole === 'admin')) {
    throw new Error('Only a community admin can transfer admin');
  }
  if (params.targetUserId === params.actorId) {
    throw new Error('You cannot change your own role');
  }

  const pool = getNeonPool();
  const memberRes = await pool.query(
    `SELECT 1 FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [params.communityId, params.targetUserId]
  );
  if ((memberRes.rowCount || 0) === 0) {
    throw new Error('User is not a member of this community');
  }

  await pool.query(
    `UPDATE chat_community_members SET role = 'admin' WHERE community_id = $1 AND user_id = $2`,
    [params.communityId, params.targetUserId]
  );

  if (params.action === 'transfer') {
    await pool.query(
      `UPDATE chat_community_members SET role = 'member' WHERE community_id = $1 AND user_id = $2`,
      [params.communityId, params.actorId]
    );
  }

  // Safety net: the community must always keep at least one admin.
  const adminRes = await pool.query(
    `SELECT 1 FROM chat_community_members WHERE community_id = $1 AND role = 'admin'`,
    [params.communityId]
  );
  if ((adminRes.rowCount || 0) === 0) {
    throw new Error('A community must keep at least one admin');
  }

  return { userId: params.targetUserId, role: 'admin' };
}


/**
 * Removes any legacy superadmin rows from `chat_community_members` so superadmins
 * are never stored as visible community members.
 */
export async function cleanupSuperadminMemberships(): Promise<number> {
  await ensureChatSchema();
  const superadminIds = await getSuperadminIdSet();
  if (superadminIds.size === 0) return 0;

  const pool = getNeonPool();
  const res = await pool.query(
    `DELETE FROM chat_community_members WHERE user_id = ANY($1::text[])`,
    [Array.from(superadminIds)]
  );
  return res.rowCount || 0;
}

export interface AdminJoinRequestNotification {
  id: string;
  communityId: string;
  communityName: string;
  userId: string;
  userName: string;
  userUsername: string;
  createdAt: string;
}

/**
 * Returns all pending join requests across communities where `userId` is an admin
 * (or all communities for a web-app superadmin).
 */
export async function getAdminJoinRequestNotifications(
  userId: string
): Promise<AdminJoinRequestNotification[]> {
  await ensureChatSchema();
  const [pool, superadmin] = await Promise.all([
    Promise.resolve(getNeonPool()),
    isUserSuperadmin(userId).catch(() => false),
  ]);

  const res = await pool.query<{
    id: string;
    community_id: string;
    community_name: string;
    user_id: string;
    created_at: Date;
  }>(
    `SELECT r.id, r.community_id, c.name AS community_name, r.user_id, r.created_at
     FROM chat_community_join_requests r
     JOIN chat_communities c ON c.id = r.community_id
     WHERE r.status = 'pending'
       AND (
         $2::boolean = true
         OR EXISTS (
           SELECT 1 FROM chat_community_members m
           WHERE m.community_id = r.community_id
             AND m.user_id = $1
             AND m.role = 'admin'
         )
       )
     ORDER BY r.created_at DESC
     LIMIT 50`,
    [userId, superadmin]
  );

  if (res.rows.length === 0) return [];

  await connectDB();
  const userIds = Array.from(new Set(res.rows.map((r) => r.user_id)));
  const users = await User.find({ _id: { $in: userIds } }).select('name username').lean();
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  // Orphaned notifications (user no longer exists) are hidden entirely.
  const visibleRows = res.rows.filter((r) => userMap.has(r.user_id));

  return visibleRows.map((r) => {
    const u = userMap.get(r.user_id)!;
    return {
      id: r.id,
      communityId: r.community_id,
      communityName: r.community_name,
      userId: r.user_id,
      userName: u.name || u.username || 'Member',
      userUsername: u.username || '',
      createdAt: new Date(r.created_at).toISOString(),
    };
  });
}

export async function markCommunityNotificationsRead(userId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();
  await pool.query(
    `UPDATE chat_community_notifications SET is_read = true WHERE user_id = $1 AND is_read = false`,
    [userId]
  );
}

export async function transferCommunityAdmin(
  communityId: string,
  targetUsername: string,
  actorId: string
): Promise<{ userId: string; name: string; username: string }> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const normalized = targetUsername.trim().replace(/^@+/, '').toLowerCase();
  if (!normalized) {
    throw new Error('Username is required');
  }

  await connectDB();
  const targetUser = await User.findOne({ username: normalized })
    .select('_id name username')
    .lean();
  if (!targetUser) {
    throw new Error('User not found');
  }
  const targetUserId = targetUser._id.toString();

  const pool = getNeonPool();
  const memberRes = await pool.query(
    `SELECT 1 FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, targetUserId]
  );
  if ((memberRes.rowCount || 0) === 0) {
    throw new Error('User must be a member of this community first');
  }

  await pool.query(
    `UPDATE chat_community_members SET role = 'admin' WHERE community_id = $1 AND user_id = $2`,
    [communityId, targetUserId]
  );

  // "Pass admin" transfers the role: the caller steps down to member
  // (web-app superadmins are not members, so there is nothing to demote).
  if (ctx.isMember && ctx.memberRole === 'admin') {
    await pool.query(
      `UPDATE chat_community_members SET role = 'member' WHERE community_id = $1 AND user_id = $2`,
      [communityId, actorId]
    );
  }

  return {
    userId: targetUserId,
    name: targetUser.name || targetUser.username || 'Member',
    username: targetUser.username || normalized,
  };
}

export async function deleteCommunity(communityId: string, actorId: string): Promise<boolean> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();
  const res = await pool.query(`DELETE FROM chat_communities WHERE id = $1`, [communityId]);
  return (res.rowCount || 0) > 0;
}

export async function removeCommunityMember(
  communityId: string,
  targetUserId: string,
  actorId: string
): Promise<boolean> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();

  // Never leave the community without an admin: if the target is the last
  // admin, promote a successor first.
  const targetRes = await pool.query<{ role: string }>(
    `SELECT role FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, targetUserId]
  );
  if (targetRes.rows[0]?.role === 'admin') {
    const otherAdmins = await pool.query(
      `SELECT 1
       FROM chat_community_members
       WHERE community_id = $1 AND role = 'admin' AND user_id <> $2`,
      [communityId, targetUserId]
    );
    if ((otherAdmins.rowCount || 0) === 0) {
      await ensureAdminSuccession(communityId, [targetUserId]);
    }
  }

  const res = await pool.query(
    `DELETE FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, targetUserId]
  );

  const redis = getRedisClient();
  if (redis) {
    await redis.del(communityMemberKey(communityId, targetUserId)).catch(() => {});
  }

  return (res.rowCount || 0) > 0;
}

export async function regenerateInviteCode(
  communityId: string,
  actorId: string
): Promise<{ inviteCode: string; inviteEnabled: boolean }> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const inviteCode = crypto.randomBytes(8).toString('hex');
  const pool = getNeonPool();
  await pool.query(
    `UPDATE chat_communities SET invite_code = $1, invite_enabled = true WHERE id = $2`,
    [inviteCode, communityId]
  );
  return { inviteCode, inviteEnabled: true };
}

export async function toggleInviteLink(
  communityId: string,
  actorId: string,
  enabled: boolean
): Promise<{ inviteEnabled: boolean }> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canManageMembers(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();
  await pool.query(`UPDATE chat_communities SET invite_enabled = $1 WHERE id = $2`, [
    enabled,
    communityId,
  ]);
  return { inviteEnabled: enabled };
}

export async function deleteCommunityMessage(
  communityId: string,
  messageId: string,
  actorId: string
): Promise<boolean> {
  const ctx = await getCommunityAuthContext(communityId, actorId);
  if (!canModerate(ctx)) {
    throw new Error('Forbidden');
  }

  const pool = getNeonPool();
  const res = await pool.query(
    `DELETE FROM chat_community_messages WHERE id = $1 AND community_id = $2`,
    [messageId, communityId]
  );

  const redis = getRedisClient();
  if (redis) {
    await redis.incr(communityVersionKey(communityId)).catch(() => {});
  }
  return (res.rowCount || 0) > 0;
}

export async function leaveCommunity(communityId: string, userId: string): Promise<void> {
  await ensureChatSchema();
  const pool = getNeonPool();

  // Never leave the community without an admin: if the caller is the last
  // admin, promote a successor first.
  const ownRes = await pool.query<{ role: string }>(
    `SELECT role FROM chat_community_members WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId]
  );
  if (ownRes.rows[0]?.role === 'admin') {
    const otherAdmins = await pool.query(
      `SELECT 1
       FROM chat_community_members
       WHERE community_id = $1 AND role = 'admin' AND user_id <> $2`,
      [communityId, userId]
    );
    if ((otherAdmins.rowCount || 0) === 0) {
      await ensureAdminSuccession(communityId, [userId]);
    }
  }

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
  const ctx = await getCommunityAuthContext(communityId, userId);
  return canViewCommunity(ctx);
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
