import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { setCommunityMemberRole } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const roleSchema = z.object({
  action: z.enum(['promote', 'transfer']),
});

/**
 * POST /api/chat/communities/[id]/members/[userId]/role
 * Promotes a member to community admin ('promote'), or transfers admin
 * ('transfer': promotes the target and demotes the caller to member).
 * Caller must be a community admin or a web-app superadmin.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id, userId } = await context.params;

    const body = await req.json().catch(() => ({}));
    const parsed = roleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'action must be "promote" or "transfer"' },
        { status: 400 }
      );
    }

    const result = await setCommunityMemberRole({
      communityId: id,
      targetUserId: userId,
      actorId: sessionUser.id!,
      action: parsed.data.action,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (message === 'Forbidden') {
      return NextResponse.json(
        { success: false, error: 'Only community admins can manage admin roles' },
        { status: 403 }
      );
    }
    if (
      message === 'User is not a member of this community' ||
      message === 'You cannot change your own role' ||
      message === 'Only a community admin can transfer admin' ||
      message === 'A community must keep at least one admin'
    ) {
      return NextResponse.json({ success: false, error: message }, { status: 400 });
    }
    console.error('[api/chat/communities] role update error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update member role' },
      { status: 500 }
    );
  }
}
