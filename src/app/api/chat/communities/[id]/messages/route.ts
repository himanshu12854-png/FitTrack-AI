import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import {
  deleteCommunityMessage,
  getCommunityAuthContext,
  getCommunityMessages,
  sendCommunityMessage,
} from '@/lib/chat-social';
import {
  canSendCommunityMessage,
  canViewCommunity,
  SUPERADMIN_GENERIC_CHAT_LABEL,
} from '@/lib/community-auth';

export const dynamic = 'force-dynamic';

const sendSchema = z.object({
  id: z.string().uuid().optional(),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message cannot exceed 2000 characters'),
});

const deleteSchema = z.object({
  messageId: z.string().min(1),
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

    const authCtx = await getCommunityAuthContext(id, userId);
    if (!canViewCommunity(authCtx)) {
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

    const authCtx = await getCommunityAuthContext(id, userId);
    if (!canSendCommunityMessage(authCtx)) {
      return NextResponse.json(
        {
          success: false,
          error: authCtx.isSuperadmin
            ? 'Superadmin is in read-only moderation mode for community chat'
            : 'Join this community before sending messages',
        },
        { status: 403 }
      );
    }

    let senderName = sessionUser.name || 'Athlete';
    let senderUsername = '';
    if (authCtx.isSuperadmin && !authCtx.isMember) {
      senderName = SUPERADMIN_GENERIC_CHAT_LABEL;
      senderUsername = 'admin';
    } else {
      await connectDB();
      const dbUser = await User.findById(userId).select('name username').lean();
      senderName = dbUser?.name || senderName;
      senderUsername = dbUser?.username || '';
    }

    const message = await sendCommunityMessage({
      id: parsed.data.id,
      communityId: id,
      senderId: authCtx.isSuperadmin && !authCtx.isMember ? 'platform-admin' : userId,
      senderName,
      senderUsername,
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

/**
 * DELETE /api/chat/communities/[id]/messages
 * Moderation endpoint for community admin or hidden superadmin.
 */
export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const body = await req.json();

    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'messageId is required' },
        { status: 400 }
      );
    }

    const deleted = await deleteCommunityMessage(id, parsed.data.messageId, sessionUser.id!);
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Message not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to delete message' },
      { status: 500 }
    );
  }
}
