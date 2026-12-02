import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { getBlockedUserIds } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

/**
 * GET /api/chat/users/search?q=<username>&limit=10&offset=0
 * Searches users by username (or name) excluding the current user,
 * paginated 10 at a time for infinite scroll.
 */
export async function GET(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { searchParams } = new URL(req.url);
    const rawQuery = (searchParams.get('q') || '').trim().replace(/^@+/, '');
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit')) || 10));
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);

    if (!rawQuery) {
      return NextResponse.json({
        success: true,
        data: [],
        hasMore: false,
        total: 0,
      });
    }

    const escaped = rawQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');

    const filter = {
      _id: { $ne: userId },
      $or: [{ username: regex }, { name: regex }],
    };

    await connectDB();
    const [total, users, blockedIds] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('_id name username image')
        .sort({ username: 1, name: 1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      getBlockedUserIds(userId).catch(() => new Set<string>()),
    ]);

    const lowerQ = rawQuery.toLowerCase();
    const results = users
      .map((u: any) => ({
        id: u._id.toString(),
        name: u.name || 'FitTrack User',
        username: u.username || null,
        image: u.image || null,
        isBlockedByMe: blockedIds.has(u._id.toString()),
      }))
      .sort((a, b) => {
        const aUserMatch = a.username?.toLowerCase().startsWith(lowerQ) ? 0 : 1;
        const bUserMatch = b.username?.toLowerCase().startsWith(lowerQ) ? 0 : 1;
        if (aUserMatch !== bUserMatch) return aUserMatch - bUserMatch;
        return (a.username || a.name).localeCompare(b.username || b.name);
      });

    return NextResponse.json({
      success: true,
      data: results,
      hasMore: offset + users.length < total,
      total,
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to search users' },
      { status: 500 }
    );
  }
}
