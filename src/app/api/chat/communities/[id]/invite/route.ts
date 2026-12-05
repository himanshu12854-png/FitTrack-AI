import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { regenerateInviteCode, toggleInviteLink } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const inviteActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('regenerate') }),
  z.object({ action: z.literal('toggle'), enabled: z.boolean() }),
]);

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const body = await req.json();

    const parsed = inviteActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid invite link action' },
        { status: 400 }
      );
    }

    if (parsed.data.action === 'regenerate') {
      const data = await regenerateInviteCode(id, sessionUser.id!);
      return NextResponse.json({ success: true, data });
    }

    const data = await toggleInviteLink(id, sessionUser.id!, parsed.data.enabled);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update invite link' },
      { status: 500 }
    );
  }
}
