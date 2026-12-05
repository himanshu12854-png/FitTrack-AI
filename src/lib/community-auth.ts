export type CommunityRole = 'member' | 'admin';
export type JoinRequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

/**
 * Controls how the hidden web-app superadmin behaves in community chat:
 * - 'read_only' (default): Superadmin can view chat & moderate (delete messages / remove members),
 *   but cannot post messages so they stay 100% invisible.
 * - 'generic_label': Superadmin can post messages, displayed with a generic label ("Platform Admin")
 *   instead of their personal identity.
 *
 * Change this constant to 'generic_label' to allow superadmin chat replies.
 */
export const SUPERADMIN_CHAT_MODE: 'read_only' | 'generic_label' = 'generic_label';
export const SUPERADMIN_GENERIC_CHAT_LABEL = 'Platform Admin';

export interface Community {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  isPrivate: boolean;
  tags: string[];
  memberCount: number;
  isMember: boolean;
  memberRole?: CommunityRole | null;
  lastMessage?: string;
  lastMessageAt: string;
  createdAt: string;
  inviteCode?: string | null;
  inviteEnabled?: boolean;
}

export interface LimitedCommunityPreview {
  id: string;
  name: string;
  description: string;
  tags: string[];
  memberCount: number;
  isMember: boolean;
  requestStatus?: JoinRequestStatus | null;
  cooldownUntil?: string | null;
}

export interface CommunityMember {
  communityId: string;
  userId: string;
  name: string;
  username: string;
  image?: string;
  role: CommunityRole;
  joinedAt: string;
  isHiddenSuperadmin?: boolean;
}

export interface JoinRequest {
  id: string;
  communityId: string;
  userId: string;
  userName?: string;
  userUsername?: string;
  status: JoinRequestStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  cooldownUntil?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InviteLink {
  communityId: string;
  inviteCode: string;
  enabled: boolean;
}

export interface CommunityAuthContext {
  isMember: boolean;
  memberRole: CommunityRole | null;
  isSuperadmin: boolean;
}

export function canViewCommunity(ctx: CommunityAuthContext): boolean {
  return ctx.isMember || ctx.isSuperadmin;
}

export function canViewMembers(ctx: CommunityAuthContext): boolean {
  return ctx.isMember || ctx.isSuperadmin;
}

export function canManageMembers(ctx: CommunityAuthContext): boolean {
  return (ctx.isMember && ctx.memberRole === 'admin') || ctx.isSuperadmin;
}

export function canModerate(ctx: CommunityAuthContext): boolean {
  return (ctx.isMember && ctx.memberRole === 'admin') || ctx.isSuperadmin;
}

export function canSendCommunityMessage(ctx: CommunityAuthContext): boolean {
  if (ctx.isMember) return true;
  if (ctx.isSuperadmin) {
    return SUPERADMIN_CHAT_MODE === 'generic_label';
  }
  return false;
}

/**
 * Strips any hidden web-app superadmin accounts from member lists when the viewer is
 * NOT a superadmin. Regular members and community admins see all normal members and
 * community admins, but never the hidden web-app superadmin.
 */
export function filterVisibleMembers(
  members: CommunityMember[],
  viewerIsSuperadmin: boolean,
  superadminIds: Set<string>,
  _communityCreatedBy?: string
): { members: CommunityMember[]; visibleCount: number } {
  const nonSuperadmins = members.filter((m) => !superadminIds.has(m.userId));

  if (!viewerIsSuperadmin) {
    return {
      members: nonSuperadmins.map((m) => ({
        communityId: m.communityId,
        userId: m.userId,
        name: m.name,
        username: m.username,
        image: m.image,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
      visibleCount: nonSuperadmins.length,
    };
  }

  return {
    members: members.map((m) => ({
      ...m,
      isHiddenSuperadmin: superadminIds.has(m.userId),
    })),
    visibleCount: nonSuperadmins.length,
  };
}

/**
 * Strips sensitive fields (inviteCode, inviteEnabled, lastMessage) from community
 * summaries for users who are not authorized to manage or view the community.
 */
export function sanitizeCommunityForViewer(
  community: Community,
  ctx: CommunityAuthContext
): Community | LimitedCommunityPreview {
  if (!canViewCommunity(ctx)) {
    return {
      id: community.id,
      name: community.name,
      description: community.description,
      tags: community.tags,
      memberCount: community.memberCount,
      isMember: false,
    };
  }

  if (!canManageMembers(ctx)) {
    return {
      ...community,
      inviteCode: undefined,
      inviteEnabled: undefined,
    };
  }

  return community;
}
