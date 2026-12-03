import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { requireAdmin } from '@/lib/auth-utils';
import { deleteUserAndAllData } from '@/lib/account-cleanup';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/admin/users/[userId]
 * Allows ONLY a verified admin (checked directly against MongoDB) to delete any user's account.
 */
export async function DELETE(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    await requireAdmin();
    const { userId } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid user ID' },
        { status: 400 }
      );
    }

    const deleted = await deleteUserAndAllData(userId);
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { deletedUserId: userId },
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
    console.error('[api/admin/users/[userId]] DELETE error:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to delete user account right now.' },
      { status: 500 }
    );
  }
}
