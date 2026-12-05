import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { getSuggestedCommunities } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const sessionUser = await requireAuth();
    const suggestions = await getSuggestedCommunities(sessionUser.id!);
    return NextResponse.json({ success: true, data: suggestions });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load suggested communities' },
      { status: 500 }
    );
  }
}
