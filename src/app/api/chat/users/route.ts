import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { getPeerRoomSummariesForUser } from '@/lib/chat-buffer';
import { getBlockedUserIds } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

/**
 * Lists users with whom the current user has an existing chat history,
 * paginated 10 at a time (`limit` & `offset`) for infinite scroll.
 */
export async function GET(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { searchParams } = new URL(req.url);
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit')) || 10));
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);

    const [summaries, blockedIds] = await Promise.all([
      getPeerRoomSummariesForUser(userId).catch(() => new Map()),
      getBlockedUserIds(userId).catch(() => new Set<string>()),
    ]);

    const sortedSummaries = Array.from(summaries.values())
      .filter((s) => mongoose.Types.ObjectId.isValid(s.peerId))
      .sort(
        (a, b) =>
          new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

    const total = sortedSummaries.length;
    const pageSummaries = sortedSummaries.slice(offset, offset + limit);
    const peerIds = pageSummaries.map((s) => s.peerId);

    if (peerIds.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        hasMore: false,
        total,
      });
    }

    await connectDB();
    const users = await User.find({ _id: { $in: peerIds } })
      .select('_id name username image')
      .lean();

    const userById = new Map<string, any>();
    for (const u of users) {
      userById.set(u._id.toString(), u);
    }

    const enriched = pageSummaries
      .map((summary) => {
        const u = userById.get(summary.peerId);
        if (!u) return null;
        return {
          id: summary.peerId,
          name: u.name || 'FitTrack User',
          username: u.username || null,
          image: u.image || null,
          lastMessage: summary.lastMessage || '',
          lastMessageAt: summary.lastMessageAt || null,
          unreadCount: summary.unreadCount || 0,
          isBlockedByMe: blockedIds.has(summary.peerId),
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      success: true,
      data: enriched,
      hasMore: offset + limit < total,
      total,
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/users] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load chat history' },
      { status: 500 }
    );
  }
}
