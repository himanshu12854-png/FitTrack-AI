import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import {
  flushDuePeerRooms,
  getPeerRoomId,
  getPeerRoomMessages,
  markPeerRoomRead,
  sendPeerMessage,
} from '@/lib/chat-buffer';
import { getBlockStatus } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const sendPeerMessageSchema = z.object({
  peerId: z.string().trim().min(1, 'Recipient is required'),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message cannot exceed 2000 characters'),
});

async function assertPeerExists(peerId: string): Promise<boolean> {
  if (!mongoose.Types.ObjectId.isValid(peerId)) return false;
  await connectDB();
  const exists = await User.exists({ _id: peerId });
  return Boolean(exists);
}

/**
 * GET /api/chat/messages?peerId=<userId>
 * Returns live messages for the 1-to-1 room (merged from Redis + Neon Postgres)
 * and marks the room as read for the current user.
 */
export async function GET(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { searchParams } = new URL(req.url);
    const peerId = searchParams.get('peerId')?.trim();

    if (!peerId) {
      return NextResponse.json(
        { success: false, error: 'peerId query parameter is required' },
        { status: 400 }
      );
    }

    const exists = await assertPeerExists(peerId);
    if (!exists) {
      return NextResponse.json(
        { success: false, error: 'Recipient user not found' },
        { status: 404 }
      );
    }

    await flushDuePeerRooms().catch(() => {});
    const { roomId } = getPeerRoomId(userId, peerId);
    const [{ messages, pendingCount }, blockStatus] = await Promise.all([
      getPeerRoomMessages(roomId),
      getBlockStatus(userId, peerId).catch(() => ({
        isBlockedByMe: false,
        hasBlockedMe: false,
      })),
    ]);

    // Mark incoming messages as read asynchronously
    void markPeerRoomRead(roomId, userId).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        roomId,
        messages,
        pendingCount,
        isBlockedByMe: blockStatus.isBlockedByMe,
        hasBlockedMe: blockStatus.hasBlockedMe,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load chat messages' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/chat/messages
 * Buffers the message in Redis for 8 seconds, then batch-flushes to Neon Postgres.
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

    const { peerId, content } = parsed.data;
    if (peerId === userId) {
      return NextResponse.json(
        { success: false, error: 'Cannot send a direct message to yourself' },
        { status: 400 }
      );
    }

    const exists = await assertPeerExists(peerId);
    if (!exists) {
      return NextResponse.json(
        { success: false, error: 'Recipient user not found' },
        { status: 404 }
      );
    }

    const blockStatus = await getBlockStatus(userId, peerId);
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
    const message = await sendPeerMessage({
      roomId,
      userA,
      userB,
      senderId: userId,
      senderName: sessionUser.name || 'Athlete',
      content,
    });

    return NextResponse.json({
      success: true,
      data: message,
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to send message' },
      { status: 500 }
    );
  }
}
