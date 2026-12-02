import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { joinCommunity, leaveCommunity } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const joinSchema = z.object({
  action: z.enum(['join', 'leave']).default('join'),
});

/**
 * POST /api/chat/communities/[id]/join
 * Joins or leaves a community.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));

    const parsed = joinSchema.safeParse(body);
    const action = parsed.success ? parsed.data.action : 'join';

    if (action === 'leave') {
      await leaveCommunity(id, userId);
      return NextResponse.json({ success: true, data: { isMember: false } });
    }

    const ok = await joinCommunity(id, userId);
    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Community not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: { isMember: true } });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update community membership' },
      { status: 500 }
    );
  }
}
