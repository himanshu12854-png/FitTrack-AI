import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { deleteCommunity, getCommunityPreview } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const preview = await getCommunityPreview(id, sessionUser.id!);
    if (!preview) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: preview });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load community preview' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await requireAuth();
    const { id } = await context.params;
    const deleted = await deleteCommunity(id, sessionUser.id!);
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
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
      { success: false, error: 'Failed to delete community' },
      { status: 500 }
    );
  }
}
