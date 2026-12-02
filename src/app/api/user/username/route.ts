import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { usernameSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

/**
 * GET /api/user/username
 * Returns the current user's username (or null if not set yet).
 */
export async function GET() {
  try {
    const sessionUser = await requireAuth();
    await connectDB();

    const user = await User.findById(sessionUser.id).select('username').lean();
    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: { username: user.username || null },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to check username' }, { status: 500 });
  }
}

/**
 * PATCH /api/user/username
 * Sets or updates the current user's unique username.
 */
export async function PATCH(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const body = await req.json();
    const parsed = usernameSchema.safeParse(body?.username);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const normalizedUsername = parsed.data;
    await connectDB();

    const existing = await User.findOne({
      username: normalizedUsername,
      _id: { $ne: sessionUser.id },
    }).lean();

    if (existing) {
      return NextResponse.json(
        { success: false, error: 'This username is already taken' },
        { status: 409 }
      );
    }

    const updated = await User.findByIdAndUpdate(
      sessionUser.id,
      { $set: { username: normalizedUsername } },
      { new: true }
    )
      .select('username')
      .lean();

    if (!updated || !updated.username) {
      return NextResponse.json(
        { success: false, error: 'Failed to persist username' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { username: updated.username },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to save username' }, { status: 500 });
  }
}
