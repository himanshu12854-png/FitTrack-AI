import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { blockUser, unblockUser } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const blockSchema = z.object({
  targetUserId: z.string().trim().min(1, 'Target user is required'),
  action: z.enum(['block', 'unblock']),
});

/**
 * POST /api/chat/block
 * Blocks or unblocks another user for direct messaging.
 */
export async function POST(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const body = await req.json();

    const parsed = blockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const { targetUserId, action } = parsed.data;
    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });
    }
    if (targetUserId === userId) {
      return NextResponse.json(
        { success: false, error: 'You cannot block yourself' },
        { status: 400 }
      );
    }

    if (action === 'block') {
      await blockUser(userId, targetUserId);
    } else {
      await unblockUser(userId, targetUserId);
    }

    return NextResponse.json({
      success: true,
      data: {
        targetUserId,
        isBlockedByMe: action === 'block',
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update block status' },
      { status: 500 }
    );
  }
}
