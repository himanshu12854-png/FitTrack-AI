import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import {
  getCommunityMembers,
  removeCommunityMember,
  transferCommunityAdmin,
} from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const removeSchema = z.object({
  userId: z.string().min(1),
});

const transferSchema = z.object({
  username: z.string().trim().min(2),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const data = await getCommunityMembers(id, sessionUser.id!);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json(
        { success: false, error: 'Only community members can view the member list' },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load community members' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = removeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'userId is required' }, { status: 400 });
    }

    const removed = await removeCommunityMember(id, parsed.data.userId, sessionUser.id!);
    if (!removed) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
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
      { success: false, error: 'Failed to remove member' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Username is required' }, { status: 400 });
    }

    const promoted = await transferCommunityAdmin(id, parsed.data.username, sessionUser.id!);
    return NextResponse.json({ success: true, data: promoted });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    if (
      error.message === 'User not found' ||
      error.message === 'User must be a member of this community first'
    ) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to pass community admin' },
      { status: 500 }
    );
  }
}
