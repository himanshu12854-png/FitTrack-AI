import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { searchCommunities } from '@/lib/chat-social';
import { checkRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;

    const rate = await checkRateLimit(`comm:search:${userId}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    if (q.length < 2) {
      return NextResponse.json({ success: true, data: [] });
    }

    const results = await searchCommunities(q, userId);
    return NextResponse.json({ success: true, data: results });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to search communities' },
      { status: 500 }
    );
  }
}
