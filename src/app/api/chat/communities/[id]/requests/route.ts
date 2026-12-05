import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { getJoinRequestsForCommunity, reviewJoinRequest } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const reviewSchema = z.object({
  requestId: z.string().min(1),
  decision: z.enum(['accepted', 'rejected']),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const requests = await getJoinRequestsForCommunity(id, sessionUser.id!);
    return NextResponse.json({ success: true, data: requests });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load join requests' },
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
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const updated = await reviewJoinRequest({
      communityId: id,
      requestId: parsed.data.requestId,
      actorId: sessionUser.id!,
      decision: parsed.data.decision,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (error.message === 'Forbidden') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    if (error.message === 'Join request not found') {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error.message === 'Join request has already been processed') {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to review join request' },
      { status: 500 }
    );
  }
}
