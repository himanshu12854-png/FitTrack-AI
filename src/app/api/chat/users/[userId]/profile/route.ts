import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { isUserAdmin, isUserSuperadmin, requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import { getBlockStatus } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

/**
 * GET /api/chat/users/[userId]/profile
 * Returns a user's public fitness profile (non-personal fitness data only).
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const currentUserId = sessionUser.id!;
    const { userId } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });
    }

    await connectDB();

    const [user, fitnessProfile, blockStatus, viewerIsAdmin, viewerIsSuperadmin] = await Promise.all([
      User.findById(userId).select('_id name username role image').lean(),
      UserFitnessProfile.findOne({ userId })
        .select(
          'age gender height weight activityLevel fitnessGoal dailyCalorieTarget proteinTarget carbsTarget fatsTarget'
        )
        .lean(),
      userId !== currentUserId
        ? getBlockStatus(currentUserId, userId).catch(() => ({
            isBlockedByMe: false,
            hasBlockedMe: false,
          }))
        : Promise.resolve({ isBlockedByMe: false, hasBlockedMe: false }),
      isUserAdmin(currentUserId).catch(() => false),
      isUserSuperadmin(currentUserId).catch(() => false),
    ]);

    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    // Web-app superadmin/admin always appears as a normal 'user' to everyone else
    const visibleRole =
      (user.role === 'superadmin' || user.role === 'admin') && !viewerIsSuperadmin
        ? 'user'
        : user.role || 'user';

    return NextResponse.json({
      success: true,
      data: {
        id: user._id.toString(),
        name: user.name || 'FitTrack User',
        username: user.username || null,
        role: visibleRole,
        viewerIsAdmin: viewerIsSuperadmin ? true : viewerIsAdmin,
        image: user.image || null,
        age: fitnessProfile?.age ?? null,
        gender: fitnessProfile?.gender ?? null,
        height: fitnessProfile?.height ?? null,
        weight: fitnessProfile?.weight ?? null,
        activityLevel: fitnessProfile?.activityLevel ?? null,
        fitnessGoal: fitnessProfile?.fitnessGoal ?? null,
        dailyCalorieTarget: fitnessProfile?.dailyCalorieTarget ?? null,
        proteinTarget: fitnessProfile?.proteinTarget ?? null,
        carbsTarget: fitnessProfile?.carbsTarget ?? null,
        fatsTarget: fitnessProfile?.fatsTarget ?? null,
        isBlockedByMe: blockStatus.isBlockedByMe,
        hasBlockedMe: blockStatus.hasBlockedMe,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load user profile' },
      { status: 500 }
    );
  }
}
