import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import {
  cancelJoinRequest,
  leaveCommunity,
  requestToJoinCommunity,
} from '@/lib/chat-social';
import { checkRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const joinSchema = z.object({
  action: z.enum(['request', 'join', 'cancel', 'leave']).default('request'),
});

/**
 * POST /api/chat/communities/[id]/join
 * Creates a pending join request (never grants instant access), cancels a pending request,
 * or leaves a community.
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
    const action = parsed.success ? parsed.data.action : 'request';

    if (action === 'leave') {
      await leaveCommunity(id, userId);
      return NextResponse.json({ success: true, data: { isMember: false } });
    }

    if (action === 'cancel') {
      const cancelled = await cancelJoinRequest(id, userId);
      return NextResponse.json({
        success: true,
        data: { cancelled, requestStatus: cancelled ? 'cancelled' : null },
      });
    }

    const rate = await checkRateLimit(`comm:join:${userId}`, 10, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many join requests. Try again in ${rate.retryAfterSec}s.`,
        },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const result = await requestToJoinCommunity(id, userId);
    return NextResponse.json({
      success: true,
      data: { isMember: false, requestStatus: result.status, requestId: result.requestId },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Community not found') {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (
      error.message === 'Already a member' ||
      error.message === 'A join request is already pending' ||
      error.message?.includes('Please wait before requesting')
    ) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update community membership' },
      { status: 500 }
    );
  }
}
