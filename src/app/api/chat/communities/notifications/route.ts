import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import {
  getAdminJoinRequestNotifications,
  markCommunityNotificationsRead,
} from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const sessionUser = await requireAuth();
    const requests = await getAdminJoinRequestNotifications(sessionUser.id!);
    return NextResponse.json({
      success: true,
      data: {
        requests,
        count: requests.length,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load community notifications' },
      { status: 500 }
    );
  }
}

export async function POST() {
  try {
    const sessionUser = await requireAuth();
    await markCommunityNotificationsRead(sessionUser.id!);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to update notifications' },
      { status: 500 }
    );
  }
}
