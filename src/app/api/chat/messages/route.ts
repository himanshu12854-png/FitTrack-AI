import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { getRedisClient } from '@/lib/redis';
import {
  flushDuePeerRooms,
  getPeerRoomId,
  getPeerRoomMessages,
  markPeerRoomRead,
  sendPeerMessage,
} from '@/lib/chat-buffer';
import { getBlockStatus } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const PEER_EXISTS_TTL_SEC = 120;

const sendPeerMessageSchema = z.object({
  id: z.string().uuid().optional(),
  peerId: z.string().trim().min(1, 'Recipient is required'),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message cannot exceed 2000 characters'),
});

async function assertPeerExists(peerId: string): Promise<boolean> {
  if (!mongoose.Types.ObjectId.isValid(peerId)) return false;

  const redis = getRedisClient();
  const cacheKey = `peer:user:exists:${peerId}`;
  if (redis) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached === '1') return true;
      if (cached === '0') return false;
    } catch {
      // Fall through to MongoDB
    }
  }

  await connectDB();
  const exists = Boolean(await User.exists({ _id: peerId }));

  if (redis) {
    void redis.set(cacheKey, exists ? '1' : '0', 'EX', PEER_EXISTS_TTL_SEC).catch(() => {});
  }

  return exists;
}

/**
 * GET /api/chat/messages?peerId=<userId>&since=<iso>&version=<number>
 * Uses Redis room version to skip Postgres when unchanged, and `since` to
 * return only newer messages. Only marks room read when new incoming messages exist.
 */
export async function GET(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { searchParams } = new URL(req.url);
    const peerId = searchParams.get('peerId')?.trim();
    const since = searchParams.get('since')?.trim() || null;
    const rawVersion = searchParams.get('version');
    const clientVersion =
      rawVersion !== null && rawVersion !== '' && !Number.isNaN(Number(rawVersion))
        ? Number(rawVersion)
        : null;

    if (!peerId) {
      return NextResponse.json(
        { success: false, error: 'peerId query parameter is required' },
        { status: 400 }
      );
    }

    const { roomId } = getPeerRoomId(userId, peerId);

    const [exists, blockStatus] = await Promise.all([
      assertPeerExists(peerId),
      getBlockStatus(userId, peerId).catch((err) => {
        console.error('[api/chat/messages] getBlockStatus error:', err);
        return { isBlockedByMe: false, hasBlockedMe: false };
      }),
    ]);

    if (!exists) {
      return NextResponse.json(
        { success: false, error: 'Recipient user not found' },
        { status: 404 }
      );
    }

    // Opportunistic flush if this room's 8s buffer is overdue
    void flushDuePeerRooms(roomId).catch((err) => {
      console.error('[api/chat/messages] opportunistic flush error:', err);
    });

    const result = await getPeerRoomMessages(roomId, { since, clientVersion });

    // Only write markPeerRoomRead when new incoming messages from the peer exist
    const hasIncoming = result.messages.some((m) => m.senderId !== userId);
    if (hasIncoming) {
      void markPeerRoomRead(roomId, userId).catch((err) => {
        console.error('[api/chat/messages] markPeerRoomRead error:', err);
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        roomId,
        unchanged: result.unchanged,
        version: result.version,
        messages: result.messages,
        pendingCount: result.pendingCount,
        isBlockedByMe: blockStatus.isBlockedByMe,
        hasBlockedMe: blockStatus.hasBlockedMe,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/messages] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load chat messages' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/chat/messages
 * Runs peer-exists + block checks in parallel, buffers the message in Redis
 * first (8s batch flush to Postgres), and returns immediately.
 */
export async function POST(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const body = await req.json();

    const parsed = sendPeerMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const { id, peerId, content } = parsed.data;
    if (peerId === userId) {
      return NextResponse.json(
        { success: false, error: 'Cannot send a direct message to yourself' },
        { status: 400 }
      );
    }

    // Run MongoDB peer check (Redis-cached) and Postgres block check in parallel
    const [exists, blockStatus] = await Promise.all([
      assertPeerExists(peerId),
      getBlockStatus(userId, peerId),
    ]);

    if (!exists) {
      return NextResponse.json(
        { success: false, error: 'Recipient user not found' },
        { status: 404 }
      );
    }

    if (blockStatus.isBlockedByMe) {
      return NextResponse.json(
        { success: false, error: 'You have blocked this user. Unblock them to send messages.' },
        { status: 403 }
      );
    }
    if (blockStatus.hasBlockedMe) {
      return NextResponse.json(
        { success: false, error: 'You cannot send messages to this user.' },
        { status: 403 }
      );
    }

    const { roomId, userA, userB } = getPeerRoomId(userId, peerId);

    // HOOK: Profanity / content moderation filter can run here before buffering.
    const { message, version } = await sendPeerMessage({
      id,
      roomId,
      userA,
      userB,
      senderId: userId,
      senderName: sessionUser.name || 'Athlete',
      content,
    });

    // Opportunistically flush overdue rooms without blocking the send response
    void flushDuePeerRooms(roomId).catch((err) => {
      console.error('[api/chat/messages] opportunistic flush error:', err);
    });

    return NextResponse.json({
      success: true,
      data: {
        ...message,
        version,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/messages] POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to send message' },
      { status: 500 }
    );
  }
}
