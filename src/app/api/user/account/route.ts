import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import { verifyPassword } from '@/lib/password';
import User from '@/models/User';
import { deleteUserAndAllData } from '@/lib/account-cleanup';

export const dynamic = 'force-dynamic';

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Current password is required to delete your account'),
  confirmation: z.literal('DELETE', {
    message: 'Type DELETE to confirm account deletion',
  }),
});

/**
 * DELETE /api/user/account
 * Allows an authenticated user to delete ONLY their own account and data.
 */
export async function DELETE(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const body = await req.json();

    const parsed = deleteAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    await connectDB();
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const user = await User.findById(userObjectId).select('_id password').lean();

    if (!user || !user.password) {
      return NextResponse.json(
        { success: false, error: 'Account not found.' },
        { status: 404 }
      );
    }

    const isMatch = await verifyPassword(parsed.data.password, user.password);
    if (!isMatch) {
      return NextResponse.json(
        { success: false, error: 'Incorrect password. Account was not deleted.' },
        { status: 403 }
      );
    }

    await deleteUserAndAllData(userId);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/user/account] DELETE error:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to delete account right now.' },
      { status: 500 }
    );
  }
}
