import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import {
  getCommunityMessages,
  isCommunityMember,
  sendCommunityMessage,
} from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const sendSchema = z.object({
  id: z.string().uuid().optional(),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message cannot exceed 2000 characters'),
});

/**
 * GET /api/chat/communities/[id]/messages?since=<iso>&version=<number>
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const since = searchParams.get('since')?.trim() || null;
    const rawVersion = searchParams.get('version');
    const clientVersion =
      rawVersion !== null && rawVersion !== '' && !Number.isNaN(Number(rawVersion))
        ? Number(rawVersion)
        : null;

    const member = await isCommunityMember(id, userId);
    if (!member) {
      return NextResponse.json(
        { success: false, error: 'Join this community to view messages' },
        { status: 403 }
      );
    }

    const result = await getCommunityMessages(id, { since, clientVersion });
    return NextResponse.json({
      success: true,
      data: {
        unchanged: result.unchanged,
        version: result.version,
        messages: result.messages,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/communities/[id]/messages] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load community messages' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/chat/communities/[id]/messages
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const { id } = await context.params;
    const body = await req.json();

    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const member = await isCommunityMember(id, userId);
    if (!member) {
      return NextResponse.json(
        { success: false, error: 'Join this community before sending messages' },
        { status: 403 }
      );
    }

    await connectDB();
    const dbUser = await User.findById(userId).select('name username').lean();

    // HOOK: Content moderation / profanity filter can run here before persisting.
    const message = await sendCommunityMessage({
      id: parsed.data.id,
      communityId: id,
      senderId: userId,
      senderName: dbUser?.name || sessionUser.name || 'Athlete',
      senderUsername: dbUser?.username || '',
      content: parsed.data.content,
    });

    return NextResponse.json({ success: true, data: message });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/communities/[id]/messages] POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to send community message' },
      { status: 500 }
    );
  }
}
