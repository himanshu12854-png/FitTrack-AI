import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { ensureAdminInAllCommunities } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const toggleAdminSchema = z.object({
  makeAdmin: z.boolean(),
});

/**
 * POST /api/chat/users/[userId]/admin
 * Grants or revokes admin role for a user. Strictly requires an existing admin
 * verified directly against MongoDB.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const adminUser = await requireAdmin();
    const { userId } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });
    }

    if (userId === adminUser.id) {
      return NextResponse.json(
        { success: false, error: 'You cannot change your own admin role from here' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const parsed = toggleAdminSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid request payload' },
        { status: 400 }
      );
    }

    const newRole = parsed.data.makeAdmin ? 'admin' : 'user';

    await connectDB();
    const updated = await User.findByIdAndUpdate(
      userId,
      { $set: { role: newRole } },
      { new: true }
    )
      .select('_id role')
      .lean();

    if (!updated) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    if (newRole === 'admin') {
      await ensureAdminInAllCommunities(userId).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      data: {
        userId,
        role: updated.role,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Admin access required' },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update admin status' },
      { status: 500 }
    );
  }
}
