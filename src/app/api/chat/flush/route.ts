import { NextResponse } from 'next/server';
import { getAuthSession } from '@/lib/auth-utils';
import { flushDuePeerRooms } from '@/lib/chat-buffer';

export const dynamic = 'force-dynamic';

/**
 * POST /api/chat/flush
 * Flushes any Redis chat rooms whose 8-second buffer window has elapsed into
 * Neon Postgres. Can be called by an external cron job (using `CHAT_FLUSH_SECRET`
 * / `CRON_SECRET`) or an authenticated user session.
 */
export async function POST(req: Request) {
  try {
    const cronSecret = process.env.CHAT_FLUSH_SECRET || process.env.CRON_SECRET;
    const authHeader = req.headers.get('authorization');
    const hasValidCronSecret =
      Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

    if (!hasValidCronSecret) {
      const session = await getAuthSession();
      if (!session?.user?.id) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized' },
          { status: 401 }
        );
      }
    }

    const result = await flushDuePeerRooms();
    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error('[api/chat/flush] POST error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to flush pending messages',
      },
      { status: 500 }
    );
  }
}
